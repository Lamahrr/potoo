// node open.mjs <port> <potoo|cdp> <url>...: opens each URL in its own tab and waits until all have loaded.
const [port, how, ...urls] = process.argv.slice(2);
const list = async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const call = (ws, method, params = {}) => new Promise(r => { const id = ++last; const on = ({ data }) => { const m = JSON.parse(data); if (m.id === id) { ws.removeEventListener('message', on); r(m.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id, method, params })); });
const open = async url => { const ws = new WebSocket(url); await new Promise(r => ws.onopen = r); return ws; };
let last = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (how === 'potoo') {
    const shell = (await list()).find(t => t.url === 'potoo://shell/');
    const ws = await open(shell.webSocketDebuggerUrl);
    for (const url of urls) { await call(ws, 'Runtime.evaluate', { expression: `send('go', ${JSON.stringify({ url, newTab: true })})` }); await sleep(1500); }
    ws.close();
} else {
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const ws = await open(webSocketDebuggerUrl);
    for (const url of urls) { await call(ws, 'Target.createTarget', { url }); await sleep(1500); }
    ws.close();
}
// Waits for every page to be complete, at most 40 s
const until = Date.now() + 40_000;
for (const t of await list()) {
    if (t.type !== 'page' || !t.url.startsWith('http')) continue;
    while (Date.now() < until) {
        try { const ws = await open(t.webSocketDebuggerUrl); const r = await call(ws, 'Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }); ws.close(); if (r?.result?.value === 'complete') break; } catch {}
        await sleep(500);
    }
}
console.log((await list()).filter(t => t.type === 'page' && t.url.startsWith('http')).length);
