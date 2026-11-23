// The page's side of the desktop app (src-tauri). Everything here is loaded on demand, so the
// web build doesn't carry the Tauri API.

import type { PcmAnalyser } from '../audio/pcm';
import type { OverlayOptions } from '../overlay/modes';

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
/** The Android app: the same page in a WebView, with the native parts in gen/android. */
export const isAndroid = isTauri && /Android/i.test(navigator.userAgent);
/** The Linux desktop app (src-tauri): PipeWire, MPRIS, the overlay and the tray. */
export const isDesktop = isTauri && !isAndroid;

/** What the system says is playing (MPRIS), as the Rust side reports it. */
export interface NowPlaying {
  player: string;
  status: 'Playing' | 'Paused' | 'Stopped' | string;
  title: string;
  artist: string;
  /** https:// or file:// URL of the artwork, as the player publishes it. */
  art: string;
  album: string;
  /** Seconds; 0 when the player doesn't say. */
  length: number;
  /** Seconds, when this was reported (it moves on by itself while playing: see TrackClock). */
  position: number;
  /** null: the player has no such control. */
  shuffle: boolean | null;
  loop: 'None' | 'Track' | 'Playlist' | null;
  /** 0–1. */
  volume: number | null;
}

const core = () => import('@tauri-apps/api/core');
const events = () => import('@tauri-apps/api/event');

/** Stream the system's audio (mono f32 PCM at `analyser.sampleRate`) into `analyser`. */
export async function streamSystemAudio(analyser: PcmAnalyser) {
  const { invoke, Channel } = await core();
  const channel = new Channel<ArrayBuffer | number[]>();
  channel.onmessage = (data) => {
    const bytes = data instanceof ArrayBuffer ? data : new Uint8Array(data).buffer;
    analyser.push(new Float32Array(bytes));
  };
  await invoke('audio_subscribe', { onChunk: channel });
}

export async function watchNowPlaying(cb: (n: NowPlaying | null) => void) {
  const { invoke } = await core();
  const { listen } = await events();
  await listen<NowPlaying | null>('now-playing', (e) => cb(e.payload));
  cb(await invoke<NowPlaying | null>('now_playing'));
}

/** Artwork as a blob: URL. The Rust side fetches it, so CORS and file:// paths don't matter. */
export async function artworkUrl(url: string): Promise<string | null> {
  const { invoke } = await core();
  try {
    const bytes = await invoke<ArrayBuffer>('artwork', { url });
    if (!bytes.byteLength) return null;
    return URL.createObjectURL(new Blob([bytes]));
  } catch {
    return null;
  }
}

/** "user@host" of this computer, for the ASCII scene's prompt. */
export async function userHost(): Promise<string | null> {
  const { invoke } = await core();
  return invoke<string>('user_host').catch(() => null);
}

/** Where the system audio comes from: everything that plays, or one app. */
export interface AudioSources {
  /** "all" or "app:<key>". */
  source: string;
  apps: { key: string; label: string; playing: boolean }[];
}

export async function watchAudioSources(cb: (s: AudioSources) => void) {
  const { invoke } = await core();
  const { listen } = await events();
  await listen<AudioSources>('audio-sources', (e) => cb(e.payload));
  cb(await invoke<AudioSources>('audio_sources'));
}

export async function setAudioSource(source: string) {
  const { invoke } = await core();
  await invoke('set_audio_source', { source });
}

export interface DesktopInfo {
  desktop: 'niri' | 'hyprland' | 'sway' | 'kde' | 'gnome' | 'other';
  /** How a shortcut runs the app: the AppImage's path or `ross-visualizer`. */
  command: string;
}

export async function desktopInfo(): Promise<DesktopInfo> {
  const { invoke } = await core();
  return invoke<DesktopInfo>('desktop_info').catch(() => ({ desktop: 'other' as const, command: 'ross-visualizer' }));
}

export async function mediaControl(action: 'play-pause' | 'next' | 'previous') {
  if (isAndroid) {
    window.RossAndroid?.mediaControl(action);
    return;
  }
  const { invoke } = await core();
  await invoke('media_control', { action });
}

