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
    const pupil = animal.querySelector('.pupil');
    let mood = 'awake', nap, quiet, hidden = true, total = 0, today = 0, length = 0, tabs = 0, worn = null, lively = true, still = 0;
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
        fed: ['Gulp.', 'Tastes like banner ad.', 'Another one?', 'Mlem.', 'Usually I only eat pop-ups.'],
        camouflage: ['…', 'Just a branch here.', 'Creak.'],
        caught: ['Uh. Hello.', 'You saw nothing.', 'I was a branch the whole time!', 'Drat. Caught.'],
        heavy: ['It creaks. Feel that?', 'Do you really need all of them?', 'This branch wasn’t built for that.'],
        help: ['I can’t take any more!', 'Close something. Please.', 'It’s about to snap!'],
        secret: ['You only see a branch. So do I.', 'Anything happen? I don’t remember a thing.'],
    } : {
        night: ['Endlich dunkel. Wo geht’s hin?', 'Beste Zeit des Tages.', 'Ich bin wach. Du auch, wie ich merke.', 'Die Nacht gehört uns.'],
        evening: ['Guten Abend. Ich komm gerade erst in Fahrt.', 'Feierabend. Für dich. Ich fang jetzt an.', 'Na, was schauen wir heute?'],
        morning: ['Schon hell? Ich wollte grad ins Bett.', 'Guten Morgen. Gute Nacht.', 'Du stehst auf, ich geh schlafen.'],
        day: ['Pssst. Ich bin ein Ast.', 'Hier sitzt kein Vogel.', 'zzz …', 'Bitte leise klicken.'],
        woken: ['Hm? Ich war nie weg.', 'Ja ja. Bin ja wach.', 'Wer hat das Licht angelassen?'],
        fed: ['Haps.', 'Schmeckt nach Werbebanner.', 'Noch eine?', 'Mlem.', 'Ich ess sonst nur Pop-ups.'],
        camouflage: ['…', 'Hier ist nur ein Ast.', 'Knack.'],
        caught: ['Äh. Hallo.', 'Du hast nichts gesehen.', 'Ich war die ganze Zeit ein Ast!', 'Mist. Erwischt.'],
        heavy: ['Es knarzt. Spürst du das?', 'Brauchst du die wirklich alle?', 'Der Ast ist nicht für so viel gebaut.'],
        help: ['Ich kann nicht mehr!', 'Mach was zu. Bitte.', 'Gleich bricht er!'],
        secret: ['Du siehst nur einen Ast. Ich auch.', 'War was? Ich merk mir nichts.'],
    };
    function greeting() {
        const hour = new Date().getHours();
        if (tabs >= 40) return `${tabs} ${T('Tabs', 'tabs')}. ${pick(LINES.help)}`;
        if (tabs >= 20) return `${tabs} ${T('Tabs', 'tabs')}. ${pick(LINES.heavy)}`;
        if (today >= 20 && hour >= 17 && Math.random() < .5) return full();
        if (total >= 100 && Math.random() < .4) return pick(EN ? [`Ate ${eaten()} ads so far. I’m full.`, `Gobbled up so far: ${eaten()} ads.`] : [`${eaten()} Mal Werbung gefressen. Ich bin satt.`, `Bisher verputzt: ${eaten()} Anzeigen.`]);
        return pick(hour >= 22 || hour < 5 ? LINES.night : hour >= 17 ? LINES.evening : hour < 10 ? LINES.morning : LINES.day);
    }
    const full = () => today ? T(`Heute ${today.toLocaleString(LOCALE)} gefressen. Bin satt.`, `Ate ${today.toLocaleString(LOCALE)} today. I’m full.`) : T('Heute noch nichts gefressen. Hunger.', 'Nothing eaten today. Hungry.');
    function say(words, ms) {
        clearTimeout(quiet);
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
        if (hidden || mood === 'hiding' || worn) return;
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
    perch.addEventListener('click', gulp);
    scene.addEventListener('mousemove', event => { lookAt(pupil, event.clientX, event.clientY); if ((event.movementX || event.movementY) && Date.now() > still) stir(); });
    setInterval(() => {
        if (hidden || mood !== 'awake') return;
        animal.classList.add('blink');
        setTimeout(() => animal.classList.remove('blink'), 140);
    }, 5200);

    return {
        // The start page appears.
        arrive(secret, { eaten = total, eatenToday = today, open = tabs, antics = lively } = {}) {
            total = eaten;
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
            set(secret ? 'hiding' : day() && tabs < 20 ? 'asleep' : 'awake');
            pupil.style.transform = '';
            clearTimeout(quiet);
            say(secret ? pick(LINES.secret) : greeting());
            if (mood === 'awake') stir();
            if (mood === 'asleep' && lively) nap = setTimeout(rest, 20_000);
        },
        // The bough and the place on it need sizes, which a hidden scene does not have.
        settle() { drawBough(tabs); sit(0); },
        // For the buttons in the settings
        camouflage() { clearTimeout(nap); still = Date.now() + 2500; animal.classList.add('quick'); rest(); setTimeout(() => animal.classList.remove('quick'), 2500); },
        full() { set('awake'); say(full()); },
        get words() { return worn?.name; },
        get mood() { return mood; },
        leave() { hidden = true; wear(null); clearTimeout(nap); clearTimeout(quiet); },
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

// Moon or sun, where it stands at this hour.
function moveSky() {
    const now = new Date(), hour = now.getHours() + now.getMinutes() / 60;
    const day = hour >= 7 && hour < 19, part = day ? (hour - 7) / 12 : ((hour + 5) % 24) / 12;
    const sky = document.getElementById('sky');
    sky.style.setProperty('--x', `${12 + part * 76}%`);
    sky.style.setProperty('--y', `${46 - Math.sin(part * Math.PI) * 36}%`);
    document.getElementById('palette').dataset.hour = hour < 5 || hour >= 21 ? 'night' : hour < 9 ? 'morning' : hour < 17 ? 'day' : 'evening';
}
