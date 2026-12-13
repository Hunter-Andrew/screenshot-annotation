//! The WebView2 runtime check (Microsoft Store ticket 03). Every window of the app is a WebView2
//! webview. Windows 11 ships the runtime, but Windows 10 does not guarantee it, and an MSIX package
//! cannot run its installer (ADR 0013 rejected bundling a fixed-version runtime). Without this check
//! a missing runtime leaves no window and no clue. So before Tauri starts, ask the WebView2 loader
//! for the installed version. If there is none, say so in a plain Windows message box that offers
//! Microsoft's download page, then exit.

use std::sync::OnceLock;

/// Microsoft's WebView2 download page (the Evergreen Bootstrapper is the first download there).
pub const DOWNLOAD_URL: &str = "https://developer.microsoft.com/microsoft-edge/webview2/";

/// The message box's text. Yes opens `DOWNLOAD_URL`.
pub const MESSAGE: &str = "Sigil needs the Microsoft Edge WebView2 Runtime, which is not installed on this PC.\n\n\
It is a free component from Microsoft that Windows 11 includes. Open Microsoft's download page now?\n\n\
After installing it, start Sigil again.";

static VERSION: OnceLock<Option<String>> = OnceLock::new();

/// The version the loader reported (`None`: not installed), for the startup log line.
pub fn version_for_log() -> String {
    match VERSION.get() {
        Some(Some(version)) => format!("WebView2 runtime {version}"),
        Some(None) => "WebView2 runtime missing".to_string(),
        None => "WebView2 runtime not checked".to_string(),
    }
}

/// A usable version string, or `None` for an empty or missing one.
pub fn usable(version: Option<String>) -> Option<String> {
    version.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

/// Checks for the runtime. Returns false, after explaining in a message box, when it is missing:
/// the caller must then exit without starting Tauri.
pub fn ensure_installed() -> bool {
    let version = VERSION.get_or_init(|| usable(installed_version()));
    if version.is_some() {
        return true;
    }
    explain_missing();
    false
}

#[cfg(windows)]
fn installed_version() -> Option<String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::GetAvailableCoreWebView2BrowserVersionString;
    use windows::core::{PCWSTR, PWSTR};
    let mut info = PWSTR::null();
    // SAFETY: a null folder asks for the installed Evergreen runtime; `info` receives a CoTaskMem string
    // (or stays null), which `take_pwstr` copies and frees.
    let result = unsafe { GetAvailableCoreWebView2BrowserVersionString(PCWSTR::null(), &mut info) };
    if info.is_null() {
        return None;
    }
    let version = webview2_com::take_pwstr(info);
    result.ok().map(|_| version)
}

#[cfg(not(windows))]
fn installed_version() -> Option<String> {
    Some("not Windows".to_string())
}

#[cfg(windows)]
fn explain_missing() {
    use windows::core::{w, HSTRING};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDYES, MB_ICONERROR, MB_SETFOREGROUND, MB_YESNO, SW_SHOWNORMAL,
    };
    // SAFETY: plain Win32 calls with owned, NUL-terminated strings and no parent window.
    unsafe {
        let answer = MessageBoxW(
            None,
            &HSTRING::from(MESSAGE),
            w!("Sigil (Screenshot Annotation)"),
            MB_YESNO | MB_ICONERROR | MB_SETFOREGROUND,
        );
        if answer == IDYES {
            ShellExecuteW(None, w!("open"), &HSTRING::from(DOWNLOAD_URL), None, None, SW_SHOWNORMAL);
        }
    }
}

#[cfg(not(windows))]
fn explain_missing() {
    eprintln!("{MESSAGE}");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_or_missing_version_means_not_installed() {
        assert_eq!(usable(None), None);
        assert_eq!(usable(Some(String::new())), None);
        assert_eq!(usable(Some("  ".into())), None);
        assert_eq!(usable(Some("131.0.2903.70".into())), Some("131.0.2903.70".into()));
    }

    #[test]
    fn the_message_names_the_runtime_and_what_to_do() {
        assert!(MESSAGE.contains("Microsoft Edge WebView2 Runtime"));
        assert!(MESSAGE.contains("start Sigil again"));
        assert!(DOWNLOAD_URL.starts_with("https://developer.microsoft.com/"));
    }
}
