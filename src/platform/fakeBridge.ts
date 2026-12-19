import { encodeRgbaPng, readSize } from "../core/png";
import { changedAtOf, groupChunkOf, withGroupChunk } from "../core/annotatedImage";
import { cleanSavedColors, DEFAULT_SAVED_COLORS } from "../shared/savedColors";
import { BLANK_HEIGHT, BLANK_WIDTH, CANVAS_MARGIN, CROP_MARGIN, DEFAULT_IMAGE_SETTINGS, type ImageSettings, inRange, isDarkBackground, OUTSIDE_DARKNESS, sanitizeImageSettings, TEXT_MIN_WIDTH, TEXT_MAX_HEIGHT_RATIO } from "../shared/imageSettings";
import { DEFAULT_TOOL, type DrawingTool } from "../drawing/drawingState";
import { drawingHighlighterOpacityPercent } from "../drawing/drawingStyles";
import type { DrawingEdit } from "../drawing/toolbarState";
import { formatStamp } from "../shared/stamp";
import { demoHotkeyRefusal } from "../settings/hotkey";
import {
  DEFAULT_LASER_POINTER_SETTINGS,
  LASER_POINTER_SIZES,
  type CaptureResult,
  type LibraryFile,
  type LibraryItem,
  type OverlayOutcome,
  type OverlayPurpose,
  type OverlayRect,
  type PlatformBridge,
  type LaserPointerSettings,
  type LaserPointerView,
  type LaunchAtSignInBlock,
  type LibraryFolderStatus,
  type TierStatus,
  type PickedLibraryFolder,
} from "./bridge";

/**
 * A tier as the fake reports it, by name: "free", "trial" (10 days left), "premium" (Monthly, renewing in 20 days),
 * "unlimited", "expired" (Free, with the trial's Expired message waiting) or "offline" (Premium from the saved licence).
 */
export function fakeTier(name: string, now = Date.now()): TierStatus {
  const base: TierStatus = { tier: "free", plan: null, endsAt: null, trialDaysLeft: null, expiredNotice: null, offline: false };
  switch (name) {
    case "trial":
      return { ...base, tier: "trial", trialDaysLeft: 10 };
    case "premium":
      return { ...base, tier: "premium", plan: "monthly", endsAt: now + 20 * 86_400_000 };
    case "offline":
      return { ...base, tier: "premium", plan: "yearly", endsAt: now + 200 * 86_400_000, offline: true };
    case "expired":
      return { ...base, expiredNotice: "trial" };
    case "unlimited":
      return { ...base, tier: "unlimited" };
    default:
      return base;
  }
}

export interface SimulatedShot {
  width: number;
  height: number;
  rgba: ArrayLike<number>;
  capturedAt?: Date;
  /** What the platform's automatic clipboard copy did: "copied" puts the plain PNG on the fake clipboard. */
  clipboard?: "copied" | "failed";
}

