// The browser's own interface. `potooSend` is provided by renderer.rs; shell.rs calls the
// functions on `shell`.
'use strict';
const $ = id => document.getElementById(id);
const send = (action, data = {}) => globalThis.potooSend?.(JSON.stringify({ action, ...data }));
const on = (id, action) => $(id).addEventListener('click', () => send(action));

const menu = location.pathname === '/menu';   // See "Sidebar" below
let state = { tabs: [], active: null, downloads: [] };
let over = false;      // Search box is open above a page
let results = [], chosen = 0;
const corner = newBird();
corner.setAttribute('viewBox', '56 18 176 176');   // Only the head: the rest would be too small
$('logo').append(corner);
let hunted = { time: 0 };
let demo = false;      // An antic is being tried out from the settings
const today = () => new Date().toLocaleDateString('sv');   // 2026-12-20

const shell = globalThis.shell = {
    render(next) {
        // Another tab was chosen with the keyboard: its page now covers what was open.
        if (next.active !== state.active) { over = false; if (view && next.active !== null) hideLibrary(); }
        state = next;
        const tab = state.tabs.find(t => t.id === state.active);
        $('place').textContent = tab ? (tab.site || tab.title) : 'Potoo';
        $('place').classList.toggle('live', !!tab?.live);
        $('place').classList.toggle('insecure', !!tab?.insecure);
        $('place').classList.toggle('private', !!tab?.private);
        $('place').title = tab?.live || (tab?.insecure ? 'Nicht verschlüsselt: Andere im Netzwerk können mitlesen' : 'Suchen oder Adresse eingeben (Strg+L)');
        $('settings').classList.toggle('news', !!state.update);
        if (finding !== null && finding !== state.active) endFind(false);
        renderHeader(tab?.question);
        $('back').disabled = !tab?.back;
        $('forward').disabled = !tab?.forward;
        $('reload').disabled = !tab;
        $('mark').disabled = !tab?.site;
        $('mark').ariaPressed = String(!!tab?.marked);
        $('mark').title = tab?.marked ? 'Lesezeichen entfernen (Strg+D)' : 'Lesezeichen setzen (Strg+D)';
        $('mini').hidden = !tab?.video;
        $('mini').ariaPressed = String(tab?.video === 'mini');
        $('mini').title = tab?.video === 'mini' ? 'Video zurückholen (Alt+P)' : 'Video im Mini-Fenster (Alt+P)';
        document.body.classList.toggle('calm', !state.antics);
        renderTabs();
        const shield = $('shield');
        shield.disabled = !tab?.site;
        shield.ariaChecked = String(!!tab?.site && !tab.off);
        shield.lastElementChild.textContent = !tab?.site ? 'Blocker' : tab.off ? 'Blocker aus'
            : `${tab.blocked.toLocaleString('de-DE')} blockiert`;
        shield.title = tab?.site ? `Werbeblocker auf ${tab.site}` : '';
        renderDownloads(state.downloads);
        if (menu) return;
        // The bird in the corner sleeps where it may not hunt.
        corner.classList.toggle('asleep', !!tab?.off);
        if (tab && tab.id === hunted.id && tab.blocked > hunted.count && Date.now() - hunted.time > 20_000) {
            hunted.time = Date.now();
            if (state.antics) hunt(corner, tab.blocked - hunted.count);
            hunted.count = tab.blocked;
        }
        // What was not shown yet counts for the next meal.
        if (tab?.id !== hunted.id || tab.blocked < hunted.count) hunted = { time: 0, id: tab?.id, count: 0 };
        if (tab?.offline && state.antics) dark.show('Nochmal versuchen', () => send('reload')); else if (!demo) dark.hide();
        if (!tab && $('palette').hidden) openPalette(false);
        if (tab && !over && !flight.running) $('palette').hidden = true;
    },
    // Ctrl+L and Ctrl+T. `text` is the address to edit, or empty for a new tab.
    open(text, newTab, secret) {
        if (view) hideLibrary();
        openPalette(state.active !== null, secret, newTab);
        $('query').value = text;
        $('query').select();
        $('query').dataset.newTab = newTab ? '1' : '';
        ask();
    },
    backdrop(image) {
        if (!over) return;
        $('palette').style.setProperty('--backdrop', `url(${image})`);
        cover();
    },
    // Downloads are still running while the window is to be closed.
    confirmLeave(count) {
        $('leave').firstElementChild.textContent = count === 1 ? 'Ein Download läuft noch.' : `${count} Downloads laufen noch.`;
        $('leave').hidden = false;
    },
    menuOpen(open) {
        if (open) $('loads').classList.remove('fresh');
    },
    railLeft() {
        clearTimeout(leaveTimer);
        leaveTimer = setTimeout(() => { if (!inside) closeMenu(); }, 250);
    },
    // Ctrl+F
    find() {
        // The search field needs the focus, not the page.
        if (view || over) { if (view) hideLibrary(); over = false; $('palette').hidden = true; send('uncover', { focus: false }); }
        finding = state.active;
        renderHeader();
        $('needle').focus();
        $('needle').select();
        search();
    },
    // Ctrl+G and F3
    findNext(forward) {
        if (finding === null) send('openFind'); else search(forward, true);
    },
    found(tab, count, place, final) {
        if (tab !== finding || !$('needle').value) return;
        if (place > 0) position = place;
        // While counting, zero is not an answer yet.
        // A new search only counts. The first step goes to the nearest match, once typing has
        // paused: until then, this may still be the answer to fewer letters.
        clearTimeout(firstStep);
        if (final && count && !position) firstStep = setTimeout(search, 120, true, true);
        if (final && !count) $('matches').textContent = 'Nichts gefunden';
        else if (position && count) $('matches').textContent = `${position} / ${count.toLocaleString('de-DE')}`;
        $('find').classList.toggle('none', final && !count);
    },
    pageChanged(tab) {
        if (tab === finding) endFind(false);
    },
    openLibrary(next) {
        if (view === next) return closeLibrary();
        if (over) { over = false; $('palette').hidden = true; }
        if (!view) { $('library').hidden = false; $('filter').value = ''; send('cover'); }
        show(next);
        (next === 'settings' ? $('closeLibrary') : $('filter')).focus();
    },
    library(of, query, list, more) {
        if (of === view && query === $('filter').value) renderLibrary(list, more);
    },
    imported(count) {
        $('note').textContent = count === null ? 'In Brave sind keine Lesezeichen gespeichert.'
            : count === 0 ? 'Alle Lesezeichen aus Brave sind schon da.'
            : count === 1 ? 'Ein Lesezeichen übernommen.' : `${count} Lesezeichen übernommen.`;
        if (view) load();
    },
    passwords(query, data) { if (view === 'passwords' && query === $('filter').value) renderPasswords(data); },
    password: (origin, user, word) => showPassword(origin, user, word),
    saved(good) {
        if (view !== 'passwords') return;
        load();
        $('note').textContent = good ? 'Gespeichert.' : 'Das ließ sich nicht speichern. Stimmt die Adresse?';
    },
    invented(word) { const field = document.querySelector('.newLogin [name=password]'); if (field) { field.type = 'text'; field.value = word; } },
    unlocked(good) {
        if (view !== 'passwords') return;
        if (good) { $('note').textContent = ''; return load(); }
        const field = document.querySelector('.unlock input');
        $('note').textContent = 'Das war nicht das richtige Hauptpasswort.';
        field.disabled = false; field.select();
    },
    masterSet(good, on) {
        if (view !== 'passwords') return;
        if (good) load();
        $('note').textContent = !good ? 'Das alte Hauptpasswort stimmt nicht.' : on ? 'Hauptpasswort gesetzt. Merk es dir gut: Ohne das kommt niemand mehr an die Passwörter.' : 'Hauptpasswort entfernt.';
    },
    passwordsImported(result) {
        const [count, locked] = result ?? [0, 0];
        load();
        $('note').textContent = !result ? 'In Brave sind keine Passwörter gespeichert.'
            : (count === 1 ? 'Ein Passwort übernommen.' : count ? `${count} Passwörter übernommen.` : locked ? '' : 'Alle Passwörter aus Brave sind schon da.')
            + (locked ? ` ${locked === 1 ? 'Eins liegt' : `${locked} liegen`} im Passwortspeicher des Systems: In Brave exportieren, dann „Aus CSV-Datei“.` : '');
    },
    csvImported(count) {
        load();
        $('note').textContent = count === null ? 'In dieser Datei habe ich keine Passwörter gefunden.' : `${count} ${count === 1 ? 'Passwort' : 'Passwörter'} übernommen. Lösch die Datei jetzt, sie ist nicht verschlüsselt.`;
    },
    exported(path, good) { $('note').textContent = good ? `Gespeichert als ${path}. Nicht verschlüsselt, also danach löschen.` : 'Das hat nicht geklappt.'; },
    settings(data) { if (view === 'settings') renderSettings(data); },
    start(total, eatenToday, pages) {
        if (!$('palette').classList.contains('scene') || secret || demo || flight.running) return;
        bird.arrive(false, { eaten: total, eatenToday, open: state.tabs.length, antics: state.antics });
        $('eggs').replaceChildren(...pages.map(page => {
            const egg = make('button', '', { title: page.url }), shell = make('i', ''), letter = make('b', page.site[0].toUpperCase());
            shell.append(letter);
            if (page.icon) {
                const image = make('img', '', { src: page.icon });
                image.onload = () => letter.replaceWith(image);
            }
            egg.append(shell, make('span', page.site));
            egg.addEventListener('click', () => pick({ url: page.url }));
            return egg;
        }));
    },
    isDefault(yes) {
        if (view !== 'settings') return;
        $('makeDefault').disabled = yes;
        $('makeDefault').textContent = yes ? 'Ist Standard' : 'Als Standard festlegen';
    },
    // Something that was started on the settings page has ended.
    told(what, good) {
        const words = {
            lists: good ? 'Filterlisten sind aktuell.' : 'Filterlisten konnten nicht geladen werden.',
            update: good ? 'Nach Updates gesucht.' : 'Keine Antwort. Besteht eine Internetverbindung?',
            start: good ? 'Das Update läuft in einem eigenen Fenster.' : 'Das Update ließ sich nicht starten.',
            default: good ? 'Potoo ist jetzt dein Standardbrowser.' : 'Das hat nicht geklappt. Lege Potoo in den Systemeinstellungen fest.',
        };
        if (view !== 'settings') return;
        send('settings');
        $('note').textContent = words[what];
    },
    tabMenu: (id, y) => openTabMenu(id, y),
    // Only works with the focus, which arrives a little later.
    async copy(text) {
        for (let i = 0; i < 40 && !document.hasFocus(); i++) await new Promise(done => setTimeout(done, 25));
        const field = document.createElement('textarea');
        field.value = text;
        document.body.append(field);
        field.select();
        document.execCommand('copy');
        field.remove();
        send('uncover');
    },
    suggest(query, list) {
        if (query !== $('query').value) return;
        // The start page shows the favourite pages as eggs instead.
        results = query || !$('palette').classList.contains('scene') ? list : [];
        chosen = 0;
        renderResults();
    },
};

