// Tests popups, downloads, permission questions and the search on the page of the new interface. Started by tools/test-neu.sh.
import fs from 'node:fs';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
const [part, port, data, shots] = process.argv.slice(2), folder = `${data}/Downloads`;
const base = `http://127.0.0.1:${port}`, sitePort = Number(port) + 1, site = `http://potoo-test.example:${sitePort}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const picture = name => execFileSync('import', ['-window', 'root', `${shots}/neu-${name}.png`]);

const pages = {
    '/': `<title>Start</title><h1>Start</h1><script>
        let answer = ''; addEventListener('message', e => answer = e.data);
        const login = () => open('/login', 'login', 'width=500,height=600');</script>`,
    '/login': `<title>Anmelden</title><h1>Anmelden</h1><script>
        const done = () => { opener.postMessage('angemeldet', '*'); close(); };</script>`,
};
pages['/suche'] = `<title>Suche</title>${'<p>Ein Apfel am Tag</p><p>Birne</p>'.repeat(40)}<p>Pflaume</p>`;
pages['/eigene'] = `<title>Eigene</title><script>let hits = 0; addEventListener('keydown', e => { if (e.ctrlKey && e.key === 'f') { e.preventDefault(); hits++; } });</script>Apfel`;
pages['/zweitstart'] = '<title>Zweitstart</title>';
pages['/rahmen'] = `<title>Rahmen</title><iframe allow="camera" src="${site}/kamera"></iframe>`;
pages['/kamera'] = `<title>Kamera</title><script>navigator.mediaDevices.getUserMedia({ video: true }).then(() => parent.postMessage('ja', '*'), () => parent.postMessage('nein', '*'))</script>`;
pages['/links'] = `<title>Links</title><style>body { margin: 0 } a { display: block; height: 90px; border-bottom: 1px solid }</style><a href="/ziel">Ziel</a><a href="mailto:a@example.org">Mail</a><a href="steam://run/1">Spiel</a>`;
for (const name of ['Ziel', 'Geheim', 'Eins', 'Zwei']) pages[`/${name.toLowerCase()}`] = `<title>${name}</title><h1>${name}</h1>`;
// Signing in: 'richtig…' works, everything else shows the form again.
const form = (fields, next) => `<form onsubmit="event.preventDefault(); ${next}">${fields}<button>Weiter</button></form>`;
const USER = '<input name="user" autocomplete="username">', WORD = '<input type="password" name="word">';
pages['/konto'] = `<title>Konto</title><script>let typed = ''; addEventListener('input', () => typed = [...document.querySelectorAll('input')].map(i => i.value).join('|'));</script>${form(USER + WORD, "location = document.querySelector('[type=password]').value.startsWith('richtig') ? '/eins' : '/konto?falsch'")}`;
pages['/schritt1'] = `<title>Schritt 1</title>${form(USER, "location = '/schritt2'")}`;
pages['/schritt2'] = `<title>Schritt 2</title>${form(WORD, "location = '/eins'")}`;
pages['/neu'] = `<title>Neu</title>${form(USER + WORD.replace('>', ' autocomplete="new-password">') + WORD.replace('>', ' autocomplete="new-password">'), "this.remove()")}`;
pages['/login-spaet'] = `<title>Spät</title><x-form></x-form><script>const root = document.querySelector('x-form').attachShadow({ mode: 'open' }); const zeig = () => root.innerHTML = '${form(USER + WORD, '').replaceAll("'", '')}';</script>`;
pages['/einbetten'] = '<title>Einbetten</title><script>document.write(`<iframe width=600 height=300 src="${decodeURIComponent(location.search.slice(1))}"></iframe>`)</script>';
pages['/stoert'] = `<title>Stört</title><style>body { margin: 0; font: 18px sans-serif } #kasten { height: 120px; background: #fc6 } main > div { padding: 30px }</style><script>let clicks = 0; addEventListener('click', () => clicks++, true);</script><div id="kasten">Kauf das</div><main><script>if (location.search) document.write('<div>Neu hier</div>')</script><div><p>Artikel eins</p></div><div><p>Abonniere den Brief</p></div><div><p>Artikel zwei</p></div></main>`;
pages['/sperre'] = `<title>Sperre</title><style>body { overflow: hidden } #sperre { position: fixed; inset: 0; background: #000a }</style><div style="height: 3000px">Lang</div><div id="sperre"></div><dialog><b style="display: block; width: 200px; height: 80px"><i style="display: block; height: 80px">Jetzt anmelden</i></b></dialog>`;
pages['/video'] = `<title>Video</title><video autoplay muted width="640" height="360"></video><script>const c = document.createElement('canvas'), x = c.getContext('2d'), v = document.querySelector('video'); let n = 0; c.width = 320; c.height = 180; setInterval(() => { x.fillStyle = 'hsl(' + n++ * 5 + ' 80% 50%)'; x.fillRect(0, 0, 320, 180); }, 50); v.srcObject = c.captureStream(20);</script>`;
const server = http.createServer((request, response) => {
    const path = request.url.split('?')[0];
    if (path === '/langsam') { response.setHeader('content-type', 'text/html'); response.write('<title>Langsam</title>Langsam'); return setTimeout(() => response.end(), 1500); }
    if (path === '/kopf') return response.end(request.headers['sec-gpc'] ?? 'nichts');
    if (path === '/offen') {
        // Says no to any question in advance.
        if (request.method === 'OPTIONS') { response.statusCode = 403; return response.end(); }
        response.setHeader('access-control-allow-origin', '*'); return response.end('offen');
    }
    if (pages[path]) { response.setHeader('content-type', 'text/html'); return response.end(pages[path]); }
    if (!path.startsWith('/file')) { response.statusCode = 404; return response.end(); }
    // /file/<name>?<chunks>: one chunk of 100 kB every 100 ms
    const chunks = Number(request.url.split('?')[1]);
    response.setHeader('content-disposition', `attachment; filename="${path.slice(6)}"`);
    response.setHeader('content-type', 'application/octet-stream');
    if (!path.includes('ohne')) response.setHeader('content-length', chunks * 100_000);
    let sent = 0;
    const timer = setInterval(() => {
        response.write(Buffer.alloc(100_000, 65));
        if (++sent === chunks) { clearInterval(timer); response.end(); }
    }, 100);
    response.on('close', () => clearInterval(timer));
}).listen(sitePort);

const list = async () => (await fetch(`${base}/json/list`)).json();
async function evaluate(match, expression) {
    const target = (await list()).find(t => t.type === 'page' && match(t.url));
    if (!target) throw new Error('page not found for ' + expression);
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
    const answer = new Promise(r => ws.onmessage = ({ data }) => r(JSON.parse(data)));
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, userGesture: !expression.includes('/*no click*/'), returnByValue: true } }));
    const { result } = await Promise.race([answer, sleep(3000).then(() => ({ result: {} }))]); ws.close();
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails.exception));
    return result.result?.value;
}
const shell = expression => evaluate(url => url === 'potoo://shell/', expression);
const menu = expression => evaluate(url => url === 'potoo://shell/menu', expression);
const page = expression => evaluate(url => url === `${site}/`, expression);
const act = data => shell(`potooSend(${JSON.stringify(JSON.stringify(data))})`);
const state = async () => JSON.parse(await shell('JSON.stringify(state)'));
// A real click: Chromium lets a page start only one download without one.
const load = async path => {
    await page(`document.querySelector('a')?.remove(); { const a = document.createElement('a'); a.href = '${path}'; a.textContent = 'x'; a.style = 'position:fixed;left:100px;top:300px;width:200px;height:80px;background:#ddd'; document.body.append(a); } 0`);
    await sleep(200);
    execFileSync('xdotool', ['mousemove', '250', '380', 'click', '1']);
};
const until = async (what, test, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const value = await test(); if (value) return value; }
    throw new Error('timeout: ' + what);
};
const item = async name => (await state()).downloads.find(d => d.name === name);
const reaches = (name, wanted, ms) => until(`${name} ${wanted}`, async () => (await item(name))?.state === wanted, ms);

