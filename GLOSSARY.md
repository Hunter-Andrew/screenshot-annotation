# Sigil (Screenshot Annotation)

A Windows desktop tool for taking screenshots, marking them up, copying the result, and returning to past work.

## Language

**Capture**:
The original screenshot pixels, exactly as taken from the screen. Never altered.
A **blank canvas** (the "New blank canvas" button, Ctrl+N) is an Annotated Image made without a screenshot: it has no Capture. It is flagged `blank` in its model and holds only a generated transparent bitmap of the Settings' "New blank canvas" size (1920 x 1080 by default), so Crop, Export and the Library work unchanged. Its Background (the Setting's default) colours it, "Copy original image" is off for it, and otherwise it is annotated like any other image.
_Avoid_: Screenshot (in code/docs), snap, grab

**Annotation**:
One drawn element (text, arrow, line, pen stroke, box, etc.) placed on top of a Capture.
_Avoid_: Shape, markup, object

**Annotated Image**:
A Capture together with its Annotations, kept editable.
_Avoid_: Document, project, file

**Crop**:
The visible area of an Annotated Image. It narrows what is shown and exported without discarding any of the Capture. The visible area may also be larger than the Capture (canvas expansion): the Crop tool's handles and any Annotation drawn or moved past the edge make it bigger (except a Pen stroke, a Highlighter stroke and a Blur, which never grow it: what lies outside the visible area is clipped from the render but stays in the Annotation, and shows again if the area is widened), and the part outside the Capture is filled with the image's Background. A Text, Text box or Callout grows it while it is still being typed in, so what is typed never runs off the canvas out of sight; the image's own area changes only when the edit ends, as one Undo step with the typing. An area that an Annotation grew shrinks back when that Annotation shrinks, moves inside or is deleted, but never below its base (the Capture, or the Crop the user set); setting the area explicitly with the Crop tool makes it final.
_Avoid_: Trim, cut, canvas size

**Background**:
What fills the part of an Annotated Image's visible area that lies outside the Capture: White, Dark or Transparent. Dark is the colour of the "Dark image background" Setting (`#191919` until changed): it is applied whenever the image is drawn (editor, Export), so changing it also changes images already made, and it is never stored with an image. Chosen per image; a Setting gives the one new images start with. Never part of the Capture.
_Avoid_: Canvas colour, fill, margin (the margin is the dark space the editor shows around the image, which is not exported; its size is the Canvas margin Setting, 16 px by default, 0 to 200, and the "Canvas margin during crop" Setting, 150 px by default, 0 to 400, while the Crop tool is on, when a view in Fit re-fits to it with a short glide)

**Outside**:
Everything the editor shows outside the visible area: the margin around it, one flat colour per theme (`#07090d` dark, `#f4f3f0` light), and, only while the Crop tool is on, any cropped-out part of the Capture with its Annotations, faded into that colour by the "Outside darkness while cropping" setting. With any other tool the margin is the flat colour alone. Editor only; never part of an Export.
_Avoid_: Margin (means only the space around the area), workspace

**Blur**:
An Annotation that pixelates whatever lies beneath its box, in the editor, in the Library file's visible pixels and in every Export. Pixelate-only; the Capture underneath is never altered.
_Avoid_: Redact, mosaic, soft blur

