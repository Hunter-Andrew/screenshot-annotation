//! Whether this run has MSIX package identity, i.e. was installed from the Microsoft Store build
//! (ADR 0013). It picks how launch at sign-in works and whether "Check for updates" is offered
//! (Microsoft Store tickets 05 and 06). It never decides the tier: that is fixed when the exe is
//! compiled (ticket 21), so a Store exe copied out of its folder gains nothing from being unpackaged.

use std::sync::OnceLock;

/// True when the process runs with package identity (installed from an MSIX package).
pub fn is_packaged() -> bool {
    static PACKAGED: OnceLock<bool> = OnceLock::new();
    *PACKAGED.get_or_init(detect)
}

#[cfg(windows)]
fn detect() -> bool {
    use windows::Win32::Foundation::{APPMODEL_ERROR_NO_PACKAGE, ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS};
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;
    let mut length = 0u32;
    // SAFETY: a zero length with no buffer only asks for the size; Windows writes `length` alone.
    let status = unsafe { GetCurrentPackageFullName(&mut length, None) };
    match status {
        APPMODEL_ERROR_NO_PACKAGE => false,
        ERROR_INSUFFICIENT_BUFFER | ERROR_SUCCESS => true,
        _ => false,
    }
}

#[cfg(not(windows))]
fn detect() -> bool {
    false
}

/// The name the NSIS installer gives the app in Settings > Apps (Add/Remove Programs): `productName` in
/// tauri.conf.json.
pub const NSIS_DISPLAY_NAME: &str = "Sigil (Screenshot Annotation)";

/// Whether an uninstall entry's DisplayName is the NSIS build's.
pub fn is_nsis_entry(display_name: &str) -> bool {
    display_name.trim().eq_ignore_ascii_case(NSIS_DISPLAY_NAME)
}

/// The warning the Store build shows once when the NSIS build is installed too (ticket 06).
pub const OTHER_COPY_WARNING: &str = "Another copy of Sigil, the downloaded (non-Store) version, is also installed on this PC.\n\n\
Both copies claim Print Screen and the tray, so only one works properly. Uninstall the other copy in Windows Settings > Apps > Installed apps \
(it is listed as \"Sigil (Screenshot Annotation)\" by its own publisher, not the Microsoft Store).\n\n\
Your images are kept either way: both copies use the same Library folder.";

/// Whether the per-user NSIS build is installed: an entry under
/// `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall` whose DisplayName is `NSIS_DISPLAY_NAME`.
/// A packaged app reads the real HKCU (only its writes are redirected), so the Store build can see it.
#[cfg(windows)]
pub fn nsis_build_installed() -> bool {
    use windows::core::{w, HSTRING, PWSTR};
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ, RRF_RT_REG_SZ,
    };
    let mut key = HKEY::default();
    // SAFETY: a static key path; `key` receives the handle, closed below.
    let opened = unsafe {
        RegOpenKeyExW(HKEY_CURRENT_USER, w!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall"), None, KEY_READ, &mut key)
    };
    if opened != ERROR_SUCCESS {
        return false;
    }
    let mut found = false;
    for index in 0.. {
        let mut name = [0u16; 256];
        let mut length = name.len() as u32;
        // SAFETY: `name` and `length` describe a valid buffer.
        let status = unsafe { RegEnumKeyExW(key, index, Some(PWSTR(name.as_mut_ptr())), &mut length, None, None, None, None) };
        if status != ERROR_SUCCESS {
            break;
        }
        let subkey = HSTRING::from_wide(&name[..length as usize]);
        let mut value = [0u16; 512];
        let mut size = (value.len() * 2) as u32;
        // SAFETY: `value` and `size` (in bytes) describe a valid buffer.
        let read = unsafe {
            RegGetValueW(key, &subkey, w!("DisplayName"), RRF_RT_REG_SZ, None, Some(value.as_mut_ptr().cast()), Some(&mut size))
        };
        if read == ERROR_SUCCESS {
            let chars = (size as usize / 2).saturating_sub(1).min(value.len());
            if is_nsis_entry(&String::from_utf16_lossy(&value[..chars])) {
                found = true;
                break;
            }
        }
    }
    // SAFETY: `key` was opened above.
    unsafe {
        let _ = RegCloseKey(key);
    }
    found
}

#[cfg(not(windows))]
pub fn nsis_build_installed() -> bool {
    false
}

/// Shows `OTHER_COPY_WARNING` in a Windows message box on its own thread, so start-up goes on.
#[cfg(windows)]
pub fn show_other_copy_warning() {
    std::thread::spawn(|| {
        use windows::core::{w, HSTRING};
        use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONWARNING, MB_OK, MB_SETFOREGROUND};
        // SAFETY: owned, NUL-terminated strings and no parent window.
        unsafe {
            MessageBoxW(None, &HSTRING::from(OTHER_COPY_WARNING), w!("Sigil (Screenshot Annotation)"), MB_OK | MB_ICONWARNING | MB_SETFOREGROUND);
        }
    });
}

#[cfg(not(windows))]
pub fn show_other_copy_warning() {}

#[cfg(test)]
mod tests {
    #[test]
    fn a_test_run_is_not_packaged() {
        assert!(!super::is_packaged());
    }

    #[test]
    fn recognises_the_nsis_builds_uninstall_entry() {
        assert!(super::is_nsis_entry("Sigil (Screenshot Annotation)"));
        assert!(super::is_nsis_entry(" sigil (screenshot annotation) "));
        assert!(!super::is_nsis_entry("Sigil"));
        assert!(!super::is_nsis_entry("Snipping Tool"));
    }

    #[test]
    fn the_warning_says_what_to_do_and_that_images_are_safe() {
        assert!(super::OTHER_COPY_WARNING.contains("Settings > Apps > Installed apps"));
        assert!(super::OTHER_COPY_WARNING.contains("Library folder"));
    }
}
