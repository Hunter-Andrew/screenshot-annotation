mod autostart;
mod build_kind;
mod capture;
mod capture_image;
mod capture_wire;
mod countdown;
mod delay;
mod diag;
mod drawing;
mod drawing_plan;
mod editor_window;
mod geometry;
mod history_store;
mod hotkey;
mod laser_pointer;
mod laser_pointer_math;
mod library;
mod library_group;
mod library_index;
mod library_location;
mod licensing;
mod store;
mod overlay;
mod package;
mod png_guard;
mod print_screen;
mod print_screen_key;
mod raw_input;
mod settings;
mod startup_task;
mod system_cursor;
mod url_guard;
mod watchdog;
mod thumbnail;
mod tray_menu;
mod warm;
mod webview_runtime;
mod window_open;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::{
    ipc::{InvokeBody, Request, Response},
    menu::{CheckMenuItemBuilder, MenuBuilder, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder,
};
use capture_wire::{pack_capture, ClipboardOutcome};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const SETTINGS_LABEL: &str = "settings";
const EDITOR_LABEL: &str = "editor";
/// Event telling the editor a Capture is waiting; it then calls `take_capture`.
const CAPTURE_READY_EVENT: &str = "capture-ready";
/// Event telling every window that the sticky tool styles were reset.
const TOOL_STYLES_RESET_EVENT: &str = "tool-styles-reset";
/// The tier changed (Microsoft Store ticket 08): the payload is the new `licensing::Status`.
const TIER_CHANGED_EVENT: &str = "tier-changed";
/// Settings > Show the tutorial again: the editor starts the first-run tutorial (Microsoft Store ticket 15).
const TUTORIAL_REPLAY_EVENT: &str = "tutorial-replay";
/// Event carrying the saved colors to every window (the editor, Settings) after any change.
const SAVED_COLORS_EVENT: &str = "saved-colors";
/// The short settle after a window (the minimized editor, the countdown badge) steps out of the way, before the
/// screen is read; see `delay::wait_after_minimizing_editor`.
const HIDE_SETTLE: Duration = Duration::from_millis(150);

/// The settings file's folder and its in-memory copy (see `settings.rs`).
struct AppSettings {
    dir: std::path::PathBuf,
    data: Mutex<settings::Settings>,
}

/// `hotkey::ShortcutRegistry` over the global-shortcut plugin (RegisterHotKey on Windows).
struct PluginRegistry<'a>(&'a AppHandle);

impl hotkey::ShortcutRegistry for PluginRegistry<'_> {
    fn register(&self, accelerator: &str) -> Result<(), hotkey::RegisterError> {
        let shortcut: Shortcut = accelerator.parse().map_err(|e| {
            diag::log(&format!("hotkey register {accelerator}: not a valid accelerator: {e}"));
            hotkey::RegisterError::Invalid
        })?;
        // Any failure is reported to the page as "conflict" (hotkey.rs); the real error goes to the log.
        match self.0.global_shortcut().register(shortcut) {
            Ok(()) => {
                diag::log(&format!(
                    "hotkey register {accelerator} (parsed as {}, id {:#x}): ok. RegisterHotKey says ok even when Windows gives Print Screen to Snipping Tool",
                    shortcut.into_string(),
                    shortcut.id()
                ));
                Ok(())
            }
            Err(e) => {
                diag::log(&format!("hotkey register {accelerator} (parsed as {}): failed: {e}", shortcut.into_string()));
                Err(hotkey::RegisterError::Taken)
            }
        }
    }
    fn unregister(&self, accelerator: &str) {
        if let Ok(shortcut) = accelerator.parse::<Shortcut>() {
            match self.0.global_shortcut().unregister(shortcut) {
                Ok(()) => diag::log(&format!("hotkey unregister {accelerator}: ok")),
                Err(e) => diag::log(&format!("hotkey unregister {accelerator}: failed: {e}")),
            }
        }
    }
    fn is_registered(&self, accelerator: &str) -> bool {
        accelerator
            .parse::<Shortcut>()
            .is_ok_and(|shortcut| self.0.global_shortcut().is_registered(shortcut))
    }
}

/// The four global hotkeys the plugin handler tells apart, parsed, so it can tell which one fired without
/// taking the settings lock (a command holds that lock while it registers, and the handler runs on the
/// event loop). Slots: `LASER_POINTER_SLOT`, `DRAWING_MODE_SLOT`, `CAPTURE_SLOT` and `EDITOR_SLOT`. A slot is updated
/// after its new hotkey is registered and saved, so a press of a hotkey that is registered but not yet in
/// its slot matches nothing and the handler ignores it (it must never fall through to a capture). Held only
/// for a copy, never while registering.
#[derive(Default)]
struct DemoShortcuts(Mutex<[Option<Shortcut>; 4]>);

const LASER_POINTER_SLOT: usize = 0;
const DRAWING_MODE_SLOT: usize = 1;
const CAPTURE_SLOT: usize = 2;
const EDITOR_SLOT: usize = 3;

impl DemoShortcuts {
    fn set(&self, index: usize, accelerator: &str) {
        self.0.lock().unwrap_or_else(|p| p.into_inner())[index] = accelerator.parse::<Shortcut>().ok();
    }
    /// Which slot `shortcut` is in, if any.
    fn which(&self, shortcut: &Shortcut) -> Option<usize> {
        let held = *self.0.lock().unwrap_or_else(|p| p.into_inner());
        held.iter().position(|s| s.as_ref() == Some(shortcut))
    }
}

/// The Print Screen Raw Input listener (ticket 26, ADR 0007) and whether bare Print Screen is on
/// the RegisterHotKey fallback because the listener could not start.
#[derive(Default)]
struct RawInput {
    listener: Mutex<Option<raw_input::Listener>>,
    degraded: AtomicBool,
}

/// `hotkey::ShortcutRegistry` for bare Print Screen over the Raw Input listener. Registering starts
/// the listener (a capture per press, same entry as the other hotkeys, so the `busy` guard in
/// `overlay::begin` applies); unregistering stops it.
struct ListenerRegistry<'a>(&'a AppHandle);

impl hotkey::ShortcutRegistry for ListenerRegistry<'_> {
    fn register(&self, accelerator: &str) -> Result<(), hotkey::RegisterError> {
        let state = self.0.state::<RawInput>();
        let mut slot = state.listener.lock().unwrap_or_else(|p| p.into_inner());
        if slot.is_some() {
            return Ok(());
        }
        let app = self.0.clone();
        let on_trigger: raw_input::OnTrigger = Arc::new(move || {
            diag::log("hotkey event: PrintScreen (raw input) -> capture");
            capture_async(app.clone(), "hotkey");
        });
        match raw_input::Listener::start(on_trigger) {
            Ok(listener) => {
                *slot = Some(listener);
                diag::log(&format!("hotkey register {accelerator}: ok via the Raw Input listener (RegisterHotKey is not used for it)"));
                Ok(())
            }
            Err(e) => {
                diag::log(&format!("hotkey register {accelerator}: Raw Input listener failed: {e}"));
                Err(hotkey::RegisterError::Taken)
            }
        }
    }
    fn unregister(&self, accelerator: &str) {
        let listener = self.0.state::<RawInput>().listener.lock().unwrap_or_else(|p| p.into_inner()).take();
        if let Some(listener) = listener {
            listener.stop();
            diag::log(&format!("hotkey unregister {accelerator}: Raw Input listener stopped"));
        }
    }
    fn is_registered(&self, _accelerator: &str) -> bool {
        self.0.state::<RawInput>().listener.lock().unwrap_or_else(|p| p.into_inner()).is_some()
    }
}

