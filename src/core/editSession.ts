// Editing an Annotated Image: every change is an `Edit` applied through one `EditSession`.
// Pure TypeScript. The session is the single choke point for edits, so persistent undo/redo
// (ticket 13) hooks in here: `apply` records each edit's inverse (src/core/history.ts) and
// undo/redo replay those through the same `applyEdit`.
import type { AnnotatedImage } from "./annotatedImage";
import type { Annotation, AnnotationModel, Background, Crop, GrowCause } from "./annotation";
import { tidyRuns } from "./annotations/runs";
import { sameCrop } from "./crop";
import { emptyHistory, invert, mergeSteps, popRedo, popUndo, record, type HistoryState } from "./history";
import type { SavedColorChange, SavedColorsStore } from "../shared/savedColors";

/** What the model records about an auto-grown area: the base it grew from and the Annotations that reach past it. */
export interface Growth {
  base: Crop;
  causes: GrowCause[];
}

export type Edit =
  /** `index` (back-to-front position) is how undoing a delete puts the Annotation back where it was; default: on top. */
  | { kind: "add"; annotation: Annotation; index?: number }
  /** `patch` replaces whole top-level keys, so a group (`stroke`...) is replaced, not merged. */
  | { kind: "update"; id: string; patch: Partial<Annotation> }
  | { kind: "delete"; id: string }
  /** Move to back-to-front position `to` (clamped): `to` one higher is "bring forward". */
  | { kind: "reorder"; id: string; to: number }
  /** The visible area in Capture pixels; null shows the whole Capture again (ticket 21). */
  | { kind: "setCrop"; crop: Crop | null }
  /** What fills the area outside the Capture (ticket 37); null is "not chosen yet" (the Settings default applies). */
  | { kind: "setBackground"; background: Background | null }
  /** Whether the editor shows what lies outside the visible area; null is "not stored" (counts as true). */
  | { kind: "setShowOutside"; showOutside: boolean | null }
  /** The base area and the Annotations that grew the area past it (M4 polish B); null: nothing grew it (or the user set the area). */
  | { kind: "setGrowth"; growth: Growth | null }
  /** Several edits applied in order as one step: an Annotation and the growth of the area that includes it. */
  | { kind: "batch"; edits: Edit[] }
  /**
   * A Replace or Delete of a Saved color (custom-colors spec): not part of the image. The session applies it to
   * its `savedColors` target; it is never written to the history file (`withoutSavedColorSteps`). Never in a batch.
   */
  | { kind: "savedColors"; change: SavedColorChange };

/** The image after `edit`. Returns the same image when the edit changes nothing (unknown id). */
export function applyEdit(image: AnnotatedImage, edit: Edit): AnnotatedImage {
  const { model } = image;
  switch (edit.kind) {
    case "add":
      const annotations = model.annotations.slice();
      annotations.splice(edit.index ?? annotations.length, 0, tidyRuns(edit.annotation));
      return { ...image, model: { ...model, annotations } };
    case "update": {
      const index = model.annotations.findIndex((a) => a.id === edit.id);
      if (index < 0) return image;
      const current = model.annotations[index]!;
      const updated = tidyRuns({ ...current, ...edit.patch, id: current.id, type: current.type } as Annotation);
      const annotations = model.annotations.slice();
      annotations[index] = updated;
      return { ...image, model: { ...model, annotations } };
    }
    case "delete": {
      if (!model.annotations.some((a) => a.id === edit.id)) return image;
      return { ...image, model: { ...model, annotations: model.annotations.filter((a) => a.id !== edit.id) } };
    }
    case "reorder": {
      const from = model.annotations.findIndex((a) => a.id === edit.id);
      const to = Math.max(0, Math.min(edit.to, model.annotations.length - 1));
      if (from < 0 || from === to) return image;
      const annotations = model.annotations.slice();
      const [moved] = annotations.splice(from, 1);
      annotations.splice(to, 0, moved!);
      return { ...image, model: { ...model, annotations } };
    }
    case "setCrop":
      return sameCrop(model.crop, edit.crop) ? image : { ...image, model: { ...model, crop: edit.crop } };
    case "setBackground": {
      if ((model.background ?? null) === edit.background) return image;
      const { background: _old, ...rest } = model;
      return { ...image, model: edit.background === null ? rest : { ...rest, background: edit.background } };
    }
    case "setShowOutside": {
      if ((model.showOutside ?? null) === edit.showOutside) return image;
      const { showOutside: _old, ...rest } = model;
      return { ...image, model: edit.showOutside === null ? rest : { ...rest, showOutside: edit.showOutside } };
    }
    case "setGrowth": {
      if (sameGrowth(growthOf(model), edit.growth)) return image;
      const { areaBase: _base, grownBy: _causes, ...rest } = model;
      return { ...image, model: edit.growth ? { ...rest, areaBase: edit.growth.base, grownBy: edit.growth.causes } : rest };
    }
    case "batch": {
      const result = edit.edits.reduce(applyEdit, image);
      return result;
    }
    default:
      return image;
  }
}

/** The growth record of a model, or null when the area was not grown by Annotations. */
export function growthOf(model: AnnotationModel): Growth | null {
  return model.areaBase && model.grownBy?.length ? { base: model.areaBase, causes: model.grownBy } : null;
}