// --- Header: the address, the search on the page or a question of the page ---
let finding = null;    // Number of the tab that is being searched
let position = 0, firstStep, question = null;
function renderHeader(next = state.tabs.find(tab => tab.id === state.active)?.question) {
    // It arrives again every two seconds, which must not close an open list of accounts.
    const same = JSON.stringify(next ?? null) === JSON.stringify(question);
    const before = question?.count ?? 0;
    question = next ?? null;
    $('ask').hidden = !question;
    $('find').hidden = !!question || finding === null;
    $('place').hidden = !!question || finding !== null;
    if (!question || same) return;
    const [deny, allow, later] = $('ask').querySelectorAll('button'), { login, users, pick, count } = question;
    $('ask').querySelector('bdi').textContent = pick ? 'Klick an, was weg soll' : question.site;
    later.hidden = !!pick;
    if (pick) {
        $('who').hidden = true;
        deny.hidden = !count;
        deny.textContent = 'Rückgängig'; allow.textContent = 'Fertig';
        $('wish').lastElementChild.textContent = count ? ` · ${count} ausgeblendet` : '';
        $('wish').title = 'Pfeil hoch: größeres Stück, Pfeil runter: kleineres, Rücktaste: rückgängig, Esc: fertig';
        if (count > before && state.antics) hunt(corner, 1);
        return;
    }
    deny.hidden = !!login && login !== 'save';
    $('who').hidden = login !== 'fill' || users.length < 2;
    deny.textContent = login ? 'Nie' : 'Ablehnen';
    allow.textContent = { fill: 'Ausfüllen', save: 'Merken', change: 'Ändern', invent: 'Ja, bitte', locked: 'Entsperren' }[login] ?? 'Erlauben';
    if (login) {
        const who = users[0] || 'ohne Namen';
        $('who').replaceChildren(...users.map((user, i) => make('option', user || 'ohne Namen', { value: i })));
        $('wish').lastElementChild.textContent = {
            fill: users.length > 1 ? ' · Anmelden als' : ` · Anmelden als ${who}?`,
            save: ` · Passwort für ${users[0] || 'diese Seite'} merken?`, change: ` · Neues Passwort für ${users[0] || 'diese Seite'} merken?`,
            invent: ' · Soll ich ein starkes Passwort ausdenken?', locked: ' · Deine Passwörter sind gesperrt',
        }[login];
        $('wish').title = $('wish').textContent;
        return;
    }
    $('wish').lastElementChild.textContent = ` möchte ${question.wish}`;
    $('wish').title = $('wish').textContent;
}
$('ask').addEventListener('click', event => {
    const answer = event.target.closest('button')?.dataset.answer;
    if (answer && question?.pick) send('picked', { answer });
    else if (answer && question?.login) send('login', { id: question.id, answer, chosen: Number($('who').value) || 0 });
    else if (answer && question) send('answer', { id: question.id, answer });
});
function search(forward = true, next = false) {
    const query = $('needle').value;
    clearTimeout(firstStep);
    // Continuing from a chosen match would miscount.
    if (!next && position) send('find', { query: '' });
    if (!next) position = 0;
    if (!query) { $('matches').textContent = ''; $('find').classList.remove('none'); }
    send('find', { query, forward, next });
}
function endFind(focus) {
    const id = finding;
    clearTimeout(firstStep);
    position = 0;
    finding = null;
    $('matches').textContent = '';
    renderHeader();
    send('endFind', { id, focus });
}
$('needle').addEventListener('input', () => search());
$('find').addEventListener('submit', event => event.preventDefault());
$('needle').addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); search(!event.shiftKey, true); }
    if (event.key === 'Escape') endFind(true);
});
$('previous').addEventListener('click', () => search(false, true));
$('next').addEventListener('click', () => search(true, true));
$('endFind').addEventListener('click', () => endFind(true));