/// Every hotkey operation goes through this: bare Print Screen to the listener, the rest to the plugin.
fn registry(app: &AppHandle) -> hotkey::Routed<'_, PluginRegistry<'_>, ListenerRegistry<'_>> {
    hotkey::Routed {
        plugin: PluginRegistry(app),
        listener: ListenerRegistry(app),
        degraded: &app.state::<RawInput>().inner().degraded,
        log: diag::log,
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct HotkeyState {
    accelerator: String,
    registered: bool,
    /// Bare Print Screen only: the Raw Input listener could not start (see capture.log), so the
    /// app fell back to RegisterHotKey, which may never fire for that key.
    raw_input_failed: bool,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DemoHotkeys {
    laser_pointer: String,
    drawing_mode: String,
    editor: String,
    laser_pointer_registered: bool,
    drawing_mode_registered: bool,
    editor_registered: bool,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PrintScreenNotice {
    snipping_enabled: bool,
    dismissed: bool,
    /// Windows 10 (build below 22000): the toggle is on a different Settings page with other wording.
    windows10: bool,
}

/// A Capture waiting for the editor to pick it up, in the wire format of `take_capture`.
#[derive(Default)]
struct PendingCapture(Mutex<Option<Vec<u8>>>);

#[tauri::command]
fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// Opens a URL in the default browser. Only the GitHub Releases page is allowed (ADR 0006).
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url_guard::is_allowed(&url) {
        return Err("URL not allowed".into());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// The capture hotkey and whether the OS accepted it (false: another app has it).
#[tauri::command]
fn get_hotkey(app: AppHandle, state: tauri::State<'_, AppSettings>) -> HotkeyState {
    use hotkey::ShortcutRegistry;
    let accelerator = state.data.lock().unwrap().hotkey.clone();
    let registered = registry(&app).is_registered(&accelerator);
    let raw_input_failed =
        print_screen_key::is_bare_print_screen(&accelerator) && app.state::<RawInput>().degraded.load(Ordering::SeqCst);
    diag::log(&format!(
        "get_hotkey: {accelerator}, registered by this app: {registered}, raw input listener failed: {raw_input_failed}"
    ));
    HotkeyState { accelerator, registered, raw_input_failed }
}

/// Re-registers the capture hotkey and saves it. Errors: "conflict" (another app owns it; the old
/// hotkey stays), "invalid", "failed" (could not save; the old hotkey stays).
#[tauri::command]
fn set_hotkey(
    app: AppHandle,
    state: tauri::State<'_, AppSettings>,
    demo: tauri::State<'_, DemoShortcuts>,
    accelerator: String,
) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let old = data.hotkey.clone();
    diag::log(&format!("set_hotkey: requested {accelerator} (current {old})"));
    if hotkey::clashes_with_demo(&accelerator, &[&data.laser_pointer_hotkey, &data.drawing_mode_hotkey, &data.editor_hotkey]) {
        diag::log(&format!("set_hotkey: {accelerator} refused (a demo-tool hotkey uses it); {old} stays in force"));
        return Err("demo-hotkey".to_string());
    }
    let mut next = data.clone();
    next.hotkey = accelerator.clone();
    let outcome = hotkey::change_hotkey(&registry(&app), &old, &accelerator, || {
        settings::save(&state.dir, &next).inspect_err(|e| diag::log(&format!("set_hotkey: could not save settings.json: {e}")))
    });
    match outcome {
        Ok(()) => {
            diag::log(&format!("set_hotkey: {accelerator} is now the capture hotkey (saved)"));
            demo.set(CAPTURE_SLOT, &accelerator);
            data.hotkey = accelerator;
            Ok(())
        }
        Err(code) => {
            diag::log(&format!("set_hotkey: {accelerator} refused ({code}); {old} stays in force"));
            Err(code.to_string())
        }
    }
}

/// The laser-pointer, drawing-mode and editor hotkeys and whether the OS accepted each (false: another app has it).
#[tauri::command]
fn get_demo_hotkeys(app: AppHandle, state: tauri::State<'_, AppSettings>) -> DemoHotkeys {
    use hotkey::ShortcutRegistry;
    let (laser_pointer, drawing_mode, editor) = {
        let data = state.data.lock().unwrap();
        (data.laser_pointer_hotkey.clone(), data.drawing_mode_hotkey.clone(), data.editor_hotkey.clone())
    };
    let reg = registry(&app);
    let laser_pointer_registered = reg.is_registered(&laser_pointer);
    let drawing_mode_registered = reg.is_registered(&drawing_mode);
    let editor_registered = reg.is_registered(&editor);
    diag::log(&format!(
        "get_demo_hotkeys: laser pointer {laser_pointer} (registered by this app: {laser_pointer_registered}), drawing mode {drawing_mode} (registered by this app: {drawing_mode_registered}), editor {editor} (registered by this app: {editor_registered})"
    ));
    DemoHotkeys { laser_pointer, drawing_mode, editor, laser_pointer_registered, drawing_mode_registered, editor_registered }
}

/// Re-registers one of the extra hotkeys (`action`: "laserPointer", "drawingMode" or "editor") and saves it, like `set_hotkey`.
/// Errors: "print-screen", "capture-hotkey", "other-demo" (refused before anything changes), "conflict" (another
/// app owns it), "invalid", "failed" (could not save); the old hotkey stays in force on every error.
#[tauri::command]
fn set_demo_hotkey(
    app: AppHandle,
    state: tauri::State<'_, AppSettings>,
    demo: tauri::State<'_, DemoShortcuts>,
    action: String,
    accelerator: String,
) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let (old, others, slot) = match action.as_str() {
        "laserPointer" => (&data.laser_pointer_hotkey, [&data.drawing_mode_hotkey, &data.editor_hotkey], LASER_POINTER_SLOT),
        "drawingMode" => (&data.drawing_mode_hotkey, [&data.laser_pointer_hotkey, &data.editor_hotkey], DRAWING_MODE_SLOT),
        "editor" => (&data.editor_hotkey, [&data.laser_pointer_hotkey, &data.drawing_mode_hotkey], EDITOR_SLOT),
        _ => return Err("invalid".to_string()),
    };
    let old = old.clone();
    let others: Vec<&str> = others.iter().map(|h| h.as_str()).collect();
    diag::log(&format!("set_demo_hotkey: {action} requested {accelerator} (current {old})"));
    if let Some(code) = hotkey::demo_refusal(&accelerator, &data.hotkey, &others) {
        diag::log(&format!("set_demo_hotkey: {accelerator} refused ({code}); {old} stays in force"));
        return Err(code.to_string());
    }
    let mut next = data.clone();
    match slot {
        LASER_POINTER_SLOT => next.laser_pointer_hotkey = accelerator.clone(),
        DRAWING_MODE_SLOT => next.drawing_mode_hotkey = accelerator.clone(),
        _ => next.editor_hotkey = accelerator.clone(),
    }
    let outcome = hotkey::change_hotkey(&registry(&app), &old, &accelerator, || {
        settings::save(&state.dir, &next)
            .inspect_err(|e| diag::log(&format!("set_demo_hotkey: could not save settings.json: {e}")))
    });
    match outcome {
        Ok(()) => {
            diag::log(&format!("set_demo_hotkey: {accelerator} is now the {action} hotkey (saved)"));
            match slot {
                LASER_POINTER_SLOT => data.laser_pointer_hotkey = accelerator.clone(),
                DRAWING_MODE_SLOT => data.drawing_mode_hotkey = accelerator.clone(),
                _ => data.editor_hotkey = accelerator.clone(),
            }
            demo.set(slot, &accelerator);
            match slot {
                LASER_POINTER_SLOT => laser_pointer::refresh_tray_label(&app, &accelerator),
                DRAWING_MODE_SLOT => drawing::update_tray_label(&app, &accelerator),
                _ => {}
            }
            Ok(())
        }
        Err(code) => {
            diag::log(&format!("set_demo_hotkey: {accelerator} refused ({code}); {old} stays in force"));
            Err(code.to_string())
        }
    }
}

/// How the laser pointer looks (colour, size, ripple), stored in settings.json (ticket 50).
#[tauri::command]
fn get_laser_pointer_settings(state: tauri::State<'_, AppSettings>) -> settings::LaserPointerSettings {
    state.data.lock().unwrap().laser_pointer_settings()
}

/// Stores how the laser pointer looks and shows it at once on a visible dot. A failed write is logged and the
/// value stays in memory for this run; a colour that is not #RRGGBB or an unknown size is refused.
#[tauri::command]
fn set_laser_pointer_settings(
    app: AppHandle,
    state: tauri::State<'_, AppSettings>,
    laser_pointer: settings::LaserPointerSettings,
) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_laser_pointer_settings(&state.dir, &mut data, &laser_pointer);
    if let Err(e) = &saved {
        diag::log(&format!("laser pointer settings {laser_pointer:?}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.laser_pointer_settings();
    drop(data);
    laser_pointer::apply_settings(&app, &now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Whether the laser pointer hides the system mouse arrow while it is on (`laserPointerHideCursor`, default true).
#[tauri::command]
fn get_laser_pointer_hide_cursor(state: tauri::State<'_, AppSettings>) -> bool {
    state.data.lock().unwrap().laser_pointer_hide_cursor
}

/// Stores `laserPointerHideCursor` and applies it at once: with the Laser pointer on, the arrow is hidden or brought back. A
/// failed write is logged and the value stays in memory for this run.
#[tauri::command]
fn set_laser_pointer_hide_cursor(app: AppHandle, state: tauri::State<'_, AppSettings>, hide: bool) {
    let mut data = state.data.lock().unwrap();
    if let Err(e) = settings::set_laser_pointer_hide_cursor(&state.dir, &mut data, hide) {
        diag::log(&format!("laser pointer hide cursor set to {hide}; could not save settings.json (kept in memory): {e}"));
    }
    drop(data);
    laser_pointer::refresh_cursor(&app);
}

/// Drawing mode's Highlighter opacity in percent (`drawingHighlighterOpacity`, 5 to 60, default 20).
#[tauri::command]
fn get_drawing_highlighter_opacity(state: tauri::State<'_, AppSettings>) -> u32 {
    state.data.lock().unwrap().drawing_highlighter_opacity
}

/// Stores Drawing mode's Highlighter opacity; a value outside 5 to 60 is refused. It is read when Drawing mode starts.
#[tauri::command]
fn set_drawing_highlighter_opacity(state: tauri::State<'_, AppSettings>, percent: u32) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_drawing_highlighter_opacity(&state.dir, &mut data, percent);
    if let Err(e) = &saved {
        diag::log(&format!("Drawing mode Highlighter opacity set to {percent}; could not save settings.json (kept in memory): {e}"));
    }
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Switch the laser pointer on or off (the editor's button, ticket 51). Returns at once.
#[tauri::command]
fn set_laser_pointer(app: AppHandle, on: bool) {
    laser_pointer::request(&app, Some(on));
}

/// Whether Windows still gives Print Screen to Snipping Tool (read-only registry check), and
/// whether the one-time notice was already answered.
#[tauri::command]
fn get_print_screen_notice(state: tauri::State<'_, AppSettings>) -> PrintScreenNotice {
    let reading = print_screen::read();
    let dismissed = state.data.lock().unwrap().print_screen_notice_dismissed;
    diag::log(&format!("Settings read: {}; one-time notice answered: {dismissed}", reading.describe()));
    PrintScreenNotice { snipping_enabled: reading.enabled(), dismissed, windows10: !reading.windows_11() }
}

/// The Settings page writes a line to `capture.log` (what the hotkey recorder received).
#[tauri::command]
fn settings_log(message: String) {
    diag::log(&format!("settings page: {message}"));
}

#[tauri::command]
fn dismiss_print_screen_notice(state: tauri::State<'_, AppSettings>) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let mut next = data.clone();
    next.print_screen_notice_dismissed = true;
    settings::save(&state.dir, &next).map_err(|e| e.to_string())?;
    *data = next;
    diag::log("one-time Print Screen notice answered by a button click: printScreenNoticeDismissed is now true");
    Ok(())
}

/// Whether the capture overlay shows its magnifier (stored in settings.json; default true).
#[tauri::command]
fn get_magnifier(state: tauri::State<'_, AppSettings>) -> bool {
    state.data.lock().unwrap().magnifier
}

/// Stores the magnifier setting at once and tells every window (all overlays, Settings) the new
/// value. A failed write is logged and the value stays in memory for this run: the overlay is
/// never broken by it.
#[tauri::command]
fn set_magnifier(app: AppHandle, state: tauri::State<'_, AppSettings>, enabled: bool) {
    let mut data = state.data.lock().unwrap();
    match settings::set_magnifier(&state.dir, &mut data, enabled) {
        Ok(()) => diag::log(&format!("magnifier set to {enabled} (saved)")),
        Err(e) => diag::log(&format!("magnifier set to {enabled}; could not save settings.json (kept in memory): {e}")),
    }
    drop(data);
    let _ = app.emit(overlay::MAGNIFIER_EVENT, enabled);
}

const IMAGE_SETTINGS_EVENT: &str = "image-settings";

/// The default background for new images and the transparency checkerboard (stored in settings.json).
#[tauri::command]
fn get_image_settings(state: tauri::State<'_, AppSettings>) -> settings::ImageSettings {
    state.data.lock().unwrap().image_settings()
}

/// Stores the default background for new images and tells every window (the editor shows it at once). A
/// failed write is logged and the value stays in memory for this run; an unknown value is refused.
#[tauri::command]
fn set_image_background(app: AppHandle, state: tauri::State<'_, AppSettings>, background: String) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_image_background(&state.dir, &mut data, &background);
    if let Err(e) = &saved {
        diag::log(&format!("image background set to {background}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    // A refused value is the only error the page needs to hear about; a failed write is only logged.
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores the transparency checkerboard choice; same rules as `set_image_background`.
#[tauri::command]
fn set_checkerboard(app: AppHandle, state: tauri::State<'_, AppSettings>, theme: String) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_transparency_checkerboard(&state.dir, &mut data, &theme);
    if let Err(e) = &saved {
        diag::log(&format!("checkerboard set to {theme}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores the app's theme ("system", "dark" or "light"); same rules as `set_image_background`. Every window
/// hears the change and recolours itself.
#[tauri::command]
fn set_app_theme(app: AppHandle, state: tauri::State<'_, AppSettings>, theme: String) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_app_theme(&state.dir, &mut data, &theme);
    if let Err(e) = &saved {
        diag::log(&format!("app theme set to {theme}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores the canvas margin; same rules as `set_image_background` (a value outside its range is refused).
#[tauri::command]
fn set_canvas_margin(app: AppHandle, state: tauri::State<'_, AppSettings>, pixels: u32) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_canvas_margin(&state.dir, &mut data, pixels);
    if let Err(e) = &saved {
        diag::log(&format!("the canvas margin set to {pixels}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores the canvas margin used while cropping; same rules as `set_canvas_margin`.
#[tauri::command]
fn set_crop_margin(app: AppHandle, state: tauri::State<'_, AppSettings>, pixels: u32) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_crop_margin(&state.dir, &mut data, pixels);
    if let Err(e) = &saved {
        diag::log(&format!("the crop margin set to {pixels}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores the Dark image background colour (`#RRGGBB`); same rules as `set_image_background`.
#[tauri::command]
fn set_dark_background(app: AppHandle, state: tauri::State<'_, AppSettings>, color: String) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_dark_background(&state.dir, &mut data, &color);
    if let Err(e) = &saved {
        diag::log(&format!("the dark background set to {color}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores whether the editor's tool column is collapsed to icons; same rules as `set_library_strip_collapsed`.
#[tauri::command]
fn set_tool_column_collapsed(app: AppHandle, state: tauri::State<'_, AppSettings>, collapsed: bool) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_tool_column_collapsed(&state.dir, &mut data, collapsed);
    if let Err(e) = &saved {
        diag::log(&format!("the tool column collapsed set to {collapsed}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores whether the Library Strip is collapsed; same rules as `set_image_background`.
#[tauri::command]
fn set_library_strip_collapsed(app: AppHandle, state: tauri::State<'_, AppSettings>, collapsed: bool) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_library_strip_collapsed(&state.dir, &mut data, collapsed);
    if let Err(e) = &saved {
        diag::log(&format!("the Library Strip collapsed set to {collapsed}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores whether Fit enlarges an image smaller than the editor; same rules as `set_image_background`.
#[tauri::command]
fn set_fit_enlarges(app: AppHandle, state: tauri::State<'_, AppSettings>, enabled: bool) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_fit_enlarges(&state.dir, &mut data, enabled);
    if let Err(e) = &saved {
        diag::log(&format!("fit enlarges set to {enabled}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores whether narrow Text boxes widen themselves; same rules as `set_image_background`.
#[tauri::command]
fn set_text_auto_widen(app: AppHandle, state: tauri::State<'_, AppSettings>, enabled: bool) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_text_auto_widen(&state.dir, &mut data, enabled);
    if let Err(e) = &saved {
        diag::log(&format!("text auto-widen set to {enabled}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores the least width of a Text when it is placed; same rules as `set_crop_margin`.
#[tauri::command]
fn set_text_min_width(app: AppHandle, state: tauri::State<'_, AppSettings>, pixels: u32) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_text_min_width(&state.dir, &mut data, pixels);
    if let Err(e) = &saved {
        diag::log(&format!("the Text minimum width set to {pixels}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores the default width of a new blank canvas; same rules as `set_crop_margin`.
#[tauri::command]
fn set_blank_width(app: AppHandle, state: tauri::State<'_, AppSettings>, pixels: u32) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_blank_width(&state.dir, &mut data, pixels);
    if let Err(e) = &saved {
        diag::log(&format!("the blank canvas width set to {pixels}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores the default height of a new blank canvas; same rules as `set_crop_margin`.
#[tauri::command]
fn set_blank_height(app: AppHandle, state: tauri::State<'_, AppSettings>, pixels: u32) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_blank_height(&state.dir, &mut data, pixels);
    if let Err(e) = &saved {
        diag::log(&format!("the blank canvas height set to {pixels}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores the text box height ratio; same rules as `set_outside_darkness` (a value outside its range, or with more than one decimal, is refused).
#[tauri::command]
fn set_text_max_height_ratio(app: AppHandle, state: tauri::State<'_, AppSettings>, ratio: f64) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_text_max_height_ratio(&state.dir, &mut data, ratio);
    if let Err(e) = &saved {
        diag::log(&format!("the text height ratio set to {ratio}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Stores the outside darkness; same rules as `set_image_background` (a value outside its range is refused).
#[tauri::command]
fn set_outside_darkness(app: AppHandle, state: tauri::State<'_, AppSettings>, percent: f64) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    let saved = settings::set_outside_darkness(&state.dir, &mut data, percent);
    if let Err(e) = &saved {
        diag::log(&format!("the outside darkness set to {percent}; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.image_settings();
    drop(data);
    let _ = app.emit(IMAGE_SETTINGS_EVENT, now);
    saved.or_else(|e| if e.kind() == std::io::ErrorKind::InvalidInput { Err(e.to_string()) } else { Ok(()) })
}

/// Each drawing tool's last style, as stored in settings.json (the editor reads and checks it).
#[tauri::command]
fn get_tool_styles(state: tauri::State<'_, AppSettings>) -> serde_json::Map<String, serde_json::Value> {
    state.data.lock().unwrap().tool_styles.clone()
}

/// Stores the tool styles at once. A failed write is logged and the value stays in memory for this
/// run: restyling is never broken by it.
#[tauri::command]
fn set_tool_styles(state: tauri::State<'_, AppSettings>, styles: serde_json::Map<String, serde_json::Value>) {
    let mut data = state.data.lock().unwrap();
    if let Err(e) = settings::set_tool_styles(&state.dir, &mut data, styles) {
        diag::log(&format!("tool styles changed; could not save settings.json (kept in memory): {e}"));
    }
}

/// The saved colors, as stored in settings.json (the defaults until the user changes them).
#[tauri::command]
fn get_saved_colors(state: tauri::State<'_, AppSettings>) -> Vec<String> {
    state.data.lock().unwrap().saved_colors()
}

/// Stores the saved colors (invalid entries dropped) and tells every window. A failed write is logged and
/// the value stays in memory for this run.
#[tauri::command]
fn set_saved_colors(app: AppHandle, state: tauri::State<'_, AppSettings>, colors: Vec<String>) {
    let mut data = state.data.lock().unwrap();
    if let Err(e) = settings::set_saved_colors(&state.dir, &mut data, &colors) {
        diag::log(&format!("saved colors changed; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.saved_colors();
    drop(data);
    let _ = app.emit(SAVED_COLORS_EVENT, now);
}

/// Settings > Reset colors: back to the default saved colors, and tell every window.
#[tauri::command]
fn reset_saved_colors(app: AppHandle, state: tauri::State<'_, AppSettings>) {
    let mut data = state.data.lock().unwrap();
    match settings::reset_saved_colors(&state.dir, &mut data) {
        Ok(()) => diag::log("saved colors reset (saved)"),
        Err(e) => diag::log(&format!("saved colors reset; could not save settings.json (kept in memory): {e}")),
    }
    let now = data.saved_colors();
    drop(data);
    let _ = app.emit(SAVED_COLORS_EVENT, now);
}

/// Event carrying the stored shortcut overrides to every window (open overlays, the editor, Settings).
const SHORTCUT_OVERRIDES_EVENT: &str = "shortcut-overrides";

/// The user's changed keyboard shortcuts (action id to key), as stored in settings.json; the front
/// end validates what it reads.
#[tauri::command]
fn get_shortcut_overrides(state: tauri::State<'_, AppSettings>) -> serde_json::Map<String, serde_json::Value> {
    state.data.lock().unwrap().shortcuts.clone()
}

/// Stores the shortcut overrides at once. A failed write is logged and the value stays in memory for this run.
#[tauri::command]
fn set_shortcut_overrides(app: AppHandle, state: tauri::State<'_, AppSettings>, overrides: serde_json::Map<String, serde_json::Value>) {
    let mut data = state.data.lock().unwrap();
    if let Err(e) = settings::set_shortcuts(&state.dir, &mut data, overrides) {
        diag::log(&format!("shortcuts changed; could not save settings.json (kept in memory): {e}"));
    }
    let now = data.shortcuts.clone();
    drop(data);
    let _ = app.emit(SHORTCUT_OVERRIDES_EVENT, now);
}

/// The tier as decided last (Microsoft Store ticket 08). `saved` is what `licence.json` holds.
struct Licensing {
    dir: std::path::PathBuf,
    saved: Mutex<licensing::Saved>,
    status: Mutex<licensing::Status>,
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// Asks the Store (the Store build only), decides the tier, saves `licence.json` and tells every window when the
/// tier changed. Blocks while the Store answers: call from a worker thread.
fn refresh_tier(app: &AppHandle, source: &str) {
    let kind = build_kind::current();
    let answer = if kind == build_kind::BuildKind::Store { store::query() } else { licensing::StoreAnswer::NoLicence };
    if let licensing::StoreAnswer::Failed(e) = &answer {
        diag::log(&format!("licence ({source}): the Store could not be asked: {e}"));
    }
    let state = app.state::<Licensing>();
    let mut saved = state.saved.lock().unwrap();
    let status = licensing::decide(kind, now_ms(), &mut saved, answer);
    if kind == build_kind::BuildKind::Store {
        if let Err(e) = licensing::save(&state.dir, &saved) {
            diag::log(&format!("licence: could not save {}: {e}", licensing::FILE_NAME));
        }
    }
    drop(saved);
    let mut now = state.status.lock().unwrap();
    if *now != status {
        diag::log(&format!("licence ({source}): {:?} -> {:?}", now.tier, status));
        *now = status.clone();
        drop(now);
        let _ = app.emit(TIER_CHANGED_EVENT, status);
    }
}

/// Keeps the tier current: once now, whenever the Store's licences change, and when the trial or a saved
/// licence runs out while the app runs (checked at least every 6 hours).
fn start_tier_checks(app: &AppHandle) {
    let kind = build_kind::current();
    if kind != build_kind::BuildKind::Store {
        refresh_tier(app, "startup");
        return;
    }
    if !licensing::has_release_key() {
        diag::log("licence: WARNING: this Store build was compiled without SIGIL_LICENCE_KEY (development signing key)");
    }
    if store::ADD_ONS_ARE_PLACEHOLDERS {
        diag::log("licence: WARNING: the add-on Store IDs are placeholders, so no subscription is ever found");
    }
    let watcher = app.clone();
    if let Err(e) = store::watch(move || {
        let app = watcher.clone();
        std::thread::spawn(move || refresh_tier(&app, "Store licences changed"));
    }) {
        diag::log(&format!("licence: cannot watch the Store's licences: {e}"));
    }
    let app = app.clone();
    std::thread::spawn(move || loop {
        refresh_tier(&app, "scheduled");
        let now = now_ms();
        let next = licensing::next_change(&app.state::<Licensing>().saved.lock().unwrap(), now);
        let wait = next.map_or(6 * 60 * 60 * 1000, |at| (at - now + 1000).clamp(1000, 6 * 60 * 60 * 1000));
        std::thread::sleep(std::time::Duration::from_millis(wait as u64));
    });
}

/// The tier now, for the webview (Microsoft Store ticket 08).
#[tauri::command]
fn get_tier(state: tauri::State<'_, Licensing>) -> licensing::Status {
    state.status.lock().unwrap().clone()
}

/// The Expired message was shown: it does not come back.
#[tauri::command]
fn acknowledge_expired_notice(app: AppHandle, state: tauri::State<'_, Licensing>) {
    let mut saved = state.saved.lock().unwrap();
    if saved.expired.take().is_none() {
        return;
    }
    if let Err(e) = licensing::save(&state.dir, &saved) {
        diag::log(&format!("licence: could not save {}: {e}", licensing::FILE_NAME));
    }
    drop(saved);
    let mut status = state.status.lock().unwrap();
    status.expired_notice = None;
    let _ = app.emit(TIER_CHANGED_EVENT, status.clone());
}

/// Whether the first-run tutorial was finished or skipped (Microsoft Store ticket 15).
#[tauri::command]
fn get_tutorial_seen(state: tauri::State<'_, AppSettings>) -> bool {
    state.data.lock().unwrap().tutorial_seen
}

/// The editor finished or skipped the tutorial (true), or it is to show again (false).
#[tauri::command]
fn set_tutorial_seen(state: tauri::State<'_, AppSettings>, seen: bool) {
    if let Err(e) = settings::set_tutorial_seen(&state.dir, &mut state.data.lock().unwrap(), seen) {
        diag::log(&format!("tutorial seen = {seen}; could not save settings.json (kept in memory): {e}"));
    }
}

/// Settings > Show the tutorial again: clears the flag, opens the editor and tells it to start the tutorial.
#[tauri::command]
fn replay_tutorial(app: AppHandle, state: tauri::State<'_, AppSettings>) {
    set_tutorial_seen(state, false);
    let _ = app.emit(TUTORIAL_REPLAY_EVENT, ());
    request_editor(&app, "show the tutorial again");
}

/// Whether this exe is the Owner build (compiled with the `unlimited` feature, or a debug build; Microsoft
/// Store ticket 21): Settings > About says so.
#[tauri::command]
fn is_owner_build() -> bool {
    build_kind::is_owner()
}

/// Whether this is the Microsoft Store build (MSIX package identity; Microsoft Store ticket 06): it has no
/// "Check for updates", since the Store updates it.
#[tauri::command]
fn is_packaged() -> bool {
    package::is_packaged()
}

/// Whether the app starts when the user signs in to Windows (default on; stored in settings.json). When
/// packaged (Microsoft Store ticket 05) Windows' startup task is the truth: the user or a policy may have
/// changed it outside the app.
#[tauri::command]
fn get_launch_at_sign_in(state: tauri::State<'_, AppSettings>) -> bool {
    if let Some(task_state) = packaged_task_state() {
        return task_state.starts_at_sign_in();
    }
    state.data.lock().unwrap().launch_at_sign_in
}

/// When packaged: who other than the app decides launch at sign-in (the user in Windows' Startup apps,
/// or a policy), so Settings can say where to change it. Always `None` when unpackaged.
#[tauri::command]
fn get_launch_at_sign_in_block() -> Option<startup_task::Block> {
    packaged_task_state().and_then(startup_task::TaskState::block)
}

/// The packaged app's startup task state; `None` when unpackaged or unreadable.
fn packaged_task_state() -> Option<startup_task::TaskState> {
    if !package::is_packaged() {
        return None;
    }
    #[cfg(windows)]
    {
        use startup_task::Task;
        startup_task::WindowsTask
            .state()
            .inspect_err(|e| diag::log(&format!("launch at sign-in: {e}")))
            .ok()
    }
    #[cfg(not(windows))]
    None
}

/// Makes Windows match `enabled`: the startup task when packaged, the per-user Run key otherwise.
fn apply_launch_at_sign_in(enabled: bool) -> Result<String, String> {
    if package::is_packaged() {
        #[cfg(windows)]
        return startup_task::apply(&startup_task::WindowsTask, enabled).map(|state| format!("startup task {state:?}"));
        #[cfg(not(windows))]
        return Err("startup tasks need Windows".into());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    autostart::apply(&autostart::HkcuRun, enabled, &exe).map(|change| format!("Run key {change:?}"))
}

/// Turns launch at sign-in on or off: Windows first (the Run key, or the startup task when packaged),
/// then the stored choice, so a refused change leaves both as they were and the error reaches the
/// Settings page.
#[tauri::command]
fn set_launch_at_sign_in(state: tauri::State<'_, AppSettings>, enabled: bool) -> Result<(), String> {
    apply_launch_at_sign_in(enabled).inspect_err(|e| diag::log(&format!("launch at sign-in {enabled}: {e}")))?;
    let mut data = state.data.lock().unwrap();
    match settings::set_launch_at_sign_in(&state.dir, &mut data, enabled) {
        Ok(()) => diag::log(&format!("launch at sign-in set to {enabled} (saved)")),
        Err(e) => diag::log(&format!("launch at sign-in set to {enabled}; could not save settings.json (kept in memory): {e}")),
    }
    Ok(())
}

/// Makes Windows match the stored choice, at every start: an install that moved is corrected and a fresh
/// install (default on) registers itself (the Run key, or the startup task when packaged; a task the user
/// turned off in Windows stays off and is only logged). Skipped in debug builds, so running from a source
/// checkout never puts a development exe into the user's startup list.
fn sync_launch_at_sign_in(enabled: bool) {
    if cfg!(debug_assertions) {
        return;
    }
    match apply_launch_at_sign_in(enabled) {
        Ok(done) => diag::log(&format!("launch at sign-in ({enabled}): {done}")),
        Err(e) => diag::log(&format!("launch at sign-in ({enabled}): not applied: {e}")),
    }
}

/// The Library folder in use, for Settings to show.
#[tauri::command]
fn library_folder(app: AppHandle) -> Result<String, String> {
    Ok(library_root(&app)?.to_string_lossy().into_owned())
}

/// The Library folder for Settings > Library: the one in use, whether it is a chosen one, and a chosen
/// folder that cannot be found (the default is used meanwhile; Microsoft Store ticket 19).
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct LibraryFolderStatus {
    folder: String,
    custom: bool,
    missing: Option<String>,
}

impl From<library_location::Location> for LibraryFolderStatus {
    fn from(at: library_location::Location) -> Self {
        LibraryFolderStatus {
            folder: at.root.to_string_lossy().into_owned(),
            custom: at.custom,
            missing: at.missing.map(|m| m.to_string_lossy().into_owned()),
        }
    }
}

#[tauri::command]
fn library_folder_status(app: AppHandle) -> Result<LibraryFolderStatus, String> {
    Ok(library_location(&app)?.into())
}

/// A folder picked in Change folder…, before Sigil switches to it.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PickedLibraryFolder {
    folder: String,
    /// Why it cannot be the Library (not writable); the switch is refused.
    refusal: Option<String>,
    /// PNGs it already holds (the folder plus one level of subfolders, as the Library counts them).
    png_count: usize,
    /// More than `library_location::MANY_PNGS`: Settings asks before switching.
    many: bool,
}

/// Change folder…: the Windows folder picker, opened at the current Library folder. Null when cancelled.
/// Nothing changes yet: Settings calls `set_library_folder` once the user has seen any warning.
#[tauri::command]
async fn pick_library_folder(app: AppHandle) -> Result<Option<PickedLibraryFolder>, String> {
    use tauri_plugin_dialog::DialogExt;
    let mut dialog = app.dialog().file().set_title("Choose the Library folder");
    if let Ok(root) = library_root(&app) {
        if root.is_dir() {
            dialog = dialog.set_directory(root);
        }
    }
    let Some(chosen) = dialog.blocking_pick_folder() else {
        return Ok(None);
    };
    let folder = chosen.into_path().map_err(|e| e.to_string())?;
    let refusal = library_location::refusal(&folder);
    let png_count = if refusal.is_none() { library_index::scan_pngs(&folder).len() } else { 0 };
    Ok(Some(PickedLibraryFolder {
        folder: folder.to_string_lossy().into_owned(),
        refusal,
        png_count,
        many: png_count > library_location::MANY_PNGS,
    }))
}

/// Makes `folder` the Library from now on (null: back to the default). No file is moved, copied or
/// deleted; the old folder is simply no longer read. Undo of a delete from the old folder is dropped.
#[tauri::command]
fn set_library_folder(app: AppHandle, folder: Option<String>) -> Result<LibraryFolderStatus, String> {
    let default = default_library_root(&app)?;
    let choice = match folder {
        Some(folder) => {
            let folder = std::path::PathBuf::from(folder);
            if let Some(why) = library_location::refusal(&folder) {
                return Err(why);
            }
            library_location::stored_choice(&folder, &default)
        }
        None => None,
    };
    let state = app.state::<AppSettings>();
    let saved = settings::set_library_folder(&state.dir, &mut state.data.lock().unwrap(), choice.clone());
    let library = app.state::<LibraryState>();
    *library.trash.lock().unwrap() = Default::default();
    *library.sizes.lock().unwrap() = Default::default();
    let shown = choice.as_ref().map_or("the default".to_string(), |c| c.display().to_string());
    match saved {
        Ok(()) => diag::log(&format!("library folder set to {shown} (saved)")),
        Err(e) => diag::log(&format!("library folder set to {shown}; could not save settings.json (kept in memory): {e}")),
    }
    Ok(library_location(&app)?.into())
}

/// Shows the Library folder in Explorer, creating it first if no capture was saved yet.
#[tauri::command]
fn open_library_folder(app: AppHandle) -> Result<(), String> {
    let root = library_root(&app)?;
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    tauri_plugin_opener::open_path(root.to_string_lossy().into_owned(), None::<&str>).map_err(|e| e.to_string())
}

/// Settings > Reset tool styles: forget every sticky style, store that, and tell every window that
/// holds some (the editor, which stays loaded while hidden) to drop them too.
#[tauri::command]
fn reset_tool_styles(app: AppHandle, state: tauri::State<'_, AppSettings>) {
    let mut data = state.data.lock().unwrap();
    match settings::reset_tool_styles(&state.dir, &mut data) {
        Ok(()) => diag::log("tool styles reset (saved)"),
        Err(e) => diag::log(&format!("tool styles reset; could not save settings.json (kept in memory): {e}")),
    }
    drop(data);
    let _ = app.emit(TOOL_STYLES_RESET_EVENT, ());
}

/// Opens the Windows Settings page that holds the Print Screen toggle: Bluetooth & devices on Windows 11 (the
/// user then clicks Keyboard), Ease of Access > Keyboard on Windows 10. A fixed target, deliberately not routed
/// through `open_url`, whose allowlist stays limited to the Releases page (ADR 0006).
#[tauri::command]
fn open_keyboard_settings() -> Result<(), String> {
    let uri = print_screen::settings_uri(print_screen::is_windows_11(print_screen::read_build()));
    tauri_plugin_opener::open_url(uri, None::<&str>).map_err(|e| e.to_string())
}

/// Capture the monitor under the cursor (what the hotkey does) and hand it to the editor.
#[tauri::command]
fn start_capture(app: AppHandle) {
    capture_async(app, "editor button");
}

/// The delay timer (tray menu, the editor's top bar): hide the editor, count `seconds` down next to the
/// mouse pointer, then capture. Only the delays in `delay::CHOICES` are accepted. A plain `fn` is fine
/// here: the countdown and the window work run on a thread of their own (see `overlay::begin_delayed`).
#[tauri::command]
fn start_delayed_capture(app: AppHandle, seconds: u32) -> Result<(), String> {
    if delay::delay_for(seconds).is_none() {
        return Err(format!("{seconds} s is not one of {:?}", delay::CHOICES));
    }
    overlay::begin_delayed(app, seconds);
    Ok(())
}

/// Returns the pending Capture (see `pack_capture`) and clears it; an empty body when none.
#[tauri::command]
fn take_capture(state: tauri::State<'_, PendingCapture>) -> Response {
    Response::new(state.0.lock().unwrap().take().unwrap_or_default())
}

/// Puts a plain PNG (the Export) on the clipboard.
#[tauri::command]
fn copy_image(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(png) = request.body() else {
        return Err("expected raw PNG bytes".into());
    };
    write_plain_png_to_clipboard(&app, png)
}

/// The picture on the clipboard as a PNG (New From Clipboard), read natively so no webview permission prompt is
/// involved. Empty when the clipboard holds no picture.
#[tauri::command]
fn read_clipboard_image(app: AppHandle) -> Result<Response, String> {
    let Ok(image) = app.clipboard().read_image() else {
        return Ok(Response::new(Vec::new()));
    };
    let mut rgba = image.rgba().to_vec();
    capture_image::opaque_if_alpha_unset(&mut rgba);
    let png = capture_image::encode_png(image.width(), image.height(), &rgba)?;
    Ok(Response::new(png))
}

/// The one clipboard-writing path, for the Copy button and the automatic copy of a new Capture:
/// refuses anything but a plain PNG (ADR 0002, ADR 0004), then writes it.
fn write_plain_png_to_clipboard(app: &AppHandle, png: &[u8]) -> Result<(), String> {
    png_guard::require_plain_png(png)?;
    let image = tauri::image::Image::from_bytes(png).map_err(|e| e.to_string())?;
    app.clipboard().write_image(&image).map_err(|e| e.to_string())
}

/// Saves a new Library PNG under the Library folder (by default Pictures\Sigil (Screenshot Annotation)), in YYYY-MM\. The `x-captured-at`
/// header carries the local capture time as `YYYY-MM-DD HHmmss`. Returns the path written.
#[tauri::command]
fn library_save(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw PNG bytes".into());
    };
    png_guard::require_png(bytes)?;
    let stamp = request
        .headers()
        .get("x-captured-at")
        .and_then(|v| v.to_str().ok())
        .and_then(library::Stamp::parse)
        .ok_or("missing or malformed x-captured-at header")?;
    let root = library_root(&app)?;
    let path = library::save_new(&root, &stamp, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

/// `Pictures\Sigil (Screenshot Annotation)`: the Library unless the user chose another folder.
fn default_library_root(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app.path().picture_dir().map_err(|e| e.to_string())?.join(library::LIBRARY_FOLDER))
}

/// The Library folder in use, from the setting (Microsoft Store ticket 19). Every Library command goes
/// through here, so a change of folder reaches them all at once.
fn library_location(app: &AppHandle) -> Result<library_location::Location, String> {
    let default = default_library_root(app)?;
    let chosen = app.try_state::<AppSettings>().and_then(|s| s.data.lock().unwrap().library_folder.clone());
    Ok(library_location::resolve(chosen.as_deref(), &default, |p| p.is_dir()))
}

fn library_root(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(library_location(app)?.root)
}

/// What the Library commands share: the pixel sizes already read, and the copies of just-deleted files
/// that Undo writes back (see `library_index::TrashStash`).
#[derive(Default)]
struct LibraryState {
    sizes: Mutex<library_index::SizeCache>,
    trash: Mutex<library_index::TrashStash>,
    /// Held while a Library file is rewritten in place (an auto-save, a group change), so an auto-save and a group
    /// change to the same file cannot lose each other's write.
    writes: Mutex<()>,
}

/// Moves one Library PNG to the Windows Recycle Bin, first keeping a copy in memory for Undo.
/// Refuses any path that is not a `.png` inside the Library folder. `key` is the path as the webview
/// named it, which is what Undo is later asked for.
fn trash_library_file(app: &AppHandle, key: &str) -> Result<(), String> {
    let root = library_root(app)?;
    let file = library::library_file_in(&root, std::path::Path::new(key)).ok_or("not a file in the Library")?;
    let bytes = std::fs::read(&file).map_err(|e| e.to_string())?;
    library::move_to_recycle_bin(&file)?;
    app.state::<LibraryState>().trash.lock().unwrap().add(key.to_string(), file, bytes);
    Ok(())
}

/// Discard: moves a Library PNG to the Windows Recycle Bin (spec: deletes are recoverable).
#[tauri::command]
async fn library_discard(app: AppHandle, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || trash_library_file(&app, &path))
        .await
        .map_err(|e| e.to_string())?
}

/// Delete from the Library Strip or grid: moves each path to the Recycle Bin. Returns the paths that
/// were moved; one that is already gone (deleted in Explorer) or refused is skipped, not an error.
#[tauri::command]
async fn library_trash(app: AppHandle, paths: Vec<String>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        paths.into_iter().filter(|p| trash_library_file(&app, p).is_ok()).collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
struct Restored {
    from: String,
    to: String,
}

/// Undo of a delete: writes the files for `paths` back into the Library from the copies kept in memory.
/// Returns where each one landed (its old path, or a `-2` name if that was taken since).
#[tauri::command]
fn library_restore(state: tauri::State<'_, LibraryState>, paths: Vec<String>) -> Vec<Restored> {
    state
        .trash
        .lock()
        .unwrap()
        .restore(&paths)
        .into_iter()
        .map(|(from, to)| Restored { from, to: to.to_string_lossy().into_owned() })
        .collect()
}

/// The Undo notice is over: the in-memory copies for `paths` are no longer needed.
#[tauri::command]
fn library_forget(state: tauri::State<'_, LibraryState>, paths: Vec<String>) {
    state.trash.lock().unwrap().forget(&paths);
}

/// Auto-save: replaces the contents of an existing Library PNG with the raw body (the Library PNG,
/// which carries the editable data; `require_png` only). The `x-library-path` header holds the path
/// as `encodeURIComponent` output. Refuses anything that is not an existing `.png` in the Library and
/// never creates a file, so a discarded image cannot be resurrected by a late save.
#[tauri::command]
fn library_update(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw PNG bytes".into());
    };
    png_guard::require_png(bytes)?;
    let path = request
        .headers()
        .get("x-library-path")
        .and_then(|v| v.to_str().ok())
        .and_then(library::percent_decode)
        .ok_or("missing or malformed x-library-path header")?;
    let root = library_root(&app)?;
    let state = app.state::<LibraryState>();
    let _writing = state.writes.lock().unwrap();
    // The editor writes the image without its group (ADR 0013): carry over the one already in the file.
    let old = library::library_file_in(&root, std::path::Path::new(&path)).and_then(|f| std::fs::read(f).ok());
    let bytes = library_group::keep_group(old.as_deref(), bytes)?;
    library::update_existing(&root, std::path::Path::new(&path), &bytes)?;
    Ok(())
}

/// One image's new group record (the `snGR` chunk's JSON, ADR 0013), or null to take it out of its group.
#[derive(serde::Deserialize)]
struct GroupChange {
    path: String,
    group: Option<String>,
}

/// A group action (Group, Remove from group, Ungroup, a rename...): rewrites each file's group record in place,
/// atomically, keeping everything else byte for byte. Returns the paths written; a file that is gone or refused is
/// skipped. The pixels do not change, so each file's cached thumbnail is renamed to its new name, not made again.
#[tauri::command]
async fn library_set_groups(app: AppHandle, changes: Vec<GroupChange>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = library_root(&app)?;
        let thumbs = thumbnail_dir(&app).ok();
        let state = app.state::<LibraryState>();
        let mut written = Vec::new();
        for change in changes {
            let _writing = state.writes.lock().unwrap();
            let Some(file) = library::library_file_in(&root, std::path::Path::new(&change.path)) else { continue };
            let Ok(old) = std::fs::read(&file) else { continue };
            let Ok(new) = library_group::with_group(&old, change.group.as_deref().map(str::as_bytes)) else { continue };
            if new == old {
                written.push(change.path);
                continue;
            }
            let before = library_index::scan_one(&file);
            if library::write_atomic(&file, &new).is_err() {
                continue;
            }
            if let (Some(dir), Some(before), Some(after)) = (&thumbs, before, library_index::scan_one(&file)) {
                let from = dir.join(library_index::thumbnail_name(&before, thumbnail::THUMB_EDGE));
                let _ = std::fs::rename(from, dir.join(library_index::thumbnail_name(&after, thumbnail::THUMB_EDGE)));
            }
            written.push(change.path);
        }
        Ok(written)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// One Library file as the webview sees it: the path, file times and change time (ms since the epoch),
/// size in bytes and the pixel size of its visible pixels. The webview sorts and groups them.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct LibraryItem {
    path: String,
    modified_ms: u64,
    created_ms: Option<u64>,
    /// When its Annotations last changed (the `snCT` chunk); null when the file does not say.
    changed_ms: Option<u64>,
    /// Its group record (the `snGR` chunk's JSON, ADR 0013); null when it is in no group.
    group: Option<String>,
    bytes: u64,
    width: u32,
    height: u32,
}

fn thumbnail_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("thumbnails"))
}

/// Every PNG in the Library folder (the folder is the source of truth: files added or deleted in
/// Explorer show up here). Also tidies the thumbnail cache of thumbnails no file needs any more.
#[tauri::command]
async fn library_list(app: AppHandle) -> Result<Vec<LibraryItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = library_root(&app)?;
        let listed = {
            let state = app.state::<LibraryState>();
            let mut sizes = state.sizes.lock().unwrap();
            library_index::list_library(&root, &mut sizes)
        };
        // Only tidy when there is something to keep: an empty answer might just be a folder that is
        // briefly unreachable (a sync client mid-update), and the cache is cheap to keep but slow to rebuild.
        if !listed.is_empty() {
            if let Ok(dir) = thumbnail_dir(&app) {
                let keep = listed.iter().map(|l| library_index::thumbnail_name(&l.file, thumbnail::THUMB_EDGE)).collect();
                library_index::prune_thumbnails(&dir, &keep);
            }
        }
        Ok(listed
            .into_iter()
            .map(|l| LibraryItem {
                path: l.file.path.to_string_lossy().into_owned(),
                modified_ms: l.file.modified_ms,
                created_ms: l.file.created_ms,
                changed_ms: l.changed_ms,
                group: l.group,
                bytes: l.file.bytes,
                width: l.width,
                height: l.height,
            })
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A short value that changes when a file is added, removed or changed in the Library: what the
/// webview polls to follow the folder (metadata only, so it is cheap).
#[tauri::command]
async fn library_signature(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(library_index::signature(&library_index::scan_pngs(&library_root(&app)?)))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A Library PNG read for opening in the editor (see `pack_library_file`). Refuses anything that is
/// not a `.png` inside the Library.
#[tauri::command]
async fn library_read(app: AppHandle, path: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = library_root(&app)?;
        let file = library::library_file_in(&root, std::path::Path::new(&path)).ok_or("not a file in the Library")?;
        let png = std::fs::read(&file).map_err(|e| e.to_string())?;
        Ok(Response::new(library::pack_library_file(&file, &png)))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A thumbnail PNG of a Library file, from the cache in local app data or made now and cached. Never
/// writes under Pictures.
#[tauri::command]
async fn library_thumbnail(app: AppHandle, path: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = library_root(&app)?;
        let file = library::library_file_in(&root, std::path::Path::new(&path)).ok_or("not a file in the Library")?;
        let meta = std::fs::metadata(&file).map_err(|e| e.to_string())?;
        let to_ms = |t: std::time::SystemTime| {
            t.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
        };
        let scanned = library_index::Scanned {
            modified_ms: meta.modified().map(to_ms).unwrap_or(0),
            created_ms: meta.created().ok().map(to_ms),
            bytes: meta.len(),
            path: file.clone(),
        };
        let cached = thumbnail_dir(&app)?.join(library_index::thumbnail_name(&scanned, thumbnail::THUMB_EDGE));
        if let Ok(png) = std::fs::read(&cached) {
            return Ok(Response::new(png));
        }
        let thumb = thumbnail::make_thumbnail(&std::fs::read(&file).map_err(|e| e.to_string())?, thumbnail::THUMB_EDGE)?;
        // The cache is a convenience: a failed write only means this thumbnail is made again next time.
        let _ = library::write_atomic(&cached, &thumb);
        Ok(Response::new(thumb))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The folder of the undo history files: `<app local data>/history` (never inside a PNG).
fn history_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join(history_store::HISTORY_FOLDER))
}

/// The undo history text stored for `key` (64 hex characters), or null when there is none.
#[tauri::command]
fn history_read(app: AppHandle, key: String) -> Result<Option<String>, String> {
    history_store::read(&history_dir(&app)?, &key)
}

/// Stores the undo history text for `key`, replacing any earlier one atomically.
#[tauri::command]
fn history_write(app: AppHandle, key: String, text: String) -> Result<(), String> {
    history_store::write(&history_dir(&app)?, &key, &text)
}

/// Deletes the undo history for `key` (the image was discarded, or its history is stale).
#[tauri::command]
fn history_delete(app: AppHandle, key: String) -> Result<(), String> {
    history_store::delete(&history_dir(&app)?, &key)
}

/// Deletes every undo history last written before `cutoff_ms` (ms since the epoch; the webview
/// computes it as now minus 60 days). Returns how many were deleted.
#[tauri::command]
fn history_purge_before(app: AppHandle, cutoff_ms: f64) -> Result<usize, String> {
    Ok(history_store::purge_before(&history_dir(&app)?, cutoff_ms.max(0.0) as u64))
}

/// Opens the Settings window (the editor's gear button).
///
/// Must stay `async` (ticket 36): a plain `fn` command runs on the main thread, inside WebView2's
/// own message callback, and creating a window there deadlocks on Windows (a blank white window
/// that cannot be closed, then a frozen app). An async command runs on a worker thread, which
/// waits while the main thread builds the window. `windowThreading.test.ts` enforces this.
#[tauri::command]
async fn open_settings(app: AppHandle) {
    diag::log("settings requested (editor gear button)");
    show_settings(&app);
}

/// Save as PNG…: shows the Windows save dialog (suggesting the `x-suggested-name` header) and
/// writes the raw PNG body, a plain Export, where the user chooses. Returns the path, or null if
/// they cancelled. Async so the blocking dialog does not stall the main thread.
#[tauri::command]
async fn save_png_as(app: AppHandle, request: Request<'_>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw PNG bytes".into());
    };
    // Checked before the dialog so a refused Export never asks the user for a location.
    png_guard::require_plain_png(bytes)?;
    let name = library::dialog_file_name(
        request.headers().get("x-suggested-name").and_then(|v| v.to_str().ok()).unwrap_or(""),
    );
    let mut dialog = app.dialog().file().add_filter("PNG image", &["png"]).set_file_name(name);
    if let Ok(pictures) = app.path().picture_dir() {
        dialog = dialog.set_directory(pictures);
    }
    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let mut path = chosen.into_path().map_err(|e| e.to_string())?;
    if path.extension().is_none() {
        path.set_extension("png");
    }
    library::write_atomic(&path, bytes).map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// The one place a window is created, so every window carries the app logo: Windows takes the
/// taskbar and Alt+Tab icon from the window, and a window made at runtime has none of its own.
/// `default_window_icon()` is the `bundle.icon` set (on Windows, the icon resource embedded in the
/// exe); if it is missing or refused the window is still created, just with the system icon.
pub(crate) fn new_window<'a>(app: &'a AppHandle, label: &str, url: WebviewUrl) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let make = || WebviewWindowBuilder::new(app, label, url.clone());
    let with_icon = app.default_window_icon().cloned().and_then(|icon| make().icon(icon).ok());
    with_icon.unwrap_or_else(|| {
        diag::log(&format!("window {label}: no app icon available, using the system default"));
        make()
    })
}

fn focus(win: &tauri::WebviewWindow) {
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_focus();
}

/// Run window work on a thread of its own and return at once. Everything that reacts to a native
/// event on the main thread (tray click and menu, a second launch of the app) goes through this:
/// Tauri documents that creating a window from a synchronous command or an event handler
/// deadlocks on Windows. A worker thread may block until the main thread has built the window.
fn on_worker_thread(app: &AppHandle, work: fn(&AppHandle)) {
    let app = app.clone();
    std::thread::spawn(move || work(&app));
}

/// `show_settings` for callers on the main thread (tray menu).
fn request_settings(app: &AppHandle, source: &str) {
    diag::log(&format!("settings requested ({source})"));
    on_worker_thread(app, show_settings);
}

/// `show_editor` for callers on the main thread (tray click and menu, a second launch).
fn request_editor(app: &AppHandle, source: &str) {
    diag::log(&format!("editor requested ({source})"));
    on_worker_thread(app, show_editor);
}

/// The editor hotkey for callers on the event loop: close the editor to the tray if it is open, open it otherwise.
fn request_editor_toggle(app: &AppHandle, source: &str) {
    diag::log(&format!("editor toggle requested ({source})"));
    on_worker_thread(app, toggle_editor);
}

/// A second launch: bring the running instance's editor up, except right after it started (see
/// `editor_window::second_launch_opens_editor`). Called on the main thread.
fn request_editor_for_second_launch(app: &AppHandle) {
    let since_start = app.state::<StartedAt>().0.elapsed();
    if editor_window::second_launch_opens_editor(since_start) {
        request_editor(app, "second launch");
    } else {
        diag::log(&format!("second launch {} ms after startup: the editor stays closed", since_start.as_millis()));
    }
}

/// When this instance started, for the startup grace of a second launch.
struct StartedAt(std::time::Instant);

/// Creates the window `label` with `create`, unless one already exists (then that one is returned,
/// `false` for "not created now"). A window the user has just closed keeps its label for a moment;
/// creating the same label then fails, so that is retried (see `window_open.rs`), looking for the
/// existing window again each time. Every outcome goes to `capture.log`. Call from a worker thread.
fn create_or_existing(
    app: &AppHandle,
    label: &str,
    create: impl Fn() -> tauri::Result<tauri::WebviewWindow>,
) -> Option<(tauri::WebviewWindow, bool)> {
    use window_open::Attempt;
    let (result, attempts) = window_open::retry(&window_open::RETRY_PAUSES, std::thread::sleep, || {
        if let Some(win) = app.get_webview_window(label) {
            return Attempt::Done((win, false));
        }
        match create() {
            Ok(win) => Attempt::Done((win, true)),
            Err(e @ (tauri::Error::WebviewLabelAlreadyExists(_) | tauri::Error::WindowLabelAlreadyExists(_))) => {
                Attempt::LabelTaken(e)
            }
            Err(e) => Attempt::Failed(e),
        }
    });
    match result {
        Ok((win, created)) => {
            diag::log(&format!(
                "{label} window: {} (attempt {attempts})",
                if created { "created" } else { "already open" }
            ));
            Some((win, created))
        }
        Err(e) => {
            diag::log(&format!("{label} window: could not be created after {attempts} attempt(s): {e}"));
            None
        }
    }
}

/// Show the Settings window, creating it on first use and focusing it if it already exists. Never
/// call from the main thread or a sync command (see `open_settings`); use `request_settings`.
fn show_settings(app: &AppHandle) {
    let make = || {
        new_window(app, SETTINGS_LABEL, WebviewUrl::App("index.html#settings".into()))
            .title("Settings")
            .inner_size(480.0, 720.0)
            .resizable(false)
            .build()
    };
    if let Some((win, created)) = create_or_existing(app, SETTINGS_LABEL, make) {
        if !created {
            focus(&win);
            diag::log("settings window: focused");
        }
    }
}

/// The editor's maximized/normal state as the user last left it this session (set when the window
/// is hidden or closed); `None` until then. In memory only, never written to disk.
#[derive(Default)]
struct EditorMaximized(Mutex<Option<bool>>);

fn remember_editor_state(win: &tauri::WebviewWindow) {
    if let Ok(maximized) = win.is_maximized() {
        *win.app_handle().state::<EditorMaximized>().0.lock().unwrap() = Some(maximized);
    }
}

/// Hide the editor (for a capture, or when the user closes it), remembering whether it was maximized.
/// The window stays loaded, so showing it again is instant (ADR 0003).
pub(crate) fn hide_editor(win: &tauri::WebviewWindow) {
    remember_editor_state(win);
    let _ = win.hide();
}

/// Minimize the editor for a capture (instead of hiding it, so it is out of the picture at once), remembering
/// whether it was maximized. `show_editor` brings it back, in the state it was in.
pub(crate) fn minimize_editor(win: &tauri::WebviewWindow) {
    remember_editor_state(win);
    let _ = win.minimize();
}

/// The user closed the editor: hide it to the tray instead (the app keeps running so the hotkey
/// works), and the first time only, tell them so. Called from the window-event handler, so the
/// notice is shown from a thread of its own.
fn close_editor_to_tray(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(EDITOR_LABEL) {
        hide_editor(&win);
        diag::log("editor closed: hidden to the tray");
    }
    let Some(state) = app.try_state::<AppSettings>() else { return };
    let first_time = settings::take_tray_notice(&state.dir, &mut state.data.lock().unwrap());
    if first_time {
        let app = app.clone();
        std::thread::spawn(move || {
            use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
            app.dialog()
                .message(
                    "Sigil is still running in the system tray, so the capture hotkey keeps \
                     working.\n\nClick its tray icon to open the editor again, or right-click it and choose Exit to quit.",
                )
                .title("Sigil (Screenshot Annotation)")
                .kind(MessageDialogKind::Info)
                .blocking_show();
        });
    }
}

/// The editor window as it is created: the one place its title, size and URL are set, for the hidden
/// pre-warmed window and for a window made on demand.
fn editor_builder<'a>(app: &'a AppHandle) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    new_window(app, EDITOR_LABEL, WebviewUrl::App("index.html".into()))
        .title("Sigil (Screenshot Annotation)")
        .inner_size(1100.0, 720.0)
        .min_inner_size(760.0, 480.0)
}

/// Create the editor window hidden at startup, so the first capture only has to show it (ADR 0003).
/// Blocks while WebView2 builds it: call from a worker thread (see `warm_up`). A failure only costs
/// speed: `show_editor` creates the window on demand.
fn prewarm_editor(app: &AppHandle) {
    let started = std::time::Instant::now();
    let make = || editor_builder(app).visible(false).build();
    if let Some((win, created)) = create_or_existing(app, EDITOR_LABEL, make) {
        // The editor never opens on its own at startup: whatever the window layer did, it is hidden now.
        if created && win.is_visible().unwrap_or(false) {
            diag::log("editor window was visible after its pre-warm: hiding it");
            let _ = win.hide();
        }
        if created {
            diag::log(&format!("editor window pre-warmed in {} ms (hidden)", started.elapsed().as_millis()));
        }
    }
}

/// Everything ADR 0003 keeps loaded and hidden while the app sits in the tray: the editor and one
/// overlay per monitor. Runs on a worker thread of its own at startup.
fn warm_up(app: &AppHandle) {
    prewarm_editor(app);
    overlay::prewarm(app);
}

/// Show the editor window maximized (normal chrome kept), creating it on first use if it is not
/// there (normally it is: `prewarm_editor` made it hidden at startup and closing only hides it). A
/// window the user is looking at is only focused, never resized. A hidden one is shown in the
/// state the user left it (maximized on its first show). Never call from the main thread or a
/// sync command; use `request_editor`.
fn show_editor(app: &AppHandle) {
    let remembered = *app.state::<EditorMaximized>().0.lock().unwrap();
    let maximize = editor_window::should_maximize(remembered);
    if let Some(win) = app.get_webview_window(EDITOR_LABEL) {
        if !win.is_visible().unwrap_or(true) {
            if maximize {
                let _ = win.maximize();
            } else {
                let _ = win.unmaximize();
            }
        }
        focus(&win);
        return;
    }
    let make = || editor_builder(app).maximized(maximize).build();
    if let Some((win, created)) = create_or_existing(app, EDITOR_LABEL, make) {
        if !created {
            focus(&win);
        }
    }
}

/// The editor hotkey: hide the open editor to the tray (like closing it, without the first-close dialog), or show it.
/// Never call from the main thread; use `request_editor_toggle`.
fn toggle_editor(app: &AppHandle) {
    let Some(win) = app.get_webview_window(EDITOR_LABEL) else {
        show_editor(app);
        return;
    };
    let visible = win.is_visible().unwrap_or(false);
    let minimized = win.is_minimized().unwrap_or(false);
    match editor_window::toggle_action(visible, minimized) {
        editor_window::Toggle::Hide => {
            hide_editor(&win);
            diag::log("editor hotkey: editor hidden to the tray");
        }
        editor_window::Toggle::Show => {
            show_editor(app);
            diag::log("editor hotkey: editor shown");
        }
    }
}

/// Start a capture (hotkey, tray): freeze the screen and open the overlay; see overlay.rs.
fn capture_async(app: AppHandle, source: &str) {
    overlay::begin(app, source);
}

/// Opens the folder that holds `capture.log` (the diagnostics log; see diag.rs).
fn open_log_folder() {
    let Some(file) = diag::path() else { return };
    if let Some(dir) = file.parent() {
        if let Err(e) = tauri_plugin_opener::open_path(dir.to_string_lossy().into_owned(), None::<&str>) {
            diag::log(&format!("could not open the log folder: {e}"));
        }
    }
}

/// Hand a finished Capture (a plain PNG, already cropped to what was selected) to the editor and
/// show it. The Capture is also copied to the clipboard here, once per new capture, so it works
/// even if the editor window never loads and re-opening the editor never touches the clipboard
/// again. A clipboard failure only goes to `capture.log` and the editor's status line; the Library
/// save and the editor opening still happen.
///
/// Ordering with Windows' own Print Screen copy (ticket 26): the bare Print Screen hotkey is only
/// watched, never blocked, so Windows copies all monitors to the clipboard at the key press. This
/// function runs only after the user has made a selection in the overlay (seconds later, and after
/// the 150 ms editor hide and the screen freeze), so the write below comes last and replaces
/// Windows' copy. The frozen frames come from the screen (GDI BitBlt in capture.rs), never from
/// the clipboard, so Windows' copy cannot leak into a Capture. If the user cancels with Esc,
/// nothing is written and Windows' full-screen copy stays on the clipboard.
fn deliver_capture(app: &AppHandle, width: u32, height: u32, captured_at_ms: f64, png: &[u8]) {
    let clipboard = match write_plain_png_to_clipboard(app, png) {
        Ok(()) => {
            diag::log("capture copied to the clipboard");
            ClipboardOutcome::Copied
        }
        Err(e) => {
            diag::log(&format!("capture could not be copied to the clipboard: {e}"));
            ClipboardOutcome::Failed
        }
    };
    *app.state::<PendingCapture>().0.lock().unwrap() =
        Some(pack_capture(width, height, captured_at_ms, clipboard, png));
    show_editor(app);
    let _ = app.emit(CAPTURE_READY_EVENT, ());
}

pub fn run() {
    // Windows 10 may lack the WebView2 runtime every window needs (Microsoft Store ticket 03).
    if !webview_runtime::ensure_installed() {
        return;
    }
    tauri::Builder::default()
        .manage(PendingCapture::default())
        .manage(LibraryState::default())
        .manage(EditorMaximized::default())
        .manage(StartedAt(std::time::Instant::now()))
        .manage(countdown::CountdownState::default())
        .on_window_event(|window, event| {
            // Closing the editor hides it to the tray (ticket 23) and keeps it loaded (ADR 0003), so the
            // next capture or tray click only has to show it. Only the tray's Exit ends the app.
            if window.label() == EDITOR_LABEL {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    close_editor_to_tray(window.app_handle());
                }
            }
            // Settings closes on its own and touches no other window; the log shows it did.
            if window.label() == SETTINGS_LABEL {
                match event {
                    tauri::WindowEvent::CloseRequested { .. } => diag::log("settings window: close requested"),
                    tauri::WindowEvent::Destroyed => diag::log("settings window: closed (label free)"),
                    _ => {}
                }
            }
        })
        .manage(RawInput::default())
        .manage(overlay::OverlayState::default())
        .manage(drawing::DrawingState::default())
        // A second launch focuses the running instance.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| request_editor_for_second_launch(app)))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            app_version,
            open_url,
            start_capture,
            start_delayed_capture,
            countdown::countdown_remaining,
            take_capture,
            copy_image,
            read_clipboard_image,
            library_save,
            library_discard,
            library_update,
            library_set_groups,
            library_list,
            library_signature,
            library_read,
            library_thumbnail,
            library_trash,
            library_restore,
            library_forget,
            history_read,
            history_write,
            history_delete,
            history_purge_before,
            open_settings,
            is_packaged,
            is_owner_build,
            get_tutorial_seen,
            get_tier,
            acknowledge_expired_notice,
            set_tutorial_seen,
            replay_tutorial,
            get_launch_at_sign_in,
            get_launch_at_sign_in_block,
            set_launch_at_sign_in,
            library_folder,
            library_folder_status,
            pick_library_folder,
            set_library_folder,
            open_library_folder,
            reset_tool_styles,
            save_png_as,
            get_hotkey,
            set_hotkey,
            get_demo_hotkeys,
            set_demo_hotkey,
            get_laser_pointer_settings,
            set_laser_pointer_settings,
            set_laser_pointer,
            get_laser_pointer_hide_cursor,
            set_laser_pointer_hide_cursor,
            get_drawing_highlighter_opacity,
            set_drawing_highlighter_opacity,
            laser_pointer::get_laser_pointer,
            laser_pointer::laser_pointer_view,
            get_print_screen_notice,
            settings_log,
            dismiss_print_screen_notice,
            open_keyboard_settings,
            get_tool_styles,
            set_tool_styles,
            get_saved_colors,
            set_saved_colors,
            reset_saved_colors,
            get_shortcut_overrides,
            set_shortcut_overrides,
            overlay::overlay_frame,
            overlay::overlay_windows,
            overlay::overlay_attempt,
            overlay::overlay_purpose,
            overlay::pick_screen_color,
            overlay::overlay_ready,
            overlay::overlay_log,
            overlay::overlay_finish,
            drawing::drawing_exit,
            drawing::set_drawing_tool,
            drawing::set_drawing_click_through,
            drawing::resize_drawing_toolbar,
            get_magnifier,
            set_magnifier,
            get_image_settings,
            set_image_background,
            set_checkerboard,
            set_app_theme,
            set_canvas_margin,
            set_crop_margin,
            set_fit_enlarges,
            set_library_strip_collapsed,
            set_tool_column_collapsed,
            set_dark_background,
            set_outside_darkness,
            set_text_auto_widen,
            set_text_max_height_ratio,
            set_text_min_width,
            set_blank_width,
            set_blank_height
        ])
        .setup(|app| {
            app.handle().plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(|app, shortcut, event| {
                        // The plugin only calls this for hotkeys this app registered: the capture hotkey,
                        // and Esc during a delay countdown; log every event it delivers.
                        diag::log(&format!("hotkey event: {} {:?}", shortcut.into_string(), event.state()));
                        if event.state() != ShortcutState::Pressed {
                            return;
                        }
                        // Esc is registered only while a delay countdown runs, and only cancels it.
                        if *shortcut == countdown::escape_shortcut() {
                            countdown::cancel(app);
                        } else {
                            match app.try_state::<DemoShortcuts>().and_then(|d| d.which(shortcut)) {
                                Some(LASER_POINTER_SLOT) => {
                                    diag::log("hotkey event: laser pointer hotkey pressed");
                                    laser_pointer::request(app, None);
                                }
                                Some(DRAWING_MODE_SLOT) => {
                                    diag::log("hotkey event: drawing mode hotkey pressed");
                                    drawing::toggle(app.clone(), "hotkey");
                                }
                                Some(EDITOR_SLOT) => {
                                    diag::log("hotkey event: editor hotkey pressed");
                                    request_editor_toggle(app, "hotkey");
                                }
                                Some(CAPTURE_SLOT) => capture_async(app.clone(), "hotkey"),
                                // Registered a moment ago and not yet in its slot (a hotkey being changed): never a capture.
                                _ => diag::log("hotkey event: not a known hotkey (being changed?), ignored"),
                            }
                        }
                    })
                    .build(),
            )?;
            let dir = app.path().app_data_dir()?;
            diag::init(&dir);
            diag::log(&format!("started, version {}", app.package_info().version));
            let mut loaded = settings::load(&dir);
            // The handler tells the hotkeys apart by these slots: fill and manage them before registering any.
            let demo_shortcuts = DemoShortcuts::default();
            demo_shortcuts.set(CAPTURE_SLOT, &loaded.hotkey);
            demo_shortcuts.set(LASER_POINTER_SLOT, &loaded.laser_pointer_hotkey);
            demo_shortcuts.set(DRAWING_MODE_SLOT, &loaded.drawing_mode_hotkey);
            demo_shortcuts.set(EDITOR_SLOT, &loaded.editor_hotkey);
            app.manage(demo_shortcuts);
            app.manage(laser_pointer::LaserPointerState::new(&loaded.laser_pointer_settings()));
            // An earlier run killed while the laser pointer hid the mouse arrow may have left it hidden.
            laser_pointer::restore_cursor_on_startup();
            // A taken hotkey must not stop the app from starting; Settings shows the conflict warning.
            let _ = hotkey::ShortcutRegistry::register(&registry(app.handle()), &loaded.hotkey);
            // The demo-tool hotkeys the same way (ticket 49): a taken one is shown in Settings > Demo tools.
            let _ = hotkey::ShortcutRegistry::register(&registry(app.handle()), &loaded.laser_pointer_hotkey);
            let _ = hotkey::ShortcutRegistry::register(&registry(app.handle()), &loaded.drawing_mode_hotkey);
            let _ = hotkey::ShortcutRegistry::register(&registry(app.handle()), &loaded.editor_hotkey);
            let reading = print_screen::read();
            diag::log(&format!(
                "startup: hotkey {}, one-time notice answered: {}; {}; {}",
                loaded.hotkey,
                loaded.print_screen_notice_dismissed,
                reading.describe(),
                webview_runtime::version_for_log()
            ));
            let notice_pending = !loaded.print_screen_notice_dismissed && reading.enabled();
            let launch_at_sign_in = loaded.launch_at_sign_in;
            let laser_pointer_hotkey = loaded.laser_pointer_hotkey.clone();
            let drawing_hotkey = loaded.drawing_mode_hotkey.clone();
            // Store build only: the NSIS build installed too would fight over Print Screen and the tray
            // (Microsoft Store ticket 06). Said once; Settings > Apps is where the user fixes it.
            if package::is_packaged() && !loaded.other_copy_warned && package::nsis_build_installed() {
                package::show_other_copy_warning();
                loaded.other_copy_warned = true;
                match settings::save(&dir, &loaded) {
                    Ok(()) => diag::log("startup: the NSIS build is installed too; warned once"),
                    Err(e) => diag::log(&format!("startup: warned that the NSIS build is installed too; could not save: {e}")),
                }
            }
            diag::log(&format!("startup: build {:?}", build_kind::current()));
            app.manage(AppSettings { dir, data: Mutex::new(loaded) });

            // The tier (Microsoft Store ticket 08): until the Store answers, the Store build goes by the saved
            // licence and the trial; the first real check runs on a thread of its own.
            let licence_dir = app.path().app_local_data_dir().unwrap_or_default();
            let saved = if build_kind::current() == build_kind::BuildKind::Store { licensing::load(&licence_dir) } else { licensing::Saved::default() };
            let mut first = saved.clone();
            let mut status = licensing::decide(build_kind::current(), now_ms(), &mut first, licensing::StoreAnswer::Failed("not asked yet".into()));
            status.offline = false;
            app.manage(Licensing { dir: licence_dir, saved: Mutex::new(saved), status: Mutex::new(status) });
            let tier_app = app.handle().clone();
            std::thread::spawn(move || start_tier_checks(&tier_app));
            if notice_pending {
                // First run: open Settings, where the one-time Print Screen notice lives.
                request_settings(app.handle(), "first run notice");
            }

            sync_launch_at_sign_in(launch_at_sign_in);

            let mut menu = MenuBuilder::new(app);
            // The laser pointer is off at every start (its state is not saved), so its item starts unchecked.
            for entry in tray_menu::entries(&delay::CHOICES, &laser_pointer_hotkey, false, &drawing_hotkey) {
                menu = match entry {
                    // The "Draw on screen" item is kept, so its label can follow the hotkey when it is changed.
                    tray_menu::Entry::Item { id, label } if id == tray_menu::DRAW_ID => {
                        let draw = MenuItem::with_id(app, id, label, true, None::<&str>)?;
                        let menu = menu.item(&draw);
                        app.manage(drawing::TrayItem(draw));
                        menu
                    }
                    tray_menu::Entry::Item { id, label } => menu.text(id, label),
                    tray_menu::Entry::Check { id, label, checked } => {
                        let item = CheckMenuItemBuilder::with_id(id, label).checked(checked).build(app.handle())?;
                        let menu = menu.item(&item);
                        app.state::<laser_pointer::LaserPointerState>().set_tray_item(item);
                        menu
                    }
                    tray_menu::Entry::Separator => menu.separator(),
                };
            }
            let mut tray = TrayIconBuilder::new();
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.tooltip("Sigil (Screenshot Annotation)")
                .menu(&menu.build()?)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        request_editor(tray.app_handle(), "tray icon click");
                    }
                })
                .on_menu_event(|app, event| match tray_menu::action_for(event.id.as_ref()) {
                    Some(tray_menu::Action::Capture) => capture_async(app.clone(), "tray"),
                    Some(tray_menu::Action::CaptureIn(seconds)) => overlay::begin_delayed(app.clone(), seconds),
                    Some(tray_menu::Action::DrawOnScreen) => drawing::toggle(app.clone(), "tray"),
                    Some(tray_menu::Action::OpenLogFolder) => open_log_folder(),
                    Some(tray_menu::Action::ToggleLaserPointer) => laser_pointer::request(app, None),
                    Some(tray_menu::Action::OpenEditor) => request_editor(app, "tray menu"),
                    Some(tray_menu::Action::Settings) => request_settings(app, "tray menu"),
                    Some(tray_menu::Action::Exit) => app.exit(0),
                    None => {}
                })
                .build(app)?;
            // Last: the tray is usable at once; the hidden windows load behind it (ADR 0003).
            on_worker_thread(app.handle(), warm_up);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Sigil")
        .run(|app, event| match event {
            // Closing a window must not quit the app; only the tray's Exit does (app.exit(0)).
            RunEvent::ExitRequested { api, code, .. } => {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
            // The app is going: bring the mouse arrow back if the laser pointer had hidden it.
            RunEvent::Exit => laser_pointer::restore_cursor_on_exit(app),
            _ => {}
        });
}
