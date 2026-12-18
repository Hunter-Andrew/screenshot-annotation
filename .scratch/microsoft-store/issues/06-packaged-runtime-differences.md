# 06: Packaged builds: no "Check for updates", data folders and coexistence

**What to build:** with the "is packaged" check from ticket 05:

- **Check for updates:** hide "Check for updates" in Settings > About when packaged, since the Store updates the app. Show the version only. The Platform bridge reports `isPackaged` so the UI and the fake bridge can test both states.
- **Data folders:** verify on the test PC where settings, history, thumbnails and the diagnostics log land when packaged. Expect `%LOCALAPPDATA%\Packages\<package family name>\LocalCache\...`. Check whether the Library (Pictures) is shared with an NSIS install, and record the findings in this ticket.
- **No settings import:** Andrew decided the Store build starts fresh (2026-12-13).
- **Coexistence:** if the NSIS build is running or installed when the packaged app starts, say so once: "Uninstall the other copy of Sigil so they don't both claim Print Screen". The two must not fight silently over the hotkey.

**Blocked by:** 05

**Status:** ready-for-human

## Acceptance criteria
- [ ] Packaged: no "Check for updates"; unpackaged: unchanged
- [ ] Findings on the data folders recorded here
- [ ] Both builds installed: the packaged one warns once

## Comments

- 2026-12-18 (agent): built on `ms-store`.
  - **Check for updates:** a new `is_packaged` command and `isPackaged()` on the bridge hide "Check for updates" in Settings > About for the Store build. The browser build mimics the Store build with `?packaged=1`.
  - **Other-copy warning:** at start-up the Store build looks for the NSIS build's entry in the per-user Uninstall registry key (`package::nsis_build_installed`). If it finds one, it shows a Windows message once, on its own thread so start-up isn't held up. `other_copy_warned` in `settings.json` makes sure it's shown only once.
  - **Settings import:** none (decided).
  - **Still to do (ready-for-human):** on the test PC, record where the Store build's data folders land and whether it starts fresh (release checklist > MSIX).

