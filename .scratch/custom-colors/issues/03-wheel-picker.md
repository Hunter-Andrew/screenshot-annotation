# 03: Wheel color picker with hex, eyedropper and Cancel

**What to build:** Clicking the bar opens the wheel picker (prototype C). Live changes, outside click keeps, Escape/Cancel reverts, hex applies when valid, EyeDropper button. One picker session on a selected Annotation is one Undo step. Spec items 8-12, 16.

**Blocked by:** 02

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Picker overlaps the canvas, aligned to the panel's right edge
- [ ] Cancel/Escape restore the color; outside click keeps it
- [ ] A long drag on a selected Annotation undoes in one step
