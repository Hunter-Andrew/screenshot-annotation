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

**Status:** resolved

## Acceptance criteria
- [x] Changing the folder: the old folder's files are untouched and leave the Library; the new folder's PNGs appear; the next capture lands in the new folder
- [x] Reset to default restores the Pictures folder
- [x] A missing folder at start-up is reported, not silently recreated
- [x] Release checklist step (written; still to be run on the test PC) (real folder picker, a USB drive unplugged)

## Comments

**2026-12-19 (Claude):** Built.

**Rust**
- `src-tauri/src/library_location.rs` holds the rules, all tested:
  - `resolve(chosen, default, is_dir)`
  - `stored_choice`: picking the default itself stores nothing, so the default keeps following Pictures
  - `refusal`: the folder must exist and take a test file, which is removed again
  - `MANY_PNGS = 1000`
- `settings.json` gains `libraryFolder`. A null, empty or odd value means the default.
- In `lib.rs`, `library_root()` now goes through `library_location()`, so every Library command follows the setting. `library_save` no longer builds its own Pictures path.
- New commands:
  - `library_folder_status`
  - `pick_library_folder`: the Windows picker; it also reports a refusal and the PNG count
  - `set_library_folder(folder | null)`: re-checks the folder, saves it, and clears the Undo-of-delete copies and the size cache
- The chosen folder is checked on every use, not only at start-up:
  - when it's missing, the default is used and Settings says so
  - when it comes back (drive plugged in), it's used again without a restart
  - a missing folder is never created
- The implementer notes mentioned a folder watch, but there isn't one: the webview polls `library_signature` (ADR 0008). The Library therefore follows a switch within about 2 seconds with no extra event.

**Settings > Library**
- New buttons: "Change folder…" and "Reset to default". Reset shows only when a chosen folder is set or missing.
- Picking a folder with more than 1,000 PNGs asks first ("Use this folder?").
- A refusal is shown as an alert.
- The status is re-read when the window regains focus.

**Known edge:** an image open in the editor from the old folder behaves like a file deleted in Explorer. Its auto-save is refused, because the file is no longer in the Library.

**Tests:** Rust (location and settings), Vitest (5 Settings cases), and e2e (`tray-settings.spec.ts`).
