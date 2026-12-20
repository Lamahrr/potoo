// After a restart: are all tabs back, and is only the shown one loaded? Started by tools/test-neu.sh.
import fs from 'node:fs';
const [port, data] = process.argv.slice(2);
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(list.find(t => t.url === 'potoo://shell/').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
const answer = new Promise(r => ws.onmessage = ({ data }) => r(JSON.parse(data).result.result.value));
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'JSON.stringify(state.tabs)' } }));
const tabs = JSON.parse(await answer), expected = JSON.parse(fs.readFileSync(`${data}/expected`));
const loaded = list.filter(t => t.type === 'page' && t.url.startsWith('http')).length;
const good = tabs.length === expected.length && tabs.filter(t => t.asleep).length === tabs.length - 1 && tabs[0].pinned && loaded === 1;
console.log(good ? 'ok     tabs are back, only the shown one is loaded' : `FAILED restored ${JSON.stringify(tabs)}, loaded ${loaded}, expected ${JSON.stringify(expected)}`);
process.exit();
