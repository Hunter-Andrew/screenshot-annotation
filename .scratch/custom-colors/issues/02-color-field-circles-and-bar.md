# 02: ColorField with saved circles, Selected color bar, + and right-click menu

**What to build:** Replace the fixed 8 swatches, native color input and hex field of `ColorField` with: the saved circles (choose, ring), the + circle (contrast plus), the Selected color bar, the right-click menu (Replace with selected color, Delete) and drag-to-reorder. Mixed state. Spec items 1-5, 13.

**Blocked by:** 01

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Every color control of every tool shows the same saved colors; a change shows everywhere at once
- [ ] + appears only for an unsaved Selected color, adds it at the end
- [ ] Replace disabled when equal or mixed; Delete removes; drag reorders
