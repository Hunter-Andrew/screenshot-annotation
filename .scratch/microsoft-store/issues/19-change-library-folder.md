# 19: Choose the Library folder

**What to build:** Settings > Library gets **"Change folder…"** next to the read-only path (`src/settings/LibraryFolder.tsx`). It opens the Windows folder picker. This is available in every tier and in the NSIS build.

**Rules:**
- **Old folder left alone:** no file is moved, copied or deleted. Sigil just stops looking at the old folder, so its images leave the Library.
- **New folder is the Library from then on:**
  - new captures are saved there, in `YYYY-MM` subfolders as today
  - every PNG already in it appears in the Library, using the same rule as today: the folder itself plus one level of subfolders, hidden names skipped (`library_index::scan_pngs`)
  - PNGs made by Sigil keep their annotations editable; other PNGs open with none
- **Free-tier cap:** applies to the new folder as to any other (the 10 most recent images).
- **"Reset to default":** goes back to `Pictures\Sigil (Screenshot Annotation)`.
- **Stored in `settings.json`:** if the folder is missing at start-up (unplugged drive, deleted folder), Settings says so and the app uses the default until the folder is back or changed. Nothing is created in its place silently.
- **Warning:** pick a folder holding a very large number of PNGs (for example, all of Pictures), and the app warns before switching, because the Library lists them all.
- **Refused:** a folder the app cannot write to, with a message.

**Notes for the implementer:**
- Rust works out the Library root in several places (`library.rs`, `library_index.rs`, the folder watch, Undo of delete's kept copies, thumbnails keyed by path). They must all read the one setting, and the folder watch must restart on the new folder.
- Clear the in-memory Undo-of-delete copies for the old folder when switching.

**Blocked by:** None

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Changing the folder: the old folder's files are untouched and leave the Library; the new folder's PNGs appear; the next capture lands in the new folder
- [ ] Reset to default restores the Pictures folder
- [ ] A missing folder at start-up is reported, not silently recreated
- [ ] Release checklist step (real folder picker, a USB drive unplugged)
