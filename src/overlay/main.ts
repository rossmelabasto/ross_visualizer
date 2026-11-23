import { AudioEngine } from '../audio/engine';
import { emptyFeatures, idleFeatures, type AudioFeatures } from '../audio/features';
import { PcmAnalyser } from '../audio/pcm';
import {
  artworkUrl,
  backdropColors,
  audioPause,
  debugLog,
  isDesktop,
  overlayInput,
  streamSystemAudio,
  watchNowPlaying,
  watchOverlay,
  watchOverlayOptions,
  type NowPlaying,
} from '../desktop/bridge';
import type { Scene } from '../gl/renderer';
import { Stage } from '../stage';
import { android, feedAudio, onAndroid } from '../android/native';
import { isLyricMode, isOverlayMode, optionOf, OVERLAY_MODES, OVERLAY_OPTIONS, type OverlayMode, type OverlayOptions } from './modes';
import { LyricsDriver } from '../lyrics/driver';
import { overlayFps } from '../ui/overlayControls';
import { LyricsView, type LyricsLook, type LyricStyle, type LyricsPosition } from '../lyrics/view';
import { createOverlayScenes, OVERLAY_BLOOM, SHOWN_IN_SILENCE } from './scenes';

// The desktop overlay: a transparent, click-through layer above every window (src-tauri sets
// that up). Same audio and palette as the main window, but only the edge styles in ./scenes,
// and the lyrics styles, which draw the song's lines as text (src/lyrics) over an optional
// effect (Halo, Wave).

const TRANSITION = 0.8;
/** After this long without sound the overlay fades away, and stops drawing once it's gone. */
const QUIET_AFTER = 5;
/**
 * How long the bubble stays faded out after the mouse touches it. While faded the window
 * can't see the mouse (the clicks go through), so this is short: if the mouse is still there
 * and moves, it fades out again.
 */
const PEEK_SECONDS = 1.4;

