// Where the song is right now. Players report their position only now and then (on play, pause,
// seek, or the desktop app's periodic check); in between it moves on by itself while playing.

export class TrackClock {
  private position = 0;
  private at = 0;
  playing = false;
  /** Seconds; 0 when unknown. */
  length = 0;

  /** A fresh report from the player. */
  set(position: number, length: number, playing: boolean) {
    this.position = Math.max(0, position || 0);
    this.length = Math.max(0, length || 0);
    this.playing = playing;
    this.at = performance.now() / 1000;
  }

  /** Seconds into the song, now. */
  now(): number {
    const p = this.position + (this.playing ? performance.now() / 1000 - this.at : 0);
    return this.length > 0 ? Math.min(p, this.length) : p;
  }
}

/** 3:07, or 1:02:03 past an hour. */
export function formatTime(s: number): string {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
