# Spec: Saved colors and the Selected color

Status: ready-for-agent

Decided with Andrew in a grilling session (Nov 2026). Prototype commits on `claude/nifty-hypatia-68pw7n`: `5b55a59` (three picker variants; C, the wheel, won), `501d143` (Paint-style model, three layouts; B won), `fb23148` (B with Andrew's fixes). The prototype was removed afterwards; check those commits out to see it.

## Problem Statement

Every color control in the editor offers the same 8 fixed colors plus a native color input and a hex field beside it. Andrew cannot keep the colors he actually uses: a color from the picker is gone as soon as another is chosen, and the 8 colors cannot be changed.

## Solution

Modelled on Microsoft Paint:

- **Saved colors**: one list of colors the user keeps, shared by every color control of every tool (Stroke, Fill, Border, Font and run color, Text outline). Starts as the old 8. Stored in settings.json, so it survives restarts and upgrades. Any number of colors.
- **Selected color**: each color control's current color (the tool's, or the selected Annotation's), shown as a long bar with fully rounded ends spanning the Style panel's width, under the saved colors. It may be a color that is not saved (a temporary color). The bar never has an outline.

## Behaviour

### Saved colors (circles)
1. A click on a circle sets the Selected color. The circle equal to the Selected color has the selection ring.
2. Right-click a circle: a menu with **Replace with selected color** (disabled when the circle already is that color, or the selection is mixed) and **Delete**. The menu fits on one line and stays inside the window.
3. Circles can be dragged to reorder them.
4. When the Selected color is not saved (and not mixed), a **+** circle follows the last circle: filled with the Selected color, with a white or black plus, whichever contrasts more. A click saves the Selected color at the end of the list.
5. Saved colors are copied, never linked: Replace or Delete never changes an Annotation already drawn, a tool's color, or the Laser pointer's color.
6. Settings has **Reset colors** (with an "are you sure" confirmation), separate from Reset tool styles. It puts back the 8 defaults.
7. Duplicates are allowed; deleting every color is allowed (only the + remains when the Selected color is not saved).

### Selected color (bar) and the picker
8. A click on the bar opens the color picker (prototype C): a hue/saturation wheel, a brightness slider, a hex field (shown only here; it has no prominent outline) and an eyedropper button, plus a **Cancel** button. It may overlap the canvas: it is wider than the panel, aligned to the panel's right edge.
9. Changes in the picker apply live: the bar, the tool's style or the selected Annotation follow at once.
10. A click outside the picker keeps the change. Escape or Cancel puts the color back to what it was when the picker opened.
11. The hex field applies a valid `#rgb`/`#rrggbb` as soon as it is typed; an invalid value shows a red border and applies nothing; leaving the field shows the current color again.
12. The eyedropper freezes the screen in the capture overlay's color mode (ADR 0011: WebView2's EyeDropper does nothing): a click picks any pixel on any monitor, the editor included; Esc picks nothing. Circles reorder with pointer events, not HTML5 drag and drop (Tauri takes that on Windows).
13. Mixed: when the characters being styled have different colors, the bar is striped and says "mixed", the + is hidden and Replace is disabled; a circle or the picker sets them all.

### Sticky styles
14. A style change sticks to the tool (is remembered for the next Annotation and across restarts) only when no Annotation is selected. Changing a selected Annotation, any style group, changes only that Annotation. A just-drawn Annotation that is selected (including a text being typed) counts as selected.
15. When an Annotation is selected, the Style panel shows its style; when it is deselected, the tool's own style shows again.

### Undo
16. One opening of the picker that changes a selected Annotation is one Undo step (however long the drag).
17. **Replace** and **Delete** of a saved color are Undo/Redo steps of the image open in the editor. **Adding** and **reordering** are never undoable.
18. Undo of Replace puts that same circle back to its old color wherever it is now (it may have been moved). Undo of Delete puts the circle back at its old position (or at the end if the list is now shorter).
19. These saved-color steps are never written to the image's history file: they last while the app runs (reopening the image in the same run keeps them; after a restart they are gone, its Annotation steps stay).
20. A saved-color step whose circle no longer exists is skipped like any stale step.

### Laser pointer (Settings)
21. Shows only the saved circles; a click chooses one (selection ring on the equal one). No bar, picker, +, menu or dragging. A note says "Uses the editor's saved colors." With no saved colors the note asks to add colors in the editor.
22. If the Laser pointer's color is not a saved color, it keeps it and no circle is ringed.

## Out of scope
- Multi-selection styling (the panel shows no style for several Annotations today).
- Drawing mode: it has no color controls of its own (it uses the Pen's style).

## Implementation notes
- `saved_colors` in settings.json: a list of lowercase `#rrggbb`; absent means the defaults. Rust validates (drops bad entries). Commands `get_saved_colors`, `set_saved_colors`, `reset_saved_colors`; event `saved-colors` carries the new list to every window. Defaults are shared TS/Rust constants (rustParity test).
- Saved-color circles have in-memory ids (per run) so Undo can find a moved circle.
- The undo steps are an `Edit` kind applied by the edit session to a saved-colors target, filtered out when the history is written; the history store keeps the full history in memory per Library path for reopening in the same run.

## Docs
- GLOSSARY: Saved colors, Selected color (avoid: palette, swatch, custom color).
- ADR 0010: saved-color undo steps live in the open image's history, in memory only.
- Release checklist: eyedropper samples another app and a second monitor in WebView2.