**Eraser**:
A mode of the Pen tool (chosen in its Style panel's Mode group, with a size of 4 to 100 px) that cuts away the part of a Pen stroke the pointer passes over. The stroke becomes two or more Pen strokes, a shorter one, or nothing; one drag is one Undo step. It only ever touches Pen strokes (never a Highlighter stroke, shape, text, Callout, Blur or Pasted image). It removes ink from the Annotated Image, not from the Capture.
_Avoid_: Rubber, undo brush

**Stroke assist**:
The editor's Pen tool settings that help the hand while drawing, in one Style panel section: **Smoothing** and **Mouse speed**. They shape a stroke as it is drawn, are remembered with the Pen tool, and are never stored in a stroke (a drawn stroke keeps its shape when they change). Drawing mode's pen uses neither.
- **Smoothing**: 0 (Off) to 100%, 20% on a fresh install. Evens out the wobble of a Pen stroke; the stroke still starts and ends where the pointer did.
- **Mouse speed** (experimental): -100 to +100, Normal (0) in the middle. How far the ink travels for the mouse's movement during a stroke, measured from where it began: half as far at -100, twice as far at +100. During such a stroke the Windows pointer is hidden and a crosshair is drawn on the ink's tip; on release the pointer is put where the ink ended, so the next stroke starts under it.
_Avoid_: Stabilizer, streamline, sensitivity, DPI, pointer acceleration

**Callout**:
An Annotation of boxed text with a pointer tail that can be dragged to point anywhere. Resizing the box never moves where the tail points, and neither does moving it: dragging the box leaves the tail's tip where it was (the tail stretches), and holding Shift while dragging carries the tip along. Drawing one only places the tail: the press is the tip, the release is where the tail ends and the box starts (in the box corner nearest the tip, extending away from it), at a default size that grows with the text. It may have no text: an empty Callout stays (a Text Annotation with no text is not made). Its tailless sibling is the Text box. While a just-placed Callout is still being typed in, Undo takes the placing back.
_Avoid_: Speech bubble, note

**Text box**:
An Annotation of boxed text with no tail: the Callout's box (Stroke, Fill, Font, Text outline) as a tool of its own, drawn like Text by a click or a dragged-out area. It may have no text, like a Callout. (A Callout saved with its tail switched off, from before the two were split, opens as a Text box.)
_Avoid_: Callout without a tail, label

**Fitting text**:
A Text whose box fits its words: as wide as its longest line, growing to the right as it is typed in and shrinking when words are deleted, and wrapping only once it reaches its wrap width, the "Text minimum width" Setting (240 px by default) at the time it was placed. A Text placed by a click, or by a drag narrower than that, fits its text (never narrower than the dragged width); a wider drag is a box of the dragged width, fixed. Resizing its width by hand ends the fit: the box keeps the width given. Text, Text boxes and Callouts made before this (Dec 2026) keep their fixed width. The Text box and Callout tools never fit.
_Avoid_: Auto width, minimum width (it is no longer the least width of the box)

**Styled text** (run):
Part of the text of a Text or Callout that has its own size, Bold, Italic, Underline, Strikethrough or color, chosen while editing the box with the characters selected. Each such range of characters is a run (stored in the Annotation's `runs`, the text itself stays plain) and overrides only the properties it names; the rest follows the box's Font. Characters are selected with the keyboard or the mouse (a drag, a double-click on a word) and the Font controls then change only them; with a caret only they change the whole box. Alignment and the Text outline always belong to the whole box. A change of the whole box's size, Bold, Italic, Underline, Strikethrough or color clears that property on every run, so "make everything 24 px" does what it says. A bigger run makes its line taller.
_Avoid_: Rich text (in code and docs), span, formatting, mixed font

**Saved colors**:
The user's own list of colors, shown as circles in every color control of every tool (Stroke, Fill, Border, Font and run color, Text outline) and, for choosing only, for the Laser pointer in Settings. One list for all of them, kept in settings.json; it starts as 8 defaults and "Reset colors" in Settings puts those back. A click on a circle sets the Selected color; right-click offers Replace with selected color and Delete (both undoable in the open image, for the run only: ADR 0010); a circle can be dragged to another place; a + circle saves a Selected color that is not saved yet. A Saved color is copied into what uses it, never linked: replacing or deleting one changes no Annotation and no tool's color.
_Avoid_: Palette, swatches, custom colors, presets

**Selected color**:
The color a color control is set to now: the tool's, or the selected Annotation's. Shown as a long rounded bar under the Saved colors; a click on it opens the color picker (a wheel, brightness, hex code, eyedropper, Cancel). It may be a color that is not saved. A change sticks to the tool only while no Annotation is selected.
_Avoid_: Current color, active color, custom color

**Pasted image**:
A picture pasted from the clipboard into an Annotated Image as an Annotation of its own, which can be moved, resized, given a border and made translucent. It is not part of the Capture.
_Avoid_: Sticker, overlay image

**Copy and paste of Annotations**:
Ctrl+C with Annotations selected (or the right-click menu's "Copy Annotation") copies them inside the editor; Ctrl+V pastes them into the open Annotated Image as new Annotations, on top and selected, as one Undo step. In the image they came from each paste lands 20 px further down and right; in another image the first paste lands where they were. The system clipboard then holds only a marker, so a picture or text copied afterwards wins the next paste. With nothing selected Ctrl+C still copies the image as an Export.
_Avoid_: Duplicate (makes a new Annotated Image), clone

**Library**:
The collection of every Annotated Image the user has made.
_Avoid_: History, gallery

**Duplicate**:
A new Annotated Image copied from another, made from the canvas's or a Library thumbnail's right-click menu. "Duplicate" copies all of it (Annotations, Crop, Background, pasted pictures); "Duplicate Original Image" copies only the Capture, with the source's Background (not offered for a blank canvas). Either is a new Library entry stamped with the time it was made, so it is the newest, with an undo history of its own. From the canvas it opens; from the Library it is added without switching images.
_Avoid_: Clone, copy (Copy puts a picture on the clipboard)

**Last changed**:
When an Annotated Image's Annotations, Crop or Background last changed: adding, editing, moving, reordering or deleting an Annotation, a Crop, a Background, or an Undo or Redo. The Library (Strip and grid) is ordered by it, most recent first (a Library group by its newest member), and its date headings follow it; a thumbnail's time stays the capture time. Opening or viewing an image never changes it. An Undo of a change made since the image was opened puts back the time before that change; an Undo of a step from an earlier run counts as a change now; a Redo puts back the time of the change it redoes. An image that has not changed since this was added (Dec 2026) uses its capture time. A Duplicate is stamped with the moment it was made. Stored in the image's file (ADR 0012), never taken from the file's write time.
_Avoid_: Modified date, last edited, updated

**Library Strip**:
The horizontal row of Annotated Image thumbnails along the bottom of the editor; one of two views of the Library (the other is the full grid). The panel icon in its header (at the right, above "All Captures") collapses it to one slim row and expands it again; the choice is kept between launches.
_Avoid_: Tray (means the Windows system tray), filmstrip, recent captures

**Library group**:
Annotated Images kept together in the Library Strip and grid: made by selecting thumbnails (Ctrl+click, Shift+click) and pressing Group (the selection bar or the right-click menu; there is no shortcut). An image is in at most one group; a group needs two images, and one left alone is shown as an ordinary image. A group is one block in the Library order, at its newest member's Last changed or the time its membership last changed, if later, so changing any member, or adding or removing one, moves the whole group to the front; members are ordered by their own Last changed. Shown as a tinted frame with a tab on its edge (▾, its name, the count); a group may have a name and a colour (Group settings, from the right-click menu, or double-click the name) and may be **collapsed** to one stack the size of a thumbnail, its most recently changed image in front: a plain click on the stack expands it, Ctrl+click picks all of it. Group, Add to [the open image's group], Remove from group and Ungroup, and renaming or recolouring, are steps of the **Library history** (Undo on their notice, or Ctrl+Z / Ctrl+Y in the grid), never of an image's own undo; collapsing is not a step. A Duplicate joins its source's group. Stored in each member's file (ADR 0013), never in an Export.
_Avoid_: Folder, album, stack (except a collapsed group), tag, collection

**Delay timer**:
Taking a Capture after a wait of 3 seconds, started from the tray menu or the editor's top bar, so menus and tooltips can be opened first. A countdown badge follows the mouse pointer and is not part of the Capture.
_Avoid_: Timer capture, scheduled capture

**Laser pointer**:
The feature that shows an audience where the mouse is during a demo or screen share, and the mark it draws in place of the mouse pointer: a small bright core with a soft haze and a thin ring, red by default (colour, size and the click ripple are Settings). While it is on, in laser pointer mode, it follows the mouse over the whole desktop, in every app. Switched on and off by its own global hotkey (default Alt+P), the tray item or the editor's toggle; off at every start. It is hidden from Captures, is not an Annotation and is never part of an Annotated Image.
_Avoid_: Pointer highlight, laser dot, pointer dot, cursor highlight, spotlight

**Drawing mode**:
A temporary state, started and ended by its own global hotkey (default Alt+D), in which the user draws arrows, rectangles, pen strokes and highlighter strokes over the live desktop for an audience, and can use the Eraser (key E, a toolbar button) to cut away parts of the pen strokes, with the eraser size saved with the editor's Pen tool; one drag is one Undo step, and it never touches the other drawings. Nothing is saved; leaving the mode clears every drawing. A Capture taken during it includes the drawings. Its drawings are not Annotations and never reach the Library.
_Avoid_: Screen annotation, whiteboard, markup mode

**Editor hotkey**:
A global hotkey (default Alt+E, changed in Settings > Shortcuts) that opens the editor window, or closes it to the tray when it is open. The editor never opens by itself when the app starts: at startup the app is only in the tray, and the editor opens only on an action of the user (the tray icon, the tray menu, this hotkey, a finished Capture, or starting the app again once it has been running for a few seconds).
_Avoid_: Show-editor key, window hotkey

**Tier**:
What the Store build of the app allows, decided by the Microsoft Store subscription (ADR 0013).
- **Free:** the permanent free version. It has a **daily limit** of 10 annotated images a day, and only the 10 most recent images are in the Library.
- **Premium:** no limits. It comes from a **Subscription** (Monthly or Yearly, bought in the Store) or from the **Premium trial**, 3 weeks of Premium the app gives a new install with no card.
- **Expired:** a Premium trial or Subscription that has ended; the app is then Free.

The NSIS build has no Tier and no limits.
_Avoid_: License (in UI text), Pro, paid version, plan (except Monthly/Yearly), lapsed, locked

**Daily limit**:
In the Free Tier, at most 10 images a day may be annotated with the counted tools (every tool except the Pen, the Pen Eraser, the Highlighter and Crop). An image counts once per day, when a counted tool first places an object on it; after that it is unlimited that day. Captures, Copy and viewing are never limited. Resets at local midnight.
_Avoid_: Quota, credits, allowance

**Export**:
The flattened image produced from an Annotated Image for use outside the app (clipboard or Save as). It is a plain image that never carries the editable data or the original Capture.
_Avoid_: Render, output