export interface FakeBridge extends PlatformBridge {
  /** URLs passed to openUrl, in order. */
  readonly openedUrls: string[];
  /** Where movePointer put the mouse pointer, in order. */
  readonly pointerMoves: { x: number; y: number }[];
  /** PNGs written to the fake clipboard, in order. */
  readonly copiedImages: Uint8Array[];
  /** Library files written, in order (`path` is relative to the Library folder). */
  readonly libraryFiles: { path: string; bytes: Uint8Array }[];
  /** Files written by Save as PNG… in order. */
  readonly savedAs: { suggestedName: string; path: string; bytes: Uint8Array }[];
  /** Library paths moved to the Recycle Bin, in order (they leave `libraryFiles`). */
  readonly discardedPaths: string[];
  /** Every `setLibraryGroups` call, in order. */
  readonly groupWrites: { path: string; group: string | null }[][];
  /** Every auto-save `updateLibraryFile` call that succeeded, in order. */
  readonly libraryUpdates: { path: string; bytes: Uint8Array }[];
  /** Library paths moved to the Recycle Bin by a delete from the strip or grid, in order (not Discard). */
  readonly trashedPaths: string[];
  /** Library paths put back by Undo, in order (where they landed). */
  readonly restoredPaths: string[];
  /** Paths `getThumbnail` was asked for, in order. */
  readonly thumbnailRequests: string[];
  /** How many times the Library was listed. */
  readonly libraryListings: number;
  /** Like Explorer: drop a PNG into the Library folder. `path` defaults to a name made from `capturedAt`. */
  addLibraryFile(png: Uint8Array, options?: { path?: string; capturedAt?: Date }): string;
  /** Like Explorer: delete a file from the Library folder (no Recycle Bin bookkeeping here). */
  removeLibraryFile(path: string): void;
  /** The next `trashLibraryFiles` rejects with this message. */
  failNextTrash(message: string): void;
  /** The next `restoreLibraryFiles` restores nothing. */
  failNextRestore(): void;
  /** The next `updateLibraryFile` rejects with this message. */
  failNextLibraryUpdate(message: string): void;
  /** Undo history files by key (`modifiedAt`: ms since the epoch; tests may set it to age a file). Survive a reload in the browser build. */
  readonly historyFiles: Map<string, { text: string; modifiedAt: number }>;
  /** Seconds passed to `startDelayedCapture`, in order. */
  readonly delayedCaptures: number[];
  /** Drive the countdown badge like the platform does: show `remaining`, or null once it is over. */
  setCountdown(remaining: number | null): void;
  /** Launch at sign-in as stored (`fake.launchAtSignIn` in the fake storage; on for a fresh fake). */
  readonly launchAtSignIn: boolean;
  /** The next `setLaunchAtSignIn` rejects with this message (Windows refused the registry write). */
  failNextLaunchAtSignIn(message: string): void;
  /** Mimic the Store build's startup task being decided outside the app (null: the app decides). */
  setLaunchAtSignInBlock(block: LaunchAtSignInBlock | null): void;
  /** The tier as reported now. */
  readonly tier: TierStatus;
  /** Change the tier as Rust would (a purchase, the trial ending): every `onTierChanged` handler is told. */
  setTier(status: TierStatus): void;
  /** Whether the tutorial is stored as seen. */
  readonly tutorialSeen: boolean;
  /** How many times Settings > Show the tutorial again was used. */
  readonly tutorialReplays: number;
  /** The Library folder in use (`getLibraryFolder`). */
  readonly libraryFolder: string;
  /** What the next "Change folder…" picker answers (null: cancelled, the default). */
  answerLibraryFolderPicker(picked: PickedLibraryFolder | null): void;
  /** Mimic the chosen Library folder going missing (unplugged drive) or coming back. */
  setLibraryFolderMissing(missing: boolean): void;
  /** How many times "Open in Explorer" was used. */
  readonly libraryFolderOpened: number;
  /** How many times the tool styles were reset. */
  readonly toolStylesResets: number;
  /** The Saved colors as stored now. */
  readonly savedColors: string[];
  /** Start or end a capture on the overlay pages: an attempt number, or null for idle. */
  setOverlayAttempt(attempt: number | null): void;
  /** What the next eyedropper (`pickScreenColor`) answers: a color as if clicked, or null as if Esc (the default). */
  answerEyedropper(color: string | null): void;
  /** How many times the editor opened the eyedropper. */
  readonly eyedropperRequests: number;
  /** How many times the editor asked to open Settings (the gear button). */
  readonly settingsOpened: number;
  /** The next Save as PNG… behaves as if the user cancelled the dialog. */
  cancelNextSaveAs(): void;
  /** The next Discard rejects with this message. */
  failNextDiscard(message: string): void;
  /** Deliver a Capture as if the hotkey had been pressed. */
  simulateCapture(shot: SimulatedShot): void;
  /** Monitor indexes whose overlay asked for its frozen frame, in order. */
  readonly overlayFrameRequests: number[];
  /** Monitor indexes whose overlay asked for its window list, in order. */
  readonly overlayWindowRequests: number[];
  /** Monitor indexes whose overlay reported ready, in order. */
  readonly readyOverlays: number[];
  /** What the overlay finished with, in order. */
  readonly overlayOutcomes: OverlayOutcome[];
  /** Lines the overlay page wrote to the diagnostics log. */
  readonly overlayLogs: { message: string; fatal: boolean }[];
  /** How many times a drawing overlay asked to leave Drawing mode (Esc). */
  readonly drawingExits: number;
  /** The Drawing mode tool last chosen in this fake (Arrow in a fresh one). Only a record for tests: no window reads it at start. */
  readonly drawingTool: DrawingTool;
  /** Whether the toolbar's "Use apps" last made the overlays click-through, and every change in order. */
  readonly drawingClickThrough: boolean;
  readonly drawingClickThroughCalls: boolean[];
  /** The last size the toolbar asked for, in CSS pixels, and null before it asked. */
  readonly drawingToolbarSize: { width: number; height: number } | null;
  /** The monitors the toolbar's Undo button asked to undo, in order. */
  readonly drawingUndos: number[];
  /** Pretend an overlay on `monitor` drew, undid or redid a drawing. */
  pretendDrawingEdit(edit: DrawingEdit): void;
  /** Pretend a key on an overlay chose a tool. */
  pretendDrawingTool(tool: DrawingTool): void;
  /** Make the next `overlayFrame` call reject with this message. */
  failNextOverlayFrame(message: string): void;
  /** The registered capture hotkey (accelerator). */
  readonly hotkey: string;
  /** Whether the laser pointer hides the system arrow (true for a fresh fake) and Drawing mode's Highlighter opacity in percent (20 for a fresh fake). */
  readonly laserPointerHideCursor: boolean;
  readonly drawingHighlighterOpacity: number;
  /** The stored laser pointer look (`fake.laserPointerSettings` in the fake storage; red, Medium, ripple on for a fresh fake). */
  readonly laserPointerSettings: LaserPointerSettings;
  /** Whether the laser pointer is on. Not stored: a fresh fake (a reload) has it off, like the real app at start. */
  readonly laserPointerOn: boolean;
  /** Mimic the laser pointer hotkey or the tray item: flip the Laser pointer and tell the listeners. */
  pressLaserPointerHotkey(): void;
  /** Mimic a left click while the Laser pointer is on: the dot window shows its ripple. */
  clickLaserPointer(): void;
  /** Move the dot inside its window (the platform does this when the window is held back at a monitor's edge). */
  setLaserPointerDot(x: number, y: number): void;
  /** The registered demo-tool hotkeys. */
  readonly laserPointerHotkey: string;
  readonly drawingModeHotkey: string;
  readonly editorHotkey: string;
  /** Combinations "another app" owns; `setHotkey` reports a conflict for these. Mutable by tests. */
  readonly takenHotkeys: Set<string>;
  /** How many times the Windows Settings deep link to the Print Screen toggle was opened. */
  readonly keyboardSettingsOpened: number;
  /** Lines the Settings page wrote to the diagnostics log. */
  readonly settingsLogs: string[];
  /** Mimic the user flipping the Windows Print Screen toggle (true = still opens Snipping Tool). */
  setPrintScreenSnipping(enabled: boolean): void;
  /** Whether the one-time Print Screen notice was answered. */
  readonly printScreenNoticeDismissed: boolean;
  /** The stored magnifier setting (`fake.magnifier` in the fake storage; on for a fresh fake). */
  readonly magnifier: boolean;
  /** The stored image settings (`fake.imageSettings` in the fake storage; Transparent and Light for a fresh fake). */
  readonly imageSettings: ImageSettings;
  /** The stored tool styles (`fake.toolStyles` in the fake storage; empty for a fresh fake). */
  readonly toolStyles: Record<string, unknown>;
  /** The stored shortcut overrides (`fake.shortcuts` in the fake storage; empty for a fresh fake). */
  readonly shortcutOverrides: Record<string, unknown>;
}

/** Fake setting storage; the browser build passes localStorage so e2e reloads keep it. */
export type FakeStorage = Pick<Storage, "getItem" | "setItem">;

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

/** What `startCapture` produces unless a test says otherwise: a small gradient. */
function defaultShot(): SimulatedShot {
  const width = 64;
  const height = 48;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      rgba.set([x * 4, y * 5, 128, 255], (y * width + x) * 4);
    }
  }
  return { width, height, rgba };
}

