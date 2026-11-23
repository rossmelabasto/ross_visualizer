// The overlay panel closing itself, the way Escape, its ✕ or a click outside do:
//   RV_DEBUG=1 RV_TEST_PANEL_SCRIPT=scripts/e2e/panel-close.js ross-visualizer panel
// The app must keep running afterwards (in the tray).
setTimeout(() => {
  window.__TAURI_INTERNALS__.invoke('debug_log', { msg: 'test: panel closes itself' });
  window.__TAURI_INTERNALS__.invoke('panel_close');
}, 1200);
