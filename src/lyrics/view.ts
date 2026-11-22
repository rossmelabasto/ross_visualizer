// Lyrics on screen, as HTML text over the canvas (crisp at any size, real fonts, no glyph atlas).
// Shared by the main window and the overlay.
//   subtitle  the line being sung, big, and the next one below it, small: like subtitles
//   karaoke   the previous, current and next lines; the current one fills in as it's sung
// Only line-timed lyrics are shown: the fill is spread over the line's time, not word by word.

import { oklabToOklch, oklchToLinearRgb, linearRgbToHex, type Vec3 } from '../color/oklab';
import { BRAND_PALETTE, type Palette } from '../color/palette';
import { lineAt, type Lyrics } from './lrclib';

export type LyricsLayout = 'subtitle' | 'karaoke';
export type LyricsPosition = 'bottom' | 'center' | 'top';

export interface LyricsLook {
  layout: LyricsLayout;
  position: LyricsPosition;
  /** Font size of the current line, as a fraction of the window's height. */
  size: number;
  /** 'cover': a light tint of the artwork's main color; 'white'. */
  color: 'cover' | 'white';
}

/** Short notes shown instead of lines ("searching…", "no lyrics"). Empty: show nothing. */
export interface LyricsNotes {
  searching: string;
  none: string;
  instrumental: string;
}

const CSS = `
.rv-lyrics {
  position: fixed;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: .28em;
  padding: 0 6vw;
  pointer-events: none;
  text-align: center;
  font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-weight: 750;
  line-height: 1.15;
  letter-spacing: -0.01em;
  --ink: #fff;
  --sung: #fff;
  --p: 0;
}
.rv-lyrics[data-position='bottom'] { bottom: 9vh; }
.rv-lyrics[data-position='top'] { top: 9vh; }
.rv-lyrics[data-position='center'] { top: 50%; transform: translateY(-50%); }
.rv-lyrics span { display: block; max-width: 100%; text-wrap: balance; }
.rv-lyrics span[hidden] { display: none; }
.rv-lyrics .ly-cur {
  color: var(--ink);
  text-shadow: 0 0 .12em rgba(0,0,0,.95), 0 .04em .3em rgba(0,0,0,.8), 0 0 .9em color-mix(in srgb, var(--sung) 45%, transparent);
}
.rv-lyrics .ly-side {
  font-size: .52em;
  font-weight: 650;
  color: color-mix(in srgb, var(--ink) 62%, transparent);
  text-shadow: 0 0 .15em rgba(0,0,0,.95), 0 .05em .35em rgba(0,0,0,.7);
}
.rv-lyrics .ly-note { font-size: .45em; font-weight: 600; opacity: .7; }
.rv-lyrics .ly-cur.enter { animation: rv-ly-in .35s cubic-bezier(.2,.8,.2,1); }
@keyframes rv-ly-in { from { opacity: 0; transform: translateY(.25em) scale(.98); } }
/* Karaoke: the sung part in the artwork's color, the rest dimmer. A clipped gradient can't take
   a text-shadow, so the shadow is a filter on the drawn text instead. */
.rv-lyrics[data-layout='karaoke'] .ly-cur {
  color: transparent;
  text-shadow: none;
  background: linear-gradient(90deg, var(--sung) calc(var(--p) * 100%), color-mix(in srgb, var(--ink) 58%, transparent) calc(var(--p) * 100% + .01%));
  -webkit-background-clip: text;
  background-clip: text;
  filter: drop-shadow(0 0 .06em rgba(0,0,0,.9)) drop-shadow(0 .03em .2em rgba(0,0,0,.7)) drop-shadow(0 0 .5em color-mix(in srgb, var(--sung) 35%, transparent));
}
`;

let styled = false;

/** A readable light tint of the artwork's most colorful main color. */
export function lyricColor(p: Palette): string {
  const pick = [p.primary, p.accent, p.secondary].map((c) => oklabToOklch(c as Vec3)).sort((a, b) => b[1] - a[1])[0];
  return linearRgbToHex(oklchToLinearRgb([0.86, Math.min(pick[1], 0.16), pick[2]]));
}

export class LyricsView {
  readonly el: HTMLDivElement;
  private prev: HTMLSpanElement;
  private cur: HTMLSpanElement;
  private next: HTMLSpanElement;
  private lyrics: Lyrics | null = null;
  private state: 'off' | 'searching' | 'ready' | 'none' = 'off';
  private index = -2;
  private look: LyricsLook = { layout: 'subtitle', position: 'bottom', size: 0.045, color: 'cover' };
  private tint = lyricColor(BRAND_PALETTE);
  private notes: LyricsNotes | null = null;

