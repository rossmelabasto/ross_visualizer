// Lyrics on screen, as HTML text over the canvas (crisp at any size, real fonts, no glyph atlas).
// Shared by the main window and the overlay. One line at a time, in one of several styles:
//
//   classic   the line, and the next one small below it
//   karaoke   previous, current and next; the current one fills in as it's sung
//   rise      words jump up from the bottom edge, the old line flies off the top
//   drop      words fall from the top, spinning, and bounce; the old line falls away
//   scatter   letters fly in from all over the screen and assemble; they burst out again
//   terminal  typed letter by letter behind a "> " prompt, with a block cursor
//   ripple    letters ride a wave that swells with the bass
//   kinetic   one word at a time, huge, like a lyric video
//   glitch    lands with an RGB split and glitches again on every beat
//
// Every style grows a little on each beat (--beat) and some swell with the bass (--bass).
// LRCLIB times lines, not words: where words or letters appear in turn (terminal, kinetic),
// the line's time is spread over them by their length.

import { gamutMapOklch, linearRgbToHex, linearRgbToOklab, oklabToOklch, oklchToLinearRgb, srgbToLinear, type Vec3 } from '../color/oklab';
import { BRAND_PALETTE, type Palette } from '../color/palette';
import { lineAt, type Lyrics } from './lrclib';

export const LYRIC_STYLES = ['classic', 'karaoke', 'rise', 'drop', 'scatter', 'terminal', 'ripple', 'kinetic', 'glitch'] as const;
export type LyricStyle = (typeof LYRIC_STYLES)[number];
export type LyricsPosition = 'bottom' | 'center' | 'top';

export interface LyricsLook {
  style: LyricStyle;
  position: LyricsPosition;
  /** Font size of the current line, as a fraction of the window's height. */
  size: number;
  /**
   * 'cover': a light tint of the artwork's main color; 'white'; 'black' (with a light halo);
   * 'negative': the opposite of what's behind. Where the page draws what's behind (the main
   * window) it's a real per-pixel difference; over other windows (the overlay) the page can't
   * see them, so the host measures their colors column by column (setBackdrop) and each letter
   * takes the inverse of the color behind it, pushed far enough from it to read.
   */
  color: 'cover' | 'white' | 'black' | 'negative';
}

/** What the music is doing this frame. */
export interface LyricsPulse {
  /** 0–1. */
  bass: number;
  onBeat: boolean;
}

/** Short notes shown instead of lines ("searching…", "no lyrics"). Null: show nothing. */
export interface LyricsNotes {
  searching: string;
  none: string;
  instrumental: string;
}

/** Styles where the line is built of word and letter pieces (the others are plain text). */
const PIECES: ReadonlySet<LyricStyle> = new Set(['rise', 'drop', 'scatter', 'terminal', 'ripple', 'kinetic', 'glitch']);
/** How long a line takes to leave (the longest exit animation, plus a margin). */
const EXIT_MS = 900;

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
  /* The shadows' color: dark under light text, light under black text. */
  --shade: 0 0 0;
  --beat: 0;
  --bass: 0;
}
.rv-lyrics[data-position='bottom'] { bottom: 9vh; }
.rv-lyrics[data-position='top'] { top: 9vh; }
.rv-lyrics[data-position='center'] { top: 50%; transform: translateY(-50%); }
.rv-lyrics .ly-side, .rv-lyrics .ly-note { display: block; max-width: 100%; text-wrap: balance; }
.rv-lyrics [hidden] { display: none !important; }
.rv-lyrics .ly-side {
  font-size: .52em;
  font-weight: 650;
  color: color-mix(in srgb, var(--ink) 62%, transparent);
  text-shadow: 0 0 .15em rgb(var(--shade) / .95), 0 .05em .35em rgb(var(--shade) / .7);
}
.rv-lyrics .ly-note { font-size: .45em; font-weight: 600; opacity: .7; color: var(--ink); text-shadow: 0 0 .15em rgb(var(--shade) / .9); }

