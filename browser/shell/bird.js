// Potoo itself. Sits on the search box, sleeps by day and catches moths.
'use strict';
const BIRD = `<svg class="bird" viewBox="30 10 226 246" aria-hidden="true">
    <g class="body">
        <path class="tail" d="M74 116C62 148 54 188 58 226L62 250L76 238L86 252C112 220 138 192 142 160Z" fill="url(#wing)"/>
        <path d="M214 84C206 62 190 46 166 36L148 26L146 33L124 27L126 36C100 40 84 58 80 84C78 102 72 116 66 134C56 166 54 190 60 214C100 226 130 214 146 194C170 186 190 162 194 136C196 124 202 112 214 100Z" fill="url(#plumage)"/>
        <path d="M74 116C62 148 54 188 58 226L62 250L76 238L86 252C112 220 138 192 142 160C144 134 112 116 74 116Z" fill="url(#wing)"/>
        <path d="M84 150C80 172 78 190 78 206M104 152C102 168 98 184 94 198" fill="none" stroke="#a78bfa" stroke-width="6" stroke-linecap="round"/>
        <path d="M160 140v14M176 130v13M164 164v8" stroke="#6a4cd0" stroke-width="6" stroke-linecap="round"/>
        <g class="throat"><path d="M128 96C150 104 190 104 214 95C212 128 200 152 176 156C150 156 132 130 128 96Z" fill="#3a1640"/><path d="M146 124C160 116 190 118 200 126C196 142 188 152 176 153C162 152 152 140 146 124Z" fill="#f07ba8"/></g>
        <path class="beak" d="M207 69C224 76 232 90 225 107C221 101 214 98 204 99Z" fill="#7256d6"/>
        <path class="lips" d="M214 96C190 105 160 106 134 96" fill="none" stroke="#2a1d52" stroke-width="6" stroke-linecap="round"/>
        <circle cx="162" cy="70" r="24.5" fill="#2a1d52"/>
        <g clip-path="url(#socket)">
            <circle cx="162" cy="70" r="20" fill="#ffcf4a"/>
            <g class="pupil"><circle cx="163.5" cy="70" r="10.5" fill="#1a1230"/><circle cx="168" cy="65" r="3.4" fill="#fff"/></g>
            <rect class="lid" x="138" y="46" width="48" height="48" fill="#8467e0"/>
        </g>
        <path class="slit" d="M145 72q17 9 34 0" fill="none" stroke="#2a1d52" stroke-width="5" stroke-linecap="round"/>
    </g>
</svg>`;
// Outside of anything that gets hidden, or the colours would vanish with it.
document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <linearGradient id="plumage" x1=".2" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#d3c4ff"/><stop offset="1" stop-color="#8f70f2"/></linearGradient>
    <linearGradient id="wing" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#7c5ce6"/><stop offset="1" stop-color="#5236ad"/></linearGradient>
    <clipPath id="socket"><circle cx="162" cy="70" r="20"/></clipPath></defs></svg>`);
// Twigs and leaves for the disguise, and the sign for too many tabs.
const TWIGS = '<path d="M96 60C76 44 70 22 74 4M74 24L54 12M164 182C196 186 222 170 232 154M206 176l22 4" fill="none" stroke="#8a6a55" stroke-width="8" stroke-linecap="round"/><path d="M74 4q-20-4-22-24q22 2 22 24M54 12q-18 6-28-8q16-10 28 8M232 154q-4-20 14-30q8 20-14 30" fill="#7fbf8a"/>';
const SIGN = '<path d="M6 30V206" stroke="#8d6650" stroke-width="9" stroke-linecap="round"/><g transform="rotate(-7 6 30)"><rect x="-52" y="0" width="116" height="54" rx="8" fill="#f3edff"/><text x="6" y="38" text-anchor="middle" font-size="32" font-weight="900" fill="#d9304f">HILFE</text></g>';
// New Year's Eve: a hat; at midnight a wing over the eyes; and the medal for the beaten ad boss.
const HAT = '<path d="M104 46L132-48L182 34Z" fill="#ffd166"/><path d="M116 10L166 10M125-20L148-20" stroke="#ff6f91" stroke-width="9"/><path d="M102 46Q142 30 184 34" stroke="#a78bfa" stroke-width="8" fill="none" stroke-linecap="round"/><circle cx="132" cy="-50" r="11" fill="#ff6f91"/><path d="M132-60q-14-22 4-34M132-60q16-18 32-8" stroke="#7ee0ff" stroke-width="4" fill="none" stroke-linecap="round"/>';
const COVER = '<path d="M70 168C76 112 120 56 196 44C222 42 236 56 226 74C214 96 188 104 160 112C126 122 100 140 86 176Z" fill="url(#wing)"/><path d="M110 132C132 100 162 80 200 70M98 150C118 124 142 108 170 98" fill="none" stroke="#a78bfa" stroke-width="5" stroke-linecap="round"/>';
const MEDAL = '<path d="M182 135l-2.5 8M186 135l2.5 8" stroke="#c98aa6" stroke-width="2.4" stroke-linecap="round"/><circle cx="184" cy="146" r="4.2" fill="#e8c45a" stroke="#b8902e" stroke-width="1.2"/>';
const part = (code, className) => {
    const holder = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    holder.setAttribute('class', className);
    holder.innerHTML = code;
    return holder;
};
const newBird = (...moods) => {
    const holder = document.createElement('div');
    holder.innerHTML = BIRD;
    holder.firstElementChild.classList.add(...moods);
    return holder.firstElementChild;
};

// Turns an eye to a point of the window.
function lookAt(pupil, x, y) {
    const eye = pupil.getBoundingClientRect(), dx = x - (eye.left + eye.width / 2), dy = y - (eye.top + eye.height / 2);
    const far = Math.hypot(dx, dy) || 1, reach = Math.min(far / 25, 7.5);
    pupil.style.transform = `translate(${dx / far * reach}px, ${dy / far * reach}px)`;
}

const bird = (() => {
    const perch = document.getElementById('perch'), says = document.getElementById('says'), scene = document.getElementById('palette');
    const animal = newBird();
    perch.append(animal);
    animal.querySelector('.body').append(part(TWIGS, 'twigs'));
    animal.prepend(part(SIGN, 'sign'));
    animal.querySelector('.body').append(part(MEDAL, 'medal'), part(HAT, 'hat'), part(COVER, 'cover'));
    const pupil = animal.querySelector('.pupil');
    let decorated = false, mood = 'awake', nap, quiet, hidden = true, total = 0, today = 0, length = 0, tabs = 0, worn = null, lively = true, still = 0, week = null, asking = false;
    const pen = document.createElement('canvas').getContext('2d');
    const pick = list => list[Math.floor(Math.random() * list.length)];
    const day = () => { const hour = new Date().getHours(); return hour >= 8 && hour < 17; };
    const eaten = () => total.toLocaleString(LOCALE);

    const LINES = EN ? {
        night: ['Finally dark. Where to?', 'Best time of the day.', 'I’m awake. So are you, I see.', 'The night is ours.'],
        evening: ['Good evening. I’m just getting going.', 'Done for the day? I’m just starting.', 'So, what are we watching tonight?'],
        morning: ['Light already? I was just off to bed.', 'Good morning. Good night.', 'You get up, I go to sleep.'],
        day: ['Shhh. I’m a branch.', 'No bird here.', 'zzz …', 'Please click quietly.'],
        woken: ['Hm? I never left.', 'Yes, yes. I’m awake.', 'Who left the light on?'],
        noSnack: ['Fair enough. Ads it is, then.'],
        updated: ['The update has landed! Fresh feathers.'],
        fed: ['Gulp.', 'Tastes like banner ad.', 'Another one?', 'Mlem.', 'Usually I only eat pop-ups.'],
        camouflage: ['…', 'Just a branch here.', 'Creak.'],
        caught: ['Uh. Hello.', 'You saw nothing.', 'I was a branch the whole time!', 'Drat. Caught.'],
        heavy: ['It creaks. Feel that?', 'Do you really need all of them?', 'This branch wasn’t built for that.'],
        help: ['I can’t take any more!', 'Close something. Please.', 'It’s about to snap!'],
        secret: ['You only see a branch. So do I.', 'Anything happen? I don’t remember a thing.'],
        winter: ['Snow. I’m fluffing up.', 'Cold out here on the branch.', 'Snowflakes taste like nothing.'],
        spring: ['Everything’s blooming. I’m a blooming branch now.', 'Spring! The moths are back.'],
        summer: ['Fireflies! Sadly not for eating.', 'Warm nights. My favourite.'],
        autumn: ['The leaves are falling. I’m staying put.', 'Autumn. Branches like me are in fashion.'],
        eve: ['It’s about to go bang. I’m staying up, as always.', 'Last night of the year. I’m wide awake.', 'Fireworks! Better than moths. Almost.'],
        newYear: ['Happy New Year! I didn’t miss a thing.', 'Happy New Year! Same branch, new year.'],
        hangover: ['Too much bubbly. Well, dew.', 'Not so loud. Please.', 'I did nothing last night. I think.', 'Happy New Year … ouch.', 'Who turned the sun up so bright?'],
        cower: ['Tell me when it’s over.', 'TOO LOUD!', 'I’m not here.'],
        peek: ['Is it over? … Happy New Year!', 'Phew. Happy New Year. Same branch, new year.'],
        boss: ['That one’s huge. Help me!', 'Click it! I’ll peck!'],
        bossHit: ['Take that!', 'Peck!', 'It wobbles!', 'Keep going!'],
        bossShield: ['Pop-ups first!', 'It’s hiding behind pop-ups!'],
        bossWon: ['The biggest ad of my life. Delicious.', 'Beaten! I’ll keep the medal.'],
        bossFled: ['Fine. Next time.', 'It’ll be back. Ads always are.'],
    } : {
        night: ['Endlich dunkel. Wo geht’s hin?', 'Beste Zeit des Tages.', 'Ich bin wach. Du auch, wie ich merke.', 'Die Nacht gehört uns.'],
        evening: ['Guten Abend. Ich komm gerade erst in Fahrt.', 'Feierabend. Für dich. Ich fang jetzt an.', 'Na, was schauen wir heute?'],
        morning: ['Schon hell? Ich wollte grad ins Bett.', 'Guten Morgen. Gute Nacht.', 'Du stehst auf, ich geh schlafen.'],
        day: ['Pssst. Ich bin ein Ast.', 'Hier sitzt kein Vogel.', 'zzz …', 'Bitte leise klicken.'],
        woken: ['Hm? Ich war nie weg.', 'Ja ja. Bin ja wach.', 'Wer hat das Licht angelassen?'],
        noSnack: ['Auch gut. Dann weiter Werbung.'],
        updated: ['Update ist gelandet! Frisch gemausert.'],
        fed: ['Haps.', 'Schmeckt nach Werbebanner.', 'Noch eine?', 'Mlem.', 'Ich ess sonst nur Pop-ups.'],
        camouflage: ['…', 'Hier ist nur ein Ast.', 'Knack.'],
        caught: ['Äh. Hallo.', 'Du hast nichts gesehen.', 'Ich war die ganze Zeit ein Ast!', 'Mist. Erwischt.'],
        heavy: ['Es knarzt. Spürst du das?', 'Brauchst du die wirklich alle?', 'Der Ast ist nicht für so viel gebaut.'],
        help: ['Ich kann nicht mehr!', 'Mach was zu. Bitte.', 'Gleich bricht er!'],
        secret: ['Du siehst nur einen Ast. Ich auch.', 'War was? Ich merk mir nichts.'],
        winter: ['Schnee. Ich plustere mich auf.', 'Kalt hier draußen auf dem Ast.', 'Schneeflocken schmecken nach nichts.'],
        spring: ['Alles blüht. Ich bin jetzt ein blühender Ast.', 'Frühling! Die Motten sind zurück.'],
        summer: ['Glühwürmchen! Leider nicht zum Essen.', 'Laue Nächte. Meine liebsten.'],
        autumn: ['Die Blätter fallen. Ich bleib dran.', 'Herbst. Äste wie ich sind jetzt Mode.'],
        eve: ['Gleich knallt’s. Ich bleib wach, wie immer.', 'Letzte Nacht des Jahres. Ich bin hellwach.', 'Feuerwerk! Besser als Motten. Fast.'],
        newYear: ['Frohes neues Jahr! Ich hab nichts verpasst.', 'Frohes Neues! Gleicher Ast, neues Jahr.'],
        hangover: ['Zu viel Sekt. Also … Tau.', 'Nicht so laut. Bitte.', 'Ich hab gestern nichts gemacht. Glaub ich.', 'Frohes Neues … aua.', 'Wer hat die Sonne so hell gedreht?'],
        cower: ['Sagt mir, wenn’s vorbei ist.', 'ZU LAUT!', 'Ich bin nicht da.'],
        peek: ['Ist es vorbei? … Frohes Neues!', 'Puh. Frohes Neues. Gleicher Ast, neues Jahr.'],
        boss: ['Der ist ja riesig. Hilf mir!', 'Klick drauf! Ich pick mit!'],
        bossHit: ['Nimm das!', 'Pick!', 'Er wackelt!', 'Weiter!'],
        bossShield: ['Erst die Pop-ups!', 'Er versteckt sich hinter Pop-ups!'],
        bossWon: ['Die größte Werbung meines Lebens. Lecker.', 'Besiegt! Die Medaille behalt ich.'],
        bossFled: ['Na gut. Nächstes Mal.', 'Der kommt wieder. Werbung kommt immer wieder.'],
    };
    const ate = (n, site, last) => (last ? T(`Rückblick auf letzte Woche: ${n.toLocaleString(LOCALE)} Anzeigen gefressen.`, `Last week in review: ${n.toLocaleString(LOCALE)} ads eaten.`)
        : T(`Diese Woche schon ${n.toLocaleString(LOCALE)} Anzeigen gefressen.`, `${n.toLocaleString(LOCALE)} ads eaten this week so far.`))
        + (site ? ' ' + T(`Am leckersten: ${site}.`, `Tastiest: ${site}.`) : '');
    function seasonal() {
        if (holiday() === 'hangover') return pick(LINES.hangover);
        const kind = season.which();
        if (kind === 'newyear') return pick(new Date().getMonth() === 11 ? LINES.eve : LINES.newYear);
        return Math.random() < .2 ? pick(LINES[kind]) : null;
    }
    function greeting() {
        const hour = new Date().getHours();
        if (tabs >= 40) return `${tabs} ${T('Tabs', 'tabs')}. ${pick(LINES.help)}`;
        if (tabs >= 20) return `${tabs} ${T('Tabs', 'tabs')}. ${pick(LINES.heavy)}`;
        // Once a week, the first time the start page shows.
        if (lively && week?.last?.eaten) {
            const { eaten: n, site } = week.last;
            week.last = null;
            send('toldWeek');
            return ate(n, site, true);
        }
        const now = lively && seasonal();
        if (now) return now;
        if (lively && week?.eaten >= 50 && Math.random() < .2) return ate(week.eaten, week.site, false);
        if (today >= 20 && hour >= 17 && Math.random() < .5) return full();
        if (total >= 100 && Math.random() < .4) return pick(EN ? [`Ate ${eaten()} ads so far. I’m full.`, `Gobbled up so far: ${eaten()} ads.`] : [`${eaten()} Mal Werbung gefressen. Ich bin satt.`, `Bisher verputzt: ${eaten()} Anzeigen.`]);
        return pick(hour >= 22 || hour < 5 ? LINES.night : hour >= 17 ? LINES.evening : hour < 10 ? LINES.morning : LINES.day);
    }
    const full = () => today ? T(`Heute ${today.toLocaleString(LOCALE)} gefressen. Bin satt.`, `Ate ${today.toLocaleString(LOCALE)} today. I’m full.`) : T('Heute noch nichts gefressen. Hunger.', 'Nothing eaten today. Hungry.');
    function say(words, ms) {
        clearTimeout(quiet);
        asking = false;
        says.textContent = words.replace(/([.!?]) (?=\S)/g, '$1\n');   // One line for each sentence, so the bubble fits
        says.classList.remove('new');
        void says.offsetWidth;   // Starts the animation again
        says.classList.add('new');
        if (ms) quiet = setTimeout(() => say(greeting()), ms);
    }
    function set(next) {
        mood = next;
        animal.classList.toggle('asleep', mood === 'asleep');
        animal.classList.toggle('hiding', mood === 'hiding');
        animal.classList.toggle('branch', mood === 'branch');
        scene.classList.toggle('dozing', mood !== 'awake');
    }
    // Falls asleep when nothing happens, by day much sooner.
    function stir() {
        clearTimeout(nap);
        if (hidden || mood === 'hiding') return;
        if (mood === 'asleep') set('awake');
        if (mood === 'branch') startle(LINES.caught);
        nap = setTimeout(rest, day() ? 12_000 : 25_000);
    }
    // Left alone, it slowly turns into a branch.
    function rest() {
        if (hidden || mood === 'hiding' || worn || asking || newYear.shown || boss.fighting || animal.classList.contains('cowering')) return;
        if (!lively) return set('asleep');
        set('branch');
        say(pick(LINES.camouflage));
    }
    function startle(lines) {
        set('awake');
        animal.classList.remove('startled');
        void animal.getBoundingClientRect();
        animal.classList.add('startled');
        setTimeout(() => animal.classList.remove('startled'), 900);
        say(pick(lines), 4000);
    }
    // Puts on what belongs to a word, or takes it off again.
    function wear(next) {
        if (next === worn) return;
        for (const old of animal.querySelectorAll('.prop')) old.remove();
        worn = next;
        scene.classList.toggle('reacts', !!next);
        scene.classList.toggle('carries', next?.name === 'Pizza');
        if (!next) return;
        const body = animal.querySelector('.body');
        if (next.behind) body.prepend(part(next.behind, 'prop'));
        if (next.front) body.append(part(next.front, 'prop'));
        if (next.scared) startle(next.says); else say(pick(next.says));
        if (next.call) call();
    }
    // Where it sits: above the last letter, and as low as the bough hangs there.
    function sit(walk) {
        scene.style.setProperty('--walk', `${walk}px`);
        scene.style.setProperty('--drop', `${BOUGH.at(perch.offsetLeft + 110 + walk)}px`);
    }
    function gulp() {
        if (animal.classList.contains('gulp')) return;
        if (mood === 'hiding') return say(pick(LINES.secret), 4000);
        const slept = mood === 'asleep';
        stir();
        if (mood === 'branch' || slept) return say(pick(LINES.woken), 5000);
        const moth = scene.querySelector('.moth:not(.caught)');
        moth?.classList.add('caught');
        animal.classList.add('gulp');
        setTimeout(() => { animal.classList.remove('gulp'); say(pick(LINES.fed), 4000); }, 620);
        setTimeout(() => moth?.classList.remove('caught'), 6000);
    }
    // Head back, beak open, and its sad call.
    function call() {
        set('awake');
        animal.classList.remove('calling');
        void animal.getBoundingClientRect();
        animal.classList.add('calling');
        hoot();
        setTimeout(() => animal.classList.remove('calling'), 3900);
    }
    // Hat, crooked hat or nothing, from the date.
    function dress(kind) {
        animal.classList.toggle('festive', kind === 'eve' || kind === 'night' || kind === 'hangover');
        animal.classList.toggle('hungover', kind === 'hangover');
    }
    perch.addEventListener('click', () => { if (!animal.classList.contains('cowering')) gulp(); });
    scene.addEventListener('mousemove', event => { lookAt(pupil, event.clientX, event.clientY); if ((event.movementX || event.movementY) && Date.now() > still) stir(); });
    setInterval(() => {
        if (hidden || mood !== 'awake') return;
        animal.classList.add('blink');
        setTimeout(() => animal.classList.remove('blink'), 140);
    }, 5200);

    return {
        // The start page appears.
        arrive(secret, { eaten = total, eatenToday = today, open = tabs, antics = lively, review = null, born = null, medal = decorated } = {}) {
            clearTimeout(nap);
            decorated = medal;
            animal.classList.toggle('decorated', decorated && !secret);
            animal.classList.remove('cowering', 'calling');
            dress(antics && !secret ? holiday() : null);
            total = eaten;
            week = review;
            today = eatenToday;
            lively = antics;
            tabs = secret || !lively ? 0 : open;
            wear(null);
            still = 0;
            scene.classList.toggle('laden', tabs >= 20);
            animal.classList.toggle('help', tabs >= 40);
            animal.classList.remove('startled');
            drawBough(tabs);
            hidden = false;
            length = 0;
            sit(0);
            animal.classList.remove('peck', 'oops');
            set(secret ? 'hiding' : day() && tabs < 20 && !animal.classList.contains('hungover') ? 'asleep' : 'awake');
            pupil.style.transform = '';
            clearTimeout(quiet);
            say(secret ? pick(LINES.secret) : greeting());
            if (mood === 'awake') stir();
            if (mood === 'asleep' && lively) nap = setTimeout(rest, 20_000);
            const years = born && new Date().toLocaleDateString('sv').slice(5) === born.slice(5) ? new Date().getFullYear() - Number(born.slice(0, 4)) : 0;
            if (lively && !secret && years > 0) this.birthday(years);
        },
        birthday(years) {
            set('awake');
            clearTimeout(nap);
            wear({ ...PARTY, says: [T(`Heute vor ${years} ${years === 1 ? 'Jahr' : 'Jahren'} bin ich geschlüpft! Seitdem ${eaten()} Anzeigen gefressen.`, `I hatched ${years} ${years === 1 ? 'year' : 'years'} ago today! ${eaten()} ads eaten since.`)] });
        },
        // The bough and the place on it need sizes, which a hidden scene does not have.
        settle() { drawBough(tabs); sit(0); },
        // Also for the tests
        welcome() { set('awake'); clearTimeout(nap); say(T('Hallo! Ich bin Potoo. Ich fresse Werbung.', 'Hi! I’m Potoo. I eat ads.')); },
        camouflage() { clearTimeout(nap); still = Date.now() + 2500; animal.classList.add('quick'); rest(); setTimeout(() => animal.classList.remove('quick'), 2500); },
        full() { set('awake'); say(full()); },
        // Stays until it gets an answer or something else to say.
        ask(words, ...buttons) { set('awake'); clearTimeout(nap); say(words); asking = true; const row = document.createElement('span'); row.append(...buttons); says.append(row); },
        get words() { return worn?.name; },
        say(lines, ms) { set('awake'); clearTimeout(nap); say(pick(LINES[lines]), ms); },
        dress(kind) { set('awake'); clearTimeout(nap); dress(kind); if (kind === 'hangover') say(pick(LINES.hangover), 8000); },
        // Midnight: hides behind a wing until the bangs are over.
        cower(on) {
            if (on === animal.classList.contains('cowering')) return;
            set('awake');
            clearTimeout(nap);
            animal.classList.toggle('cowering', on);
            if (on) say(pick(LINES.cower)); else say(pick(LINES.peek), 9000);
        },
        decorate(keep) { if (keep) decorated = true; animal.classList.add('decorated'); },
        attack() {
            if (animal.classList.contains('gulp')) return;
            set('awake');
            clearTimeout(nap);
            animal.classList.add('gulp');
            setTimeout(() => animal.classList.remove('gulp'), 260);
        },
        get beak() { return animal.querySelector('.beak').getBoundingClientRect(); },
        get mood() { return mood; },
        leave() { hidden = true; wear(null); clearTimeout(nap); clearTimeout(quiet); animal.classList.remove('cowering'); boss.stop(); newYear.leave(); },
        // Reads along while the user types, like someone looking over a shoulder. It stays in the room.
        read(field) {
            stir();
            // Walks along above the text and pecks every letter in.
            const style = getComputedStyle(field), box = field.getBoundingClientRect();
            pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            const end = Math.min(pen.measureText(field.value).width + 16, box.width - 16);
            sit(Math.max(0, Math.min(end - 130, box.width - 235)));
            if (mood !== 'hiding') wear(lively && WORDS.find(entry => entry.match.test(field.value)) || null);
            const typed = field.value.length > length;
            length = field.value.length;
            if (!length) return;
            animal.classList.remove('peck', 'oops');
            void animal.getBoundingClientRect();
            animal.classList.add(typed ? 'peck' : 'oops');
            lookAt(pupil, box.left + end, box.top + box.height / 2);
        },
    };
})();

// New Year's Eve from six, the night after it, and the morning after that.
function holiday(now = new Date()) {
    const month = now.getMonth(), date = now.getDate(), hour = now.getHours();
    if (month === 11 && date === 31 && hour >= 18) return 'eve';
    if (month === 0 && date === 1) return hour < 3 ? 'night' : hour < 18 ? 'hangover' : null;
    return null;
}

// Moon or sun, where it stands at this hour. The colour scheme only decides how bright the sky is.
function moveSky(now = new Date()) {
    const hour = now.getHours() + now.getMinutes() / 60;
    const day = hour >= 7 && hour < 19, part = day ? (hour - 7) / 12 : ((hour + 5) % 24) / 12;
    const sky = document.getElementById('sky');
    sky.style.setProperty('--x', `${12 + part * 76}%`);
    sky.style.setProperty('--y', `${46 - Math.sin(part * Math.PI) * 36}%`);
    const scene = document.getElementById('palette');
    scene.dataset.sun = day ? 'up' : 'down';
    scene.dataset.hour = hour < 5 || hour >= 21 ? 'night' : hour < 9 ? 'morning' : hour < 17 ? 'day' : 'evening';
}

// Snow, blossoms, fireflies or leaves in the sky, and fireworks on New Year's Eve.
const season = (() => {
    const layer = document.createElement('div');
    layer.id = 'season';
    document.getElementById('sky').append(layer);
    const COUNT = { winter: 46, spring: 16, summer: 18, autumn: 18 };
    const COLOURS = ['#ffd166', '#ff6f91', '#c4b0ff', '#7ee0ff', '#fff3c4', '#9bf6a0'];
    let shown = null, timer = null;
    const random = (low, high) => low + Math.random() * (high - low);
    function burst() {
        if (document.getElementById('palette').hidden) return;
        const flash = document.createElement('div');
        flash.className = 'burst';
        flash.style.left = `${random(12, 88)}%`;
        flash.style.top = `${random(8, 38)}%`;
        flash.style.color = COLOURS[Math.floor(Math.random() * COLOURS.length)];
        const sparks = 28, reach = random(70, 130);
        for (let i = 0; i < sparks; i++) {
            const spark = document.createElement('i');
            spark.style.setProperty('--turn', `${i / sparks}turn`);
            spark.style.setProperty('--reach', `${reach * random(.75, 1)}px`);
            flash.append(spark);
        }
        layer.append(flash);
        setTimeout(() => flash.remove(), 1800);
    }
    function show(kind) {
        if (kind === shown) return;
        shown = kind;
        clearInterval(timer);
        layer.replaceChildren();
        layer.className = kind ?? '';
        if (!kind) return;
        if (kind === 'newyear') {
            if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            burst();
            timer = setInterval(() => { burst(); if (Math.random() < .4) setTimeout(burst, 300); }, 1100);
            return;
        }
        for (let i = 0; i < COUNT[kind]; i++) {
            const bit = document.createElement('i');
            bit.style.left = `${random(0, 100)}%`;
            bit.style.top = kind === 'summer' ? `${random(30, 85)}%` : '';
            bit.style.setProperty('--size', random(.6, 1.4).toFixed(2));
            bit.style.animationDuration = `${random(9, 18).toFixed(1)}s, ${random(2, 5).toFixed(1)}s`;
            bit.style.animationDelay = `${-random(0, 18).toFixed(1)}s, ${-random(0, 5).toFixed(1)}s`;
            layer.append(bit);
        }
    }
    function which(now = new Date()) {
        const month = now.getMonth(), date = now.getDate(), hour = now.getHours();
        if ((month === 11 && date === 31 && hour >= 18) || (month === 0 && date === 1 && hour < 3)) return 'newyear';
        return month === 11 || month < 2 ? 'winter' : month < 5 ? 'spring' : month < 8 ? 'summer' : 'autumn';
    }
    // Midnight: many more at once.
    let fast = null;
    function finale(on) {
        clearInterval(fast);
        if (on && !matchMedia('(prefers-reduced-motion: reduce)').matches) fast = setInterval(() => { burst(); burst(); if (Math.random() < .5) burst(); }, 280);
    }
    return { which, show, finale, update: on => show(on ? which() : null) };
})();
