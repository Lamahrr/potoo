// What Potoo does besides sitting there: props for certain words, hunting ads, flying off with a
// search, a bending bough and the hunt in the dark. Can be switched off in the settings.
'use strict';

// --- Words it reacts to while the user types. All of it stays in this window. ---
// `behind` is drawn behind the body, `front` in front of it, in the coordinates of BIRD.
const WORDS = [
    { name: 'Regenschirm', label: T('Regenschirm', 'Umbrella'), word: T('wetter', 'weather'), match: /wetter|regen(?!t)|\bweather\b|\brain\b/i, says: T(['Ich bleib trocken. Du?', 'Schirm hab ich. Und du so?'], ['I stay dry. You?', 'Got my umbrella. And you?']),
        behind: '<g class="rain" stroke="#9cc4ff" stroke-width="5" stroke-linecap="round"><path d="M-20-150l-6 22M40-170l-6 22M100-150l-6 22M170-172l-6 22M232-148l-6 22"/><path d="M8-160l-6 22M72-146l-6 22M136-162l-6 22M202-150l-6 22M262-168l-6 22"/></g><g transform="rotate(9 104 150)"><path d="M104-62V170" stroke="#f3edff" stroke-width="7" stroke-linecap="round"/><path d="M-16 8C-8-78 216-78 224 8Q194-12 164 8Q134-12 104 8Q74-12 44 8Q14-12-16 8Z" fill="#ff6f91"/><path d="M44 8C48-40 80-58 104-58C128-58 160-40 164 8Q134-12 104 8Q74-12 44 8Z" fill="#ffd1dc"/></g>' },
    { name: 'Pizza', label: T('Pizza', 'Pizza'), word: T('pizza', 'pizza'), match: /pizza/i, says: T(['Das Stück gehört jetzt mir.', 'Welche Pizza? Hier war keine Pizza.'], ['This slice is mine now.', 'What pizza? There was no pizza.']),
        front: '<g class="stolen"><path d="M208 98L290 70Q302 102 286 134Z" fill="#ffd45e"/><path d="M290 70Q302 102 286 134L298 138Q318 102 301 64Z" fill="#d98a3d"/><circle cx="262" cy="94" r="8.5" fill="#d9413b"/><circle cx="272" cy="116" r="7.5" fill="#d9413b"/><circle cx="238" cy="103" r="5.5" fill="#d9413b"/><path d="M252 116q2 20-1 26" stroke="#ffd45e" stroke-width="6" stroke-linecap="round" fill="none"/></g>' },
    { name: 'Controller', label: T('Controller', 'Controller'), word: T('steam', 'steam'), match: /\bsteam|\bspiel|\bgam(e|ing)|zocken|playstation|\bxbox|nintendo/i, says: T(['Eine Runde noch.', 'Player 2 ist bereit.'], ['One more round.', 'Player 2 is ready.']),
        front: '<g transform="translate(2 -30)"><g class="pad"><path d="M128 168C138 160 196 160 206 168C222 178 230 214 216 220C204 224 196 206 186 204H148C138 206 130 224 118 220C104 214 112 178 128 168Z" fill="#1d1830" stroke="#f3edff" stroke-width="4"/><path d="M140 178v16M132 186h16" stroke="#f3edff" stroke-width="6" stroke-linecap="round"/><circle class="b1" cx="190" cy="179" r="5" fill="#ffcf4a"/><circle class="b2" cx="201" cy="188" r="5" fill="#ff6f91"/></g></g>' },
    { name: 'Kopfhörer', label: T('Kopfhörer', 'Headphones'), word: T('musik', 'music'), match: /musik|\bmusic|spotify|\bsongs?\b|playlist/i, says: T(['Lauter.', 'Das ist mein Lied.'], ['Louder.', 'This is my song.']),
        front: '<path d="M116 66C106 8 172 0 188 40" fill="none" stroke="#f3edff" stroke-width="11" stroke-linecap="round"/><ellipse cx="116" cy="84" rx="18" ry="25" fill="#f3edff"/><ellipse cx="112" cy="84" rx="9" ry="15" fill="#ff6f91"/><g class="notes" fill="#ffcf4a" font-size="38" font-weight="700"><text x="212" y="40">♪</text><text x="236" y="10">♫</text></g>' },
    { name: 'Kaffee', label: T('Kaffee', 'Coffee'), word: T('kaffee', 'coffee'), match: /kaffee|coffee|espresso/i, says: T(['Nachtschicht. Schwarz, bitte.', 'Ohne Kaffee bin ich ein Ast.'], ['Night shift. Black, please.', 'Without coffee I’m a branch.']),
        front: '<g transform="translate(2 -10)"><path d="M196 154h50v34q0 18-18 18h-14q-18 0-18-18z" fill="#f3edff"/><path d="M246 162q20 0 18 16t-21 12" fill="none" stroke="#f3edff" stroke-width="7"/><ellipse cx="221" cy="155" rx="25" ry="6" fill="#6b3f2a"/><path class="steam" d="M212 142q-8-10 0-18t0-18M230 142q-8-10 0-18t0-18" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="5" stroke-linecap="round"/></g>' },
    { name: 'Sonnenbrille', label: T('Sonnenbrille', 'Sunglasses'), word: T('urlaub', 'holiday'), match: /urlaub|\bstrand|\bsonne|\bbeach|\bholiday/i, says: T(['Nimm mich mit.', 'Sonne ist nicht so meins.'], ['Take me with you.', 'Sun isn’t really my thing.']),
        front: '<g class="shades"><path d="M140 58L92 52" stroke="#0f0b1c" stroke-width="8" stroke-linecap="round"/><path d="M130 43H200Q206 100 167 101Q132 100 130 43Z" fill="#0f0b1c" stroke="#8f7fc4" stroke-width="3"/><path d="M146 60l12 24M158 59l7 14" stroke="#fff" stroke-opacity=".5" stroke-width="4" stroke-linecap="round"/></g>' },
    { name: 'Weihnachtsmütze', label: T('Weihnachtsmütze', 'Santa hat'), word: T('weihnachten', 'christmas'), match: /weihnacht|christmas|nikolaus|\bxmas/i, says: T(['Ho ho hu-huuu.', 'Ich wünsch mir Motten.'], ['Ho ho hoo-hoooo.', 'I’m wishing for moths.']),
        front: '<g><path d="M108 46C104 4 138-30 92-46C62-52 50-28 46-10C70-22 84-14 88 8C90 24 92 36 96 50L182 34C170 2 140-30 100-46Z" fill="#e0405a"/><path d="M100 48Q140 24 182 34" stroke="#fff" stroke-width="18" stroke-linecap="round" fill="none"/><circle cx="46" cy="-4" r="14" fill="#fff"/></g>' },
    { name: 'Ruf', label: T('Ruf', 'Call'), word: 'potoo', match: /\bpotoos?\b(?![.-])|tagschl(ä|ae)fer/i, says: T(['Huuuu … huu … hu.', 'Das war ich. Schön traurig, oder?'], ['Hooooo … hoo … ho.', 'That was me. Beautifully sad, right?']), call: true,
        front: `<g class="hoots" fill="#f3edff" font-weight="800" font-style="italic"><text x="214" y="34" font-size="30">${T('huu', 'hoo')}</text><text x="246" y="-4" font-size="24">${T('huu', 'hoo')}</text><text x="270" y="-36" font-size="18">${T('hu', 'ho')}</text></g>` },
    { name: 'Katze', label: T('Katze', 'Cat'), word: T('katze', 'cat'), match: /katze|\bcats?\b/i, says: T(['KATZE?! WO?!', 'Das ist nicht witzig.'], ['CAT?! WHERE?!', 'That’s not funny.']), scared: true },
];