// --- Tabs ---
const rows = new Map();
function makeRow(id) {
    const row = document.createElement('div');
    row.className = 'row';
    row.role = 'tab';
    row.innerHTML = '<i></i><span></span><button class="x" aria-label="Tab schließen"><svg viewBox="0 0 16 16"><path d="m5 5 6 6m0-6-6 6"/></svg></button>';
    row.addEventListener('mousedown', event => {
        if (event.button === 1) { event.preventDefault(); send('closeTab', { id }); }
        if (event.button === 0 && !event.target.closest('.x')) { if (view) closeLibrary(); closePalette(); send('select', { id }); dragged = id; }
    });
    row.addEventListener('contextmenu', event => {
        if (menu) openTabMenu(id, event.clientY); else send('tabMenu', { id, y: event.clientY - 40 });
    });
    row.lastElementChild.addEventListener('click', () => send('closeTab', { id }));
    return row;
}
// Dragging a tab moves it past the one below the mouse.
let dragged = null;
document.addEventListener('mouseup', () => { dragged = null; $('tabs').classList.remove('dragging'); });
$('tabs').addEventListener('mousemove', event => {
    if (dragged === null || !(event.buttons & 1)) return;
    const below = event.target.closest('.row'), from = state.tabs.findIndex(tab => tab.id === dragged);
    const to = state.tabs.findIndex(tab => rows.get(tab.id) === below);
    if (to < 0 || to === from || state.tabs[to].pinned !== state.tabs[from].pinned) return;
    // Wait until the mouse is past the middle, or two rows would keep changing places.
    const box = below.getBoundingClientRect(), middle = box.top + box.height / 2;
    if (to > from ? event.clientY < middle : event.clientY > middle) return;
    $('tabs').classList.add('dragging');
    send('moveTab', { id: dragged, index: to });
});

let menuFor = null;
function openTabMenu(id, y) {
    const tab = state.tabs.find(tab => tab.id === id);
    if (!tab) return;
    menuFor = id;
    const entry = name => $('tabMenu').querySelector(`[data-command=${name}]`);
    entry('pin').textContent = tab.pinned ? 'Nicht mehr anheften' : 'Anheften';
    entry('mute').textContent = tab.muted ? 'Ton an' : 'Ton aus';
    entry('mute').disabled = tab.asleep;
    entry('closeOthers').disabled = !state.tabs.some(other => other.id !== id && !other.pinned);
    $('tabMenu').hidden = false;
    $('tabMenu').style.top = `${Math.max(4, Math.min(y, innerHeight - $('tabMenu').offsetHeight - 8))}px`;
}
function closeTabMenu() {
    menuFor = null;
    $('tabMenu').hidden = true;
}
$('tabMenu').addEventListener('click', event => {
    const command = event.target.closest('button')?.dataset.command, id = menuFor;
    if (!command) return;
    closeTabMenu();
    if (command === 'close') send('closeTab', { id }); else send('tab', { id, command });
});
document.addEventListener('mousedown', event => { if (menuFor !== null && !event.target.closest('#tabMenu')) closeTabMenu(); });

let brooding = null;   // The row that shows the egg for the settings
function renderTabs() {
    for (const [id, row] of rows) {
        if (!state.tabs.some(t => t.id === id)) { row.remove(); rows.delete(id); }
    }
    for (const tab of state.tabs) {
        if (!rows.has(tab.id)) { rows.set(tab.id, makeRow(tab.id)); $('tabs').append(rows.get(tab.id)); }
        const row = rows.get(tab.id), place = state.tabs.indexOf(tab);
        if ($('tabs').children[place] !== row) $('tabs').insertBefore(row, $('tabs').children[place] ?? null);
        row.classList.toggle('pinned', tab.pinned);
        row.classList.toggle('last', tab.pinned && state.tabs[place + 1]?.pinned === false);
        row.classList.toggle('muted', tab.muted);
        row.classList.toggle('private', tab.private);
        row.classList.toggle('asleep', tab.asleep);
        const name = tab.title || tab.site || 'Neuer Tab';
        row.classList.toggle('active', tab.id === state.active);
        row.classList.toggle('loading', tab.loading);
        if (row !== brooding) brood(row, tab.loading && state.antics);
        row.classList.toggle('live', !!tab.live);
        row.classList.toggle('asks', !!tab.question && !tab.question.pick && !['fill', 'invent', 'locked'].includes(tab.question.login));
        row.title = tab.live;
        row.ariaSelected = String(tab.id === state.active);
        row.children[1].textContent = name;
        if (row.dataset.icon !== (tab.icon || name[0])) {
            row.dataset.icon = tab.icon || name[0];
            const letter = document.createElement('b');
            letter.textContent = (tab.site || name)[0].toUpperCase();
            row.firstElementChild.replaceChildren(letter);
            if (tab.icon) {
                const image = document.createElement('img');
                image.onload = () => letter.replaceWith(image);
                image.src = tab.icon;
            }
        }
    }
}

