// Synced lyrics from LRCLIB (lrclib.net): a free, open database of lyrics timed line by line,
// with no key and CORS open to any page. Asked only when lyrics are on screen; each song is
// asked once and remembered (in memory, and the last few in localStorage).

export interface LyricLine {
  /** Seconds into the song. */
  t: number;
  text: string;
}

export interface Lyrics {
  /** Timed lines, or null when LRCLIB only has the plain text. */
  synced: LyricLine[] | null;
  plain: string | null;
  instrumental: boolean;
}

export interface LyricsQuery {
  title: string;
  artist: string;
  album?: string;
  /** Seconds; helps LRCLIB tell versions of a song apart. */
  duration?: number;
}

const API = 'https://lrclib.net/api';
const CLIENT = 'ross_visualizer (https://github.com/rossmelabasto/ross_visualizer)';
const STORE = 'rv_lyrics';
const KEEP = 40;

/** `[mm:ss.xx] text` lines (several stamps per line allowed; `[offset:±ms]` honored). */
export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  let offset = 0;
  for (const raw of lrc.split(/\r?\n/)) {
    const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i);
    if (off) {
      offset = Number(off[1]) / 1000;
      continue;
    }
    const stamps = [...raw.matchAll(/\[(\d+):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const s of stamps) out.push({ t: Math.max(0, Number(s[1]) * 60 + Number(s[2].replace(':', '.')) - offset), text });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** The line being sung at `t` (-1 before the first). */
export function lineAt(lines: LyricLine[], t: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Titles as stores dress them up: "Song - Remastered 2011", "Song (feat. X)", "Song [Live]". */
export function cleanTitle(title: string): string {
  return title
    .replace(/\s*[([](?:feat\.?|ft\.?|with|prod\.?)\s[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+.*\b(?:remaster(?:ed)?|live|version|edit|mix|mono|stereo|acoustic|demo)\b.*$/i, '')
    .replace(/\s*[([][^)\]]*\b(?:remaster(?:ed)?|live|version|edit|mono|stereo)\b[^)\]]*[)\]]/gi, '')
    .trim();
}

/** "Artist, Other" or "Artist & Other" → the first artist. */
const mainArtist = (artist: string) => artist.split(/\s*(?:,|&| feat\.? | ft\.? | x )\s*/i)[0].trim();

interface Raw {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  instrumental?: boolean;
  duration?: number;
}

const toLyrics = (r: Raw): Lyrics => ({
  synced: r.syncedLyrics ? parseLrc(r.syncedLyrics) : null,
  plain: r.plainLyrics ?? null,
  instrumental: !!r.instrumental,
});

const memory = new Map<string, Lyrics | null>();
const pending = new Map<string, Promise<Lyrics | null>>();

const keyOf = (q: LyricsQuery) => `${q.artist}\u0000${q.title}\u0000${Math.round(q.duration ?? 0)}`.toLowerCase();

function stored(): Record<string, Lyrics> {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '{}');
  } catch {
    return {};
  }
}

function remember(key: string, lyrics: Lyrics) {
  try {
    const all = stored();
    delete all[key];
    all[key] = lyrics;
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete all[k];
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    /* full or blocked: memory only */
  }
}

async function get(path: string, params: Record<string, string>): Promise<unknown> {
  const url = `${API}/${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { headers: { 'Lrclib-Client': CLIENT } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB ${res.status}`);
  return res.json();
}

async function lookup(q: LyricsQuery): Promise<Lyrics | null> {
  const title = q.title.trim();
  const artist = q.artist.trim();
  // 1. The exact song (LRCLIB matches the length within a couple of seconds).
  if (q.duration && q.duration > 0) {
    const exact: Record<string, string> = { track_name: title, artist_name: artist, duration: String(Math.round(q.duration)) };
    if (q.album) exact.album_name = q.album;
    const hit = (await get('get', exact)) as Raw | null;
    if (hit && (hit.syncedLyrics || hit.instrumental)) return toLyrics(hit);
  }
  // 2. A search, with the title cleaned up: the closest length with timed lines wins.
  const found = ((await get('search', { track_name: cleanTitle(title) || title, artist_name: mainArtist(artist) })) as Raw[] | null) ?? [];
  if (!found.length) return null;
  const off = (r: Raw) => (q.duration && r.duration ? Math.abs(r.duration - q.duration) : 0);
  const synced = found.filter((r) => r.syncedLyrics).sort((a, b) => off(a) - off(b));
  // The same length (within 8 s) is the same recording. Failing that, another version of the
  // song (a radio edit, the album cut) within 15 %: its lines may drift a little, but it's
  // better than nothing.
  const near = Math.max(8, (q.duration ?? 0) * 0.15);
  const best =
    synced.find((r) => off(r) < 8) ??
    found.find((r) => off(r) < 8) ??
    synced.find((r) => off(r) < near) ??
    (q.duration ? null : found[0]);
  return best ? toLyrics(best) : null;
}

/** The song's lyrics, or null when LRCLIB doesn't have them. Network errors are thrown (and not remembered). */
export async function findLyrics(q: LyricsQuery): Promise<Lyrics | null> {
  if (!q.title.trim()) return null;
  const key = keyOf(q);
  if (memory.has(key)) return memory.get(key)!;
  const saved = stored()[key];
  if (saved) {
    memory.set(key, saved);
    return saved;
  }
  let p = pending.get(key);
  if (!p) {
    p = lookup(q).then((l) => {
      memory.set(key, l);
      if (l) remember(key, l);
      return l;
    });
    pending.set(key, p);
    p.finally(() => pending.delete(key)).catch(() => {});
  }
  return p;
}