// On the day it first hatched, a year or more ago
const PARTY = { name: 'Partyhut',
    behind: '<g class="confetti"><rect x="-10" y="-120" width="10" height="16" rx="2" fill="#ffd166" transform="rotate(20 -5 -112)"/><rect x="60" y="-160" width="10" height="16" rx="2" fill="#ff6f91" transform="rotate(-30 65 -152)"/><rect x="230" y="-130" width="10" height="16" rx="2" fill="#7ee0ff" transform="rotate(40 235 -122)"/><rect x="270" y="-60" width="10" height="16" rx="2" fill="#9bf6a0" transform="rotate(-15 275 -52)"/><rect x="-40" y="-40" width="10" height="16" rx="2" fill="#c4b0ff" transform="rotate(60 -35 -32)"/><rect x="200" y="-190" width="10" height="16" rx="2" fill="#ffd166" transform="rotate(-50 205 -182)"/></g>',
    front: '<g class="party"><path d="M104 46L132-48L182 34Z" fill="#ffd166"/><path d="M116 10L166 10M125-20L148-20" stroke="#ff6f91" stroke-width="9"/><path d="M102 46Q142 30 184 34" stroke="#a78bfa" stroke-width="8" fill="none" stroke-linecap="round"/><circle cx="132" cy="-50" r="11" fill="#ff6f91"/></g>' };