// --- Downloads ---
const files = new Map();
let running = 0;
const icon = path => `<svg viewBox="0 0 16 16"><path d="${path}"/></svg>`;
const size = bytes => {
    const unit = bytes >= 1e9 ? [1e9, 'GB'] : bytes >= 1e6 ? [1e6, 'MB'] : [1e3, 'KB'];
    return `${(bytes / unit[0]).toLocaleString('de-DE', { maximumFractionDigits: unit[0] === 1e3 ? 0 : 1 })} ${unit[1]}`;
};
const left = seconds => seconds < 60 ? `${Math.ceil(seconds)} s` : seconds < 3600 ? `${Math.round(seconds / 60)} min`
    : `${(seconds / 3600).toLocaleString('de-DE', { maximumFractionDigits: 1 })} h`;
function makeFile(id) {
    const row = document.createElement('div');
    row.className = 'file';
    row.innerHTML = `<div><span></span><small></small></div>
        <button data-command="pause" aria-label="Anhalten" title="Anhalten">${icon('M6 4v8m4-8v8')}</button>
        <button data-command="resume" aria-label="Fortsetzen" title="Fortsetzen">${icon('m6 4 6 4-6 4z')}</button>
        <button data-command="folder" aria-label="Im Ordner zeigen" title="Im Ordner zeigen">${icon('M2.5 12.5v-9h4l1.5 2h5.5v7z')}</button>
        <button data-command="cancel" aria-label="Abbrechen" title="Abbrechen">${icon('m5 5 6 6m0-6-6 6')}</button>
        <button data-command="forget" aria-label="Aus der Liste entfernen" title="Aus der Liste entfernen">${icon('m5 5 6 6m0-6-6 6')}</button><hr>`;
    row.addEventListener('click', event => {
        const command = event.target.closest('button')?.dataset.command ?? (row.dataset.state === 'done' ? 'open' : null);
        if (command) send('download', { command, id });
    });
    return row;
}
function renderDownloads(list) {
    for (const [id, row] of files) {
        if (!list.some(item => item.id === id)) { row.remove(); files.delete(id); }
    }
    for (const item of list) {
        if (!files.has(item.id)) { files.set(item.id, makeFile(item.id)); $('files').prepend(files.get(item.id)); }
        const row = files.get(item.id), part = item.total ? item.received / item.total : 0;
        const active = item.state === 'running' || item.state === 'paused';
        if (item.state === 'done' && row.dataset.state !== 'done' && !menu) $('loads').classList.add('fresh');
        row.dataset.state = item.state;
        row.title = item.name;
        row.querySelector('span').textContent = item.name;
        row.querySelector('small').textContent = {
            running: [item.total ? `${size(item.received)} von ${size(item.total)}` : size(item.received),
                item.total && item.speed ? left((item.total - item.received) / item.speed) : ''].filter(Boolean).join(' · '),
            paused: 'Angehalten', done: size(item.received), failed: 'Fehlgeschlagen',
        }[item.state];
        row.style.setProperty('--part', active ? part : 0);
        const shown = { running: ['pause', 'cancel'], paused: ['resume', 'cancel'], done: ['folder', 'forget'], failed: ['forget'] }[item.state];
        for (const button of row.querySelectorAll('button')) button.hidden = !shown.includes(button.dataset.command);
    }
    const active = list.filter(item => item.state === 'running' || item.state === 'paused');
    const total = active.reduce((sum, item) => sum + item.total, 0), known = active.every(item => item.total);
    const percent = known && total ? Math.floor(100 * active.reduce((sum, item) => sum + item.received, 0) / total) : null;
    running = active.length;
    const loads = $('loads');
    loads.hidden = !list.length;
    loads.classList.toggle('running', running > 0);
    loads.classList.toggle('unknown', running > 0 && percent === null);
    if (percent === null) loads.style.removeProperty('--part'); else loads.style.setProperty('--part', percent);
    loads.lastElementChild.textContent = !running ? 'Downloads' : percent === null ? 'Lädt …' : `Lädt … ${percent} %`;
    if (!running && !$('leave').hidden) stay();
}
function stay() {
    $('leave').hidden = true;
    if (!inside) closeMenu();
}
$('stay').addEventListener('click', stay);
on('leaveAnyway', 'leaveAnyway');
$('loads').addEventListener('click', () => send('download', { command: 'folder' }));

// --- Sidebar ---
// The narrow one belongs to the main page. Resting on it shows the wide one, which is this same page
// once more in a view of its own (`menu`), above the tabs. The tab below stays exactly as it is.
let hoverTimer, leaveTimer, inside = false, clicked = false;
function closeMenu() {
    if (!$('leave').hidden) return;
    closeTabMenu();
    send('menu', { open: false, clicked });
    clicked = false;
}
if (menu) {
    document.body.classList.add('menu');
    document.addEventListener('mousedown', () => { clicked = true; }, true);
    $('sidebar').classList.add('open');
    document.addEventListener('mouseenter', () => { inside = true; clearTimeout(leaveTimer); });
    document.addEventListener('mousemove', () => { inside = true; clearTimeout(leaveTimer); });
    document.documentElement.addEventListener('mouseleave', () => { inside = false; closeMenu(); });
} else {
    $('sidebar').addEventListener('mouseenter', () => { hoverTimer = setTimeout(send, 180, 'menu', { open: true }); });
    // Either the wide one has just appeared below the mouse, or the mouse was faster.
    $('sidebar').addEventListener('mouseleave', () => { clearTimeout(hoverTimer); send('railLeft'); });
}

