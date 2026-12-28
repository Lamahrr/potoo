const port = process.argv[2];
const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
const info = await new Promise(r => { ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id === 1) r(m.result); }; ws.send(JSON.stringify({ id: 1, method: 'SystemInfo.getProcessInfo' })); });
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
console.log(JSON.stringify(Object.fromEntries(info.processInfo.map(p => [p.id, p.type]))));
ws.close();
