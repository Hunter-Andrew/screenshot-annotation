//! The Windows "Print Screen opens Snipping Tool" setting, HKCU\Control Panel\Keyboard\
//! PrintScreenKeyForSnippingEnabled. READ-ONLY: this app never writes that value (ticket 10); the
//! user flips the toggle in Windows Settings, which `settings_uri` opens. No keyboard hooks.
//!
//! Windows 10 and 11 differ (Microsoft Store ticket 02): a missing value means on in Windows 11 and
//! off in Windows 10, and the toggle lives on a different Settings page.

/// The first Windows 11 build. Windows 11 still reports major version 10, so the build number is
/// the only way to tell them apart.
pub const FIRST_WINDOWS_11_BUILD: u32 = 22000;

/// Whether `build` is Windows 11. An unreadable build counts as Windows 11, the app's original target.
pub fn is_windows_11(build: Option<u32>) -> bool {
    build.map_or(true, |b| b >= FIRST_WINDOWS_11_BUILD)
}

/// The Settings page that holds the toggle. Windows 11: Bluetooth & devices (the page holding
/// Keyboard > "Use the Print screen button to open screen capturing"; Microsoft documents no
/// `ms-settings:` URI for the Keyboard sub-page, so this is the closest documented one; ADR 0007,
/// correction of 2026-11-15). Windows 10: Ease of Access > Keyboard, where "Use the PrtScn button to
/// open screen snipping" is. Opened by the dedicated `open_keyboard_settings` command so
/// `url_guard` (ADR 0006) stays limited to the Releases page.
pub fn settings_uri(windows_11: bool) -> &'static str {
    if windows_11 {
        "ms-settings:bluetooth"
    } else {
        "ms-settings:easeofaccess-keyboard"
    }
}

/// An explicit value wins (on unless 0); a missing one is the Windows default: on in Windows 11,
/// off in Windows 10.
pub fn snipping_enabled_from(value: Option<u32>, windows_11: bool) -> bool {
    match value {
        Some(v) => v != 0,
        None => windows_11,
    }
}

/// Interprets the raw registry data: a REG_DWORD (4 bytes, little endian) or a REG_SZ (UTF-16).
/// Anything else is unreadable (`None`, so treated as on).
pub fn value_from_raw(is_dword: bool, bytes: &[u8]) -> Option<u32> {
    if is_dword {
        return Some(u32::from_le_bytes(bytes.get(..4)?.try_into().ok()?));
    }
    let units: Vec<u16> = bytes.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    String::from_utf16(&units).ok()?.trim_end_matches('\0').trim().parse().ok()
}

/// One look at the registry value: what was read (`None`: missing or unreadable) and how, for the log.
#[derive(Debug, Clone, PartialEq)]
pub struct Reading {
    pub value: Option<u32>,
    pub note: String,
    /// The Windows build number (`None` when unreadable: treated as Windows 11).
    pub build: Option<u32>,
}

impl Reading {
    /// Whether Print Screen currently belongs to Snipping Tool (see `snipping_enabled_from`).
    pub fn enabled(&self) -> bool {
        snipping_enabled_from(self.value, self.windows_11())
    }

    /// Whether this is Windows 11 (see `is_windows_11`).
    pub fn windows_11(&self) -> bool {
        is_windows_11(self.build)
    }

    /// One log line: the raw value, how it was read, and what it means.
    pub fn describe(&self) -> String {
        let value = self.value.map_or_else(|| "<unset>".to_string(), |v| v.to_string());
        let meaning = if self.enabled() {
            "Snipping Tool keeps Print Screen"
        } else {
            "Print Screen is free for other apps"
        };
        let build = self.build.map_or_else(|| "build unknown".to_string(), |b| format!("build {b}"));
        let windows = if self.windows_11() { "Windows 11" } else { "Windows 10" };
        format!(
            "PrintScreenKeyForSnippingEnabled={value} ({}): snipping_enabled={}, {meaning} ({windows}, {build})",
            self.note,
            self.enabled()
        )
    }
}

/// Reads the registry value now (never cached; the user flips it while the app runs).
#[cfg(windows)]
pub fn read() -> Reading {
    use windows::core::w;
    use windows::Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, REG_DWORD, REG_VALUE_TYPE, RRF_RT_REG_DWORD, RRF_RT_REG_SZ,
    };
    let mut buf = [0u8; 64];
    let mut size = buf.len() as u32;
    let mut kind = REG_VALUE_TYPE(0);
    // SAFETY: buf/size/kind are valid for the call; the key and value names are static literals.
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Control Panel\\Keyboard"),
            w!("PrintScreenKeyForSnippingEnabled"),
            RRF_RT_REG_DWORD | RRF_RT_REG_SZ,
            Some(&mut kind),
            Some(buf.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    let build = read_build();
    if !status.is_ok() {
        return Reading { value: None, note: format!("not read, status {}", status.0), build };
    }
    let is_dword = kind == REG_DWORD;
    let value = value_from_raw(is_dword, &buf[..(size as usize).min(buf.len())]);
    let note = format!("{}{}", if is_dword { "REG_DWORD" } else { "REG_SZ" }, if value.is_none() { ", unparseable" } else { "" });
    Reading { value, note, build }
}

