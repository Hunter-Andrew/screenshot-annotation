---
status: accepted
---

# Saved color undo steps live in the open image's history, in memory only

## Context

The Saved colors (GLOSSARY) are one list shared by every image, stored in settings.json. Andrew asked for Replace and Delete of a Saved color to be undoable (adding and reordering are not: they are easy to correct). Undo in the app belongs to one Annotated Image and is written to a history file next to it (ADR 0004), kept for 60 days and restored when the image is opened again. A Saved color is not part of any image.

## Decision

- **A Replace or Delete is a step of the image open in the editor**, so Ctrl+Z and the Undo button take it back in order with that image's other edits. It is an `Edit` of its own (`savedColors`) that the edit session applies to the Saved colors store instead of the image; it never changes the image and never triggers an auto-save.
- **Undo finds the same circle wherever it is now.** Each circle has an id for the run (never stored), so Undo of a Replace puts back the circle that was replaced even after it was dragged elsewhere, and Undo of a Delete puts the circle back at its old position (or at the end if the list is now shorter). A step whose circle no longer exists is skipped like any stale step.
- **These steps are never written to the history file.** They last while the app runs: the editor keeps an image's whole history in memory when another image replaces it, and uses it again when that image is reopened in the same run, provided the history file still holds the rest of it. After a restart only the image's own steps come back.
- **No image open: no undo.** Replace and Delete still work. (The Style panel is only shown with an image open, so this does not happen today.)
- **Settings cannot change the Saved colors** except Reset colors, which has its own confirmation and is not undoable. The Laser pointer setting only chooses one.

## Considered options

- **A separate undo history for the Saved colors:** rejected; two Undo stacks in one window would make Ctrl+Z ambiguous.
- **Writing the steps to the history file:** rejected; undoing a weeks-old palette edit, after the list changed many times since, would be a surprise, and the file would depend on per-run ids.

## Consequences

- A picker session that recolors a selected Annotation is one step (`EditSession.beginGroup`/`endGroup`); Cancel takes it back and leaves the history as it was.
- Reopening an image after a restart loses its Saved color steps, as intended.
