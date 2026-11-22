# Installing on Linux

[Español](INSTALL.es.md) · Website: [repo.rossmel.com/ross-visualizer](https://repo.rossmel.com/ross-visualizer/)

ross_visualizer is an **alpha**. If something breaks, please [open an issue](https://github.com/rossmelabasto/ross_visualizer/issues).

## Will it work on my computer?

This only reads information about your system: it installs nothing, asks for no password and sends nothing anywhere.

```sh
curl -fsSL https://repo.rossmel.com/check.sh | bash
```

## Requirements

Every dependency comes with the package. Only these depend on your system:

| Feature | Needs |
| --- | --- |
| The app and its scenes | Linux x86_64, glibc 2.35 or newer, a GPU with WebGL2 |
| Reacting to the music | PipeWire running. PulseAudio alone isn't enough |
| Song, artwork and controls | A player with MPRIS: Spotify, a browser and most Linux players |
| Overlay above your windows | Wayland with layer-shell: KDE Plasma, Hyprland, Sway, niri and others. On GNOME or X11 you get the full-screen app without the overlay |

## Packages

| Format | For | Package | Updates |
| --- | --- | --- | --- |
| pacman repository | CachyOS, Arch, EndeavourOS, Manjaro | `ross-visualizer-bin` | With pacman |
| AUR | CachyOS, Arch and derivatives | `ross-visualizer-bin` | Coming soon |
| APT repository | Ubuntu 22.04 or newer, Debian 13, Linux Mint, Pop!_OS | `ross-visualizer` | With apt |
| DNF repository | Fedora | `ross-visualizer` | With dnf |
| AppImage | Any x86_64 distro | Direct download | By hand |

## CachyOS and Arch

```sh
curl -fsSL https://repo.rossmel.com/key.asc | sudo pacman-key --add -
sudo pacman-key --lsign-key C08F57FCE06B95B52145012C274187B9D5E9FFEB
printf '\n[ross]\nServer = https://repo.rossmel.com/arch/x86_64\n' | sudo tee -a /etc/pacman.conf
sudo pacman -Syu ross-visualizer-bin
```

Update with `sudo pacman -Syu`. To remove it, run `sudo pacman -Rns ross-visualizer-bin` and delete the `[ross]` block from `/etc/pacman.conf`.

## Ubuntu and Debian

```sh
curl -fsSL https://repo.rossmel.com/key.asc | sudo gpg --dearmor -o /usr/share/keyrings/ross.gpg
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/ross.gpg] https://repo.rossmel.com/apt stable main" | sudo tee /etc/apt/sources.list.d/ross.list
sudo apt update
sudo apt install ross-visualizer
```

Update with `sudo apt update && sudo apt upgrade`. To remove it:

```sh
sudo apt remove ross-visualizer
sudo rm /etc/apt/sources.list.d/ross.list /usr/share/keyrings/ross.gpg
```

## Fedora

```sh
sudo curl -fsSL https://repo.rossmel.com/rpm/ross.repo -o /etc/yum.repos.d/ross.repo
sudo dnf install ross-visualizer
```

The first time, dnf asks whether you trust the key. Its fingerprint is `C08F 57FC E06B 95B5 2145 012C 2741 87B9 D5E9 FFEB`.

Update with `sudo dnf upgrade`. To remove it:

```sh
sudo dnf remove ross-visualizer
sudo rm /etc/yum.repos.d/ross.repo
```

## Android

Android 7.0 or newer. Add the F-Droid repository (in F-Droid, Droid-ify or Neo Store) from [repo.rossmel.com/ross-visualizer](https://repo.rossmel.com/ross-visualizer/#android) and it updates by itself, or download the APK from the same page. The first time, a tour asks for the audio permission (Android files the system's visualizer under the microphone; nothing is recorded) and for notification access (to see the song and its artwork; it doesn't read your notifications). The overlay also needs "Display over other apps".

## AppImage

Download it from the [releases page](https://github.com/rossmelabasto/ross_visualizer/releases), make it executable and run it. It doesn't update itself, and your system still needs `pipewire` and `playerctl`.

```sh
chmod +x ross_visualizer_*_amd64.AppImage
./ross_visualizer_*_amd64.AppImage
```

## Keyboard shortcuts

Two shortcuts turn the overlay on and switch its style from anywhere, without opening the app. Every desktop keeps its shortcuts in its own config, so the app can't add them itself. The first time you open it, the tour shows the ones for your desktop. If you use the AppImage, replace `ross-visualizer` with the file's path.

| Shortcut | Does |
| --- | --- |
| `Super+Ctrl+V` | Turns the overlay on or off |
| `Super+Ctrl+B` | Goes to the next style |
| `Super+Ctrl+O` | Opens or closes the overlay panel: style and settings without opening the app |

**niri:** inside the `binds { }` block of `~/.config/niri/config.kdl`. niri picks them up when you save.

```kdl
Mod+Ctrl+V hotkey-overlay-title="Visualizer: overlay on/off" { spawn "ross-visualizer" "overlay" "toggle"; }
Mod+Ctrl+B hotkey-overlay-title="Visualizer: next overlay style" { spawn "ross-visualizer" "overlay" "next"; }
Mod+Ctrl+O hotkey-overlay-title="Visualizer: overlay panel" { spawn "ross-visualizer" "panel"; }
```

**Hyprland:** in `~/.config/hypr/hyprland.conf`. Hyprland picks them up when you save.

```ini
bind = SUPER CTRL, V, exec, ross-visualizer overlay toggle
bind = SUPER CTRL, B, exec, ross-visualizer overlay next
bind = SUPER CTRL, O, exec, ross-visualizer panel
```

**Sway:** in `~/.config/sway/config`, then `swaymsg reload`.

```
bindsym Mod4+Ctrl+v exec ross-visualizer overlay toggle
bindsym Mod4+Ctrl+b exec ross-visualizer overlay next
bindsym Mod4+Ctrl+o exec ross-visualizer panel
```

**KDE Plasma:** System Settings → Keyboard → Shortcuts → Add New → Command or Script. Make one with `ross-visualizer overlay toggle` and `Meta+Ctrl+V`, another with `ross-visualizer overlay next` and `Meta+Ctrl+B`, and another with `ross-visualizer panel` and `Meta+Ctrl+O`.

**Other desktops:** give `ross-visualizer overlay toggle` one shortcut, `ross-visualizer overlay next` another and `ross-visualizer panel` a third. GNOME and X11 have no overlay, so you don't need them there.

With no setup at all: right-click the app's icon in your launcher or dock → "Overlay on/off" or "Next overlay style".

## Troubleshooting

- **The window is black or blank on NVIDIA:** run `WEBKIT_DISABLE_DMABUF_RENDERER=1 ross-visualizer`, and tell me if that fixes it.
- **The scenes don't move:** check that something is playing and that PipeWire is running with `pw-cli info 0`.
- **There's no overlay option:** your session has no layer-shell (GNOME or X11).

## Changes

See the [changelog](../CHANGELOG.md).