// --- The flying bird ---
const FLYER = `<svg class="flyer" viewBox="-20 -60 360 290" aria-hidden="true">
    <g class="far"><path d="M130 100C136 56 128 20 108-26C160-6 196 46 196 96Z" fill="#4a2f9e"/></g>
    <path d="M78 112L-8 108L10 126L-4 142L88 138Z" fill="url(#wing)"/>
    <path d="M60 116C96 78 166 62 222 54L230 44L238 52L250 46L254 56C278 64 290 84 288 104C280 136 228 154 164 154C116 154 78 140 60 116Z" fill="url(#plumage)"/>
    <path d="M286 80C302 86 310 100 303 116C299 110 292 108 284 108Z" fill="#7256d6"/><path d="M290 106C266 116 240 116 218 106" fill="none" stroke="#2a1d52" stroke-width="5.5" stroke-linecap="round"/>
    <circle cx="246" cy="84" r="21" fill="#2a1d52"/><circle cx="246" cy="84" r="17" fill="#ffcf4a"/><circle cx="250" cy="84" r="9" fill="#1a1230"/><circle cx="254" cy="80" r="3" fill="#fff"/>
    <g class="near"><path d="M112 110C104 56 78 14 34-34C104-18 176 40 194 106C170 122 134 122 112 110Z" fill="url(#wing)"/><path d="M128 100C120 66 104 38 82 12M152 100C146 72 132 48 112 26" fill="none" stroke="#a78bfa" stroke-width="5" stroke-linecap="round"/></g>
    <g class="letter"><rect x="256" y="112" width="84" height="44" rx="5" fill="#fff"/><text x="298" y="139" text-anchor="middle" font-size="15" font-weight="700" fill="#5236ad"></text></g></svg>`;
const flight = { running: false, timers: [] };
// Off it goes with the words; `done` shows the page behind it.
function flyOff(words, done) {
    const scene = document.getElementById('palette'), start = document.getElementById('perch').getBoundingClientRect(), room = scene.getBoundingClientRect();
    const holder = document.createElement('div'), wake = document.createElement('div');
    holder.className = 'flight'; wake.className = 'wake';
    holder.innerHTML = FLYER;
    holder.querySelector('text').textContent = words.length > 9 ? words.slice(0, 8) + '…' : words;
    scene.append(wake, holder);
    scene.classList.add('flying');
    const from = start.left - room.left - 20, top = start.top - room.top - 40, way = room.width - from + 60, ms = 720;
    holder.animate([
        { transform: `translate(${from}px, ${top}px) rotate(8deg) scale(.8)` },
        { transform: `translate(${from + way * .12}px, ${top + 26}px) rotate(-4deg)`, offset: .28 },
        { transform: `translate(${from + way * .5}px, ${top - 50}px) rotate(-14deg)`, offset: .64 },
        { transform: `translate(${from + way}px, ${top - 190}px) rotate(-20deg)` }], { duration: ms, easing: 'cubic-bezier(.45, .05, .8, .75)', fill: 'forwards' });
    wake.animate([{ clipPath: 'polygon(0 0, 0 0, -30% 100%, 0 100%)' }, { clipPath: 'polygon(0 0, 22% 0, 0 100%, 0 100%)', offset: .4 },
        { clipPath: 'polygon(0 0, 130% 0, 100% 100%, 0 100%)' }], { duration: ms, easing: 'ease-in', fill: 'forwards' });
    flight.running = true;
    flight.timer = setTimeout(() => { done(); endFlight(); }, ms);
}
function endFlight() {
    clearTimeout(flight.timer);
    flight.running = false;
    document.getElementById('palette').classList.remove('flying');
    for (const old of document.querySelectorAll('.flight, .wake')) old.remove();
}