let failed = 0;
async function test(name, run) {
    try { await run(); console.log('ok    ', name); } catch (error) { failed++; console.log('FAILED', name, '\n      ', error.message); }
}
const equal = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`); };

// Refuses connections until it has started.
// Nine browsers starting at once can take a while.
await until('shell', async () => (await list().catch(() => [])).some(t => t.url.startsWith('potoo:')), 30000);
await sleep(1000);
await act({ action: 'go', url: `${site}/`, newTab: true });
await until('start page', async () => (await state()).tabs.some(t => t.title === 'Start'));
await act({ action: 'go', url: 'about:blank', newTab: true });   // A neighbour that must not be chosen
await sleep(500);
const start = (await state()).tabs.find(t => t.title === 'Start').id;
await act({ action: 'select', id: start }); await sleep(300);

if (part === 'fenster') {
await test('text fields keep their right-click menu, buttons do not', async () => {
    const blocked = id => shell(`(() => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); $('${id}').dispatchEvent(e); return e.defaultPrevented; })()`);
    equal(await blocked('query'), false); equal(await blocked('needle'), false); equal(await blocked('place'), true);
});
await test('login window is a tab, reports back and returns', async () => {
    await page('login(); 0');
    const tab = await until('login tab', async () => (await state()).tabs.find(t => t.title === 'Anmelden'));
    equal((await state()).active, tab.id);
    equal((await state()).tabs[1].id, tab.id);
    await evaluate(url => url.endsWith('/login'), 'done(); 0');
    await until('login closed', async () => (await state()).tabs.length === 2);
    equal(await page('answer'), 'angemeldet');
    equal((await state()).active, start);
});
await test('popup without a click is blocked', async () => {
    await page('/*no click*/ navigator.userActivation.isActive ? "active" : 0');
    await sleep(5500);   // Until the last click no longer counts
    await page('/*no click*/ login(); 0'); await sleep(700);
    equal((await state()).tabs.length, 2);
});
await test('download arrives complete', async () => {
    await load('/file/klein.bin?3'); await reaches('klein.bin', 'done');
    equal(fs.statSync(`${folder}/klein.bin`).size, 300_000);
});
await test('same name gets a number', async () => {
    await load('/file/klein.bin?3'); await reaches('klein (1).bin', 'done');
    equal(fs.readdirSync(folder).sort(), ['klein (1).bin', 'klein.bin']);
});
await test('download of unknown size', async () => {
    await load('/file/ohne.bin?5'); await reaches('ohne.bin', 'done');
    equal(fs.statSync(`${folder}/ohne.bin`).size, 500_000);
});
await test('link in new tab leaves no empty tab, download survives', async () => {
    await page(`open('/file/neuertab.bin?20'); 0`);
    await reaches('neuertab.bin', 'running');
    await until('empty tab closed', async () => (await state()).tabs.length === 2);
    equal((await state()).active, start);
    await reaches('neuertab.bin', 'done');
    equal(fs.statSync(`${folder}/neuertab.bin`).size, 2_000_000);
    await sleep(500);
    // Interface, sidebar, the first tab of Chromium's window of the normal tabs, and two tabs.
    equal((await list()).filter(t => t.type === 'page').length, 5);
});
await test('pause, resume, cancel', async () => {
    await load('/file/pause.bin?60'); await reaches('pause.bin', 'running'); await sleep(800);
    const { id } = await item('pause.bin');
    await act({ action: 'download', command: 'pause', id }); await reaches('pause.bin', 'paused');
    await act({ action: 'download', command: 'resume', id }); await reaches('pause.bin', 'running');
    await act({ action: 'download', command: 'cancel', id });
    await until('entry gone', async () => !await item('pause.bin')); await sleep(300);
    equal(fs.readdirSync(folder).filter(name => name.startsWith('pause')), []);
});
await test('the sidebar opens above the page without touching it', async () => {
    await page(`globalThis.resizes = []; addEventListener('resize', () => resizes.push(innerWidth + 'x' + innerHeight)); 0`);
    const visible = () => menu('document.visibilityState').then(state => state === 'visible');
    for (let i = 0; i < 3; i++) {
        execFileSync('xdotool', ['mousemove', '28', '400']); await until('open', visible, 2000); await sleep(200);
        if (!i) picture('4b-leiste');
        execFileSync('xdotool', ['mousemove', '200', '400']); await sleep(400); equal(await visible(), true);
        execFileSync('xdotool', ['mousemove', '700', '400']); await until('closed', async () => !await visible(), 2000);
    }
    // Only passing by
    execFileSync('xdotool', ['mousemove', '28', '400', 'sleep', '0.19', 'mousemove', '700', '400']); await sleep(800); equal(await visible(), false);
    equal(await page('resizes.join()'), '');
});
await test('follows the system from light to dark and back, also after a private tab', async () => {
    const dark = () => shell(`matchMedia('(prefers-color-scheme: dark)').matches`);
    const system = scheme => fs.writeFileSync(`${data}/scheme`, scheme);
    await until('light at first', async () => await dark() === false, 4000);
    system('1'); await until('dark', async () => await dark() === true, 4000);
    const before = (await state()).active;
    await act({ action: 'go', url: `${site}/geheim`, newTab: true, private: true }); await sleep(800); await act({ action: 'closeTab', id: (await state()).active }); await sleep(500);
    await act({ action: 'select', id: before }); await sleep(300);
    system('2'); await until('light again', async () => await dark() === false, 4000);
    equal(await page(`matchMedia('(prefers-color-scheme: dark)').matches`), false);
});
await test('closing the window asks while downloading', async () => {
    await load('/file/Urlaubsvideo.mp4?300'); await reaches('Urlaubsvideo.mp4', 'running'); await sleep(1500);
    await shell('0'); picture('8-download');
    await act({ action: 'close' }); await sleep(1200);
    equal(await menu(`$('leave').hidden`), false);
    picture('9-beenden');
    await menu(`$('stay').click(); 0`); await sleep(300);
    equal(await menu(`$('leave').hidden`), true);
    await act({ action: 'close' }); await sleep(500);
    await act({ action: 'clearHistory' }); await sleep(200);
    await menu(`$('leaveAnyway').click(); 0`).catch(() => {});
    await until('browser ended', () => list().then(() => false, () => true));
});
}

const goHome = async () => { await act({ action: 'go', url: `${site}/` }); await sleep(900); };
if (part === 'fragen') {
// --- Questions ---
const asked = () => until('question', async () => (await shell(`$('ask').hidden ? '' : $('wish').textContent`)));
const noQuestion = async () => { await sleep(700); equal(await shell(`$('ask').hidden`), true); };
const reply = answer => shell(`document.querySelector('[data-answer=${answer}]').click(); 0`);
const here = site;
const camera = wanted => page(`answer = ''; navigator.mediaDevices.getUserMedia(${wanted}).then(s => { globalThis.stream = s; answer = 'ja ' + s.getTracks().length }, e => answer = e.name); 0`);
const answered = wanted => until('answer ' + wanted, async () => { const got = await page('answer'); if (got && got !== wanted) throw new Error(`${got} is not ${wanted}`); return got; });
await act({ action: 'select', id: start }); await sleep(300);

await test('camera and microphone: ask, allow, show the recording, remember', async () => {
    await camera('{ video: true, audio: true }');
    equal(await asked(), `${here} möchte deine Kamera und dein Mikrofon verwenden`);
    picture('10-frage');
    await reply('allow'); await answered('ja 2');
    await until('recording shown', () => shell(`$('place').classList.contains('live')`)); picture('11-aufnahme');
    await page('stream.getTracks().forEach(t => t.stop()); 0');
    await until('recording ended', async () => !await shell(`$('place').classList.contains('live')`));
    await camera('{ video: true }'); await answered('ja 1'); await noQuestion();
    await page('stream.getTracks().forEach(t => t.stop()); 0');
});
await test('question moves with its tab and ends with its page', async () => {
    await page(`navigator.geolocation.getCurrentPosition(() => {}, () => {}); 0`); await asked();
    const other = (await state()).tabs.find(t => t.id !== start).id;
    await act({ action: 'select', id: other }); await noQuestion();
    await act({ action: 'select', id: start }); await asked();
    await goHome(); await noQuestion();
});
await test('location: deny is remembered', async () => {
    const locate = () => page(`answer = ''; navigator.geolocation.getCurrentPosition(() => answer = 'ja', e => answer = 'Fehler ' + e.code); 0`);
    await locate(); equal(await asked(), `${here} möchte deinen Standort wissen`);
    await reply('deny'); await answered('Fehler 1');
    await locate(); await answered('Fehler 1'); await noQuestion();
});
await test('notifications: allow', async () => {
    await page(`answer = ''; Notification.requestPermission().then(p => answer = p); 0`);
    equal(await asked(), `${here} möchte dir Benachrichtigungen schicken`);
    await reply('allow'); await answered('granted');
    await page(`answer = ''; { const n = new Notification('Hallo'); n.onshow = () => answer = 'gezeigt'; n.onerror = () => answer = 'Fehler'; } 0`);
    await answered('gezeigt');
    const { app, icon } = JSON.parse(fs.readFileSync(`${data}/notifications`, 'utf8').trim().split('\n').at(-1));
    equal(app, 'Potoo'); fs.copyFileSync(icon.replace('file://', ''), `${shots}/neu-13-meldung.png`);
});
await test('menu resets the answers', async () => {
    execFileSync('xdotool', ['mousemove', '700', '600', 'click', '3']); await sleep(600); picture('12-menue');
    execFileSync('xdotool', ['key', 'Up', 'Up', 'Return']); await sleep(400);
    await camera('{ video: true }'); await asked(); await reply('deny'); await answered('NotAllowedError');
    await camera('{ video: true }'); await answered('NotAllowedError'); await noQuestion();
    equal(await page(`navigator.permissions.query({ name: 'geolocation' }).then(p => answer = p.state); 0`), 0);
    await until('location forgotten', async () => await page('answer') === 'prompt');
});
await test('embedded page is named itself and not remembered', async () => {
    const frame = () => act({ action: 'go', url: `http://localhost:${sitePort}/rahmen` });
    for (const answer of ['allow', 'later']) {
        await frame(); equal(await asked(), `${site} möchte deine Kamera verwenden`);
        await reply(answer); await sleep(300);
    }
    await goHome();
});
await test('several downloads: ask, then all arrive', async () => {
    await page(`addEventListener('click', () => { for (const n of [1, 2, 3]) setTimeout(() => { const a = document.createElement('a'); a.href = '/file/viele' + n + '.bin?2'; a.click(); }, n * 300); }, { once: true }); 0`);
    execFileSync('xdotool', ['mousemove', '700', '600', 'click', '1']);
    equal(await asked(), `${here} möchte mehrere Dateien herunterladen`);
    await reply('allow');
    for (const n of [1, 2, 3]) await reaches(`viele${n}.bin`, 'done');
});
}

if (part === 'suche') {
// --- Search on the page ---
const key = (...keys) => execFileSync('xdotool', ['key', ...keys]);
const matches = wanted => until(`matches ${wanted}`, async () => await shell(`$('matches').textContent`) === wanted, 3000)
    .catch(async error => { throw new Error(`${error.message}, but ${await shell(`$('matches').textContent`)}`); });
// The chosen match is orange, the others are yellow.
const chosen = async number => {
    const look = () => [1, 2, 3].filter(n => {
        const pixels = execFileSync('import', ['-window', 'root', '-crop', `30x1+92+${50 + (n - 1) * 68}`, '-depth', '8', 'rgb:-']);
        return [...Array(30).keys()].some(i => pixels[i * 3] > 240 && pixels[i * 3 + 1] > 100 && pixels[i * 3 + 1] < 180 && pixels[i * 3 + 2] < 90);
    }).join();
    await until(`match ${number} chosen`, () => look() === String(number), 2000).catch(error => { throw new Error(`${error.message}, but ${look()}`); });
};
await test('Ctrl+F finds, steps, reports nothing, ends', async () => {
    await act({ action: 'go', url: `${site}/suche` }); await sleep(900);
    execFileSync('xdotool', ['mousemove', '700', '46', 'click', '1']);   // The search starts where the last click was
    key('ctrl+f'); await sleep(400);
    execFileSync('xdotool', ['type', 'apfel']); await matches('1 / 40'); await chosen(1); picture('13-suche');
    key('Return'); await matches('2 / 40'); await chosen(2);
    key('shift+Return'); await matches('1 / 40');
    key('shift+Return'); await matches('40 / 40');
    key('F3'); await matches('1 / 40');
    key('ctrl+a'); execFileSync('xdotool', ['type', 'ap']); await matches('1 / 40'); await chosen(1);
    execFileSync('xdotool', ['type', 'fel']); await sleep(600); await matches('1 / 40'); await chosen(1);
    key('ctrl+a'); execFileSync('xdotool', ['type', 'kiwi']); await matches('Nichts gefunden'); picture('14-nichts');
    key('ctrl+a'); execFileSync('xdotool', ['type', 'pflaume']); await matches('1 / 1');
    key('Escape'); await sleep(300);
    equal(await shell(`[$('find').hidden, $('place').hidden].join()`), 'true,false');
    equal(await evaluate(url => url.endsWith('/suche'), 'document.hasFocus()'), true);
});
await test('search ends when the page or tab changes', async () => {
    key('ctrl+f'); await sleep(300); equal(await shell(`$('find').hidden`), false);
    await act({ action: 'go', url: `${site}/eigene` }); await until('closed', () => shell(`$('find').hidden`));
    await sleep(500);
});
await test('a page may use Ctrl+F itself', async () => {
    execFileSync('xdotool', ['mousemove', '700', '600', 'click', '1']); key('ctrl+f'); await sleep(400);
    equal(await evaluate(url => url.endsWith('/eigene'), 'hits'), 1);
    equal(await shell(`$('find').hidden`), true);
    await goHome();
});
await test('starting Potoo again opens a tab here', async () => {
    const before = (await list()).filter(t => t.type === 'page').length;
    fs.writeFileSync(`${data}/again`, '');
    await until('tab', async () => (await state()).tabs.some(t => t.title === 'Zweitstart'), 15000);
    await sleep(500);
    equal((await list()).filter(t => t.type === 'page').length, before + 1);
    const tab = (await state()).tabs.find(t => t.title === 'Zweitstart');
    await act({ action: 'closeTab', id: tab.id });
    await act({ action: 'select', id: start }); await sleep(300);
    equal(execFileSync('sh', ['-c', 'for id in $(xdotool search --onlyvisible --class potoo-browser); do xprop -id $id WM_CLASS; done | sort -u']).toString().trim(), 'WM_CLASS(STRING) = "potoo-browser", "potoo-browser"');
});
}

