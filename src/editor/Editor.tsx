import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { fabricKit } from "../canvas/kit";
import type { AnnotationCanvas, CanvasEvents, CanvasKit, TextSelection } from "../canvas/types";
import {
  type AnnotatedImage,
  type FinishedRenderer,
  createBlank,
  createFromCapture,
  decodeLibraryPng,
  duplicateOf,
  encodeLibraryPng,
  madeAt,
  mousePointerOf,
  exportPng,
  imageIdFor,
  originalOf,
  stripEmbedded,
} from "../core/annotatedImage";
import { type Annotation, type Background, type Crop, emptyModel, newAnnotationId } from "../core/annotation";
import { eraseEdit } from "../core/annotations/erase";
import { changedRunKeys, resetRunKeys } from "../core/annotations/runs";
import { AREA_LIMIT_MESSAGE, followAreaEdit, setAreaEdit, typingArea } from "../core/area";
import type { Edit } from "../core/editSession";
import { type FollowedEdit, followAreaEdits } from "../core/multiEdit";
import { DEFAULT_IMAGE_SETTINGS, type ImageSettings } from "../shared/imageSettings";
import { shownTheme, useSystemDark } from "../shared/useAppTheme";
import { ThemeToggle } from "./ThemeToggle";
import { kindOf } from "../core/annotations";
import { DEFAULT_IMAGE_STYLE } from "../core/annotations/image";
import { checkPastedImage, placeImage } from "../core/pasteImage";
import { copyAnnotations, type CopiedAnnotations, pasteOffset, planPaste } from "../core/annotationClipboard";
import { createEditSession, type EditSession } from "../core/editSession";
import { type HistoryState, withoutSavedColorSteps } from "../core/history";
import { readSize } from "../core/png";
import type { Font, GroupId, PropertyGroups, Style } from "../core/propertyGroups";
import type { PlatformBridge } from "../platform/bridge";
import { LibraryGrid } from "../library/LibraryGrid";
import { fileName, type LibraryImage, neighbourAfterRemoval, toLibraryImages } from "../library/libraryModel";
import { LibraryStrip } from "../library/LibraryStrip";
import { GroupNotice, GroupSettings, SelectionButtons } from "../library/GroupViews";
import {
  arrangeLibrary,
  type GroupRecord,
  groupLabel,
  groupOf,
  groupsIn,
  type LibraryGroup,
  pickItems,
  planAddTo,
  planGroup,
  planRemove,
  planSettings,
  planUngroup,
  selectionSummary,
  serializeGroup,
} from "../library/libraryGroups";
import { clickItem, NO_SELECTION, pruneSelection } from "../library/selection";
import { useLibraryGroups } from "../library/useLibraryGroups";
import { createThumbnailLoader } from "../library/thumbnails";
import { UndoNotice } from "../library/UndoNotice";
import { useDeleteWithUndo } from "../library/useDeleteWithUndo";
import { useLibrary } from "../library/useLibrary";
import { capturedAtFromPath, formatStamp } from "../shared/stamp";
import { formatCombo } from "../settings/hotkey";
import "./editor.css";
import { createPersister, type Persister } from "./persister";
import { createHistoryStore } from "./historyStore";
import { imageOnClipboard, pictureAsPng, readClipboardImage } from "./clipboardImage";
import { CanvasContextMenu } from "./CanvasContextMenu";
import { actionForKeyEvent, keyLabel } from "../shared/shortcutRegistry";
import { useShortcutBindings } from "../shared/useShortcutBindings";
import { allowedWhileTyping, isTypingTarget } from "./shortcuts";
import { Stage } from "./Stage";
import { StylePanel } from "./StylePanel";
import { CROP_TOOL, SELECT_TOOL, TOOLS } from "./tools";
import { activeTool, INITIAL_MODE, pickTool, laserPointerChanged, returnToSelect } from "./laserPointerMode";
import { returnsToSelect } from "./toolBehavior";
import { ToolColumn } from "./ToolColumn";
import { DelayCapture } from "./DelayCapture";
import { useEasedNumber } from "./useEasedNumber";
import { useStickyStyles } from "./stickyStyles";
import { SavedColorsContext, type SavedColorsAccess } from "./style/savedColorsAccess";
import { createSavedColorsStore, DEFAULT_SAVED_COLORS, useSavedColors } from "../shared/savedColors";
import { useWellView } from "./useWellView";
import { visibleCaptureArea } from "./view";

/** An image opened in this session: its edit session (the model), and the persister that keeps its Library file current. */
interface Entry {
  id: number;
  session: EditSession;
  persister: Persister;
  capturedAt: Date;
  /** Saved by a newer version of the app: shown, never edited or written. */
  readOnly: boolean;
}

/** The status line when a read-only image (saved by a newer version) is opened, and when a paste is refused on it. */
const READ_ONLY_NOTICE = "Opened read-only: it was saved by a newer version of Sigil";
const NOTHING_OPEN_NOTICE = "Take or open a capture before pasting an image";
/**
 * What Ctrl+C with Annotations selected puts on the system clipboard, so a later Ctrl+V knows the clipboard still
 * holds them (anything copied since, a picture or other text, wins). The Annotations themselves stay in the editor.
 */
const COPIED_ANNOTATIONS_MARKER = "Sigil annotations";
/** Which image a paste goes into, for the offset of repeated pastes: its Library file, else the open entry. */
const pasteTargetOf = (entry: Entry) => entry.persister.path ?? `open:${entry.id}`;
/** --outside in theme.css as "r, g, b": what the cropped-out parts fade into while cropping. */
const OUTSIDE_RGB = { dark: "7, 9, 13", light: "244, 243, 240" } as const;

function useSessionImage(session: EditSession | null): AnnotatedImage | null {
  return useSyncExternalStore(
    useCallback((onChange) => session?.subscribe(onChange) ?? (() => {}), [session]),
    () => session?.image ?? null,
  );
}

/**
 * The editor window (layout A): top bar, tool column, the Capture in a neutral well, Style panel.
 * The model (an `EditSession` per image) is the source of truth; the canvas follows it and reports
 * gestures back as edits; every edit is auto-saved to the image's Library PNG.
 */
