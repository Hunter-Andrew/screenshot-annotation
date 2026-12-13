# 02: Print Screen notice is wrong on Windows 10

**What to build:** `src-tauri/src/print_screen.rs` treats a missing `HKCU\Control Panel\Keyboard\PrintScreenKeyForSnippingEnabled` as **on** (`snipping_enabled_from(None) == true`). That is the Windows 11 default. On Windows 10 a missing value means **off**, so a fresh Windows 10 install would wrongly show the Print Screen notice. Make the default depend on the Windows build: Windows 11 is build 22000 or later. Read the build with `RtlGetVersion`; `GetVersionEx` lies to an app with no manifest entry for it. Also, `SETTINGS_URI` (`ms-settings:bluetooth`) opens Bluetooth on Windows 10, where the toggle is on `ms-settings:easeofaccess-keyboard`; choose the URI by build too. Update the notice's text and the release checklist item (M1 Print Screen notice) to match.

**Blocked by:** None

**Status:** resolved

## Acceptance criteria
- [ ] Missing value: on for build >= 22000, off below; explicit 0 and 1 are unchanged (unit tests for both builds)
- [ ] "Open Windows setting" opens the Keyboard accessibility page on Windows 10 and the current page on Windows 11
- [ ] Release checklist has a Windows 10 step for the notice

## Comments

- 2026-12-13 (agent): built on `ms-store`. The Windows build is read from `HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\CurrentBuildNumber` rather than `RtlGetVersion`: it is not shimmed either, and the code already reads the registry. Unit, component and e2e tests cover both versions (`?windows=10` mimics Windows 10 in the browser build). The release checklist has a Windows 10 step. Still to do: run that step on a Windows 10 PC (ticket 07).
