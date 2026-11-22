// End-to-end check of the player controls and the lyrics, run inside the real app's main window
// with the silent test player going (scripts/dev/fake-player.py):
//   scripts/dev/fake-player.py & scripts/e2e/run.sh scripts/e2e/player.js
// It uses the controls like a person would and logs "test: …" lines with what the page shows;
// the fake player prints what it was asked to do.
(async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const log = (msg) => invoke('debug_log', { msg: `test: ${msg}` });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (sel) => document.querySelector(sel);
  const shown = (id) => !$(`#${id}`).hidden;

  await wait(3000);
  $('#tour [data-tour="skip"]')?.click();
  await wait(500);
  log(`controls seek=${shown('seek-row')} shuffle=${shown('btn-shuffle')} repeat=${shown('btn-repeat')} volume=${shown('volume-wrap')} lyrics=${shown('btn-lyrics')}`);
  log(`time ${$('#seek-pos').textContent} / ${$('#seek-len').textContent}`);

  $('#btn-shuffle').click();
  await wait(900);
  log(`shuffle on=${$('#btn-shuffle').classList.contains('on')}`);

  $('#btn-repeat').click();
  await wait(900);
  log(`repeat "${$('#btn-repeat').title}"`);

  $('#btn-volume').click();
  const volume = $('#volume');
  for (const v of [0.7, 0.55, 0.4]) {
    volume.value = String(v);
    volume.dispatchEvent(new Event('input'));
    await wait(30);
  }
  await wait(900);
  log(`volume ${volume.value} pop=${shown('volume-pop')}`);

  const seek = $('#seek');
  seek.value = '60';
  seek.dispatchEvent(new Event('input'));
  seek.dispatchEvent(new Event('change'));
  await wait(1500);
  log(`after seek ${$('#seek-pos').textContent}`);

  if (!$('#btn-lyrics').classList.contains('on')) $('#btn-lyrics').click();
  await wait(3500);
  const ly = $('.rv-lyrics');
  log(`lyrics opacity=${ly.style.opacity} "${ly.innerText.replace(/\n/g, ' | ')}"`);
  log('shot lyrics');
  await wait(1500);
  log('done');
})();
