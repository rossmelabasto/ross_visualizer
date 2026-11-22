// The overlay's controls: the style picker and the current style's settings. Drawn in the main
// window's settings and in the overlay panel (src/panel), from the same code.

import { OVERLAY_MODES, OVERLAY_OPTIONS, optionOf, SPOTS, type OverlayMode, type OverlayOptions } from '../overlay/modes';
import type { Strings } from './i18n';

export interface OverlayControls {
  t: Strings;
  /** The style that's on, or null (off). */
  mode: string | null;
  /** The latest settings (read on every change, so one control doesn't undo another). */
  options: () => OverlayOptions | null;
  setMode: (mode: string | null) => void;
  /** Store and send the new settings. */
  setOptions: (next: OverlayOptions) => void;
  /** Rows added after the style's own (Android's opacity). */
  extraRows?: () => HTMLElement[];
}

/** "Off" and every style, the current one marked. */
export function renderOverlayModes(box: HTMLElement, c: OverlayControls) {
  box.innerHTML = '';
  const add = (mode: string | null, label: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.mode = mode ?? 'off';
    b.classList.toggle('on', mode === c.mode);
    b.setAttribute('aria-pressed', String(mode === c.mode));
    b.addEventListener('click', () => c.setMode(mode));
    box.appendChild(b);
  };
  add(null, c.t.overlayOff);
  for (const m of OVERLAY_MODES) add(m, c.t.overlays[m]);
}

/** The current style's settings: sliders and segmented choices (a 3 × 3 grid for spots). */
export function renderOverlayOptions(box: HTMLElement, c: OverlayControls) {
  box.innerHTML = '';
  const mode = c.mode as OverlayMode | null;
  if (!mode) return;
  const specs = OVERLAY_OPTIONS[mode];
  const all = c.options();
  if (specs && all) {
    const set = (key: string, value: string | number) => {
      const now = c.options() ?? {};
      c.setOptions({ ...now, [mode]: { ...now[mode], [key]: value } });
    };
    for (const spec of specs) {
      const row = document.createElement('div');
      row.className = 'overlay-option';
      row.dataset.key = spec.key;
      const label = document.createElement('span');
      label.textContent = c.t.overlayOption[spec.key] ?? spec.key;
      row.appendChild(label);
      const current = optionOf(all, mode, spec.key);
      if (spec.kind === 'range') {
        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(spec.min);
        input.max = String(spec.max);
        input.step = String(spec.step);
        input.value = String(current);
        input.setAttribute('aria-label', label.textContent);
        input.addEventListener('input', () => set(spec.key, Number(input.value)));
        row.appendChild(input);
      } else {
        const spots = spec.values === SPOTS;
        const group = document.createElement('div');
        group.className = spots ? 'spots' : 'seg';
        for (const v of spec.values) {
          const b = document.createElement('button');
          b.type = 'button';
          b.dataset.value = v;
          const name = c.t.overlayValue[v] ?? v;
          if (spots) {
            b.title = name;
            b.setAttribute('aria-label', name);
          } else b.textContent = name;
          b.classList.toggle('on', v === current);
          b.addEventListener('click', () => {
            group.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
            set(spec.key, v);
          });
          group.appendChild(b);
        }
        row.appendChild(group);
      }
      box.appendChild(row);
    }
  }
  for (const row of c.extraRows?.() ?? []) box.appendChild(row);
}
