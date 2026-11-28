# 01: Saved colors storage, sync and Reset colors

**What to build:** `saved_colors` in settings.json with Rust validation, `get/set/reset_saved_colors` commands and a `saved-colors` event; bridge methods (`getSavedColors`, `setSavedColors`, `resetSavedColors`, `onSavedColors`) in the Tauri and fake bridges; a front-end store that every window shares; Settings > "Reset colors" with confirmation. Spec items 6, 7.

**Blocked by:** None

**Status:** resolved

## Acceptance criteria
- [ ] Fresh install shows the 8 defaults; a set list survives a restart; bad entries are dropped
- [ ] A change from one window reaches the others
- [ ] Reset colors asks first, then restores the defaults
- [ ] TS/Rust defaults parity test
