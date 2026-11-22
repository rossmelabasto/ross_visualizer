// Shows every lyrics style in the overlay, one after another, over whatever is playing:
//   RV_DEBUG=1 RV_TEST_SCRIPT=scripts/e2e/lyrics-styles.js ross-visualizer restore
// Logs "test: style <name>" as each one starts (to cut a screen recording by), then puts the
// overlay back the way it was. RV_STYLE_SECONDS isn't readable from here: edit SECONDS.
(async () => {
  const SECONDS = 12;
  const STYLES = ['classic', 'karaoke', 'rise', 'drop', 'scatter', 'terminal', 'ripple', 'kinetic', 'glitch'];
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const log = (msg) => invoke('debug_log', { msg: `test: ${msg}` });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  await wait(2500);
  const before = await invoke('overlay_options');
  const mode = await invoke('overlay_mode');
  for (const style of STYLES) {
    const now = await invoke('overlay_options');
    await invoke('set_overlay_options', { options: { ...now, lyrics: { ...now.lyrics, style, position: 'center', effect: 'none' } } });
    if ((await invoke('overlay_mode')) !== 'lyrics') await invoke('set_overlay', { mode: 'lyrics' });
    log(`style ${style}`);
    await wait(SECONDS * 1000);
  }
  await invoke('set_overlay_options', { options: before });
  await invoke('set_overlay', { mode });
  log('done');
})();
