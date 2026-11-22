// The overlay panel (src-tauri/src/panel.rs): the overlay's style and settings, and nothing else.
// Changes go straight to the overlay, and come back here when they're made elsewhere (the app,
// the tray, a shortcut).

import '../ui/styles.css';
import './panel.css';
import { setOverlay, setOverlayOptions, watchOverlay, watchOverlayOptions } from '../desktop/bridge';
import type { OverlayOptions } from '../overlay/modes';
import { detectLang, strings } from '../ui/i18n';
import { icons } from '../ui/icons';
import { renderOverlayModes, renderOverlayOptions, type OverlayControls } from '../ui/overlayControls';

// Errors go to the app's stderr (debug_log), where the end-to-end tests read them.
const report = (msg: string) => import('@tauri-apps/api/core').then(({ invoke }) => invoke('debug_log', { msg })).catch(() => {});
window.addEventListener('error', (e) => report(`error: ${e.message}`));
window.addEventListener('unhandledrejection', (e) => report(`rejected: ${e.reason}`));

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const t = strings(detectLang());
document.documentElement.lang = detectLang();

let mode: string | null = null;
let options: OverlayOptions | null = null;
/** What this panel sent last: when it comes back, the sliders are left alone mid-drag. */
let sent = '';

const controls = (): OverlayControls => ({
  t,
  mode,
  options: () => options,
  setMode: (m) => setOverlay(m),
  setOptions: (next) => {
    options = next;
    sent = JSON.stringify(next);
    setOverlayOptions(next);
  },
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
    invoke('panel_fit', { height }).catch(() => {});
  });
}

const close = () => invoke('panel_close').catch(() => window.close());

$('t-title').textContent = t.panel.title;
$('t-hint').textContent = t.panel.hint;
$('close').innerHTML = icons.close;
$('close').setAttribute('aria-label', t.panel.close);
$('close').addEventListener('click', close);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
});
// Like a popup: once it has had the keyboard, clicking elsewhere closes it.
let focused = false;
window.addEventListener('focus', () => (focused = true));
window.addEventListener('blur', () => {
  if (focused) close();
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
