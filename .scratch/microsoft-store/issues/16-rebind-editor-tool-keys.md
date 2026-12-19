# 16: Let most shortcuts be remapped

**Today:** Settings > Shortcuts can already remap:
- the global hotkeys: capture, laser pointer, drawing mode and the editor hotkey
- Select
- New blank canvas and Discard
- Redo (alternative)
- the zoom keys
- the overlay's Space (whole monitor) and M (magnifier)

The tool keys are read-only "Fixed" rows: Arrow, Line, Pen, Rectangle, Ellipse, Text, Text box, Callout, Highlighter, Blur and Crop. So are Bring forward and Send back (`src/shared/shortcutRegistry.ts`).

**What to build:** make every editor tool key remappable, through the same recorder, conflict check and Reset as the others.

Drawing mode's keys (Arrow, Rectangle, Pen, Highlighter) are fixed today so that they match the editor's (ticket 54). Instead, they **follow the editor's binding** for the same tool, so one remap changes both places. Drawing mode's Eraser (E) becomes remappable too. A key that would collide inside drawing mode is refused with a message.

**Stays fixed** (universal Windows keys, shown read-only as today):
- Esc, Undo (Ctrl+Z), Redo (Ctrl+Y)
- Copy (Ctrl+C)
- Delete and Backspace
- **Bring forward (Ctrl+]) and Send back (Ctrl+[)**: the same keys as Photoshop, Illustrator, Figma and Canva
- **The zoom keys**, made fixed again (they are remappable today): Ctrl+0 Fit and Ctrl+1 Actual size (as in Photoshop), Ctrl+= and Ctrl+- zoom in and out (everywhere). A zoom override saved by an earlier version is then ignored, as for every fixed key.
- drawing mode's Undo, Redo and Esc

**Blocked by:** None

**Status:** resolved

## Acceptance criteria
- [x] Each editor tool key can be remapped, reset and conflict-checked; the tool column's tooltips show the new key
- [x] Remapping Arrow, Rectangle, Pen or Highlighter changes drawing mode's key too; a drawing-mode collision is refused
- [x] The fixed keys above are read-only, the zoom keys included
- [x] The release checklist's "Remap shortcuts" item is updated (it currently lists A, R, P and H as fixed)

## Comments

**2026-12-19 (Claude):** Built.

**Registry** (`src/shared/shortcutRegistry.ts`)
- Every `tool.*` row is now remappable.
- The `view.*` zoom rows and Bring forward and Send back are fixed. A zoom override saved by an earlier version is ignored, and dropped at the next save.
- New `follows` field: Drawing mode's Arrow, Rectangle, Pen and Highlighter take the editor's key for the same tool. `drawing.eraser` is remappable.

**Rules** (`src/shared/shortcutBindings.ts`)
- `currentKey` follows `follows`.
- A new `clashWith` checks the action's own context and, for a followed editor tool, Drawing mode too. The message names it, for example `"Eraser" in Drawing mode, which uses the editor's Arrow key too`.
- `validOverrides` covers every context in registry order, so a hand-edited clash keeps the later action's default.

**Drawing mode**
- `drawingKeyAction(event, bindings)` uses the registry matcher. Ctrl+Shift+Z still isn't Undo there.
- The overlay and the toolbar tooltips read the live bindings (`useShortcutBindings(bridge, "drawing")`), so a remap reaches an open Drawing mode.

**Settings:** follower rows say "Same as the editor", with no recorder.

**Tests:** registry and bindings tests rewritten for the new rules, drawingKeys with remapped bindings, ShortcutsSection (remap Arrow then a Drawing mode clash), and e2e (a remapped Arrow works in the editor and in Drawing mode). The release checklist items were updated, replacing ticket 54's fixed A, R, P, H.