class OverlayApp {
  private readonly stage: Stage;
  private readonly engine = new AudioEngine();
  private readonly scenes = createOverlayScenes();
  private mode: OverlayMode;
  private prev: OverlayMode | null = null;
  private switchedAt = 0;
  private readonly idle = emptyFeatures();
  private analysis: AudioFeatures | null = null;
  private beatLatch = false;
  private lastAnalysis = performance.now() / 1000;
  private last = performance.now() / 1000;
  private lastSound = -Infinity;
  private fade = 0;
  private blank = false;
  private title = '';
  private artKey: string | null = null;
  private artBlob: string | null = null;
  private options: OverlayOptions = {};
  private music = 0;
  /** The pointer area last sent to the window, to avoid resending it every frame. */
  private inputKey = '';
  private readonly lyricsView = new LyricsView();
  private readonly lyrics = new LyricsDriver(this.lyricsView);
  private lyricsFade = 0;
  private measuring = false;
  /** Preview only: ?fps= overrides the setting. */
  private readonly fpsParam = Number(new URLSearchParams(location.search).get('fps')) || 0;
  /** Off (the window is hidden, not closed): no audio, no drawing. */
  private paused = false;

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas, true);
    this.stage.onPalette = (p) => this.lyricsView.setPalette(p);
    for (const s of Object.values(this.scenes)) s.init(this.stage.renderer);
    const params = new URLSearchParams(location.search);
    const asked = params.get('mode');
    this.mode = isOverlayMode(asked) ? asked : 'halo';
    // Preview only: any other parameter is a setting of that style (?mode=orbit&position=center),
    // ?art=<url> paints with that artwork, and ?title=&artist=&length=&t= plays a song's lyrics.
    const notOptions = new Set(['mode', 'art', 'title', 'artist', 'length', 't']);
    for (const [k, v] of params) if (!notOptions.has(k)) (this.options[this.mode] ??= {})[k] = Number.isNaN(Number(v)) ? v : Number(v);
    this.applyLyrics();
    this.onResize();
    window.addEventListener('resize', () => this.onResize());
    // The window only takes the pointer over Orbit's bubble: touching it fades the bubble away
    // and lets the clicks through for a few seconds.
    window.addEventListener('pointermove', () => this.peek());
    if (isDesktop) this.start();
    else if (params.get('android') === '1' && window.RossAndroid) this.startAndroid();
    else this.preview();
    window.setInterval(() => this.analyze(), 1000 / 60);
    if (isDesktop) window.setInterval(() => this.measureBackdrop(), 350);
    requestAnimationFrame((t) => this.loop(t));
  }

  private async start() {
    const analyser = new PcmAnalyser(48000);
    this.engine.useNative(analyser);
    this.stage.setCover(null, 3);
    await streamSystemAudio(analyser);
    await watchNowPlaying((n) => this.onTrack(n));
    await watchOverlayOptions((o) => {
      this.options = o;
      this.applyLyrics();
      this.updateInput();
      this.report();
    });
    let first = true;
    await watchOverlay((m) => {
      this.setPaused(!isOverlayMode(m));
      if (!isOverlayMode(m)) return;
      // The style the overlay was opened with: no cross-fade from the default.
      this.setMode(m, !first);
      first = false;
    });
  }

  /** In Android's overlay window (OverlayService): the service sends audio, song and style. */
  private startAndroid() {
    // For tests over the WebView's devtools (window.__overlay), as in the browser preview.
    (window as unknown as { __overlay: unknown }).__overlay = this;
    this.stage.setCover(null, 3);
    // Android draws this window at most 80 % opaque so touches go through: make up for it.
    this.stage.renderer.canvas.style.filter = 'brightness(1.3) saturate(1.2)';
    let first = true;
    onAndroid('audio', (a) => {
      if (!a.ok) return;
      const analyser = new PcmAnalyser(a.rate ?? 44100, 1024);
      this.engine.useNative(analyser);
      feedAudio((samples) => analyser.push(samples));
    });
    onAndroid('media', (m) => {
      this.title = m?.title ? `${m.title}${m.artist ? ` - ${m.artist}` : ''}` : '';
      this.lyrics.setTrack(m?.title ? { title: m.title, artist: m.artist, album: m.album, duration: m.length } : null);
      this.lyrics.clock.set(m?.position ?? 0, m?.length ?? 0, m?.status === 'Playing');
      if (!m?.title) {
        if (this.artKey !== null) this.stage.setCover(null, 3);
        this.artKey = null;
        return;
      }
      if (m.art !== undefined && m.artKey !== this.artKey) {
        this.artKey = m.artKey;
        this.stage.setCover(m.art || null, this.title.length);
      }
    });
    onAndroid('overlay', (o) => {
      this.options = o.options as OverlayOptions;
      this.applyLyrics();
      if (isOverlayMode(o.mode)) this.setMode(o.mode, !first);
      first = false;
    });
    android.ready();
  }

  private setMode(m: OverlayMode, fade = true) {
    if (m === this.mode) return;
    this.prev = fade ? this.mode : null;
    this.mode = m;
    this.switchedAt = performance.now() / 1000;
    if (!this.paused) this.applyLyrics();
    this.updateInput();
    this.report();
  }

  /** Turned off, the overlay is only hidden: stop taking audio and drawing until it's back. */
  private setPaused(paused: boolean) {
    if (paused === this.paused) return;
    this.paused = paused;
    audioPause(paused);
    this.lyrics.setEnabled(!paused && isLyricMode(this.mode));
    if (paused) {
      this.lyricsView.setOpacity(0);
      this.lyricsFade = 0;
      this.fade = 0;
    }
  }

  /** The lyrics styles: look them up only while one is on, laid out as its settings say. */
  private applyLyrics() {
    const m = this.mode;
    this.lyrics.setEnabled(isLyricMode(m));
    if (!isLyricMode(m)) return;
    this.lyricsView.setLook({
      style: optionOf(this.options, m, 'style') as LyricStyle,
      position: optionOf(this.options, m, 'position') as LyricsPosition,
      size: optionOf(this.options, m, 'size') as number,
      color: optionOf(this.options, m, 'color') as LyricsLook['color'],
    });
  }

  /**
   * "Negative" lyrics over other windows: the screen's colors in two thin strips just above and
   * below the text (not under it: that would measure the text itself), column by column, so
   * each letter can take the inverse of what's behind it.
   */
  private measureBackdrop() {
    if (this.measuring || !isLyricMode(this.mode) || this.lyricsFade < 0.01) return;
    if (optionOf(this.options, this.mode, 'color') !== 'negative') return;
    const box = this.lyricsView.textBox();
    if (!box) return;
    const font = parseFloat(getComputedStyle(this.lyricsView.el).fontSize) || 32;
    const strip = Math.max(6, font * 0.35);
    const x = Math.max(0, box.left);
    const w = Math.min(window.innerWidth, box.right) - x;
    const above = Math.min(strip, box.top);
    const below = Math.min(strip, window.innerHeight - box.bottom);
    const rects: [number, number, number, number][] = [
      [x, box.top - above, w, above],
      [x, box.bottom, w, below],
    ];
    this.measuring = true;
    backdropColors(rects, 48)
      .then((colors) => {
        if (colors) this.lyricsView.setBackdrop({ left: x, width: w, colors });
      })
      .finally(() => (this.measuring = false));
  }

  /** The WebGL style to draw: a lyrics style draws its chosen effect behind the text, or nothing. */
  private glMode(m: OverlayMode): OverlayMode {
    if (!isLyricMode(m)) return m;
    const effect = optionOf(this.options, m, 'effect');
    return isOverlayMode(effect) ? effect : m;
  }

  /** What the current style is really drawing with (RV_DEBUG only). */
  private report() {
    const keys = OVERLAY_OPTIONS[this.mode]?.map((o) => `${o.key}=${optionOf(this.options, this.mode, o.key)}`) ?? [];
    debugLog(`drawing ${this.mode} ${keys.join(' ')}`);
  }

  private peek() {
    if (this.glMode(this.mode) !== 'orbit' || this.scenes.orbit.peeking) return;
    this.scenes.orbit.peek(performance.now() / 1000, PEEK_SECONDS);
    this.updateInput();
    window.setTimeout(() => this.updateInput(), PEEK_SECONDS * 1000 + 50);
  }

  /** Take the pointer over Orbit's bubble (while it's on screen), nowhere otherwise. */
  private updateInput() {
    if (!isDesktop) return;
    let rects: [number, number, number, number][] = [];
    // Orbit, alone or behind the lyrics.
    if (this.glMode(this.mode) === 'orbit' && !this.scenes.orbit.peeking && !this.blank) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.scenes.orbit.ctx.options = this.options;
      const { x, y, R } = this.scenes.orbit.bubble(w, h);
      // The circle as horizontal strips (the page's y runs down, the shader's up).
      const strips = 10;
      for (let i = 0; i < strips; i++) {
        const dy = ((i + 0.5) / strips) * 2 - 1;
        const half = R * Math.sqrt(1 - dy * dy);
        rects.push([x - half, h - y + (i / strips) * 2 * R - R, half * 2, (2 * R) / strips + 1]);
      }
    }
    const key = JSON.stringify(rects);
    if (key === this.inputKey) return;
    this.inputKey = key;
    overlayInput(rects).catch(() => {});
  }

  /**
   * Opened in a plain browser (development): play the demo synth over a stand-in desktop,
   * and let 1–7 switch styles.
   */
  private preview() {
    // For tests in a browser: reach the overlay from the page (window.__overlay).
    (window as unknown as { __overlay: unknown }).__overlay = this;
    document.body.style.background = 'linear-gradient(135deg, #1d2129, #2a2f3a)';
    const q = new URLSearchParams(location.search);
    const art = q.get('art');
    if (art) this.stage.setCover(art);
    const title = q.get('title');
    if (title) {
      const length = Number(q.get('length')) || 0;
      this.lyrics.setTrack({ title, artist: q.get('artist') ?? '', duration: length });
      this.lyrics.clock.set(Number(q.get('t')) || 0, length, true);
    }
    const start = () => this.engine.useDemo().catch(() => {});
    start();
    window.addEventListener('pointerdown', start, { once: true });
    window.addEventListener('keydown', (e) => {
      const m = OVERLAY_MODES[Number(e.key) - 1];
      if (m) this.setMode(m);
    });
  }

  private async onTrack(n: NowPlaying | null) {
    this.title = n?.title ? `${n.title}${n.artist ? ` - ${n.artist}` : ''}` : '';
    this.lyrics.setTrack(n?.title ? { title: n.title, artist: n.artist, album: n.album, duration: n.length } : null);
    this.lyrics.clock.set(n?.position ?? 0, n?.length ?? 0, n?.status === 'Playing');
    const key = n?.title ? n.art || this.title : null;
    if (key === this.artKey) return;
    this.artKey = key;
    const art = n?.art ? await artworkUrl(n.art) : null;
    if (key !== this.artKey) return;
    if (this.artBlob) URL.revokeObjectURL(this.artBlob);
    this.artBlob = art;
    this.stage.setCover(art, this.title.length);
  }

  private onResize() {
    // A glow along the edges doesn't need the full HiDPI resolution; the GPU is for the apps below.
    this.stage.renderer.resize(window.innerWidth, window.innerHeight, 1);
    this.updateInput();
  }

  private analyze() {
    if (this.paused) return;
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0.001, now - this.lastAnalysis));
    this.lastAnalysis = now;
    this.analysis = this.engine.frame(dt, now);
    if (this.analysis?.onBeat) this.beatLatch = true;
  }

  private loop(ts: number) {
    requestAnimationFrame((t) => this.loop(t));
    if (this.paused) return;
    const now = ts / 1000;
    // The frame rate setting (30 by default): every frame is a full-screen transparent surface
    // the compositor has to blend, and at 30 the overlay costs about a third less.
    const fps = this.fpsParam || overlayFps(this.options);
    if (now - this.last < 1 / fps - 0.004) return;
    const dt = Math.min(0.1, Math.max(0.001, now - this.last));
    this.last = now;

    let f = this.analysis;
    if (f && !f.silent) {
      this.lastSound = now;
      f.onBeat = this.beatLatch;
      this.beatLatch = false;
    } else f = idleFeatures(this.idle, now);

    // Lyrics: shown while the song plays and there are lines for it, whatever the sound does.
    const lyricsWanted = isLyricMode(this.mode) && this.lyrics.clock.playing && this.lyricsView.hasContent ? 1 : 0;
    this.lyricsFade += (lyricsWanted - this.lyricsFade) * (1 - Math.exp(-dt / (lyricsWanted ? 0.25 : 0.8)));
    this.lyrics.frame(f && !f.silent ? { bass: f.bass, onBeat: f.onBeat } : undefined);
    this.lyricsView.setOpacity(this.lyricsFade);

    const playing = now - this.lastSound < 1.5 ? 1 : 0;
    this.music += (playing - this.music) * (1 - Math.exp(-dt / 1.0));
    const gl = this.glMode(this.mode);
    const drawsNothing = gl === this.mode && isLyricMode(gl) && !this.prev;
    const want = !drawsNothing && (SHOWN_IN_SILENCE.has(gl) || now - this.lastSound < QUIET_AFTER) ? 1 : 0;
    this.fade += (want - this.fade) * (1 - Math.exp(-dt / (want ? 0.4 : 1.2)));
    if (this.fade < 0.003 && !want) {
      // Nothing to show: clear once and let the GPU rest until the music comes back.
      if (!this.blank) {
        const gl = this.stage.renderer.gl;
        this.stage.renderer.bindTarget(null);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.blank = true;
        this.updateInput();
      }
      return;
    }
    if (this.blank) {
      this.blank = false;
      this.updateInput();
    }
    for (const s of Object.values(this.scenes)) s.ctx = { options: this.options, music: this.music };

    const frame = this.stage.step(f, now, dt, this.title, 1);
    const scene: Scene = this.scenes[gl];
    let prev = null;
    if (this.prev) {
      const p = (now - this.switchedAt) / TRANSITION;
      const from = this.glMode(this.prev);
      if (p >= 1 || from === gl) this.prev = null;
      else prev = { scene: this.scenes[from], mix: 1 - p * p * (3 - 2 * p), bloom: OVERLAY_BLOOM[from] };
    }
    this.stage.draw(frame, scene, OVERLAY_BLOOM[gl], prev, this.fade);
  }
}

new OverlayApp(document.getElementById('gl') as HTMLCanvasElement);
