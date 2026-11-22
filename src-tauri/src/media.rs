//! What's playing, from MPRIS through `playerctl`: title, artist, artwork, play state, and where
//! the song is (position and length) with the player's shuffle, loop and volume when it has them.
//! Every player is followed (a paused browser tab shouldn't hide Spotify playing); the one that
//! started playing last is the one we show. Changes go to every window as `now-playing`.
//!
//! Position: `playerctl --follow` reports it with every change (seeking included); in between,
//! the pages count it forward themselves, and `resync` checks it every couple of seconds in case
//! a player seeks without saying so.

use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

const SEP: char = '\u{1f}';

#[derive(Clone, Serialize, PartialEq, Debug)]
pub struct NowPlaying {
    player: String,
    status: String,
    title: String,
    artist: String,
    art: String,
    album: String,
    /// Seconds; 0 when the player doesn't say (radio, some browser tabs).
    length: f64,
    /// Seconds, when this was reported.
    position: f64,
    /// None: the player has no such control (Spotify, browsers).
    shuffle: Option<bool>,
    /// "None", "Track" or "Playlist".
    #[serde(rename = "loop")]
    loop_status: Option<String>,
    /// 0–1.
    volume: Option<f64>,
}

#[derive(Default)]
pub struct Player {
    current: Mutex<Option<NowPlaying>>,
    /// When `current` was last reported, to tell where its position should be now.
    reported: Mutex<Option<Instant>>,
    tracker: Mutex<Tracker>,
    child: Mutex<Option<Child>>,
    /// Which of shuffle, loop and volume each player really has. playerctl's format fills in
    /// defaults for missing ones, so each player is asked once.
    caps: Mutex<HashMap<String, [bool; 3]>>,
}

/// The last known state of each player, and which one is "the" player.
#[derive(Default)]
struct Tracker {
    players: Vec<NowPlaying>,
    active: Option<String>,
}

impl Tracker {
    fn apply(&mut self, np: NowPlaying) {
        let playing = np.status == "Playing";
        let name = np.player.clone();
        match self.players.iter_mut().find(|p| p.player == name) {
            Some(p) => *p = np,
            None => self.players.push(np),
        }
        if playing || self.active.is_none() {
            self.active = Some(name);
        } else if self.active.as_deref() == Some(&name) {
            // Ours stopped: follow another one that is still playing, if any.
            if let Some(other) = self.players.iter().find(|p| p.status == "Playing") {
                self.active = Some(other.player.clone());
            }
        }
    }

    fn current(&self) -> Option<NowPlaying> {
        let active = self.active.as_deref()?;
        self.players.iter().find(|p| p.player == active).cloned()
    }
}

impl Player {
    pub fn stop(&self) {
        if let Some(mut c) = self.child.lock().unwrap().take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
}

fn parse(line: &str) -> Option<NowPlaying> {
    let mut f = line.split(SEP).map(str::to_string);
    let mut text = || f.next().unwrap_or_default();
    let player = text();
    if player.is_empty() {
        return None;
    }
    // Lengths and positions come in microseconds.
    let micros = |s: String| s.trim().parse::<f64>().map(|us| us / 1e6).unwrap_or(0.0);
    Some(NowPlaying {
        player,
        status: text(),
        title: text(),
        artist: text(),
        art: text(),
        album: text(),
        length: micros(text()),
        position: micros(text()),
        shuffle: match text().trim() {
            "true" => Some(true),
            "false" => Some(false),
            _ => None,
        },
        loop_status: Some(text().trim().to_string()).filter(|l| ["None", "Track", "Playlist"].contains(&l.as_str())),
        volume: text().trim().parse::<f64>().ok().map(|v| v.clamp(0.0, 1.0)),
    })
}

fn format() -> String {
    [
        "{{playerName}}",
        "{{status}}",
        "{{xesam:title}}",
        "{{xesam:artist}}",
        "{{mpris:artUrl}}",
        "{{xesam:album}}",
        "{{mpris:length}}",
        "{{position}}",
        "{{shuffle}}",
        "{{loop}}",
        "{{volume}}",
    ]
    .join(&SEP.to_string())
}

/// Ask a player whether it has shuffle, loop and volume (the getters fail when it doesn't).
fn capabilities(app: &AppHandle, player: &str) -> [bool; 3] {
    let state = app.state::<Player>();
    if let Some(c) = state.caps.lock().unwrap().get(player) {
        return *c;
    }
    let has = |what: &str| {
        crate::child_command("playerctl")
            .args(["-p", player, what])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|s| s.success())
    };
    let caps = [has("shuffle"), has("loop"), has("volume")];
    state.caps.lock().unwrap().insert(player.to_string(), caps);
    caps
}