// --- Blocked ads fly past as prey, into the beak of the bird in the corner ---
const ADS = ['AD', '-50%', 'SALE', T('GRATIS', 'FREE'), T('JETZT!', 'NOW!'), 'COOKIES?'];
function hunt(corner, count) {
    const start = document.getElementById('place').getBoundingClientRect(), many = Math.min(count, 3);
    for (let i = 0; i < many; i++) {
        const prey = document.createElement('b');
        prey.className = 'prey';
        prey.textContent = ADS[Math.floor(Math.random() * ADS.length)];
        document.body.append(prey);
        const from = Math.min(start.left + start.width / 2, 620), hop = part => 11 + Math.sin(part * 14 + i) * 7;
        const path = prey.animate([0, .2, .4, .6, .8, 1].map(part => ({
            transform: `translate(${from + (38 - from) * part}px, ${part === 1 ? 12 : hop(part)}px) rotate(${Math.sin(part * 12 + i * 2) * 13}deg) scale(${part === 1 ? .2 : 1})`,
            opacity: part === 0 ? 0 : 1 })), { duration: 1250, delay: i * 330, easing: 'ease-in', fill: 'both' });
        setTimeout(() => corner.classList.add('gulp'), i * 330 + 1000);
        path.onfinish = () => { prey.remove(); corner.classList.remove('gulp'); };
    }
    const sum = document.createElement('b');
    sum.className = 'eaten';
    sum.textContent = `+${count.toLocaleString('de-DE')}`;
    setTimeout(() => { document.body.append(sum); setTimeout(() => sum.remove(), 1600); }, many * 330 + 900);
}

// --- The egg in which a tab loads ---
function brood(row, loading) {
    const egg = row.querySelector('.egg');
    if (loading && !egg) {
        const next = document.createElement('em');
        next.className = 'egg';
        next.innerHTML = '<u></u><u></u>';
        row.append(next);
    } else if (!loading && egg && !egg.classList.contains('hatched')) {
        egg.classList.add('hatched');
        setTimeout(() => egg.remove(), 520);
    } else if (loading && egg.classList.contains('hatched')) {
        egg.remove();
        brood(row, true);
    }
}

// --- The bough that bends under too many tabs. Same curve for drawing it and for sitting on it. ---
const BOUGH = { sag: 0, width: 620, at(x) { return this.sag * (1 - x / this.width) ** 2; } };
function drawBough(tabs) {
    const branch = document.getElementById('branch');
    branch.querySelector('.bough')?.remove();
    BOUGH.width = branch.offsetWidth || 620;
    BOUGH.sag = tabs >= 20 ? Math.min(12 + (tabs - 20) * 1.1, 34) : 0;
    if (!BOUGH.sag) return;
    const steps = Array.from({ length: 21 }, (_, i) => BOUGH.width * i / 20), line = (list, add) => list.map(x => `${x.toFixed(1)} ${(BOUGH.at(x) + add(x)).toFixed(1)}`).join('L');
    const wood = document.createElement('div');
    wood.className = 'bough';
    wood.innerHTML = `<svg width="${BOUGH.width + 1400}" height="80" viewBox="0 -10 ${BOUGH.width + 1400} 80"><path d="M${line(steps, () => 0)}L${BOUGH.width + 1400} -60V10L${line([...steps].reverse(), x => 8 + x / BOUGH.width * 8)}Z" fill="#6d4b3a"/>
        <path d="M${line(steps.slice(2), () => 5)}" fill="none" stroke="#8d6650" stroke-width="2.5" stroke-dasharray="34 18"/>
        <path d="M${BOUGH.width * .7} ${BOUGH.at(BOUGH.width * .7) + 2}q14 -26 34 -22q-4 22 -34 22M${BOUGH.width * .86} 2q-2 -22 -22 -26q-2 20 22 26" fill="#5f9c6b"/></svg>
        <i class="toes"></i>`;
    branch.append(wood);
}

