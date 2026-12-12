# 06: Packaged builds: no "Check for updates", data folders and coexistence

**What to build:** with the "is packaged" check from ticket 05:

- **Check for updates:** hide "Check for updates" in Settings > About when packaged, since the Store updates the app. Show the version only. The Platform bridge reports `isPackaged` so the UI and the fake bridge can test both states.
- **Data folders:** verify on the test PC where settings, history, thumbnails and the diagnostics log land when packaged. Expect `%LOCALAPPDATA%\Packages\<package family name>\LocalCache\...`. Check whether the Library (Pictures) is shared with an NSIS install, and record the findings in this ticket.
- **Settings import (only if Andrew wants it; spec question "Existing settings"):** a one-time copy of `settings.json`, tool styles and saved colors from the NSIS install's folder on the first packaged run.
- **Coexistence:** if the NSIS build is running or installed when the packaged app starts, say so once: "Uninstall the other copy of Sigil so they don't both claim Print Screen". The two must not fight silently over the hotkey.

**Blocked by:** 05

**Status:** needs-info (settings import question)

## Acceptance criteria
- [ ] Packaged: no "Check for updates"; unpackaged: unchanged
- [ ] Findings on the data folders recorded here
- [ ] Both builds installed: the packaged one warns once
