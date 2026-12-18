# 16: Let most shortcuts be remapped

**Today:** Settings > Shortcuts can already remap:
- the global hotkeys: capture, laser pointer, drawing mode and the editor hotkey
- Select
- New blank canvas and Discard
- Redo (alternative)
- the zoom keys
- the overlay's Space (whole monitor) and M (magnifier)

The tool keys are read-only "Fixed" rows: Arrow, Line, Pen, Rectangle, Ellipse, Text, Text box, Callout, Highlighter, Blur and Crop. So are Bring forward and Send back (`src/shared/shortcutRegistry.ts`).

**What to build:** make these remappable, through the same recorder, conflict check and Reset as the others:
- every editor tool key
- Bring forward and Send back

Drawing mode's keys (Arrow, Rectangle, Pen, Highlighter) are fixed today so that they match the editor's (ticket 54). Instead, they **follow the editor's binding** for the same tool, so one remap changes both places. Drawing mode's Eraser (E) becomes remappable too. A key that would collide inside drawing mode is refused with a message.

**Stays fixed** (universal Windows keys, shown read-only as today):
- Esc, Undo (Ctrl+Z), Redo (Ctrl+Y)
- Copy (Ctrl+C)
- Delete and Backspace
- drawing mode's Undo, Redo and Esc

**Blocked by:** None

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Each editor tool key can be remapped, reset and conflict-checked; the tool column's tooltips show the new key
- [ ] Remapping Arrow, Rectangle, Pen or Highlighter changes drawing mode's key too; a drawing-mode collision is refused
- [ ] The fixed keys above stay read-only
- [ ] The release checklist's "Remap shortcuts" item is updated (it currently lists A, R, P and H as fixed)