// --- No internet: the bird holds the torch, the user catches moths ---
const dark = (() => {
    const room = document.getElementById('dark'), animal = newBird('lit'), lamp = document.getElementById('torch');
    const score = document.getElementById('score'), words = document.getElementById('darkWords');
    animal.querySelector('.body').append(part('<path d="M150 176l62-18 8 26-62 18z" fill="#2c2640"/><path d="M212 154l22-12 14 44-24 2z" fill="#4a4168"/><path class="glass" d="M236 142q16 18 13 44" fill="none" stroke="#fff3b8" stroke-width="8" stroke-linecap="round"/>', 'prop'));
    document.getElementById('watcher').append(animal);
    room.querySelector('.woods').innerHTML = document.querySelector('#sky .woods').innerHTML;
    const pupil = animal.querySelector('.pupil');
    let caught = 0, shown = false, leave = null;
    const pick = list => list[Math.floor(Math.random() * list.length)];
    function aim(x, y) {
        const box = room.getBoundingClientRect(), glass = animal.querySelector('.glass').getBoundingClientRect();
        const fromX = glass.left + glass.width / 2 - box.left, fromY = glass.top + glass.height / 2 - box.top, dx = x - box.left - fromX, dy = y - box.top - fromY;
        room.style.setProperty('--mx', `${x - box.left}px`);
        room.style.setProperty('--my', `${y - box.top}px`);
        lamp.style.cssText = `left: ${fromX}px; top: ${fromY}px; width: ${Math.hypot(dx, dy)}px; rotate: ${Math.atan2(dy, dx)}rad`;
        lookAt(pupil, x, y);
    }
    function wander(moth) {
        if (!shown || !moth.isConnected) return;
        const now = moth.dataset.at ?? '50 50', next = `${8 + Math.random() * 84} ${8 + Math.random() * 70}`;
        moth.dataset.at = next;
        const place = at => { const [x, y] = at.split(' '); return { left: `${x}%`, top: `${y}%` }; };
        moth.animate([place(now), place(next)], { duration: 2600 + Math.random() * 2600, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => wander(moth);
    }
    function hatch() {
        const moth = document.createElement('button');
        moth.className = 'catch';
        moth.tabIndex = -1;
        moth.ariaLabel = T('Falter', 'Moth');
        moth.innerHTML = '<b></b>';
        moth.dataset.at = `${Math.random() * 100} ${Math.random() * 80}`;
        moth.addEventListener('mousedown', event => {
            event.preventDefault();
            if (moth.disabled) return;
            moth.disabled = true;
            caught++;
            score.textContent = caught === 1 ? T('Ein Falter gefangen', 'One moth caught') : T(`${caught} Falter gefangen`, `${caught} moths caught`);
            if (caught % 5 === 0) words.textContent = pick(T(['Läuft bei uns.', 'Wer braucht schon Internet?', 'Noch fünf, dann bin ich satt.', 'Du jagst nicht zum ersten Mal.'], ['We’re on a roll.', 'Who needs the internet anyway?', 'Five more, then I’m full.', 'This isn’t your first hunt.']));
            const at = moth.getBoundingClientRect(), beak = animal.querySelector('.beak').getBoundingClientRect();
            for (const move of moth.getAnimations()) move.pause();
            moth.animate([{ transform: 'none' }, { transform: `translate(${beak.left - at.left - 10}px, ${beak.top - at.top - 10}px) scale(.4)` }], { duration: 380, easing: 'ease-in', fill: 'forwards' });
            setTimeout(() => animal.classList.add('gulp'), 180);
            setTimeout(() => { animal.classList.remove('gulp'); moth.remove(); if (shown) hatch(); }, 520);
        });
        room.querySelector('#swarm').append(moth);
        wander(moth);
    }
    room.addEventListener('mousemove', event => aim(event.clientX, event.clientY));
    document.getElementById('retry').addEventListener('click', () => leave?.());
    return {
        get shown() { return shown; },
        // `back` is what the button does: load again, or end the rehearsal.
        show(label, back) {
            leave = back;
            document.getElementById('retry').textContent = label;
            if (shown) return;
            shown = true;
            caught = 0;
            score.textContent = '';
            words.textContent = pick(T(['Kein Internet. Aber ich hab eine Taschenlampe.', 'Das Netz ist weg. Ich war’s nicht.', 'Funkstille. Fangen wir solange Falter?'], ['No internet. But I’ve got a torch.', 'The net is gone. Wasn’t me.', 'Radio silence. Catch some moths meanwhile?']));
            room.hidden = false;
            document.getElementById('retry').focus({ focusVisible: false });
            const box = room.getBoundingClientRect();
            aim(box.left + box.width * .62, box.top + box.height * .36);
            for (let i = 0; i < 7; i++) hatch();
        },
        hide() {
            if (!shown) return;
            shown = false;
            leave = null;
            room.hidden = true;
            room.querySelector('#swarm').replaceChildren();
        },
    };
})();
