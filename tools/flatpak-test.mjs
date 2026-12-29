// Plays H.264 and AAC in the installed Flatpak (tools/flatpak-test.sh starts it).
const [port, http] = process.argv.slice(2), base = 'http://127.0.0.1:' + port, sleep = ms => new Promise(r => setTimeout(r, ms));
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
await call('Page.navigate', { url: 'chrome://sandbox' }); await sleep(1500);
check('sandbox', (await ev('document.body.innerText')).includes('You are adequately sandboxed.'));
process.exit(failed);
