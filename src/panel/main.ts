// The overlay panel: the overlay's style and settings, and nothing else.
//   desktop  a layer-shell card opened by `ross-visualizer panel` (src-tauri/src/panel.rs)
//   Android  a floating window opened from the overlay's notification (OverlayService.kt),
//            which reaches this page as window.RossPanel
// Changes go straight to the overlay, and come back here when they're made elsewhere (the app,
// the tray, a shortcut, the notification).

import '../ui/styles.css';
import './panel.css';
import { setOverlay, setOverlayOptions, watchOverlay, watchOverlayOptions } from '../desktop/bridge';
import type { OverlayOptions } from '../overlay/modes';
import { detectLang, strings } from '../ui/i18n';
import { icons } from '../ui/icons';
import { opacityRow, renderOverlayModes, renderOverlayOptions, type OverlayControls } from '../ui/overlayControls';

/** OverlayService's bridge (Android). */
interface PanelBridge {
  state(): string;
  setOverlay(mode: string): void;
  setOptions(json: string): void;
  fit(height: number): void;
  close(): void;
}

declare global {
  interface Window {
    RossPanel?: PanelBridge;
    __rossPanel?: (s: { mode: string | null; options: OverlayOptions }) => void;
  }
}

const native = new URLSearchParams(location.search).get('android') === '1' ? window.RossPanel : undefined;

// Errors go to the app's stderr (debug_log), where the end-to-end tests read them.
const report = (msg: string) =>
  native ? console.error(msg) : import('@tauri-apps/api/core').then(({ invoke }) => invoke('debug_log', { msg })).catch(() => {});
window.addEventListener('error', (e) => report(`error: ${e.message}`));
window.addEventListener('unhandledrejection', (e) => report(`rejected: ${e.reason}`));

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const t = strings(detectLang());
document.documentElement.lang = detectLang();

let mode: string | null = null;
let options: OverlayOptions | null = null;
/** What this panel sent last: when it comes back, the sliders are left alone mid-drag. */
let sent = '';

const send = {
  mode: (m: string | null) => (native ? native.setOverlay(m ?? '') : setOverlay(m)),
  options: (o: OverlayOptions) => (native ? native.setOptions(JSON.stringify(o)) : setOverlayOptions(o)),
};

const controls = (): OverlayControls => ({
  t,
  mode,
  options: () => options,
  setMode: send.mode,
  setOptions: (next) => {
    options = next;
    sent = JSON.stringify(next);
    send.options(next);
  },
  // On Android the overlay's opacity is a setting too (its window can't be fully opaque).
  extraRows: () => (native && mode ? [opacityRow(controls())] : []),
});

const invoke = async (cmd: string, args?: Record<string, unknown>) => (await import('@tauri-apps/api/core')).invoke(cmd, args);

function render() {
  renderOverlayModes($('modes'), controls());
  renderOverlayOptions($('options'), controls());
  fit();
}

/** Size the window to the card. */
function fit() {
  requestAnimationFrame(() => {
    const height = Math.ceil($('panel').getBoundingClientRect().height);
    if (native) native.fit(height);
    else invoke('panel_fit', { height }).catch(() => {});
  });
}

const close = () => (native ? native.close() : invoke('panel_close').catch(() => window.close()));

$('t-title').textContent = t.panel.title;
$('t-hint').textContent = native ? t.panel.hintAndroid : t.panel.hint;
$('close').innerHTML = icons.close;
$('close').setAttribute('aria-label', t.panel.close);
$('close').addEventListener('click', close);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
});

if (native) {
  // Android closes the window on a touch outside or Back (OverlayService).
  const apply = (s: { mode: string | null; options: OverlayOptions }) => {
    const fromHere = JSON.stringify(s.options) === sent;
    const modeChanged = s.mode !== mode;
    mode = s.mode;
    options = s.options;
    if (modeChanged || !fromHere) render();
  };
  window.__rossPanel = apply;
  apply(JSON.parse(native.state()));
} else {
  // Like a popup: once it has had the keyboard, clicking elsewhere closes it.
  let focused = false;
  window.addEventListener('focus', () => (focused = true));
  window.addEventListener('blur', () => {
    if (focused) close();
  });
  // Shown again after being hidden: draw the current state and fit to it.
  const { listen } = await import('@tauri-apps/api/event');
  await listen('panel-shown', () => {
    focused = false;
    render();
  });
  await watchOverlayOptions((o) => {
    const fromHere = JSON.stringify(o) === sent;
    options = o;
    if (!fromHere) render();
  });
  await watchOverlay((m) => {
    mode = m;
    render();
  });
}
