// Tests blocking in the running browser through the DevTools protocol.
// Start the browser with --remote-debugging-port=9333 first.
import fs from 'node:fs';
import http from 'node:http';
const port = Number(process.argv[3] || 9333);
const base = `http://127.0.0.1:${port}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// "tabs": open pages as tabs of the new interface instead of as windows of Chromium's own.
const inTabs = process.argv[2] === 'tabs';
// "windows": every page in a further window, like Ctrl+N.
const inWindows = process.argv[2] === 'windows';
async function openWindow() {
    const { webSocketDebuggerUrl } = await (await fetch(`${base}/json/version`)).json();
    const ws = new WebSocket(webSocketDebuggerUrl);
    await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
    const answer = new Promise(r => ws.onmessage = ({ data }) => r(JSON.parse(data)));
    ws.send(JSON.stringify({ id: 1, method: 'Target.createTarget', params: { url: 'about:blank', newWindow: true } }));
    const { targetId } = (await answer).result; ws.close();
    return (await targets()).find(t => t.id === targetId);
}
const targets = async () => (await fetch(`${base}/json/list`)).json();
let opened = 0;
async function openTab() {
    const url = `about:blank#test${++opened}`;
    const shell = (await targets()).find(t => t.url.startsWith('potoo://shell'));
    const ws = new WebSocket(shell.webSocketDebuggerUrl);
    await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `potooSend(JSON.stringify({ action: 'go', url: '${url}', newTab: true }))` } }));
    for (let i = 0; i < 40; i++) {
        const target = (await targets()).find(t => t.url === url);
        if (target) { ws.close(); return target; }
        await sleep(250);
    }
    throw new Error(`tab ${url} did not open`);
}