/// The Windows build number from `HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\CurrentBuildNumber`
/// (a REG_SZ such as "19045" or "26100"). Unlike `GetVersionEx`, it is not shimmed for apps without a
/// compatibility manifest entry.
#[cfg(windows)]
pub fn read_build() -> Option<u32> {
    use windows::core::w;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
    let mut buf = [0u8; 64];
    let mut size = buf.len() as u32;
    // SAFETY: buf/size are valid for the call; the key and value names are static literals.
    let status = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            w!("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion"),
            w!("CurrentBuildNumber"),
            RRF_RT_REG_SZ,
            None,
            Some(buf.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    if !status.is_ok() {
        return None;
    }
    value_from_raw(false, &buf[..(size as usize).min(buf.len())])
}

/// Non-Windows builds (tests, dev): behave like an untouched Windows 11.
#[cfg(not(windows))]
pub fn read() -> Reading {
    Reading { value: None, note: "not Windows".into(), build: None }
}

/// Non-Windows builds (tests, dev): unknown, which counts as Windows 11.
#[cfg(not(windows))]
pub fn read_build() -> Option<u32> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_explicit_value_wins_on_both_windows_versions() {
        for windows_11 in [true, false] {
            assert!(!snipping_enabled_from(Some(0), windows_11));
            assert!(snipping_enabled_from(Some(1), windows_11));
            assert!(snipping_enabled_from(Some(2), windows_11));
        }
    }

    #[test]
    fn a_missing_value_is_on_in_windows_11_and_off_in_windows_10() {
        assert!(snipping_enabled_from(None, true));
        assert!(!snipping_enabled_from(None, false));
    }

    #[test]
    fn windows_11_starts_at_build_22000_and_unknown_counts_as_11() {
        assert!(!is_windows_11(Some(19045)));
        assert!(!is_windows_11(Some(21999)));
        assert!(is_windows_11(Some(22000)));
        assert!(is_windows_11(Some(26100)));
        assert!(is_windows_11(None));
    }

    #[test]
    fn reads_dword_and_string_registry_data() {
        assert_eq!(value_from_raw(true, &0u32.to_le_bytes()), Some(0));
        assert_eq!(value_from_raw(true, &1u32.to_le_bytes()), Some(1));
        let sz: Vec<u8> = "0\0".encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
        assert_eq!(value_from_raw(false, &sz), Some(0));
        assert_eq!(value_from_raw(true, &[1, 0]), None);
        assert_eq!(value_from_raw(false, b"x\0"), None);
    }

    #[test]
    fn the_deep_link_targets_the_page_holding_the_toggle() {
        // Windows 11: Microsoft documents no URI for Bluetooth & devices > Keyboard; `bluetooth` is the
        // documented "Bluetooth & devices" page (Learn: Launch Windows Settings, Devices table).
        assert_eq!(settings_uri(true), "ms-settings:bluetooth");
        // Windows 10: Ease of Access > Keyboard (Learn: Launch Windows Settings, Ease of access table).
        assert_eq!(settings_uri(false), "ms-settings:easeofaccess-keyboard");
    }

    #[test]
    fn a_reading_describes_itself_for_the_log() {
        let on = Reading { value: Some(1), note: "REG_DWORD".into(), build: Some(26100) };
        assert_eq!(
            on.describe(),
            "PrintScreenKeyForSnippingEnabled=1 (REG_DWORD): snipping_enabled=true, Snipping Tool keeps Print Screen (Windows 11, build 26100)"
        );
        let off = Reading { value: Some(0), note: "REG_SZ".into(), build: Some(26100) };
        assert_eq!(
            off.describe(),
            "PrintScreenKeyForSnippingEnabled=0 (REG_SZ): snipping_enabled=false, Print Screen is free for other apps (Windows 11, build 26100)"
        );
        let missing = Reading { value: None, note: "value not found (status 2)".into(), build: None };
        assert_eq!(
            missing.describe(),
            "PrintScreenKeyForSnippingEnabled=<unset> (value not found (status 2)): snipping_enabled=true, Snipping Tool keeps Print Screen (Windows 11, build unknown)"
        );
        let missing_on_10 = Reading { value: None, note: "value not found (status 2)".into(), build: Some(19045) };
        assert_eq!(
            missing_on_10.describe(),
            "PrintScreenKeyForSnippingEnabled=<unset> (value not found (status 2)): snipping_enabled=false, Print Screen is free for other apps (Windows 10, build 19045)"
        );
        assert!(missing.enabled() && on.enabled() && !off.enabled() && !missing_on_10.enabled());
    }
}
