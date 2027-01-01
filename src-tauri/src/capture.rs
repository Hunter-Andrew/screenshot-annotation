//! Freezing the screen: one native-resolution frame per monitor, without the mouse pointer.
//! The pointer is read apart (`grab_pointer`) and kept as a layer of its own (pointer.rs, ADR 0014).
//! Windows only (GDI `BitBlt` from the screen DC never draws the cursor). Which part of the
//! frames becomes the Capture is the overlay's choice (see overlay.rs); the geometry is in
//! geometry.rs.

use crate::geometry::MonitorBounds;
#[cfg(not(windows))]
use crate::pointer::PointerShot;

/// One monitor frozen at the moment of the hotkey.
pub struct MonitorFrame {
    pub bounds: MonitorBounds,
    /// Tightly packed opaque RGBA rows, `bounds.width` x `bounds.height`.
    pub rgba: Vec<u8>,
}

#[cfg(windows)]
mod win {
    use super::MonitorFrame;
    use crate::capture_image::bgra_to_opaque_rgba;
    use crate::geometry::MonitorBounds;
    use crate::geometry::{is_page_browser, WindowFacts};
    use crate::pointer::PointerShot;
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, EnumDisplayMonitors,
        GetDC, GetDIBits, GetMonitorInfoW, GetObjectW, PatBlt, ReleaseDC, SelectObject, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, BLACKNESS, CAPTUREBLT, DIB_RGB_COLORS, HDC, HMONITOR, MONITORINFO, ROP_CODE, SRCCOPY,
        WHITENESS,
    };
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        DrawIconEx, EnumChildWindows, EnumWindows, GetClassNameW, GetCursorInfo, GetCursorPos, GetIconInfo,
        GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible, CURSORINFO, CURSOR_SHOWING, DI_NORMAL,
        HICON, ICONINFO,
    };

    unsafe fn class_name(hwnd: HWND) -> String {
        let mut class = [0u16; 64];
        let len = GetClassNameW(hwnd, &mut class).max(0) as usize;
        String::from_utf16_lossy(&class[..len])
    }

    /// The full path of the program that owns a window; `None` when it cannot be read (e.g. an
    /// elevated process).
    unsafe fn executable_of(hwnd: HWND) -> Option<String> {
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return None;
        }
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut path = [0u16; 1024];
        let mut len = path.len() as u32;
        let read = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut len);
        let _ = CloseHandle(process);
        read.ok()?;
        Some(String::from_utf16_lossy(&path[..len as usize]))
    }

    unsafe extern "system" fn collect_page(hwnd: HWND, data: LPARAM) -> BOOL {
        let best = &mut *(data.0 as *mut Option<MonitorBounds>);
        // Chrome sizes this child window to the web contents of the tab on show; a background
        // tab's (and a hidden DevTools') is hidden.
        if !IsWindowVisible(hwnd).as_bool() || class_name(hwnd) != "Chrome_RenderWidgetHostHWND" {
            return BOOL(1);
        }
        let mut r = RECT::default();
        if GetWindowRect(hwnd, &mut r).is_err() || r.right <= r.left || r.bottom <= r.top {
            return BOOL(1);
        }
        let rect = MonitorBounds { x: r.left, y: r.top, width: (r.right - r.left) as u32, height: (r.bottom - r.top) as u32 };
        // The page, not docked DevTools beside it: the larger one.
        let area = |b: &MonitorBounds| b.width as u64 * b.height as u64;
        if best.as_ref().is_none_or(|b| area(&rect) > area(b)) {
            *best = Some(rect);
        }
        BOOL(1)
    }

    /// The page shown in a Chrome window: the area below its toolbar and bookmarks bar.
    unsafe fn page_of(hwnd: HWND, class: &str) -> Option<MonitorBounds> {
        if class != "Chrome_WidgetWin_1" || !executable_of(hwnd).is_some_and(|p| is_page_browser(&p)) {
            return None;
        }
        let mut best: Option<MonitorBounds> = None;
        let _ = EnumChildWindows(Some(hwnd), Some(collect_page), LPARAM(&mut best as *mut _ as isize));
        best
    }

    unsafe extern "system" fn collect(monitor: HMONITOR, _dc: HDC, _rect: *mut RECT, data: LPARAM) -> BOOL {
        let monitors = &mut *(data.0 as *mut Vec<HMONITOR>);
        monitors.push(monitor);
        BOOL(1)
    }

    /// The mouse pointer position on the virtual screen, in physical pixels.
    pub fn cursor_position() -> Result<(i32, i32), String> {
        let mut cursor = POINT::default();
        unsafe { GetCursorPos(&mut cursor) }.map_err(|e| e.to_string())?;
        Ok((cursor.x, cursor.y))
    }

    unsafe extern "system" fn collect_window(hwnd: HWND, data: LPARAM) -> BOOL {
        let facts = &mut *(data.0 as *mut Vec<WindowFacts>);
        // The visible frame, without the invisible resize border and the drop shadow that
        // GetWindowRect includes. Falls back to GetWindowRect when DWM has no answer (composition
        // off, or a window DWM does not manage).
        let mut frame = RECT::default();
        let dwm = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            (&mut frame as *mut RECT).cast(),
            std::mem::size_of::<RECT>() as u32,
        );
        if dwm.is_err() && GetWindowRect(hwnd, &mut frame).is_err() {
            return BOOL(1); // gone while enumerating; skip it
        }
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            (&mut cloaked as *mut u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );
        let class = class_name(hwnd);
        let visible = IsWindowVisible(hwnd).as_bool();
        let minimized = IsIconic(hwnd).as_bool();
        let page = if visible && !minimized && cloaked == 0 { page_of(hwnd, &class) } else { None };
        facts.push(WindowFacts {
            handle: hwnd.0 as isize,
            rect: MonitorBounds {
                x: frame.left,
                y: frame.top,
                width: (frame.right - frame.left).max(0) as u32,
                height: (frame.bottom - frame.top).max(0) as u32,
            },
            visible,
            minimized,
            cloaked: cloaked != 0,
            // The desktop and its wallpaper host cover whole monitors; they are not windows to capture.
            shell_background: class == "Progman" || class == "WorkerW",
            page,
        });
        BOOL(1)
    }

    /// Every top-level window, from the top of the z-order down (the order EnumWindows gives).
    pub fn list_windows() -> Result<Vec<WindowFacts>, String> {
        let mut facts: Vec<WindowFacts> = Vec::new();
        unsafe { EnumWindows(Some(collect_window), LPARAM(&mut facts as *mut _ as isize)) }
            .map_err(|e| e.to_string())?;
        Ok(facts)
    }

    /// Draw into a fresh `width` x `height` bitmap with `draw` (given the bitmap's DC and the screen's) and read it back
    /// as RGBA with every alpha 255.
    unsafe fn read_drawn(width: i32, height: i32, draw: impl FnOnce(HDC, HDC) -> Result<(), String>) -> Result<Vec<u8>, String> {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, width, height);
        let previous = SelectObject(memory, bitmap.into());

        let drawn = draw(memory, screen);
        let mut pixels = vec![0u8; (width as usize) * (height as usize) * 4];
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // top-down rows
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let rows = GetDIBits(
            memory,
            bitmap,
            0,
            height as u32,
            Some(pixels.as_mut_ptr().cast()),
            &mut bmi,
            DIB_RGB_COLORS,
        );

        SelectObject(memory, previous);
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);

        drawn?;
        if rows == 0 {
            return Err("GetDIBits failed".into());
        }
        bgra_to_opaque_rgba(&mut pixels);
        Ok(pixels)
    }

    /// Read a rectangle of the virtual screen as opaque RGBA. The process is per-monitor DPI
    /// aware (Tauri/tao), so coordinates and pixels are physical: no scaling happens here.
    unsafe fn grab_rect(left: i32, top: i32, width: i32, height: i32) -> Result<Vec<u8>, String> {
        read_drawn(width, height, |memory, screen| {
            BitBlt(memory, 0, 0, width, height, Some(screen), left, top, SRCCOPY | CAPTUREBLT).map_err(|e| e.to_string())
        })
    }

    /// The mouse pointer as it is on screen now: its shape and place. `None` while no pointer is shown (an app hides
    /// it, or touch or a pen is in use).
    pub fn grab_pointer() -> Result<Option<PointerShot>, String> {
        unsafe {
            let mut info = CURSORINFO { cbSize: std::mem::size_of::<CURSORINFO>() as u32, ..Default::default() };
            GetCursorInfo(&mut info).map_err(|e| format!("GetCursorInfo failed: {e}"))?;
            if info.flags != CURSOR_SHOWING || info.hCursor.is_invalid() {
                return Ok(None);
            }
            let icon = HICON(info.hCursor.0);
            let mut parts = ICONINFO::default();
            GetIconInfo(icon, &mut parts).map_err(|e| format!("GetIconInfo failed: {e}"))?;
            // A black-and-white pointer has no colour bitmap; its mask then holds two pictures, one above the other.
            let monochrome = parts.hbmColor.is_invalid();
            let mut bitmap = BITMAP::default();
            let read = GetObjectW(
                if monochrome { parts.hbmMask } else { parts.hbmColor }.into(),
                std::mem::size_of::<BITMAP>() as i32,
                Some((&mut bitmap as *mut BITMAP).cast()),
            );
            // GetIconInfo made these copies for us.
            let _ = DeleteObject(parts.hbmMask.into());
            if !monochrome {
                let _ = DeleteObject(parts.hbmColor.into());
            }
            let (width, height) = (bitmap.bmWidth, if monochrome { bitmap.bmHeight / 2 } else { bitmap.bmHeight });
            if read == 0 || width <= 0 || height <= 0 {
                return Err("the pointer's size could not be read".into());
            }
            let on = |ground: ROP_CODE| {
                read_drawn(width, height, |memory, _| {
                    PatBlt(memory, 0, 0, width, height, ground).ok().map_err(|e| e.to_string())?;
                    DrawIconEx(memory, 0, 0, icon, width, height, 0, None, DI_NORMAL).map_err(|e| e.to_string())
                })
            };
            Ok(Some(PointerShot {
                bounds: MonitorBounds {
                    x: info.ptScreenPos.x - parts.xHotspot as i32,
                    y: info.ptScreenPos.y - parts.yHotspot as i32,
                    width: width as u32,
                    height: height as u32,
                },
                on_black: on(BLACKNESS)?,
                on_white: on(WHITENESS)?,
            }))
        }
    }

    /// Freeze every monitor. The index in the returned list is the monitor's number everywhere else.
    pub fn grab_monitors() -> Result<Vec<MonitorFrame>, String> {
        let mut handles: Vec<HMONITOR> = Vec::new();
        unsafe {
            let ok = EnumDisplayMonitors(None, None, Some(collect), LPARAM(&mut handles as *mut _ as isize));
            if !ok.as_bool() {
                return Err("EnumDisplayMonitors failed".into());
            }
            let mut frames = Vec::new();
            for handle in handles {
                let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
                if !GetMonitorInfoW(handle, &mut info).as_bool() {
                    return Err("GetMonitorInfoW failed".into());
                }
                let r = info.rcMonitor;
                let (width, height) = (r.right - r.left, r.bottom - r.top);
                if width <= 0 || height <= 0 {
                    continue;
                }
                let rgba = grab_rect(r.left, r.top, width, height)?;
                frames.push(MonitorFrame {
                    bounds: MonitorBounds { x: r.left, y: r.top, width: width as u32, height: height as u32 },
                    rgba,
                });
            }
            if frames.is_empty() {
                return Err("no monitors found".into());
            }
            Ok(frames)
        }
    }
}

#[cfg(windows)]
pub use win::{cursor_position, grab_monitors, grab_pointer, list_windows};

#[cfg(not(windows))]
pub fn cursor_position() -> Result<(i32, i32), String> {
    Err("Capture is only implemented on Windows".into())
}

#[cfg(not(windows))]
pub fn grab_pointer() -> Result<Option<PointerShot>, String> {
    Err("Capture is only implemented on Windows".into())
}

#[cfg(not(windows))]
pub fn grab_monitors() -> Result<Vec<MonitorFrame>, String> {
    Err("Capture is only implemented on Windows".into())
}

#[cfg(not(windows))]
pub fn list_windows() -> Result<Vec<crate::geometry::WindowFacts>, String> {
    Err("Capture is only implemented on Windows".into())
}
