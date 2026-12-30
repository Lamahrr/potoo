// The browser's own interface. `potooSend` is provided by renderer.rs; shell.rs calls the
// functions on `shell`.
'use strict';
const $ = id => document.getElementById(id);
const send = (action, data = {}) => globalThis.potooSend?.(JSON.stringify({ action, ...data }));
const on = (id, action) => $(id).addEventListener('click', () => send(action));

const menu = location.pathname === '/menu';   // See "Sidebar" below
let state = { tabs: [], active: null, downloads: [], closed: [] };
let over = false;      // Search box is open above a page
let results = [], chosen = 0;
const corner = newBird();
corner.setAttribute('viewBox', '56 18 176 176');   // Only the head: the rest would be too small
$('logo').append(corner);
let hunted = { time: 0 };
const today = () => new Date().toLocaleDateString('sv');   // 2026-12-20
// The Monday of this week, which names it
const monday = () => { const date = new Date(); date.setDate(date.getDate() - (date.getDay() + 6) % 7); return date.toLocaleDateString('sv'); };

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
        $('place').title = tab?.live || (tab?.insecure ? T('Nicht verschlüsselt: Andere im Netzwerk können mitlesen', 'Not encrypted: others on the network can read along') : T('Suchen oder Adresse eingeben (Strg+L)', 'Search or enter address (Ctrl+L)'));
        $('settings').classList.toggle('news', !!state.update);
        showPinned(state.pinned ?? []);
        if (finding !== null && finding !== state.active) endFind(false);
        renderHeader(tab?.question);
        $('back').disabled = !tab?.back;
        $('forward').disabled = !tab?.forward;
        $('reload').disabled = !tab;
        $('mark').disabled = !tab?.site;
        $('mark').ariaPressed = String(!!tab?.marked);
        $('mark').title = tab?.marked ? T('Lesezeichen entfernen (Strg+D)', 'Remove bookmark (Ctrl+D)') : T('Lesezeichen setzen (Strg+D)', 'Bookmark this page (Ctrl+D)');
        $('mini').hidden = !tab?.video;
        $('mini').ariaPressed = String(tab?.video === 'mini');
        $('mini').title = tab?.video === 'mini' ? T('Video zurückholen (Alt+P)', 'Bring the video back (Alt+P)') : T('Video im Mini-Fenster (Alt+P)', 'Video in mini window (Alt+P)');
        document.body.classList.toggle('calm', !state.antics);
        if (state.tint) paint(...state.tint);
        renderTabs();
        const shield = $('shield');
        shield.disabled = !tab?.site;
        shield.ariaChecked = String(!!tab?.site && !tab.off);
        shield.lastElementChild.textContent = !tab?.site ? 'Blocker' : tab.off ? T('Blocker aus', 'Blocker off')
            : `${tab.blocked.toLocaleString(LOCALE)} ${T('blockiert', 'blocked')}`;
        shield.title = tab?.site ? T(`Werbeblocker auf ${tab.site}`, `Ad blocker on ${tab.site}`) : '';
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
        if (tab?.offline && state.antics) dark.show(T('Nochmal versuchen', 'Try again'), () => send('reload')); else dark.hide();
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
        $('leave').firstElementChild.textContent = count === 1 ? T('Ein Download läuft noch.', 'A download is still running.') : T(`${count} Downloads laufen noch.`, `${count} downloads are still running.`);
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
        if (final && !count) $('matches').textContent = T('Nichts gefunden', 'No matches');
        else if (position && count) $('matches').textContent = `${position} / ${count.toLocaleString(LOCALE)}`;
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
        $('note').textContent = count === null ? T('In Brave, Chrome und Chromium habe ich keine Lesezeichen gefunden.', 'I found no bookmarks in Brave, Chrome or Chromium.')
            : count === 0 ? T('Alle Lesezeichen sind schon da.', 'All bookmarks are already here.')
            : count === 1 ? T('Ein Lesezeichen übernommen.', 'One bookmark imported.') : T(`${count} Lesezeichen übernommen.`, `${count} bookmarks imported.`);
        if (view) load();
    },
    passwords(query, data) { if (view === 'passwords' && query === $('filter').value) renderPasswords(data); },
    password: (origin, user, word) => showPassword(origin, user, word),
    saved(good) {
        if (view !== 'passwords') return;
        load();
        $('note').textContent = good ? T('Gespeichert.', 'Saved.') : T('Das ließ sich nicht speichern. Stimmt die Adresse?', 'That could not be saved. Is the address right?');
    },
    invented(word) { const field = document.querySelector('.newLogin [name=password]'); if (field) { field.type = 'text'; field.value = word; } },
    unlocked(good) {
        if (view !== 'passwords') return;
        if (good) { $('note').textContent = ''; return load(); }
        const field = document.querySelector('.unlock input');
        $('note').textContent = T('Das war nicht das richtige Hauptpasswort.', 'That was not the right master password.');
        field.disabled = false; field.select();
    },
    masterSet(good, on) {
        if (view !== 'passwords') return;
        if (good) load();
        $('note').textContent = !good ? T('Das alte Hauptpasswort stimmt nicht.', 'The old master password is wrong.') : on ? T('Hauptpasswort gesetzt. Merk es dir gut: Ohne das kommt niemand mehr an die Passwörter.', 'Master password set. Remember it well: without it, nobody gets to the passwords any more.') : T('Hauptpasswort entfernt.', 'Master password removed.');
    },
    passwordsImported(result) {
        const [count, locked] = result ?? [0, 0];
        load();
        $('importBrave').disabled = false;
        $('note').textContent = !result ? T('In Brave, Chrome und Chromium habe ich keine Passwörter gefunden.', 'I found no passwords in Brave, Chrome or Chromium.')
            : (count === 1 ? T('Ein Passwort übernommen.', 'One password imported.') : count ? T(`${count} Passwörter übernommen.`, `${count} passwords imported.`) : locked ? '' : T('Alle Passwörter sind schon da.', 'All passwords are already here.'))
            + (locked ? T(` ${locked === 1 ? 'Eins kam' : `${locked} kamen`} nicht aus dem Passwortspeicher des Systems: im Browser exportieren, dann „Aus CSV-Datei“.`, ` ${locked === 1 ? 'One' : locked} could not be taken from the system’s password store: export ${locked === 1 ? 'it' : 'them'} in the browser, then “From CSV file”.`) : '');
    },
    csvImported(count) {
        load();
        $('note').textContent = count === null ? T('In dieser Datei habe ich keine Passwörter gefunden.', 'I found no passwords in this file.') : T(`${count} ${count === 1 ? 'Passwort' : 'Passwörter'} übernommen. Lösch die Datei jetzt, sie ist nicht verschlüsselt.`, `${count} ${count === 1 ? 'password' : 'passwords'} imported. Delete the file now, it is not encrypted.`);
    },
    welcomeImported(count) {
        $('welcomeImport').disabled = true;
        $('welcomeNote').textContent = count === null ? T('Dort habe ich keine Lesezeichen gefunden.', 'I found no bookmarks there.')
            : count === 1 ? T('Ein Lesezeichen übernommen. Es liegt in der Bibliothek.', 'One bookmark imported. It is in the library.')
            : T(`${count} Lesezeichen übernommen. Sie liegen in der Bibliothek.`, `${count} bookmarks imported. They are in the library.`);
    },
    exported(path, good) { $('note').textContent = good ? T(`Gespeichert als ${path}. Nicht verschlüsselt, also danach löschen.`, `Saved as ${path}. Not encrypted, so delete it afterwards.`) : T('Das hat nicht geklappt.', 'That did not work.'); },
    settings(data) { if (view === 'settings') renderSettings(data); },
    start(total, eatenToday, pages, week, welcome, born, kept = {}) {
        if (!$('palette').classList.contains('scene') || secret || flight.running) return;
        game.best = kept.flight ?? 0;
        bird.arrive(false, { eaten: total, eatenToday, open: state.tabs.length, antics: state.antics, review: welcome ? null : week, born, medal: !!kept.boss });
        if (welcome) { greet(welcome); return; }
        // The first start page after an update
        if (kept.updated) send('keepsake', { name: 'version' });
        if (state.antics && kept.updated && !newYear.shown) bird.say('updated', 9000);
        else if (state.antics && total >= 10_000 && kept.boss === false) boss.start(false);
        // Asks once. If nobody answers, again after a later start of Potoo, but three times at most.
        else if (state.antics && total >= 5000 && kept.snack < 3 && !snackAsked && !newYear.shown) {
            snackAsked = true;
            send('keepsake', { name: 'snack', value: kept.snack + 1 });
            const never = () => send('keepsake', { name: 'snack', value: 3 }), no = make('button', T('Nö, bin satt', 'Nah, I’m full'));
            no.addEventListener('click', () => { never(); bird.say('noSnack', 5000); $('query').focus(); });
            bird.ask(T('Schon 5.000 Werbungen verputzt. Nachtisch?', '5,000 ads eaten already. Dessert?'), snackButton(never), no);
        }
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
        if (yes) $('welcomeDefault').hidden = true;
        if (view !== 'settings') return;
        $('makeDefault').disabled = yes;
        $('makeDefault').textContent = yes ? T('Ist Standard', 'Is the default') : T('Als Standard festlegen', 'Make default');
    },
    updateChanged() { if (view === 'settings') send('settings'); },
    // Something that was started on the settings page has ended.
    told(what, good) {
        const words = {
            lists: good ? T('Filterlisten sind aktuell.', 'Filter lists are up to date.') : T('Filterlisten konnten nicht geladen werden.', 'Filter lists could not be loaded.'),
            update: good ? T('Nach Updates gesucht.', 'Checked for updates.') : T('Keine Antwort. Besteht eine Internetverbindung?', 'No answer. Are you online?'),
            start: good ? T('Das Update läuft in einem eigenen Fenster.', 'The update runs in a window of its own.') : T('Das Update ließ sich nicht starten.', 'The update could not be started.'),
            default: good ? T('Potoo ist jetzt dein Standardbrowser.', 'Potoo is now your default browser.') : T('Das hat nicht geklappt. Lege Potoo in den Systemeinstellungen fest.', 'That did not work. Choose Potoo in the system settings.'),
        };
        if (what === 'default' && !$('welcome').hidden) {
            $('welcomeNote').textContent = words.default;
            $('welcomeDefault').hidden = good;
            return;
        }
        if (view !== 'settings') return;
        send('settings');
        $('note').textContent = words[what];
    },
    tabMenu: (id, y) => openTabMenu(id, y),
    tabClosed(title) {
        if (menu) return;
        clearTimeout(undoing);
        $('undo').querySelector('bdi').textContent = title;
        undoing = setTimeout(endUndo, 6000);
        renderHeader();
    },
    pageMenu: zoom => openPageMenu(zoom),
    zoomShown: zoom => { $('zoomLevel').textContent = `${zoom} %`; },
    endPageMenu() {
        $('pageMenu').hidden = true;
        document.documentElement.classList.remove('pageMenu');
    },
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
let undoing = null;    // Timer while a closed tab can come back with one click
let position = 0, firstStep, question = null;
function renderHeader(next = state.tabs.find(tab => tab.id === state.active)?.question) {
    // It arrives again every two seconds, which must not close an open list of accounts.
    const same = JSON.stringify(next ?? null) === JSON.stringify(question);
    const before = question?.count ?? 0;
    question = next ?? null;
    const undo = undoing !== null && !question && finding === null;
    $('ask').hidden = !question;
    $('find').hidden = !!question || finding === null;
    $('undo').hidden = !undo;
    $('place').hidden = !!question || finding !== null || undo;
    if (!question || same) return;
    const [deny, allow, later] = $('ask').querySelectorAll('button'), { login, users, pick, count } = question;
    $('ask').querySelector('bdi').textContent = pick ? T('Klick an, was weg soll', 'Click what should go') : question.site;
    later.hidden = !!pick;
    if (pick) {
        $('who').hidden = true;
        deny.hidden = !count;
        deny.textContent = T('Rückgängig', 'Undo'); allow.textContent = T('Fertig', 'Done');
        $('wish').lastElementChild.textContent = count ? T(` · ${count} ausgeblendet`, ` · ${count} hidden`) : '';
        $('wish').title = T('Pfeil hoch: größeres Stück, Pfeil runter: kleineres, Rücktaste: rückgängig, Esc: fertig', 'Arrow up: bigger piece, arrow down: smaller, Backspace: undo, Esc: done');
        if (count > before && state.antics) hunt(corner, 1);
        return;
    }
    deny.hidden = !!login && login !== 'save';
    $('who').hidden = login !== 'fill' || users.length < 2;
    deny.textContent = login ? T('Nie', 'Never') : T('Ablehnen', 'Deny');
    allow.textContent = (EN ? { fill: 'Fill in', save: 'Save', change: 'Update', invent: 'Yes, please', locked: 'Unlock' } : { fill: 'Ausfüllen', save: 'Merken', change: 'Ändern', invent: 'Ja, bitte', locked: 'Entsperren' })[login] ?? T('Erlauben', 'Allow');
    if (login) {
        const who = users[0] || T('ohne Namen', 'no name');
        $('who').replaceChildren(...users.map((user, i) => make('option', user || T('ohne Namen', 'no name'), { value: i })));
        $('wish').lastElementChild.textContent = {
            fill: users.length > 1 ? T(' · Anmelden als', ' · Sign in as') : T(` · Anmelden als ${who}?`, ` · Sign in as ${who}?`),
            save: T(` · Passwort für ${users[0] || 'diese Seite'} merken?`, ` · Save the password for ${users[0] || 'this site'}?`), change: T(` · Neues Passwort für ${users[0] || 'diese Seite'} merken?`, ` · Save the new password for ${users[0] || 'this site'}?`),
            invent: T(' · Soll ich ein starkes Passwort ausdenken?', ' · Shall I make up a strong password?'), locked: T(' · Deine Passwörter sind gesperrt', ' · Your passwords are locked'),
        }[login];
        $('wish').title = $('wish').textContent;
        return;
    }
    $('wish').lastElementChild.textContent = T(` möchte ${question.wish}`, ` wants to ${question.wish}`);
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
    row.innerHTML = `<i></i><span></span><button class="x" aria-label="${T('Tab schließen', 'Close tab')}"><svg viewBox="0 0 16 16"><path d="m5 5 6 6m0-6-6 6"/></svg></button>`;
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
    entry('pin').textContent = tab.pinned ? T('Nicht mehr anheften', 'Unpin') : T('Anheften', 'Pin');
    entry('mute').textContent = tab.muted ? T('Ton an', 'Unmute') : T('Ton aus', 'Mute');
    entry('mute').disabled = tab.asleep;
    $('tabMenu').hidden = false;
    // A right click does not give it the keyboard by itself; Esc and the arrows need it.
    send('menuKeyboard');
    clicked = true;   // so that closing gives the keyboard back to the page
    $('tabMenu').focus({ preventScroll: true });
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
document.addEventListener('keydown', event => {
    if (menuFor === null) return;
    const all = [...$('tabMenu').querySelectorAll('button:enabled')], at = all.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeTabMenu(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        all[(at + (event.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
    }
}, true);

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
        const name = tab.title || tab.site || T('Neuer Tab', 'New tab');
        row.classList.toggle('active', tab.id === state.active);
        row.classList.toggle('loading', tab.loading);
        brood(row, tab.loading && state.antics);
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
    return `${(bytes / unit[0]).toLocaleString(LOCALE, { maximumFractionDigits: unit[0] === 1e3 ? 0 : 1 })} ${unit[1]}`;
};
const left = seconds => seconds < 60 ? `${Math.ceil(seconds)} s` : seconds < 3600 ? `${Math.round(seconds / 60)} min`
    : `${(seconds / 3600).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} h`;
function makeFile(id) {
    const row = document.createElement('div');
    row.className = 'file';
    row.innerHTML = `<div><span></span><small></small></div>
        <button data-command="pause" aria-label="${T('Anhalten', 'Pause')}" title="${T('Anhalten', 'Pause')}">${icon('M6 4v8m4-8v8')}</button>
        <button data-command="resume" aria-label="${T('Fortsetzen', 'Resume')}" title="${T('Fortsetzen', 'Resume')}">${icon('m6 4 6 4-6 4z')}</button>
        <button data-command="folder" aria-label="${T('Im Ordner zeigen', 'Show in folder')}" title="${T('Im Ordner zeigen', 'Show in folder')}">${icon('M2.5 12.5v-9h4l1.5 2h5.5v7z')}</button>
        <button data-command="cancel" aria-label="${T('Abbrechen', 'Cancel')}" title="${T('Abbrechen', 'Cancel')}">${icon('m5 5 6 6m0-6-6 6')}</button>
        <button data-command="forget" aria-label="${T('Aus der Liste entfernen', 'Remove from the list')}" title="${T('Aus der Liste entfernen', 'Remove from the list')}">${icon('m5 5 6 6m0-6-6 6')}</button><hr>`;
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
            running: [item.total ? T(`${size(item.received)} von ${size(item.total)}`, `${size(item.received)} of ${size(item.total)}`) : size(item.received),
                item.total && item.speed ? left((item.total - item.received) / item.speed) : ''].filter(Boolean).join(' · '),
            paused: T('Angehalten', 'Paused'), done: size(item.received), failed: T('Fehlgeschlagen', 'Failed'),
        }[item.state];
        row.style.setProperty('--part', active ? part : 0);
        const shown = { running: ['pause', 'cancel'], paused: ['resume', 'cancel'], done: ['folder', 'forget'], failed: ['forget'] }[item.state];
        for (const button of row.querySelectorAll('button')) button.hidden = !shown.includes(button.dataset.command);
    }
    const active = list.filter(item => item.state === 'running' || item.state === 'paused');
    const total = active.reduce((sum, item) => sum + item.total, 0), known = active.every(item => item.total);
    const percent = known && total ? Math.floor(100 * active.reduce((sum, item) => sum + item.received, 0) / total) : null;
    running = active.length;
    // The little bird at the top sits on the downloads until they hatch.
    if (!menu) brood($('logo'), running > 0 && state.antics);
    const loads = $('loads');
    loads.hidden = !list.length;
    loads.classList.toggle('running', running > 0);
    loads.classList.toggle('unknown', running > 0 && percent === null);
    if (percent === null) loads.style.removeProperty('--part'); else loads.style.setProperty('--part', percent);
    const paused = running > 0 && active.every(item => item.state === 'paused');
    loads.lastElementChild.textContent = !running ? 'Downloads'
        : paused ? (percent === null ? T('Angehalten', 'Paused') : T(`Angehalten · ${percent} %`, `Paused · ${percent}%`))
        : percent === null ? T('Lädt …', 'Loading …') : T(`Lädt … ${percent} %`, `Loading … ${percent}%`);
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
    document.documentElement.addEventListener('mouseleave', () => { inside = false; if ($('pageMenu').hidden) closeMenu(); });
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
    over = abovePage;
    secret = isSecret;
    $('secret').hidden = !secret;
    $('palette').classList.toggle('secret', secret);
    $('query').placeholder = secret ? T('Privat suchen oder Adresse eingeben', 'Search privately or enter address') : T('Suchen oder Adresse eingeben', 'Search or enter address');
    covered = false;
    $('palette').classList.toggle('over', !scene);
    $('palette').classList.toggle('scene', scene);
    $('palette').classList.remove('typing');
    $('eggs').replaceChildren();
    $('welcome').hidden = true;
    moveSky();
    season.update(state.antics && !secret);
    if (scene) { bird.arrive(secret, { open: state.tabs.length, antics: state.antics }); if (!secret) send('start', { day: today(), week: monday() }); }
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
// --- The first start ---
function greet({ sources }) {
    $('eggs').replaceChildren();
    $('welcome').hidden = false;
    $('welcomeNote').textContent = '';
    $('welcomeImport').hidden = !sources.length;
    $('welcomeImport').disabled = false;
    $('welcomeImport').textContent = T(`Lesezeichen aus ${listed(sources)} übernehmen`, `Import bookmarks from ${listed(sources)}`);
    $('welcomeDefault').hidden = false;
    send('checkDefault');
    bird.welcome();
}
const listed = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${T('und', 'and')} ${names.at(-1)}`;
$('welcomeImport').addEventListener('click', () => send('importAll'));
$('welcomeDefault').addEventListener('click', () => send('makeDefault'));
$('welcomeDone').addEventListener('click', () => {
    $('welcome').hidden = true;
    send('welcomed');
    $('query').focus();
});
addEventListener('online', () => { if (dark.shown) send('reload'); });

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
    return date.toDateString() === today.toDateString() ? T('Heute', 'Today') : date.toDateString() === yesterday.toDateString() ? T('Gestern', 'Yesterday')
        : date.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
};
function renderLibrary(list, more) {
    const groups = new Map();
    for (const item of list) {
        const date = new Date(item.last * 1000);
        const group = view === 'history' ? dayOf(date) : item.folder ?? '';
        item.note = view === 'history' ? date.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }) : '';
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(item);
    }
    // Bookmarks outside of any folder come first.
    const names = [...groups.keys()].sort((a, b) => view === 'history' ? 0 : (a !== '') - (b !== ''));
    folders = view === 'bookmarks' ? names.filter(Boolean) : [];
    $('pages').replaceChildren(...names.flatMap(name => {
        const title = document.createElement('h2');
        title.textContent = name;
        if (view === 'bookmarks' && name) title.append(pencil(T('Ordner umbenennen', 'Rename folder'), () => renameFolder(title, name)));
        return [...(name ? [title] : []), ...groups.get(name).map(makePage)];
    }));
    const hint = document.createElement('p');
    if (!list.length) hint.textContent = $('filter').value ? T('Nichts gefunden.', 'Nothing found.')
        : view === 'history' ? T('Noch keine besuchten Seiten.', 'No visited pages yet.') : view === 'extensions' ? T('Noch keine Erweiterungen.', 'No extensions yet.') : T('Noch keine Lesezeichen. Das Lesezeichen-Symbol oben oder Strg+D merkt sich die offene Seite.', 'No bookmarks yet. The bookmark button at the top or Ctrl+D keeps the open page.');
    if (more) hint.textContent = T('Ältere Seiten findest du über das Suchfeld.', 'Older pages turn up when you search.');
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
    row.innerHTML = `<button class="open"><b></b><span></span><small></small><time></time></button><button class="x" aria-label="${T('Entfernen', 'Remove')}" title="${T('Entfernen', 'Remove')}"><svg viewBox="0 0 16 16"><path d="m5 5 6 6m0-6-6 6"/></svg></button>`;
    const site = new URL(item.url).hostname.replace(/^www\./, '');
    row.querySelector('b').textContent = site[0]?.toUpperCase() ?? '';
    row.querySelector('span').textContent = item.title || item.url;
    row.querySelector('small').textContent = site;
    row.querySelector('time').textContent = item.note;
    row.firstElementChild.title = item.url;
    const go = (newTab, url = item.page ?? item.url) => leaveFor(url, newTab);
    if (view === 'extensions') {
        row.querySelector('b').textContent = [...item.title][0]?.toUpperCase() ?? '';
        if (item.icon) row.querySelector('b').replaceChildren(make('img', '', { src: item.icon, alt: '' }));
        row.querySelector('small').textContent = `Version ${item.version}`;
        row.firstElementChild.title = item.button ? (item.panel ? T('Seitenleiste öffnen', 'Open its side panel') : T('Knopf drücken', 'Press its button'))
            : item.page ? T('In einem Tab öffnen', 'Open in a tab') : T('Im Store zeigen', 'Show in the store');
        row.firstElementChild.addEventListener('click', () => pressExtension(item));
        const pin = make('button', '', { className: 'edit', ariaLabel: T('Oben anheften', 'Pin to the top'), title: T('Oben anheften', 'Pin to the top') });
        pin.innerHTML = '<svg viewBox="0 0 16 16"><path d="M6 2.5h4M7 2.5v4L4.5 9.5h7L9 6.5v-4M8 9.5v4"/></svg>';
        pin.setAttribute('aria-pressed', item.pinned);
        pin.addEventListener('click', () => { item.pinned = !item.pinned; pin.setAttribute('aria-pressed', item.pinned); send('pinExtension', { id: item.id, pin: item.pinned }); });
        row.lastElementChild.before(pin);
        // Only the store can remove it.
        row.lastElementChild.title = row.lastElementChild.ariaLabel = T('Im Store entfernen', 'Remove in the store');
        row.lastElementChild.addEventListener('click', () => go(true, item.url));
        return row;
    }
    row.firstElementChild.addEventListener('click', event => go(event.ctrlKey));
    row.firstElementChild.addEventListener('mousedown', event => { if (event.button === 1) { event.preventDefault(); go(true); } });
    row.lastElementChild.addEventListener('click', () => { send('forget', { view, url: item.url }); load(); });
    if (view === 'bookmarks') row.lastElementChild.before(pencil(T('Bearbeiten', 'Edit'), () => editBookmark(row, item)));
    return row;
}
// --- Extensions' buttons ---
// As in Chromium's toolbar: a popup, a side panel, or what the extension does itself. Those need one of
// Chromium's tabs; in a private tab, or without a button, the extension's page opens in a tab instead.
function pressExtension(item) {
    const tab = state.tabs.find(t => t.id === state.active);
    hideLibrary();
    over = false;
    $('palette').hidden = true;
    // First the keyboard back to the page: the popup closes when something else takes it.
    send('uncover');
    if (item.button && tab && !tab.private) send('extensionButton', { id: item.id });
    else send('go', { url: item.page ?? item.url, newTab: true });
}
let pinnedShown = '';
function showPinned(list) {
    const key = JSON.stringify(list.map(item => [item.id, item.title]));
    if (key === pinnedShown) return;
    pinnedShown = key;
    $('pinned').replaceChildren(...list.map(item => {
        const button = make('button', '', { ariaLabel: item.title, title: item.title });
        button.append(item.icon ? make('img', '', { src: item.icon, alt: '' }) : make('b', [...item.title][0]?.toUpperCase() ?? ''));
        button.addEventListener('click', () => pressExtension(item));
        return button;
    }));
}
// --- Changing bookmarks ---
let folders = [];   // Those of the bookmarks shown, for the suggestions
function pencil(label, edit) {
    const button = make('button', '', { className: 'edit', ariaLabel: label, title: label });
    button.innerHTML = '<svg viewBox="0 0 16 16"><path d="M10.5 3.5l2 2L6 12H4v-2zM9 5l2 2"/></svg>';
    button.addEventListener('click', edit);
    return button;
}
// Enter keeps it, Esc or leaving it as it was changes nothing.
function editing(form, done) {
    form.addEventListener('submit', event => { event.preventDefault(); done(); });
    form.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); load(); } });
    form.querySelector('[data-cancel]')?.addEventListener('click', load);
}
function editBookmark(row, item) {
    const form = make('form', '', { className: 'page editing' });
    const name = field('title', T('Name', 'Name')), folder = field('folder', T('Ordner (leer: keiner)', 'Folder (empty: none)'));
    name.value = item.title;
    folder.value = item.folder ?? '';
    folder.setAttribute('list', 'folderList');
    const list = make('datalist', '', { id: 'folderList' });
    list.append(...folders.map(name => make('option', '', { value: name })));
    form.append(name, folder, list, make('button', T('Speichern', 'Save'), { className: 'mini' }), make('button', T('Abbrechen', 'Cancel'), { className: 'mini', type: 'button' }));
    form.lastElementChild.dataset.cancel = '';
    editing(form, () => { send('editBookmark', { url: item.url, title: name.value, folder: folder.value }); load(); });
    row.replaceWith(form);
    name.focus();
    name.select();
}
function renameFolder(title, name) {
    const form = make('form', '', { className: 'page editing' }), input = field('folder', T('Ordnername (leer: Ordner auflösen)', 'Folder name (empty: dissolve the folder)'));
    input.value = name;
    form.append(input, make('button', T('Umbenennen', 'Rename'), { className: 'mini' }), make('button', T('Abbrechen', 'Cancel'), { className: 'mini', type: 'button' }));
    form.lastElementChild.dataset.cancel = '';
    editing(form, () => { send('renameFolder', { from: name, to: input.value }); load(); });
    title.replaceWith(form);
    input.focus();
    input.select();
}
// --- Passwords ---
function field(name, placeholder, type = 'text') {
    return make('input', '', { name, placeholder, type, ariaLabel: placeholder, autocomplete: 'off', spellcheck: false, className: 'field' });
}
function secretRow({ origin, user }) {
    const row = make('div', '', { className: 'page secretRow' }), site = origin.replace('https://', '');
    row.dataset.login = JSON.stringify([origin, user]);
    const open = make('button', '', { className: 'open', title: T('Seite öffnen', 'Open the site') }), word = make('code', '', { hidden: true });
    open.append(make('b', site.replace(/^(http:\/\/)?(www\.)?/, '')[0]?.toUpperCase() ?? ''), make('span', site), make('small', user || T('ohne Namen', 'no name')));
    open.addEventListener('click', () => leaveFor(origin, true));
    const act = (label, command, run) => {
        const button = make('button', label, { className: 'mini' });
        button.addEventListener('click', () => run ? run(button) : send('password', { command, origin, user }));
        return button;
    };
    const told = (command, text) => () => { send('password', { command, origin, user }); $('note').textContent = text; };
    const show = act(T('Zeigen', 'Show'), 'show', button => {
        if (word.hidden) return send('password', { command: 'show', origin, user });
        word.hidden = true; word.textContent = ''; button.textContent = 'Zeigen';
    });
    show.classList.add('show');
    const remove = act(T('Löschen', 'Delete'), 'remove', button => {
        if (!button.classList.contains('sure')) { button.classList.add('sure'); button.textContent = T('Wirklich?', 'Sure?'); setTimeout(() => { button.classList.remove('sure'); button.textContent = T('Löschen', 'Delete'); }, 4000); return; }
        send('password', { command: 'remove', origin, user }); load();
    });
    row.append(open, word, act('Name', 'copyUser', told('copyUser', T('Name kopiert.', 'Name copied.'))), act(T('Passwort', 'Password'), 'copy', told('copy', T('Passwort kopiert.', 'Password copied.'))), show, remove);
    return row;
}
function showPassword(origin, user, word) {
    const row = [...document.querySelectorAll('.secretRow')].find(row => row.dataset.login === JSON.stringify([origin, user]));
    if (!row || word === null) return;
    row.querySelector('code').textContent = word;
    row.querySelector('code').hidden = false;
    row.querySelector('.show').textContent = T('Verbergen', 'Hide');
}
function newLogin() {
    if (document.querySelector('.newLogin')) return document.querySelector('.newLogin input').focus();
    const form = make('form', '', { className: 'newLogin card' });
    const invent = make('button', T('Ausdenken', 'Make one up'), { type: 'button', className: 'do' });
    invent.addEventListener('click', () => send('inventPassword'));
    form.append(field('origin', T('Seite, zum Beispiel github.com', 'Site, for example github.com')), field('user', T('Name oder E-Mail', 'Name or email')), field('password', T('Passwort', 'Password'), 'password'), invent, make('button', T('Speichern', 'Save'), { className: 'do' }));
    form.addEventListener('submit', event => {
        event.preventDefault();
        const [origin, user, password] = ['origin', 'user', 'password'].map(name => form.elements[name].value);
        if (!origin.trim() || !password) { $('note').textContent = T('Seite und Passwort brauche ich beide.', 'I need both the site and the password.'); return; }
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
    if (data.state === 'broken') return $('pages').replaceChildren(newBird('asleep'), make('p', T('Die Datei mit den Passwörtern lässt sich nicht lesen. Ich fasse sie nicht an, damit nichts verloren geht.', 'The file with the passwords cannot be read. I leave it alone, so nothing gets lost.')));
    if (!open) {
        const form = make('form', '', { className: 'unlock' }), word = field('master', T('Hauptpasswort', 'Master password'), 'password');
        form.append(word, make('button', T('Entsperren', 'Unlock'), { className: 'do' }));
        form.addEventListener('submit', event => { event.preventDefault(); word.disabled = true; $('note').textContent = T('Einen Moment …', 'One moment …'); send('unlock', { master: word.value }); });
        $('pages').replaceChildren(newBird('hiding'), make('p', T('Deine Passwörter sind gesperrt.', 'Your passwords are locked.')), form);
        return word.focus();
    }
    const master = make('form', '', { className: 'card master' });
    if (data.master) master.append(field('old', T('Altes Hauptpasswort', 'Old master password'), 'password'));
    master.append(field('new', data.master ? T('Neues (leer: keins mehr)', 'New one (empty: none)') : T('Hauptpasswort', 'Master password'), 'password'), field('again', T('Noch einmal', 'Once more'), 'password'), make('button', data.master ? T('Ändern', 'Change') : T('Setzen', 'Set'), { className: 'do' }));
    master.addEventListener('submit', event => {
        event.preventDefault();
        const { old, new: word, again } = master.elements;
        if (word.value !== again.value) { $('note').textContent = T('Die beiden sind nicht gleich.', 'The two do not match.'); return; }
        if (!data.master && word.value.length < 8) { $('note').textContent = T('Nimm mindestens 8 Zeichen.', 'Use at least 8 characters.'); return; }
        $('note').textContent = T('Einen Moment …', 'One moment …');
        send('setMaster', { old: old?.value ?? '', new: word.value });
    });
    const searching = !!$('filter').value;
    $('pages').replaceChildren(
        ...data.list.map(secretRow),
        ...(data.list.length ? [] : [newBird(...(searching ? [] : ['asleep'])), make('p', searching ? T('Nichts gefunden.', 'Nothing found.') : T('Noch keine Passwörter. Meldest du dich irgendwo an, frage ich, ob ich es mir merken soll.', 'No passwords yet. When you sign in somewhere, I ask whether to keep it.'))]),
        ...(searching ? [] : [
            make('h2', T('Sicherheit', 'Security')),
            setting(T('Hauptpasswort', 'Master password'), data.master ? T('Potoo fragt einmal nach jedem Start danach', 'Potoo asks for it once after every start') : T('Ohne eins kann jedes Programm, das unter deinem Namen läuft, an deine Passwörter kommen. Vergisst du es, sind sie weg', 'Without one, any program running under your name can get to your passwords. Forget it and they are gone')), master,
            ...data.never.map(host => action(host, T('Hier soll ich mir nichts merken', 'Nothing to keep here'), T('Wieder fragen', 'Ask again'), () => { send('password', { command: 'allowAgain', origin: host, user: '' }); load(); })),
            action(T('Exportieren', 'Export'), T('Als CSV-Datei im Download-Ordner, für andere Programme. Sie ist nicht verschlüsselt', 'As a CSV file in the downloads folder, for other programs. It is not encrypted'), T('Exportieren', 'Export'), () => send('exportCsv'), T('Wirklich unverschlüsselt?', 'Really unencrypted?')),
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
const TINTS = [['none', T('Schwarz und Weiß', 'Black and white')], ['25 60', T('Rot', 'Red')], ['52 60', 'Orange'], ['85 60', 'Gold'], ['120 60', T('Limette', 'Lime')], ['150 60', T('Grün', 'Green')],
    ['190 60', T('Türkis', 'Teal')], ['230 60', T('Himmelblau', 'Sky blue')], ['262 60', T('Blau', 'Blue')], ['300 60', T('Lila', 'Purple')], ['350 60', 'Pink']];
// Dots to choose from, or a colour of one's own. It shows while the slider moves and is saved when it stops.
function tints(tint, where) {
    const dots = make('div', '', { id: 'dots', role: 'radiogroup', ariaLabel: T('Farbe', 'Colour') });
    dots.append(...TINTS.map(([value, name]) => {
        const dot = make('button', '', { role: 'radio', ariaChecked: String(value === tint), ariaLabel: name, title: name });
        dot.style.setProperty('--dot', parseInt(value) || 0);
        dot.addEventListener('click', () => send('set', { name: 'tint', value }));
        return dot;
    }));
    const [hue, amount] = tint === 'none' ? [300, 60] : tint.split(' ');
    const slider = (id, max, value, label) => make('input', '', { type: 'range', id, min: 0, max, value, ariaLabel: label, title: label });
    const sliders = [slider('hue', 359, hue, T('Farbton', 'Hue')), slider('amount', 100, amount, T('Kräftigkeit', 'Strength'))];
    const chosen = () => sliders.map(slider => slider.value).join(' ');
    for (const slider of sliders) {
        slider.addEventListener('input', () => paint(chosen(), where));
        slider.addEventListener('change', () => send('set', { name: 'tint', value: chosen() }));
    }
    return [setting(T('Farbe', 'Colour'), T('Für die Oberfläche von Potoo. Websites bleiben, wie sie sind, und der Vogel bleibt lila', 'For Potoo itself. Websites stay as they are, and the bird stays purple'), dots),
        setting(T('Eigene Farbe', 'Your own colour'), T('Links der Farbton, rechts wie kräftig er ist', 'The hue on the left, how strong it is on the right'), ...sliders),
        ...(tint === 'none' ? [] : [choice('tintWhere', T('Wo die Farbe hinkommt', 'Where the colour goes'), T('Die Leisten sind die Tabs links und die Zeile oben', 'The bars are the tabs on the left and the line at the top'),
            [['all', T('Überall', 'Everywhere')], ['bars', T('Nur auf die Leisten', 'Only on the bars')], ['rest', T('Überall außer auf die Leisten', 'Everywhere but the bars')]], where)])];
}
function toggle(name, title, hint, value, run = value => send('set', { name, value })) {
    const knob = make('button', '', { className: 'switch', role: 'switch', ariaChecked: String(value), ariaLabel: title });
    knob.addEventListener('click', () => run(knob.ariaChecked !== 'true'));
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
let snackAsked = false;
function snackButton(also) {
    const button = make('button', '', { className: 'snack' });
    button.innerHTML = '<svg viewBox="0 0 24 16" aria-hidden="true"><g fill="#7ed957"><circle cx="4" cy="11" r="3.6"/><circle cx="9" cy="8.6" r="3.8"/><circle cx="14" cy="10.4" r="3.8"/></g><circle cx="19" cy="8" r="4.4" fill="#ff7a59"/><path d="M18 4l-1.4-3M21 4.2l1.6-2.6" stroke="#7ed957" stroke-width="1.3" stroke-linecap="round"/><circle cx="20.4" cy="7.4" r="1.1" fill="#1a1230"/></svg>';
    button.append(T('Raupe spendieren', 'Buy it a bug'));
    button.addEventListener('click', () => { also?.(); leaveFor('https://buymeacoffee.com/lamahr', true); });
    return button;
}
function about() {
    const card = make('div', '', { className: 'about' }), words = make('div', '');
    words.append(make('b', 'Blends in. Blocks ads.'), make('p', T('Der Potoo, auf Deutsch Riesentagschläfer, sitzt tagsüber so still auf seinem Stumpf, dass ihn alle für einen Ast halten. Nachts schnappt er sich mit offenem Schnabel, was vorbeifliegt. Bei uns ist das Werbung.', 'By day, the potoo sits so still on its stump that everyone takes it for a branch. At night it snaps up whatever flies past, beak wide open. Here, that’s ads.')), make('small', T('Ein Projekt von Lamahr, kostenlos und ohne Werbung', 'A project by Lamahr, free and without ads')));
    card.append(newBird(), words, snackButton());
    return card;
}
const KEYS = EN ? [['Ctrl+T', 'New tab'], ['Ctrl+Shift+N', 'Private tab'], ['Ctrl+L', 'Search or enter address'], ['Ctrl+W', 'Close tab'],
    ['Ctrl+Shift+T', 'Reopen closed tab'], ['Ctrl+Tab', 'Next tab'], ['Ctrl+1 to 9', 'Go to this tab'], ['Ctrl+F', 'Find on page'],
    ['Ctrl+Shift+L', 'Offer sign-in data again'], ['Alt+X', 'Hide something on the page'], ['Alt+P', 'Video in mini window'], ['Ctrl+D', 'Bookmark this page'], ['Ctrl+Shift+O', 'Show bookmarks'], ['Ctrl+H', 'History'], ['Ctrl+P', 'Print'],
    ['Ctrl+Plus / Minus / 0', 'Bigger, smaller, normal'], ['Ctrl+Shift+R', 'Reload without cache'], ['F11', 'Full screen'], ['F12', 'Developer tools'], ['Ctrl+Comma', 'Settings']] : [['Strg+T', 'Neuer Tab'], ['Strg+Umschalt+N', 'Privater Tab'], ['Strg+L', 'Suchen oder Adresse eingeben'], ['Strg+W', 'Tab schließen'],
    ['Strg+Umschalt+T', 'Geschlossenen Tab wieder öffnen'], ['Strg+Tab', 'Nächster Tab'], ['Strg+1 bis 9', 'Zu diesem Tab'], ['Strg+F', 'Auf der Seite suchen'],
    ['Strg+Umschalt+L', 'Anmeldedaten noch einmal anbieten'], ['Alt+X', 'Etwas auf der Seite ausblenden'], ['Alt+P', 'Video im Mini-Fenster'], ['Strg+D', 'Lesezeichen setzen'], ['Strg+Umschalt+O', 'Lesezeichen zeigen'], ['Strg+H', 'Verlauf'], ['Strg+P', 'Drucken'],
    ['Strg+Plus / Minus / 0', 'Größer, kleiner, normal'], ['Strg+Umschalt+R', 'Neu laden ohne Zwischenspeicher'], ['F11', 'Vollbild'], ['F12', 'Entwicklerwerkzeuge'], ['Strg+Komma', 'Einstellungen']];
function renderSettings({ values, engines, sites, hidden, search, update, flatpak, blocked, lists, chromium, version }) {
    const top = $('pages').scrollTop, focused = [...$('pages').querySelectorAll('button, select, input')].indexOf(document.activeElement);
    const age = EN ? (lists === null ? 'never loaded' : lists < 3600 ? 'just updated' : lists < 86400 ? `updated ${Math.round(lists / 3600)} h ago`
        : `updated ${Math.round(lists / 86400)} ${Math.round(lists / 86400) === 1 ? 'day' : 'days'} ago`)
        : lists === null ? 'noch nie geladen' : lists < 3600 ? 'gerade aktualisiert' : lists < 86400 ? `vor ${Math.round(lists / 3600)} Std. aktualisiert`
        : `vor ${Math.round(lists / 86400)} ${Math.round(lists / 86400) === 1 ? 'Tag' : 'Tagen'} aktualisiert`;
    const keys = make('dl', '');
    keys.append(...KEYS.flatMap(([key, what]) => [make('dt', key), make('dd', what)]));
    const standard = action(T('Standardbrowser', 'Default browser'), T('Links aus anderen Programmen öffnen sich dann hier', 'Links from other programs then open here'), T('Wird geprüft …', 'Checking …'), () => send('makeDefault'));
    standard.lastElementChild.id = 'makeDefault';
    standard.lastElementChild.disabled = true;
    $('pages').replaceChildren(
        make('h2', T('Allgemein', 'General')),
        choice('search', T('Suchmaschine', 'Search engine'), T('Für alles, was du ins Suchfeld tippst', 'For everything you type into the search box'), engines, values.search),
        choice('theme', T('Aussehen', 'Appearance'), T('Gilt auch für Websites, die beides können', 'Also for websites that offer both'), [['system', T('Wie das System', 'Like the system')], ['light', T('Hell', 'Light')], ['dark', T('Dunkel', 'Dark')]], values.theme),
        ...tints(values.tint, values.tintWhere),
        toggle('restore', T('Tabs wiederherstellen', 'Restore tabs'), T('Öffnet beim Start die Tabs vom letzten Mal. Sie laden erst, wenn du sie ansiehst', 'Opens the tabs from last time at the start. They load once you look at them'), values.restore),
        toggle('askFolder', T('Speicherort erfragen', 'Ask where to save'), T('Fragt bei jedem Download, wohin er soll', 'Asks with every download where it should go'), values.askFolder),
        toggle('sleepTabs', T('Tabs schlafen legen', 'Let tabs sleep'), T('Tabs, die du 30 Minuten nicht angesehen hast, geben ihren Speicher frei. Ein Klick weckt sie', 'Tabs you have not looked at for 30 minutes give their memory back. A click wakes them'), values.sleepTabs),
        toggle('autoMini', T('Videos laufen klein weiter', 'Videos keep playing small'), T('Wechselst du den Tab, während ein Video mit Ton läuft, wandert es ins Mini-Fenster', 'Switch tabs while a video plays with sound, and it moves into the mini window'), values.autoMini),
        standard,
        make('h2', T('Suchergebnisse', 'Search results')),
        toggle('searchFilter', T('Treffer aufräumen', 'Tidy up results'), T('Blockierte Seiten verschwinden aus den Treffern. Fahr über einen Treffer, um seine Seite zu blockieren. Alles bleibt auf deinem Computer', 'Blocked sites vanish from the results. Point at a result to block its site. Everything stays on your computer'), search.on, on => send('searchFilter', { on })),
        ...(search.on ? search.engines : []).map(({ id, name, on }) => toggle('searchFilter-' + id, name, T('Hier aufräumen', 'Tidy up here'), on, on => send('searchFilter', { engine: id, on }))),
        ...search.block.map(site => action(site, T('Taucht in den Treffern nicht mehr auf', 'No longer shows up in the results'), T('Wieder erlauben', 'Allow again'), () => send('searchFilter', { allow: site }))),
        make('h2', T('Der Vogel', 'The bird')),
        toggle('antics', T('Faxen machen', 'Antics'), T('Fängt Werbung, brütet Tabs aus, fliegt mit deiner Suche los. Aus: Er sitzt nur da', 'Catches ads, hatches tabs, flies off with your search. Off: it just sits there'), values.antics),
        make('h2', T('Werbeblocker und Datenschutz', 'Ad blocker and privacy')),
        action(T('Filterlisten', 'Filter lists'), T(`${blocked.toLocaleString(LOCALE)} Anfragen seit dem Start blockiert, Listen ${age}`, `${blocked.toLocaleString(LOCALE)} requests blocked since the start, lists ${age}`), T('Aktualisieren', 'Update'), button => { button.textContent = T('Lädt …', 'Loading …'); button.disabled = true; send('updateLists'); }),
        ...sites.map(site => action(site, T('Der Werbeblocker ist hier aus', 'The ad blocker is off here'), T('Wieder einschalten', 'Turn back on'), () => send('toggleSite', { site }))),
        ...hidden.map(([site, count]) => action(site, count === 1 ? T('Eine Sache hast du hier ausgeblendet', 'You hid one thing here') : T(`${count} Sachen hast du hier ausgeblendet`, `You hid ${count} things here`), T('Zurückholen', 'Bring back'), () => send('showHidden', { site }))),
        toggle('thirdParty', T('Cookies von Drittanbietern', 'Third-party cookies'), T('Nur nötig, wenn eine Anmeldung sonst nicht klappt', 'Only needed when a sign-in does not work otherwise'), values.thirdParty),
        action(T('Cookies und Websitedaten', 'Cookies and site data'), T('Meldet dich auf allen Websites ab. Ein Rest verschwindet erst beim Beenden', 'Signs you out of every website. A little of it only goes when Potoo ends'), T('Löschen', 'Delete'), () => { send('clearSites'); $('note').textContent = T('Gelöscht. Offene Seiten merken es beim nächsten Laden.', 'Deleted. Open pages notice when they next load.'); }, T('Wirklich überall abmelden?', 'Really sign out everywhere?')),
        action(T('Verlauf', 'History'), T('Alle besuchten Seiten', 'All visited pages'), T('Löschen', 'Delete'), () => { send('clearHistory'); $('note').textContent = T('Verlauf gelöscht.', 'History deleted.'); }, T('Wirklich löschen?', 'Really delete?')),
        make('h2', T('Über Potoo', 'About Potoo')), about(),
        ...(update === 'ready' ? [
            action(T('Update bereit', 'Update ready'), flatpak ? T('Die neue Version ist installiert. Sie kommt beim nächsten Start von Potoo', 'The new version is installed. It arrives with the next start of Potoo')
                : T('Chromium ist neu gebaut und getestet. Es kommt beim nächsten Start von Potoo', 'Chromium is built and tested. It arrives with the next start of Potoo'), T('Jetzt neu starten', 'Restart now'), () => send('restart'), T('Potoo neu starten?', 'Restart Potoo?')),
        ] : flatpak ? [
            setting(`Potoo ${version}, Chromium ${chromium}`, update ? T('Es gibt eine neue Version. Installiere sie in der Softwareverwaltung deines Systems', 'There is a new version. Install it with the software manager of your system')
                : T('Updates kommen von allein. Du merkst es am Punkt neben den Einstellungen', 'Updates arrive by themselves. A dot next to the settings tells you')),
        ] : update ? [
            action(T('Chromium-Update verfügbar', 'Chromium update available'), T(`Installiert ist ${chromium}. Potoo baut Chromium selbst, mit H.264 für Twitch und Co. Das dauert einige Stunden, Potoo kann dabei offen bleiben. Die neue Version kommt beim nächsten Start`, `${chromium} is installed. Potoo builds Chromium itself, with H.264 for Twitch and co. That takes a few hours, and Potoo can stay open meanwhile. The new version arrives with the next start`), T('Jetzt bauen', 'Build now'), () => send('update')),
            action(T('Über Nacht bauen', 'Build overnight'), T('Wie oben, danach geht der Computer in den Standby', 'Like above, then the computer goes to sleep'), T('Bauen, dann Standby', 'Build, then sleep'), () => send('update', { standby: true }), T('Wirklich mit Standby?', 'Really with sleep?')),
        ] : [
            action(T('Potoo ist aktuell', 'Potoo is up to date'), `Version ${version}, Chromium ${chromium}`, T('Nach Updates suchen', 'Check for updates'), button => { button.textContent = T('Sucht …', 'Checking …'); button.disabled = true; send('checkUpdate'); }),
        ]),
        make('h2', T('Tastenkürzel', 'Keyboard shortcuts')), keys);
    $('pages').scrollTop = top;
    if (focused >= 0) $('pages').querySelectorAll('button, select, input')[focused]?.focus();
}

// Deleting everything takes a second click.
function askAgain(on) {
    clearTimeout(confirming);
    $('clearHistory').classList.toggle('sure', on);
    $('clearHistory').textContent = on ? T('Wirklich alles löschen?', 'Really delete everything?') : T('Verlauf löschen', 'Clear history');
    if (on) confirming = setTimeout(askAgain, 4000, false);
}
$('clearHistory').addEventListener('click', () => {
    if (!$('clearHistory').classList.contains('sure')) return askAgain(true);
    askAgain(false);
    send('clearHistory');
    load();
});
$('importBrave').addEventListener('click', () => {
    // The password store of the system may ask first: say so, and only once.
    if (view === 'passwords') { $('importBrave').disabled = true; $('note').textContent = T('Frage die anderen Browser …', 'Asking the other browsers …'); }
    send(view === 'passwords' ? 'importPasswords' : 'importBrave');
});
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

// --- Undo closing a tab ---
function endUndo() {
    clearTimeout(undoing);
    undoing = null;
    renderHeader();
}
$('undoClose').addEventListener('click', () => { endUndo(); send('page', { command: 'reopen', index: 0 }); });

// --- The menu behind "⋯" ---
// For everyone who would rather click than learn shortcuts. Like the menu of a tab, it lives in the
// menu view, which shell.rs then shrinks to the size of the menu, right below the button.
$('more').addEventListener('click', () => send('pageMenu', { x: Math.round($('more').getBoundingClientRect().left) }));
function openPageMenu(zoom) {
    const tab = state.tabs.find(tab => tab.id === state.active);
    closeTabMenu();
    document.documentElement.classList.add('pageMenu');
    $('pageMenu').hidden = false;
    for (const button of $('pageMenu').querySelectorAll('[data-page]')) button.disabled = !tab?.site;
    // The tabs closed last, newest first: one of them was probably closed by mistake.
    $('recent').hidden = !state.closed.length;
    $('recent').querySelectorAll('button').forEach(button => button.remove());
    $('recent').append(...state.closed.map((tab, index) => {
        const button = make('button', '', { role: 'menuitem', title: tab.site ?? '' });
        button.dataset.command = 'reopen';
        button.dataset.index = index;
        button.append(make('span', tab.title || tab.site || T('Ohne Titel', 'Untitled')));
        if (index === 0) button.append(make('kbd', T('Strg+Umschalt+T', 'Ctrl+Shift+T')));
        return button;
    }));    shell.zoomShown(zoom);
    send('pageMenuSize', { width: Math.ceil($('pageMenu').offsetWidth), height: Math.ceil($('pageMenu').offsetHeight) });
    // The arrow keys start from here.
    $('pageMenu').focus();
}
$('pageMenu').addEventListener('click', event => {
    const button = event.target.closest('button'), command = button?.dataset.command;
    if (!command) return;
    if (command.startsWith('zoom')) return send('page', { command });
    closeMenu();
    send('page', { command, index: Number(button.dataset.index ?? 0) });
});
$('pageMenu').addEventListener('keydown', event => {
    const all = [...$('pageMenu').querySelectorAll('button:enabled')], at = all.indexOf(document.activeElement);
    if (event.key === 'Escape') { clicked = true; closeMenu(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        all[(at + (event.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
    }
});
// A click on the page or anywhere else takes the focus away.
if (menu) addEventListener('blur', () => { if (!$('pageMenu').hidden) closeMenu(); });
$('place').addEventListener('click', () => send('editAddress'));
// No menu on buttons and tabs, but text fields keep theirs for pasting with only a mouse.
document.addEventListener('contextmenu', event => {
    const field = event.target.closest?.('input, textarea, [contenteditable=""], [contenteditable="true"]');
    if (!field || field.disabled || field.type === 'checkbox' || field.type === 'range') event.preventDefault();
});

let day = '';
const tick = () => {
    const now = new Date();
    $('clock').textContent = now.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
    $('date').textContent = now.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
    moveSky();
    if (!$('palette').hidden) season.update(state.antics && !secret);
    if (!menu && today() !== day) { day = today(); send('day', { day }); }
    setTimeout(tick, 60_000 - (now % 60_000));
};
tick();

const dim = matchMedia('(prefers-color-scheme: dark)');
// The colour the user has chosen, like "300 60" (hue and amount), and where it goes. See the top of shell.css.
function paint(tint, where) {
    const root = document.documentElement, [hue, amount] = tint.split(' ');
    if (tint === 'none') delete root.dataset.tint; else root.dataset.tint = where;
    root.style.setProperty('--hue', hue === 'none' ? 300 : hue);
    root.style.setProperty('--amount', (amount ?? 60) / 100);
    if (!menu) theme();
}
// The window needs the colour of the bars too: for the corners of the page, and before anything is drawn.
const pixel = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
let told = '';
function theme() {
    pixel.fillStyle = getComputedStyle(document.body).backgroundColor;
    pixel.fillRect(0, 0, 1, 1);
    const color = [...pixel.getImageData(0, 0, 1, 1).data.slice(0, 3)], now = `${dim.matches} ${color}`;
    if (now !== told) send('theme', { dark: dim.matches, color });
    told = now;
}
if (menu) {
    send('refresh');
} else {
    dim.addEventListener('change', theme);
    theme();
    send('ready');
    setInterval(() => send('refresh'), 2000);
}