fn update(app: &AppHandle, line: &str) {
    let parsed = parse(line.trim_end_matches(['\r', '\n'])).map(|mut np| {
        let [shuffle, looping, volume] = capabilities(app, &np.player);
        if !shuffle {
            np.shuffle = None;
        }
        if !looping {
            np.loop_status = None;
        }
        if !volume {
            np.volume = None;
        }
        np
    });
    let state = app.state::<Player>();
    let mut tracker = state.tracker.lock().unwrap();
    match parsed {
        Some(np) => tracker.apply(np),
        // An empty line: no players left.
        None => *tracker = Tracker::default(),
    }
    let now = tracker.current();
    drop(tracker);
    publish(app, now);
}

fn publish(app: &AppHandle, now: Option<NowPlaying>) {
    let state = app.state::<Player>();
    let mut current = state.current.lock().unwrap();
    if *current != now {
        *current = now.clone();
        *state.reported.lock().unwrap() = Some(Instant::now());
        let _ = app.emit("now-playing", now);
    }
}

/// Where the playing song should be by now, from its last report.
fn expected(np: &NowPlaying, since: Duration) -> f64 {
    let p = np.position + if np.status == "Playing" { since.as_secs_f64() } else { 0.0 };
    if np.length > 0.0 { p.min(np.length) } else { p }
}

/// Every couple of seconds, ask the playing player where it really is; report it if it drifted
/// (a seek the player didn't announce, a player that stalled to buffer).
fn resync(app: AppHandle) {
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(2));
        let state = app.state::<Player>();
        let Some(np) = state.current.lock().unwrap().clone().filter(|n| n.status == "Playing") else { continue };
        let since = state.reported.lock().unwrap().map_or(Duration::ZERO, |t| t.elapsed());
        let Ok(out) = crate::child_command("playerctl").args(["-p", &np.player, "position"]).output() else { continue };
        let Ok(real) = String::from_utf8_lossy(&out.stdout).trim().parse::<f64>() else { continue };
        if (real - expected(&np, since)).abs() > 0.6 {
            let mut tracker = state.tracker.lock().unwrap();
            if let Some(p) = tracker.players.iter_mut().find(|p| p.player == np.player) {
                p.position = real;
            }
            let now = tracker.current();
            drop(tracker);
            publish(&app, now);
        }
    });
}

/// Follow every player for as long as the app runs.
pub fn watch(app: AppHandle) {
    resync(app.clone());
    thread::spawn(move || loop {
        // `--follow` only reports changes, so read where everyone is first.
        if let Ok(out) = crate::child_command("playerctl").args(["--all-players", "metadata", "--format", &format()]).output() {
            for line in String::from_utf8_lossy(&out.stdout).lines() {
                update(&app, line);
            }
        }
        let spawned = crate::child_command("playerctl")
            .args(["--all-players", "metadata", "--follow", "--format", &format()])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn();
        let mut child = match spawned {
            Ok(c) => c,
            Err(e) => {
                eprintln!("ross-visualizer: can't start playerctl: {e}");
                return;
            }
        };
        let out = child.stdout.take().expect("piped stdout");
        *app.state::<Player>().child.lock().unwrap() = Some(child);
        for line in BufReader::new(out).lines() {
            let Ok(line) = line else { break };
            update(&app, &line);
        }
        thread::sleep(Duration::from_secs(2));
    });
}

#[tauri::command]
pub fn now_playing(player: tauri::State<'_, Player>) -> Option<NowPlaying> {
    player.current.lock().unwrap().clone()
}

/// Play/pause, next or previous on the player we're showing.
#[tauri::command]
pub fn media_control(action: String, player: tauri::State<'_, Player>) -> Result<(), String> {
    if !["play-pause", "next", "previous"].contains(&action.as_str()) {
        return Err(format!("unknown action {action}"));
    }
    let mut cmd = crate::child_command("playerctl");
    if let Some(name) = player.current.lock().unwrap().as_ref().map(|p| p.player.clone()) {
        cmd.arg("-p").arg(name);
    }
    cmd.arg(&action).status().map_err(|e| e.to_string())?;
    Ok(())
}

