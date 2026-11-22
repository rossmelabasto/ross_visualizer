#!/usr/bin/env python3
"""A silent MPRIS player, to try the app's media features without playing music.

    scripts/dev/fake-player.py [--name rvtest] [--no-extras]

It shows up to playerctl (and the app) as `<name>`, with real songs' titles and lengths, a
position that moves while "playing", and every control the app uses: play/pause, previous,
next, seek, shuffle, loop and volume. --no-extras leaves out shuffle, loop and volume, like
players that don't offer them (Spotify, browsers). Nothing is played: pair it with any audio.
"""
import argparse
import time

import gi

gi.require_version('Gio', '2.0')
from gi.repository import Gio, GLib  # noqa: E402

TRACKS = [
    ('Get Lucky', 'Daft Punk', 'Random Access Memories', 248),
    ('Blinding Lights', 'The Weeknd', 'After Hours', 200),
    ('Querido Primo', 'José Madero', 'Psalmos', 233),
]

XML = """
<node>
  <interface name="org.mpris.MediaPlayer2">
    <method name="Raise"/><method name="Quit"/>
    <property name="CanQuit" type="b" access="read"/>
    <property name="CanRaise" type="b" access="read"/>
    <property name="HasTrackList" type="b" access="read"/>
    <property name="Identity" type="s" access="read"/>
    <property name="SupportedUriSchemes" type="as" access="read"/>
    <property name="SupportedMimeTypes" type="as" access="read"/>
  </interface>
  <interface name="org.mpris.MediaPlayer2.Player">
    <method name="Next"/><method name="Previous"/><method name="Pause"/>
    <method name="PlayPause"/><method name="Stop"/><method name="Play"/>
    <method name="Seek"><arg direction="in" type="x" name="Offset"/></method>
    <method name="SetPosition"><arg direction="in" type="o" name="TrackId"/><arg direction="in" type="x" name="Position"/></method>
    <method name="OpenUri"><arg direction="in" type="s" name="Uri"/></method>
    <signal name="Seeked"><arg type="x" name="Position"/></signal>
    <property name="PlaybackStatus" type="s" access="read"/>
    %EXTRAS%
    <property name="Rate" type="d" access="readwrite"/>
    <property name="Metadata" type="a{sv}" access="read"/>
    <property name="Position" type="x" access="read"/>
    <property name="MinimumRate" type="d" access="read"/>
    <property name="MaximumRate" type="d" access="read"/>
    <property name="CanGoNext" type="b" access="read"/>
    <property name="CanGoPrevious" type="b" access="read"/>
    <property name="CanPlay" type="b" access="read"/>
    <property name="CanPause" type="b" access="read"/>
    <property name="CanSeek" type="b" access="read"/>
    <property name="CanControl" type="b" access="read"/>
  </interface>
</node>
"""
EXTRAS = """
    <property name="LoopStatus" type="s" access="readwrite"/>
    <property name="Shuffle" type="b" access="readwrite"/>
    <property name="Volume" type="d" access="readwrite"/>
"""
PATH = '/org/mpris/MediaPlayer2'
PLAYER = 'org.mpris.MediaPlayer2.Player'