// --- Search box ---
let covered = false;
function cover() {
    if (!over || covered) return;
    covered = true;
    $('palette').hidden = false;
    send('cover');
}
let secret = false;
// `scene`: the start page. Otherwise the box floats above the blurred page.
function openPalette(abovePage, isSecret = false, scene = true) {
    if (flight.running) endFlight();
    demo = false;
    over = abovePage;
    secret = isSecret;
    $('secret').hidden = !secret;
    $('palette').classList.toggle('secret', secret);
    $('query').placeholder = secret ? 'Privat suchen oder Adresse eingeben' : 'Suchen oder Adresse eingeben';
    covered = false;
    $('palette').classList.toggle('over', !scene);
    $('palette').classList.toggle('scene', scene);
    $('palette').classList.remove('typing');
    $('eggs').replaceChildren();
    moveSky();
    if (scene) { bird.arrive(secret, { open: state.tabs.length, antics: state.antics }); if (!secret) send('start', { day: today() }); }
    $('palette').style.removeProperty('--backdrop');
    $('palette').hidden = false;
    if (scene) bird.settle();
    $('query').focus();
    if (abovePage && scene) {
        cover();
    } else if (abovePage) {
        send('snapshot');
        setTimeout(cover, 250); // In case no picture of the page arrives
    } else {
        $('query').value = '';
        $('query').dataset.newTab = '1';
        ask();
    }
}
function closePalette() {
    if (demo) return endDemo();
    if (flight.running) return;
    if (state.active === null || !over) return;
    bird.leave();
    over = false;
    $('palette').hidden = true;
    send('uncover');
}
const ask = () => send('suggest', { query: $('query').value });
function pick(result) {
    if (!result || flight.running) return;
    if (demo) return flyOff(result.title, endDemo);
    const newTab = !!$('query').dataset.newTab, words = $('query').value.trim() || result.title || new URL(result.url).hostname.replace(/^www\./, '');
    // The page loads while the bird is in the air.
    if (state.antics && !secret && result.tab == null && $('palette').classList.contains('scene') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        send('flight');
        flyOff(words, () => { bird.leave(); $('palette').hidden = true; send('uncover'); });
        over = false;
        return send('go', { url: result.url, newTab, private: secret });
    }
    bird.leave();
    over = false;
    $('palette').hidden = true;
    if (result.tab != null) send('select', { id: result.tab });
    else send('go', { url: result.url, newTab, private: secret });
    send('uncover');
}
function renderResults() {
    $('results').replaceChildren(...results.map((result, i) => {
        const row = document.createElement('button');
        row.className = 'result';
        row.role = 'option';
        row.tabIndex = -1;
        row.classList.toggle('chosen', i === chosen);
        const title = document.createElement('span');
        title.textContent = result.title;
        const note = document.createElement('small');
        note.textContent = result.note;
        row.append(title, note);
        row.addEventListener('click', () => pick(result));
        return row;
    }));
}
// --- The buttons in the settings that show every antic at once ---
function stage(open) {
    hideLibrary();
    openPalette(state.active !== null);
    demo = true;
    bird.arrive(false, { open, antics: true });
    $('query').value = '';
    results = [];
    renderResults();
    $('query').placeholder = 'Nur zum Ausprobieren. Esc führt zurück';
}
function endDemo() {
    demo = false;
    dark.hide();
    bird.leave();
    over = false;
    $('query').value = '';
    $('palette').hidden = true;
    shell.openLibrary('settings');
}
function typeOut(words, then) {
    const field = $('query');
    for (let i = 0; i < words.length; i++) setTimeout(() => {
        if (!demo) return;
        field.value += words[i];
        field.dispatchEvent(new Event('input'));
    }, 500 + i * 130);
    if (then) setTimeout(() => { if (demo) then(); }, 900 + words.length * 130);
}
const TRICKS = [
    ['Werbung fangen', () => hunt(corner, 37)],
    ['Bin satt', () => { stage(1); bird.full(); }],
    ['Tab ausbrüten', () => {
        const row = brooding = $('tabs').firstElementChild ?? $('new');
        brood(row, true);
        setTimeout(() => { brood(row, false); brooding = null; }, 3000);
    }],
    ['Abflug', () => { stage(1); typeOut('potoo', () => pick({ title: 'potoo' })); }],
    ['Tarnung', () => { stage(1); setTimeout(() => { if (demo) bird.camouflage(); }, 900); }],
    ['24 Tabs', () => stage(24)],
    ['43 Tabs', () => stage(43)],
    ['Kein Internet', () => {
        hideLibrary();
        demo = true;
        $('palette').hidden = true;
        dark.show('Zurück', endDemo);
    }],
    ...WORDS.map(entry => [entry.name, () => { stage(1); typeOut(entry.word); }]),
];
function tricks() {
    const list = make('div', '', { className: 'tricks' });
    list.append(...TRICKS.map(([name, run]) => {
        const button = make('button', name, { className: 'do' });
        button.addEventListener('click', run);
        return button;
    }));
    return list;
}
addEventListener('keydown', event => { if (event.key === 'Escape' && demo) { event.preventDefault(); endDemo(); } });
addEventListener('online', () => { if (dark.shown && !demo) send('reload'); });

// Coming back from the sidebar, the window gives the keyboard to the first button it finds.
addEventListener('focus', () => setTimeout(() => { if (!$('palette').hidden) $('query').focus(); else if (dark.shown && !view) $('retry').focus(); }));
$('query').addEventListener('input', () => { ask(); bird.read($('query')); $('palette').classList.toggle('typing', !!$('query').value); });
$('query').addEventListener('keydown', event => {
    const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (move && results.length) {
        event.preventDefault();
        chosen = (chosen + move + results.length) % results.length;
        renderResults();
    } else if (event.key === 'Enter') {
        pick(results[chosen]);
    } else if (event.key === 'Escape') {
        closePalette();
    }
});
$('palette').addEventListener('mousedown', event => {
    if (event.target === $('palette') || event.target.closest('#sky')) { event.preventDefault(); closePalette(); }
});