/* The stage stacks the current line on the one leaving, so they can cross. */
.ly-stage { display: grid; justify-items: center; align-items: center; max-width: 100%; }
.ly-stage > * { grid-area: 1 / 1; }
.ly-line {
  display: block;
  max-width: 100%;
  text-wrap: balance;
  color: var(--ink);
  scale: calc(1 + var(--beat) * .07);
  text-shadow: 0 0 .12em rgb(var(--shade) / .95), 0 .04em .3em rgb(var(--shade) / .8), 0 0 .9em color-mix(in srgb, var(--sung) 45%, transparent);
  transition: color .5s ease;
}
/* Negative, for real: white text in "difference" with the scene behind it inverts it. */
.rv-lyrics[data-blend] { mix-blend-mode: difference; }
.rv-lyrics[data-blend] .ly-line,
.rv-lyrics[data-blend] .ly-side,
.rv-lyrics[data-blend] .ly-line * { text-shadow: none !important; filter: none !important; }
.ly-line .w { display: inline-block; white-space: pre; }
.ly-line .c { display: inline-block; white-space: pre; }
/* Negative over other windows: each letter has its own color, and no shadow. */
.rv-lyrics[data-neg] .ly-line,
.rv-lyrics[data-neg] .ly-side,
.rv-lyrics[data-neg] .ly-line * { text-shadow: none !important; }
.rv-lyrics[data-neg] .c { transition: color .35s ease, opacity .15s; }
.rv-lyrics[data-neg] .ly-side { opacity: .75; }
/* Karaoke in negative: letter by letter, the ones not sung yet dimmed. */
.rv-lyrics[data-neg][data-style='karaoke'] .ly-line.in { color: var(--ink); background: none; filter: none; }
.rv-lyrics[data-neg][data-style='karaoke'] .c { opacity: .45; }
.rv-lyrics[data-neg][data-style='karaoke'] .c.sung { opacity: 1; }

/* classic */
[data-style='classic'] .ly-line.in { animation: ly-fade-in .35s cubic-bezier(.2,.8,.2,1) both; }
[data-style='classic'] .ly-line.out,
[data-style='karaoke'] .ly-line.out { animation: ly-fade-out .25s ease both; }
@keyframes ly-fade-in { from { opacity: 0; transform: translateY(.25em) scale(.98); } }
@keyframes ly-fade-out { to { opacity: 0; transform: translateY(-.2em); } }

/* karaoke: a clipped gradient can't take a text-shadow, so the shadow is a filter */
[data-style='karaoke'] .ly-line.in {
  color: transparent;
  text-shadow: none;
  background: linear-gradient(90deg, var(--sung) calc(var(--p) * 100%), color-mix(in srgb, var(--ink) 58%, transparent) calc(var(--p) * 100% + .01%));
  -webkit-background-clip: text;
  background-clip: text;
  filter: drop-shadow(0 0 .06em rgb(var(--shade) / .9)) drop-shadow(0 .03em .2em rgb(var(--shade) / .7)) drop-shadow(0 0 .5em color-mix(in srgb, var(--sung) 35%, transparent));
  animation: ly-fade-in .35s cubic-bezier(.2,.8,.2,1) both;
}

/* rise */
[data-style='rise'] .in .w { animation: ly-rise-in .95s cubic-bezier(.16,1.3,.4,1) both; animation-delay: calc(var(--i) * 75ms); }
[data-style='rise'] .out .w { animation: ly-rise-out .6s cubic-bezier(.55,0,.85,.35) both; animation-delay: calc(var(--i) * 35ms); }
@keyframes ly-rise-in { from { transform: translateY(75vh) rotate(calc(var(--r) * .4deg)); opacity: 0; } 25% { opacity: 1; } }
@keyframes ly-rise-out { to { transform: translateY(-70vh) rotate(calc(var(--r) * -.3deg)); opacity: 0; } }

/* drop */
[data-style='drop'] .in .w { animation: ly-drop-in .9s cubic-bezier(.3,1.55,.5,1) both; animation-delay: calc(var(--i) * 90ms); }
[data-style='drop'] .out .w { animation: ly-drop-out .65s cubic-bezier(.6,0,.9,.4) both; animation-delay: calc(var(--k) * 45ms); }
@keyframes ly-drop-in { from { transform: translateY(-75vh) rotate(calc(var(--r) * 1deg)); opacity: 0; } 30% { opacity: 1; } }
@keyframes ly-drop-out { to { transform: translateY(80vh) rotate(calc(var(--r) * 2deg)); opacity: 0; } }

