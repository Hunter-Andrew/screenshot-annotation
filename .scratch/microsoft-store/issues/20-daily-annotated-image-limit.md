# 20: The Free tier's daily limit: 10 annotated images

**What to build:** spec: Licensing, items 7 to 11.

- **Counted and unlimited tools:**
  - **counted:** Arrow, Line, Rectangle, Ellipse, Text, Text box, Callout, Blur and pasted images
  - **unlimited:** Pen, Pen Eraser, Highlighter and Crop
  - keep the split in one table, next to the tool registry
- **Counting:**
  - The first time a counted tool places an object on an image on a given local day, the editor asks Rust (`claim_annotated_image(path)`).
  - If the image was already counted today, or the tier isn't Free, the answer is yes at once.
  - Otherwise the image takes one of the day's 10, if any are left.
  - Rust keeps today's date and the set of counted images in the app's data folder, reset at local midnight. Rust is the authority; the webview cannot change the count.
- **A blank canvas** counts like any image.
- **Moving, restyling or deleting** an existing object never counts; only placing a new one does.
- **Pasting or duplicating** an annotation counts like placing one.
- **At the limit:**
  - on an image not yet counted, a counted tool places nothing and opens the upgrade prompt (ticket 09)
  - the tool stays selected, and the unlimited tools work as usual
  - images already counted today keep working fully
- **The counter:**
  - a small label in the editor's top bar, hidden on a fresh day
  - from the first counted image: "9 of 10 annotated images left today"
  - at 0: "No annotated images left today · Upgrade"
  - it updates in every editor window and resets at local midnight, also while the app is open
- **Not counted at all** in Premium, the trial or the NSIS build: no counter is shown.

**Blocked by:** 08

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Unit tests (Rust): a second object on a counted image is free; the 11th new image is refused; midnight resets; another tier always allows
- [ ] e2e (fake bridge, Free): the counter appears after the first Arrow and counts down; the Pen, Eraser, Highlighter and Crop never count; at 0, an Arrow on a new image opens the upgrade prompt and places nothing, while a Pen stroke works
- [ ] e2e: Premium and trial show no counter