// --- Library: bookmarks and history ---
let view = null, confirming;
const load = () => view === 'settings' ? send('settings') : view === 'passwords' ? send('passwords', { query: $('filter').value }) : send('library', { view, query: $('filter').value });
function show(next) {
    view = next;
    for (const tab of $('views').children) tab.ariaSelected = String(tab.dataset.view === view);
    $('importBrave').hidden = view !== 'bookmarks' && view !== 'passwords';
    for (const id of ['importCsv', 'addLogin', 'lockNow']) $(id).hidden = true;
    $('clearHistory').hidden = view !== 'history';
    $('store').hidden = view !== 'extensions';
    $('filter').style.visibility = view === 'settings' ? 'hidden' : '';
    $('note').textContent = '';
    $('pages').replaceChildren();
    $('pages').scrollTop = 0;
    $('shelf').classList.toggle('active', view !== 'settings');
    $('settings').classList.toggle('active', view === 'settings');
    askAgain(false);
    load();
}
function hideLibrary() {
    view = null;
    $('library').hidden = true;
    $('shelf').classList.remove('active');
    $('settings').classList.remove('active');
}
function closeLibrary() {
    hideLibrary();
    if (state.active !== null) send('uncover'); else $('query').focus();
}
const dayOf = date => {
    const today = new Date(), yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    return date.toDateString() === today.toDateString() ? 'Heute' : date.toDateString() === yesterday.toDateString() ? 'Gestern'
        : date.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
};
function renderLibrary(list, more) {
    const groups = new Map();
    for (const item of list) {
        const date = new Date(item.last * 1000);
        const group = view === 'history' ? dayOf(date) : item.folder ?? '';
        item.note = view === 'history' ? date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(item);
    }
    // Bookmarks outside of any folder come first.
    const names = [...groups.keys()].sort((a, b) => view === 'history' ? 0 : (a !== '') - (b !== ''));
    $('pages').replaceChildren(...names.flatMap(name => {
        const title = document.createElement('h2');
        title.textContent = name;
        return [...(name ? [title] : []), ...groups.get(name).map(makePage)];
    }));
    const hint = document.createElement('p');
    if (!list.length) hint.textContent = $('filter').value ? 'Nichts gefunden.'
        : view === 'history' ? 'Noch keine besuchten Seiten.' : view === 'extensions' ? 'Noch keine Erweiterungen.' : 'Noch keine Lesezeichen. Strg+D merkt sich die offene Seite.';
    if (more) hint.textContent = 'Ältere Seiten findest du über das Suchfeld.';
    if (!list.length) $('pages').append(newBird(...($('filter').value ? [] : ['asleep'])));
    if (hint.textContent) $('pages').append(hint);
}
function leaveFor(url, newTab) {
    hideLibrary();
    over = false;
    $('palette').hidden = true;
    send('go', { url, newTab });
    send('uncover');
}
function makePage(item) {
    const row = document.createElement('div');
    row.className = 'page';
    row.innerHTML = '<button class="open"><b></b><span></span><small></small><time></time></button><button class="x" aria-label="Entfernen" title="Entfernen"><svg viewBox="0 0 16 16"><path d="m5 5 6 6m0-6-6 6"/></svg></button>';
    const site = new URL(item.url).hostname.replace(/^www\./, '');
    row.querySelector('b').textContent = site[0]?.toUpperCase() ?? '';
    row.querySelector('span').textContent = item.title || item.url;
    row.querySelector('small').textContent = site;
    row.querySelector('time').textContent = item.note;
    row.firstElementChild.title = item.url;
    const go = (newTab, url = item.page ?? item.url) => leaveFor(url, newTab);
    if (view === 'extensions') {
        row.querySelector('b').textContent = [...item.title][0]?.toUpperCase() ?? '';
        row.querySelector('small').textContent = `Version ${item.version}`;
        row.firstElementChild.title = item.page ? 'In einem Tab öffnen' : 'Im Store zeigen';
        row.firstElementChild.addEventListener('click', () => go(true));
        // Only the store can remove it.
        row.lastElementChild.title = row.lastElementChild.ariaLabel = 'Im Store entfernen';
        row.lastElementChild.addEventListener('click', () => go(true, item.url));
        return row;
    }
    row.firstElementChild.addEventListener('click', event => go(event.ctrlKey));
    row.firstElementChild.addEventListener('mousedown', event => { if (event.button === 1) { event.preventDefault(); go(true); } });
    row.lastElementChild.addEventListener('click', () => { send('forget', { view, url: item.url }); load(); });
    return row;
}
// --- Passwords ---
function field(name, placeholder, type = 'text') {
    return make('input', '', { name, placeholder, type, ariaLabel: placeholder, autocomplete: 'off', spellcheck: false, className: 'field' });
}
function secretRow({ origin, user }) {
    const row = make('div', '', { className: 'page secretRow' }), site = origin.replace('https://', '');
    row.dataset.login = JSON.stringify([origin, user]);
    const open = make('button', '', { className: 'open', title: 'Seite öffnen' }), word = make('code', '', { hidden: true });
    open.append(make('b', site.replace(/^(http:\/\/)?(www\.)?/, '')[0]?.toUpperCase() ?? ''), make('span', site), make('small', user || 'ohne Namen'));
    open.addEventListener('click', () => leaveFor(origin, true));
    const act = (label, command, run) => {
        const button = make('button', label, { className: 'mini' });
        button.addEventListener('click', () => run ? run(button) : send('password', { command, origin, user }));
        return button;
    };
    const told = (command, text) => () => { send('password', { command, origin, user }); $('note').textContent = text; };
    const show = act('Zeigen', 'show', button => {
        if (word.hidden) return send('password', { command: 'show', origin, user });
        word.hidden = true; word.textContent = ''; button.textContent = 'Zeigen';
    });
    show.classList.add('show');
    const remove = act('Löschen', 'remove', button => {
        if (!button.classList.contains('sure')) { button.classList.add('sure'); button.textContent = 'Wirklich?'; setTimeout(() => { button.classList.remove('sure'); button.textContent = 'Löschen'; }, 4000); return; }
        send('password', { command: 'remove', origin, user }); load();
    });
    row.append(open, word, act('Name', 'copyUser', told('copyUser', 'Name kopiert.')), act('Passwort', 'copy', told('copy', 'Passwort kopiert.')), show, remove);
    return row;
}
function showPassword(origin, user, word) {
    const row = [...document.querySelectorAll('.secretRow')].find(row => row.dataset.login === JSON.stringify([origin, user]));
    if (!row || word === null) return;
    row.querySelector('code').textContent = word;
    row.querySelector('code').hidden = false;
    row.querySelector('.show').textContent = 'Verbergen';
}
function newLogin() {
    if (document.querySelector('.newLogin')) return document.querySelector('.newLogin input').focus();
    const form = make('form', '', { className: 'newLogin card' });
    const invent = make('button', 'Ausdenken', { type: 'button', className: 'do' });
    invent.addEventListener('click', () => send('inventPassword'));
    form.append(field('origin', 'Seite, zum Beispiel github.com'), field('user', 'Name oder E-Mail'), field('password', 'Passwort', 'password'), invent, make('button', 'Speichern', { className: 'do' }));
    form.addEventListener('submit', event => {
        event.preventDefault();
        const [origin, user, password] = ['origin', 'user', 'password'].map(name => form.elements[name].value);
        if (!origin.trim() || !password) { $('note').textContent = 'Seite und Passwort brauche ich beide.'; return; }
        send('password', { command: 'save', origin: origin.trim(), user: user.trim(), password });
    });
    $('pages').prepend(form);
    form.elements.origin.focus();
}
function renderPasswords(data) {
    const open = data.state === 'open';
    $('filter').style.visibility = open ? '' : 'hidden';
    for (const id of ['importBrave', 'importCsv', 'addLogin']) $(id).hidden = !open;
    $('lockNow').hidden = !open || !data.master;
    if (data.state === 'broken') return $('pages').replaceChildren(newBird('asleep'), make('p', 'Die Datei mit den Passwörtern lässt sich nicht lesen. Ich fasse sie nicht an, damit nichts verloren geht.'));
    if (!open) {
        const form = make('form', '', { className: 'unlock' }), word = field('master', 'Hauptpasswort', 'password');
        form.append(word, make('button', 'Entsperren', { className: 'do' }));
        form.addEventListener('submit', event => { event.preventDefault(); word.disabled = true; $('note').textContent = 'Einen Moment …'; send('unlock', { master: word.value }); });
        $('pages').replaceChildren(newBird('hiding'), make('p', 'Deine Passwörter sind gesperrt.'), form);
        return word.focus();
    }
    const master = make('form', '', { className: 'card master' });
    if (data.master) master.append(field('old', 'Altes Hauptpasswort', 'password'));
    master.append(field('new', data.master ? 'Neues (leer: keins mehr)' : 'Hauptpasswort', 'password'), field('again', 'Noch einmal', 'password'), make('button', data.master ? 'Ändern' : 'Setzen', { className: 'do' }));
    master.addEventListener('submit', event => {
        event.preventDefault();
        const { old, new: word, again } = master.elements;
        if (word.value !== again.value) { $('note').textContent = 'Die beiden sind nicht gleich.'; return; }
        if (!data.master && word.value.length < 8) { $('note').textContent = 'Nimm mindestens 8 Zeichen.'; return; }
        $('note').textContent = 'Einen Moment …';
        send('setMaster', { old: old?.value ?? '', new: word.value });
    });
    const searching = !!$('filter').value;
    $('pages').replaceChildren(
        ...data.list.map(secretRow),
        ...(data.list.length ? [] : [newBird(...(searching ? [] : ['asleep'])), make('p', searching ? 'Nichts gefunden.' : 'Noch keine Passwörter. Meldest du dich irgendwo an, frage ich, ob ich es mir merken soll.')]),
        ...(searching ? [] : [
            make('h2', 'Sicherheit'),
            setting('Hauptpasswort', data.master ? 'Potoo fragt einmal nach jedem Start danach' : 'Ohne eins kann jedes Programm, das unter deinem Namen läuft, an deine Passwörter kommen. Vergisst du es, sind sie weg'), master,
            ...data.never.map(host => action(host, 'Hier soll ich mir nichts merken', 'Wieder fragen', () => { send('password', { command: 'allowAgain', origin: host, user: '' }); load(); })),
            action('Exportieren', 'Als CSV-Datei im Download-Ordner, für andere Programme. Sie ist nicht verschlüsselt', 'Exportieren', () => send('exportCsv'), 'Wirklich unverschlüsselt?'),
        ]));
}
$('addLogin').addEventListener('click', newLogin);
on('importCsv', 'importCsv');
$('lockNow').addEventListener('click', () => { $('note').textContent = ''; send('lock'); load(); });

