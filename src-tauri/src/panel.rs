//! The overlay panel: a small floating window with only the overlay's controls (style and its
//! settings), so they can be changed without opening the app. `ross-visualizer panel` opens and
//! closes it (bind it to a key), and so does the tray menu.
//!
//! On compositors with layer-shell (niri, Hyprland, Sway, KDE) it's a layer surface in the top
//! right corner, above windows like a system popup, rather than a window the compositor would
//! tile. It takes the keyboard when clicked (Escape closes it). Elsewhere it's a plain window
//! kept on top.

use tauri::{AppHandle, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "panel";
const WIDTH: f64 = 340.0;
const MARGIN: i32 = 12;

/// Open the panel, or close it when it's open. Callable from any thread (a second instance's
/// arguments arrive on D-Bus's): GTK work happens on the main one, once the app is running.
pub fn toggle(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = handle.get_webview_window(LABEL) {
            let _ = win.destroy();
        } else if let Err(e) = create(&handle) {
            eprintln!("ross-visualizer: can't open the overlay panel: {e}");
        }
    });
}

fn create(app: &AppHandle) -> tauri::Result<()> {
    let win = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("panel.html".into()))
        .title("ross_visualizer · overlay")
        .inner_size(WIDTH, 420.0)
        .transparent(true)
        .decorations(false)
        .skip_taskbar(true)
        .visible(false)
        .build()?;

    #[cfg(target_os = "linux")]
    if crate::overlay::supported(app) {
        use gtk::prelude::*;
        use gtk_layer_shell::{Edge, KeyboardMode, Layer, LayerShell};
        let gtk_win = win.gtk_window()?;
        if gtk_win.is_realized() {
            gtk_win.unrealize();
        }
        gtk_win.init_layer_shell();
        // Above the overlay and the bar; within the space the bar keeps for itself.
        gtk_win.set_layer(Layer::Overlay);
        gtk_win.set_namespace("ross-visualizer-panel");
        gtk_win.set_anchor(Edge::Top, true);
        gtk_win.set_anchor(Edge::Right, true);
        gtk_win.set_layer_shell_margin(Edge::Top, MARGIN);
        gtk_win.set_layer_shell_margin(Edge::Right, MARGIN);
        gtk_win.set_keyboard_mode(KeyboardMode::OnDemand);
        // Shown through GTK itself: Tauri's show() leaves a two-edge layer surface unmapped.
        // The page then fits the height to its content (panel_fit).
        gtk_win.set_size_request(WIDTH as i32, 420);
        gtk_win.show_all();
        return Ok(());
    }
    win.set_always_on_top(true)?;
    win.center()?;
    win.show()?;
    win.set_focus()?;
    Ok(())
}

/// The page measured itself: fit the window to it. On layer-shell the GTK size request is the
/// surface's size, so it changes too.
#[tauri::command]
pub fn panel_fit(app: AppHandle, height: f64) {
    let height = height.clamp(120.0, 900.0);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(win) = handle.get_webview_window(LABEL) else { return };
        #[cfg(target_os = "linux")]
        if let Ok(gtk_win) = win.gtk_window() {
            use gtk::prelude::*;
            gtk_win.set_size_request(WIDTH as i32, height.round() as i32);
            gtk_win.resize(WIDTH as i32, height.round() as i32);
            return;
        }
        let _ = win.set_size(LogicalSize::new(WIDTH, height));
    });
}

#[tauri::command]
pub fn panel_close(app: AppHandle) {
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.destroy();
    }
}
