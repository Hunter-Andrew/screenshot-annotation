# 03: Explain a missing WebView2 runtime instead of failing silently

**What to build:** Windows 10 does not guarantee the WebView2 runtime, and an MSIX package cannot run its installer (ADR 0013 rejected bundling a fixed-version runtime). At start-up, before any webview is created, check for the runtime (`GetAvailableCoreWebView2BrowserVersionString`, through `webview2-com` or the WebView2 loader). If it is missing, show a native Windows message box naming the problem with a link to Microsoft's WebView2 download page, then exit cleanly. Log it in the diagnostics log. The Store listing's description and system requirements mention WebView2 (ticket 12).

**Blocked by:** None

**Status:** ready-for-agent

## Acceptance criteria
- [ ] On a Windows 10 VM with WebView2 uninstalled, starting the app shows the message, and no crash dialog or invisible tray process is left behind
- [ ] With WebView2 present, start-up time is unchanged (measured as in the release checklist's Speed section)
- [ ] Release checklist step added
