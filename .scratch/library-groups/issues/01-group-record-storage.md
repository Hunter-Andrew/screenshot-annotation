# 01: Group record in each file (`snGR`), list, write, keep on auto-save

**What to build:** Rust `library_group.rs` (find, set, keep the `snGR` chunk; CRC), the list reads it from each file's head, `library_set_groups` rewrites records in place under a write lock shared with `library_update`, which carries the old record over; cached thumbnails are renamed, not remade. Bridge `setLibraryGroups`, `LibraryItem.group`; fake bridge does the same. `stripEmbedded` drops `snGR`. Spec item 22.

**Blocked by:** None

**Status:** resolved

## Acceptance criteria
- [x] Rust tests: write after `snCT`, read from the head, replace, remove, keep on auto-save, refuse oversize
- [x] The list carries the record
- [x] `cargo check` and `cargo test` of the whole app (Linux)
- [ ] A run on the Windows test PC