  constructor(parent: HTMLElement = document.body) {
    if (!styled) {
      const s = document.createElement('style');
      s.textContent = CSS;
      document.head.appendChild(s);
      styled = true;
    }
    this.el = document.createElement('div');
    this.el.className = 'rv-lyrics';
    this.el.setAttribute('aria-live', 'off');
    this.prev = document.createElement('span');
    this.cur = document.createElement('span');
    this.next = document.createElement('span');
    this.prev.className = 'ly-side';
    this.cur.className = 'ly-cur';
    this.next.className = 'ly-side';
    this.el.append(this.prev, this.cur, this.next);
    parent.appendChild(this.el);
    this.setLook(this.look);
    this.setOpacity(0);
  }

  setLook(look: LyricsLook) {
    this.look = look;
    this.el.dataset.layout = look.layout;
    this.el.dataset.position = look.position;
    this.el.style.fontSize = `${(look.size * 100).toFixed(2)}vh`;
    this.applyColor();
    this.index = -2;
  }

  setPalette(p: Palette) {
    this.tint = lyricColor(p);
    this.applyColor();
  }

  private applyColor() {
    const karaoke = this.look.layout === 'karaoke';
    const colored = this.look.color === 'cover' ? this.tint : '#ffffff';
    // Subtitles: the line itself takes the color. Karaoke: the sung part does, the rest stays white.
    this.el.style.setProperty('--ink', karaoke ? '#ffffff' : colored);
    this.el.style.setProperty('--sung', colored);
  }

  setNotes(notes: LyricsNotes | null) {
    this.notes = notes;
    this.index = -2;
  }

  /** What to show: lines, or a note while searching / when there are none. */
  setLyrics(lyrics: Lyrics | null, state: 'off' | 'searching' | 'ready' | 'none') {
    this.lyrics = lyrics;
    this.state = state;
    this.index = -2;
  }

  /** Whether there's anything to show right now. */
  get hasContent() {
    if (this.state === 'ready') return !!this.lyrics?.synced?.length;
    return !!this.notes && (this.state === 'searching' || this.state === 'none');
  }

  setOpacity(o: number) {
    this.el.style.opacity = o.toFixed(3);
    this.el.style.visibility = o < 0.005 ? 'hidden' : '';
  }

  private show(prev: string, cur: string, next: string, note = false) {
    const karaoke = this.look.layout === 'karaoke';
    this.prev.textContent = prev;
    this.prev.hidden = !karaoke || !prev;
    this.cur.textContent = cur;
    this.cur.className = note ? 'ly-cur ly-note' : 'ly-cur';
    this.next.textContent = next;
    this.next.hidden = !next;
    if (!note) {
      // Restart the entrance animation.
      void this.cur.offsetWidth;
      this.cur.classList.add('enter');
    }
  }

  /** Call every frame with the song's position (seconds). */
  update(t: number) {
    const lines = this.state === 'ready' ? this.lyrics?.synced : null;
    if (!lines?.length) {
      if (this.index === -3) return;
      this.index = -3;
      const n = this.notes;
      const text =
        !n || this.state === 'off'
          ? ''
          : this.state === 'searching'
            ? n.searching
            : this.lyrics?.instrumental
              ? n.instrumental
              : this.state === 'none' || this.state === 'ready'
                ? n.none
                : '';
      this.show('', text, '', true);
      return;
    }
    const i = lineAt(lines, t);
    if (i !== this.index) {
      this.index = i;
      const text = (k: number) => (k < 0 || k >= lines.length ? '' : lines[k].text || '♪');
      // Before the first line: show what's coming, dimmed.
      if (i < 0) this.show('', '', text(0));
      else this.show(text(i - 1), text(i), text(i + 1));
    }
    if (this.look.layout === 'karaoke' && i >= 0) {
      const start = lines[i].t;
      // A line lasts until the next one, but no more than 8 s: long gaps are pauses, not singing.
      const end = Math.min(i + 1 < lines.length ? lines[i + 1].t : start + 5, start + 8);
      const p = Math.min(1, Math.max(0, (t - start) / Math.max(0.3, (end - start) * 0.92)));
      this.el.style.setProperty('--p', p.toFixed(3));
    }
  }
}