/** Seek (seconds), shuffle, loop or volume (0–1) on the player we're showing. */
export async function mediaSet(what: 'position', value: number): Promise<void>;
export async function mediaSet(what: 'volume', value: number): Promise<void>;
export async function mediaSet(what: 'shuffle', value: boolean): Promise<void>;
export async function mediaSet(what: 'loop', value: 'None' | 'Track' | 'Playlist'): Promise<void>;
export async function mediaSet(what: string, value: unknown) {
  if (isAndroid) {
    window.RossAndroid?.mediaSet?.(what, JSON.stringify(value));
    return;
  }
  const { invoke } = await core();
  await invoke('media_set', { what, value });
}

/** Turn the overlay on with a style, or off with null. */
export async function setOverlay(mode: string | null) {
  if (isAndroid) {
    const { android } = await import('../android/native');
    android.setOverlay(mode, androidOverlayOptions());
    return;
  }
  const { invoke } = await core();
  await invoke('set_overlay', { mode });
}

/** In the app the page's Fullscreen API isn't wired to the window: ask the window itself. */
let androidFullscreen = false;

export async function toggleWindowFullscreen(): Promise<boolean> {
  if (isAndroid) {
    // Android: hide the status and navigation bars instead.
    androidFullscreen = !androidFullscreen;
    window.RossAndroid?.setFullscreen(androidFullscreen);
    return androidFullscreen;
  }
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();
  const next = !(await win.isFullscreen());
  await win.setFullscreen(next);
  return next;
}

/** False on sessions without layer-shell (GNOME, X11), where there's no overlay to offer. */
export async function overlaySupported() {
  if (isAndroid) return true;
  const { invoke } = await core();
  return invoke<boolean>('overlay_supported');
}

export async function watchOverlay(cb: (mode: string | null) => void) {
  const { invoke } = await core();
  const { listen } = await events();
  await listen<string | null>('overlay-mode', (e) => cb(e.payload));
  cb(await invoke<string | null>('overlay_mode'));
}

/** Each overlay style's settings, now and whenever they change (from either window). */
export async function watchOverlayOptions(cb: (options: OverlayOptions) => void) {
  const { invoke } = await core();
  const { listen } = await events();
  await listen<OverlayOptions>('overlay-options', (e) => cb(e.payload));
  cb(await invoke<OverlayOptions>('overlay_options'));
}

/**
 * On Android the app keeps every style's settings (OverlayPrefs), since the floating panel
 * changes them too; localStorage is the fallback for app versions without that.
 */
export function androidOverlayOptions(): OverlayOptions {
  try {
    const native = JSON.parse(window.RossAndroid?.state() ?? '{}').overlayOptions;
    if (native && typeof native === 'object' && Object.keys(native).length) return native as OverlayOptions;
  } catch {
    /* fall back */
  }
  try {
    return JSON.parse(localStorage.getItem('rv_overlay_options') || '{}') as OverlayOptions;
  } catch {
    return {};
  }
}

export async function setOverlayOptions(options: OverlayOptions) {
  if (isAndroid) {
    try {
      localStorage.setItem('rv_overlay_options', JSON.stringify(options));
    } catch {
      /* not remembered */
    }
    const { android } = await import('../android/native');
    android.setOverlayOptions(options);
    return;
  }
  const { invoke } = await core();
  await invoke('set_overlay_options', { options });
}

/** The screen's colors behind these overlay rectangles [x, y, w, h], in `columns` columns, or null. */
export async function backdropColors(rects: [number, number, number, number][], columns: number): Promise<[number, number, number][] | null> {
  const { invoke } = await core();
  return invoke<[number, number, number][] | null>('backdrop_colors', { rects, columns }).catch(() => null);
}

/** Stop (or resume) getting audio in this window: the main window while hidden, the overlay while off. */
export async function audioPause(paused: boolean) {
  const { invoke } = await core();
  await invoke('audio_pause', { paused }).catch(() => {});
}

/** Where the overlay window takes the pointer, as [x, y, w, h] rectangles in CSS pixels. */
export async function overlayInput(rects: [number, number, number, number][]) {
  const { invoke } = await core();
  await invoke('overlay_input', { rects: rects.map((r) => r.map(Math.round)) });
}

/** With RV_DEBUG set, pages report to the app's stderr (end-to-end tests read it). */
export function debugLog(msg: string) {
  if (!(window as { __RV_DEBUG__?: boolean }).__RV_DEBUG__) return;
  core().then(({ invoke }) => invoke('debug_log', { msg }).catch(() => {}));
}