async function open(url, wait) {
    const target = inTabs ? await openTab() : inWindows ? await openWindow()
        : await (await fetch(`${base}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
    let id = 0; const waiting = new Map(); const blocked = new Set(); const urls = new Map(); let requests = 0;
    ws.onmessage = ({ data }) => {
        const m = JSON.parse(data);
        if (m.id) { waiting.get(m.id)(m.result ?? m); return; }
        if (m.method === 'Network.requestWillBeSent') { requests++; urls.set(m.params.requestId, m.params.request.url); }
        if (m.method === 'Network.loadingFailed' && /BLOCKED_BY_CLIENT|ERR_ABORTED/.test(m.params.errorText)) blocked.add(urls.get(m.params.requestId));
    };
    const send = (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    await send('Network.enable'); await send('Page.enable');
    await send('Page.navigate', { url });
    await send('Page.bringToFront');
    await sleep(wait);
    return {
        blocked, get requests() { return requests; },
        async eval(expression) {
            const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            return r.exceptionDetails ? `EXCEPTION ${r.exceptionDetails.exception?.description}` : r.result?.value;
        },
        async shot(file) { const { data } = await send('Page.captureScreenshot'); if (data) fs.writeFileSync(file, Buffer.from(data, 'base64')); },
        async close() { await send('Page.close'); ws.close(); },
    };
}

const page = `<!doctype html><meta http-equiv="Content-Security-Policy" content="style-src 'none'">
<div id="text">hello</div><div class="AdSense">ad</div><div id="late"></div>
<script>
document.querySelector('#late').innerHTML = '<div class="ad-banner-top ad_728x90 adsbox">late ad</div>';
</script>`;
const hits = [];
const server = http.createServer((q, r) => { hits.push(q.url); r.setHeader('content-type', 'text/html'); r.end(page); }).listen(port + 1);

const results = await Promise.all([
    ...['kJQP7kiw5Fk', '9bZkp7q19f0', 'dQw4w9WgXcQ', 'JGwWNGJdvx8'].map(async id => {
        const t = await open('https://www.youtube.com/watch?v=' + id, 14000);
        const out = await t.eval(`(() => { const p = window.ytInitialPlayerResponse, m = document.querySelector('#movie_player'), v = document.querySelector('video'); return {
            adPlacements: p?.adPlacements?.length ?? 0, playerAds: p?.playerAds?.length ?? 0, adSlots: p?.adSlots?.length ?? 0, status: p?.playabilityStatus?.status,
            adShowing: m?.classList.contains('ad-showing'), time: v?.currentTime, length: v?.duration }; })()`);
        await t.close(); return ['youtube ' + id, JSON.stringify(out)];
    }),
    (async () => {
        const t = await open(`http://potoo-test.example:${port + 1}/`, 2500);
        const out = await t.eval(`(async () => {
            const load = u => new Promise(r => { const s = document.createElement('script'); s.src = u; s.onload = () => r('loaded'); s.onerror = () => r('blocked'); document.body.append(s); });
            const get = u => fetch(u, {mode:'no-cors'}).then(() => 'loaded', () => 'blocked');
            const shown = q => getComputedStyle(document.querySelector(q)).display;
            return {
                gpt: await load('https://securepubads.g.doubleclick.net/tag/js/gpt.js'), gptIsStandIn: typeof googletag + ' ' + (window.googletag?.apiReady),
                ownAds: await Promise.all(['/piwik.js', '/plain.js'].map(async p => p + ' ' + await load(p))),
                jquery: await load('https://code.jquery.com/jquery-3.7.1.min.js'), jq: window.jQuery?.fn?.jquery,
                normalText: shown('#text'), ad: shown('.AdSense'), lateAd: shown('.ad-banner-top'),
                lookupLeaked: typeof window.lookup,
                siteCanControlBlocker: !!window.chrome?.runtime?.sendNativeMessage,
                h264: document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"') || 'no',
            }; })()`);
        out.serverSaw = hits.filter(h => h.endsWith('.js')); await t.close(); return ['local page', out];
    })(),
    (async () => {
        const t = await open('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 15000);
        await t.eval(`(v => { v.muted = true; return v.play().catch(e => String(e)); })(document.querySelector('video'))`); await sleep(6000);
        const out = await t.eval(`(() => { const p = window.ytInitialPlayerResponse, v = document.querySelector('video'), m = document.querySelector('#movie_player'); return {
            title: document.title, hasPlayerResponse: !!p, adPlacements: p?.adPlacements?.length ?? 0, playerAds: p?.playerAds?.length ?? 0, adSlots: p?.adSlots?.length ?? 0,
            logoOrAdsRemoved: !document.querySelector('ytd-ad-slot-renderer, #player-ads > *'),
            time: v?.currentTime, paused: v?.paused, error: v?.error?.message, adShowing: m?.classList.contains('ad-showing'),
            enforcement: !!document.querySelector('ytd-enforcement-message-view-model'), consent: location.host }; })()`);
        await t.shot(`target/youtube-${port}.png`); await t.close(); return ['youtube', out];
    })(),
    (async () => {
        const t = await open('https://www.spiegel.de/', 12000);
        const out = { title: await t.eval('document.title'), url: await t.eval('location.href'), requests: t.requests, adHosts: await t.eval(`[...new Set(performance.getEntriesByType('resource').map(e => new URL(e.name).host))].length`), blocked: t.blocked.size, samples: [...t.blocked].slice(0, 6).map(u => u?.slice(0, 80)) };
        await t.shot(`target/spiegel-${port}.png`); await t.close(); return ['spiegel', out];
    })(),
]);
for (const [name, out] of results) console.log(name, out);
server.close();
// Only checks that do not depend on the network or on other people's sites decide the result.
const local = results.find(([name]) => name === 'local page')[1];
const ok = local.ad === 'none' && local.lateAd === 'none' && local.normalText === 'block'
    && local.serverSaw?.join() === '/plain.js' && local.siteCanControlBlocker === false;
console.log(ok ? 'E2E OK' : 'E2E FAILED');
process.exit(ok ? 0 : 1);
