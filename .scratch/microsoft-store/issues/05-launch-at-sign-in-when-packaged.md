# 05: Launch at sign-in through a StartupTask when packaged

**What to build:** when packaged (`GetCurrentPackageFullName` succeeds), "Launch at sign-in" must use the manifest's `windows.startupTask` (`StartupTask.GetAsync(taskId)`, `RequestEnableAsync`, `Disable`). Writing the HKCU Run key, as `src-tauri/src/autostart.rs` does now, would be silently redirected away from Windows (ADR 0013). Unpackaged builds keep the Run key exactly as today. Put the "is packaged" check in one place, which ticket 06 reuses.

Unlike the Run key, a user who turns the task off in Task Manager or Settings > Startup apps (`DisabledByUser`) cannot be turned back on by the app. So in that state the Settings checkbox shows off with a note telling the user to enable it in Windows' Startup apps. The current rule ("the app's setting wins") holds only for unpackaged builds. Policy-disabled (`DisabledByPolicy`) shows the same kind of note.

**Blocked by:** 04

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Packaged fresh install: launch at sign-in is on, Settings > Apps > Startup lists the app as On, and signing out and in starts it in the tray
- [ ] Unticking turns it off in Windows' list; ticking turns it back on
- [ ] Turned off in Task Manager: Settings shows it off with the note, and ticking it does not claim success
- [ ] Unpackaged behaviour and its tests are unchanged
- [ ] Release checklist: packaged launch-at-sign-in steps
