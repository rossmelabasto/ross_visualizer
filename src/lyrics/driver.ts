// Ties a song and its position to a LyricsView: looks the lyrics up when the song changes (only
// while lyrics are wanted, so nothing is sent to LRCLIB otherwise) and moves the lines along.

import { TrackClock } from '../media/clock';
import { findLyrics, type Lyrics, type LyricsQuery } from './lrclib';
import type { LyricsPulse, LyricsView } from './view';

export class LyricsDriver {
  readonly clock = new TrackClock();
  private query: LyricsQuery | null = null;
  private key = '';
  private loadedKey = '';
  /** What was found for loadedKey, to show again when lyrics are turned back on. */
  private found: Lyrics | null = null;
  private on = false;
  /** Bumped on every change, so a slow answer for an old song is dropped. */
  private token = 0;

  constructor(private readonly view: LyricsView) {}

  get enabled() {
    return this.on;
  }

  setEnabled(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    if (on) this.load();
    else this.view.setLyrics(null, 'off');
  }

  /** The song that's on (null: none). Durations help LRCLIB pick the right version. */
  setTrack(q: LyricsQuery | null) {
    const key = q ? `${q.artist}\u0000${q.title}` : '';
    if (q && key === this.key) {
      // Same song: keep what we found, but a length learned later helps a retry.
      if (!this.query?.duration && q.duration) this.query = q;
      return;
    }
    this.key = key;
    this.query = q;
    this.loadedKey = '';
    if (this.on) this.load();
  }

  private async load() {
    const q = this.query;
    const key = this.key;
    if (!q || !q.title.trim()) {
      this.view.setLyrics(null, 'off');
      return;
    }
    if (key === this.loadedKey) {
      // Turned off and on again on the same song: show what was found (setEnabled(false) cleared it).
      this.view.setLyrics(this.found, this.found?.synced?.length ? 'ready' : 'none');
      return;
    }
    const token = ++this.token;
    this.view.setLyrics(null, 'searching');
    try {
      const lyrics = await findLyrics(q);
      if (token !== this.token) return;
      this.loadedKey = key;
      this.found = lyrics;
      this.view.setLyrics(lyrics, lyrics?.synced?.length ? 'ready' : 'none');
    } catch {
      if (token !== this.token) return;
      // Offline or LRCLIB down: say nothing; the next song (or turning lyrics on again) retries.
      this.view.setLyrics(null, 'off');
    }
  }

  /** Every frame, with what the music is doing (for the styles that move with it). */
  frame(pulse?: LyricsPulse) {
    if (this.on) this.view.update(this.clock.now(), pulse);
  }
}