/// The other controls, on the player we're showing: `position` (seconds), `shuffle` (bool),
/// `loop` ("None", "Track", "Playlist") and `volume` (0–1). The player's answer comes back
/// through `now-playing`.
#[tauri::command]
pub fn media_set(what: String, value: serde_json::Value, player: tauri::State<'_, Player>) -> Result<(), String> {
    let args: Vec<String> = match (what.as_str(), &value) {
        ("position", v) if v.is_number() => vec!["position".into(), format!("{:.3}", v.as_f64().unwrap().max(0.0))],
        ("shuffle", serde_json::Value::Bool(on)) => vec!["shuffle".into(), if *on { "On" } else { "Off" }.into()],
        ("loop", serde_json::Value::String(l)) if ["None", "Track", "Playlist"].contains(&l.as_str()) => vec!["loop".into(), l.clone()],
        ("volume", v) if v.is_number() => vec!["volume".into(), format!("{:.3}", v.as_f64().unwrap().clamp(0.0, 1.0))],
        _ => return Err(format!("can't set {what} to {value}")),
    };
    let mut cmd = crate::child_command("playerctl");
    if let Some(name) = player.current.lock().unwrap().as_ref().map(|p| p.player.clone()) {
        cmd.arg("-p").arg(name);
    }
    cmd.args(&args).status().map_err(|e| e.to_string())?;
    Ok(())
}

/// `%xx` escapes in file:// URLs (players escape spaces and accents).
fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    let hex = |b: u8| (b as char).to_digit(16).map(|d| d as u8);
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push(hi << 4 | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The artwork's bytes. Fetched here so the page doesn't trip over CORS or file:// URLs.
#[tauri::command]
pub async fn artwork(url: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = if let Some(path) = url.strip_prefix("file://") {
            std::fs::read(percent_decode(path)).map_err(|e| e.to_string())?
        } else if url.starts_with("https://") || url.starts_with("http://") {
            let out = Command::new("curl")
                .args(["-sSfL", "--max-time", "8", "--max-filesize", "10000000", "--", &url])
                .output()
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Err(String::from_utf8_lossy(&out.stderr).into_owned());
            }
            out.stdout
        } else {
            return Err(format!("unsupported artwork URL {url}"));
        };
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_playerctl_line() {
        let line = ["spotify", "Playing", "Querido Primo", "José Madero", "https://i.scdn.co/image/ab", "Psalmos", "233000000", "61500000", "", "", "0.5"]
            .join(&SEP.to_string());
        let np = parse(&line).unwrap();
        assert_eq!(np.title, "Querido Primo");
        assert_eq!(np.art, "https://i.scdn.co/image/ab");
        assert_eq!(np.album, "Psalmos");
        assert_eq!((np.length, np.position), (233.0, 61.5));
        // Spotify has no shuffle or loop over MPRIS: playerctl leaves them empty.
        assert_eq!((np.shuffle, np.loop_status.as_deref(), np.volume), (None, None, Some(0.5)));
        let full = ["mpv", "Paused", "t", "a", "", "", "", "", "true", "Track", ""].join(&SEP.to_string());
        let np = parse(&full).unwrap();
        assert_eq!((np.shuffle, np.loop_status.as_deref(), np.volume, np.length), (Some(true), Some("Track"), None, 0.0));
        // Older formats (fewer fields) still parse.
        assert_eq!(parse("firefox\u{1f}Playing").unwrap().title, "");
        assert!(parse("").is_none());
    }

    #[test]
    fn counts_the_position_forward_while_playing() {
        let mut n = np("spotify", "Playing");
        n.position = 10.0;
        n.length = 11.0;
        assert_eq!(expected(&n, Duration::from_millis(500)), 10.5);
        assert_eq!(expected(&n, Duration::from_secs(5)), 11.0);
        n.status = "Paused".into();
        assert_eq!(expected(&n, Duration::from_secs(5)), 10.0);
    }

    fn np(player: &str, status: &str) -> NowPlaying {
        NowPlaying {
            player: player.into(),
            status: status.into(),
            title: format!("{player} song"),
            artist: String::new(),
            art: String::new(),
            album: String::new(),
            length: 0.0,
            position: 0.0,
            shuffle: None,
            loop_status: None,
            volume: None,
        }
    }

    #[test]
    fn follows_the_player_that_is_playing() {
        let mut t = Tracker::default();
        t.apply(np("firefox", "Paused"));
        assert_eq!(t.current().unwrap().player, "firefox");
        t.apply(np("spotify", "Playing"));
        assert_eq!(t.current().unwrap().player, "spotify");
        // A paused tab changing its metadata doesn't steal the spot.
        t.apply(np("firefox", "Paused"));
        assert_eq!(t.current().unwrap().player, "spotify");
        // Pausing Spotify keeps showing it, unless something else plays.
        t.apply(np("spotify", "Paused"));
        assert_eq!(t.current().unwrap().player, "spotify");
        t.apply(np("firefox", "Playing"));
        assert_eq!(t.current().unwrap().player, "firefox");
    }

    #[test]
    fn decodes_file_urls() {
        assert_eq!(percent_decode("/tmp/M%C3%BAsica/a%20b.png"), "/tmp/Música/a b.png");
        assert_eq!(percent_decode("/tmp/100%"), "/tmp/100%");
    }
}
