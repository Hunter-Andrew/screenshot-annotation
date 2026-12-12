# 07: Windows 10 test machine and a Windows 10 section in the release checklist

**What to do:**
- **Agent:** add a "Windows 10" section to `docs/release-checklist.md`. It covers:
  - capture on mixed-DPI monitors
  - the Print Screen notice (ticket 02) and the missing WebView2 message (ticket 03)
  - fonts (Segoe UI and `system-ui`: Windows 10 has no Segoe UI Variable)
  - light and dark themes
  - tray, launch at sign-in, laser pointer and drawing mode click-through
- **Andrew:** set up a Windows 10 22H2 machine or VM and run the section once on the MSIX build.

**Blocked by:** 02, 03, 04

**Status:** ready-for-human

## Acceptance criteria
- [ ] Checklist section written
- [ ] First Windows 10 pass done; failures filed as tickets here
