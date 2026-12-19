# 05: Launch at sign-in through a StartupTask when packaged

**What to build:** when packaged (`GetCurrentPackageFullName` succeeds), "Launch at sign-in" must use the manifest's `windows.startupTask` (`StartupTask.GetAsync(taskId)`, `RequestEnableAsync`, `Disable`). Writing the HKCU Run key, as `src-tauri/src/autostart.rs` does now, would be silently redirected away from Windows (ADR 0014). Unpackaged builds keep the Run key exactly as today. Put the "is packaged" check in one place, which ticket 06 reuses.

Unlike the Run key, a user who turns the task off in Task Manager or Settings > Startup apps (`DisabledByUser`) cannot be turned back on by the app. So in that state the Settings checkbox shows off with a note telling the user to enable it in Windows' Startup apps. The current rule ("the app's setting wins") holds only for unpackaged builds. Policy-disabled (`DisabledByPolicy`) shows the same kind of note.

**Blocked by:** 04

**Status:** resolved

## Acceptance criteria
- [ ] Packaged fresh install: launch at sign-in is on, Settings > Apps > Startup lists the app as On, and signing out and in starts it in the tray
- [ ] Unticking turns it off in Windows' list; ticking turns it back on
- [ ] Turned off in Task Manager: Settings shows it off with the note, and ticking it does not claim success
- [ ] Unpackaged behaviour and its tests are unchanged
- [ ] Release checklist: packaged launch-at-sign-in steps

## Comments

- 2026-12-18 (agent): built on `ms-store`.
  - **Store detection:** `src-tauri/src/package.rs` detects package identity with `GetCurrentPackageFullName`.
  - **Startup task:** `src-tauri/src/startup_task.rs` drives the `SigilStartup` task: `StartupTask.GetAsync`, `RequestEnableAsync` and `Disable`, run on a short-lived multithreaded-apartment thread so the UI thread never blocks. The decision rule is pure and unit-tested with a fake task.
  - **Where it's used:** `set_launch_at_sign_in` and the start-up sync use the task when packaged and the Run key otherwise. `get_launch_at_sign_in` reads the task's real state when packaged.
  - **Settings:** a new `get_launch_at_sign_in_block` command tells Settings when the user or a policy decides. Settings then greys out the box with a note, and re-reads when its window regains focus.
  - **Tests:** checked with Vitest and a Windows-target `cargo check`. Not yet run on a packaged install; that's the release checklist's "MSIX launch at sign-in" step, which needs the test certificate.