export function createFakeBridge(
  options: {
    version?: string;
    /** Windows' PrintScreenKeyForSnippingEnabled reads as on (the default) or explicitly 0. */
    printScreenSnippingEnabled?: boolean;
    /** Pretend to be Windows 10 (default Windows 11): the Print Screen toggle's page and wording differ. */
    windows10?: boolean;
    /** Pretend to be the Microsoft Store build (default: the NSIS build). */
    packaged?: boolean;
    /** The tier to report (Microsoft Store ticket 08); default the Owner build's `unlimited`. See `fakeTier`. */
    tier?: TierStatus;
    /**
     * Whether the first-run tutorial was already seen (Microsoft Store ticket 15). Default true, so tests that are
     * not about the tutorial never meet it; pass false (or `?tutorial=1`) for a fresh install.
     */
    tutorialSeen?: boolean;
    /** Pretend to be the Owner build (the NSIS build with the `unlimited` feature; default: not). */
    ownerBuild?: boolean;
    /** The Raw Input listener for bare Print Screen cannot start (the backend then reports it as not registered). */
    rawInputFails?: boolean;
    storage?: FakeStorage;
    overlayFrames?: Record<number, { width: number; height: number }>;
    /** Windows per monitor (topmost first, native pixels local to the monitor); none by default. */
    overlayWindows?: Record<number, OverlayRect[]>;
    /**
     * Which capture the overlay pages are showing at the start: an attempt number (the default, 1: a
     * window opened for a capture) or null (a pre-warmed window sitting idle and hidden).
     */
    overlayAttempt?: number | null;
    /** Why the overlay pages are open: a capture (the default) or the eyedropper. */
    overlayPurpose?: OverlayPurpose;
  } = {},
): FakeBridge {
  const memory = new Map<string, string>();
  const store: FakeStorage = options.storage ?? {
    getItem: (k) => memory.get(k) ?? null,
    setItem: (k, v) => void memory.set(k, v),
  };
  let hotkey = store.getItem("fake.hotkey") ?? "ctrl+shift+s";
  let laserPointerHotkey = store.getItem("fake.laserPointerHotkey") ?? "alt+p";
  let drawingModeHotkey = store.getItem("fake.drawingModeHotkey") ?? "alt+d";
  let editorHotkey = store.getItem("fake.editorHotkey") ?? "alt+e";
  const takenHotkeys = new Set<string>();
  let keyboardSettingsOpened = 0;
  let snippingEnabled = options.printScreenSnippingEnabled ?? true;
  const settingsLogs: string[] = [];
  const overlayFrameRequests: number[] = [];
  const overlayWindowRequests: number[] = [];
  const readyOverlays: number[] = [];
  const overlayOutcomes: OverlayOutcome[] = [];
  const overlayLogs: { message: string; fatal: boolean }[] = [];
  let overlayFrameFailure: string | null = null;
  let eyedropperAnswer: string | null = null;
  let eyedropperRequests = 0;
  let overlayAttempt: number | null = options.overlayAttempt === undefined ? 1 : options.overlayAttempt;
  const overlayAttemptHandlers = new Set<(attempt: number | null) => void>();
  const delayedCaptures: number[] = [];
  let laserPointerOn = false;
  const laserPointerStateHandlers = new Set<(on: boolean) => void>();
  const laserPointerViewHandlers = new Set<(view: LaserPointerView) => void>();
  const laserPointerRippleHandlers = new Set<() => void>();
  let laserPointerDot = { dotX: 48, dotY: 48 };
  const readLaserPointerSettings = (): LaserPointerSettings => {
    try {
      const stored = JSON.parse(store.getItem("fake.laserPointerSettings") ?? "null") as Partial<LaserPointerSettings> | null;
      return {
        color: typeof stored?.color === "string" && /^#[0-9a-f]{6}$/i.test(stored.color) ? stored.color.toLowerCase() : DEFAULT_LASER_POINTER_SETTINGS.color,
        size: LASER_POINTER_SIZES.find((s) => s === stored?.size) ?? DEFAULT_LASER_POINTER_SETTINGS.size,
        ripple: typeof stored?.ripple === "boolean" ? stored.ripple : DEFAULT_LASER_POINTER_SETTINGS.ripple,
      };
    } catch {
      return DEFAULT_LASER_POINTER_SETTINGS;
    }
  };
  const readHideCursor = (): boolean => store.getItem("fake.laserPointerHideCursor") !== "false";
  const readHighlighterOpacity = (): number => {
    try {
      return drawingHighlighterOpacityPercent(JSON.parse(store.getItem("fake.drawingHighlighterOpacity") ?? "null"));
    } catch {
      return drawingHighlighterOpacityPercent(undefined);
    }
  };
  const laserPointerView = (): LaserPointerView => ({ ...readLaserPointerSettings(), ...laserPointerDot });
  const publishLaserPointerOn = (on: boolean) => {
    laserPointerOn = on;
    laserPointerStateHandlers.forEach((handler) => handler(on));
  };
  let countdown: number | null = null;
  const countdownHandlers = new Set<(remaining: number | null) => void>();
  let launchFailure: string | null = null;
  let launchBlock: LaunchAtSignInBlock | null = null;
  let libraryFolderOpened = 0;
  const readTutorialSeen = () => {
    const stored = store.getItem("fake.tutorialSeen");
    return stored === null ? (options.tutorialSeen ?? true) : stored === "true";
  };
  let tutorialReplays = 0;
  let tier: TierStatus = options.tier ?? fakeTier("unlimited");
  const tierHandlers = new Set<(status: TierStatus) => void>();
  const tutorialReplayHandlers = new Set<() => void>();
  const DEFAULT_LIBRARY_FOLDER = "C:\\Users\\fake\\Pictures\\Sigil (Screenshot Annotation)";
  let chosenLibraryFolder: string | null = null;
  let libraryFolderMissing = false;
  let nextPickedFolder: PickedLibraryFolder | null = null;
  const libraryFolderStatus = (): LibraryFolderStatus =>
    chosenLibraryFolder === null
      ? { folder: DEFAULT_LIBRARY_FOLDER, custom: false, missing: null }
      : libraryFolderMissing
        ? { folder: DEFAULT_LIBRARY_FOLDER, custom: false, missing: chosenLibraryFolder }
        : { folder: chosenLibraryFolder, custom: true, missing: null };
  let toolStylesResets = 0;
  let drawingExits = 0;
  let drawingTool: DrawingTool = DEFAULT_TOOL;
  let drawingClickThrough = false;
  const drawingClickThroughCalls: boolean[] = [];
  let drawingToolbarSize: { width: number; height: number } | null = null;
  const drawingUndos: number[] = [];
  const drawingToolHandlers = new Set<(tool: DrawingTool) => void>();
  const drawingEditHandlers = new Set<(edit: DrawingEdit) => void>();
  const drawingUndoHandlers = new Set<(monitor: number) => void>();
  const subscribe = <T,>(handlers: Set<(value: T) => void>, handler: (value: T) => void) => {
    handlers.add(handler);
    return async () => {
      handlers.delete(handler);
    };
  };
  const publishDrawingTool = (tool: DrawingTool) => {
    drawingTool = tool;
    drawingToolHandlers.forEach((handler) => handler(tool));
  };
  const toolStylesResetHandlers = new Set<() => void>();
  const savedColorsHandlers = new Set<(colors: string[]) => void>();
  const readSavedColors = (): string[] => {
    const raw = store.getItem("fake.savedColors");
    return raw === null ? [...DEFAULT_SAVED_COLORS] : cleanSavedColors(JSON.parse(raw));
  };
  const magnifierHandlers = new Set<(enabled: boolean) => void>();
  const shortcutHandlers = new Set<(overrides: Record<string, unknown>) => void>();
  const readShortcuts = () => JSON.parse(store.getItem("fake.shortcuts") ?? "{}") as Record<string, unknown>;
  // Another browser tab on the same localStorage stands for another window: tell this one too.
  if (options.storage && typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
      if (event.key === "fake.shortcuts") shortcutHandlers.forEach((handler) => handler(readShortcuts()));
    });
  }
  const imageSettingsHandlers = new Set<(settings: ImageSettings) => void>();
  const readImageSettings = (): ImageSettings => {
    try {
      return sanitizeImageSettings(JSON.parse(store.getItem("fake.imageSettings") ?? "null"));
    } catch {
      return DEFAULT_IMAGE_SETTINGS;
    }
  };
  const writeImageSettings = (settings: ImageSettings) => {
    store.setItem("fake.imageSettings", JSON.stringify(settings));
    imageSettingsHandlers.forEach((handler) => handler(settings));
  };
  const openedUrls: string[] = [];
  const pointerMoves: { x: number; y: number }[] = [];
  const copiedImages: Uint8Array[] = [];
  const libraryFiles: { path: string; bytes: Uint8Array }[] = [];
  const libraryUpdates: { path: string; bytes: Uint8Array }[] = [];
  const groupWrites: { path: string; group: string | null }[][] = [];
  // When each Library file was last written (ms since the epoch, strictly increasing so a rewrite
  // always changes it); the thumbnail of a file is made again when this changes.
  const writtenAt = new Map<string, number>();
  let writeCounter = 0;
  const nextWriteTime = () => (writeCounter = Math.max(writeCounter + 1, Date.now()));
  const libraryChangeHandlers = new Set<() => void>();
  // Like the real watcher, tell listeners after any change to the folder (ours or "Explorer's").
  const libraryChanged = () => queueMicrotask(() => libraryChangeHandlers.forEach((handler) => handler()));
  const trashedPaths: string[] = [];
  const restoredPaths: string[] = [];
  const thumbnailRequests: string[] = [];
  let libraryListings = 0;
  let trashFailure: string | null = null;
  let restoreFails = false;
  // Copies kept for Undo of a delete, like the real platform's.
  const stash = new Map<string, Uint8Array>();
  let libraryUpdateFailure: string | null = null;
  let settingsOpened = 0;
  const savedAs: FakeBridge["savedAs"] = [];
  const discardedPaths: string[] = [];
  // With a persistent store (the browser build), Library files survive a page reload, like the real
  // Library survives a restart.
  const persistLibrary = () => {
    libraryChanged();
    try {
      store.setItem(
        "fake.library",
        JSON.stringify(libraryFiles.map((f) => ({ path: f.path, b64: toBase64(f.bytes), at: writtenAt.get(f.path) ?? 0 }))),
      );
    } catch {
      // Over the browser's storage quota (big test Captures): the Library then simply does not survive a reload.
    }
  };
  try {
    const saved = JSON.parse(store.getItem("fake.library") ?? "[]") as { path: string; b64: string; at: number }[];
    for (const f of saved) {
      libraryFiles.push({ path: f.path, bytes: fromBase64(f.b64) });
      writtenAt.set(f.path, f.at);
      writeCounter = Math.max(writeCounter, f.at);
    }
  } catch {
    // An unreadable store is an empty Library.
  }
  // Undo history files, kept like the Library so a reload in the browser build still finds them.
  const historyFiles: FakeBridge["historyFiles"] = new Map();
  try {
    const saved = JSON.parse(store.getItem("fake.history") ?? "[]") as [string, { text: string; modifiedAt: number }][];
    for (const [key, file] of saved) historyFiles.set(key, file);
  } catch {
    // An unreadable store is no history.
  }
  const persistHistory = () => {
    try {
      store.setItem("fake.history", JSON.stringify([...historyFiles]));
    } catch {
      // Over the browser's quota: history then does not survive a reload.
    }
  };
  let cancelSaveAs = false;
  let discardFailure: string | null = null;
  const handlers = new Set<(capture: CaptureResult) => void>();
  const undelivered: CaptureResult[] = [];

  const deliver = (capture: CaptureResult) => {
    if (handlers.size === 0) undelivered.push(capture);
    handlers.forEach((handler) => handler(capture));
  };
  const simulateCapture = (shot: SimulatedShot) => {
    const png = encodeRgbaPng(shot.width, shot.height, Uint8Array.from(shot.rgba));
    if (shot.clipboard === "copied") copiedImages.push(png);
    deliver({
      width: shot.width,
      height: shot.height,
      capturedAt: shot.capturedAt ?? new Date(),
      png,
      clipboard: shot.clipboard,
    });
  };

  return {
    openedUrls,
    copiedImages,
    libraryFiles,
    savedAs,
    discardedPaths,
    historyFiles,
    libraryUpdates,
    groupWrites,
    failNextLibraryUpdate: (message) => {
      libraryUpdateFailure = message;
    },
    get settingsOpened() {
      return settingsOpened;
    },
    cancelNextSaveAs: () => {
      cancelSaveAs = true;
    },
    failNextDiscard: (message) => {
      discardFailure = message;
    },
    simulateCapture,
    overlayFrameRequests,
    overlayWindowRequests,
    readyOverlays,
    overlayOutcomes,
    overlayLogs,
    failNextOverlayFrame: (message) => {
      overlayFrameFailure = message;
    },
    get hotkey() {
      return hotkey;
    },
    get laserPointerHotkey() {
      return laserPointerHotkey;
    },
    get drawingModeHotkey() {
      return drawingModeHotkey;
    },
    get editorHotkey() {
      return editorHotkey;
    },
    takenHotkeys,
    settingsLogs,
    setPrintScreenSnipping: (enabled) => {
      snippingEnabled = enabled;
    },
    get printScreenNoticeDismissed() {
      return store.getItem("fake.printScreenNoticeDismissed") === "1";
    },
    get keyboardSettingsOpened() {
      return keyboardSettingsOpened;
    },
    getHotkey: async () => {
      const rawInputFailed = options.rawInputFails === true && hotkey === "PrintScreen";
      return { accelerator: hotkey, registered: !rawInputFailed, rawInputFailed };
    },
    setHotkey: async (accelerator) => {
      if (accelerator === hotkey) return { ok: true };
      if (takenHotkeys.has(accelerator)) return { ok: false, reason: "conflict" };
      if ([laserPointerHotkey, drawingModeHotkey, editorHotkey].some((d) => d.toLowerCase() === accelerator.toLowerCase()))
        return { ok: false, reason: "demo-hotkey" };
      hotkey = accelerator;
      store.setItem("fake.hotkey", accelerator);
      return { ok: true };
    },
    getDemoHotkeys: async () => ({
      laserPointer: laserPointerHotkey,
      drawingMode: drawingModeHotkey,
      editor: editorHotkey,
      laserPointerRegistered: true,
      drawingModeRegistered: true,
      editorRegistered: true,
    }),
    setDemoHotkey: async (action, accelerator) => {
      const all = { laserPointer: laserPointerHotkey, drawingMode: drawingModeHotkey, editor: editorHotkey };
      const others = Object.entries(all).filter(([name]) => name !== action).map(([, key]) => key);
      if (accelerator === all[action]) return { ok: true };
      const refusal = demoHotkeyRefusal(accelerator, hotkey, others);
      if (refusal !== null) return { ok: false, reason: refusal };
      if (takenHotkeys.has(accelerator)) return { ok: false, reason: "conflict" };
      if (action === "laserPointer") laserPointerHotkey = accelerator;
      else if (action === "drawingMode") drawingModeHotkey = accelerator;
      else editorHotkey = accelerator;
      store.setItem(`fake.${action}Hotkey`, accelerator);
      return { ok: true };
    },
    get laserPointerSettings() {
      return readLaserPointerSettings();
    },
    get laserPointerOn() {
      return laserPointerOn;
    },
    pressLaserPointerHotkey: () => publishLaserPointerOn(!laserPointerOn),
    clickLaserPointer: () => {
      if (laserPointerOn && readLaserPointerSettings().ripple) laserPointerRippleHandlers.forEach((handler) => handler());
    },
    setLaserPointerDot: (x, y) => {
      laserPointerDot = { dotX: x, dotY: y };
      const view = laserPointerView();
      laserPointerViewHandlers.forEach((handler) => handler(view));
    },
    getLaserPointerSettings: async () => readLaserPointerSettings(),
    setLaserPointerSettings: async (settings) => {
      store.setItem("fake.laserPointerSettings", JSON.stringify(settings));
      const view = laserPointerView();
      laserPointerViewHandlers.forEach((handler) => handler(view));
    },
    get laserPointerHideCursor() {
      return readHideCursor();
    },
    get drawingHighlighterOpacity() {
      return readHighlighterOpacity();
    },
    getLaserPointerHideCursor: async () => readHideCursor(),
    setLaserPointerHideCursor: async (hide) => {
      store.setItem("fake.laserPointerHideCursor", JSON.stringify(hide));
    },
    getDrawingHighlighterOpacity: async () => readHighlighterOpacity(),
    setDrawingHighlighterOpacity: async (percent) => {
      store.setItem("fake.drawingHighlighterOpacity", JSON.stringify(drawingHighlighterOpacityPercent(percent)));
    },
    getLaserPointer: async () => laserPointerOn,
    setLaserPointer: async (on) => {
      if (on !== laserPointerOn) publishLaserPointerOn(on);
    },
    onLaserPointer: async (handler) => {
      laserPointerStateHandlers.add(handler);
      return () => {
        laserPointerStateHandlers.delete(handler);
      };
    },
    getLaserPointerView: async () => laserPointerView(),
    onLaserPointerView: async (handler) => {
      laserPointerViewHandlers.add(handler);
      return () => {
        laserPointerViewHandlers.delete(handler);
      };
    },
    onLaserPointerRipple: async (handler) => {
      laserPointerRippleHandlers.add(handler);
      return () => {
        laserPointerRippleHandlers.delete(handler);
      };
    },
    getPrintScreenNotice: async () => ({
      snippingEnabled,
      dismissed: store.getItem("fake.printScreenNoticeDismissed") === "1",
      windows10: options.windows10 ?? false,
    }),
    dismissPrintScreenNotice: async () => store.setItem("fake.printScreenNoticeDismissed", "1"),
    logSettings: async (message) => {
      settingsLogs.push(message);
    },
    openKeyboardSettings: async () => {
      keyboardSettingsOpened++;
    },
    getVersion: async () => options.version ?? "0.0.0-fake",
    isPackaged: async () => options.packaged ?? false,
    isOwnerBuild: async () => options.ownerBuild ?? false,
    openUrl: async (url) => {
      openedUrls.push(url);
    },
    pointerMoves,
    movePointer: async (x, y) => {
      pointerMoves.push({ x, y });
    },
    startCapture: async () => simulateCapture(defaultShot()),
    delayedCaptures,
    startDelayedCapture: async (seconds) => {
      delayedCaptures.push(seconds);
    },
    getCountdown: async () => countdown,
    onCountdown: async (handler) => {
      countdownHandlers.add(handler);
      return () => {
        countdownHandlers.delete(handler);
      };
    },
    setCountdown: (remaining) => {
      countdown = remaining;
      countdownHandlers.forEach((handler) => handler(remaining));
    },
    onCapture: async (handler) => {
      handlers.add(handler);
      undelivered.splice(0).forEach(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    // No native clipboard in the browser: the editor reads it through the webview.
    readClipboardImage: async () => undefined,
    copyImage: async (png) => {
      copiedImages.push(png);
    },
    saveToLibrary: async (png, capturedAt) => {
      const stamp = formatStamp(capturedAt);
      let path = `${stamp.slice(0, 7)}\\${stamp}.png`;
      for (let n = 2; libraryFiles.some((f) => f.path === path); n++) {
        path = `${stamp.slice(0, 7)}\\${stamp}-${n}.png`;
      }
      libraryFiles.push({ path, bytes: png });
      writtenAt.set(path, nextWriteTime());
      persistLibrary();
      return path;
    },
    updateLibraryFile: async (path, png) => {
      if (libraryUpdateFailure !== null) {
        const message = libraryUpdateFailure;
        libraryUpdateFailure = null;
        throw new Error(message);
      }
      // Like the real Library: replaces an existing file, never creates one.
      const file = libraryFiles.find((f) => f.path === path);
      if (!file) throw new Error("not a file in the Library");
      // Like the real Library: the group record already in the file is kept (the editor never writes one).
      // Like `keep_group` in Rust, the bytes are stored as sent when there is no record to keep.
      const group = groupChunkOf(file.bytes);
      if (group !== null) png = withGroupChunk(png, group);
      file.bytes = png;
      writtenAt.set(path, nextWriteTime());
      libraryUpdates.push({ path, bytes: png });
      persistLibrary();
    },
    listLibrary: async (): Promise<LibraryItem[]> => {
      libraryListings++;
      return libraryFiles.map((f) => {
        const size = readSize(f.bytes);
        return {
          path: f.path,
          modifiedMs: writtenAt.get(f.path) ?? 0,
          createdMs: null,
          changedMs: changedAtOf(f.bytes),
          group: groupChunkOf(f.bytes),
          bytes: f.bytes.length,
          width: size.width,
          height: size.height,
        };
      });
    },
    setLibraryGroups: async (changes) => {
      const written: string[] = [];
      for (const { path, group } of changes) {
        const file = libraryFiles.find((f) => f.path === path);
        if (!file) continue;
        file.bytes = withGroupChunk(file.bytes, group);
        writtenAt.set(path, nextWriteTime());
        written.push(path);
      }
      groupWrites.push(changes);
      persistLibrary();
      return written;
    },
    readLibraryFile: async (path): Promise<LibraryFile> => {
      const file = libraryFiles.find((f) => f.path === path);
      if (!file) throw new Error("not a file in the Library");
      return { path: file.path, png: file.bytes };
    },
    getThumbnail: async (path) => {
      thumbnailRequests.push(path);
      const file = libraryFiles.find((f) => f.path === path);
      if (!file) throw new Error("not a file in the Library");
      return file.bytes; // the real one is smaller; the picture is the same
    },
    trashLibraryFiles: async (paths) => {
      if (trashFailure !== null) {
        const message = trashFailure;
        trashFailure = null;
        throw new Error(message);
      }
      const moved: string[] = [];
      for (const path of paths) {
        const index = libraryFiles.findIndex((f) => f.path === path);
        if (index < 0) continue;
        stash.set(path, libraryFiles[index]!.bytes);
        libraryFiles.splice(index, 1);
        writtenAt.delete(path);
        trashedPaths.push(path);
        moved.push(path);
      }
      if (moved.length > 0) persistLibrary();
      return moved;
    },
    restoreLibraryFiles: async (paths) => {
      if (restoreFails) {
        restoreFails = false;
        return [];
      }
      const restored: { from: string; to: string }[] = [];
      for (const from of paths) {
        const bytes = stash.get(from);
        if (!bytes) continue;
        let to = from;
        for (let n = 2; libraryFiles.some((f) => f.path === to); n++) to = from.replace(/\.png$/i, `-${n}.png`);
        libraryFiles.push({ path: to, bytes });
        writtenAt.set(to, nextWriteTime());
        stash.delete(from);
        restoredPaths.push(to);
        restored.push({ from, to });
      }
      if (restored.length > 0) persistLibrary();
      return restored;
    },
    forgetTrashedFiles: async (paths) => {
      paths.forEach((p) => stash.delete(p));
    },
    onLibraryChanged: async (handler) => {
      libraryChangeHandlers.add(handler);
      return () => {
        libraryChangeHandlers.delete(handler);
      };
    },
    trashedPaths,
    restoredPaths,
    thumbnailRequests,
    get libraryListings() {
      return libraryListings;
    },
    addLibraryFile: (png, opts = {}) => {
      const stamp = formatStamp(opts.capturedAt ?? new Date());
      let path = opts.path ?? `${stamp.slice(0, 7)}\\${stamp}.png`;
      for (let n = 2; libraryFiles.some((f) => f.path === path); n++) path = path.replace(/(-\d+)?\.png$/i, `-${n}.png`);
      libraryFiles.push({ path, bytes: png });
      writtenAt.set(path, nextWriteTime());
      persistLibrary();
      return path;
    },
    removeLibraryFile: (path) => {
      const index = libraryFiles.findIndex((f) => f.path === path);
      if (index < 0) return;
      libraryFiles.splice(index, 1);
      writtenAt.delete(path);
      persistLibrary();
    },
    failNextTrash: (message) => {
      trashFailure = message;
    },
    failNextRestore: () => {
      restoreFails = true;
    },
    openSettings: async () => {
      settingsOpened++;
    },
    get launchAtSignIn() {
      return store.getItem("fake.launchAtSignIn") !== "0";
    },
    // Like Windows' startup task: turned off by the user in Windows reads as off, whatever was stored.
    getLaunchAtSignIn: async () => launchBlock !== "user" && store.getItem("fake.launchAtSignIn") !== "0",
    setLaunchAtSignIn: async (enabled) => {
      if (launchFailure !== null) {
        const message = launchFailure;
        launchFailure = null;
        throw new Error(message);
      }
      store.setItem("fake.launchAtSignIn", enabled ? "1" : "0");
    },
    failNextLaunchAtSignIn: (message) => {
      launchFailure = message;
    },
    getLaunchAtSignInBlock: async () => launchBlock,
    setLaunchAtSignInBlock: (block) => {
      launchBlock = block;
    },
    get tier() {
      return tier;
    },
    setTier: (status) => {
      tier = status;
      tierHandlers.forEach((handler) => handler(status));
    },
    getTier: async () => tier,
    onTierChanged: async (handler) => {
      tierHandlers.add(handler);
      return () => {
        tierHandlers.delete(handler);
      };
    },
    acknowledgeExpiredNotice: async () => {
      if (tier.expiredNotice === null) return;
      tier = { ...tier, expiredNotice: null };
      tierHandlers.forEach((handler) => handler(tier));
    },
    get tutorialSeen() {
      return readTutorialSeen();
    },
    get tutorialReplays() {
      return tutorialReplays;
    },
    getTutorialSeen: async () => readTutorialSeen(),
    setTutorialSeen: async (seen) => {
      store.setItem("fake.tutorialSeen", String(seen));
    },
    replayTutorial: async () => {
      tutorialReplays++;
      store.setItem("fake.tutorialSeen", "false");
      tutorialReplayHandlers.forEach((handler) => handler());
    },
    onTutorialReplay: async (handler) => {
      tutorialReplayHandlers.add(handler);
      return () => {
        tutorialReplayHandlers.delete(handler);
      };
    },
    get libraryFolder() {
      return libraryFolderStatus().folder;
    },
    answerLibraryFolderPicker: (picked) => {
      nextPickedFolder = picked;
    },
    setLibraryFolderMissing: (missing) => {
      libraryFolderMissing = missing;
    },
    getLibraryFolderStatus: async () => libraryFolderStatus(),
    pickLibraryFolder: async () => {
      const picked = nextPickedFolder;
      nextPickedFolder = null;
      return picked;
    },
    setLibraryFolder: async (folder) => {
      if (folder !== null && /readonly/i.test(folder)) throw new Error(`Sigil cannot save into ${folder}: access denied`);
      chosenLibraryFolder = folder === null || folder.toLowerCase() === DEFAULT_LIBRARY_FOLDER.toLowerCase() ? null : folder;
      libraryFolderMissing = false;
      return libraryFolderStatus();
    },
    get libraryFolderOpened() {
      return libraryFolderOpened;
    },
    getLibraryFolder: async () => libraryFolderStatus().folder,
    openLibraryFolder: async () => {
      libraryFolderOpened++;
    },
    get toolStylesResets() {
      return toolStylesResets;
    },
    resetToolStyles: async () => {
      toolStylesResets++;
      store.setItem("fake.toolStyles", "{}");
      toolStylesResetHandlers.forEach((handler) => handler());
    },
    onToolStylesReset: async (handler) => {
      toolStylesResetHandlers.add(handler);
      return () => {
        toolStylesResetHandlers.delete(handler);
      };
    },
    overlayAttempt: async () => overlayAttempt,
    overlayPurpose: async () => options.overlayPurpose ?? "capture",
    pickScreenColor: async () => {
      eyedropperRequests++;
      const answer = eyedropperAnswer;
      eyedropperAnswer = null;
      return answer;
    },
    answerEyedropper: (color) => {
      eyedropperAnswer = color;
    },
    get eyedropperRequests() {
      return eyedropperRequests;
    },
    onOverlayAttempt: async (handler) => {
      overlayAttemptHandlers.add(handler);
      return () => {
        overlayAttemptHandlers.delete(handler);
      };
    },
    setOverlayAttempt: (attempt) => {
      overlayAttempt = attempt;
      overlayAttemptHandlers.forEach((handler) => handler(attempt));
    },
    overlayFrame: async (monitor) => {
      overlayFrameRequests.push(monitor);
      if (overlayFrameFailure !== null) {
        const message = overlayFrameFailure;
        overlayFrameFailure = null;
        throw new Error(message);
      }
      // A small gradient; the overlay stretches it over its window, so only the native size matters.
      const { width, height } = options.overlayFrames?.[monitor] ?? { width: 640, height: 360 };
      const shot = defaultShot();
      return { width, height, png: encodeRgbaPng(shot.width, shot.height, Uint8Array.from(shot.rgba)) };
    },
    overlayWindows: async (monitor) => {
      overlayWindowRequests.push(monitor);
      return options.overlayWindows?.[monitor] ?? [];
    },
    overlayReady: async (monitor) => {
      readyOverlays.push(monitor);
    },
    finishOverlay: async (outcome) => {
      overlayOutcomes.push(outcome);
    },
    logOverlay: async (message, fatal = false) => {
      overlayLogs.push({ message, fatal });
    },
    get drawingExits() {
      return drawingExits;
    },
    exitDrawingMode: async () => {
      drawingExits++;
    },
    get drawingTool() {
      return drawingTool;
    },
    get drawingClickThrough() {
      return drawingClickThrough;
    },
    get drawingClickThroughCalls() {
      return drawingClickThroughCalls;
    },
    get drawingToolbarSize() {
      return drawingToolbarSize;
    },
    get drawingUndos() {
      return drawingUndos;
    },
    pretendDrawingEdit: (edit) => drawingEditHandlers.forEach((handler) => handler(edit)),
    pretendDrawingTool: publishDrawingTool,
    setDrawingTool: async (tool) => publishDrawingTool(tool),
    onDrawingTool: async (handler) => subscribe(drawingToolHandlers, handler),
    setDrawingClickThrough: async (on) => {
      drawingClickThrough = on;
      drawingClickThroughCalls.push(on);
    },
    resizeDrawingToolbar: async (width, height) => {
      drawingToolbarSize = { width, height };
    },
    sendDrawingEdit: async (edit) => drawingEditHandlers.forEach((handler) => handler(edit)),
    onDrawingEdit: async (handler) => subscribe(drawingEditHandlers, handler),
    undoDrawing: async (monitor) => {
      drawingUndos.push(monitor);
      drawingUndoHandlers.forEach((handler) => handler(monitor));
    },
    onDrawingUndo: async (handler) => subscribe(drawingUndoHandlers, handler),
    get magnifier() {
      return store.getItem("fake.magnifier") !== "0";
    },
    getMagnifier: async () => store.getItem("fake.magnifier") !== "0",
    setMagnifier: async (enabled) => {
      store.setItem("fake.magnifier", enabled ? "1" : "0");
      magnifierHandlers.forEach((handler) => handler(enabled));
    },
    onOverlayMagnifier: async (handler) => {
      magnifierHandlers.add(handler);
      return () => {
        magnifierHandlers.delete(handler);
      };
    },
    get imageSettings() {
      return readImageSettings();
    },
    getImageSettings: async () => readImageSettings(),
    setImageBackground: async (background) => {
      writeImageSettings({ ...readImageSettings(), background });
    },
    setCheckerboard: async (checkerboard) => {
      writeImageSettings({ ...readImageSettings(), checkerboard });
    },
    setCanvasMargin: async (pixels) => {
      if (!inRange(CANVAS_MARGIN, pixels)) throw new Error(`${pixels} is not a canvas margin`);
      writeImageSettings({ ...readImageSettings(), canvasMargin: pixels });
    },
    setAppTheme: async (appTheme) => {
      writeImageSettings({ ...readImageSettings(), appTheme });
    },
    setLibraryStripCollapsed: async (collapsed) => {
      writeImageSettings({ ...readImageSettings(), libraryStripCollapsed: collapsed });
    },
    setToolColumnCollapsed: async (collapsed) => {
      writeImageSettings({ ...readImageSettings(), toolColumnCollapsed: collapsed });
    },
    setCropMargin: async (pixels) => {
      if (!inRange(CROP_MARGIN, pixels)) throw new Error(`${pixels} is not a crop margin`);
      writeImageSettings({ ...readImageSettings(), cropMargin: pixels });
    },
    setFitEnlarges: async (enabled) => {
      writeImageSettings({ ...readImageSettings(), fitEnlarges: enabled });
    },
    setDarkBackground: async (color) => {
      if (!isDarkBackground(color)) throw new Error(`${color} is not a dark background colour`);
      writeImageSettings({ ...readImageSettings(), darkBackground: color.toLowerCase() });
    },
    setOutsideDarkness: async (percent) => {
      if (!inRange(OUTSIDE_DARKNESS, percent)) throw new Error(`${percent} is not an outside darkness`);
      writeImageSettings({ ...readImageSettings(), outsideDarkness: percent });
    },
    setTextAutoWiden: async (enabled) => {
      writeImageSettings({ ...readImageSettings(), textAutoWiden: enabled });
    },
    setTextMaxHeightRatio: async (ratio) => {
      if (!inRange(TEXT_MAX_HEIGHT_RATIO, ratio)) throw new Error(`${ratio} is not a text height ratio`);
      writeImageSettings({ ...readImageSettings(), textMaxHeightRatio: ratio });
    },
    setTextMinWidth: async (pixels) => {
      if (!inRange(TEXT_MIN_WIDTH, pixels)) throw new Error(`${pixels} is not a text box minimum width`);
      writeImageSettings({ ...readImageSettings(), textMinWidth: pixels });
    },
    setBlankWidth: async (pixels) => {
      if (!inRange(BLANK_WIDTH, pixels)) throw new Error(`${pixels} is not a blank canvas width`);
      writeImageSettings({ ...readImageSettings(), blankWidth: pixels });
    },
    setBlankHeight: async (pixels) => {
      if (!inRange(BLANK_HEIGHT, pixels)) throw new Error(`${pixels} is not a blank canvas height`);
      writeImageSettings({ ...readImageSettings(), blankHeight: pixels });
    },
    onImageSettings: async (handler) => {
      imageSettingsHandlers.add(handler);
      return () => {
        imageSettingsHandlers.delete(handler);
      };
    },
    get toolStyles() {
      return JSON.parse(store.getItem("fake.toolStyles") ?? "{}") as Record<string, unknown>;
    },
    getToolStyles: async () => JSON.parse(store.getItem("fake.toolStyles") ?? "{}"),
    get savedColors() {
      return readSavedColors();
    },
    getSavedColors: async () => readSavedColors(),
    setSavedColors: async (colors) => {
      store.setItem("fake.savedColors", JSON.stringify(cleanSavedColors(colors)));
      const now = readSavedColors();
      savedColorsHandlers.forEach((handler) => handler(now));
    },
    resetSavedColors: async () => {
      store.setItem("fake.savedColors", JSON.stringify(DEFAULT_SAVED_COLORS));
      const now = readSavedColors();
      savedColorsHandlers.forEach((handler) => handler(now));
    },
    onSavedColors: async (handler) => {
      savedColorsHandlers.add(handler);
      return () => {
        savedColorsHandlers.delete(handler);
      };
    },
    setToolStyles: async (styles) => {
      store.setItem("fake.toolStyles", JSON.stringify(styles));
    },
    get shortcutOverrides() {
      return JSON.parse(store.getItem("fake.shortcuts") ?? "{}") as Record<string, unknown>;
    },
    getShortcutOverrides: async () => JSON.parse(store.getItem("fake.shortcuts") ?? "{}"),
    setShortcutOverrides: async (overrides) => {
      store.setItem("fake.shortcuts", JSON.stringify(overrides));
      shortcutHandlers.forEach((handler) => handler(readShortcuts()));
    },
    onShortcutOverrides: async (handler) => {
      shortcutHandlers.add(handler);
      return () => {
        shortcutHandlers.delete(handler);
      };
    },
    savePngAs: async (png, suggestedName) => {
      if (cancelSaveAs) {
        cancelSaveAs = false;
        return null;
      }
      const path = `C:\\Users\\fake\\Pictures\\${suggestedName}`;
      savedAs.push({ suggestedName, path, bytes: png });
      return path;
    },
    readHistory: async (key) => historyFiles.get(key)?.text ?? null,
    writeHistory: async (key, text) => {
      historyFiles.set(key, { text, modifiedAt: Date.now() });
      persistHistory();
    },
    deleteHistory: async (key) => {
      historyFiles.delete(key);
      persistHistory();
    },
    purgeHistoryBefore: async (cutoffMs) => {
      let purged = 0;
      for (const [key, file] of historyFiles) {
        if (file.modifiedAt < cutoffMs) {
          historyFiles.delete(key);
          purged++;
        }
      }
      if (purged > 0) persistHistory();
      return purged;
    },
    discardLibraryFile: async (path) => {
      if (discardFailure !== null) {
        const message = discardFailure;
        discardFailure = null;
        throw new Error(message);
      }
      const index = libraryFiles.findIndex((f) => f.path === path);
      if (index < 0) throw new Error("not in the Library");
      stash.set(path, libraryFiles[index]!.bytes);
      libraryFiles.splice(index, 1);
      writtenAt.delete(path);
      discardedPaths.push(path);
      persistLibrary();
    },
  };
}