class Player:
    def __init__(self, name, extras):
        self.name = name
        self.extras = extras
        self.track = 0
        self.playing = True
        self.base = 0.0  # position (s) at self.since
        self.since = time.monotonic()
        self.loop = 'None'
        self.shuffle = False
        self.volume = 0.8
        self.conn = None

    # Position ---------------------------------------------------------------------------
    def position(self):
        p = self.base + (time.monotonic() - self.since if self.playing else 0)
        return min(p, TRACKS[self.track][3])

    def set_position(self, s):
        self.base = max(0.0, min(s, TRACKS[self.track][3]))
        self.since = time.monotonic()

    def tick(self):
        # At the end of a track, go on like a player would.
        if self.playing and self.position() >= TRACKS[self.track][3]:
            if self.loop == 'Track':
                self.set_position(0)
                self.seeked()
            else:
                self.change(1)
        return True

    # State ------------------------------------------------------------------------------
    def metadata(self):
        title, artist, album, length = TRACKS[self.track]
        return {
            'mpris:trackid': GLib.Variant('o', f'/rv/track/{self.track}'),
            'mpris:length': GLib.Variant('x', length * 1_000_000),
            'xesam:title': GLib.Variant('s', title),
            'xesam:artist': GLib.Variant('as', [artist]),
            'xesam:album': GLib.Variant('s', album),
        }

    def prop(self, name):
        values = {
            'CanQuit': ('b', False), 'CanRaise': ('b', False), 'HasTrackList': ('b', False),
            'Identity': ('s', f'Fake player ({self.name})'),
            'SupportedUriSchemes': ('as', []), 'SupportedMimeTypes': ('as', []),
            'PlaybackStatus': ('s', 'Playing' if self.playing else 'Paused'),
            'LoopStatus': ('s', self.loop), 'Shuffle': ('b', self.shuffle), 'Volume': ('d', self.volume),
            'Rate': ('d', 1.0), 'MinimumRate': ('d', 1.0), 'MaximumRate': ('d', 1.0),
            'Metadata': ('a{sv}', self.metadata()),
            'Position': ('x', int(self.position() * 1_000_000)),
            'CanGoNext': ('b', True), 'CanGoPrevious': ('b', True), 'CanPlay': ('b', True),
            'CanPause': ('b', True), 'CanSeek': ('b', True), 'CanControl': ('b', True),
        }
        t, v = values[name]
        return GLib.Variant(t, v)

    def changed(self, *names):
        props = {n: self.prop(n) for n in names}
        self.conn.emit_signal(None, PATH, 'org.freedesktop.DBus.Properties', 'PropertiesChanged',
                              GLib.Variant('(sa{sv}as)', (PLAYER, props, [])))

    def seeked(self):
        self.conn.emit_signal(None, PATH, PLAYER, 'Seeked', GLib.Variant('(x)', (int(self.position() * 1_000_000),)))

    def change(self, step):
        self.track = (self.track + step) % len(TRACKS)
        self.set_position(0)
        self.changed('Metadata', 'PlaybackStatus')
        print(f'track: {TRACKS[self.track][0]}', flush=True)

    def set_playing(self, on):
        self.set_position(self.position())
        self.playing = on
        self.changed('PlaybackStatus')
        print(f'status: {"Playing" if on else "Paused"}', flush=True)

    # D-Bus ------------------------------------------------------------------------------
    def call(self, conn, sender, path, iface, method, params, invocation):
        args = params.unpack()
        if method in ('Raise', 'Quit', 'Stop', 'OpenUri'):
            pass
        elif method == 'Next':
            self.change(1)
        elif method == 'Previous':
            # Like most players: back to the start, or to the previous song near the start.
            if self.position() > 3:
                self.set_position(0)
                self.seeked()
            else:
                self.change(-1)
        elif method == 'Play':
            self.set_playing(True)
        elif method == 'Pause':
            self.set_playing(False)
        elif method == 'PlayPause':
            self.set_playing(not self.playing)
        elif method == 'Seek':
            self.set_position(self.position() + args[0] / 1_000_000)
            self.seeked()
            print(f'seek: {self.position():.1f}', flush=True)
        elif method == 'SetPosition':
            if args[0] == f'/rv/track/{self.track}':
                self.set_position(args[1] / 1_000_000)
                self.seeked()
                print(f'position: {self.position():.1f}', flush=True)
        invocation.return_value(None)

    def get(self, conn, sender, path, iface, name):
        return self.prop(name)

    def set(self, conn, sender, path, iface, name, value):
        v = value.unpack()
        if name == 'LoopStatus' and v in ('None', 'Track', 'Playlist'):
            self.loop = v
        elif name == 'Shuffle':
            self.shuffle = bool(v)
        elif name == 'Volume':
            self.volume = max(0.0, min(1.0, float(v)))
        else:
            return True
        print(f'{name}: {v}', flush=True)
        self.changed(name)
        return True

    def run(self):
        xml = XML.replace('%EXTRAS%', EXTRAS if self.extras else '')
        info = Gio.DBusNodeInfo.new_for_xml(xml)

        def on_bus(conn, _name):
            self.conn = conn
            for iface in info.interfaces:
                conn.register_object(PATH, iface, self.call, self.get, self.set)

        Gio.bus_own_name(Gio.BusType.SESSION, f'org.mpris.MediaPlayer2.{self.name}', Gio.BusNameOwnerFlags.NONE,
                         on_bus, lambda *_: print(f'ready: {self.name}', flush=True), lambda *_: print('name lost', flush=True))
        GLib.timeout_add(250, self.tick)
        GLib.MainLoop().run()


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--name', default='rvtest')
    ap.add_argument('--no-extras', action='store_true', help='no shuffle, loop or volume')
    a = ap.parse_args()
    Player(a.name, not a.no_extras).run()