// --- Settings ---
const make = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);
function setting(title, hint, ...controls) {
    const row = make('div', '', { className: 'setting' }), words = make('div', '');
    words.append(make('span', title), make('small', hint));
    row.append(words, ...controls);
    return row;
}
function choice(name, title, hint, options, value) {
    const list = make('select', '', { ariaLabel: title });
    list.append(...options.map(([id, text]) => make('option', text, { value: id, selected: id === value })));
    list.addEventListener('change', () => send('set', { name, value: list.value }));
    return setting(title, hint, list);
}
function toggle(name, title, hint, value) {
    const knob = make('button', '', { className: 'switch', role: 'switch', ariaChecked: String(value), ariaLabel: title });
    knob.addEventListener('click', () => send('set', { name, value: knob.ariaChecked !== 'true' }));
    return setting(title, hint, knob);
}
function action(title, hint, label, run, sure) {
    const button = make('button', label, { className: 'do' });
    let timer;
    button.addEventListener('click', () => {
        if (!sure || button.classList.contains('sure')) {
            clearTimeout(timer);
            button.classList.remove('sure');
            button.textContent = label;
            return run(button);
        }
        button.classList.add('sure');
        button.textContent = sure;
        timer = setTimeout(() => { button.classList.remove('sure'); button.textContent = label; }, 4000);
    });
    return setting(title, hint, button);
}
function about() {
    const card = make('div', '', { className: 'about' }), words = make('div', '');
    words.append(make('b', 'Blends in. Blocks ads.'), make('p', 'Der Potoo, auf Deutsch Riesentagschläfer, sitzt tagsüber so still auf seinem Stumpf, dass ihn alle für einen Ast halten. Nachts schnappt er sich mit offenem Schnabel, was vorbeifliegt. Hier ist das Werbung.'));
    card.append(newBird(), words);
    return card;
}
const KEYS = [['Strg+T', 'Neuer Tab'], ['Strg+Umschalt+N', 'Privater Tab'], ['Strg+L', 'Suchen oder Adresse eingeben'], ['Strg+W', 'Tab schließen'],
    ['Strg+Umschalt+T', 'Geschlossenen Tab wieder öffnen'], ['Strg+Tab', 'Nächster Tab'], ['Strg+1 bis 9', 'Zu diesem Tab'], ['Strg+F', 'Auf der Seite suchen'],
    ['Strg+Umschalt+L', 'Anmeldedaten noch einmal anbieten'], ['Alt+X', 'Etwas auf der Seite ausblenden'], ['Alt+P', 'Video im Mini-Fenster'], ['Strg+D', 'Lesezeichen setzen'], ['Strg+Umschalt+O', 'Lesezeichen zeigen'], ['Strg+H', 'Verlauf'], ['Strg+P', 'Drucken'],
    ['Strg+Plus / Minus / 0', 'Größer, kleiner, normal'], ['Strg+Umschalt+R', 'Neu laden ohne Zwischenspeicher'], ['F11', 'Vollbild'], ['F12', 'Entwicklerwerkzeuge'], ['Strg+Komma', 'Einstellungen']];
