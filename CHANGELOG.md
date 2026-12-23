# Changelog

Everything before 1.0 is an alpha: expect rough edges and tell me about them in the [issues](https://github.com/rossmelabasto/ross_visualizer/issues).

## Unreleased

### New

- **Synced lyrics.** Turn them on with L or the lyrics button and the song's lines show over the scene, in time with the music. They come from LRCLIB, a free and open lyrics database; the song's name is only sent there while lyrics are on.
- **Nine lyrics styles** that move with the music: Classic, Karaoke, Rise (words jump up from the bottom of the screen), Drop, Scatter (letters fly in from everywhere and burst out), Terminal, Ripple, Kinetic (one huge word at a time) and Glitch.
- **A lyrics overlay** over all your windows: pick the style, where it sits, its size, its color and any other overlay style to go behind it (Halo, Orbit, rOS rain…).
- **Negative lyrics:** each letter takes the opposite color of what's behind it, so they read over anything, dark or light.
- **The overlay panel:** `ross-visualizer panel` (or Super+Ctrl+O, or the tray) opens a small floating card with just the overlay's styles and settings, so you can change them without opening the app. Escape or a click outside closes it.
- **The overlay without opening the app, on Android:** its notification has *Next style*, *Settings* (a floating panel with the styles and their settings, over any app) and *Turn off*, and a Quick Settings tile turns it on and off.
- **Lyrics, seek, shuffle, repeat and volume on Android too**, for players that offer them (Spotify does).
- **More player controls:** a seek bar, and shuffle, repeat and volume for players that offer them to other apps (the buttons only show when they work). They also work on a local file in the web version.

### Changed

- The interface uses the brand's neutral greys and purple. The scenes keep their colors.

### Fixed

- Lighter on the computer: opening and closing the panel or turning the overlay off and on left a ~100 MB process behind each time (they're now reused), the hidden window and the overlay while off no longer get the audio, and the overlay draws at 30 frames per second by default (about a third less CPU; 60 is a setting).
- Android: the music stopped moving the visuals now and then while it kept playing, mostly with the app and the overlay open at once (each took the audio from the other). They now share one, and if Android cuts it off it comes back by itself within seconds.
- Lyrics could flicker back to the previous line for an instant when a line changed.

## 0.2.1

### Changed

- New icon: slanted equalizer bars, easier to recognize at small sizes. Nothing else changes from 0.2.0.

## 0.2.0

### New

- **Android app (alpha).** The same scenes on your phone, reacting to everything it plays (Spotify, YouTube, any app) and painting with the artwork of the song that's on, with previous, play/pause and next. A tour walks through the two permissions it needs and what each is for.
- **Overlay on Android:** the seven styles above your other apps, letting your touches through, with an opacity slider. It keeps going with the app closed and turns off from its notification.
- **Halo softness**, on Linux and Android: from the glow that fades into the screen to a solid band with a crisp edge.
- **Two bars at the bottom**, on the web, Linux and Android: one for the player (previous, play/pause, next) and one for the scenes. Stacked when the screen is upright, side by side when it's wide.
- The Android app gets updates through the [F-Droid repository](https://repo.rossmel.com/ross-visualizer/#android) of repo.rossmel.com, or as a direct APK download.

## 0.1.1

### New

- Audio source in Settings. "Everything that plays" now also hears apps playing on another output: before, with Discord on a headset and Spotify on the speakers, only Discord came through. Or pick a single app so voices on a call don't move the scenes.
- A welcome tour the first time you open the app: what it does, the scenes, the overlay and keyboard shortcuts for your desktop (niri, Hyprland, Sway or KDE), ready to copy. Settings opens it again.
- A button on the bottom bar to go back to the previous song.
- The rOS scene shows your user and your computer's name in its prompt.
- Actions on the app's icon: right-click → "Overlay on/off" or "Next overlay style".
- Keyboard shortcuts for each desktop, also on repo.rossmel.com and in the docs.

## 0.1.0

First alpha of the Linux desktop app.

### Added

- Desktop app for Linux: listens to everything the computer plays, with no audio source to pick and no login.
- Follows whichever MPRIS player is playing (Spotify, a browser…) for the artwork and the play and next buttons.
- Every scene from the web in full screen.
- Click-through overlay above every window, in seven styles with their own settings: Halo, Horizon, Orbit, Curtain, Embers, rOS rain and Wave.
- Commands for key bindings: `ross-visualizer overlay toggle|off|next|prev|<style>`.
- Packages: pacman repository, APT repository, DNF repository and AppImage.
- Compatibility check that says what will work on your system before you install anything.

### Known limits

- x86_64 only.
- Needs PipeWire; PulseAudio alone isn't enough.
- The overlay needs Wayland with layer-shell (KDE, Hyprland, Sway, niri…). On GNOME or X11 you get the full-screen app without the overlay.
