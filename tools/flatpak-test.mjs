// Plays H.264 and AAC and tries the search filter in the installed Flatpak (tools/flatpak-test.sh starts it).
const [port, http, data] = process.argv.slice(2), base = 'http://127.0.0.1:' + port, sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 60; i++) { try { if ((await (await fetch(base + '/json/list')).json()).some(t => t.url === 'about:blank')) break; } catch { await sleep(500); } }
await sleep(2500);
const page = (await (await fetch(base + '/json/list')).json()).find(t => t.type === 'page' && !t.url.startsWith('potoo://'));
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0, failed = 0; const wait = {};
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (wait[m.id]) { wait[m.id](m.result ?? m.error); delete wait[m.id]; } };
const call = (method, params = {}) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
const ev = async e => { const r = await call('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true, userGesture: true }); return r.exceptionDetails ? 'FEHLER ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text) : r.result?.value; };
await call('Page.enable');
const check = (what, good, detail = '') => { console.log(good ? 'ok    ' : 'FAILED', what, good ? '' : detail); if (!good) failed = 1; };
const run = async (name, mse) => {
  await call('Page.navigate', { url: `http://127.0.0.1:${http}/` }); await sleep(700);
  const out = await ev(`(async () => {
    const once = (t, e, ms = 6000) => new Promise((r, j) => { t.addEventListener(e, r, { once: true }); setTimeout(() => j(new Error('Zeit um: ' + e + ' ' + (v.error?.message ?? ''))), ms) });
    const mse = ${JSON.stringify(mse ?? null)};
    if (mse) { const ms = new MediaSource(); v.src = URL.createObjectURL(ms); await once(ms, 'sourceopen'); const b = ms.addSourceBuffer(mse); b.appendBuffer(await (await fetch('${name}')).arrayBuffer()); await once(b, 'updateend'); ms.endOfStream(); }
    else v.src = '${name}';
    if (v.readyState < 2) await once(v, 'loadeddata');
    const ac = new AudioContext(), an = ac.createAnalyser(); ac.createMediaElementSource(v).connect(an); an.connect(ac.destination);
    await v.play(); await new Promise(r => setTimeout(r, 2500));
    const f = new Float32Array(2048); an.getFloatTimeDomainData(f); const peak = Math.max(...f).toFixed(3);
    const s = new Uint8Array(1024); an.getByteFrequencyData(s); const hz = Math.round(s.indexOf(Math.max(...s)) * ac.sampleRate / 2048);
    const q = v.getVideoPlaybackQuality(), t = v.currentTime.toFixed(1); v.pause();
    const hashes = [];
    if (v.videoWidth) for (const at of [7.03, 3.03, 10.53]) { v.currentTime = at; await once(v, 'seeked'); const c = new OffscreenCanvas(v.videoWidth, v.videoHeight), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(v, 0, 0);
      const h = await crypto.subtle.digest('SHA-256', x.getImageData(0, 0, c.width, c.height).data); hashes.push([...new Uint8Array(h)].slice(0, 4).map(b => b.toString(16).padStart(2, 0)).join('')); }
    v.currentTime = 11; await once(v, 'seeked'); const over = once(v, 'ended').catch(() => 0); await v.play(); await over;
    return JSON.stringify({ size: v.videoWidth + 'x' + v.videoHeight, t, frames: q.totalVideoFrames, dropped: q.droppedVideoFrames, peak, hz, hashes, end: v.ended });
  })()`);
  let r = {}; try { r = JSON.parse(out); } catch {}
  const sound = r.peak > .05 && Math.abs(r.hz - 440) < 30, picture = name.endsWith('.m4a') || (r.frames > 50 && new Set(r.hashes).size === 3);
  check(`${name}${mse ? ' in pieces, as Twitch sends it' : ''}: picture, sound, seeking, end`, sound && picture && r.end, out);
};
for (const file of ['hd60.mp4', 'odd.mp4', 'base.mp4', 'he.m4a', 'frag.mp4']) await run(file);
await run('frag.mp4', 'video/mp4; codecs="avc1.64001f,mp4a.40.2"');
// The search filter: page processes only see a copy of the list. DevTools stands in for Google.
{
  const { page: google } = await import('./suchseiten/google.mjs'), fs = await import('node:fs'), file = `${data}/potoo-browser-neu/search-filter.json`;
  ws.addEventListener('message', ({ data }) => {
    const { method, params } = JSON.parse(data); if (method !== 'Fetch.requestPaused') return;
    const body = Buffer.from(google('', 'suppe', '').join('')).toString('base64');
    call('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }], body });
  });
  await call('Fetch.enable', { patterns: [{ urlPattern: 'https://www.google.com/*' }] });
  const hits = async () => JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('.tF2Cxc')].filter(h => h.offsetHeight).map(h => h.querySelector('cite').firstChild.data))`));
  await call('Page.navigate', { url: 'https://www.google.com/search?q=suppe' }); await sleep(1500);
  let seen = await hits(); check('search filter: knows the list', seen.length === 4 && !seen.some(h => h.includes('spam')), seen.join(' '));
  const [left, top, right] = JSON.parse(await ev(`(r => JSON.stringify([r.left, r.top, r.right]))(document.querySelector('.tF2Cxc').getBoundingClientRect())`));
  const mouse = (type, x, y, more) => call('Input.dispatchMouseEvent', { type, x, y, ...more });
  await mouse('mouseMoved', left + 40, top + 20); await sleep(200); await mouse('mouseMoved', right + 20, top + 14); await sleep(200);
  for (const type of ['mousePressed', 'mouseReleased']) await mouse(type, right + 20, top + 14, { button: 'left', clickCount: 1 });
  await sleep(700); seen = await hits(); check('search filter: the button blocks at once', seen.length === 3, seen.join(' '));
  check('search filter: and is kept', JSON.parse(fs.readFileSync(file)).block.join() === 'example.com,spam.example.net', fs.readFileSync(file, 'utf8'));
  await call('Page.reload'); await sleep(1500); seen = await hits(); check('search filter: also after loading again', seen.length === 3, seen.join(' '));
  await call('Fetch.disable');
}
await call('Page.navigate', { url: 'chrome://sandbox' }); await sleep(1500);
check('sandbox', (await ev('document.body.innerText')).includes('You are adequately sandboxed.'));
process.exit(failed);
