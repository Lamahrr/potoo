// The big antics: its call, midnight on New Year's Eve, the ad boss and the night flight.
'use strict';

// --- Sounds, made here and not recorded ---
let ears = null;
function audio() {
    try { ears ??= new AudioContext(); } catch { return null; }
    if (ears.state === 'suspended') ears.resume().catch(() => {});
    return ears;
}
// A potoo's call: a few sad whistles, each lower and softer than the one before.
function hoot() {
    const room = audio();
    if (!room) return;
    const out = room.createGain(), soft = room.createBiquadFilter(), echo = room.createDelay(), fade = room.createGain();
    out.gain.value = .2;
    soft.type = 'lowpass';
    soft.frequency.value = 2200;
    echo.delayTime.value = .26;
    fade.gain.value = .3;
    out.connect(soft);
    soft.connect(room.destination);
    soft.connect(echo);
    echo.connect(fade);
    fade.connect(echo);
    fade.connect(room.destination);
    let at = room.currentTime + .05;
    for (const [pitch, long, loud] of [[740, 1.05, 1], [655, .6, .8], [600, .55, .66], [552, .5, .54], [508, .5, .44], [470, .62, .36]]) {
        const tone = room.createOscillator(), over = room.createOscillator(), wobble = room.createOscillator(), depth = room.createGain(), thin = room.createGain(), voice = room.createGain();
        over.type = 'triangle';
        tone.frequency.setValueAtTime(pitch * 1.03, at);
        tone.frequency.exponentialRampToValueAtTime(pitch * .93, at + long);
        over.frequency.setValueAtTime(pitch * 2.06, at);
        over.frequency.exponentialRampToValueAtTime(pitch * 1.86, at + long);
        wobble.frequency.value = 5.5;
        depth.gain.value = pitch * .012;
        thin.gain.value = .1;
        voice.gain.setValueAtTime(0, at);
        voice.gain.linearRampToValueAtTime(loud, at + .09);
        voice.gain.setValueAtTime(loud, at + long * .55);
        voice.gain.exponentialRampToValueAtTime(.001, at + long);
        wobble.connect(depth);
        depth.connect(tone.frequency);
        tone.connect(voice);
        over.connect(thin);
        thin.connect(voice);
        voice.connect(out);
        for (const sound of [tone, over, wobble]) { sound.start(at); sound.stop(at + long + .05); }
        at += long + .2;
    }
}
// A short blip: something eaten (high) or a bump (low).
function blip(pitch, long = .09) {
    const room = audio();
    if (!room) return;
    const tone = room.createOscillator(), voice = room.createGain(), at = room.currentTime;
    tone.type = pitch < 300 ? 'square' : 'sine';
    tone.frequency.setValueAtTime(pitch, at);
    tone.frequency.exponentialRampToValueAtTime(pitch * (pitch < 300 ? .5 : 1.6), at + long);
    voice.gain.setValueAtTime(.08, at);
    voice.gain.exponentialRampToValueAtTime(.001, at + long);
    tone.connect(voice);
    voice.connect(room.destination);
    tone.start(at);
    tone.stop(at + long);
}

// Flies a piece of something from a point into the beak of the bird on the start page.
function feed(piece, x, y, ms = 520) {
    const beak = bird.beak;
    piece.style.left = `${x}px`;
    piece.style.top = `${y}px`;
    document.body.append(piece);
    piece.animate([{ transform: 'translate(-50%, -50%)' }, { transform: `translate(${beak.left - x}px, ${beak.top + beak.height / 2 - y}px) scale(.15) rotate(${Math.random() * 360 - 180}deg)` }],
        { duration: ms, easing: 'cubic-bezier(.5, 0, .9, .6)', fill: 'forwards' }).onfinish = () => piece.remove();
}

