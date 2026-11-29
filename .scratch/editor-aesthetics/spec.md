# Spec: Editor aesthetics (collapse toggles, light/dark toggle, colour roles)

Status: ready-for-human

Decided with Andrew over five prototype rounds (Nov 2026) on branch `claude/gifted-shannon-2faxzf`: `a188c3a` (round 1:
four collapse toggles, four light palettes), `6679e07` (round 2: Library header on the right; colour roles swapped),
`f787973` (round 3: dark toggles and light buttons), `d31a65e` (round 4), `c2a8df5` (round 5: one action style for
both themes). The prototype was removed afterwards; check those commits out (`npm run dev`, `?collapse=` /
`?roles=` / `?cta=`) to see it.

## Collapse toggles

The tool column and the Library Strip collapse the same way: a small header with the panel's name and a
panel-layout icon (a window outline with the panel's side filled in while open). The tool column's header is at its
top ("TOOLS"; collapsed, only the icon, over the tool icons). The Library's header sits at the strip's right, above
All Captures, so the thumbnails start at the left edge; collapsed, the strip is one slim row, "LIBRARY · N" with the
icon at the same right edge. Rejected: an edge rail along each panel, and layout toggles in the top bar.

## Light/dark toggle

A small sun/moon button at the far right of the top bar shows the theme a click switches to. The `appTheme` setting
is "system" (default: follow Windows), "dark" or "light"; the button stores dark or light. Every window follows it.

## Colour roles

The themes swap purple and green. Dark: green acts (New Blank Canvas, Capture, Copy, Fit, section headers, the
Library's current/selected images); purple selects (selected tool, Laser Pointer, pressed toggles, all one "Tool
Tint": dark purple fill, 1px purple border, no thick left bar). Light: purple acts, pale mint selects. Checkboxes and
sliders are purple in both (mint is too faint on white for them). Action buttons use the "Lift" gradient in both
themes (a lighter top easing into the colour by 60%); in light the colour is a deeper purple, `#4C0BE0`.
Rejected: Dusk, Crown and Sheen gradients; translucent Glow Glass and Accent Bar toggles; teal, mint-tint and neutral
light palettes.

## Follow-up (Andrew, 28 Nov 2026, settled in a grilling session)

- **Collapse icon, light mode:** the open panel's filled bar is the pale mint selection fill (`#c4f5e5`) with a mint
  edge (`#3fe0b8`); the outline and divider stay grey. Dark unchanged.
- **Outside the canvas:** the margin is one flat colour per theme, `#07090d` dark and `#f4f3f0` light. The cropped-out
  parts show only while the Crop tool is on (faded into that colour by the renamed "Outside darkness while cropping"
  setting); with any other tool nothing shows outside the canvas. This also fixes the strip of cropped-out picture
  that stopped abruptly at the margin's edge after a crop. The per-image "Show outside the canvas" checkbox and its
  Settings default are removed; old files and history steps carrying them are read and the value ignored.
- **Duplicate / Duplicate Original Image:** in the canvas menu (below a divider) and the Library menu. A new entry
  stamped now (so the newest), with a fresh history; from the canvas it opens, from the Library it does not switch.
  The original keeps the source's Background; it is greyed out for a blank canvas. No keyboard shortcuts.
- **Library right-click menu** (strip and All Captures): Open, Copy, Copy Original Image, Duplicate, Duplicate
  Original Image, divider, Delete (with Undo). On an image of a multi-selection only Delete is enabled, for all of them.
- **New From Clipboard:** a top-bar button between New Blank Canvas and Capture; the clipboard picture becomes the
  Capture of a new image, as if captured here (not copied back). Read natively (no webview prompt). With no picture
  the status line says "The clipboard has no picture to use". Ctrl+V is unchanged.
