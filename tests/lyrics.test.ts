import { describe, expect, it } from 'vitest';
import { cleanTitle, lineAt, parseLrc } from '../src/lyrics/lrclib';
import { formatTime, TrackClock } from '../src/media/clock';
import { negativeOf, type LyricsView } from '../src/lyrics/view';
import { LyricsDriver } from '../src/lyrics/driver';

describe('parseLrc', () => {
  it('reads timed lines in order', () => {
    const lines = parseLrc('[00:30.64] Like the legend of the phoenix\n[00:35.11] Our ends were beginnings\n[01:02.5]Third');
    expect(lines).toEqual([
      { t: 30.64, text: 'Like the legend of the phoenix' },
      { t: 35.11, text: 'Our ends were beginnings' },
      { t: 62.5, text: 'Third' },
    ]);
  });

  it('spreads a line with several stamps, keeps empty lines and honors the offset', () => {
    const lines = parseLrc('[ar:Someone]\n[offset:+500]\n[00:20.00][00:10.00]Chorus\n[00:15.00]');
    expect(lines.map((l) => [l.t, l.text])).toEqual([
      [9.5, 'Chorus'],
      [14.5, ''],
      [19.5, 'Chorus'],
    ]);
  });
});

describe('lineAt', () => {
  const lines = parseLrc('[00:10.00]a\n[00:20.00]b\n[00:30.00]c');
  it('finds the line being sung', () => {
    expect(lineAt(lines, 5)).toBe(-1);
    expect(lineAt(lines, 10)).toBe(0);
    expect(lineAt(lines, 29.9)).toBe(1);
    expect(lineAt(lines, 300)).toBe(2);
    expect(lineAt([], 3)).toBe(-1);
  });
});

describe('cleanTitle', () => {
  it('drops what stores add to titles', () => {
    expect(cleanTitle('Here Comes the Sun - Remastered 2009')).toBe('Here Comes the Sun');
    expect(cleanTitle('Song (feat. Someone Else)')).toBe('Song');
    expect(cleanTitle('Song [Live at Wembley]')).toBe('Song');
    expect(cleanTitle('Song - Radio Edit')).toBe('Song');
    expect(cleanTitle('Querido Primo')).toBe('Querido Primo');
    // A dash that's part of the name stays.
    expect(cleanTitle('Love - Hate')).toBe('Love - Hate');
  });
});

describe('TrackClock', () => {
  it('stays put while paused and never passes the end', () => {
    const c = new TrackClock();
    c.set(42, 50, false);
    expect(c.now()).toBe(42);
    c.set(60, 50, true);
    expect(c.now()).toBe(50);
  });

  it('formats times like players do', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(61.9)).toBe('1:01');
    expect(formatTime(3723)).toBe('1:02:03');
  });
});

describe('negativeOf', () => {
  const luma = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  };
  it('inverts, and always reads', () => {
    expect(negativeOf([0, 0, 0])).toBe('#ffffff');
    expect(negativeOf([255, 255, 255])).toBe('#000000');
    // Dark red behind: a light cyan.
    const cyan = negativeOf([120, 10, 10]);
    expect(luma(cyan)).toBeGreaterThanOrEqual(0.74);
    expect(parseInt(cyan.slice(1, 3), 16)).toBeLessThan(parseInt(cyan.slice(3, 5), 16));
    // Mid grey's inverse is mid grey: pushed apart.
    expect(Math.abs(luma(negativeOf([128, 128, 128])) - 0.5)).toBeGreaterThan(0.2);
    expect(luma(negativeOf([200, 200, 200]))).toBeLessThanOrEqual(0.21);
  });
});

describe('LyricsDriver', () => {
  it('shows the same song again after turning lyrics off and on', async () => {
    const calls: string[] = [];
    const view = { setLyrics: (_l: unknown, state: string) => calls.push(state), update: () => {} };
    const lrc = { syncedLyrics: '[00:01.00]hello', plainLyrics: 'hello', instrumental: false, duration: 100 };
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify(lrc), { status: 200 })) as typeof fetch;
    try {
      const driver = new LyricsDriver(view as unknown as LyricsView);
      driver.setEnabled(true);
      driver.setTrack({ title: 'Off and on', artist: 'Test', duration: 100 });
      await new Promise((r) => setTimeout(r, 0));
      expect(calls.at(-1)).toBe('ready');
      driver.setEnabled(false);
      expect(calls.at(-1)).toBe('off');
      driver.setEnabled(true);
      await new Promise((r) => setTimeout(r, 0));
      expect(calls.at(-1)).toBe('ready');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('TrackClock while playing', () => {
  it('ignores small steps back but takes seeks', async () => {
    const c = new TrackClock();
    c.set(10, 100, true);
    await new Promise((r) => setTimeout(r, 120));
    const before = c.now();
    c.set(10.05, 100, true);
    expect(c.now()).toBeGreaterThanOrEqual(before);
    c.set(3, 100, true);
    expect(c.now()).toBeLessThan(3.1);
  });
});
