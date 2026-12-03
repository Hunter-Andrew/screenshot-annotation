---
status: accepted
---

# The Library is ordered by when each image last changed, stored in the image

## Context

The Library Strip and grid were ordered by capture time (the time in the file name), on purpose: editing an old image did not move it. Andrew asked for them to be ordered by when an image's Annotations last changed instead, so work in progress stays at the front. What counts: adding, editing, moving, reordering or deleting an Annotation, a Crop, a Background, and Undo. Undoing a change made in this sitting should put the image back where it was; Redo should put it back where the change had put it. He does not edit the Library files outside the app and does not care how Explorer orders them.

## Decision

- **The time lives in the model** (`changedAt`, ms since the epoch), set by the edit session on every change. Each undo step made since the image was opened carries the value it replaced (`Step.before`), so Undo puts it back and Redo puts back the step's own time. Steps restored from an earlier run carry no `before`: undoing one counts as a change now, since restoring a weeks-old time after the image was looked at and edited since would be a surprise.
- **A copy is written to a small chunk, `snCT`, right after IHDR** (ADR 0004), so the Library list (Rust) reads it from each file's first 53 bytes without parsing `snAP`, and caches it with the pixel size.
- **A file without it uses its capture time**: every image saved before this change keeps its place until it is next changed. No migration rewrites the Library.
- **Date headings follow the last change; a thumbnail's time stays the capture time.**
- **Duplicate and Duplicate Original Image stamp the copy with the moment it was made**, so it is the newest even when its source changed in the same second (the file name holds the time only to the second).

## Considered options

- **The file's write time from Windows:** rejected. A copy, a sync client or a restore changes it, an Undo of a change could not put the old time back, and images edited before the switch would jump forward at once.
- **The time inside `snAP`'s JSON only:** rejected; listing the Library would have to read and parse each file's model, which can be large (pen strokes).

## Consequences

- An image moves to the front about a second after a change (the auto-save, then the Library's folder watch).
- An older app keeps `changedAt` in the model but writes no `snCT` when it saves an image, so the Library lists that image by its capture time until it next changes in this version.
