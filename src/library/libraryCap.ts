// The Free tier's Library cap (Microsoft Store tickets 17 and 18): only the first 10 images in Library order are in
// the Library Strip and the grid. Nothing on disk changes; the rest come back, still editable, with Premium or the
// trial. Pure.

import type { LibraryBlock } from "./libraryGroups";
import type { LibraryImage } from "./libraryModel";

export const FREE_LIBRARY_CAP = 10;

export interface CappedLibrary {
  /** The blocks shown, in order. A group cut by the cap keeps its newest members and lists the rest as hidden. */
  blocks: LibraryBlock[];
  /** The images shown, in the order shown. */
  shown: LibraryImage[];
  /** How many images the cap hides. */
  hidden: number;
}

/**
 * The first `cap` images in Library order (`arrangeLibrary`): a group is one block there, but each of its images
 * counts. A group at the boundary is cut, keeping its most recently changed members; it stays a group even with one
 * member left, since the others still exist (ticket 17). With `cap` null, everything is shown.
 */
export function capLibrary(blocks: readonly LibraryBlock[], cap: number | null): CappedLibrary {
  const flat = (b: LibraryBlock) => (b.kind === "image" ? [b.image] : b.group.members);
  if (cap === null) return { blocks: [...blocks], shown: blocks.flatMap(flat), hidden: 0 };
  const out: LibraryBlock[] = [];
  const shown: LibraryImage[] = [];
  let hidden = 0;
  for (const block of blocks) {
    const room = cap - shown.length;
    if (block.kind === "image") {
      if (room > 0) {
        out.push(block);
        shown.push(block.image);
      } else hidden++;
      continue;
    }
    const members = block.group.members;
    const visible = members.slice(0, Math.max(0, room));
    hidden += members.length - visible.length;
    if (visible.length === 0) continue;
    shown.push(...visible);
    out.push(visible.length === members.length ? block : { kind: "group", group: { ...block.group, members: visible, hiddenMembers: members.slice(visible.length) } });
  }
  return { blocks: out, shown, hidden };
}
