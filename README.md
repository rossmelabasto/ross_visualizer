# ross_visualizer

**Your music, turned into light.** A real-time music visualizer for the browser: the colors come from the album art, the motion comes from the sound.

**Live demo → [visualizer.rossmel.com](https://visualizer.rossmel.com)** · [Español](README.es.md)

| Fluid | Galaxy |
| --- | --- |
| ![Fluid scene](docs/screenshots/fluid.jpg) | ![Galaxy scene](docs/screenshots/galaxy.jpg) |
| **Kaleidoscope** | **rOS** |
| ![Kaleidoscope scene](docs/screenshots/kaleido.jpg) | ![rOS terminal scene](docs/screenshots/ascii.jpg) |
| **Tunnel** | **Aurora** |
| ![Tunnel scene](docs/screenshots/tunnel.jpg) | ![Aurora scene](docs/screenshots/aurora.jpg) |
| **Nebula** | |
| ![Nebula scene](docs/screenshots/nebula.jpg) | |

## What it does

- **Search any song** and it plays the 30-second preview (iTunes Search API, no login) while the visuals take the palette of its cover.
- **Or listen to your own audio**: the microphone, your computer's audio (Chrome/Edge screen-share with "Share audio"), a local file (it reads the embedded cover from MP3/FLAC tags), or a built-in synth track.
- **Seven scenes**, cross-faded: ink poured into water by the music (a real Navier–Stokes fluid solver: each band sprays its own color, beats fire bursts), a volumetric nebula of glowing gas and dark dust, a 120k-particle galaxy that morphs between spiral, barred, ring and elliptical shapes, a volumetric aurora seen from the shore of a lake, a kaleidoscope built from the artwork, a Swiss-cheese tunnel of contour lines that keeps splitting into holes, and a terminal that renders the spectrum in ASCII.
- Works on phones: swipe to change scene, installable as a PWA, keeps the screen awake.
- **Desktop app (Linux)** that listens to everything the computer plays, follows the player that's on (Spotify, a browser…) for the artwork, and adds a click-through **overlay** above every window.

## Install on Linux

The desktop app is an **alpha**. Check what will work on your system without installing anything:

```sh
curl -fsSL https://repo.rossmel.com/check.sh | bash
```

There are signed repositories for pacman (CachyOS, Arch), APT (Ubuntu, Debian) and DNF (Fedora), plus an AppImage. AUR is coming soon. The commands, requirements and packages are at **[repo.rossmel.com](https://repo.rossmel.com/ross-visualizer/)** and in the [install guide](docs/INSTALL.md); what changed in each version is in the [changelog](CHANGELOG.md).

## Android app

The same page in a Tauri v2 Android build (`src-tauri/gen/android`). `NativeBridge.kt` reads Android's audio Visualizer on session 0 (the mix of everything the phone plays) and the active media sessions (through notification access), and the page reaches it as `window.RossAndroid` (`src/android/native.ts`). `AudioTap.kt` opens that Visualizer once for the whole app (`AudioHub.kt`: the app and the overlay share it, since two clients took control from each other) and a watchdog reopens it when it goes quiet while a player says it's playing. `MediaWatcher.kt` also reports position, length and volume, and shuffle and repeat through AndroidX's `MediaControllerCompat`. `OverlayService.kt` draws `overlay.html` in an untouchable window above other apps, at most 80 % opaque so touches go through; its notification has *Next style*, *Settings* (`panel.html` in a floating, touchable window, reached as `window.RossPanel`) and *Turn off*, a Quick Settings tile (`OverlayTile.kt`) turns it on and off, and `OverlayPrefs.kt` keeps the last style and its settings for them. Install it from the [F-Droid repository or as an APK](https://repo.rossmel.com/ross-visualizer/#android); `npm run android` builds it (Android SDK, NDK and JDK 21).

## Desktop app

The same visualizer in a [Tauri](https://tauri.app) app (`src-tauri/`). There's no source to pick: it hears the whole system and paints with the artwork of whatever is playing.

- **Audio**: `pw-record` captures unlinked and `src-tauri/src/route.rs` reads PipeWire's graph (`pw-dump`) to link the default output's monitor plus apps playing on other outputs, or a single app picked in Settings. It streams raw PCM to the page as binary IPC messages; `src/audio/pcm.ts` does the same Blackman-windowed FFT an `AnalyserNode` does, so the beat detector is shared with the web.
- **What's playing**: `playerctl` follows every MPRIS player and picks the one that's playing; the artwork is fetched natively (no CORS, `file://` works). The player bar drives it: previous, play/pause, next, a seek bar, and shuffle, repeat and volume when that player has them (each player is asked once which it supports). The position comes with every change `playerctl --follow` reports and is checked every 2 s; in between the page counts it forward (`src/media/clock.ts`).
- **Lyrics**: synced lyrics from [LRCLIB](https://lrclib.net) (free, open, no key), timed line by line. They show over the scene in the main window (L or the lyrics button) and in the overlay's *Lyrics* style, in one of nine animated styles that move with the music: *Classic*, *Karaoke* (fills in as it's sung), *Rise* (words jump up from the bottom edge), *Drop*, *Scatter* (letters fly in from all over the screen), *Terminal* (typed behind a prompt), *Ripple* (a wave that swells with the bass), *Kinetic* (one huge word at a time) and *Glitch*. The color can be the artwork's, white, black or *negative*: over the scene it's a real per-pixel difference; over other windows the overlay can't see them, so it samples the screen's colors just around the text (`grim`) and gives each letter the inverse of what's behind it. They're only looked up while shown: then the song's title, artist, album and length go to LRCLIB, and the answer is kept so each song is asked once.
- **Overlay**: a transparent window on the layer-shell *overlay* layer, anchored to the screen edges, with no keyboard focus and an empty input region, so clicks reach the windows underneath. Eight styles: *Halo* (the screen's frame glows, spectrum laid around it), *Horizon* (mirrored bars along the bottom), *Orbit* (a bubble with the kaleidoscope, ringed by the spectrum), *Curtain* (aurora hanging from the top), *Embers*, *rOS rain*, *Wave*, and *Lyrics*, the song's lines in any of the styles above, with any other overlay style behind them if you like. Each style has its own settings in the main window and in the **overlay panel** (`ross-visualizer panel`: a small floating card with only the overlay's controls, also in the tray menu) (Halo's color, which edge Horizon and Wave sit on and how tall, where Orbit sits and how big); Orbit's bubble fades out of the way when the mouse touches it. Most styles fade out after a few seconds of silence and stop drawing; rOS rain stays, in glitchy lime, and takes the artwork's colors when music plays.

Needs PipeWire (`pw-record`), `playerctl`, `webkit2gtk-4.1` and `gtk-layer-shell` (Wayland compositors with layer-shell: niri, Hyprland, Sway, KDE…).

```sh
npm run desktop                  # dev build with hot reload
scripts/install-desktop.sh       # release build into ~/.local/bin with a launcher
ross-visualizer                  # open the window (it also lives in the tray)
ross-visualizer overlay toggle   # or off | next | prev | halo | horizon | orbit | curtain | embers | rain | wave | lyrics
ross-visualizer panel            # open or close the overlay panel
```

A running instance picks up these commands, so they work as key bindings ([INSTALL.md](docs/INSTALL.md#keyboard-shortcuts) has them for niri, Hyprland, Sway and KDE), e.g. in niri:

```kdl
Mod+Ctrl+V { spawn "ross-visualizer" "overlay" "toggle"; }
Mod+Ctrl+B { spawn "ross-visualizer" "overlay" "next"; }
Mod+Ctrl+O { spawn "ross-visualizer" "panel"; }
```

Nothing is uploaded: all the audio analysis happens in your browser. The only thing that leaves is the song's name, to LRCLIB, and only while lyrics are on.

## How it works

```
audio source ──► AnalyserNode (FFT 4096) ──► FeatureExtractor ──► uniforms ──► WebGL2 scene ──► bloom + tonemap
album art ──► 64×64 pixels ──► k-means in OKLab ──► 5-role palette ──┘
```

**Audio features** (`src/audio/features.ts`, pure and unit-tested):
- Four bands (bass, low-mid, mid, high) with **automatic gain** per band, so a quiet microphone and a loud file both use the full range, plus attack/release smoothing.
- **Beat detection** with spectral flux on the kick range (40–160 Hz) against an adaptive threshold (mean + 1.6σ over the last 1.5 s), falling back to broadband flux for music without a clear kick.
- **Tempo** from a histogram of inter-onset intervals, folded into 80–180 BPM.
- A 128-bin log spectrum with a +3.6 dB/octave tilt so the highs aren't always flat.

**Palette** (`src/color/palette.ts`): the cover is reduced to 64×64, clustered with deterministic k-means++ in **OKLab** (a perceptual color space), and the clusters are scored by size, chroma and lightness to fill five roles: background, primary, secondary, accent and highlight. Muted covers keep their hue; black-and-white covers get the brand lime as accent. Palettes interpolate in OKLab, so song changes fade instead of jumping.

**Rendering** (`src/gl/`): WebGL2 with half-float targets when available, a quarter-resolution bloom, ACES tonemapping and an adaptive resolution that keeps the frame rate up on phones. The nebula and the aurora are ray-marched volumes; their 3D noise comes from a small random texture (two z-slices per fetch) so they stay at 60 fps. The galaxy has no simulation state: each particle's position is a function of its index and time, computed in the vertex shader. Shaders are GLSL ES 3.00 so they can be reused on OpenGL ES (Android).

## Run it

```sh
npm install
npm run dev      # http://127.0.0.1:5190
npm test         # unit tests (palette, beat/tempo detection, tag parsing)
npm run build
```

`npm run deploy` publishes `dist/` to a host running the nginx container in `deploy/`; it reads the target from a local `.deploy.env` (see `scripts/deploy.sh`).

## Keys

`1`–`7` scenes · `←`/`→` previous/next · `Space` play/pause · `F` fullscreen · `H` hide the interface · `/` search · `O` next overlay style (desktop)

## Roadmap

- More scenes.

## Credits

Previews and artwork from the [iTunes Search API](https://performance-partners.apple.com/search-api). Font: [JetBrains Mono](https://www.jetbrains.com/lp/mono/) (OFL). OKLab by [Björn Ottosson](https://bottosson.github.io/posts/oklab/); domain warping and texture-based 3D noise after [Inigo Quilez](https://iquilezles.org/articles/warp/). The fluid solver is adapted from Pavel Dobryakov's [WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) (MIT), itself based on *Fast Fluid Dynamics Simulation on the GPU* (GPU Gems). The aurora's look follows the physics notes in Toni Sagristà's [Rendering volume aurorae and nebulae](https://tonisagrista.com/blog/2024/rendering-aurorae-nebulae/).

Made by [Rossmel Abasto](https://portfolio.rossmel.com) · MIT License
