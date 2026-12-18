# 03: Frames, stacks, selection bar, menus, Group settings, Library history

**What to build:** `GroupViews.tsx` (frame with tab, stack, selection buttons, notice, Group settings), `useLibraryGroups.ts` (writes shown at once, history, notice), wiring in Editor.tsx, styles in both themes. Spec items 7, 8, 11-14, 16-21.

**Blocked by:** 01, 02

**Status:** resolved

## Acceptance criteria
- [x] Editor tests: Group from the bar, notice Undo, grid Ctrl+Z/Y, editor Ctrl+Z untouched, collapse/expand, Ctrl+click a stack, rename, Group settings, Remove ends a group of two, auto-save keeps the group, Duplicate joins
- [ ] Andrew's testing on Windows (UAT), then decide on "Keep grouping" for new captures