function renderSettings({ values, engines, sites, hidden, update, blocked, lists, chromium, version }) {
    const top = $('pages').scrollTop, focused = [...$('pages').querySelectorAll('button, select')].indexOf(document.activeElement);
    const age = lists === null ? 'noch nie geladen' : lists < 3600 ? 'gerade aktualisiert' : lists < 86400 ? `vor ${Math.round(lists / 3600)} Std. aktualisiert`
        : `vor ${Math.round(lists / 86400)} ${Math.round(lists / 86400) === 1 ? 'Tag' : 'Tagen'} aktualisiert`;
    const keys = make('dl', '');
    keys.append(...KEYS.flatMap(([key, what]) => [make('dt', key), make('dd', what)]));
    const standard = action('Standardbrowser', 'Links aus anderen Programmen öffnen sich dann hier', 'Wird geprüft …', () => send('makeDefault'));
    standard.lastElementChild.id = 'makeDefault';
    standard.lastElementChild.disabled = true;
    $('pages').replaceChildren(
        make('h2', 'Allgemein'),
        choice('search', 'Suchmaschine', 'Für alles, was du ins Suchfeld tippst', engines, values.search),
        choice('theme', 'Aussehen', 'Gilt auch für Websites, die beides können', [['system', 'Wie das System'], ['light', 'Hell'], ['dark', 'Dunkel']], values.theme),
        toggle('restore', 'Tabs wiederherstellen', 'Öffnet beim Start die Tabs vom letzten Mal. Sie laden erst, wenn du sie ansiehst', values.restore),
        toggle('askFolder', 'Speicherort erfragen', 'Fragt bei jedem Download, wohin er soll', values.askFolder),
        toggle('autoMini', 'Videos laufen klein weiter', 'Wechselst du den Tab, während ein Video mit Ton läuft, wandert es ins Mini-Fenster', values.autoMini),
        standard,
        make('h2', 'Der Vogel'),
        toggle('antics', 'Faxen machen', 'Fängt Werbung, brütet Tabs aus, fliegt mit deiner Suche los. Aus: Er sitzt nur da', values.antics),
        setting('Ausprobieren', 'Zeigt dir jede Nummer sofort. Esc führt hierher zurück'), tricks(),
        make('h2', 'Werbeblocker und Datenschutz'),
        action('Filterlisten', `${blocked.toLocaleString('de-DE')} Anfragen seit dem Start blockiert, Listen ${age}`, 'Aktualisieren', button => { button.textContent = 'Lädt …'; button.disabled = true; send('updateLists'); }),
        ...sites.map(site => action(site, 'Der Werbeblocker ist hier aus', 'Wieder einschalten', () => send('toggleSite', { site }))),
        ...hidden.map(([site, count]) => action(site, count === 1 ? 'Eine Sache hast du hier ausgeblendet' : `${count} Sachen hast du hier ausgeblendet`, 'Zurückholen', () => send('showHidden', { site }))),
        toggle('thirdParty', 'Cookies von Drittanbietern', 'Nur nötig, wenn eine Anmeldung sonst nicht klappt', values.thirdParty),
        action('Cookies und Websitedaten', 'Meldet dich auf allen Websites ab. Ein Rest verschwindet erst beim Beenden', 'Löschen', () => { send('clearSites'); $('note').textContent = 'Gelöscht. Offene Seiten merken es beim nächsten Laden.'; }, 'Wirklich überall abmelden?'),
        action('Verlauf', 'Alle besuchten Seiten', 'Löschen', () => { send('clearHistory'); $('note').textContent = 'Verlauf gelöscht.'; }, 'Wirklich löschen?'),
        make('h2', 'Über Potoo'), about(),
        ...(update === 'ready' ? [
            action('Update bereit', `Chromium ist neu gebaut und getestet. Es kommt beim nächsten Start von Potoo`, 'Jetzt neu starten', () => send('restart'), 'Potoo neu starten?'),
        ] : update ? [
            action('Chromium-Update verfügbar', `Installiert ist ${chromium}. Potoo baut Chromium selbst, mit H.264 für Twitch und Co. Das dauert einige Stunden, Potoo kann dabei offen bleiben. Die neue Version kommt beim nächsten Start`, 'Jetzt bauen', () => send('update')),
            action('Über Nacht bauen', 'Wie oben, danach geht der Computer in den Standby', 'Bauen, dann Standby', () => send('update', { standby: true }), 'Wirklich mit Standby?'),
        ] : [
            action('Potoo ist aktuell', `Version ${version}, Chromium ${chromium}`, 'Nach Updates suchen', button => { button.textContent = 'Sucht …'; button.disabled = true; send('checkUpdate'); }),
        ]),
        make('h2', 'Tastenkürzel'), keys);
    $('pages').scrollTop = top;
    if (focused >= 0) $('pages').querySelectorAll('button, select')[focused]?.focus();
}

// Deleting everything takes a second click.
function askAgain(on) {
    clearTimeout(confirming);
    $('clearHistory').classList.toggle('sure', on);
    $('clearHistory').textContent = on ? 'Wirklich alles löschen?' : 'Verlauf löschen';
    if (on) confirming = setTimeout(askAgain, 4000, false);
}
$('clearHistory').addEventListener('click', () => {
    if (!$('clearHistory').classList.contains('sure')) return askAgain(true);
    askAgain(false);
    send('clearHistory');
    load();
});
$('importBrave').addEventListener('click', () => send(view === 'passwords' ? 'importPasswords' : 'importBrave'));
$('store').addEventListener('click', () => leaveFor('https://chromewebstore.google.com/category/extensions', true));
$('views').addEventListener('click', event => {
    const next = event.target.closest('button')?.dataset.view;
    if (next && next !== view) { show(next); if (next !== 'settings') $('filter').focus(); }
});
$('filter').addEventListener('input', load);
$('library').addEventListener('keydown', event => { if (event.key === 'Escape') closeLibrary(); });
$('closeLibrary').addEventListener('click', closeLibrary);
$('shelf').addEventListener('click', () => send('openLibrary'));
on('settings', 'openSettings');

// --- The rest ---
on('mark', 'bookmark');
on('mini', 'mini');
on('back', 'back'); on('forward', 'forward'); on('reload', 'reload');
on('minimize', 'minimize'); on('maximize', 'maximize'); on('close', 'close');
on('shield', 'shield');
on('new', 'newTab');
$('place').addEventListener('click', () => send('editAddress'));
// No menu on buttons and tabs, but text fields keep theirs for pasting with only a mouse.
document.addEventListener('contextmenu', event => {
    const field = event.target.closest?.('input, textarea, [contenteditable=""], [contenteditable="true"]');
    if (!field || field.disabled || field.type === 'checkbox' || field.type === 'range') event.preventDefault();
});

let day = '';
const tick = () => {
    const now = new Date();
    $('clock').textContent = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    $('date').textContent = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    moveSky();
    if (!menu && today() !== day) { day = today(); send('day', { day }); }
    setTimeout(tick, 60_000 - (now % 60_000));
};
tick();

const dim = matchMedia('(prefers-color-scheme: dark)');
const theme = () => send('theme', { dark: dim.matches });
if (menu) {
    send('refresh');
} else {
    dim.addEventListener('change', theme);
    theme();
    send('ready');
    setInterval(() => send('refresh'), 2000);
}
