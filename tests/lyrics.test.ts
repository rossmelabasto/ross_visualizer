import { describe, expect, it } from 'vitest';
import { cleanTitle, lineAt, parseLrc } from '../src/lyrics/lrclib';
import { formatTime, TrackClock } from '../src/media/clock';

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