/* scatter */
[data-style='scatter'] .in .c { animation: ly-scatter-in .85s cubic-bezier(.2,.9,.25,1) both; animation-delay: calc(var(--j) * 14ms); }
[data-style='scatter'] .out .c { animation: ly-scatter-out .6s cubic-bezier(.5,0,.9,.5) both; animation-delay: calc(var(--j) * 6ms); }
@keyframes ly-scatter-in { from { transform: translate(var(--x), var(--y)) rotate(calc(var(--r) * 4deg)) scale(.2); opacity: 0; } }
@keyframes ly-scatter-out { to { transform: translate(calc(var(--x) * -1), calc(var(--y) * -1)) rotate(calc(var(--r) * -4deg)) scale(1.8); opacity: 0; } }

/* terminal: untyped letters keep their cell (monospace), the cursor sits on the next one */
[data-style='terminal'] .ly-line { font-family: 'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace; font-weight: 700; letter-spacing: 0; text-align: left; }
[data-style='terminal'] .ly-line::before { content: '> '; color: #afff00; text-shadow: 0 0 .5em rgba(175,255,0,.6), 0 0 .1em #000; }
[data-style='terminal'] .c { opacity: 0; }
[data-style='terminal'] .c.on { opacity: 1; }
[data-style='terminal'] .c.cur { opacity: 1; color: transparent; background: #afff00; box-shadow: 0 0 .6em rgba(175,255,0,.7); animation: ly-blink 1s steps(1) infinite; }
[data-style='terminal'] .out { animation: ly-term-out .3s ease both; }
@keyframes ly-blink { 50% { background: transparent; box-shadow: none; } }
@keyframes ly-term-out { to { opacity: 0; transform: translateY(-.6em); color: transparent; text-shadow: 0 0 .25em var(--ink); } }

/* ripple */
[data-style='ripple'] .ly-line { --amp: calc(.04em + var(--bass) * .32em); }
[data-style='ripple'] .c { animation: ly-ripple 1.5s ease-in-out infinite; animation-delay: calc(var(--j) * -95ms); }
[data-style='ripple'] .in { animation: ly-blur-in .7s ease both; }
[data-style='ripple'] .out { animation: ly-blur-out .6s ease both; }
@keyframes ly-ripple { 0%, 100% { transform: translateY(calc(var(--amp) * -1)); } 50% { transform: translateY(var(--amp)); } }
/* "Blurred" text without a blur filter (WebKitGTK paints a filter's box for a frame): the
   letters go clear and only their soft glow shows. */
@keyframes ly-blur-in { from { opacity: 0; color: transparent; text-shadow: 0 0 .3em var(--ink), 0 0 .6em var(--ink); letter-spacing: .25em; } }
@keyframes ly-blur-out { to { opacity: 0; color: transparent; text-shadow: 0 0 .3em var(--ink), 0 0 .6em var(--ink); letter-spacing: .3em; } }

/* kinetic: the words of a line stacked in one spot, shown one at a time */
[data-style='kinetic'] .ly-line { display: grid; place-items: center; font-size: 2.1em; font-weight: 850; letter-spacing: -.03em; text-transform: uppercase; }
[data-style='kinetic'] .ly-line > .w { grid-area: 1 / 1; opacity: 0; }
[data-style='kinetic'] .w.on { animation: ly-kin-in .4s cubic-bezier(.2,1.6,.4,1) both; }
[data-style='kinetic'] .w.on:nth-child(odd) { rotate: -4deg; }
[data-style='kinetic'] .w.on:nth-child(even) { rotate: 3deg; }
[data-style='kinetic'] .w.gone { animation: ly-kin-out .3s ease-in both; }
[data-style='kinetic'] .out { animation: ly-fade-out .2s both; }
@keyframes ly-kin-in { from { opacity: 0; scale: .3; color: transparent; text-shadow: 0 0 .25em var(--ink), 0 0 .5em var(--ink); } to { opacity: 1; } }
@keyframes ly-kin-out { from { opacity: 1; } to { opacity: 0; scale: 1.6; color: transparent; text-shadow: 0 0 .3em var(--ink), 0 0 .6em var(--ink); } }

/* glitch, in the brand's lime and violet */
[data-style='glitch'] .in { animation: ly-glitch .5s steps(1) both; }
[data-style='glitch'] .set.hit { animation: ly-glitch-hit .22s steps(1) both; }
[data-style='glitch'] .out { animation: ly-glitch-out .3s steps(3) both; }
@keyframes ly-glitch {
  0% { opacity: 0; }
  10% { opacity: 1; clip-path: inset(40% 0 42% 0); transform: translateX(-.12em); text-shadow: .08em 0 #afff00, -.08em 0 #8b5cf6; }
  25% { clip-path: inset(8% 0 70% 0); transform: translateX(.09em); text-shadow: -.1em 0 #afff00, .1em 0 #8b5cf6; }
  40% { clip-path: inset(66% 0 6% 0); transform: translateX(-.05em); }
  55% { clip-path: inset(0 0 48% 0); transform: translateX(.04em); text-shadow: .05em 0 #afff00, -.05em 0 #8b5cf6; }
  70% { clip-path: inset(0); transform: none; text-shadow: -.03em 0 #afff00, .03em 0 #8b5cf6; }
}
@keyframes ly-glitch-hit {
  0% { clip-path: inset(30% 0 50% 0); transform: translateX(.1em) skewX(-8deg); text-shadow: .09em 0 #afff00, -.09em 0 #8b5cf6; }
  33% { clip-path: inset(60% 0 12% 0); transform: translateX(-.08em); text-shadow: -.07em 0 #afff00, .07em 0 #8b5cf6; }
  66% { clip-path: inset(0 0 70% 0); transform: translateX(.04em); }
}
@keyframes ly-glitch-out { 50% { clip-path: inset(45% 0 45% 0); transform: scaleX(1.3); } 100% { opacity: 0; clip-path: inset(50% 0 50% 0); } }
`;

let styled = false;

/** A readable light tint of the artwork's most colorful main color. */
export function lyricColor(p: Palette): string {
  const pick = [p.primary, p.accent, p.secondary].map((c) => oklabToOklch(c as Vec3)).sort((a, b) => b[1] - a[1])[0];
  return linearRgbToHex(oklchToLinearRgb([0.86, Math.min(pick[1], 0.16), pick[2]]));
}

/** Where each word starts within a line, as a fraction of it (longer words take longer). */
export function wordStarts(words: string[]): number[] {
  const weights = words.map((w) => w.length + 1);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  return weights.map((w) => {
    const start = acc / total;
    acc += w;
    return start;
  });
}

/** Colors behind the text: `colors` spread evenly from `left` over `width` (CSS pixels). */
export interface Backdrop {
  left: number;
  width: number;
  /** sRGB, 0–255. */
  colors: [number, number, number][];
}

/**
 * The text color for a background: its inverse, made lighter on dark backgrounds and darker on
 * light ones until it reads (a mid grey's inverse is a mid grey).
 */
export function negativeOf([r, g, b]: [number, number, number]): string {
  const luma = (c: number[]) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  let inv = [255 - r, 255 - g, 255 - b];
  const l = luma(inv);
  if (luma([r, g, b]) < 0.5) {
    const k = l >= 0.75 ? 0 : (0.75 - l) / (1 - l);
    inv = inv.map((c) => c + (255 - c) * k);
  } else {
    const k = l <= 0.2 ? 0 : (l - 0.2) / l;
    inv = inv.map((c) => c * (1 - k));
  }
  // Pushed this far, the inverse of a dark, tinted background is nearly white: keep its hue
  // and give it color, in step with how colorful the background is (none for a grey).
  const lab = (c: number[]) => linearRgbToOklab(c.map((v) => srgbToLinear(Math.min(255, Math.max(0, v)) / 255)) as Vec3);
  const bgChroma = oklabToOklch(lab([r, g, b]))[1];
  const [L, C, h] = oklabToOklch(lab(inv));
  const chroma = Math.min(0.16, Math.max(C, bgChroma * 3));
  return linearRgbToHex(oklchToLinearRgb(gamutMapOklch([L, chroma, h])));
}

const rand = (seed: number) => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

interface Built {
  el: HTMLElement;
  words: HTMLElement[];
  chars: HTMLElement[];
  starts: number[];
}

export class LyricsView {
  readonly el: HTMLDivElement;
  private prev: HTMLSpanElement;
  private stage: HTMLDivElement;
  private next: HTMLSpanElement;
  private note: HTMLSpanElement;
  private line: Built | null = null;
  private lyrics: Lyrics | null = null;
  private state: 'off' | 'searching' | 'ready' | 'none' = 'off';
  private index = -2;
  private look: LyricsLook = { style: 'rise', position: 'center', size: 0.05, color: 'cover' };
  private tint = lyricColor(BRAND_PALETTE);
  private notes: LyricsNotes | null = null;
  /** How many words or letters are showing (terminal, kinetic), to touch the page only on change. */
  private shown = -1;
  private beat = 0;
  private lastFrame = 0;
  private vars = '';
  private hitTimer = 0;

  /** The colors behind the text, column by column (negative over other windows). */
  private backdrop: Backdrop | null = null;

  /** `blend`: the page itself draws what's behind the lyrics, so "negative" can blend with it. */
  constructor(
    parent: HTMLElement = document.body,
    private readonly opts: { blend?: boolean } = {},
  ) {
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
    this.prev.className = 'ly-side';
    this.stage = document.createElement('div');
    this.stage.className = 'ly-stage';
    this.next = document.createElement('span');
    this.next.className = 'ly-side';
    this.note = document.createElement('span');
    this.note.className = 'ly-note';
    this.el.append(this.prev, this.stage, this.next, this.note);
    parent.appendChild(this.el);
    this.setLook(this.look);
    this.setOpacity(0);
  }

  setLook(look: LyricsLook) {
    const neg = (l: LyricsLook) => l.color === 'negative';
    const restyled = look.style !== this.look.style || neg(look) !== neg(this.look);
    this.look = look;
    this.el.dataset.style = look.style;
    this.el.dataset.position = look.position;
    this.el.style.fontSize = `${(look.size * 100).toFixed(2)}vh`;
    this.applyColor();
    if (restyled) {
      this.stage.replaceChildren();
      this.line = null;
      this.index = -2;
    }
  }

  setPalette(p: Palette) {
    this.tint = lyricColor(p);
    this.applyColor();
  }

  /** The colors behind the text (from the host), for "negative" over other windows. */
  setBackdrop(b: Backdrop | null) {
    if (!b?.colors.length) return;
    this.backdrop = b;
    this.applyColor();
  }

  private get negativeHere() {
    return this.look.color === 'negative' && !this.opts.blend;
  }

  /** The line before or after: plain text, or letters to color one by one (negative). */
  private setSide(el: HTMLElement, text: string) {
    if (!this.negativeHere) {
      el.textContent = text;
      return;
    }
    el.replaceChildren(
      ...[...text].map((ch) => {
        const c = document.createElement('span');
        c.className = 'c';
        c.textContent = ch;
        return c;
      }),
    );
  }

  /** Each letter on screen takes the negative of the color behind it. */
  private paintNegative() {
    const b = this.backdrop;
    if (!b || !this.negativeHere) return;
    const at = (x: number) => {
      const k = Math.floor(((x - b.left) / Math.max(1, b.width)) * b.colors.length);
      return b.colors[Math.min(b.colors.length - 1, Math.max(0, k))];
    };
    const sides = [...this.prev.children, ...this.next.children] as HTMLElement[];
    for (const c of [...(this.line?.chars ?? []), ...sides]) {
      const r = c.getBoundingClientRect();
      if (r.width) c.style.color = negativeOf(at(r.left + r.width / 2));
    }
  }

  /**
   * Where the text is on the page, to measure what's around it (not under it): the current
   * line's width, and the height of everything shown (side lines included). Null when hidden.
   */
  textBox(): DOMRect | null {
    const line = this.stage.getBoundingClientRect();
    const all = this.el.getBoundingClientRect();
    return line.width > 0 && all.height > 0 ? new DOMRect(line.left, all.top, line.width, all.height) : null;
  }

  private applyColor() {
    const { style } = this.look;
    const color = this.look.color;
    const blend = color === 'negative' && !!this.opts.blend;
    this.el.toggleAttribute('data-blend', blend);
    this.el.toggleAttribute('data-neg', this.negativeHere);
    if (this.negativeHere) {
      // Lines without letter pieces (classic, karaoke) and the side lines take the negative of the average.
      const cols = this.backdrop?.colors ?? [[0, 0, 0]];
      const avg = [0, 1, 2].map((i) => cols.reduce((a, c) => a + c[i], 0) / cols.length) as [number, number, number];
      const ink = negativeOf(avg);
      this.el.style.setProperty('--ink', ink);
      this.el.style.setProperty('--sung', ink);
      this.paintNegative();
      return;
    }
    for (const c of this.line?.chars ?? []) c.style.color = '';
    const colored = color === 'cover' ? this.tint : color === 'black' ? '#0a0a0a' : '#ffffff';
    // Karaoke: the sung part takes the color, the rest stays white (black with black). Elsewhere the line does.
    this.el.style.setProperty('--ink', style === 'karaoke' && color !== 'black' ? '#ffffff' : colored);
    this.el.style.setProperty('--sung', colored);
    this.el.style.setProperty('--shade', color === 'black' ? '255 255 255' : '0 0 0');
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

  /** A line as pieces: a span per word (--i, --k from the end) and per letter (--j), with random offsets for the flying styles. */
  private build(text: string, seed: number): Built {
    const el = document.createElement('div');
    el.className = 'ly-line in';
    const words: HTMLElement[] = [];
    const chars: HTMLElement[] = [];
    // Negative over other windows colors letter by letter, so every style needs the pieces.
    if (!PIECES.has(this.look.style) && !this.negativeHere) {
      el.textContent = text;
      return { el, words, chars, starts: [] };
    }
    const parts = text.split(/\s+/).filter(Boolean);
    let j = 0;
    parts.forEach((word, i) => {
      if (i > 0 && this.look.style !== 'kinetic') {
        // The space is a letter too (terminal types it, scatter flies it).
        const space = document.createElement('span');
        space.className = 'c';
        space.textContent = ' ';
        space.style.setProperty('--j', String(j++));
        chars.push(space);
        el.append(space);
      }
      const w = document.createElement('span');
      w.className = 'w';
      w.style.setProperty('--i', String(i));
      w.style.setProperty('--k', String(parts.length - 1 - i));
      w.style.setProperty('--r', ((rand(seed + i * 7.1) - 0.5) * 40).toFixed(1));
      for (const ch of word) {
        const c = document.createElement('span');
        c.className = 'c';
        c.textContent = ch;
        const s = seed + j * 3.7;
        c.style.setProperty('--j', String(j++));
        c.style.setProperty('--x', `${((rand(s) - 0.5) * 90).toFixed(1)}vw`);
        c.style.setProperty('--y', `${((rand(s + 1.3) - 0.5) * 90).toFixed(1)}vh`);
        c.style.setProperty('--r', ((rand(s + 2.9) - 0.5) * 40).toFixed(1));
        chars.push(c);
        w.append(c);
      }
      words.push(w);
      el.append(w);
    });
    if (this.look.style === 'terminal') {
      // A last cell for the cursor to rest on once the line is typed.
      const end = document.createElement('span');
      end.className = 'c';
      end.textContent = ' ';
      chars.push(end);
      el.append(end);
    }
    return { el, words, chars, starts: wordStarts(parts) };
  }

  /** The current line leaves (its exit animation), the new one comes in. */
  private swap(text: string | null, seed: number) {
    const old = this.line?.el;
    if (old) {
      old.classList.remove('in', 'set', 'hit');
      old.classList.add('out');
      window.setTimeout(() => old.remove(), EXIT_MS);
    }
    this.line = null;
    this.shown = -1;
    if (text === null) return;
    const line = this.build(text, seed);
    this.line = line;
    this.stage.append(line.el);
    this.paintNegative();
    if (this.look.style === 'glitch') {
      // Entrance done: settle, so a beat's glitch doesn't replay the entrance when it ends.
      window.setTimeout(() => line.el.classList.replace('in', 'set'), 520);
    }
  }

  private showNote(text: string) {
    this.swap(null, 0);
    this.prev.hidden = true;
    this.next.hidden = true;
    this.note.hidden = !text;
    this.note.textContent = text;
  }

  /** Call every frame with the song's position (seconds) and, if known, what the music does. */
  update(t: number, pulse?: LyricsPulse) {
    const nowMs = performance.now();
    const dt = Math.min(0.1, (nowMs - (this.lastFrame || nowMs)) / 1000);
    this.lastFrame = nowMs;
    this.react(dt, pulse);

    const lines = this.state === 'ready' ? this.lyrics?.synced : null;
    if (!lines?.length) {
      if (this.index === -3) return;
      this.index = -3;
      const n = this.notes;
      const text =
        !n || this.state === 'off' ? '' : this.state === 'searching' ? n.searching : this.lyrics?.instrumental ? n.instrumental : n.none;
      this.showNote(text);
      return;
    }
    this.note.hidden = true;
    const i = lineAt(lines, t);
    const style = this.look.style;
    const text = (k: number) => (k < 0 || k >= lines.length ? '' : lines[k].text || '♪');
    if (i !== this.index) {
      this.index = i;
      this.swap(i < 0 ? null : text(i), i * 31 + 7);
      // Only classic and karaoke show the lines around the current one.
      this.prev.hidden = style !== 'karaoke' || i < 1;
      this.setSide(this.prev, text(i - 1));
      const upcoming = i < 0 ? text(0) : text(i + 1);
      this.next.hidden = !(style === 'classic' || style === 'karaoke') || !upcoming;
      this.setSide(this.next, upcoming);
      this.paintNegative();
    }
    if (i < 0 || !this.line) return;

    // How far into the line we are (0–1). A line lasts until the next one, but no more than
    // 8 s (a long gap is a pause, not singing), and the words are done a bit before its end.
    const start = lines[i].t;
    const end = Math.min(i + 1 < lines.length ? lines[i + 1].t : start + 5, start + 8);
    const p = Math.min(1, Math.max(0, (t - start) / Math.max(0.3, (end - start) * 0.85)));
    if (style === 'karaoke' && this.line.chars.length) this.sing(p);
    else if (style === 'karaoke') this.el.style.setProperty('--p', p.toFixed(3));
    else if (style === 'terminal') this.type(p);
    else if (style === 'kinetic') this.sayWord(p);
  }

  /** Karaoke built of letters (negative): the ones sung so far at full strength. */
  private sing(p: number) {
    const chars = this.line!.chars;
    const sung = Math.round(p * chars.length);
    if (sung === this.shown) return;
    this.shown = sung;
    chars.forEach((c, k) => c.classList.toggle('sung', k < sung));
  }

  /** Terminal: the letters typed so far, the cursor on the next cell. */
  private type(p: number) {
    const chars = this.line!.chars;
    const typed = Math.min(chars.length - 1, Math.floor(p * (chars.length - 1) + 0.0001) + (p > 0 ? 1 : 0));
    if (typed === this.shown) return;
    this.shown = typed;
    chars.forEach((c, k) => {
      c.classList.toggle('on', k < typed);
      c.classList.toggle('cur', k === typed);
    });
  }

  /** Kinetic: the word being sung, the one before it leaving. */
  private sayWord(p: number) {
    const { words, starts } = this.line!;
    let w = 0;
    while (w + 1 < starts.length && starts[w + 1] <= p) w++;
    if (w === this.shown) return;
    const before = this.shown;
    this.shown = w;
    words.forEach((el, k) => {
      el.classList.toggle('on', k === w);
      el.classList.toggle('gone', k === before);
    });
  }

  /** The beat pulse (decays in about 0.2 s) and the bass, as CSS variables; glitch's beat hits. */
  private react(dt: number, pulse?: LyricsPulse) {
    if (pulse?.onBeat) {
      this.beat = 1;
      if (this.look.style === 'glitch' && this.line?.el.classList.contains('set') && !this.hitTimer) {
        const el = this.line.el;
        el.classList.add('hit');
        this.hitTimer = window.setTimeout(() => {
          el.classList.remove('hit');
          this.hitTimer = 0;
        }, 230);
      }
    } else this.beat *= Math.exp(-dt / 0.18);
    const vars = `${this.beat.toFixed(2)} ${(pulse?.bass ?? 0).toFixed(2)}`;
    if (vars === this.vars) return;
    this.vars = vars;
    this.el.style.setProperty('--beat', this.beat.toFixed(2));
    this.el.style.setProperty('--bass', (pulse?.bass ?? 0).toFixed(2));
  }
}
