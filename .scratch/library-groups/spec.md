# Spec: Library groups

Status: ready-for-agent

Decided with Andrew in a grilling session (Dec 2026). Prototype: commit `99c30dd` on `claude/zen-volta-2q49pj` (`src/library/grouping.prototype.html`, three looks; **A, the folder tab and stacked cards, won**). The prototype was removed afterwards; check that commit out to see it. Storage and undo: ADR 0013. Terms: GLOSSARY "Library group".

## Problem Statement

Related screenshots end up scattered through the Library Strip and grid. Editing one moves only that one to the front, so a set taken for one bug or report drifts apart, and there is no way to say that images belong together.

## Solution

Select thumbnails and press **Group**. The group shows as one framed block that moves as one: editing any member, or adding or removing one, brings the whole group to the front. A group can be named, coloured and collapsed to a single stack. Every group action can be undone.

## Behaviour

### What a group is
1. An image is in at most one group. No groups inside groups. A group needs two images; one left alone (by Remove from group, Ungroup, a delete, or a file copied in alone) shows as an ordinary image.
2. Name and colour are optional. With no name the tab says "Unnamed"; with no colour the frame is a plain grey.

### Order
3. A group is one block, placed by its newest member's Last changed, or by when its membership last changed if that is later. Group, Add to, and Remove from group move the group to the front; an old image added to a recent group comes forward with it.
4. Rename, colour, collapse and expand never move a group.
5. Members are ordered by their own Last changed, most recent first.
6. In the grid a group sits under the date heading of where it sorts, on its own row, never split across headings.

### Selecting and acting
7. Ctrl+click adds or removes one thumbnail; Shift+click selects a range; a plain click opens the image and clears the selection. There are no keyboard shortcuts for group actions.
8. While thumbnails are selected, a selection bar shows above the Strip (the grid shows the same in its header): "N images selected (incl. M collapsed groups)", **Group**, **Remove from group**, **Ungroup**, **Delete N**, **Clear Selection**. Buttons that cannot apply are greyed out.
9. **Group**: no selected image in a group: a new group. Images from one group selected along with others: the others join it. Images from several groups: they merge into the one whose newest member changed most recently, keeping its name, colour and collapse state.
10. **Remove from group**: only the selected images leave their groups. **Ungroup**: every group a selected image is in comes apart.
11. A thumbnail's right-click menu adds Group (with several selected), **Add to "[open image's group]"** (when the open image is in a group the thumbnail is not in), Remove from group (when in a group) and Group settings… (when in a group). With a multi-selection they act on all of it.
12. Right-click on a group's tab or frame, or a collapsed stack: Group settings…, Collapse/Expand, Group (when more is selected), Ungroup, Delete.

### Look (prototype variant A)
13. Expanded: a tinted frame in the group's colour with a tab on its top edge holding ▾ (collapse), the name and the count. In the grid the tab is a header line inside the frame.
14. Collapsed: one stack the size of a thumbnail: the most recently changed member in front, two card edges behind it in the group's colour, a "×N" badge, and "▸ name · N" along its bottom (in the grid, under it).
15. A plain click on a collapsed stack expands it. Ctrl+click or Shift+click selects the whole group. The open image inside a collapsed group gives the stack the "open" ring; it does not expand by itself.
16. Collapsed or expanded is one state per group, the same in the Strip and the grid, kept across restarts.

### Group settings and renaming
17. Group settings is a small popover: Name (optional, up to 60 characters), Colour (No colour, then the Saved colors), Collapse/Expand, Ungroup, Done. Enter, Escape, Done or a click outside closes it and keeps the name typed.
18. Double-clicking a group's name on its tab renames it in place (Enter or leaving the field keeps it, Escape cancels).

### Undo
19. Group, Add to, Remove from group, Ungroup, rename and colour are steps of the **Library history**, kept while the app runs. Each shows a notice for 8 seconds, "Grouped 4 images" with **Undo**. Undo puts back each file's previous group record, and with it where the group sorted.
20. In the grid, Ctrl+Z / Ctrl+Y undo and redo the Library history. In the editor they are always the open image's own, whatever is selected.
21. Collapse and expand are not steps. Delete keeps its own Undo notice (ADR 0008); undoing a delete puts the image back in its group.

### Files
22. Each member's file holds the group record (ADR 0013). An auto-save of the open image keeps it. A Duplicate (from the canvas or the Library) joins its source's group. Export never contains it.

## Out of scope (for now)
- Drag and drop into or out of a group.
- New captures joining a group automatically ("Keep grouping"); revisit after Andrew's testing (decision 7a).
- Undo/Redo buttons for the Library history on the Strip.