export function Editor({ bridge, kit = fabricKit }: { bridge: PlatformBridge; kit?: CanvasKit }) {
  // The image open in the editor. Switching to another saves this one and lets it go; its undo history
  // is stored against its Library file, so opening it again brings the history back.
  const [current, setCurrent] = useState<Entry | null>(null);
  const currentRef = useRef(current);
  currentRef.current = current;
  // The Library folder as a live list (the Library Strip and grid), and the thumbnails drawn from it.
  const library = useLibrary(bridge);
  // Group actions (ADR 0013): their writes, the Library history and the notice. `report` is the status line.
  const reportRef = useRef<(message: string) => void>(() => {});
  const groupActions = useLibraryGroups({ bridge, getImages: library.getImages, refresh: library.refresh, report: (m) => reportRef.current(m) });
  const thumbnails = useMemo(() => createThumbnailLoader(bridge), [bridge]);
  const [screen, setScreen] = useState<"editor" | "grid">("editor");
  const screenRef = useRef(screen);
  screenRef.current = screen;
  // The user's remapped keys: read at start, then pushed here whenever Settings changes them.
  const bindings = useShortcutBindings(bridge, "editor", (message) => void bridge.logSettings(message));
  const [selection, setSelection] = useState(NO_SELECTION);
  const openToken = useRef(0);
  const image = useSessionImage(current?.session ?? null);
  // Undo and Redo follow the history too: a Saved color step leaves the image as it was.
  useSyncExternalStore(
    useCallback((onChange) => current?.session.subscribe(onChange) ?? (() => {}), [current]),
    () => current?.session.history ?? null,
  );
  const nextId = useRef(0);
  const [status, setStatus] = useState<string | null>(null);
  reportRef.current = setStatus;
  // The real capture hotkey, for the empty-state hint; null until the platform has answered.
  const [hotkey, setHotkey] = useState<string | null>(null);
  // The Settings choices for new images (default background) and for how transparency looks (checkerboard).
  const [imageSettings, setImageSettings] = useState<ImageSettings>(DEFAULT_IMAGE_SETTINGS);
  const theme = shownTheme(imageSettings.appTheme, useSystemDark());
  // The sun/moon button stores an explicit theme (the window recolours when every window hears the setting).
  const toggleTheme = () => {
    const appTheme = theme === "dark" ? "light" : "dark";
    setImageSettings((now) => ({ ...now, appTheme }));
    bridge.setAppTheme(appTheme).catch(() => {});
  };
  const imageSettingsRef = useRef(imageSettings);
  imageSettingsRef.current = imageSettings;
  /** The Export renderer with the Dark background's colour from the Settings as of the moment it draws (never stored with the image). */
  const renderForExport = useCallback<FinishedRenderer>(
    (finished) => kit.render(finished, { darkBackground: imageSettingsRef.current.darkBackground }),
    [kit],
  );
  // The status line says the 8192 px limit stopped a growth until the next edit (a save would otherwise replace it).
  const limitNotice = useRef<string | null>(null);

  // The tool, together with the global laser pointer: while the pointer is on no tool is active (laserPointerMode.ts).
  const [mode, setMode] = useState(INITIAL_MODE);
  const tool = activeTool(mode);
  const [laserPointerHotkey, setLaserPointerHotkey] = useState<string | null>(null);
  // Every selected Annotation: several after a rubber band (or Shift-click), which then move and delete together.
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  /** The selected Annotation when exactly one is: what the Style panel and the Arrange buttons are about. */
  const selectedId = selectedIds.length === 1 ? selectedIds[0]! : null;
  const setSelectedId = (id: string | null) => setSelectedIds(id === null ? [] : [id]);
  // Last-used style per tool: loaded from the settings at start, stored again (after a short pause) when changed.
  const [toolStyles, setToolStyles] = useState<Record<string, Style>>({});
  const [canvas, setCanvas] = useState<AnnotationCanvas | null>(null);
  /** What the characters selected in the Text or Callout being typed in look like (null: none selected, or not typing). */
  const [textSelection, setTextSelection] = useState<TextSelection | null>(null);
  /** What the Text, Text box or Callout being typed in covers so far (Capture pixels); null when none is typed in. */
  const [typingBounds, setTypingBounds] = useState<Crop | null>(null);
  // The user's own "return to Select after drawing" choice per tool (sticky too); a tool not in here uses its default.
  const [behavior, setBehavior] = useState<Record<string, boolean>>({});
  const stickyStyles = useStickyStyles(bridge, setToolStyles, setBehavior);
  // Undo history of each Library image, kept in local app data between runs (ticket 13).
  const historyStore = useMemo(() => createHistoryStore({ bridge }), [bridge]);
  // The Saved colors, shared with every other window through settings.json.
  const savedColors = useMemo(() => createSavedColorsStore(bridge, DEFAULT_SAVED_COLORS), [bridge]);
  useEffect(() => savedColors.connect(), [savedColors]);
  // Saved color undo steps are never written to the history file (ADR 0010); an image's whole history is kept here
  // when another image replaces it, so opening it again in this run brings them back.
  const keptHistories = useRef(new Map<string, HistoryState>());
  const savedColorsAccess = useMemo<SavedColorsAccess>(
    () => ({
      store: savedColors,
      // Replace and Delete are undo steps of the open image; with none open they simply happen.
      change: (change) => {
        const entry = currentRef.current;
        if (entry && !entry.readOnly) entry.session.apply({ kind: "savedColors", change });
        else savedColors.apply(change);
      },
      beginPicker: () => currentRef.current?.session.beginGroup(),
      endPicker: (cancel) => currentRef.current?.session.endGroup(cancel) ?? false,
      // Not the webview's EyeDropper: WebView2 has one that does nothing (see the capture overlay's color mode).
      pickScreenColor: () => bridge.pickScreenColor(),
    }),
    [savedColors, bridge],
  );
  useEffect(() => {
    const entry = current;
    return () => {
      const path = entry?.persister.path;
      if (!entry || !path) return;
      const history = entry.session.history;
      if ([...history.undo, ...history.redo].some((step) => step.redo.kind === "savedColors")) keptHistories.current.set(path, history);
      else keptHistories.current.delete(path);
    };
  }, [current]);

  useEffect(() => {
    let cancelled = false;
    bridge.getHotkey().then(
      (state) => !cancelled && setHotkey(state.accelerator),
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  useEffect(() => {
    let cancelled = false;
    let off: (() => void) | undefined;
    void bridge.onImageSettings((next) => !cancelled && setImageSettings(next)).then((unsubscribe) => {
      if (cancelled) unsubscribe();
      else off = unsubscribe;
    });
    bridge.getImageSettings().then(
      (next) => !cancelled && setImageSettings(next),
      () => {},
    );
    return () => {
      cancelled = true;
      off?.();
    };
  }, [bridge]);

  const refreshLibrary = library.refresh;

  /** A new Entry for `decoded`, with its auto-save wired to the status line. */
  const createEntry = useCallback(
    (
      decoded: AnnotatedImage,
      capturedAt: Date,
      options: { path?: string; readOnly?: boolean; note?: string; history?: HistoryState } = {},
    ): Entry => {
      const id = nextId.current++;
      const session = createEditSession(decoded, { history: options.history, savedColors });
      const note = options.note ?? "";
      const persister = createPersister({
        bridge,
        session,
        capturedAt,
        render: renderForExport,
        path: options.path,
        readOnly: options.readOnly,
        // The history is stored against the exact PNG just written, so a PNG changed elsewhere voids it.
        onSaved: ({ path, png, history, images, embedded }) => historyStore.save(path, png, history, { images, embedded }),
        onEvent: (event) => {
          // The Library Strip shows the new file, or the edited image's new thumbnail, right away.
          if (event.kind === "saved") void refreshLibrary();
          setStatus(
            event.kind === "saved"
              ? event.first
                ? `${note}Saved to ${event.path}`
                : (limitNotice.current ?? "All changes saved")
              : `Could not save to the Library: ${event.message}`,
          );
        },
      });
      // A Saved color step does not change the image: nothing to save.
      session.subscribe(({ edit }) => edit.kind !== "savedColors" && persister.markDirty());
      return { id, session, persister, capturedAt, readOnly: options.readOnly === true };
    },
    [bridge, renderForExport, historyStore, refreshLibrary, savedColors],
  );

  /**
   * Show a Library image (a click in the strip or grid, or on start): save the open one first, then read
   * the file, with its undo history, into a new edit session. Never rejects; a failure is reported.
   */
  const openImage = useCallback(
    async (path: string) => {
      const token = ++openToken.current;
      const previous = currentRef.current;
      if (previous && previous.persister.path === path) {
        setScreen("editor");
        return;
      }
      await previous?.persister.flush();
      if (token !== openToken.current) return; // a newer open (or a new Capture) won
      try {
        const file = await bridge.readLibraryFile(path);
        const fromFile = decodeLibraryPng(file.png);
        const restored = fromFile.readOnly ? undefined : await historyStore.openWithImages(file.path, file.png);
        if (token !== openToken.current) return;
        // The pixels of pasted images that were deleted come back with the history, for Undo.
        const decoded = restored ? { ...fromFile, images: { ...restored.images, ...fromFile.images } } : fromFile;
        // Opened again in this run: its Saved color steps come back too, if the file still holds the rest of that history.
        const kept = keptHistories.current.get(file.path);
        const history =
          kept && restored && JSON.stringify(withoutSavedColorSteps(kept)) === JSON.stringify(restored.history) ? kept : restored?.history;
        const entry = createEntry(decoded, capturedAtFromPath(file.path) ?? new Date(), {
          path: file.path,
          readOnly: decoded.readOnly,
          history,
        });
        setCurrent(entry);
        setScreen("editor");
        setStatus(decoded.readOnly ? READ_ONLY_NOTICE : null);
        // An edit made while the file was being read is saved too (the file is only ever read again after this).
        void previous?.persister.flush();
      } catch (e) {
        if (token === openToken.current) setStatus(`Could not open ${fileName(path)}: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
    [bridge, createEntry, historyStore],
  );

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      // Drop the undo history of images not opened for 60 days (before opening, which counts as use).
      await historyStore.purgeExpired();
      // First reopen the most recently changed image, so edits survive a restart. Before subscribing to
      // Captures: a Capture that is saved later can then never be mistaken for it.
      try {
        const [newest] = toLibraryImages(await bridge.listLibrary());
        if (newest && !cancelled) await openImage(newest.path);
      } catch (e) {
        setStatus(`Could not open the last image: ${String(e)}`);
      }
      if (cancelled) return;
      const off = await bridge.onCapture(async (capture) => {
        // The platform already copied this plain Capture once (never redone here); just report it.
        const note =
          capture.clipboard === "copied"
            ? "Copied to clipboard. "
            : capture.clipboard === "failed"
              ? "Could not copy to the clipboard (see capture.log). "
              : "";
        const entry = createEntry(createFromCapture(capture.png, capture.pointer), capture.capturedAt, { note });
        openToken.current++; // an open that is still reading loses to the new Capture
        void currentRef.current?.persister.flush();
        setCurrent(entry);
        setScreen("editor");
        setSelection(NO_SELECTION);
        setStatus(`${note}Saving…`);
        // Saved the moment it is taken (spec story 86), in the final format (ADR 0004).
        entry.persister.start().catch((e) => setStatus(`${note}Could not save to the Library: ${String(e)}`));
      });
      if (cancelled) off();
      else unsubscribe = off;
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [bridge, createEntry, historyStore, openImage]);

  // Save pending edits when the window is hidden or closed, so nothing waits on the 1 s timer.
  useEffect(() => {
    const flushAll = () => void currentRef.current?.persister.flush();
    const onHide = () => document.visibilityState === "hidden" && flushAll();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flushAll);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flushAll);
    };
  }, []);

  // The laser pointer's state, whoever changes it (this button, the hotkey, the tray), and the hotkey for the tooltip.
  useEffect(() => {
    let cancelled = false;
    let off: (() => void) | undefined;
    const follow = (on: boolean) => {
      setMode((now) => laserPointerChanged(now, on));
      if (on) setSelectedId(null);
    };
    bridge.getLaserPointer().then((on) => !cancelled && follow(on), () => {});
    void bridge.onLaserPointer((on) => !cancelled && follow(on)).then((unsubscribe) => {
      if (cancelled) unsubscribe();
      else off = unsubscribe;
    });
    const readHotkey = () =>
      bridge.getDemoHotkeys().then(
        (keys) => !cancelled && setLaserPointerHotkey(keys.laserPointer),
        () => {},
      );
    void readHotkey();
    window.addEventListener("focus", readHotkey);
    return () => {
      cancelled = true;
      off?.();
      window.removeEventListener("focus", readHotkey);
    };
  }, [bridge]);

  // A different image starts at the Select tool with nothing selected.
  useEffect(() => {
    setMode(returnToSelect);
    setSelectedId(null);
  }, [current?.id]);

  // Undo can remove the selected Annotation (undoing its creation): nothing is selected then.
  useEffect(() => {
    if (!image) return;
    const alive = selectedIds.filter((id) => image.model.annotations.some((a) => a.id === id));
    if (alive.length !== selectedIds.length) setSelectedIds(alive);
  }, [image, selectedIds]);

  const captureBytes = image?.capture ?? null;
  const imageUrl = useMemo(
    () => (captureBytes ? URL.createObjectURL(new Blob([captureBytes as BlobPart], { type: "image/png" })) : null),
    [captureBytes],
  );
  useEffect(() => () => (imageUrl ? URL.revokeObjectURL(imageUrl) : undefined), [imageUrl]);
  const size = useMemo(() => (captureBytes ? readSize(captureBytes) : null), [captureBytes]);
  // The visible area: the whole Capture, a Crop of it, or (ticket 37) an area reaching past its edges.
  const crop = image?.model.crop ?? null;
  // While a box is typed in past the edge, the area shown grows to include it (a preview: the model's area follows
  // when the edit ends, as one undo step with the typing), so what is typed never disappears off the canvas.
  const area = useMemo<Crop | null>(() => {
    const committed = crop ? crop : size ? { x: 0, y: 0, ...size } : null;
    return committed && typingArea(committed, typingBounds);
  }, [crop?.x, crop?.y, crop?.width, crop?.height, size, typingBounds]); // eslint-disable-line react-hooks/exhaustive-deps
  // Another image: nothing of this one is being typed in any more.
  useEffect(() => setTypingBounds(null), [current?.id]);
  // While the Crop tool is active the view keeps the Crop margin around the canvas (room to drag the handles out), and
  // a view in Fit re-fits to it, gliding, when the tool is entered or left (a zoom the user chose stays as chosen).
  const cropping = tool === CROP_TOOL.id;
  const wellMargin = useEasedNumber(cropping ? imageSettings.cropMargin : imageSettings.canvasMargin, cropping);
  const view = useWellView(area, current?.id ?? null, area ?? undefined, wellMargin, imageSettings.fitEnlarges);
  /** What fills the area outside the Capture: the image's own choice, else the Settings default. */
  const background: Background = image?.model.background ?? imageSettings.background;
  /** What lies outside the visible area (cropped-out parts, off-canvas Annotations) shows only while cropping, faded
   *  into the well's colour; otherwise the margin is one flat fill (Andrew, Nov 2026). */
  const showOutside = cropping;
  const readOnly = current?.readOnly ?? false;

  // --- model <-> canvas -------------------------------------------------------------------------

  const selected: Annotation | null = image?.model.annotations.find((a) => a.id === selectedId) ?? null;
  /** What the Style panel edits: the selected Annotation, else the active drawing tool. */
  const styledKind = selected ? kindOf(selected.type) : tool === SELECT_TOOL.id ? undefined : kindOf(tool);
  const styleOf = (type: string, annotation: Annotation | null): Style => {
    const kind = kindOf(type);
    const base = { ...kind?.defaultStyle, ...toolStyles[type] };
    // A tool style stored before vertical alignment existed still starts NEW boxes in the default alignment
    // (an older saved text keeps Top: its own font is read below, as stored).
    const defaultValign = kind?.defaultStyle.font?.valign;
    if (base.font && defaultValign && base.font.valign === undefined) base.font = { ...base.font, valign: defaultValign };
    if (!annotation) return base;
    const own: Style = {};
    for (const group of kind?.groups ?? []) (own as Record<string, unknown>)[group] = annotation[group as keyof Annotation];
    return { ...base, ...own };
  };
  const panelStyle = styledKind ? styleOf(styledKind.type, selected) : {};

  const report = (message: string) => {
    limitNotice.current = message;
    setStatus(message);
  };
  /**
   * An Annotation added, changed or deleted, with the visible area following it (what it covers is `bounds`: it
   * grows to include it, and shrinks back when the Annotation that grew it shrinks, moves inside or goes) as one
   * undo step. The growth stops at the 8192 px limit, with a message.
   */
  const commit = (edit: Edit, bounds?: Crop) => {
    if (!current) return;
    limitNotice.current = null;
    const grown = followAreaEdit(current.session.image, edit, bounds, imageSettings.background);
    current.session.apply(grown.edit);
    if (grown.limited) report(AREA_LIMIT_MESSAGE);
  };

  /** Several Annotations changed together (a multi-selection moved or deleted): one undo step. */
  const commitMany = (items: readonly FollowedEdit[]) => {
    if (!current) return;
    limitNotice.current = null;
    const followed = followAreaEdits(current.session.image, items, imageSettings.background);
    if (followed.edit) current.session.apply(followed.edit);
    if (followed.limited) report(AREA_LIMIT_MESSAGE);
  };

  const events: CanvasEvents = {
    onCreate: (annotation, bounds) => {
      if (!current) return;
      commit({ kind: "add", annotation }, bounds);
      // Like the layout prototype Andrew chose: after drawing, the new Annotation is selected and the tool is Select
      // again, unless this tool is set to keep drawing (the Pen by default): then it stays active, nothing selected.
      if (!returnsToSelect(tool, behavior)) return;
      setMode(returnToSelect);
      setSelectedId(annotation.id);
    },
    onErase: (path, radius) => {
      if (!current || readOnly) return;
      limitNotice.current = null;
      // Every Pen stroke the drag cut, with the area following them, is ONE undo step (a batch).
      const { edit, limited } = eraseEdit(current.session.image, path, radius, imageSettings.background, newAnnotationId);
      if (edit) current.session.apply(edit);
      if (limited) report(AREA_LIMIT_MESSAGE);
    },
    onUpdate: (id, patch, bounds) => commit({ kind: "update", id, patch }, bounds),
    onUpdateMany: (updates) => commitMany(updates.map(({ id, patch, bounds }) => ({ edit: { kind: "update", id, patch }, bounds }))),
    onCrop: (next, how) => {
      if (!current) return;
      limitNotice.current = null;
      const { edit, limited } = setAreaEdit(current.session.image, next, imageSettings.background);
      if (edit) current.session.apply(edit);
      if (limited) report(AREA_LIMIT_MESSAGE);
      // Dragging a handle leaves the Crop tool on, to fine-tune the other edges; a fresh rectangle follows the tool's option.
      if (how !== "handle" && returnsToSelect(CROP_TOOL.id, behavior)) setMode(returnToSelect);
    },
    // A drag went further than the image may grow: it stopped at the limit (the edit it made was applied first).
    onLimit: () => report(AREA_LIMIT_MESSAGE),
    onMovePointer: (x, y) => void bridge.movePointer(x, y).catch(() => {}),
    onTextSelection: setTextSelection,
    onTyping: setTypingBounds,
    onSelect: (ids) => {
      setSelectedIds([...ids]);
      if (ids.length > 0) setSelection(NO_SELECTION); // working on an Annotation: Delete means it, not the picked thumbnails
    },
  };

  useEffect(() => canvas?.sync(image?.model ?? emptyModel(), image?.images), [canvas, image?.model, image?.images]);
  useEffect(() => canvas?.setTool(tool), [canvas, tool]);
  useEffect(() => canvas?.select(selectedIds), [canvas, selectedIds, image?.model]);
  useEffect(
    () => canvas?.setDrawStyle(tool === SELECT_TOOL.id ? {} : styleOf(tool, null)),
    [canvas, tool, toolStyles],
  );

  const restyle = <K extends GroupId>(group: K, value: PropertyGroups[K]) => {
    const type = styledKind?.type;
    if (!type) return;
    // A change sticks to the tool only when no Annotation is selected: restyling a selected Annotation changes only it
    // (custom-colors spec item 14). A pasted image has no sticky style either: every paste starts plain (ticket 38).
    if (!selected && !styledKind.pasted) {
      setToolStyles((all) => ({ ...all, [type]: { ...all[type], [group]: value } }));
      stickyStyles.remember(type, { ...toolStyles[type], [group]: value });
    }
    // A tool-only group (the Pen's Mode) is never part of a stroke.
    if (selected && !readOnly && !styledKind.toolGroups?.includes(group)) {
      const patch: Record<string, unknown> = { [group]: value };
      // A change of the whole box's size, Bold, Italic, Underline, Strikethrough or color means all of the text, so no character keeps
      // its own value of what changed. It is one edit, so one undo step restores both.
      if (group === "font" && (selected.type === "text" || selected.type === "textbox" || selected.type === "callout") && selected.runs?.length) {
        const kept = resetRunKeys(selected.runs, changedRunKeys(selected.font, value as Font));
        if (JSON.stringify(kept) !== JSON.stringify(selected.runs)) patch.runs = kept;
      }
      current?.session.apply({ kind: "update", id: selected.id, patch: patch as Partial<Annotation> });
    }
  };

  const setReturnToSelect = (value: boolean) => {
    if (tool === SELECT_TOOL.id) return;
    setBehavior((all) => ({ ...all, [tool]: value }));
    stickyStyles.rememberBehavior(tool, value);
  };

  const chooseTool = (next: string) => {
    if (readOnly) return;
    // A tool chosen while the laser pointer is on switches it off (the state event that follows changes nothing).
    if (mode.laserPointerOn) void bridge.setLaserPointer(false).catch(() => {});
    setMode((now) => pickTool(now, next));
    setSelectedId(null);
  };

  /** The tool column's pointer button: switch the global laser pointer; the editor follows its state event. */
  const toggleLaserPointer = () => {
    const next = !mode.laserPointerOn;
    setMode((now) => laserPointerChanged(now, next));
    if (next) setSelectedId(null);
    void bridge.setLaserPointer(next).catch(() => {});
  };

  // --- actions ----------------------------------------------------------------------------------

  // Undo, redo, delete and stacking order all go through the edit session (the one choke point),
  // so they are recorded and saved like any other change. Each does nothing for a read-only image.
  // A Text box or Callout that was just placed and is still being typed in is not in the history yet: Undo takes
  // the placing back (which is the same as deleting it), and leaves the history alone.
  const undo = () => {
    if (canvas?.cancelTyping()) return;
    if (!readOnly) current?.session.undo();
  };
  const redo = () => void (!readOnly && current?.session.redo());
  const selectedIndex = image?.model.annotations.findIndex((a) => a.id === selectedId) ?? -1;
  const stackSize = image?.model.annotations.length ?? 0;
  const deleteSelected = () => {
    if (!current || readOnly) return;
    if (selectedIds.length > 1) {
      commitMany(selectedIds.map((id) => ({ edit: { kind: "delete", id } })));
      setSelectedIds([]);
      return;
    }
    if (selectedIndex < 0) return;
    commit({ kind: "delete", id: selectedId! });
    setSelectedId(null);
  };
  const moveSelected = (by: 1 | -1) => {
    if (!current || readOnly || selectedIndex < 0) return;
    current.session.apply({ kind: "reorder", id: selectedId!, to: selectedIndex + by });
  };

  /** Widen back to the whole Capture. A step of its own, so Undo brings the crop back. */
  const removeCrop = () => {
    if (!current || readOnly || !size) return;
    // Setting the area explicitly (here: the whole Capture), so what grew it is forgotten in the same step.
    const { edit } = setAreaEdit(current.session.image, { x: 0, y: 0, ...size }, imageSettings.background);
    if (edit) current.session.apply(edit);
  };

  /** The Image section's Background: one undo step, kept with the image. */
  const chooseBackground = (next: Background) => {
    if (!current || readOnly) return;
    current.session.apply({ kind: "setBackground", background: next });
  };

  // The Mouse button: shows or hides the pointer recorded with the open image (an undo step, kept with the image), and
  // the choice sticks for the next Captures. An image without one, or no image at all, leaves only the latter.
  const mousePointer = image ? mousePointerOf(image) : null;
  const pointerShown = mousePointer?.shown ?? imageSettings.showMousePointer;
  const toggleMousePointer = () => {
    const shown = !pointerShown;
    setImageSettings((now) => ({ ...now, showMousePointer: shown }));
    bridge.setShowMousePointer(shown).catch(() => {});
    if (mousePointer) current?.session.apply({ kind: "setMousePointer", shown });
    else setStatus(`New captures will ${shown ? "show" : "hide"} the mouse pointer${image ? " (this image has none recorded)" : ""}`);
  };

  const copy = async () => {
    if (!current) return;
    try {
      await bridge.copyImage(await exportPng(current.session.image, renderForExport));
      setStatus("Copied");
    } catch (e) {
      setStatus(`Could not copy: ${String(e)}`);
    }
  };

  /**
   * Show a new image in the editor, made just now and saved to the Library at once as its newest entry: a blank canvas,
   * a Duplicate, or a picture from the clipboard. `note` leads the status line ("Duplicated. Saved to …").
   */
  const startNewImage = (made: AnnotatedImage, note = "", afterSaved?: (path: string) => Promise<void>) => {
    const entry = createEntry(made, new Date(), { note });
    openToken.current++; // an open that is still reading loses to the new image
    void currentRef.current?.persister.flush();
    setCurrent(entry);
    setScreen("editor");
    setSelection(NO_SELECTION);
    setStatus(`${note}Saving…`);
    entry.persister
      .start()
      .then(() => (afterSaved && entry.persister.path ? afterSaved(entry.persister.path) : undefined))
      .catch((e) => setStatus(`${note}Could not save to the Library: ${String(e)}`));
  };

  /** The "New Blank Canvas" button and Ctrl+N: an image with no screenshot, of the Settings' size, saved to the Library at once. */
  const newBlank = async () => {
    const { blankWidth, blankHeight, background } = imageSettingsRef.current;
    try {
      startNewImage(await createBlank({ width: blankWidth, height: blankHeight, background }));
    } catch (e) {
      setStatus(`Could not make a blank canvas: ${String(e)}`);
    }
  };

  /**
   * The "New From Clipboard" button: the picture on the clipboard becomes the Capture of a new image, as if it had been
   * captured here (it is already on the clipboard, so it is not copied again).
   */
  const newFromClipboard = async () => {
    let png: Uint8Array | null;
    try {
      const native = await bridge.readClipboardImage();
      if (native !== undefined) png = native;
      else {
        const file = await readClipboardImage();
        png = file ? await pictureAsPng(file) : null;
      }
    } catch {
      return setStatus("Could not read the clipboard");
    }
    if (!png) return setStatus("The clipboard has no picture to use");
    try {
      startNewImage(createFromCapture(png), "From the clipboard. ");
    } catch {
      setStatus("The clipboard picture could not be read as an image");
    }
  };

  /** The canvas menu's "Duplicate" and "Duplicate Original Image": a new image, opened at once. */
  const duplicateOpen = (original: boolean) => {
    const open = currentRef.current;
    if (!open) return;
    try {
      const copy = original ? originalOf(open.session.image) : duplicateOf(open.session.image);
      const source = open.persister.path;
      startNewImage(madeAt(copy, Date.now()), original ? "Duplicated the original image. " : "Duplicated. ", (path) =>
        source ? joinGroupOf(source, path) : Promise.resolve(),
      );
    } catch (e) {
      setStatus(`Could not duplicate: ${String(e)}`);
    }
  };

  /** The right-click menu's "Copy Original Image": the Capture as taken, with no Annotation, Crop or Background. */
  const copyOriginal = async () => {
    if (!current) return;
    try {
      await bridge.copyImage(current.session.image.capture);
      setStatus("Copied the original image");
    } catch (e) {
      setStatus(`Could not copy: ${String(e)}`);
    }
  };

  const saveAs = async () => {
    if (!current) return;
    try {
      // A plain Export (ADR 0004): never the Library file, which carries the Capture.
      const png = await exportPng(current.session.image, renderForExport);
      const path = await bridge.savePngAs(png, `${formatStamp(current.capturedAt)}.png`);
      if (path !== null) setStatus(`Saved a copy to ${path}`);
    } catch (e) {
      setStatus(`Could not save: ${String(e)}`);
    }
  };

  // --- Library: delete with Undo, copy, selection ----------------------------------------------------

  const del = useDeleteWithUndo({
    bridge,
    removeHistory: historyStore.remove,
    getOpen: () => currentRef.current,
    getImages: library.getImages,
    refresh: library.refresh,
    afterOpenDeleted: async (next) => {
      setCurrent(null);
      setSelectedId(null);
      if (next) await openImage(next);
    },
    open: openImage,
    report: setStatus,
  });
  const discard = del.discardOpen;

  // The open image's file was deleted in Explorer (the folder is the source of truth): let it go, without
  // writing it back, and show the next image.
  const previousImages = useRef<LibraryImage[]>([]);
  useEffect(() => {
    const before = previousImages.current;
    previousImages.current = library.images;
    const open = currentRef.current;
    const path = open?.persister.path;
    if (!open || !path || !library.loaded || library.images.some((i) => i.path === path)) return;
    let cancelled = false;
    // The list can be a moment behind (a file written just now): only a file that cannot be read is gone.
    bridge.readLibraryFile(path).then(
      () => {},
      () => {
        if (cancelled || currentRef.current !== open) return;
        open.persister.abandon();
        void historyStore.remove(path);
        setCurrent(null);
        setSelectedId(null);
        setStatus(`${fileName(path)} was deleted outside the app`);
        const next = neighbourAfterRemoval(before.some((i) => i.path === path) ? before : library.images, new Set([path]), path);
        if (next) void openImage(next).then(() => setStatus(`${fileName(path)} was deleted outside the app`));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [library.images, library.loaded, bridge, historyStore, openImage]);

  const clearSelection = () => setSelection(NO_SELECTION);
  // Keep the selection to images that still exist (deleted here, or in Explorer).
  useEffect(() => {
    const existing = new Set(library.images.map((i) => i.path));
    setSelection((now) => pruneSelection(now, existing));
  }, [library.images]);

  const onThumbnailClick = (event: React.MouseEvent, image: LibraryImage) => {
    const result = clickItem(selection, items, image.path, { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey }, current?.persister.path ?? null);
    if (result.kind === "select") {
      setSelection(result.selection);
    } else {
      setSelection(NO_SELECTION);
      void openImage(image.path);
    }
  };

  // --- Library groups (ADR 0013) -----------------------------------------------------------------------

  /** What the Strip and grid show: the listing with group writes still under way, arranged with groups kept together. */
  const shownImages = useMemo(() => groupActions.show(library.images), [groupActions, library.images]);
  const blocks = useMemo(() => arrangeLibrary(shownImages), [shownImages]);
  const groups = useMemo(() => groupsIn(shownImages), [shownImages]);
  const items = useMemo(() => pickItems(blocks), [blocks]);
  const imageAt = (path: string) => shownImages.find((i) => i.path === path);
  const selectedPaths = [...selection.selected];
  /** A right-click acts on the whole selection when it is on a selected image, else on that image alone. */
  const actedOn = (paths: readonly string[]) => (paths.every((p) => selection.selected.has(p)) ? selectedPaths : [...paths]);
  const runGroup = (plan: ReturnType<typeof planGroup>) => void groupActions.run(plan);
  const groupPaths = (paths: readonly string[]) => runGroup(planGroup(shownImages, paths, Date.now()));
  const removeFromGroup = (paths: readonly string[]) => runGroup(planRemove(shownImages, paths, Date.now()));
  const ungroup = (paths: readonly string[]) => runGroup(planUngroup(shownImages, paths));
  const addToGroup = (paths: readonly string[], id: string) => runGroup(planAddTo(shownImages, paths, id, Date.now()));
  const renameGroup = (group: LibraryGroup, name: string) => runGroup(planSettings(shownImages, group.record.id, { name }, Date.now()));
  const recolorGroup = (group: LibraryGroup, color: string | null) => runGroup(planSettings(shownImages, group.record.id, { color }, Date.now()));
  /** Collapse or expand: a view change, kept in the files but never in the Library history. */
  const setCollapsed = (group: LibraryGroup, collapsed: boolean) =>
    void groupActions.run(planSettings(shownImages, group.record.id, { collapsed }, Date.now()), { history: false });
  const offers = (paths: readonly string[]) => ({
    group: planGroup(shownImages, paths, 0, () => "") !== null,
    remove: paths.some((p) => groupOf(groups, imageAt(p))),
    ungroup: paths.some((p) => groupOf(groups, imageAt(p))),
  });
  /** The group of the image open in the editor, which "Add to …" offers. */
  const openGroup = groupOf(groups, current?.persister.path ? imageAt(current.persister.path) : undefined);

  /** A Duplicate joins its source's group (made right after it was saved). */
  const joinGroupOf = async (source: string, copy: string) => {
    const group = groupOf(groupsIn(groupActions.show(library.getImages())), library.getImages().find((i) => i.path === source));
    if (!group) return;
    const record: GroupRecord = { ...group.record, savedAt: Date.now() };
    await bridge.setLibraryGroups([{ path: copy, group: serializeGroup(record) }]).catch(() => []);
    await library.refresh();
  };

  const onStackClick = (event: React.MouseEvent, group: LibraryGroup) => {
    const ctrl = event.ctrlKey || event.metaKey;
    if (!ctrl && !event.shiftKey) return setCollapsed(group, false);
    const result = clickItem(selection, items, `group:${group.record.id}`, { ctrl, shift: event.shiftKey }, current?.persister.path ?? null);
    if (result.kind === "select") setSelection(result.selection);
  };

  const [groupSettings, setGroupSettings] = useState<{ x: number; y: number; id: string } | null>(null);
  const settingsGroup = groupSettings ? groups.get(groupSettings.id) : undefined;
  const savedColorList = useSavedColors(savedColors).map((c) => c.color);

  const [groupMenu, setGroupMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const closeGroupMenu = useCallback(() => setGroupMenu(null), []);
  const groupMenuItems = (group: LibraryGroup) => {
    const paths = actedOn(group.members.map((m) => m.path));
    return [
      { label: "Group settings…", onPick: () => setGroupSettings({ x: groupMenu!.x, y: groupMenu!.y, id: group.record.id }) },
      { label: group.record.collapsed ? "Expand" : "Collapse", onPick: () => setCollapsed(group, !group.record.collapsed) },
      ...(paths.length > group.members.length ? [{ label: `Group (${paths.length})`, disabled: !offers(paths).group, onPick: () => groupPaths(paths) }] : []),
      { label: "Ungroup", onPick: () => ungroup(group.members.map((m) => m.path)) },
      { label: `Delete (${paths.length})`, divided: true, onPick: () => void del.deletePaths(paths) },
    ];
  };
  const openGroupMenu = (event: React.MouseEvent, group: LibraryGroup) => setGroupMenu({ x: event.clientX, y: event.clientY, id: group.record.id });

  const blockHandlers = {
    onClick: onThumbnailClick,
    onCopy: (i: LibraryImage) => void copyLibraryImage(i),
    onDelete: (i: LibraryImage) => void del.deletePaths([i.path]),
    onMenu: (event: React.MouseEvent, image: LibraryImage) => openLibraryMenu(event, image),
    onStackClick,
    onGroupMenu: openGroupMenu,
    onToggleGroupCollapsed: (group: LibraryGroup) => setCollapsed(group, !group.record.collapsed),
    onRename: renameGroup,
  };
  const selectionBar =
    selection.selected.size > 0 ? (
      <SelectionButtons
        summary={selectionSummary(selection.selected, shownImages)}
        deleteLabel={selection.selected.size > 1 ? `Delete ${selection.selected.size}` : "Delete"}
        offers={offers(selectedPaths)}
        onGroup={() => groupPaths(selectedPaths)}
        onRemove={() => removeFromGroup(selectedPaths)}
        onUngroup={() => ungroup(selectedPaths)}
        onDelete={() => deleteSelection()}
        onClear={() => clearSelection()}
      />
    ) : null;

  /** Hover Copy: the file's finished picture as a plain Export (never the editable data, ADR 0004). */
  const copyLibraryImage = async (image: LibraryImage) => {
    try {
      // The open image may have an edit not saved yet.
      if (currentRef.current?.persister.path === image.path) await currentRef.current.persister.flush();
      const file = await bridge.readLibraryFile(image.path);
      await bridge.copyImage(stripEmbedded(file.png));
      setStatus("Copied");
    } catch (e) {
      setStatus(`Could not copy: ${String(e)}`);
    }
  };
  const deleteSelection = () => void del.deletePaths([...selection.selected]);

  // --- the Library's right-click menu ----------------------------------------------------------------

  /** A Library image as it stands: the open one from its edit session (with any edit not saved yet), else its file. */
  const libraryImageAt = async (path: string): Promise<{ image: AnnotatedImage; readOnly: boolean }> => {
    const open = currentRef.current;
    if (open && open.persister.path === path) return { image: open.session.image, readOnly: open.readOnly };
    const decoded = decodeLibraryPng((await bridge.readLibraryFile(path)).png);
    return { image: decoded, readOnly: decoded.readOnly };
  };
  /** Copy Original Image from the Library: the Capture as taken. */
  const copyLibraryOriginal = async (path: string) => {
    try {
      const { image: source } = await libraryImageAt(path);
      if (source.model.blank) return setStatus("A blank canvas has no original image");
      await bridge.copyImage(source.capture);
      setStatus("Copied the original image");
    } catch (e) {
      setStatus(`Could not copy: ${String(e)}`);
    }
  };
  /** Duplicate (or Duplicate Original Image) from the Library: saved as the newest entry, without switching images. */
  const duplicateLibraryImage = async (path: string, original: boolean) => {
    try {
      const { image: source, readOnly: newer } = await libraryImageAt(path);
      if (!original && newer) return setStatus("An image saved by a newer version of Sigil cannot be duplicated");
      const made = new Date();
      const copy = madeAt(original ? originalOf(source) : duplicateOf(source), made.getTime());
      const saved = await bridge.saveToLibrary(await encodeLibraryPng(copy, renderForExport), made);
      await joinGroupOf(path, saved);
      await library.refresh();
      setStatus(`${original ? "Duplicated the original image" : "Duplicated"}. Saved to ${saved}`);
    } catch (e) {
      setStatus(`Could not duplicate: ${String(e)}`);
    }
  };
  /** The thumbnail a right-click opened the menu on, and whether it is a blank canvas (null until its file is read). */
  const [libraryMenu, setLibraryMenu] = useState<{ x: number; y: number; path: string; blank: boolean | null } | null>(null);
  const closeLibraryMenu = useCallback(() => setLibraryMenu(null), []);
  const openLibraryMenu = (event: React.MouseEvent, at: LibraryImage) => {
    setLibraryMenu({ x: event.clientX, y: event.clientY, path: at.path, blank: null });
    libraryImageAt(at.path).then(
      ({ image: source }) => setLibraryMenu((now) => (now?.path === at.path ? { ...now, blank: source.model.blank === true } : now)),
      () => {},
    );
  };
  const libraryMenuItems = (path: string, blank: boolean | null) => {
    // On one image of a multi-selection only the group actions and Delete apply, to all of them (Andrew, Nov 2026).
    const many = selection.selected.size > 1 && selection.selected.has(path);
    const image = library.images.find((i) => i.path === path);
    const paths = actedOn([path]);
    const can = offers(paths);
    const count = paths.length > 1 ? ` (${paths.length})` : "";
    const own = groupOf(groups, imageAt(path));
    const addTo = openGroup && paths.some((p) => groupOf(groups, imageAt(p)) !== openGroup) ? openGroup : null;
    // Only what applies: a single image in no group gets none of these unless the open image is in a group.
    const groupItems = [
      ...(can.group ? [{ label: `Group${count}`, onPick: () => groupPaths(paths) }] : []),
      ...(addTo ? [{ label: `Add to “${groupLabel(addTo.record)}”${count}`, onPick: () => addToGroup(paths, addTo.record.id) }] : []),
      ...(can.remove ? [{ label: `Remove from group${count}`, onPick: () => removeFromGroup(paths) }] : []),
      ...(own ? [{ label: "Group settings…", onPick: () => setGroupSettings({ x: libraryMenu!.x, y: libraryMenu!.y, id: own.record.id }) }] : []),
    ].map((item, i) => (i === 0 ? { ...item, divided: true } : item));
    return [
      { label: "Open", disabled: many, onPick: () => (setSelection(NO_SELECTION), void openImage(path)) },
      { label: "Copy", disabled: many || !image, onPick: () => image && void copyLibraryImage(image) },
      { label: "Copy Original Image", disabled: many || blank !== false, onPick: () => void copyLibraryOriginal(path) },
      { label: "Duplicate", disabled: many, onPick: () => void duplicateLibraryImage(path, false) },
      { label: "Duplicate Original Image", disabled: many || blank !== false, onPick: () => void duplicateLibraryImage(path, true) },
      ...groupItems,
      { label: many ? `Delete${count}` : "Delete", divided: true, onPick: () => (many ? deleteSelection() : void del.deletePaths([path])) },
    ];
  };

  // --- paste: Ctrl+V with a picture on the clipboard (ticket 38) ------------------------------------

  /** Make `file` an image Annotation on the open image: refused, with a plain message, when it does not fit the limits. */
  const pasteImage = async (file: Blob) => {
    const entry = currentRef.current;
    if (!entry) return setStatus(NOTHING_OPEN_NOTICE);
    if (entry.readOnly) return setStatus(READ_ONLY_NOTICE);
    try {
      const bytes = await pictureAsPng(file);
      const existing = entry.session.image.model.annotations.filter((a) => a.type === "image").length;
      const checked = checkPastedImage(bytes, existing);
      if (!checked.ok) return setStatus(checked.message);
      const imageId = await imageIdFor(bytes);
      if (currentRef.current !== entry) return; // another image was shown while this was read
      const captureSize = readSize(entry.session.image.capture);
      // The part of the Capture on screen; with nothing laid out (or none visible) the whole Capture counts.
      const well = view.wellRef.current;
      const stage = well?.querySelector(".stage");
      const visible =
        well && stage ? visibleCaptureArea(well.getBoundingClientRect(), stage.getBoundingClientRect(), view.scale) : null;
      const box = placeImage(checked, captureSize, visible ?? { x: 0, y: 0, ...captureSize });
      entry.session.registerImage(imageId, bytes);
      const annotation: Annotation = { id: newAnnotationId(), type: "image", ...box, imageId, ...DEFAULT_IMAGE_STYLE };
      entry.session.apply({ kind: "add", annotation });
      // Selected, and a drawing tool that was active goes back to Select.
      setMode(returnToSelect);
      setSelectedId(annotation.id);
    } catch (e) {
      setStatus("The clipboard picture could not be read as an image");
    }
  };

  // --- copy and paste of Annotations: Ctrl+C with Annotations selected, Ctrl+V in this image or another ----------

  /** The Annotations last copied, and how many times they were pasted into each image (each paste lands further off). */
  const copiedRef = useRef<{ copied: CopiedAnnotations; pastes: Map<string, number> } | null>(null);
  const copySelectedAnnotations = () => {
    const entry = currentRef.current;
    if (!entry) return;
    const copied = copyAnnotations(entry.session.image, selectedIds, pasteTargetOf(entry));
    if (!copied) return;
    copiedRef.current = { copied, pastes: new Map() };
    // The system clipboard now holds "these Annotations" rather than whatever was there (a picture would win a paste).
    void navigator.clipboard?.writeText(COPIED_ANNOTATIONS_MARKER).catch(() => {});
    const count = copied.annotations.length;
    setStatus(`Copied ${count} Annotation${count === 1 ? "" : "s"}`);
  };
  /** Paste the copied Annotations into the open image: moved copies, on top and selected, as one Undo step. */
  const pasteAnnotations = () => {
    const clip = copiedRef.current;
    const entry = currentRef.current;
    if (!clip) return;
    if (!entry) return setStatus(NOTHING_OPEN_NOTICE);
    if (entry.readOnly) return setStatus(READ_ONLY_NOTICE);
    const target = pasteTargetOf(entry);
    const n = clip.pastes.get(target) ?? 0;
    const plan = planPaste(clip.copied, entry.session.image, pasteOffset(clip.copied, target, n), newAnnotationId);
    if (!plan.ok) return setStatus(plan.message);
    clip.pastes.set(target, n + 1);
    for (const [imageId, bytes] of Object.entries(plan.images)) entry.session.registerImage(imageId, bytes);
    limitNotice.current = null;
    entry.session.apply(plan.edit);
    // Selected, and a drawing tool that was active goes back to Select, as for a pasted picture.
    setMode(returnToSelect);
    setSelectedIds(plan.ids);
  };
  /** Whether a paste of `text` (the clipboard's text; null when it could not be read) means the copied Annotations. */
  const meansCopiedAnnotations = (text: string | null) =>
    copiedRef.current !== null && (text === null || text === "" || text === COPIED_ANNOTATIONS_MARKER);

  /** The right-click menu's "Paste": what Ctrl+V does with the clipboard, read on request. */
  const pasteFromClipboard = async () => {
    if (!currentRef.current) return setStatus(NOTHING_OPEN_NOTICE);
    if (currentRef.current.readOnly) return setStatus(READ_ONLY_NOTICE);
    let file: Blob | null = null;
    let readable = true;
    try {
      file = await readClipboardImage();
    } catch {
      readable = false;
    }
    if (file) return pasteImage(file);
    if (copiedRef.current) {
      const text = await (navigator.clipboard?.readText?.() ?? Promise.resolve(null)).catch(() => null);
      if (meansCopiedAnnotations(text)) return pasteAnnotations();
    }
    setStatus(readable ? "The clipboard has no picture to paste" : "Could not read the clipboard: use Ctrl+V instead");
  };
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const pasteRef = useRef({ pasteImage, pasteAnnotations, meansCopiedAnnotations });
  pasteRef.current = { pasteImage, pasteAnnotations, meansCopiedAnnotations };
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      // The full-window grid is not an editor; typing in a field or in a text box is a text paste.
      if (screenRef.current === "grid") return;
      if (isTypingTarget(event.target as HTMLElement | null) || isTypingTarget(document.activeElement as HTMLElement | null)) return;
      const file = imageOnClipboard(event.clipboardData);
      if (file) {
        // A picture on the clipboard was copied after the Annotations (copying them replaces it): the picture wins.
        event.preventDefault();
        void pasteRef.current.pasteImage(file);
        return;
      }
      // The Annotations copied here, when the clipboard still holds them; other text is not ours.
      const text = event.clipboardData ? event.clipboardData.getData("text/plain") : null;
      if (!pasteRef.current.meansCopiedAnnotations(text)) return;
      event.preventDefault();
      pasteRef.current.pasteAnnotations();
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  // --- keyboard: every key goes through the one shortcut table ------------------------------------

  const selectionSize = selection.selected.size;
  const keys = { laserPointerOn: mode.laserPointerOn, chooseTool, copy, copySelectedAnnotations, newBlank, cancelTyping: (from: EventTarget | null) => canvas?.cancelTyping(from) ?? false, discard, view, selectedId, hasImage: image !== null, selectedCount: selectedIds.length, undo, redo, deleteSelected, moveSelected, selectionSize, deleteSelection, clearSelection, libraryUndo: groupActions.undo, libraryRedo: groupActions.redo };
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = actionForKeyEvent(event, bindings);
      if (!action) return;
      // Typing in a text field or in the Text tool's box: bare keys are the text's, not shortcuts.
      const now = latest.current;
      if (isTypingTarget(event.target as HTMLElement | null) && !allowedWhileTyping(action, event)) {
        // Ctrl+Z in the box just placed takes the placing back; in any other field it stays that field's own.
        if (action === "editor.undo" && screenRef.current !== "grid" && now.cancelTyping(event.target)) event.preventDefault();
        return;
      }
      if (screenRef.current === "grid") {
        // The grid replaces the whole window: only leaving it and deleting what is selected apply there.
        if (action === "editor.deselect") setScreen("editor");
        else if ((action === "editor.delete" || action === "editor.deleteBackspace") && now.selectionSize > 0) now.deleteSelection();
        // The grid's Ctrl+Z / Ctrl+Y are the Library history's (group actions); the editor's stay the open image's.
        else if (action === "editor.undo") void now.libraryUndo();
        else if (action === "editor.redo" || action === "editor.redoAlt") void now.libraryRedo();
        else return;
        event.preventDefault();
        return;
      }
      if (action.startsWith("tool.")) {
        // A tool whose ticket has not landed has a row in the table but no button: its key does nothing.
        const id = action.slice("tool.".length);
        if (TOOLS.some((t) => t.id === id)) now.chooseTool(id);
        return;
      }
      switch (action) {
        case "editor.deselect":
          if (now.laserPointerOn) return; // the pointer is on: Escape does not pick a tool, which would switch it off
          now.clearSelection();
          now.chooseTool(SELECT_TOOL.id);
          break;
        case "editor.copy":
          // Ctrl+C copies the selected Annotations (for Ctrl+V); with nothing selected, the image.
          if (now.selectedCount > 0) now.copySelectedAnnotations();
          else if (now.hasImage) void now.copy();
          else return;
          break;
        case "editor.newBlank":
          void now.newBlank();
          break;
        case "editor.discard":
          void now.discard();
          break;
        case "editor.undo":
          now.undo();
          break;
        case "editor.redo":
        case "editor.redoAlt":
          now.redo();
          break;
        case "editor.delete":
        case "editor.deleteBackspace":
          // Thumbnails picked in the strip are what Delete means; otherwise it removes the selected Annotation.
          if (now.selectionSize > 0) now.deleteSelection();
          else now.deleteSelected();
          break;
        case "editor.bringForward":
          now.moveSelected(1);
          break;
        case "editor.sendBack":
          now.moveSelected(-1);
          break;
        case "view.fit":
          now.view.fit();
          break;
        case "view.actualSize":
          now.view.actualSize();
          break;
        case "view.zoomIn":
          now.view.zoomIn();
          break;
        case "view.zoomOut":
          now.view.zoomOut();
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bindings]);

  return (
    <div className="editor" data-checker={imageSettings.checkerboard}>
      {/* The grid covers the editor; the editor stays mounted (its canvas and view survive) but out of reach. */}
      <div className="editor-body" inert={screen === "grid"}>
        <header className="topbar">
          <strong>Sigil (Screenshot Annotation)</strong>
          <button className="secondary" onClick={() => void newBlank()} title={`New Blank Canvas (${keyLabel("editor.newBlank", bindings)})`}>
            <TopBarIcon kind="newBlank" />
            New Blank Canvas
          </button>
          <button className="secondary" onClick={() => void newFromClipboard()} title="A new capture of the picture on the clipboard">
            <TopBarIcon kind="clipboard" />
            New From Clipboard
          </button>
          <button className="secondary" onClick={() => void bridge.startCapture()}>
            <TopBarIcon kind="capture" />
            Capture
          </button>
          <DelayCapture bridge={bridge} />
          <button
            className="with-icon"
            aria-label="Show mouse pointer"
            aria-pressed={pointerShown}
            disabled={readOnly}
            title={`${pointerShown ? "Hide" : "Show"} the mouse pointer in ${mousePointer ? "this capture and new ones" : "new captures"}`}
            onClick={toggleMousePointer}
          >
            <TopBarIcon kind="mouse" />
            Mouse
          </button>
          <button
            onClick={undo}
            disabled={!current || readOnly || !current.session.canUndo}
            title={`Undo (${keyLabel("editor.undo", bindings)})`}
          >
            Undo
          </button>
          <button
            onClick={redo}
            disabled={!current || readOnly || !current.session.canRedo}
            title={`Redo (${keyLabel("editor.redo", bindings)})`}
          >
            Redo
          </button>
          <span className="spacer" />
          <button onClick={() => void discard()} disabled={!image}>
            Discard
          </button>
          <button onClick={() => void saveAs()} disabled={!image}>
            Save as PNG…
          </button>
          <button className="secondary" onClick={() => void copy()} disabled={!image}>
            <TopBarIcon kind="copy" />
            Copy
          </button>
          <button className="icon" aria-label="Settings" title="Settings" onClick={() => void bridge.openSettings()}>
            ⚙
          </button>
          <ThemeToggle theme={theme} onToggle={toggleTheme} />
        </header>
        <ToolColumn tools={TOOLS} active={tool} disabled={!image || readOnly} bindings={bindings} onPick={chooseTool} collapsed={imageSettings.toolColumnCollapsed} onToggleCollapsed={() => {
          const collapsed = !imageSettings.toolColumnCollapsed;
          setImageSettings((now) => ({ ...now, toolColumnCollapsed: collapsed }));
          bridge.setToolColumnCollapsed(collapsed).catch(() => {});
        }} laserPointer={{ on: mode.laserPointerOn, hotkey: laserPointerHotkey, onToggle: toggleLaserPointer }} />
        <main
          className="well"
          ref={view.wellRef}
          onContextMenu={(event) => {
            // Over the image only (not the empty well before a capture), and never on a text field in it.
            event.preventDefault();
            if (image && !isTypingTarget(event.target as HTMLElement)) setMenu({ x: event.clientX, y: event.clientY });
          }}>
          {image && imageUrl && size && area ? (
            <Stage
              key={current!.id}
              kit={kit}
              imageUrl={imageUrl}
              size={size}
              area={area}
              background={background}
              darkBackground={imageSettings.darkBackground}
              darkness={imageSettings.outsideDarkness}
              outsideRgb={theme === "dark" ? OUTSIDE_RGB.dark : OUTSIDE_RGB.light}
              showOutside={showOutside}
              textWidenRatio={imageSettings.textAutoWiden ? imageSettings.textMaxHeightRatio : null}
              textMinWidth={imageSettings.textMinWidth}
              margin={view.margin}
              scale={view.scale}
              interactive={!readOnly && !mode.laserPointerOn}
              events={events}
              onCanvas={setCanvas}
            />
          ) : hotkey ? (
            <p className="empty">Press {formatCombo(hotkey)} to capture</p>
          ) : null}
        </main>
        <SavedColorsContext.Provider value={savedColorsAccess}>
        <StylePanel
          kind={readOnly ? null : (styledKind ?? null)}
          selectedCount={selectedIds.length}
          style={panelStyle}
          onChange={restyle}
          textEditing={
            canvas && styledKind?.typedInPlace
              ? { selection: textSelection, onStyle: (patch) => canvas.styleTextSelection(patch), focusText: () => canvas.focusText() }
              : null
          }
          toolGroups={!selected && tool !== SELECT_TOOL.id ? styledKind?.toolGroups : undefined}
          image={
            // With the Select tool and nothing selected, and while the Crop tool is on: the image's own settings.
            image && !readOnly && ((tool === SELECT_TOOL.id && selectedIds.length === 0) || tool === CROP_TOOL.id)
              ? { background, onChange: chooseBackground }
              : null
          }
          crop={
            readOnly || (tool !== CROP_TOOL.id && !image?.model.crop)
              ? null
              : { active: tool === CROP_TOOL.id, hasCrop: !!image?.model.crop, onRemove: removeCrop }
          }
          toolOption={
            // About the ACTIVE TOOL (never the selected Annotation): only while a drawing tool is picked.
            readOnly || !styledKind
              ? null
              : {
                  label: "Return to Select after drawing",
                  checked: returnsToSelect(tool, behavior),
                  onChange: setReturnToSelect,
                  hidden: tool === SELECT_TOOL.id,
                }
          }
          arrange={
            readOnly || selectedIndex < 0
              ? null
              : {
                  canForward: selectedIndex < stackSize - 1,
                  canBack: selectedIndex > 0,
                  onForward: () => moveSelected(1),
                  onBack: () => moveSelected(-1),
                  onDelete: deleteSelected,
                  titles: {
                    forward: `Bring Forward (${keyLabel("editor.bringForward", bindings)})`,
                    back: `Send Back (${keyLabel("editor.sendBack", bindings)})`,
                    delete: `Delete (${keyLabel("editor.delete", bindings)})`,
                  },
                }
          }
        />
        </SavedColorsContext.Provider>
        <LibraryStrip
          {...blockHandlers}
          images={library.images}
          blocks={blocks}
          selectionBar={screen === "editor" ? selectionBar : null}
          loaded={library.loaded}
          loader={thumbnails}
          currentPath={current?.persister.path ?? null}
          selected={selection.selected}
          onShowAll={() => setScreen("grid")}
          collapsed={imageSettings.libraryStripCollapsed}
          onToggleCollapsed={() => {
            const collapsed = !imageSettings.libraryStripCollapsed;
            setImageSettings((now) => ({ ...now, libraryStripCollapsed: collapsed }));
            bridge.setLibraryStripCollapsed(collapsed).catch(() => {});
          }}
        />
        <footer className="statusbar">
          <span role="status">{status}</span>
          {image && (
            <span className="zoom" role="group" aria-label="Zoom">
              <button onClick={view.zoomOut} aria-label="Zoom out">
                −
              </button>
              <span className="zoom-level" aria-label="Zoom level">{Math.round(view.scale * 100)}%</span>
              <button onClick={view.zoomIn} aria-label="Zoom in">
                +
              </button>
              <button onClick={view.fit} aria-pressed={view.mode.kind === "fit"}>
                Fit
              </button>
              <button onClick={view.actualSize}>100%</button>
            </span>
          )}
        </footer>
      </div>
      {screen === "grid" && (
        <LibraryGrid
          {...blockHandlers}
          blocks={blocks}
          selectionBar={selectionBar}
          images={library.images}
          loaded={library.loaded}
          loader={thumbnails}
          currentPath={current?.persister.path ?? null}
          selected={selection.selected}
          hotkey={hotkey}
          now={new Date()}
          status={status}
          onBack={() => setScreen("editor")}
        />
      )}
      {menu && image && (
        <CanvasContextMenu
          at={menu}
          onClose={closeMenu}
          items={[
            { label: "Paste", hint: "Ctrl+V", disabled: readOnly, onPick: () => void pasteFromClipboard() },
            ...(selectedIds.length > 0
              ? [{ label: selectedIds.length === 1 ? "Copy Annotation" : "Copy Annotations", hint: keyLabel("editor.copy", bindings), onPick: copySelectedAnnotations }]
              : []),
            { label: "Copy", hint: selectedIds.length > 0 ? undefined : keyLabel("editor.copy", bindings), onPick: () => void copy() },
            { label: "Copy Original Image", disabled: image.model.blank === true, onPick: () => void copyOriginal() },
            { label: "Duplicate", divided: true, disabled: readOnly, onPick: () => duplicateOpen(false) },
            { label: "Duplicate Original Image", disabled: image.model.blank === true, onPick: () => duplicateOpen(true) },
          ]}
        />
      )}
      {libraryMenu && (
        <CanvasContextMenu name="Library image" at={libraryMenu} onClose={closeLibraryMenu} items={libraryMenuItems(libraryMenu.path, libraryMenu.blank)} />
      )}
      {groupMenu && groups.get(groupMenu.id) && (
        <CanvasContextMenu name="Library group" at={groupMenu} onClose={closeGroupMenu} items={groupMenuItems(groups.get(groupMenu.id)!)} />
      )}
      {groupSettings && settingsGroup && (
        <GroupSettings
          at={groupSettings}
          group={settingsGroup}
          colors={savedColorList}
          onRename={(name) => renameGroup(settingsGroup, name)}
          onColor={(color) => recolorGroup(settingsGroup, color)}
          onToggleCollapsed={() => setCollapsed(settingsGroup, !settingsGroup.record.collapsed)}
          onUngroup={() => ungroup(settingsGroup.members.map((m) => m.path))}
          onClose={() => setGroupSettings(null)}
        />
      )}
      {del.notice && <UndoNotice count={del.notice.count} onUndo={() => void del.undo()} />}
      {groupActions.notice && (
        <div className={del.notice ? "group-notice-slot stacked" : "group-notice-slot"}>
          <GroupNotice text={groupActions.notice.text} onUndo={groupActions.noticeUndo} />
        </div>
      )}
    </div>
  );
}

/** The small line icons on the top-bar buttons. Decorative: the button's text is its name. */
function TopBarIcon({ kind }: { kind: "newBlank" | "clipboard" | "capture" | "mouse" | "copy" }) {
  const common = { viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.7, "aria-hidden": true } as const;
  if (kind === "newBlank")
    return (
      <svg {...common}>
        <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
        <path d="M8 5.5v5M5.5 8h5" />
      </svg>
    );
  if (kind === "clipboard")
    return (
      <svg {...common}>
        <rect x="3" y="3" width="10" height="11.5" rx="1.5" />
        <path d="M6 3V2.5A.5.5 0 0 1 6.5 2h3a.5.5 0 0 1 .5.5V3M6 1.8h4v2.4H6z" />
        <path d="M5.5 11.5l2-2.2 1.4 1.4 1.6-1.9" />
      </svg>
    );
  if (kind === "capture")
    return (
      <svg {...common}>
        <path d="M2 5.5V3a1 1 0 0 1 1-1h2.5M10.5 2H13a1 1 0 0 1 1 1v2.5M14 10.5V13a1 1 0 0 1-1 1h-2.5M5.5 14H3a1 1 0 0 1-1-1v-2.5" />
        <circle cx="8" cy="8" r="2" />
      </svg>
    );
  if (kind === "mouse")
    return (
      <svg {...common}>
        <path d="M3.5 2l9 5.2-4 1-2.2 3.6z" strokeLinejoin="round" />
        <path d="M8.6 8.6l3.4 4.6" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg {...common}>
      <rect x="5" y="5" width="9" height="9" rx="1.5" />
      <path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" />
    </svg>
  );
}
