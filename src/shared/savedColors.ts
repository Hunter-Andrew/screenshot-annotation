// The Saved colors (GLOSSARY): one list of colors the user keeps, shared by every color control of every
// tool and by the Laser pointer setting. Stored in settings.json through the bridge; this store is the
// in-memory copy each window works with.
//
// Each circle has an id for the run (never stored), so an undo step can find "that circle" after it was
// moved (spec: Undo of Replace puts back the same circle wherever it is now). A list that arrives from
// another window keeps the ids of the colors it still has, in order.
import { useSyncExternalStore } from "react";
import type { PlatformBridge } from "../platform/bridge";

/** The Saved colors of a fresh install and of Reset colors; the same list as `DEFAULT_SAVED_COLORS` in settings.rs. */
export const DEFAULT_SAVED_COLORS: readonly string[] = [
  "#e02424", // red
  "#f97316", // orange
  "#ffff00", // yellow
  "#16a34a", // green
  "#2563eb", // blue
  "#9333ea", // purple
  "#111827", // black
  "#ffffff", // white
];

const HEX = /^#[0-9a-f]{6}$/i;

/** The valid `#rrggbb` entries of `value`, lower-cased, in order (duplicates allowed); not a list: none. */
export function cleanSavedColors(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((c): c is string => typeof c === "string" && HEX.test(c)).map((c) => c.toLowerCase());
}

export interface SavedColor {
  /** Names this circle for the run; never stored. */
  readonly id: number;
  /** Lower-case `#rrggbb`. */
  readonly color: string;
}

/**
 * A change that Undo can take back (spec: Replace and Delete). `insert` is the inverse of `remove` (and of
 * nothing the user does directly: adding is never undoable).
 */
export type SavedColorChange =
  | { op: "set"; id: number; color: string }
  | { op: "remove"; id: number }
  | { op: "insert"; id: number; color: string; index: number };

export interface SavedColorsStore {
  /** The circles now, in order. A new array after every change (safe for React). */
  readonly colors: readonly SavedColor[];
  subscribe(listener: () => void): () => void;
  /** Save `color` as a new circle at the end (not undoable). */
  add(color: string): void;
  /** Move circle `id` to position `to` (clamped; not undoable). */
  move(id: number, to: number): void;
  /** Apply an undoable change. False when it changes nothing (unknown id, same color): a stale step. */
  apply(change: SavedColorChange): boolean;
  /** The change that takes `change` back, as the list is now; null when `change` would change nothing. */
  invert(change: SavedColorChange): SavedColorChange | null;
  /** Read the stored list and follow the other windows until the returned function is called (an effect's cleanup). */
  connect(): () => void;
}

/** Ids for every store of this window: an id never names two circles, even across a reload of the list. */
let nextId = 1;

/** Ids for `colors`, reusing those of `previous` for the same colors in order. */
function withIds(colors: readonly string[], previous: readonly SavedColor[]): SavedColor[] {
  const unused = previous.slice();
  return colors.map((color) => {
    const at = unused.findIndex((p) => p.color === color);
    if (at < 0) return { id: nextId++, color };
    const [kept] = unused.splice(at, 1);
    return kept!;
  });
}

const sameList = (a: readonly SavedColor[], b: readonly string[]) => a.length === b.length && a.every((c, i) => c.color === b[i]);

/**
 * The store of one window. It starts with `initial`; once connected it holds what the bridge reads and
 * whatever any window writes later. Changes are written at once (they are rare: a click each).
 */
export function createSavedColorsStore(
  bridge: Pick<PlatformBridge, "getSavedColors" | "setSavedColors" | "onSavedColors">,
  /** What to show until the bridge has answered. */
  initial: readonly string[] = [],
): SavedColorsStore {
  let colors: readonly SavedColor[] = withIds(cleanSavedColors(initial), []);
  let changedHere = false;
  let connected = 0;
  const listeners = new Set<() => void>();
  const set = (next: readonly SavedColor[], write: boolean) => {
    colors = next;
    listeners.forEach((listener) => listener());
    if (write) {
      changedHere = true;
      bridge.setSavedColors(next.map((c) => c.color)).catch(() => {});
    }
  };
  const receive = (list: readonly string[]) => {
    const clean = cleanSavedColors(list);
    if (!sameList(colors, clean)) set(withIds(clean, colors), false);
  };

  const indexOf = (id: number) => colors.findIndex((c) => c.id === id);
  const store: SavedColorsStore = {
    get colors() {
      return colors;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    add(color) {
      set([...colors, { id: nextId++, color: color.toLowerCase() }], true);
    },
    move(id, to) {
      const from = indexOf(id);
      if (from < 0) return;
      const target = Math.max(0, Math.min(to, colors.length - 1));
      if (target === from) return;
      const next = colors.slice();
      const [moved] = next.splice(from, 1);
      next.splice(target, 0, moved!);
      set(next, true);
    },
    apply(change) {
      const index = indexOf(change.id);
      switch (change.op) {
        case "set": {
          if (index < 0 || colors[index]!.color === change.color) return false;
          const next = colors.slice();
          next[index] = { id: change.id, color: change.color };
          set(next, true);
          return true;
        }
        case "remove":
          if (index < 0) return false;
          set(colors.filter((c) => c.id !== change.id), true);
          return true;
        case "insert": {
          if (index >= 0) return false;
          const next = colors.slice();
          next.splice(Math.min(change.index, next.length), 0, { id: change.id, color: change.color });
          set(next, true);
          return true;
        }
      }
    },
    invert(change) {
      const index = indexOf(change.id);
      switch (change.op) {
        case "set":
          return index < 0 || colors[index]!.color === change.color ? null : { op: "set", id: change.id, color: colors[index]!.color };
        case "remove":
          return index < 0 ? null : { op: "insert", id: change.id, color: colors[index]!.color, index };
        case "insert":
          return index >= 0 ? null : { op: "remove", id: change.id };
      }
    },
    connect() {
      const session = ++connected;
      let unlisten: (() => void) | null = null;
      let live = true;
      void bridge.onSavedColors((list) => live && receive(list)).then((stop) => (live ? (unlisten = stop) : stop()));
      bridge.getSavedColors().then(
        // A change made here before the first read wins: it is already on its way to settings.json.
        (list) => live && session === connected && !changedHere && receive(list),
        () => {},
      );
      return () => {
        live = false;
        unlisten?.();
      };
    },
  };
  return store;
}

/** The circles of `store`, re-rendering on every change. */
export function useSavedColors(store: SavedColorsStore): readonly SavedColor[] {
  return useSyncExternalStore(store.subscribe, () => store.colors);
}
