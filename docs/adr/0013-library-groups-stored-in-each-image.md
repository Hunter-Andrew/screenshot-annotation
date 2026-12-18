---
status: accepted
---

# Library groups are stored in each member's file, with their own undo history

## Context

Andrew asked for related screenshots to stay together in the Library Strip and grid: select images (Ctrl+click, Shift+click), press Group, and they show as one framed block that moves to the front together when any member changes. A group has an optional name and colour and can be collapsed to one stack. Group actions must be undoable. Decided in a grilling session and a throwaway prototype (Dec 2026, prototype commit `99c30dd` on `claude/zen-volta-2q49pj`; variant A, the folder tab and stacked cards, won).

## Decision

- **Each member's file holds the group record**, in a private chunk `snGR` near the start (after IHDR and `snCT`), as JSON: id, name, colour, collapsed, `touchedAt` (when the membership last changed) and `savedAt` (when this record was written). Every member holds the same record. The Library list (Rust) reads it from the file's first bytes, like `snCT` (ADR 0012), and hands the JSON to the webview unread. This keeps ADR 0004's rule that the folder is the source of truth: a group survives a restart, a copy of the folder and a sync.
- **The group is the Library's, not the image's.** It is not in the Annotation model, the editor never writes it, and an auto-save keeps the record already in the file (the platform carries it over, under a lock shared with group writes). A group change rewrites only that chunk, byte for byte otherwise, and renames the file's cached thumbnail rather than making it again (the pixels did not change).
- **A group needs two members that exist.** One left alone (its partner deleted, or a file copied in by itself) shows as an ordinary image; nothing rewrites it. So Undo of a delete, which writes the old bytes back (ADR 0008), brings the group back with no extra step. An explicit Remove from group that leaves one image clears that image's record too.
- **Ordering**: a group sorts as one block at its newest member's Last changed, or its `touchedAt` if later, so creating, adding to or removing from a group moves it to the front without changing any image's own Last changed. Members are ordered by their own Last changed. Rename, colour and collapse do not move it. Of two members that disagree (a write that failed half way), the record with the later `savedAt` wins.
- **The Library history** holds group actions (Group, Add to, Remove from group, Ungroup, rename, colour) for as long as the app runs, as each file's record before and after. Undo writes the old records back. Collapse and expand are kept in the files but are not undo steps. In the editor Ctrl+Z / Ctrl+Y stay the open image's own, whatever is selected; the Library history is undone from its notice ("Grouped 4 images. Undo", 8 seconds) and with Ctrl+Z / Ctrl+Y while the grid is open.

## Considered options

- **One index file in app data** (group id per path): rejected. Quick, and it touches no image, but a copied or synced folder loses its groups, and a file renamed outside the app falls out of its group.
- **The group inside `snAP`'s model**: rejected. The editor's undo history and auto-save would own it, and listing the Library would have to parse every model (ADR 0012's reason for `snCT`).
- **Ctrl+Z goes to the Library history while thumbnails are selected**: rejected after the prototype. A plain click on a thumbnail would then change what Ctrl+Z undoes while drawing.
- **Writing the survivor's record out when a delete leaves one member**: rejected; Undo of the delete would then need to put it back too.

## Consequences

- Every group action rewrites each member's file (atomically), so a group of many large images takes a moment, and each file's modification time changes. A file the app cannot write (read-only, gone) is skipped and the status line says so.
- An older version of the app does not carry the record over: editing a grouped image there drops it from its group. Only this version and later keep it.
- Export never includes `snGR` (`stripEmbedded` removes it), so a group name never leaves the app in a copied or saved picture.