if (part === 'bibliothek') {
const key = (...keys) => execFileSync('xdotool', ['key', ...keys]);
const shown = async () => JSON.parse(await shell(`JSON.stringify($('library').hidden ? null : [...$('pages').children].filter(e => e.localName !== 'svg').map(e => e.matches('.page') ? e.querySelector('span').textContent : '# ' + e.textContent))`));
const shows = (what, wanted) => until(what, async () => JSON.stringify(await shown()) === JSON.stringify(wanted), 3000)
    .catch(async error => { throw new Error(`${error.message}: ${JSON.stringify(await shown())}`); });
const click = selector => shell(`document.querySelector('${selector}').click(); 0`);
const saved = () => JSON.parse(fs.readFileSync(`${data}/potoo-browser-neu/bookmarks.json`)).map(b => b.title);
const active = async () => { const s = await state(); return s.tabs.find(t => t.id === s.active); };
await act({ action: 'select', id: start }); await sleep(300);
execFileSync('xdotool', ['mousemove', '700', '600', 'click', '1']);

await test('Ctrl+D sets and removes a bookmark', async () => {
    key('ctrl+d'); await until('marked', async () => (await active()).marked); equal(saved(), ['Start']);
    key('ctrl+d'); await until('not marked', async () => !(await active()).marked); equal(saved(), []);
    await click('#mark'); await until('marked', async () => (await active()).marked);
});
await test('library opens above the page and closes again', async () => {
    key('ctrl+shift+o'); await shows('bookmarks', ['Start']); equal(await page('document.visibilityState'), 'hidden');
    key('Escape'); await shows('closed', null);
    await until('page visible', async () => await page('document.visibilityState') === 'visible');
    equal(await page('document.hasFocus()'), true);
});
await test('Brave: says if there is nothing, then takes over folders without doubles', async () => {
    key('ctrl+shift+o'); await shows('bookmarks', ['Start']);
    await click('#importBrave'); await until('note', async () => (await shell(`$('note').textContent`)).includes('keine Lesezeichen'));
    const brave = `${data}/home/.var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser/Default`;
    const url = (name, url) => ({ type: 'url', name, url });
    fs.mkdirSync(brave, { recursive: true });
    fs.writeFileSync(`${brave}/Bookmarks`, JSON.stringify({ roots: {
        bookmark_bar: { type: 'folder', children: [url('Suche', `${site}/suche`), url('Doppelt', `${site}/`), { type: 'folder', name: 'Arbeit', children: [url('Eigene', `${site}/eigene`)] }] },
        other: { type: 'folder', children: [url('<b>Fremd</b>', 'https://fremd.example/')] } } }));
    await click('#importBrave'); await until('note', async () => (await shell(`$('note').textContent`)) === '3 Lesezeichen übernommen.');
    await shows('imported', ['Start', 'Suche', '# Arbeit', 'Eigene', '# Weitere Lesezeichen', '<b>Fremd</b>']);
    picture('15-lesezeichen');
    await click('#importBrave'); await until('note', async () => (await shell(`$('note').textContent`)).includes('schon da'));
});
await test('filter, open with a click, remove', async () => {
    execFileSync('xdotool', ['type', 'arbeit']); await shows('filtered', ['# Arbeit', 'Eigene']);
    await click('.page .open'); await until('opened', async () => (await active()).title === 'Eigene'); await shows('closed', null);
    key('ctrl+shift+o'); await shows('all', ['Start', 'Suche', '# Arbeit', 'Eigene', '# Weitere Lesezeichen', '<b>Fremd</b>']);
    await click('.page:last-child .x'); await shows('removed', ['Start', 'Suche', '# Arbeit', 'Eigene']);
});
await test('another tab or the search closes the library', async () => {
    const before = (await state()).active;
    key('ctrl+Tab'); await until('other tab', async () => (await state()).active !== before); await shows('closed', null);
    await act({ action: 'select', id: before }); await sleep(300);
    key('ctrl+h'); await until('open', shown); key('ctrl+l'); await shows('closed', null);
    execFileSync('xdotool', ['type', 'suche']); await until('suggestion', () => shell(`[...document.querySelectorAll('.result small')].some(e => e.textContent === 'Lesezeichen')`));
    await sleep(1100);   // The history counts in seconds
    await act({ action: 'go', url: `${site}/suche` }); key('Escape'); await until('loaded', async () => (await active()).title === 'Suche');
    key('ctrl+h'); await until('open', shown); key('ctrl+f'); await sleep(400);
    equal(await shell(`[view, $('find').hidden, document.activeElement.id, document.hasFocus()].join()`), ',false,needle,true'); key('Escape'); await sleep(300);
});
await test('extensions: list with translated name, open its page', async () => {
    const folder = `${data}/potoo-browser-neu/profile/Default/Extensions/${'a'.repeat(32)}/1.0_0`;
    fs.mkdirSync(`${folder}/_locales/en`, { recursive: true });
    fs.writeFileSync(`${folder}/manifest.json`, JSON.stringify({ name: '__MSG_appName__', version: '1.0', default_locale: 'en', action: { default_popup: 'p.html' } }));
    fs.writeFileSync(`${folder}/_locales/en/messages.json`, JSON.stringify({ appname: { message: 'Probe' } }));
    key('ctrl+h'); await until('open', shown); await click('[data-view=extensions]'); await shows('extensions', ['Probe']); picture('17-erweiterungen');
    // Pinned, it has a button in the bar, also after a restart of the list; unpinned, it is gone.
    await click('#pages .page .edit'); await until('pinned', async () => (await state()).pinned?.length === 1);
    equal(await shell(`[...document.querySelectorAll('#pinned button')].map(b => b.title).join()`), 'Probe');
    await click('#pages .page .edit'); await until('unpinned', async () => (await state()).pinned?.length === 0);
    key('Escape'); await shows('closed', null);
    fs.rmSync(`${folder}/../`, { recursive: true });
});
await test('F12 opens the developer tools, closing them keeps Potoo', async () => {
    key('F12');
    const tools = await until('developer tools', async () => (await list()).find(t => t.url.startsWith('devtools://')));
    await sleep(800); picture('18-f12');
    await fetch(`${base}/json/close/${tools.id}`); await until('closed', async () => !(await list()).some(t => t.url.startsWith('devtools://')));
    execFileSync('xdotool', ['mousemove', '700', '600', 'click', '1']); await sleep(300);
});
await test('history: latest first, remove one, clear all after asking', async () => {
    key('ctrl+h'); await shows('history', ['# Heute', 'Suche', 'Eigene', 'Start']); picture('16-verlauf');
    await click('.page .x'); await shows('one gone', ['# Heute', 'Eigene', 'Start']);
    await click('#clearHistory'); await sleep(300); equal((await shown()).length, 3);
    await click('#clearHistory'); await shows('empty', ['# Noch keine besuchten Seiten.']);
    equal(JSON.parse(fs.readFileSync(`${data}/potoo-browser-neu/history.json`)), []);
});
}
if (part === 'komfort') {
const key = (...keys) => execFileSync('xdotool', ['key', ...keys]);
const type = text => execFileSync('xdotool', ['type', text]);
const mouse = (...args) => execFileSync('xdotool', args.map(String));
const titles = async () => (await state()).tabs.map(t => t.title);
const tabs = wanted => until(`tabs ${wanted}`, async () => JSON.stringify(await titles()) === JSON.stringify(wanted)).catch(async error => { throw new Error(`${error.message}, but ${JSON.stringify(await titles())}`); });
const active = async () => (s => s.tabs.find(t => t.id === s.active)?.title)(await state());
const settings = async () => JSON.parse(fs.readFileSync(`${data}/potoo-browser-neu/settings.json`));
const inPage = (path, expression) => evaluate(url => url === site + path, expression);
const close = async title => { const tab = (await state()).tabs.find(t => t.title === title); await act({ action: 'closeTab', id: tab.id }); await sleep(300); };
await act({ action: 'closeTab', id: (await state()).tabs[1].id }); await sleep(300);
await act({ action: 'go', url: `${site}/links` }); await tabs(['Links']);

await test('Ctrl+click and middle click open a tab behind, the menu too', async () => {
    mouse('mousemove', 300, 70, 'keydown', 'ctrl', 'click', 1, 'keyup', 'ctrl'); await tabs(['Links', 'Ziel']);
    mouse('click', 2); await tabs(['Links', 'Ziel', 'Ziel']); equal(await active(), 'Links');
    key('ctrl+shift+Tab'); await sleep(300); await close('Ziel'); await close('Ziel'); await tabs(['Links']);
    mouse('mousemove', 300, 70, 'click', 3); await sleep(500); picture('20-linkmenu'); key('Down', 'Return'); await tabs(['Links', 'Ziel']); equal(await active(), 'Links');
    await close('Ziel');
});
await test('copy a link and paste it', async () => {
    mouse('mousemove', 300, 70, 'click', 3); await sleep(500); key('Down', 'Down', 'Down', 'Return'); await sleep(900);
    key('ctrl+l'); await sleep(700); key('ctrl+a', 'ctrl+v'); await sleep(400);
    equal(await shell(`$('query').value`), `${site}/ziel`); key('Escape'); await sleep(300);
});
await test('mail link goes to the mail program, others only after asking', async () => {
    const opened = () => fs.existsSync(`${data}/opened`) ? fs.readFileSync(`${data}/opened`, 'utf8').trim().split('\n') : [];
    mouse('mousemove', 300, 160, 'click', 1); await until('mail', () => opened().includes('mailto:a@example.org'));
    mouse('mousemove', 300, 250, 'click', 1); const asked = await until('question', async () => (await state()).tabs[0].question);
    equal(asked.wish, 'ein anderes Programm öffnen (steam-Link)'); equal(opened().length, 1); picture('21-programm');
    await shell(`document.querySelector('[data-answer=allow]').click()`); await until('steam', () => opened().includes('steam://run/1'));
    equal(await active(), 'Links');
});
await test('no account list by Chromium, it crashes the browser', async () => {
    equal(await inPage('/links', `isSecureContext + ' ' + typeof IdentityCredential`), 'true undefined');
});
await test('pages learn that tracking is not wanted', async () => {
    equal(await inPage('/links', 'navigator.globalPrivacyControl'), true);
    equal(await evaluate(url => url === `${site}/links`, `(window.r = null, fetch('/kopf').then(r => r.text()).then(t => r = t), 0)`), 0);
    equal(await until('header', () => inPage('/links', 'r')), '1');
    // Reading another site must not need that site's permission just because of the header.
    await inPage('/links', `(window.o = null, fetch('http://andere.example:${sitePort}/offen', { credentials: 'omit' }).then(r => r.text()).then(t => o = t, e => o = String(e)), 0)`);
    equal(await until('cors', () => inPage('/links', 'o')), 'offen');
});
await test('a finished update waits for a restart', async () => {
    // Without a program in it, tools/start.sh would never take this folder.
    const ready = new URL('../dist-next/.fertig', import.meta.url);
    const made = !fs.existsSync(new URL('../dist-next', import.meta.url));
    fs.mkdirSync(new URL('../dist-next', import.meta.url), { recursive: true }); fs.writeFileSync(ready, '');
    try {
        await act({ action: 'openSettings' }); await sleep(600);
        const text = await shell(`$('pages').textContent`);
        if (!text.includes('Update bereit') || !text.includes('Jetzt neu starten')) throw new Error('not shown: ' + text.slice(-400));
    } finally {
        fs.rmSync(made ? new URL('../dist-next', import.meta.url) : ready, { recursive: true, force: true });
    }
    key('Escape'); await sleep(300);
});
await test('private tab: own cookies, no history', async () => {
    await inPage('/links', `document.cookie = 'a=1; max-age=999'; 0`);
    key('ctrl+shift+n'); await sleep(700); picture('22-privat'); type(`${site.slice(7)}/geheim`); await sleep(400);
    equal(await shell(`$('secret').hidden`), false); key('Return'); await tabs(['Links', 'Geheim']);
    equal((await state()).tabs.map(t => t.private), [false, true]);
    equal(await inPage('/geheim', 'document.cookie'), ''); picture('23-privat');
    await inPage('/geheim', `document.cookie = 'b=2; max-age=999'; 0`); await sleep(2300);
    for (const name of ['history.json', 'tabs.json']) equal(fs.readFileSync(`${data}/potoo-browser-neu/${name}`, 'utf8').includes('geheim'), false);
    await close('Geheim');
    await act({ action: 'go', url: `${site}/geheim`, newTab: true, private: true }); await tabs(['Links', 'Geheim']);
    equal(await inPage('/geheim', 'document.cookie'), ''); await close('Geheim');
    equal(await inPage('/links', 'document.cookie'), 'a=1');
});
await test('tab menu: pin, mute, duplicate; recently closed', async () => {
    for (const name of ['eins', 'zwei']) { await act({ action: 'go', url: `${site}/${name}`, newTab: true }); await sleep(500); }
    await tabs(['Links', 'Eins', 'Zwei']);
    mouse('mousemove', 28, 105, 'click', 3); await until('menu', () => menu(`!$('tabMenu').hidden`)); await sleep(300); picture('24-tabmenu');
    await menu(`document.querySelector('#tabMenu [data-command=pin]').click()`); await tabs(['Eins', 'Links', 'Zwei']);
    const id = (await state()).tabs[0].id;
    await act({ action: 'moveTab', id, index: 2 }); await tabs(['Eins', 'Links', 'Zwei']);
    await act({ action: 'tab', id, command: 'mute' }); await until('muted', async () => (await state()).tabs[0].muted); picture('25-angeheftet');
    await act({ action: 'tab', id, command: 'duplicate' }); await until('copy', async () => (await titles()).filter(t => t === 'Eins').length === 2);
    for (const other of (await state()).tabs.filter(tab => tab.id !== id)) await act({ action: 'closeTab', id: other.id });
    await tabs(['Eins']);
    equal((await state()).closed.map(tab => tab.title).slice(0, 3).join(), 'Zwei,Links,Eins');
    await act({ action: 'page', command: 'reopen', index: 1 }); await tabs(['Eins', 'Links']);
    equal((await state()).closed.map(tab => tab.title).slice(0, 2).join(), 'Zwei,Eins');
    for (const other of (await state()).tabs.filter(tab => tab.id !== id)) await act({ action: 'closeTab', id: other.id });
    await tabs(['Eins']);
});
await test('a tab falls asleep and wakes up; closing can be undone', async () => {
    const before = (await state()).tabs.length;
    await act({ action: 'go', url: `${site}/links`, newTab: true }); await sleep(1500);
    const tab = (await state()).tabs.at(-1);
    await act({ action: 'select', id: (await state()).tabs[0].id }); await sleep(300);
    await act({ action: 'sleepTab', id: tab.id }); await sleep(500);
    equal((await state()).tabs.find(t => t.id === tab.id).asleep, true);
    await act({ action: 'select', id: tab.id }); await sleep(1500);
    equal((await state()).tabs.find(t => t.id === tab.id).asleep, false);
    equal(await inPage('/links', 'location.pathname'), '/links');
    await act({ action: 'closeTab', id: tab.id }); await sleep(400);
    equal(await shell(`!$('undo').hidden`), true);
    await shell(`$('undoClose').click()`); await sleep(1500);
    equal((await state()).tabs.length, before + 1);
    equal(await shell(`$('undo').hidden`), true);
    await act({ action: 'closeTab', id: (await state()).tabs.at(-1).id }); await sleep(300);
});
await test('drag a tab to another place', async () => {
    for (const name of ['zwei', 'links']) { await act({ action: 'go', url: `${site}/${name}`, newTab: true }); await sleep(500); }
    await tabs(['Eins', 'Zwei', 'Links']);
    mouse('mousemove', 28, 160); await sleep(700);
    const y = await menu(`(r => r.map(r => r.getBoundingClientRect().top + 60))([...document.querySelectorAll('#tabs .row')])`);
    mouse('mousemove', 120, y[1]); await sleep(150); mouse('mousedown', 1); await sleep(250);
    for (let at = y[1]; at <= y[2] + 12; at += 8) { mouse('mousemove', 120, Math.round(at)); await sleep(40); }
    mouse('mouseup', 1); await tabs(['Eins', 'Links', 'Zwei']); mouse('mousemove', 700, 600); await sleep(600);
});
await test('keys still work after a click into the sidebar', async () => {
    mouse('mousemove', 28, 160); await sleep(600); mouse('mousemove', 120, 115, 'click', 1); await sleep(200); mouse('mousemove', 700, 600); await sleep(700);
    key('ctrl+Tab'); await sleep(300); equal(await active(), 'Zwei');
    mouse('mousemove', 28, 160); await sleep(600); mouse('mousemove', 120, 205, 'click', 1); await sleep(200); mouse('mousemove', 700, 600); await sleep(700);
    type('abc'); await sleep(300); equal(await shell(`$('query').value`), 'abc'); key('Escape'); await sleep(300);
});
await test('tab menu: Esc closes it, then the keys reach the page again', async () => {
    mouse('mousemove', 28, 160, 'click', 3); await sleep(700);
    equal(await menu(`!$('tabMenu').hidden`), true);
    key('Escape'); await sleep(300);
    equal(await menu(`$('tabMenu').hidden`), true);
    mouse('mousemove', 700, 600); await sleep(700);
    key('ctrl+f'); await sleep(400); equal(await shell(`!$('find').hidden`), true);
    key('Escape'); await sleep(300);
});
await test('settings: search engine, theme, switches', async () => {
    key('ctrl+comma'); await until('page', () => shell(`!!document.querySelector('.setting')`)); await sleep(900); picture('26-einstellungen');
    const choose = (name, value) => shell(`(e => { e.value = '${value}'; e.dispatchEvent(new Event('change')); })(document.querySelector('select[aria-label=${name}]'))`);
    await choose('Suchmaschine', 'duckduckgo'); await sleep(300);
    const flip = name => shell(`document.querySelector('.switch[aria-label="${name}"]').click()`);
    await flip('Speicherort erfragen'); await sleep(300); await flip('Speicherort erfragen'); await sleep(300);
    await flip('Cookies von Drittanbietern'); await sleep(300);
    equal(await settings(), { antics: true, askFolder: false, autoMini: false, home: 'woods', restore: true, search: 'duckduckgo', sleepTabs: true, theme: 'system', thirdParty: true });
    const dark = () => shell(`matchMedia('(prefers-color-scheme: dark)').matches`);
    await choose('Aussehen', 'light'); await until('light', async () => !(await dark())); await sleep(500); picture('27-hell');
    equal(await inPage('/links', `matchMedia('(prefers-color-scheme: dark)').matches`), false);
    await choose('Aussehen', 'dark'); await until('dark', dark);
    await shell(`$('pages').scrollTop = 9999`); await sleep(300); picture('28-einstellungen-unten');
    key('Escape'); await sleep(300); key('ctrl+t'); await sleep(500); type('roter apfel'); await sleep(400);
    equal(await shell(`results[0].note + ' ' + results[0].url`), 'Suche mit DuckDuckGo https://duckduckgo.com/?q=roter+apfel');
    key('Escape'); await sleep(300);
});
await test('the bird moves: eight homes and a new one every day', async () => {
    const saved = () => JSON.parse(fs.readFileSync(`${data}/potoo-browser-neu/settings.json`, 'utf8')).home, scene = () => shell(`$('palette').dataset.home`);
    key('ctrl+comma'); await until('homes', () => shell(`document.querySelectorAll('.homes button').length === 9`));
    equal(await shell(`document.querySelector('.homes [aria-checked=true]').textContent`), 'Wald');
    await shell(`document.querySelector('.homes').scrollIntoView({ block: 'center' })`); await sleep(400); picture('29-orte');
    await shell(`[...document.querySelectorAll('.homes button')].find(b => b.textContent === 'Stadt').click()`);
    await until('city', async () => await scene() === 'city' && saved() === 'city');
    equal(await shell(`document.querySelector('.homes [aria-checked=true]').textContent`), 'Stadt');
    for (const bad of ['moon', '', 5, true, null]) await act({ action: 'set', name: 'home', value: bad }); await sleep(300); equal(saved(), 'city');
    key('Escape'); await sleep(300); key('ctrl+t'); await sleep(700);
    // Every one is drawn, without a broken number, and stands right under the box
    for (const home of Object.keys(JSON.parse(await shell(`JSON.stringify(HOMES.names)`)))) {
        await act({ action: 'set', name: 'home', value: home }); await until(home, async () => await scene() === home); await sleep(200);
        equal(await shell(`(() => { const paths = [...document.querySelectorAll('#sky .woods path, #stand path')], box = $('box').getBoundingClientRect(), body = document.querySelector('#stand .body')?.getBoundingClientRect();
            return paths.length >= 3 && paths.every(p => !/NaN|undefined|Infinity/.test(p.getAttribute('d')) && p.getTotalLength() > 0) && (${home === 'woods'} ? !body : body.top < box.bottom && body.bottom > innerHeight - 60 && Math.abs((body.left + body.right - box.left - box.right) / 2) < 40); })()`), true);
        picture('29-ort-' + home);
    }
    equal(await shell(`(() => { const real = Date.now, days = new Set(), at = Date; try { for (let i = 0; i < 8; i++) { globalThis.Date = class extends at { constructor() { super(2026, 9, 20 + i, 0, 5); } }; days.add(HOMES.today('daily')); } } finally { globalThis.Date = at; } return days.size; })()`), 8);
    await act({ action: 'set', name: 'home', value: 'daily' }); await until('daily', async () => saved() === 'daily' && await scene() === await shell(`HOMES.today('daily')`));
    await act({ action: 'set', name: 'home', value: 'woods' }); await until('woods', async () => await scene() === 'woods');
    key('Escape'); await sleep(300);
});
await test('sites without the blocker can be seen and changed back', async () => {
    await act({ action: 'shield' }); await sleep(500); key('ctrl+comma'); await sleep(600);
    equal(await shell(`[...document.querySelectorAll('.setting span')].some(s => s.textContent === 'potoo-test.example')`), true);
    await shell(`[...document.querySelectorAll('.setting')].find(s => s.textContent.startsWith('potoo-test.example')).querySelector('button').click()`); await sleep(500);
    equal((await state()).tabs.some(t => t.off), false);
});
await test('deleting cookies', async () => {
    const button = `[...document.querySelectorAll('.setting')].find(s => s.textContent.startsWith('Cookies und')).querySelector('button').click()`;
    await shell(button); await sleep(300); equal(await inPage('/links', 'document.cookie'), 'a=1');
    await shell(button); await until('gone', async () => await inPage('/links', 'document.cookie') === '');
    equal(fs.existsSync(`${data}/potoo-browser-neu/clear-sites`), true);
    key('Escape'); await sleep(300);
});
await test("printing shows Chromium's dialog, also when the page asks for it", async () => {
    const dialog = async () => (await list()).some(t => t.url.startsWith('chrome://print'));
    await act({ action: 'select', id: (await state()).tabs.find(t => t.title === 'Links').id }); await sleep(400);
    key('ctrl+p'); await until('first', dialog); await sleep(1500); picture('29-drucken');
    key('Escape'); await until('closed', async () => !(await dialog()));
    await inPage('/links', 'setTimeout(print); 0'); await until('second', dialog); await sleep(800);
    key('Escape'); await until('closed again', async () => !(await dialog()));
    equal(await inPage('/links', 'document.title'), 'Links');
});
await test('the bird follows the text', async () => {
    key('ctrl+t'); await sleep(600); equal(await shell(`$('palette').classList.contains('scene')`), true); picture('30-start');
    type('das hier ist ein ziemlich langer text'); await sleep(250); picture('31-tippen');
    if (!(parseFloat(await shell(`$('palette').style.getPropertyValue('--walk')`)) > 50)) throw new Error('did not walk');
    key('Escape'); await sleep(300);
});
await test('crashed page loads again', async () => {
    await act({ action: 'go', url: `${site}/zwei` }); await sleep(800); await inPage('/zwei', 'window.old = 1; 0');
    // All of them, so the interface itself has to come back too.
    const all = execFileSync('ps', ['-eo', 'pid,ppid,args']).toString().split('\n').map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean);
    const top = all.find(p => p[3].includes(`--remote-debugging-port=${port}`) && !p[3].includes('--type='))[1];
    // Pages are the children of the sandboxed zygote, two levels below the test's own browser.
    const children = pid => all.filter(p => p[2] === pid && p[3].includes('--type=zygote') && !p[3].includes('--no-zygote-sandbox'));
    const mine = children(top).flatMap(p => children(p[1])).flatMap(p => children(p[1]));
    if (!mine.length) throw new Error('no page processes found');
    for (const [, pid] of mine) process.kill(Number(pid), 'SIGKILL');
    await sleep(3000); equal(await inPage('/zwei', `document.title + window.old`), 'Zweiundefined');
    equal(await active(), 'Zwei');
});
await inPage('/zwei', `localStorage.setItem('weg', '1'); 0`);
fs.writeFileSync(`${data}/expected`, JSON.stringify(await titles()));
}
if (part === 'vogel') {
const x = (...args) => execFileSync('xdotool', args.map(String)), key = name => x('key', name), type = words => x('type', words), mouse = (...args) => x(...args);
const path = name => url => url.startsWith(`${site}${name}`);
const visible = name => evaluate(path(name), 'document.visibilityState');
const has = (selector, what = selector) => until(what, () => shell(`!!document.querySelector('${selector}')`), 4000);
// Only looks at what would be opened: the tests stay off the network.
const sentBy = async code => JSON.parse(await shell(`(() => { const real = potooSend, sent = []; potooSend = text => sent.push(JSON.parse(text)); ${code}; potooSend = real; return JSON.stringify(sent.filter(m => m.action === 'go')); })()`));
await test('about: the snack for the bird opens in a new tab', async () => {
    await act({ action: 'openSettings' }); await sleep(600);
    await shell(`document.querySelector('.about').scrollIntoView({ block: 'center' }); 0`); await sleep(400); picture('94-snack');
    equal(await sentBy(`document.querySelector('.about .snack').click()`), [{ action: 'go', url: 'https://buymeacoffee.com/lamahr', newTab: true }]);
    equal(await shell(`$('library').hidden`), true);
});
await test('the bird asks for a snack at 5,000 ads, and takes no for an answer', async () => {
    const start = (total, snack, antics = true) => shell(`state.antics = ${antics}; snackAsked = false; shell.start(${total}, 0, [], { eaten: 0 }, null, '2026-01-01', { boss: true, flight: 0, snack: ${snack} }); 0`);
    const asks = () => shell(`!!document.querySelector('#says .snack')`), file = `${data}/potoo-browser-neu/keepsakes.json`, kept = () => JSON.parse(fs.readFileSync(file, 'utf8')).snack;
    key('ctrl+t'); await sleep(500); await until('start page', () => shell(`!!$('says').textContent`), 4000); await sleep(1500);
    await start(4999, 0); equal(await asks(), false);
    await start(5000, 3); equal(await asks(), false);
    await start(5000, 0, false); equal(await asks(), false);
    await start(5000, 0); equal(await asks(), true); await sleep(500); equal(kept(), 1); picture('95-nachtisch');
    // Not again with the next start page
    await shell(`shell.start(5001, 0, [], { eaten: 0 }, null, '2026-01-01', { boss: true, flight: 0, snack: 1 }); 0`); equal(await asks(), false);
    await start(5000, 1); await shell(`document.querySelectorAll('#says button')[1].click(); 0`); await sleep(400); equal(await asks(), false); equal(kept(), 3);
    await start(5000, 0); equal(await sentBy(`document.querySelector('#says .snack').click()`), [{ action: 'go', url: 'https://buymeacoffee.com/lamahr', newTab: true }]);
    fs.rmSync(file); await act({ action: 'go', url: `${site}/` }); await sleep(600);
});
await test('the bird greets once after an update', async () => {
    const file = `${data}/potoo-browser-neu/keepsakes.json`, says = () => shell(`$('says').textContent`), landed = /Update ist gelandet|update has landed/;
    const startPage = async () => { key('ctrl+t'); await sleep(500); await until('start page', says, 4000); await sleep(1500); return landed.test(await says()); };
    const leave = async () => { await act({ action: 'go', url: `${site}/` }); await sleep(600); };
    // The welcome of the very first start goes first: here it was long ago
    const welcomed = `${data}/potoo-browser-neu/welcomed`, before = fs.existsSync(welcomed); fs.writeFileSync(welcomed, '');
    fs.writeFileSync(file, JSON.stringify({ boss: true, flight: 7, snack: 3, version: '0.0.1' }));
    equal(await startPage(), true); picture('96-gelandet');
    const kept = JSON.parse(fs.readFileSync(file, 'utf8')); equal([kept.boss, kept.flight, kept.snack, /^\d+\.\d+\.\d+$/.test(kept.version) && kept.version !== '0.0.1', 'updated' in kept], [true, 7, 3, true, false]);
    await leave(); equal(await startPage(), false); await leave();
    fs.rmSync(file); if (!before) fs.rmSync(welcomed);
});
await test('a search flies off, the page loads meanwhile and appears', async () => {
    key('ctrl+t'); await sleep(600); type(`potoo-test.example:${sitePort}/eins`); await sleep(400); key('Return'); await sleep(250);
    equal(await shell(`!!document.querySelector('.flyer') + ' ' + flight.running`), 'true true'); picture('40-flug');
    await until('landed', async () => !(await shell('flight.running')), 3000); await sleep(200); equal(await visible('/eins'), 'visible');
    equal(await shell(`flight.running + ' ' + $('palette').hidden + ' ' + document.querySelectorAll('.flight, .wake').length`), 'false true 0');
    equal((await state()).tabs.at(-1).title, 'Eins');
});
await test('Ctrl+T in the middle of the flight', async () => {
    key('ctrl+t'); await sleep(500); type(`potoo-test.example:${sitePort}/zwei`); await sleep(400); key('Return'); await sleep(150); key('ctrl+t'); await sleep(1200);
    equal(await shell(`flight.running + ' ' + $('palette').hidden + ' ' + $('palette').classList.contains('flying')`), 'false false false');
    key('Escape'); await sleep(400); equal(await visible('/zwei'), 'visible');
});
await test('choosing an open tab does not fly', async () => {
    key('ctrl+t'); await sleep(500); type('Eins'); await sleep(500);
    const place = await shell(`results.findIndex(r => r.tab != null)`); for (let i = 0; i < place; i++) key('Down');
    key('Return'); await sleep(150); equal(await shell('flight.running'), false); await sleep(200); equal(await visible('/eins'), 'visible');
});
await test('an egg while a page loads, then it hatches', async () => {
    await act({ action: 'go', url: `${site}/langsam`, newTab: true }); await has('.egg:not(.hatched)'); picture('41-ei');
    await has('.hatched'); await sleep(800); equal(await shell(`document.querySelectorAll('.egg').length`), 0);
});
await test('blocked ads fly into the beak and are counted for today', async () => {
    await evaluate(path('/langsam'), `for (let i = 0; i < 5; i++) fetch('https://googleads.g.doubleclick.net/pagead/ads?x=' + i).catch(() => {}); 0`);
    await has('.prey'); await sleep(500); picture('42-beute'); await has('.eaten'); equal(await shell(`document.querySelector('.eaten').textContent`), '+5');
    const [day, before] = fs.readFileSync(`${data}/potoo-browser-neu/blocked-day`, 'utf8').split(' ');
    equal([day, before], [new Date().toLocaleDateString('sv'), '0']);
    key('ctrl+t'); await sleep(500); await shell('bird.full(); 0'); equal(await shell(`$('says').textContent`), 'Heute 5 gefressen.\nBin satt.'); key('Escape'); await sleep(300);
});
await test('words it knows, and only those', async () => {
    key('ctrl+t'); await sleep(500);
    for (const [words, wanted] of [['wetter berlin', 'Regenschirm'], ['pizza', 'Pizza'], ['steam', 'Controller'], ['trainieren', undefined], ['beispiel', undefined], ['brain', undefined], ['regentin', undefined], ['spotify', 'Kopfhörer'], ['katze', 'Katze']]) {
        await shell(`$('query').value = ''; $('query').dispatchEvent(new Event('input')); 0`); type(words); await sleep(250);
        if (await shell('bird.words') !== wanted) throw new Error(`${words}: ${await shell('bird.words')}`);
    }
    await shell(`$('query').value = ''; $('query').dispatchEvent(new Event('input')); 0`); equal(await shell(`document.querySelectorAll('#perch .prop').length`), 0);
    key('Escape'); await sleep(300); key('ctrl+shift+n'); await sleep(500); type('pizza'); await sleep(250); equal(await shell('bird.words'), undefined); key('Escape'); await sleep(300);
});
await test('no internet: dark, moths, and the page comes back', async () => {
    const target = (await list()).find(t => t.type === 'page' && path('/langsam')(t.url)), ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);
    const offline = yes => ws.send(JSON.stringify({ id: 2, method: 'Network.emulateNetworkConditions', params: { offline: yes, latency: 0, downloadThroughput: -1, uploadThroughput: -1 } }));
    ws.send(JSON.stringify({ id: 1, method: 'Network.enable' })); offline(true); await sleep(200);
    ws.send(JSON.stringify({ id: 3, method: 'Page.reload' }));
    await until('dark', () => shell(`dark.shown && !$('dark').hidden`)); await sleep(600); mouse('mousemove', 800, 300); await sleep(300); picture('43-dunkel');
    for (let i = 0; i < 3; i++) {
        const [x, y] = JSON.parse(await shell(`(b => JSON.stringify([b.left + b.width / 2, b.top + b.height / 2]))([...document.querySelectorAll('.catch:not(:disabled)')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[1].getBoundingClientRect())`));
        mouse('mousemove', Math.round(x), Math.round(y), 'click', 1); await sleep(700);
    }
    if (!/Falter gefangen/.test(await shell(`$('score').textContent`))) throw new Error('nothing caught');
    key('ctrl+Tab'); await sleep(400); equal(await shell('dark.shown'), false); key('ctrl+shift+Tab'); await sleep(400); equal(await shell('dark.shown'), true);
    key('ctrl+t'); await sleep(500); equal(await shell(`$('palette').hidden`), false); key('Escape'); await sleep(300); equal(await shell(`dark.shown + ' ' + $('palette').hidden`), 'true true');
    offline(false); await sleep(200); await shell(`dispatchEvent(new Event('online')); 0`);
    await until('light', async () => !(await shell('dark.shown')), 5000); await sleep(500); ws.close(); equal(await visible('/langsam'), 'visible');
});
await test('a wrong address still shows the normal error page', async () => {
    await act({ action: 'go', url: 'http://gibtsnicht.invalid/', newTab: true }); await sleep(1500); equal(await shell('dark.shown'), false);
    await act({ action: 'closeTab', id: (await state()).active }); await sleep(300);
});
await test('left alone it becomes a branch, the mouse catches it', async () => {
    key('ctrl+t'); await sleep(500); await shell('bird.camouflage(); 0'); equal(await shell('bird.mood'), 'branch'); await sleep(2700); picture('44-tarnung');
    mouse('mousemove', 500, 600); mouse('mousemove', 540, 620); await sleep(200); equal(await shell('bird.mood'), 'awake'); key('Escape'); await sleep(300);
});
await test('sun by day, moon and stars by night, in the light and the dark design', async () => {
    const look = (scheme, hour) => shell(`(() => { document.documentElement.style.colorScheme = '${scheme}'; document.querySelector('.stars').style.transition = 'none'; moveSky(new Date(2026, 5, 10, ${hour}, 30));
        const orb = getComputedStyle(document.getElementById('orb')).backgroundColor; return (orb === 'rgb(255, 207, 74)' ? 'sun' : 'moon') + getComputedStyle(document.querySelector('.stars')).opacity + ' ' + getComputedStyle(document.getElementById('palette')).backgroundImage; })()`);
    for (const scheme of ['dark', 'light']) {
        const skies = [];
        for (const [hour, orb] of [[0, 'moon1'], [8, 'sun0'], [9, 'sun0'], [18, 'sun0'], [22, 'moon1']]) { const [seen, ...sky] = (await look(scheme, hour)).split(' '); equal(seen, orb); skies.push(sky.join(' ')); }
        equal(new Set(skies).size, 4);  // Night, morning, day and evening each have their own.
    }
    await shell(`document.documentElement.style.colorScheme = ''; document.querySelector('.stars').style.transition = ''; moveSky(); 0`);
});
await test('typing potoo makes it call, a potoo- address does not', async () => {
    key('ctrl+t'); await sleep(500); type('potoo'); await sleep(300);
    equal(await shell(`bird.words + ' ' + document.querySelector('#perch .bird').classList.contains('calling')`), 'Ruf true');
    await shell(`$('query').value = ''; $('query').dispatchEvent(new Event('input')); 0`); type('potoo-test.example'); await sleep(250); equal(await shell('bird.words'), undefined);
    key('Escape'); await sleep(300);
});
await test('New Year: counting down, at midnight behind the wing, the morning after', async () => {
    equal(await shell(`[new Date(2026, 11, 31, 17), new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1, 1), new Date(2027, 0, 1, 11), new Date(2027, 0, 1, 19)].map(d => holiday(d)).join()`), ',eve,night,hangover,');
    key('ctrl+t'); await sleep(500); await shell('newYear.rehearse(); 0'); await sleep(400);
    if (!/^([7-9]|10)$/.test(await shell(`$('countdown').textContent`))) throw new Error('no countdown: ' + await shell(`$('countdown').textContent`));
    await until('midnight', () => shell(`document.querySelector('#perch .bird').classList.contains('cowering')`), 13000); picture('47-mitternacht');
    if (!/Jahr \d{4}!/.test(await shell(`$('countdown').textContent`))) throw new Error('no wishes');
    await until('over', async () => !(await shell(`document.querySelector('#perch .bird').classList.contains('cowering')`)), 17000); equal(await shell(`$('countdown').hidden`), true);
    await shell(`bird.dress('hangover'); 0`); equal(await shell(`document.querySelector('#perch .bird').classList.contains('hungover')`), true);
    key('Escape'); await sleep(300);
});
await test('the ad boss comes at 10,000 ads, once, and the medal stays', async () => {
    key('ctrl+t'); await sleep(500); await until('start page', () => shell(`!!$('says').textContent`), 4000); await sleep(1500);
    await shell(`shell.start(9999, 0, [], { eaten: 0 }, null, '2026-01-01', { boss: false, flight: 0 }); 0`); equal(await shell('boss.fighting'), false);
    await shell(`shell.start(10000, 0, [], { eaten: 0 }, null, '2026-01-01', { boss: false, flight: 0 }); 0`); equal(await shell('boss.fighting'), true); picture('48-boss');
    await shell(`new Promise(done => { const t = setInterval(() => { if (!boss.fighting) { clearInterval(t); return done(); } const pop = document.querySelector('#boss .pop'); if (pop) pop.click(); else document.querySelector('#boss .mega')?.click(); }, 100); })`);
    await until('kept', () => fs.existsSync(`${data}/potoo-browser-neu/keepsakes.json`) && JSON.parse(fs.readFileSync(`${data}/potoo-browser-neu/keepsakes.json`, 'utf8')).boss === true, 10000);
    key('Escape'); await sleep(300); key('ctrl+t'); await sleep(800);
    equal(await shell(`boss.fighting + ' ' + document.querySelector('#perch .bird').classList.contains('decorated')`), 'false true');
    key('Escape'); await sleep(300);
});
await test('the secret keys start the night flight, a record is kept', async () => {
    key('ctrl+t'); await sleep(500); for (const name of ['Up', 'Up', 'Down', 'Down', 'Left', 'Right', 'Left', 'Right', 'b', 'a']) key(name);
    await sleep(400); equal(await shell(`game.shown + ' ' + $('query').value`), 'true ');
    key('Return'); await sleep(2500); picture('49-nachtflug');
    await until('flying', () => shell('game.play.time > 1.5'));
    await shell('game.play.lives = 3; game.play.safe = 9; game.play.time = 99.9; 0'); await sleep(400); equal(await shell('game.play.over'), 'won');
    await sleep(300); if (!(JSON.parse(fs.readFileSync(`${data}/potoo-browser-neu/keepsakes.json`, 'utf8')).flight >= 25)) throw new Error('no record');
    key('Escape'); await sleep(400); equal(await shell(`game.shown + ' ' + $('palette').hidden`), 'false false');
    key('Escape'); await sleep(300);
});
await test('no antic can be tried out in the settings: they are for finding', async () => {
    key('ctrl+comma'); await until('settings', () => shell(`view === 'settings' && !!document.querySelector('#pages h2')`), 4000);
    equal(await shell(`!!document.querySelector('.tricks') + ' ' + document.querySelector('#pages').textContent.includes('Ausprobieren')`), 'false false');
    key('Escape'); await sleep(300);
});
await test('24 real tabs bend the bough, 41 make it ask for help', async () => {
    const fill = async count => { for (let i = (await state()).tabs.length; i < count; i++) await act({ action: 'go', url: 'about:blank', newTab: true }); };
    await fill(24); await sleep(1500); key('ctrl+t'); await sleep(900); picture('45-ast'); equal(await shell(`!!document.querySelector('.bough') + ' ' + !!document.querySelector('.help')`), 'true false');
    key('Escape'); await fill(41); await sleep(1500); key('ctrl+t'); await sleep(900); picture('46-hilfe'); equal(await shell(`!!document.querySelector('#perch .help')`), true); key('Escape'); await sleep(300);
});
await test('switched off, it only sits there', async () => {
    await act({ action: 'set', name: 'antics', value: false }); await act({ action: 'go', url: `${site}/langsam`, newTab: true }); await sleep(300); equal(await shell(`document.querySelectorAll('.egg').length`), 0);
    key('ctrl+t'); await sleep(600); equal(await shell(`!!document.querySelector('.bough')`), false); type('pizza'); await sleep(250); equal(await shell('bird.words'), undefined);
    await shell(`$('query').value = ''; 0`); type(`potoo-test.example:${sitePort}/ziel`); await sleep(400); key('Return'); await sleep(100); equal(await shell('flight.running'), false);
    await until('page', async () => await visible('/ziel') === 'visible', 3000);
});
}
if (part === 'anmelden') {
const x = (...args) => execFileSync('xdotool', args.map(String)), key = name => x('key', name), type = words => x('type', words);
const at = path => url => url.startsWith(`${site}${path}`);
const go = async path => { await act({ action: 'go', url: site + path }); await until('page ' + path, async () => await evaluate(at(path), 'document.readyState').catch(() => 'not there yet') === 'complete'); await sleep(700); };
const asks = async () => { const s = await state(); return s.tabs.find(t => t.id === s.active)?.question; };
const waits = kind => until(`question ${kind}`, async () => { const q = await asks(); return (q?.login ?? null) === kind && (q ?? true); }, 4000);
const answer = (what, who) => shell(`${who === undefined ? '' : `$('who').value = ${who};`} document.querySelector('#ask [data-answer=${what}]').click(); 0`);
const values = path => evaluate(at(path), `JSON.stringify([...document.querySelectorAll('input')].map(i => i.value))`);
const fill = (path, user, word) => evaluate(at(path), `document.querySelector('[name=user]').value = '${user}'; document.querySelector('[type=password]').value = '${word}'; document.querySelector('button').click(); 0`);
const file = () => fs.readFileSync(`${data}/potoo-browser-neu/passwords.json`, 'utf8');
const vault = () => shell(`new Promise(r => { const old = shell.passwords; shell.passwords = (q, d) => { shell.passwords = old; r(d); }; send('passwords', { query: '' }); }).then(d => { window.vaultData = d; }); 0`).then(() => sleep(250)).then(() => shell('JSON.stringify(window.vaultData)')).then(JSON.parse);

await test('asks after signing in, not after a wrong password', async () => {
    await go('/konto'); equal(await asks(), null);
    await fill('/konto', 'mia', 'falsch'); await sleep(1200); equal(await asks(), null);
    await fill('/konto', 'mia', 'richtig-1'); const q = await waits('save'); equal([q.users, q.site], [['mia'], `http://potoo-test.example:${sitePort}`]);
    picture('50-merken'); equal(fs.existsSync(`${data}/potoo-browser-neu/passwords.json`), false);
    await answer('allow'); await waits(null);
    if (/mia|richtig/.test(file())) throw new Error('not encrypted');
    for (const name of ['passwords.json', 'passwords.key']) equal((fs.statSync(`${data}/potoo-browser-neu/${name}`).mode & 0o777).toString(8), '600');
});
await test('fills only after the click, and the page accepts it', async () => {
    await go('/konto'); const q = await waits('fill'); equal(q.users, ['mia']); equal(await values('/konto'), '["",""]'); picture('51-ausfuellen');
    await answer('allow'); await sleep(400); equal(await values('/konto'), '["mia","richtig-1"]'); equal(await evaluate(at('/konto'), 'typed'), 'mia|richtig-1'); await waits(null);
    await evaluate(at('/konto'), `document.querySelector('button').click(); 0`); await sleep(1300); equal(await asks(), null);
});
await test('waving it away, and Ctrl+Shift+L', async () => {
    await go('/konto'); await waits('fill'); await answer('later'); await waits(null); await sleep(2300); equal(await asks(), null);
    key('ctrl+shift+l'); await waits('fill');
});
await test('a changed password, a second account, choosing it', async () => {
    await go('/konto'); await fill('/konto', 'mia', 'richtig-2'); await waits('change'); await answer('allow'); await waits(null);
    await go('/konto'); await fill('/konto', 'tom', 'richtig-3'); await waits('save'); await answer('allow'); await waits(null);
    await go('/konto'); const q = await waits('fill'); equal(q.users.toSorted(), ['mia', 'tom']); picture('52-zwei');
    await answer('allow', q.users.indexOf('mia')); await sleep(400); equal(await values('/konto'), '["mia","richtig-2"]');
});
await test('two steps: one question is enough', async () => {
    await go('/schritt1'); await waits('fill'); await answer('allow', 0); await sleep(400); const [user] = JSON.parse(await values('/schritt1'));
    await evaluate(at('/schritt1'), `document.querySelector('button').click(); 0`); await sleep(1500); equal(JSON.parse(await values('/schritt2')), [user === 'mia' ? 'richtig-2' : 'richtig-3']);
});
await test('a form that appears later and in a shadow root', async () => {
    await go('/login-spaet'); equal(await asks(), null); await evaluate(at('/login-spaet'), 'zeig(); 0'); await waits('fill'); await answer('allow', 0); await sleep(400);
    equal(await evaluate(at('/login-spaet'), `!!document.querySelector('x-form').shadowRoot.querySelector('[type=password]').value`), true);
});
await test('never to other sites, also not when embedded', async () => {
    await act({ action: 'go', url: `http://andere.example:${sitePort}/konto` }); await sleep(1500); equal(await asks(), null);
    await act({ action: 'go', url: `http://andere.example:${sitePort}/einbetten?${encodeURIComponent(site + '/konto')}` }); await sleep(1800); equal(await asks(), null);
});
await test('a new account: makes up a password and keeps it', async () => {
    await act({ action: 'go', url: `http://andere.example:${sitePort}/neu` }); await sleep(1500); await waits('invent'); picture('53-ausdenken'); await answer('allow'); await sleep(400);
    const there = url => url.startsWith(`http://andere.example:${sitePort}`), [, one, two] = JSON.parse(await evaluate(there, `JSON.stringify([...document.querySelectorAll('input')].map(i => i.value))`));
    if (!/^(\w{4}-){3}\w{4}$/.test(one) || one !== two) throw new Error(`${one} ${two}`);
    await evaluate(there, `document.querySelector('[name=user]').value = 'neu@example.org'; document.querySelector('button').click(); 0`);
    const q = await waits('save'); equal(q.users, ['neu@example.org']); await answer('allow'); await waits(null);
});
await test('"never" is kept, private tabs save nothing', async () => {
    await act({ action: 'go', url: `http://dritte.example:${sitePort}/konto` }); await sleep(1500);
    const there = url => url.startsWith(`http://dritte.example:${sitePort}`), sign = () => evaluate(there, `document.querySelector('[name=user]').value = 'a'; document.querySelector('[type=password]').value = 'richtig'; document.querySelector('button').click(); 0`);
    await sign(); await waits('save'); await answer('deny'); await waits(null);
    await act({ action: 'go', url: `http://dritte.example:${sitePort}/konto` }); await sleep(1500); await sign(); await sleep(1300); equal(await asks(), null);
    await act({ action: 'go', url: `http://vierte.example:${sitePort}/konto`, newTab: true, private: true }); await sleep(1800);
    await evaluate(url => url.startsWith(`http://vierte.example:${sitePort}`), `document.querySelector('[name=user]').value = 'a'; document.querySelector('[type=password]').value = 'richtig'; document.querySelector('button').click(); 0`);
    await sleep(1300); equal(await asks(), null); await act({ action: 'closeTab', id: (await state()).active }); await sleep(400);
    const saved = await vault(); equal([saved.count, saved.never, JSON.stringify(saved).includes('richtig')], [3, ['dritte.example'], false]);
});
await test('the page with the passwords', async () => {
    await act({ action: 'openSettings' }); await sleep(400); await shell(`document.querySelector('[data-view=passwords]').click(); 0`); await sleep(500);
    equal(await shell(`[...document.querySelectorAll('.secretRow small')].map(e => e.textContent).join()`), 'neu@example.org,mia,tom');
    await shell(`[...document.querySelectorAll('.secretRow')][1].querySelector('.show').click(); 0`); await sleep(300); equal(await shell(`[...document.querySelectorAll('.secretRow')][1].querySelector('code').textContent`), 'richtig-2'); picture('54-passwoerter');
    await shell(`$('addLogin').click(); 0`); await sleep(200); type('www.beispiel.example/anmelden'); key('Tab'); type('ina'); key('Tab'); type('geheim123'); await sleep(200); picture('55-neu'); key('Return'); await sleep(500);
    const saved = await vault(); equal(saved.list.some(l => l.origin === 'https://www.beispiel.example' && l.user === 'ina'), true);
    await shell(`$('filter').value = 'ina'; $('filter').dispatchEvent(new Event('input')); 0`); await sleep(300); equal(await shell(`document.querySelectorAll('.secretRow').length`), 1);
    for (let i = 0; i < 2; i++) await shell(`document.querySelector('.secretRow .mini:last-child').click(); 0`); await sleep(400); equal((await vault()).count, 3);
    await shell(`$('filter').value = ''; $('filter').dispatchEvent(new Event('input')); 0`); await sleep(300);
});
await test('taking them over from Brave and Chrome, with the password stores of the system', async () => {
    await shell(`$('importBrave').click(); 0`);
    await until('imported', async () => (await shell(`$('note').textContent`)).includes('übernommen'), 5000);
    equal(await shell(`$('note').textContent`), '3 Passwörter übernommen. Eins kam nicht aus dem Passwortspeicher des Systems: im Browser exportieren, dann „Aus CSV-Datei“.');
    const shown = async user => { await shell(`[...document.querySelectorAll('.secretRow')].find(r => r.textContent.includes('${user}')).querySelector('.show').click(); 0`); await sleep(300); return shell(`[...document.querySelectorAll('.secretRow')].find(r => r.textContent.includes('${user}')).querySelector('code').textContent`); };
    equal(await shown('brave@'), 'Tagschläfer-42'); equal(await shown('kw'), 'Ast-im-Wind-3'); equal(await shown('chrome@'), 'Nachtfalter-7');
    equal(fs.existsSync(`${data}/potoo-browser-neu/import-logins.tmp`), false);
    // Brave's key from KWallet, Chrome's from the Secret Service after KWallet had none, each asked once
    const asked = fs.readFileSync(`${data}/keyring`, 'utf8');
    equal(asked.match(/kwallet read/g).length, 2); equal(asked.match(/secrets search/g).length, 1); equal(asked.includes('secrets close'), true);
});
await test('master password: set, lock, wrong, right, remove', async () => {
    const set = (...words) => shell(`(f => { [...f.querySelectorAll('input')].forEach((e, i) => e.value = ${JSON.stringify(words)}[i]); f.requestSubmit(); })(document.querySelector('.master')); 0`);
    await set('kurz', 'kurz'); await sleep(200); equal((await vault()).master, false);
    await set('langes wort', 'langes wort'); await sleep(1200); equal((await vault()).master, true); equal(fs.existsSync(`${data}/potoo-browser-neu/passwords.key`), false);
    await shell(`$('lockNow').click(); 0`); await sleep(400); equal((await vault()).state, 'locked'); picture('56-gesperrt');
    await act({ action: 'go', url: `${site}/konto` }); await shell('closeLibrary(); 0'); await sleep(1500); await waits('locked'); await answer('allow'); await sleep(600);
    type('falsch'); key('Return'); await sleep(1200); equal((await vault()).state, 'locked'); key('ctrl+a'); type('langes wort'); key('Return'); await sleep(1200); equal((await vault()).state, 'open');
    await set('falsch', '', ''); await sleep(1200); equal((await vault()).master, true); await set('langes wort', '', ''); await sleep(1200); equal((await vault()).master, false); equal((await vault()).count, 6);
    await shell('closeLibrary(); 0'); await waits('fill');
});
fs.writeFileSync(`${data}/expected`, JSON.stringify((await vault()).count));
}
if (part === 'englisch') {
// --- On an English system nothing German is left anywhere ---
const key = (...keys) => execFileSync('xdotool', ['key', ...keys]);
const GERMAN = /[äöüÄÖÜß„]|\b(und|oder|nicht|noch|kein|keine|der|die|das|dein|deine|ist|sind|wird|mit|für|auf|von|zum|Seite|Tab schließen|Lesezeichen|Verlauf|Einstellungen|Suchen|Passwort|Passwörter|Strg|Umschalt|Löschen|Werbung|Werbeblocker|Vogel|Ast|Ausprobieren|Anmelden|Erlauben|Ablehnen|Fertig|Gestern|Heute)\b/;
const leftovers = async where => {
    const texts = JSON.parse(await shell(`(() => {
        const out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        for (let node = walk.nextNode(); node; node = walk.nextNode()) {
            if (node.nodeType === Node.TEXT_NODE) { if (!node.parentElement.closest('script, style')) out.push(node.textContent); continue; }
            for (const name of ['title', 'placeholder', 'aria-label']) if (node.getAttribute(name)) out.push(node.getAttribute(name));
            for (const place of ['::before', '::after']) { const words = getComputedStyle(node, place).content; if (words.startsWith('"')) out.push(words); }
        }
        return JSON.stringify(out);
    })()`));
    const german = texts.filter(text => GERMAN.test(text));
    if (german.length) throw new Error(`${where}: ${german.slice(0, 6).join(' | ')}`);
};
await test('the start page speaks English', async () => {
    equal(await shell('EN'), true);
    key('ctrl+t'); await sleep(700); await leftovers('start'); picture('50-englisch');
    key('Escape'); await sleep(300);
});
await test('the big antics speak English too', async () => {
    const shown = selector => shell(`document.querySelector('${selector}')?.textContent ?? ''`);
    key('ctrl+t'); await sleep(600); execFileSync('xdotool', ['type', 'potoo']); await sleep(400);
    equal(await shell(`[...document.querySelectorAll('#perch .hoots text')].map(t => t.textContent).join()`), 'hoo,hoo,ho'); await leftovers('call');
    await shell(`$('query').value = ''; $('query').dispatchEvent(new Event('input')); newYear.rehearse(); 0`); await sleep(400); await leftovers('countdown');
    await until('midnight', () => shell(`document.querySelector('#perch .bird').classList.contains('cowering')`), 13000);
    if (!/^Happy New Year \d{4}!$/.test(await shown('#countdown'))) throw new Error('wishes: ' + await shown('#countdown'));
    await leftovers('midnight');
    await shell(`newYear.leave(); bird.dress('hangover'); 0`); await sleep(200); await leftovers('hangover');
    await shell(`boss.start(true); 0`); await sleep(300); equal(await shown('#boss .mega strong'), 'CONGRATULATIONS!'); await leftovers('boss');
    await shell(`boss.stop(); game.open(() => {}); 0`); await sleep(300); equal(await shown('#game .panel h2'), 'Night flight'); await leftovers('game');
    await shell(`game.close(); 0`); key('Escape'); await sleep(300);
});
await test('library and settings speak English', async () => {
    await act({ action: 'openLibrary' }); await sleep(500);
    for (const view of ['bookmarks', 'history', 'passwords', 'extensions', 'settings']) {
        await shell(`document.querySelector('[data-view=${view}]').click(); 0`); await sleep(600);
        await leftovers(view);
        equal(await shell(`$('library').hidden`), false);
        if (view === 'settings') picture('51-englisch-einstellungen');
    }
    await shell(`$('closeLibrary').click(); 0`); await sleep(300);
});
await test('menus, find and questions speak English', async () => {
    await shell(`shell.tabMenu(${start}, 100); 0`); await sleep(200); await leftovers('tab menu');
    await shell(`document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); 0`);
    await shell('shell.find(); 0'); await sleep(300); await leftovers('find'); key('Escape'); await sleep(300);
    await page(`Notification.requestPermission(); 0`);
    const wish = await until('question', async () => (await shell(`$('ask').hidden ? '' : $('wish').textContent`)));
    equal(wish, `${site} wants to send you notifications`);
    await leftovers('question'); picture('52-englisch-frage');
    await shell(`document.querySelector('[data-answer=deny]').click(); 0`); await sleep(300);
});
}
if (part === 'seiten') {
const x = (...args) => execFileSync('xdotool', args.map(String)), key = name => x('key', name);
const at = path => url => url.startsWith(`${site}${path}`);
const go = async path => { await act({ action: 'go', url: site + path }); await until('page ' + path, async () => await evaluate(at(path), 'document.readyState').catch(() => 'not there yet') === 'complete'); await sleep(500); };
const tab = async () => { const s = await state(); return s.tabs.find(t => t.id === s.active); };
const pick = async wanted => until(`picking ${wanted}`, async () => { const q = (await tab()).question; return wanted === null ? !q : q?.pick && q.count === wanted; }, 4000);
const gone = (path, id) => evaluate(at(path), `getComputedStyle(document.getElementById('${id}') ?? document.querySelector('${id}')).display === 'none'`);
const over = async (path, selector) => { const [left, top] = JSON.parse(await evaluate(at(path), `(r => JSON.stringify([r.left + r.width / 2, r.top + r.height / 2]))(document.querySelector('${selector}').getBoundingClientRect())`)); const ox = 57, oy = 41; x('mousemove', ox + left - 3, oy + top); if (!left && !top) throw new Error('not visible: ' + selector); await sleep(80); x('mousemove', ox + left, oy + top); await sleep(250); };
const saved = () => JSON.parse(fs.readFileSync(`${data}/potoo-browser-neu/hidden.json`, 'utf8'));

await test('hide: choose, click, undo, keep', async () => {
    await go('/stoert'); key('alt+x'); await pick(0); await over('/stoert', '#kasten'); picture('60-waehlen');
    x('click', 1); await pick(1); equal(await gone('/stoert', 'kasten'), true); equal(await evaluate(at('/stoert'), 'clicks'), 0);
    key('BackSpace'); await pick(0); equal(await gone('/stoert', 'kasten'), false);
    await over('/stoert', '#kasten'); x('click', 1); await pick(1); await sleep(300); picture('61-weg');
    await shell(`document.querySelector('#ask [data-answer=allow]').click(); 0`); await pick(null);
    equal(saved()['potoo-test.example'].map(r => r.s), ['#kasten']);
    await go('/stoert'); equal(await gone('/stoert', 'kasten'), true); x('click', 1); await sleep(200); equal(await evaluate(at('/stoert'), 'clicks') > 0, true);
});
await test('hide: something without a name, and not its neighbours', async () => {
    key('alt+x'); await pick(0); await over('/stoert', 'main > div:nth-of-type(2) > p'); key('Up'); await sleep(150); x('click', 1); await pick(1); key('Escape'); await pick(null);
    const there = () => evaluate(at('/stoert'), `[...document.querySelectorAll('main > div')].map(e => getComputedStyle(e).display === 'none' ? 0 : 1).join('')`);
    equal(await there(), '101'); await go('/stoert?anders'); equal(await evaluate(at('/stoert'), `document.querySelectorAll('main > div').length`), 4);
    equal(await evaluate(at('/stoert'), `[...document.querySelectorAll('main > div')].filter(e => getComputedStyle(e).display === 'none').map(e => e.innerText || e.textContent).join()`), 'Abonniere den Brief');
});
await test('hide: a layer that blocks scrolling, also above an open dialog', async () => {
    await go('/sperre'); key('alt+x'); await pick(0); await over('/sperre', '#sperre'); x('click', 1); await pick(1); key('Escape'); await pick(null);
    equal(await evaluate(at('/sperre'), `getComputedStyle(document.body).overflowY + scrollY`), 'auto0'); await evaluate(at('/sperre'), 'scrollTo(0, 300); 0'); await sleep(200); equal(await evaluate(at('/sperre'), 'scrollY > 100'), true);
    await evaluate(at('/sperre'), `document.querySelector('dialog').showModal(); 0`); key('alt+x'); await pick(0); await over('/sperre', 'dialog b'); x('click', 1); await pick(1); equal(await evaluate(at('/sperre'), `getComputedStyle(document.querySelector('dialog b')).display`), 'none'); key('Escape'); await pick(null);
});
await test('hide: private tabs keep nothing, the settings bring it back', async () => {
    const before = JSON.stringify(saved()); await act({ action: 'go', url: `http://privat.example:${sitePort}/stoert`, newTab: true, private: true }); await sleep(1500);
    key('alt+x'); await pick(0); x('mousemove', 700, 300); await sleep(100); x('mousemove', 704, 300); await sleep(200); x('click', 1); await pick(1); key('Escape'); await pick(null); equal(JSON.stringify(saved()), before); await act({ action: 'closeTab', id: (await state()).active }); await sleep(400);
    await go('/stoert'); equal(await gone('/stoert', 'kasten'), true); await act({ action: 'openSettings' }); await sleep(500);
    equal(await shell(`document.querySelector('#pages').textContent.includes('4 Sachen hast du hier ausgeblendet')`), true);
    await shell(`[...document.querySelectorAll('#pages button')].find(b => b.textContent === 'Zurückholen').click(); 0`); await sleep(400); equal(saved(), {}); equal(await gone('/stoert', 'kasten'), false); await shell('closeLibrary(); 0'); await sleep(300);
});
const video = async wanted => until(`video "${wanted}"`, async () => (await tab()).video === wanted, 5000);
await test('mini window: opens, goes on in another tab, closes', async () => {
    await go('/eins'); equal((await tab()).video, ''); await go('/video'); await video('video'); const id = (await state()).active;
    await shell(`$('mini').click(); 0`); await video('mini'); await act({ action: 'go', url: site + '/zwei', newTab: true }); await sleep(800); picture('62-mini');
    const count = () => evaluate(at('/video'), 'n'); const first = await count(); await sleep(700); equal(await count() > first, true);
    await act({ action: 'select', id }); await video('video'); await sleep(500); equal(await evaluate(at('/video'), 'v.paused'), false); key('alt+p'); await video('mini'); key('alt+p'); await video('video');
});
await test('mini window: by itself when changing tabs, and back to the tab', async () => {
    const id = (await state()).active, other = (await state()).tabs.find(t => t.id !== id).id, is = async () => (await state()).tabs.find(t => t.id === id).video;
    await act({ action: 'select', id: other }); await sleep(900); equal(await is(), 'video'); await act({ action: 'select', id }); await sleep(300);
    await evaluate(at('/video'), 'v.muted = false; 0'); await act({ action: 'set', name: 'autoMini', value: true }); await act({ action: 'select', id: other }); await until('by itself', async () => await is() === 'mini', 4000);
    await evaluate(at('/video'), 'document.exitPictureInPicture(); 0'); await until('back', async () => (await state()).active === id, 3000);
});
await test('mini window: a player of another site inside the page', async () => {
    await act({ action: 'set', name: 'autoMini', value: false }); await go(`/einbetten?${encodeURIComponent(`http://andere.example:${sitePort}/video`)}`); await video('video'); await sleep(5500); await shell(`$('mini').click(); 0`); await video('mini'); await shell(`$('mini').click(); 0`); await video('video');
});
await test('mini window: a page cannot pull its tab forward by itself', async () => {
    await go('/video'); await video('video'); await act({ action: 'go', url: site + '/zwei', newTab: true }); await sleep(800); const front = (await state()).active;
    equal(await evaluate(at('/video'), `v.paused`), false);
    await evaluate(at('/video'), `for (const name of ['enterpictureinpicture', 'leavepictureinpicture']) v.dispatchEvent(new Event(name)); 0`);
    await sleep(1500); equal((await state()).active, front);
});
}
if (part === 'erweiterungen') {
const x = (...args) => execFileSync('xdotool', args.map(String));
// The id of a test extension, from its background script.
const id = async script => (await until(script, async () => (await list()).find(t => t.url.endsWith('/' + script)))).url.split('/')[2];
const panel = expression => evaluate(url => url.endsWith('/panel.html'), expression);
const open = async () => (await list()).some(t => t.url.endsWith('/panel.html'));
const side = await id('sw.js'), popup = await id('hinter.js');

await test('side panel: opens next to the page and sees its tab', async () => {
    await act({ action: 'extensionButton', id: side });
    await until('panel', open);
    await until('tab title', async () => await panel(`document.getElementById('tab')?.textContent`).catch(() => '') === 'Start'); await sleep(400); picture('80-seitenleiste');
});
await test('side panel: clicks reach it', async () => {
    x('mousemove', 1050, 400, 'click', 1); await until('click', async () => await panel('clicks') > 0, 3000);
});
await test('side panel: X in its header closes it (Chrome draws the header itself)', async () => {
    x('mousemove', 1248, 60); await sleep(300); x('click', 1);
    await until('closed', async () => !await open(), 4000);
    await page(`window.clicks = 0; addEventListener('mousedown', () => clicks++); 0`); x('mousemove', 500, 400, 'click', 1); await sleep(300); equal(await page('clicks'), 1);
});
await test('side panel: the button opens it again', async () => {
    await act({ action: 'extensionButton', id: side }); await until('panel', open);
    await act({ action: 'extensionButton', id: side }); await until('closed', async () => !await open(), 4000);
});
await test('popup: opens and sees its tab, Esc closes it', async () => {
    const shown = async () => (await list()).some(t => t.url.endsWith('/popup.html'));
    await act({ action: 'extensionButton', id: popup }); await until('popup', shown);
    await until('tab title', async () => await evaluate(url => url.endsWith('/popup.html'), `document.getElementById('tab')?.textContent`).catch(() => '') === 'Start'); picture('81-popup');
    x('key', 'Escape'); await until('popup closed', async () => !await shown(), 4000);
});
// Background scripts fall asleep, the side panel does not: it opens the windows.
const windowsApi = code => panel(`(async () => { ${code} })()`);
await act({ action: 'extensionButton', id: side }); await until('panel', open);
// The titles of all windows that can be seen. Chromium's own ones end with "Chromium".
const windows = () => execFileSync('sh', ['-c', 'xdotool search --onlyvisible --class potoo | while read w; do xdotool getwindowname $w; done']).toString().trim().split('\n');
const sites = async () => (await state()).tabs.map(t => t.title).sort();
const page2 = `${site}/zwei`;
await test('no window of Chromium: a tab moved into one of its own comes back', async () => {
    const before = await sites();
    await windowsApi(`const [tab] = await chrome.tabs.query({ title: 'Start' }); await chrome.windows.create({ tabId: tab.id });`);
    await sleep(1800);
    equal(JSON.stringify(windows()), '["Potoo"]'); equal(JSON.stringify(await sites()), JSON.stringify(before));
    // The next tab must not get lost: Chromium looks for the window used last.
    await act({ action: 'go', url: page2, newTab: true }); await sleep(1500); equal((await state()).tabs.length, before.length + 1);
});
await test('no window of Chromium: new windows and popups of extensions become tabs', async () => {
    for (const options of ['', ", type: 'popup', width: 400, height: 300"]) {
        const before = (await state()).tabs.length;
        await windowsApi(`await chrome.windows.create({ url: '${page2}'${options} });`);
        await until('tab', async () => (await state()).tabs.length === before + 1, 4000); await sleep(1200);
        equal(JSON.stringify(windows()), '["Potoo"]'); equal((await state()).tabs.length, before + 1);
    }
});
}

if (part.startsWith('suchfilter')) {
const https = await import('node:https'), ddg = part === 'suchfilter-ddg';
const { page: results, titles, all, address, path: where, own } = await import(ddg ? './suchseiten/duckduckgo.mjs' : './suchseiten/google.mjs');
const english = part === 'suchfilter-en', word = (de, en) => english ? en : de;
const requests = [], folder = `${data}/potoo-browser-neu`, saved = () => JSON.parse(fs.readFileSync(`${folder}/search-filter.json`));
// Notes in each picture which hits can be seen
const watch = `<script>window.seen = new Set(); window.clicks = 0; addEventListener('click', () => clicks++, true); addEventListener('mousedown', () => clicks++);
    const look = () => { for (const h of document.querySelectorAll('${own.title}')) if (h.offsetHeight && getComputedStyle(h).visibility === 'visible') seen.add(h.textContent + '|' + h.closest('${own.hit}').innerText); requestAnimationFrame(look); }; look();</script>`;
https.createServer({ key: fs.readFileSync(`${data}/key.pem`), cert: fs.readFileSync(`${data}/cert.pem`) }, async (request, response) => {
    const url = new URL(request.url, address);
    // The icon is only fetched once
    if (url.pathname !== '/favicon.ico') requests.push(url.pathname + (url.pathname === where ? '' : ' ' + url.search + ' ' + JSON.stringify(request.headers)));
    if (url.pathname !== where) { fs.appendFileSync(`${data}/other-requests`, request.url + ' ' + JSON.stringify(request.headers) + '\n'); response.statusCode = 404; return response.end(); }
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.setHeader('content-security-policy', "object-src 'none'; base-uri 'self'; style-src 'unsafe-inline'");
    for (const part of results(url.searchParams.get('mode') ?? '', 'suppe', watch)) { response.write(part); await sleep(60); }
    response.end();
}).listen(sitePort + 1000);
const x = (...what) => execFileSync('xdotool', what.map(String));
const isGoogle = url => url.startsWith(address), at = expression => evaluate(isGoogle, expression);
const go = async (more = '') => {
    requests.length = 0;
    x('mousemove', 1100, 780);
    await act({ action: 'go', url: address + more });
    await sleep(600);
    await until('results', async () => await at('document.readyState').catch(() => '') === 'complete'); await sleep(900);
};
const visible = async () => JSON.parse(await at(`JSON.stringify([...document.querySelectorAll('${own.title}')].filter(h => h.offsetHeight).map(h => h.textContent))`));
const bar = async () => JSON.parse(await at(`(b => JSON.stringify(b ? [getComputedStyle(b).visibility, b.offsetHeight > 0, b.nextElementSibling.id || b.nextElementSibling.tagName] : null))(document.querySelector('potoo-search:not(${own.hit} *)'))`));
// Potoo's texts are out of reach for the page, so DevTools has to look.
const texts = async () => {
    const target = (await list()).find(t => t.type === 'page' && isGoogle(t.url)), ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);
    const answer = new Promise(r => ws.onmessage = ({ data }) => r(JSON.parse(data)));
    ws.send(JSON.stringify({ id: 1, method: 'DOM.getDocument', params: { depth: -1, pierce: true } }));
    const { result } = await answer; ws.close();
    const found = [], walk = (node, inside) => { if (inside && node.nodeType === 3) found.push(node.nodeValue); for (const child of [...node.children ?? [], ...node.shadowRoots ?? []]) walk(child, inside || node.localName === 'potoo-search'); };
    walk(result.root, false); return found;
};
const ox = 57, oy = 41;
const place = async title => JSON.parse(await at(`(r => JSON.stringify([r.left, r.top, r.right]))([...document.querySelectorAll('${own.title}')].find(h => h.textContent === ${JSON.stringify(title)}).closest('${own.hit}').getBoundingClientRect())`));
const hover = async title => { const [left, top] = await place(title); x('mousemove', ox + left + 40, oy + top + 20); await sleep(80); x('mousemove', ox + left + 44, oy + top + 22); await sleep(300); };
const press = async title => { await hover(title); const [, top, right] = await place(title); x('mousemove', ox + right + 20, oy + top + 14); await sleep(300); if (!pictured) { picture('90-seite-blockieren' + tag); pictured = true; } x('click', 1); await sleep(500); };
let pictured = false;
const turn = async () => { const [left, top] = JSON.parse(await at(`(r => JSON.stringify([r.left, r.top]))(document.querySelector('potoo-search:not(${own.hit} *)').getBoundingClientRect())`)); x('mousemove', ox + left + (english ? 160 : 218), oy + top + 10); await sleep(100); x('click', 1); await sleep(400); };
const without = all.filter(title => title !== titles[1] && title !== titles[3]), tag = word('', '-en') + (ddg ? '-ddg' : '');
let plain;

await test('search: nothing blocked, every hit stays, Potoo is hungry', async () => {
    await go(); plain = [...requests];
    equal(await visible(), all); equal(await bar(), ['visible', true, own.before]);
    if (!(await texts()).includes(word('Potoo hat noch Hunger.', 'Potoo is still hungry.'))) throw new Error((await texts()).join('|'));
});
await test('search: only one bird, even with an extension that reads along', async () => equal(await at(`document.querySelectorAll('potoo-search').length`), 1));
if (ddg) await test('search: light text on a page that is dark without saying so', async () => equal(await at(`getComputedStyle(document.querySelector('potoo-search')).colorScheme`), 'dark'));
await test('search: a click on the button blocks the site and what belongs to it', async () => {
    await at('window.clicks = 0'); await press(titles[1]);
    equal(await visible(), without); equal([saved().version, saved().on, saved().block], [1, true, ['spam.example.net']]);
    equal(await at('clicks'), 0);
    const now = await texts(); if (!now.includes(word('Potoo hat 2 Treffer verputzt.', 'Potoo ate 2 results.'))) throw new Error(now.join('|'));
    x('mousemove', 1100, 780); await sleep(300); picture('91-verputzt' + tag);
});
await test('search: blocked hits are in no picture, even when the page comes in slowly', async () => {
    await go(); equal(await visible(), without);
    const seen = JSON.parse(await at('JSON.stringify([...seen])'));
    equal(seen.filter(hit => hit.includes('spam') || hit.startsWith(titles[1]) || hit.startsWith(titles[3])), []);
    if (seen.length < 4) throw new Error('the watcher saw nothing: ' + seen);
});
await test('search: as many requests as without the filter', async () => equal(requests, plain));
await test('search: hits that come later are filtered too', async () => {
    await go('&mode=nach'); await sleep(500);
    equal(await visible(), [...without, 'Noch mehr Suppe']);
    equal(JSON.parse(await at('JSON.stringify([...seen])')).filter(hit => hit.includes('spam')), []);
    if (!(await texts()).includes(word('Potoo hat 3 Treffer verputzt.', 'Potoo ate 3 results.'))) throw new Error('wrong number');
});
await test('search: show and hide again', async () => {
    await go(); await turn(); equal(await visible(), all);
    if (!(await texts()).includes(word('Na gut, hier sind sie wieder.', 'Fine, have them back.'))) throw new Error((await texts()).join('|'));
    x('mousemove', 1100, 780); await sleep(200); picture('92-wieder-da' + tag);
});
await test('search: "allow again" on a hit that was brought back', async () => {
    await press(titles[3]); equal(saved().block, []); equal(await visible(), all);
    await press(titles[1]); equal(saved().block, ['spam.example.net']);
});
await test('search: works with the keyboard too', async () => {
    await go(); equal(await visible(), without);
    const [left, top] = await place(titles[0]); x('mousemove', ox + left + 500, oy + top + 90, 'click', 1); await sleep(200);
    await at(`(h => h.closest('a') ?? h.querySelector('a'))([...document.querySelectorAll('${own.title}')].find(h => h.textContent === ${JSON.stringify(titles[2])})).focus(); 0`); x('mousemove', 1100, 780); await sleep(200);
    await at(`(h => h.closest('a') ?? h.querySelector('a'))([...document.querySelectorAll('${own.title}')].find(h => h.textContent === ${JSON.stringify(titles[0])})).focus(); 0`); await sleep(200);
    x('key', 'Tab'); await sleep(200); x('key', 'Return'); await sleep(500);
    equal(saved().block, ['example.com', 'spam.example.net']); equal((await visible()).includes(titles[0]), false);
    await turn(); await press(titles[0]); equal(saved().block, ['spam.example.net']);
});
await test('search: with other class names the page stays as it was', async () => {
    await go('&mode=kaputt'); equal(await visible(), all); equal(await bar(), null);
    equal(await at(`document.querySelectorAll('[style]').length`), 0);
});
if (!ddg) await test('search: not on pictures, not on other pages', async () => {
    await go('&udm=2'); equal(await visible(), all); equal(await bar(), null);
});
await test('search: the page can neither read the list nor press the button', async () => {
    await go(); await hover(titles[0]);
    equal(await at(`/*no click*/(() => { const all = [...document.querySelectorAll('potoo-search')]; for (const e of all) { e.click(); e.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true })); } return all.length + ' ' + all.filter(e => e.shadowRoot).length + ' ' + Object.keys(window).filter(k => /potoo|^ask|^tell/i.test(k)).length; })()`), '2 0 0');
    await sleep(300); equal(saved().block, ['spam.example.net']);
});
await test('search: private tabs filter, but have no button', async () => {
    const before = (await state()).active; await act({ action: 'closeTab', id: before }); await act({ action: 'go', url: `${site}/geheim`, newTab: true, private: true }); await sleep(800); await go();
    equal((s => s.tabs.find(t => t.id === s.active).private)(await state()), true);
    equal(await visible(), without); await hover(titles[0]); equal(await at(`document.querySelectorAll('potoo-search').length`), 1);
    const id = (await state()).active; await act({ action: 'go', url: `${site}/`, newTab: true }); await sleep(500); await act({ action: 'closeTab', id }); await sleep(300);
});
await test('search: switch in the settings, for open pages too', async () => {
    await go(); const id = (await state()).active;
    await act({ action: 'openSettings' }); await sleep(700);
    const knob = `document.querySelector('[role=switch][aria-label*="${word('Treffer', 'results')}"]') ?? [...document.querySelectorAll('[role=switch]')].find(k => k.parentElement.textContent.includes('${word('Treffer aufräumen', 'Tidy up results')}'))`;
    await shell(`(${knob}).scrollIntoView({ block: 'center' }); 0`); await sleep(300); picture('93-einstellungen' + tag);
    await shell(`(${knob}).click(); 0`); await sleep(500);
    equal(saved().on, false); equal(await visible(), all); equal(await bar(), null);
    await go(); equal(await visible(), all); equal(await bar(), null);
    await act({ action: 'openSettings' }); await sleep(500); await shell(`(${knob}).click(); 0`); await sleep(400); equal(saved().on, true);
    await go(); equal(await visible(), without);
});
await test('search: a switch for each search engine', async () => {
    await act({ action: 'openSettings' }); await sleep(500);
    const knob = name => `[...document.querySelectorAll('[role=switch]')].find(k => k.parentElement.textContent.startsWith('${name}'))`, mine = ddg ? 'DuckDuckGo' : 'Google', other = ddg ? 'Google' : 'DuckDuckGo';
    await shell(`${knob(other)}.click(); 0`); await sleep(400); equal(await visible(), without);
    await shell(`${knob(mine)}.click(); 0`); await sleep(400); equal(saved().engines, { duckduckgo: false, google: false }); equal(await visible(), all);
    await go(); equal(await visible(), all); equal(await bar(), null);
    await act({ action: 'openSettings' }); await sleep(500); await shell(`${knob(mine)}.click(); 0`); await sleep(400); await go(); equal(await visible(), without);
});
await test('search: "allow again" in the settings', async () => {
    await act({ action: 'openSettings' }); await sleep(500);
    await shell(`[...document.querySelectorAll('button')].find(b => b.textContent === '${word('Wieder erlauben', 'Allow again')}').click(); 0`); await sleep(500);
    equal(saved().block, []); equal(await visible(), all);
});
await test('search: Chromium asks nobody behind our back', async () => equal(fs.existsSync(`${data}/other-requests`) ? fs.readFileSync(`${data}/other-requests`, 'utf8').split('\n').filter(l => l && !l.startsWith('/favicon.ico')).map(l => l.slice(0, 80)) : [], []));
await test('search: the list never holds what was searched for', async () => {
    equal(Object.keys(saved()).sort(), ['block', 'engines', 'on', 'version']);
    equal(fs.readFileSync(`${folder}/search-filter.json`, 'utf8').includes('suppe'), false);
});
}
console.log(failed ? `${failed} FAILED` : 'ALL OK');
process.exit(failed ? 1 : 0);
