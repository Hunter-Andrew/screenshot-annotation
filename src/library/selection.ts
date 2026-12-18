// Selecting thumbnails in the Library Strip and grid (ticket 15): Ctrl+click toggles one, Shift+click
// selects the range from the last one clicked, a plain click opens the image. Pure.

export interface Selection {
  selected: ReadonlySet<string>;
  /** The thumbnail a Shift+click ranges from. */
  anchor: string | null;
}

export const NO_SELECTION: Selection = { selected: new Set(), anchor: null };

export interface ClickModifiers {
  ctrl: boolean;
  shift: boolean;
}

export type ClickResult = { kind: "open" } | { kind: "select"; selection: Selection };

/**
 * What a click on `path` does. `order` is every thumbnail in the order shown; `current` is the image open
 * in the editor, which a first Shift+click ranges from when nothing was clicked yet.
 */
export function clickThumbnail(
  selection: Selection,
  order: readonly string[],
  path: string,
  mods: ClickModifiers,
  current: string | null,
): ClickResult {
  return clickItem(selection, order.map((p) => ({ key: p, paths: [p] })), path, mods, current);
}

/** One thing a click picks: a thumbnail, or a collapsed Library group (all its images at once). */
export interface Pickable {
  key: string;
  paths: readonly string[];
}

/**
 * What a click on the item `key` does, when items can hold several images (a collapsed group): Ctrl+click picks or
 * unpicks all of them, a Shift+click range takes whole items. The anchor is an item's key.
 */
export function clickItem(selection: Selection, items: readonly Pickable[], key: string, mods: ClickModifiers, current: string | null): ClickResult {
  if (!mods.ctrl && !mods.shift) return { kind: "open" };
  const item = items.find((i) => i.key === key);
  const paths = item?.paths ?? [key];
  if (mods.shift) {
    const holding = (p: string | null) => (p === null ? null : (items.find((i) => i.key === p || i.paths.includes(p))?.key ?? null));
    const from = holding(selection.anchor) ?? holding(current) ?? key;
    const a = items.findIndex((i) => i.key === from);
    const b = items.findIndex((i) => i.key === key);
    if (a < 0 || b < 0) return { kind: "select", selection: { selected: new Set(paths), anchor: key } };
    const range = items.slice(Math.min(a, b), Math.max(a, b) + 1).flatMap((i) => i.paths);
    const selected = new Set(mods.ctrl ? [...selection.selected, ...range] : range);
    // The anchor stays put, so Shift+clicking elsewhere re-ranges from the same place.
    return { kind: "select", selection: { selected, anchor: from } };
  }
  const selected = new Set(selection.selected);
  if (paths.every((p) => selected.has(p))) paths.forEach((p) => selected.delete(p));
  else paths.forEach((p) => selected.add(p));
  return { kind: "select", selection: { selected, anchor: key } };
}

/** The selection without any path that is no longer in the Library. The same object if nothing left. */
export function pruneSelection(selection: Selection, existing: ReadonlySet<string>): Selection {
  const selected = [...selection.selected].filter((p) => existing.has(p));
  // An anchor is a path, or a collapsed group's key (`group:<id>`), which outlives its images being listed again.
  const anchor = selection.anchor !== null && (existing.has(selection.anchor) || selection.anchor.startsWith("group:")) ? selection.anchor : null;
  if (selected.length === selection.selected.size && anchor === selection.anchor) return selection;
  return { selected: new Set(selected), anchor };
}