// --- New Year's Eve: counting down from 23:00, at midnight fireworks and a bird behind its wing ---
const newYear = (() => {
    const scene = document.getElementById('palette'), clock = document.createElement('div');
    clock.id = 'countdown';
    clock.hidden = true;
    document.getElementById('sky').append(clock);
    let rehearsal = null, bang = false;
    const live = () => !scene.hidden && scene.classList.contains('scene') && !scene.classList.contains('secret') && !scene.classList.contains('over') && !document.body.classList.contains('calm');
    // The coming midnight, from 23:00 on New Year's Eve
    function midnight(now) {
        const date = new Date(now);
        return date.getMonth() === 11 && date.getDate() === 31 && date.getHours() >= 23 ? new Date(date.getFullYear() + 1, 0, 1).getTime() : null;
    }
    function show(text, kind) {
        clock.hidden = false;
        if (clock.textContent !== text) clock.textContent = text;
        clock.className = kind;
    }
    function quiet() {
        clock.hidden = true;
        if (!bang) return;
        bang = false;
        season.finale(false);
        bird.cower(false);
    }
    function tick() {
        const now = Date.now(), goal = rehearsal ?? midnight(now), date = new Date(now);
        if (!live()) { clock.hidden = true; if (bang) { bang = false; season.finale(false); } return; }
        const party = rehearsal ? now >= rehearsal && now < rehearsal + 14_000 : date.getMonth() === 0 && date.getDate() === 1 && date.getHours() === 0 && date.getMinutes() === 0 && date.getSeconds() < 40;
        if (goal && now < goal) {
            const left = Math.ceil((goal - now) / 1000);
            if (left <= 10) show(String(left), 'big');
            else show(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} ${T('bis Mitternacht', 'to midnight')}`, 'small');
        } else if (party) {
            const year = rehearsal && new Date().getMonth() === 11 ? new Date().getFullYear() + 1 : date.getFullYear();
            show(T(`Frohes neues Jahr ${year}!`, `Happy New Year ${year}!`), 'cheer');
            if (!bang) {
                bang = true;
                season.show('newyear');
                season.finale(true);
                bird.cower(true);
            }
        } else {
            if (rehearsal) rehearsal = null;
            quiet();
        }
    }
    setInterval(tick, 200);
    return {
        // From the settings: ten seconds to midnight.
        rehearse() { rehearsal = Date.now() + 9_950; season.show('newyear'); bird.dress('eve'); bird.say('eve', 9000); tick(); },
        leave() { rehearsal = null; quiet(); },
        get shown() { return !clock.hidden; },
    };
})();

// --- The ad boss: once, when the bird has eaten 10,000 ads. Beaten, it wears a medal. ---
const boss = (() => {
    const scene = document.getElementById('palette'), FULL = 30;
    const POPS = [T('COOKIES?', 'COOKIES?'), '-90%', T('GRATIS!', 'FREE!'), T('NEWSLETTER?', 'NEWSLETTER?'), T('NUR HEUTE', 'TODAY ONLY')];
    let fight = null, fled = false;
    function bar() {
        fight.arena.querySelector('.health u').style.width = `${fight.hp / FULL * 100}%`;
    }
    function move() {
        const room = fight.arena.getBoundingClientRect(), mega = fight.mega;
        const x = Math.random() * Math.max(0, room.width - mega.offsetWidth), y = 60 + Math.random() * Math.max(0, room.height * .55 - mega.offsetHeight);
        mega.style.translate = `${x}px ${y}px`;
    }
    function popUp() {
        const room = fight.arena.getBoundingClientRect();
        for (let i = 0; i < 3; i++) {
            const pop = document.createElement('button');
            pop.className = 'pop';
            pop.innerHTML = '<b></b><i>×</i>';
            pop.querySelector('b').textContent = POPS[Math.floor(Math.random() * POPS.length)];
            pop.ariaLabel = T('Pop-up schließen', 'Close pop-up');
            pop.style.left = `${8 + Math.random() * (room.width - 200)}px`;
            pop.style.top = `${70 + Math.random() * (room.height * .6)}px`;
            pop.addEventListener('click', event => close(pop, event.clientX, event.clientY));
            fight.arena.append(pop);
        }
    }
    function close(pop, x, y) {
        if (!pop.isConnected) return;
        const box = pop.getBoundingClientRect();
        const piece = document.createElement('b');
        piece.className = 'prey';
        piece.textContent = pop.querySelector('b').textContent;
        pop.remove();
        feed(piece, x ?? box.left + box.width / 2, y ?? box.top + box.height / 2);
        bird.attack();
        blip(880);
        if (!fight.arena.querySelector('.pop')) fight.mega.classList.remove('shielded');
    }
    function hit(x, y) {
        if (!fight || fight.hp <= 0) return;
        const pops = fight.arena.querySelectorAll('.pop');
        if (pops.length) {
            if (x == null) return close(pops[0]);
            fight.mega.classList.add('shielded');
            return bird.say('bossShield', 2500);
        }
        fight.hp--;
        bar();
        const box = fight.mega.getBoundingClientRect(), piece = document.createElement('b');
        piece.className = 'shard';
        feed(piece, x ?? box.left + Math.random() * box.width, y ?? box.top + Math.random() * box.height);
        fight.mega.classList.remove('struck');
        void fight.mega.offsetWidth;
        fight.mega.classList.add('struck');
        bird.attack();
        blip(x == null ? 520 : 660, .07);
        if (fight.hp <= 0) return win();
        if (fight.hp % 10 === 0) popUp();
        if (Math.random() < .15) bird.say('bossHit', 2500);
    }
    function win() {
        clearInterval(fight.pecker);
        clearInterval(fight.mover);
        const box = fight.mega.getBoundingClientRect();
        fight.mega.remove();
        fight.arena.querySelector('.health').remove();
        fight.arena.querySelector('.flee').remove();
        for (let i = 0; i < 16; i++) {
            const piece = document.createElement('b');
            piece.className = 'shard';
            setTimeout(() => feed(piece, box.left + Math.random() * box.width, box.top + Math.random() * box.height, 700), i * 70);
        }
        setTimeout(() => {
            bird.decorate(!done.rehearsal);
            bird.say('bossWon', 9000);
            blip(1200, .3);
            if (!done.rehearsal) send('keepsake', { name: 'boss' });
        }, 1300);
        const done = fight;
        setTimeout(() => { done.arena.remove(); if (fight === done) fight = null; }, 1500);
    }
    function start(rehearsal) {
        if (fight || (!rehearsal && fled)) return;
        const arena = document.createElement('div');
        arena.id = 'boss';
        arena.innerHTML = `<div class="health"><b></b><i><u></u></i></div><button class="mega"><strong></strong><span></span><em></em></button><button class="do flee"></button>`;
        arena.querySelector('.health b').textContent = T('Werbe-Boss', 'Ad boss');
        arena.querySelector('strong').textContent = T('GLÜCKWUNSCH!', 'CONGRATULATIONS!');
        arena.querySelector('.mega span').textContent = T('Du bist der 10.000. Besucher! Hol dir jetzt deinen Preis!', 'You are visitor no. 10,000! Claim your prize now!');
        arena.querySelector('em').textContent = T('JETZT KLICKEN', 'CLICK NOW');
        arena.querySelector('.flee').textContent = T('Später', 'Later');
        scene.append(arena);
        fight = { arena, rehearsal, hp: FULL, mega: arena.querySelector('.mega') };
        fight.mega.addEventListener('click', event => hit(event.clientX, event.clientY));
        arena.querySelector('.flee').addEventListener('click', () => { fled = true; stop(); bird.say('bossFled', 5000); $('query').focus(); });
        bar();
        move();
        fight.mover = setInterval(move, 1500);
        // The bird pecks along by itself, slowly.
        fight.pecker = setInterval(() => hit(null), 1700);
        bird.say('boss', 6000);
    }
    function stop() {
        if (!fight) return;
        clearInterval(fight.pecker);
        clearInterval(fight.mover);
        fight.arena.remove();
        fight = null;
    }
    return { start, stop, get fighting() { return !!fight; }, get hp() { return fight?.hp ?? 0; } };
})();

// --- Night flight: through the woods until sunrise, eating moths and ads, away from cookie banners ---
const game = (() => {
    const NIGHT = 100;   // Seconds from 22:00 to 06:00
    const room = document.createElement('section');
    room.id = 'game';
    room.hidden = true;
    room.tabIndex = -1;
    room.ariaLabel = T('Nachtflug', 'Night flight');
    room.innerHTML = `<canvas></canvas><div class="hud"><b class="points"></b><span class="lives"></span><time></time><small class="best"></small></div>
        <div class="panel"><h2></h2><p></p><div class="buttons"><button class="do go"></button><button class="do back"></button></div></div>`;
    document.body.append(room);
    const canvas = room.querySelector('canvas'), pen = canvas.getContext('2d'), panel = room.querySelector('.panel');
    const image = up => {
        const picture = new Image();
        picture.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -60 360 290" width="360" height="290"><defs>
            <linearGradient id="p" x1=".2" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#d3c4ff"/><stop offset="1" stop-color="#8f70f2"/></linearGradient>
            <linearGradient id="w" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#7c5ce6"/><stop offset="1" stop-color="#5236ad"/></linearGradient></defs>
            <path transform="rotate(${up ? 0 : 34} 160 100)" d="M130 100C136 56 128 20 108-26C160-6 196 46 196 96Z" fill="#4a2f9e"/>
            <path d="M78 112L-8 108L10 126L-4 142L88 138Z" fill="url(#w)"/>
            <path d="M60 116C96 78 166 62 222 54L230 44L238 52L250 46L254 56C278 64 290 84 288 104C280 136 228 154 164 154C116 154 78 140 60 116Z" fill="url(#p)"/>
            <path d="M286 80C302 86 310 100 303 116C299 110 292 108 284 108Z" fill="#7256d6"/><path d="M290 106C266 116 240 116 218 106" fill="none" stroke="#2a1d52" stroke-width="5.5" stroke-linecap="round"/>
            <circle cx="246" cy="84" r="21" fill="#2a1d52"/><circle cx="246" cy="84" r="17" fill="#ffcf4a"/><circle cx="252" cy="84" r="9" fill="#1a1230"/><circle cx="256" cy="80" r="3" fill="#fff"/>
            <g transform="rotate(${up ? 0 : 52} 150 110)"><path d="M112 110C104 56 78 14 34-34C104-18 176 40 194 106C170 122 134 122 112 110Z" fill="url(#w)"/><path d="M128 100C120 66 104 38 82 12M152 100C146 72 132 48 112 26" fill="none" stroke="#a78bfa" stroke-width="5" stroke-linecap="round"/></g></svg>`);
        return picture;
    };
    const frames = [image(true), image(false)];
    const ADS = ['AD', 'SALE', '-50%', T('GRATIS', 'FREE'), T('JETZT!', 'NOW!'), 'WIN!'];
    let width = 0, height = 0, play = null, best = 0, onClose = null, keys = new Set(), last = 0, frame = 0;
    const random = (low, high) => low + Math.random() * (high - low);
    function resize() {
        const box = room.getBoundingClientRect(), ratio = devicePixelRatio || 1;
        width = box.width;
        height = box.height;
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    new ResizeObserver(() => { if (!room.hidden) resize(); }).observe(room);
    function woods() {
        // Three rows of pines, far to near, each scrolling at its own pace.
        return [[.18, '#2e2450', .7, 90, 70], [.42, '#221a3e', .82, 120, 95], [.8, '#151026', .93, 150, 130]].map(([pace, colour, base, tall, apart]) => ({
            pace, colour, base, apart, count: Math.ceil((width + 240) / apart), trees: Array.from({ length: Math.ceil((width + 240) / apart) }, (_, i) => ({ x: i * apart + random(-20, 20), tall: tall * random(.6, 1.3), wide: random(40, 70) })) }));
    }
    function begin() {
        play = { time: 0, points: 0, lives: 3, safe: 0, y: height / 2, aim: height / 2, tilt: 0, things: [], bits: [], words: [], rows: woods(),
            stars: Array.from({ length: 80 }, () => ({ x: random(0, 1), y: random(0, .7), size: random(.6, 1.8) })), due: { moth: .4, ad: 2, wall: 1.6, pop: 22 }, over: null };
        panel.hidden = true;
        hud();
        last = performance.now();
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(step);
        room.focus();
    }
    function hud() {
        room.querySelector('.points').textContent = play ? String(play.points) : '';
        room.querySelector('.lives').textContent = play ? '❤'.repeat(play.lives) + '♡'.repeat(3 - play.lives) : '';
        const minutes = play ? Math.min(play.time / NIGHT, 1) * 8 * 60 : 0, hour = (22 + Math.floor(minutes / 60)) % 24;
        room.querySelector('time').textContent = `${String(hour).padStart(2, '0')}:${String(Math.floor(minutes % 60 / 10) * 10).padStart(2, '0')}`;
        room.querySelector('.best').textContent = best ? T(`Rekord ${best}`, `Best ${best}`) : '';
    }
    function spawn(kind) {
        const speed = pace();
        if (kind === 'moth') play.things.push({ kind, x: width + 20, y: random(40, height - 60), phase: random(0, 6), bob: random(20, 60) });
        if (kind === 'ad') play.things.push({ kind, x: width + 40, y: random(50, height - 80), text: ADS[Math.floor(Math.random() * ADS.length)], phase: random(0, 6) });
        if (kind === 'wall') {
            const gap = Math.max(250 - play.time * .7, 185), middle = random(gap / 2 + 30, height - gap / 2 - 50), wide = 118;
            play.things.push({ kind, x: width + 10, y: 0, w: wide, h: middle - gap / 2, top: true }, { kind, x: width + 10, y: middle + gap / 2, w: wide, h: height - middle - gap / 2, top: false });
        }
        if (kind === 'pop') play.things.push({ kind, x: width + 10, y: random(60, height - 160), w: 150, h: 86, phase: random(0, 6), text: [T('COOKIES?', 'COOKIES?'), '-90%', T('NEWSLETTER?', 'NEWSLETTER?')][Math.floor(Math.random() * 3)] });
        return speed;
    }
    const pace = () => 230 + 250 * Math.min(play.time / NIGHT, 1);
    const sunrise = () => Math.max(0, Math.min(1, (play.time - (NIGHT - 18)) / 18));
    function step(now) {
        if (!play || room.hidden) return;
        const dt = Math.min((now - last) / 1000, .05);
        last = now;
        if (!play.over && !play.paused) update(dt);
        draw();
        frame = requestAnimationFrame(step);
    }
    function update(dt) {
        play.time += dt;
        const speed = pace();
        for (const kind of Object.keys(play.due)) {
            play.due[kind] -= dt;
            if (play.due[kind] > 0 || (play.time > NIGHT - 6 && kind !== 'moth')) continue;
            spawn(kind);
            play.due[kind] = { moth: random(.35, .75), ad: random(1.3, 2.4), wall: Math.max(620 - play.time * 1.8, 470) / speed, pop: random(5, 9) }[kind];
        }
        // Arrow keys move the aim; the mouse sets it.
        if (keys.has('up')) play.aim -= 560 * dt;
        if (keys.has('down')) play.aim += 560 * dt;
        play.aim = Math.max(40, Math.min(height - 50, play.aim));
        const before = play.y;
        play.y += (play.aim - play.y) * Math.min(1, dt * 7);
        play.tilt = Math.max(-.45, Math.min(.45, (play.y - before) / dt / 900));
        play.safe = Math.max(0, play.safe - dt);
        const x = width * .16, body = { x: x + 19, y: play.y + 9, r: 24 }, beak = { x: x + 73, y: play.y + 5 };
        for (const thing of play.things) {
            thing.x -= speed * dt * (thing.kind === 'moth' ? .82 : 1);
            if (thing.kind === 'pop') thing.y += Math.sin(play.time * 2 + thing.phase) * 60 * dt;
            if (thing.kind === 'moth' || thing.kind === 'ad') {
                const at = spot(thing), near = Math.hypot(at.x - beak.x, at.y - beak.y) < 38 || Math.hypot(at.x - body.x, at.y - body.y) < 34;
                if (near) eat(thing, at);
            } else if (!play.safe && hits(body, thing)) {
                bump();
            }
        }
        play.things = play.things.filter(thing => !thing.gone && thing.x > -(thing.w ?? 60) - 20);
        for (const bit of play.bits) { bit.x += bit.dx * dt; bit.y += bit.dy * dt; bit.dy += 300 * dt; bit.life -= dt; }
        play.bits = play.bits.filter(bit => bit.life > 0);
        for (const word of play.words) { word.y -= 40 * dt; word.life -= dt; }
        play.words = play.words.filter(word => word.life > 0);
        for (const row of play.rows) for (const tree of row.trees) {
            tree.x -= speed * row.pace * dt;
            if (tree.x < -80) tree.x += row.count * row.apart;
        }
        if (play.time >= NIGHT) end(true);
        hud();
    }
    const spot = thing => thing.kind === 'moth' ? { x: thing.x, y: thing.y + Math.sin(play.time * 3 + thing.phase) * thing.bob } : { x: thing.x, y: thing.y + Math.sin(play.time * 2 + thing.phase) * 14 };
    function hits(circle, box) {
        const nearX = Math.max(box.x, Math.min(circle.x, box.x + box.w)), nearY = Math.max(box.y, Math.min(circle.y, box.y + box.h));
        return Math.hypot(circle.x - nearX, circle.y - nearY) < circle.r;
    }
    function eat(thing, at) {
        thing.gone = true;
        const worth = thing.kind === 'ad' ? 3 : 1;
        play.points += worth;
        play.words.push({ x: at.x, y: at.y, text: `+${worth}`, life: .8 });
        for (let i = 0; i < 7; i++) play.bits.push({ x: at.x, y: at.y, dx: random(-120, 120), dy: random(-160, 40), life: random(.3, .6), colour: thing.kind === 'ad' ? '#ffcf4a' : '#ffe9b0' });
        blip(thing.kind === 'ad' ? 990 : 760);
    }
    function bump() {
        play.lives--;
        play.safe = 1.6;
        blip(160, .25);
        if (play.lives <= 0) end(false);
    }
    function end(won) {
        if (play.over) return;
        play.over = won ? 'won' : 'lost';
        if (won) play.points += 25 + play.lives * 10;
        hud();
        const record = play.points > best;
        if (record) { best = play.points; send('keepsake', { name: 'flight', value: best }); }
        menu(won ? T('Die Sonne geht auf', 'The sun is rising') : T('Erwischt', 'Caught'),
            (won ? T(`Schlafenszeit. ${play.points} Punkte, mit Bonus fürs Durchhalten.`, `Bedtime. ${play.points} points, with a bonus for lasting the night.`)
                : T(`Ein Cookie-Banner hat dich erwischt. ${play.points} Punkte.`, `A cookie banner got you. ${play.points} points.`))
            + (record ? ' ' + T('Neuer Rekord!', 'New record!') : ''), T('Nochmal', 'Again'));
    }
    function menu(title, words, go) {
        panel.querySelector('h2').textContent = title;
        panel.querySelector('p').textContent = words;
        panel.querySelector('.go').textContent = go;
        panel.querySelector('.back').textContent = T('Zurück', 'Back');
        panel.hidden = false;
        panel.querySelector('.go').focus({ focusVisible: false });
    }
    function draw() {
        const dawn = sunrise();
        const sky = pen.createLinearGradient(0, 0, 0, height);
        sky.addColorStop(0, mix('#0f0d18', '#5a6fb8', dawn));
        sky.addColorStop(.6, mix('#1b1433', '#e8a0a8', dawn));
        sky.addColorStop(1, mix('#2b1d4d', '#ffc98a', dawn));
        pen.fillStyle = sky;
        pen.fillRect(0, 0, width, height);
        pen.fillStyle = `rgb(255 255 255 / ${.8 * (1 - dawn)})`;
        for (const star of play.stars) { pen.beginPath(); pen.arc(star.x * width, star.y * height, star.size, 0, 7); pen.fill(); }
        // Moon going down, sun coming up
        const part = Math.min(play.time / NIGHT, 1);
        pen.fillStyle = `rgb(255 247 214 / ${1 - dawn * .8})`;
        pen.beginPath(); pen.arc(width * (.55 + part * .35), height * (.12 + part * .5), 26, 0, 7); pen.fill();
        if (dawn) { pen.fillStyle = '#ffd27a'; pen.beginPath(); pen.arc(width * .3, height * (1.05 - dawn * .5), 46, 0, 7); pen.fill(); }
        for (const row of play.rows) {
            pen.fillStyle = mix(row.colour, '#6b5a7e', dawn * .5);
            const ground = height * row.base;
            pen.fillRect(0, ground, width, height - ground);
            for (const tree of row.trees) {
                pen.beginPath();
                for (let level = 0; level < 3; level++) {
                    const top = ground - tree.tall + level * tree.tall * .28, wide = tree.wide * (.55 + level * .25);
                    pen.moveTo(tree.x, top); pen.lineTo(tree.x + wide / 2, top + tree.tall * .45); pen.lineTo(tree.x - wide / 2, top + tree.tall * .45);
                }
                pen.fill();
            }
        }
        pen.textAlign = 'center';
        pen.textBaseline = 'middle';
        for (const thing of play.things) {
            if (thing.kind === 'moth') {
                const at = spot(thing), flap = Math.abs(Math.sin(play.time * 22 + thing.phase));
                const glow = pen.createRadialGradient(at.x, at.y, 2, at.x, at.y, 22);
                glow.addColorStop(0, 'rgb(255 233 176 / .35)');
                glow.addColorStop(1, 'rgb(255 233 176 / 0)');
                pen.fillStyle = glow; pen.fillRect(at.x - 22, at.y - 22, 44, 44);
                pen.fillStyle = '#ffe9b0';
                pen.beginPath(); pen.ellipse(at.x - 6, at.y, 6, 9 * flap + 2, -.3, 0, 7); pen.ellipse(at.x + 6, at.y, 6, 9 * flap + 2, .3, 0, 7); pen.fill();
            } else if (thing.kind === 'ad') {
                const at = spot(thing);
                pen.font = '900 14px system-ui, sans-serif';
                const wide = pen.measureText(thing.text).width + 16;
                pen.fillStyle = '#ffcf4a'; rounded(at.x - wide / 2, at.y - 12, wide, 24, 6); pen.fill();
                pen.fillStyle = '#3a1640'; pen.fillText(thing.text, at.x, at.y + 1);
            } else if (thing.kind === 'wall') {
                pen.fillStyle = '#f3edff'; rounded(thing.x, thing.y - 8, thing.w, thing.h + 16, 12); pen.fill();
                pen.strokeStyle = '#a78bfa'; pen.lineWidth = 3; pen.stroke();
                const middle = thing.top ? thing.y + thing.h - 60 : thing.y + 60;
                pen.fillStyle = '#c98a4b'; pen.beginPath(); pen.arc(thing.x + thing.w / 2, middle - 16, 15, 0, 7); pen.fill();
                pen.fillStyle = '#5a3516'; for (const [dx, dy] of [[-5, -4], [5, 2], [-2, 6]]) { pen.beginPath(); pen.arc(thing.x + thing.w / 2 + dx, middle - 16 + dy, 2.4, 0, 7); pen.fill(); }
                pen.fillStyle = '#21183a'; pen.font = '800 12px system-ui, sans-serif'; pen.fillText('Cookies?', thing.x + thing.w / 2, middle + 8);
                pen.fillStyle = '#7c5ce6'; rounded(thing.x + 10, middle + 20, thing.w - 20, 20, 10); pen.fill();
                pen.fillStyle = '#fff'; pen.font = '700 10px system-ui, sans-serif'; pen.fillText(T('Alle akzeptieren', 'Accept all'), thing.x + thing.w / 2, middle + 30.5);
            } else if (thing.kind === 'pop') {
                pen.fillStyle = '#ff6f91'; rounded(thing.x, thing.y, thing.w, thing.h, 10); pen.fill();
                pen.fillStyle = '#fff'; pen.font = '900 18px system-ui, sans-serif'; pen.fillText(thing.text, thing.x + thing.w / 2, thing.y + thing.h / 2 + 4);
                pen.font = '700 14px system-ui, sans-serif'; pen.fillText('×', thing.x + thing.w - 12, thing.y + 12);
            }
        }
        for (const bit of play.bits) { pen.fillStyle = bit.colour; pen.globalAlpha = Math.min(1, bit.life * 3); pen.fillRect(bit.x, bit.y, 4, 4); }
        pen.globalAlpha = 1;
        pen.font = '800 18px system-ui, sans-serif';
        for (const word of play.words) { pen.fillStyle = `rgb(255 207 74 / ${Math.min(1, word.life * 2)})`; pen.fillText(word.text, word.x, word.y); }
        // The bird, blinking while it may not be hit again
        if (!(play.safe && Math.floor(play.safe * 10) % 2)) {
            const x = width * .16, flap = play.over ? 0 : Math.floor(play.time * 9) % 2;
            pen.save();
            pen.translate(x + 15, play.y + 5);
            pen.rotate(play.tilt);
            pen.drawImage(frames[flap], -75, -65, 150, 121);
            pen.restore();
        }
    }
    function rounded(x, y, wide, high, radius) { pen.beginPath(); pen.roundRect(x, y, wide, high, radius); }
    function mix(from, to, part) {
        const a = from.match(/\w\w/g).map(n => parseInt(n, 16)), b = to.match(/\w\w/g).map(n => parseInt(n, 16));
        return `rgb(${a.map((n, i) => Math.round(n + (b[i] - n) * part)).join(' ')})`;
    }
    function close() {
        if (room.hidden) return;
        room.hidden = true;
        cancelAnimationFrame(frame);
        play = null;
        keys.clear();
        const then = onClose;
        onClose = null;
        then?.();
    }
    room.addEventListener('mousemove', event => { if (play) play.aim = event.clientY - room.getBoundingClientRect().top; });
    panel.querySelector('.go').addEventListener('click', begin);
    panel.querySelector('.back').addEventListener('click', close);
    const KEYS = { ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down' };
    addEventListener('keydown', event => {
        if (room.hidden) return;
        if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); return close(); }
        if (KEYS[event.key]) { event.preventDefault(); event.stopImmediatePropagation(); keys.add(KEYS[event.key]); }
        if ((event.key === ' ' || event.key === 'p') && play && !play.over && panel.hidden) { event.preventDefault(); play.paused = !play.paused; }
    }, true);
    addEventListener('keyup', event => { if (KEYS[event.key]) keys.delete(KEYS[event.key]); }, true);
    addEventListener('blur', () => { if (play && !play.over) play.paused = true; keys.clear(); });
    return {
        open(back) {
            onClose = back;
            room.hidden = false;
            resize();
            play = null;
            pen.fillStyle = '#1b1433';
            pen.fillRect(0, 0, width, height);
            hud();
            menu(T('Nachtflug', 'Night flight'), T('Flieg durch die Nacht bis Sonnenaufgang. Maus oder Pfeiltasten: hoch und runter. Falter bringen 1 Punkt, Werbung 3. Weich Cookie-Bannern und Pop-ups aus. Leertaste: Pause, Esc: zurück.',
                'Fly through the night until sunrise. Mouse or arrow keys: up and down. Moths are worth 1 point, ads 3. Dodge cookie banners and pop-ups. Space: pause, Esc: back.'), T('Los', 'Go'));
        },
        close,
        set best(score) { best = score; },
        get shown() { return !room.hidden; },
        // For the tests
        get play() { return play; },
        end,
    };
})();

// ↑ ↑ ↓ ↓ ← → ← → B A on the start page
const SECRET = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
let secretAt = 0;
addEventListener('keydown', event => {
    const scene = document.getElementById('palette');
    if (scene.hidden || !scene.classList.contains('scene') || scene.classList.contains('secret') || game.shown || document.body.classList.contains('calm')) { secretAt = 0; return; }
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    secretAt = key === SECRET[secretAt] ? secretAt + 1 : key === SECRET[0] ? 1 : 0;
    if (secretAt < SECRET.length) return;
    secretAt = 0;
    event.preventDefault();
    const field = document.getElementById('query');
    field.value = field.value.replace(/b$/i, '');
    field.dispatchEvent(new Event('input'));
    game.open(() => field.focus());
}, true);