export function sameGrowth(a: Growth | null, b: Growth | null): boolean {
  if (!a || !b) return a === b;
  return (
    sameCrop(a.base, b.base) &&
    a.causes.length === b.causes.length &&
    a.causes.every((cause, i) => cause.id === b.causes[i]!.id && sameCrop(cause.bounds, b.causes[i]!.bounds))
  );
}

export interface EditChange {
  image: AnnotatedImage;
  edit: Edit;
}

export interface EditSession {
  /** The image as it is now. */
  readonly image: AnnotatedImage;
  apply(edit: Edit): void;
  /**
   * Hand the session the PNG bytes of a pasted image before an `add` that refers to it. Not an edit: no
   * undo step. The bytes stay for the whole session (Undo of a delete needs them).
   */
  registerImage(imageId: string, png: Uint8Array): void;
  /** Take back the last edit. False when there is nothing to undo. */
  undo(): boolean;
  /** Reapply the last undone edit. False when there is nothing to redo. */
  redo(): boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** The undo/redo stacks as they are now (an immutable value: safe to keep and serialize). */
  readonly history: HistoryState;
  /** Called after each edit that changed something. Returns the unsubscribe function. */
  subscribe(listener: (change: EditChange) => void): () => void;
  /**
   * From now until `endGroup`, every edit joins ONE undo step (a color picker session, however long the drag).
   * If the image is back where it was at `endGroup` (Cancel), the history is as it was before the group.
   */
  beginGroup(): void;
  /** `revert`: take back what the group did (Cancel). True when the group had changed the image. */
  endGroup(revert?: boolean): boolean;
}

export interface SessionOptions {
  /** Steps restored from an earlier run of the app. */
  history?: HistoryState;
  /** Milliseconds since the epoch; injectable so tests control step times. */
  now?: () => number;
  /** Where `savedColors` edits go (the Saved colors store); without it they change nothing. */
  savedColors?: Pick<SavedColorsStore, "apply" | "invert">;
}

export function createEditSession(initial: AnnotatedImage, options: SessionOptions = {}): EditSession {
  let image = initial;
  let history = options.history ?? emptyHistory();
  const now = options.now ?? Date.now;
  const listeners = new Set<(change: EditChange) => void>();
  const notify = (edit: Edit) => listeners.forEach((listener) => listener({ image, edit }));
  const target = options.savedColors;
  /** The open group: the history and image before it, and whether its step was recorded yet. */
  let group: { history: HistoryState; image: AnnotatedImage; started: boolean } | null = null;
  /** `edit` applied: the new image, or true for a Saved color change that happened, or null when nothing changed. */
  const perform = (edit: Edit): AnnotatedImage | true | null => {
    if (edit.kind === "savedColors") return target?.apply(edit.change) ? true : null;
    const changed = applyEdit(image, edit);
    return changed === image ? null : changed;
  };

  /** Replay steps from `pop` until one changes the image (a stale step is dropped, not a dead end). */
  const replay = (pop: typeof popUndo, which: "undo" | "redo"): boolean => {
    for (let next = pop(history); next; next = pop(history)) {
      const edit = next.step[which];
      const changed = perform(edit);
      if (changed === null) {
        // Drop the stale step: it is on the other stack in `next.history`, so take it back off.
        history =
          which === "undo"
            ? { undo: next.history.undo, redo: next.history.redo.slice(0, -1) }
            : { undo: next.history.undo.slice(0, -1), redo: next.history.redo };
        continue;
      }
      history = next.history;
      if (changed !== true) image = changed;
      notify(edit);
      return true;
    }
    return false;
  };

  return {
    get image() {
      return image;
    },
    get history() {
      return history;
    },
    get canUndo() {
      return history.undo.length > 0;
    },
    get canRedo() {
      return history.redo.length > 0;
    },
    apply(edit) {
      const inverse: Edit | null =
        edit.kind === "savedColors"
          ? (() => {
              const change = target?.invert(edit.change);
              return change ? { kind: "savedColors", change } : null;
            })()
          : invert(image, edit);
      const next = perform(edit);
      if (next === null) return;
      if (inverse) {
        const step = { undo: inverse, redo: edit, at: now() };
        const top = history.undo.at(-1);
        if (group?.started && top) history = { undo: [...history.undo.slice(0, -1), mergeSteps(top, step)], redo: [] };
        // A group's first edit starts a step of its own: Cancel must not take back the edit before the group.
        else history = record(history, step, !group);
        if (group) group.started = true;
      }
      if (next !== true) image = next;
      notify(edit);
    },
    beginGroup() {
      group = { history, image, started: false };
    },
    endGroup(revert = false) {
      const open = group;
      group = null;
      if (!open?.started) return false;
      if (revert) {
        // The group is one step on top: take it back, then forget it (Redo is as it was before the group).
        replay(popUndo, "undo");
        history = open.history;
        return true;
      }
      // Nothing changed after all (the color picked back): no step, and Redo is kept.
      if (JSON.stringify(image.model) === JSON.stringify(open.image.model)) history = open.history;
      return true;
    },
    registerImage(imageId, png) {
      if (image.images?.[imageId]) return;
      image = { ...image, images: { ...image.images, [imageId]: png } };
    },
    undo: () => replay(popUndo, "undo"),
    redo: () => replay(popRedo, "redo"),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
