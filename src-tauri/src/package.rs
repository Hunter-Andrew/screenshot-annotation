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

#[cfg(test)]
mod tests {
    #[test]
    fn a_test_run_is_not_packaged() {
        assert!(!super::is_packaged());
    }
}
