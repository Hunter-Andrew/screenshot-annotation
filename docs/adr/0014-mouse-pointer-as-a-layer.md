---
status: accepted
---

# The mouse pointer is a layer beside the Capture, recorded every time

Whether a screenshot should show the mouse is often only clear once it is open. So every Capture records the mouse pointer at the moment the screen is frozen, but apart from the Capture's pixels: a small picture with transparency, its place in Capture pixels, and whether it is shown. The editor's **Show Mouse** switch shows or hides it in the open image, at any time, as an undo step; the choice also becomes the setting new Captures start with (`showMousePointer`, off on a fresh install, as the app always behaved). We chose this over a setting that burns the pointer in, which could not be changed after the capture and would alter the Capture (ADR 0002).

## Consequences

- The Capture stays as taken: "Copy Original Image" and "Duplicate Original Image" never have the pointer. Every other Export has it only while it is shown, and so has the automatic clipboard copy of a new Capture.
- The Library file holds the pointer's picture even while hidden, like the unblurred Capture (ADR 0004). It rides as an `snIM` chunk with the id `mouse-pointer`, and the model names its place (`mousePointer`), so such a file is format version 2.
- It is drawn over the Capture and under every Annotation, so a Blur covers it. It is not an Annotation: it cannot be selected or moved.
- It is cut off at the edges of the Capture. A Capture with no pointer inside it records none, and neither do images from before this; the switch then only sets what new Captures do.
- Windows never draws the pointer into the frozen frames, so its shape is drawn apart, on black and on white, to work out its transparency. Parts that invert the screen (the text I-beam) are turned into the opposite of the frozen pixels beneath.
- While the Laser pointer hides the Windows arrow there is nothing to record.
