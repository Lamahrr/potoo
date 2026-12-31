// Where the bird lives: what stands behind it on the start page, and what the search box rests on. Every home is drawn
// here, in three layers from far to near, 1600 x 400. The colours come from shell.css (time of day, the user's colour).
'use strict';
const HOMES = (() => {
    // The same numbers every time, so a home always looks the same
    let seed = 1;
    const random = (from, to) => { seed = (seed * 16807) % 2147483647; return from + (seed / 2147483647) * (to - from); };
    const n = value => Math.round(value * 10) / 10;
    // All of them run clockwise: where two overlap in opposite directions there would be a hole
    const shape = points => {
        const area = points.reduce((sum, [x, y], i) => { const [nx, ny] = points[(i + 1) % points.length]; return sum + x * ny - nx * y; }, 0);
        return 'M' + (area < 0 ? [...points].reverse() : points).map(([x, y]) => `${n(x)} ${n(y)}`).join('L') + 'Z';
    };
    const box = (x, y, w, h) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`;
    const ball = (x, y, r) => `M${n(x - r)} ${n(y)}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`;
    const line = (x1, y1, x2, y2, w = 2) => { const a = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 2, dx = Math.cos(a) * w / 2, dy = Math.sin(a) * w / 2; return shape([[x1 + dx, y1 + dy], [x2 + dx, y2 + dy], [x2 - dx, y2 - dy], [x1 - dx, y1 - dy]]); };
    // Ground with soft hills; `at` tells how high it is there
    const hills = (base, high, wide, shift = 0) => {
        const at = x => base - high * (Math.sin((x + shift) / wide) * .6 + Math.sin((x + shift) / wide * 2.3 + 1) * .4);
        return { at, path: shape([[0, 401], ...Array.from({ length: 81 }, (_, i) => [i * 20, at(i * 20)]), [1600, 401]]) };
    };
    const pine = (x, y, h, w) => shape([[x, y - h], [x + w * .28, y - h * .55], [x + w * .16, y - h * .55], [x + w * .5, y + 4], [x - w * .5, y + 4], [x - w * .16, y - h * .55], [x - w * .28, y - h * .55]]);

    // A tower of struts, from the ground up: legs, and crosses between them
    const lattice = (x, y, h, foot, top, steps, w = 3) => {
        const half = t => (foot + (top - foot) * t) / 2, up = t => y - h * t;
        let path = line(x - half(0), up(0), x - half(1), up(1), w) + line(x + half(0), up(0), x + half(1), up(1), w);
        for (let i = 0; i < steps; i++) {
            const [a, b] = [1 - (1 - i / steps) ** 1.4, 1 - (1 - (i + 1) / steps) ** 1.4];
            path += line(x - half(a), up(a), x + half(b), up(b), w * .6) + line(x + half(a), up(a), x - half(b), up(b), w * .6) + line(x - half(b), up(b), x + half(b), up(b), w * .6);
        }
        return path;
    };

    function city() {
        const row = (low, high, narrow, wide, extras) => {
            let path = '', lights = '', lamps = '';
            for (let x = -20; x < 1610;) {
                const w = random(narrow, wide), h = random(low, high), y = 400 - h, kind = random(0, 1);
                path += box(x, y, w + 1, h + 1);
                if (kind < .2) path += box(x + w * .2, y - 16, w * .6, 17) + box(x + w * .35, y - 28, w * .3, 13);
                else if (kind < .34) path += shape([[x, y + 1], [x + w, y + 1], [x + w, y - w * .4]]);
                else if (kind < .46) { path += box(x + w / 2 - 1.5, y - 46, 3, 47); lamps += ball(x + w / 2, y - 47, 3); }
                else if (kind < .58 && extras) path += box(x + w * .28, y - 12, 3, 13) + box(x + w * .66, y - 12, 3, 13) + box(x + w * .22, y - 36, w * .52, 25) + shape([[x + w * .18, y - 35], [x + w * .78, y - 35], [x + w * .48, y - 50]]);
                if (extras) for (let wy = y + 12; wy < 392; wy += 17) for (let wx = x + 9; wx < x + w - 11; wx += 14) if (random(0, 1) < .3) lights += box(wx, wy, 6, 8);
                x += w + (random(0, 1) < .25 ? random(4, 18) : 0);
            }
            return { path, lights, lamps };
        };
        seed = 77;
        const far = row(150, 300, 46, 96), mid = row(90, 215, 60, 110, true), near = row(30, 110, 80, 150, true);
        // The windows belong to the layer in front of which nothing else stands
        return { layers: [far.path, mid.path, near.path], lights: near.lights, behind: mid.lights, lamps: far.lamps };
    }
    function mountains() {
        seed = 5;
        const range = (tops, foot) => {
            const points = [[-10, 401]]; let snow = '';
            tops.forEach(([x, y], i) => {
                const [px, py] = tops[i - 1] ?? [x - 160, y + 120], vx = (px + x) / 2 + random(-12, 12), vy = Math.max(py, y) + foot;
                points.push([vx, vy], [x - (x - vx) * .45, y + (vy - y) * .52], [x - (x - vx) * .3, y + (vy - y) * .24], [x, y]);
                const [nx, ny] = tops[i + 1] ?? [x + 160, y + 120], wx = (nx + x) / 2, wy = Math.max(ny, y) + foot;
                points.push([x + (wx - x) * .22, y + (wy - y) * .3], [x + (wx - x) * .5, y + (wy - y) * .46]);
                const s = .3, l = [x - (x - vx) * .3, y + (vy - y) * .24], r = [x + (wx - x) * .22, y + (wy - y) * .3];
                snow += shape([[x, y], r, [x + (r[0] - x) * .45, r[1] - 8], [x + 3, r[1] + 9], [x - (x - l[0]) * .5, l[1] - 6], l]);
            });
            points.push([1610, 300], [1610, 401]);
            return { path: shape(points), snow };
        };
        const far = range([[60, 130], [250, 60], [430, 120], [640, 28], [850, 110], [1050, 50], [1240, 125], [1420, 40], [1590, 120]], 70);
        const mid = range([[150, 215], [380, 165], [600, 235], [800, 200], [1010, 230], [1210, 160], [1440, 215]], 55);
        const cross = line(1210, 164, 1210, 128, 4) + line(1199, 139, 1221, 139, 4);
        const ground = hills(352, 16, 170, 40); let trees = '';
        for (let x = 8; x < 1600; x += random(16, 62)) trees += pine(x, ground.at(x), random(34, 82), random(20, 32));
        return { layers: [far.path, mid.path + cross, ground.path + trees], snow: far.snow };
    }
    function masts() {
        seed = 21;
        const back = hills(300, 26, 210), middle = hills(338, 18, 160, 300), front = hills(374, 12, 190, 90);
        let far = back.path, mid = middle.path, near = front.path, lamps = '', wires = '';
        // A line of pylons across the land, wires sagging from arm to arm
        const pylons = (ground, xs, h, w) => {
            let path = ''; const arms = [];
            for (const x of xs) {
                const y = ground.at(x) + 4, wide = h * .34;
                path += lattice(x, y, h, h * .26, h * .05, 5, w);
                for (const [t, k] of [[.7, 1], [.84, .8], [.97, .5]]) path += shape([[x - wide * k, y - h * t], [x, y - h * t - h * .05], [x + wide * k, y - h * t], [x, y - h * t + 2]]);
                arms.push([[.7, 1], [.84, .8], [.97, .5]].flatMap(([t, k]) => [[x - wide * k, y - h * t], [x + wide * k, y - h * t]]));
            }
            for (let i = 1; i < arms.length; i++) arms[i].forEach(([x, y], k) => { const [px, py] = arms[i - 1][k]; wires += `M${n(px)} ${n(py)}Q${n((px + x) / 2)} ${n(Math.max(py, y) + h * .22)} ${n(x)} ${n(y)}`; });
            return path;
        };
        mid += pylons(middle, [-60, 230, 520, 810, 1100, 1390, 1680], 150, 2.6);
        for (const [x, h, layer] of [[150, 235, 0], [1010, 262, 0], [1290, 205, 0], [660, 190, 0]]) {
            const y = back.at(x) + 4;
            far += lattice(x, y, h * .82, 20, 11, 11, 2.4) + box(x - 1.5, y - h, 3, h * .2) + line(x, y - h * .8, x - h * .42, back.at(x - h * .42), 1) + line(x, y - h * .8, x + h * .42, back.at(x + h * .42), 1) + line(x, y - h * .45, x - h * .24, back.at(x - h * .24), 1) + line(x, y - h * .45, x + h * .24, back.at(x + h * .24), 1);
            far += ball(x - 10, y - h * .66, 7) + ball(x + 11, y - h * .55, 6);
            lamps += ball(x, y - h, 3.4) + ball(x, y - h * .5, 2.6);
        }
        for (let x = 20; x < 1600; x += random(50, 190)) near += ball(x, front.at(x) - 3, Math.round(random(9, 19)));
        return { layers: [far, mid, near], lamps, wires };
    }
    function village() {
        seed = 9;
        const back = hills(272, 34, 230, 60); let far = back.path;
        for (let x = 5; x < 1600; x += random(14, 90)) far += pine(x, back.at(x), random(18, 40), random(12, 18));
        const row = (ground, low, high, gap, church) => {
            let path = ground.path, lights = '';
            for (let x = -10; x < 1600; x += random(...gap)) {
                const w = random(62, 104), h = random(low, high), y = ground.at(x + w / 2) + 8, roof = w * random(.42, .6), top = y - h;
                path += box(x, top, w, h + 20) + shape([[x - 8, top + 2], [x + w / 2, top - roof], [x + w + 8, top + 2]]);
                if (random(0, 1) < .75) path += box(x + w * .7, top - roof * .84, w * .12, roof * .6) + box(x + w * .68, top - roof * .84 - 4, w * .16, 5);
                for (const k of [.2, .6]) if (random(0, 1) < .72) lights += box(x + w * k, top + h * .22, 12, 14);
                if (random(0, 1) < .5) lights += ball(x + w / 2, top - roof * .36, 5);
                x += w;
            }
            if (church) { const y = ground.at(church) + 10; path += box(church, y - 128, 40, 140) + shape([[church - 5, y - 126], [church + 20, y - 226], [church + 45, y - 126]]) + line(church + 20, y - 222, church + 20, y - 246, 3) + line(church + 13, y - 238, church + 27, y - 238, 3); lights += ball(church + 20, y - 104, 8); }
            return { path, lights };
        };
        const mid = row(hills(322, 14, 200, 10), 34, 58, [6, 60], 1080), near = row(hills(392, 8, 160, 70), 26, 46, [30, 170]);
        return { layers: [far, mid.path, near.path], lights: near.lights, behind: mid.lights };
    }
    function sea() {
        seed = 13;
        const water = (y, high, wide) => { let path = `M0 401V${y}`; for (let x = 0; x < 1600; x += wide) path += `q${wide / 4} ${-high} ${wide / 2} 0t${wide / 2} 0`; return path + 'V401Z'; };
        const isle = (x, w, h) => shape([[x, 262], [x + w * .12, 262 - h * .5], [x + w * .3, 262 - h * .8], [x + w * .46, 262 - h], [x + w * .66, 262 - h * .7], [x + w * .85, 262 - h * .35], [x + w, 262]]);
        const boat = (x, y, s) => shape([[x - 34 * s, y - 10 * s], [x + 34 * s, y - 10 * s], [x + 22 * s, y + 6 * s], [x - 24 * s, y + 6 * s]]) + box(x - 1.5 * s, y - 80 * s, 3 * s, 72 * s) + shape([[x + 4 * s, y - 78 * s], [x + 34 * s, y - 17 * s], [x + 4 * s, y - 17 * s]]) + shape([[x - 4 * s, y - 68 * s], [x - 4 * s, y - 17 * s], [x - 26 * s, y - 17 * s]]);
        const far = water(256, 1.5, 80) + isle(60, 300, 62) + isle(860, 250, 40) + isle(560, 150, 24);
        const mid = water(302, 7, 100) + boat(420, 303, 1) + boat(960, 298, .62);
        // The lighthouse itself is under the search box
        const rock = shape([[1130, 401], [1165, 372], [1205, 358], [1230, 336], [1290, 326], [1350, 332], [1385, 352], [1430, 362], [1462, 384], [1500, 401]]) + shape([[90, 401], [120, 366], [165, 356], [205, 372], [240, 401]]);
        return { layers: [far, mid, water(362, 10, 133.4) + rock] };
    }
    function desert() {
        seed = 31;
        const mesa = (x, w, y) => shape([[x, 320], [x + w * .1, y + 60], [x + w * .16, y + 54], [x + w * .2, y + 6], [x + w * .28, y], [x + w * .74, y + 2], [x + w * .8, y + 10], [x + w * .84, y + 58], [x + w * .92, y + 66], [x + w, 320]]);
        const cactus = (x, y, s) => { const arm = (side, low, high) => `M${n(x)} ${n(y - low * s)}h${n(side * 17 * s)}q${n(side * 7 * s)} 0 ${n(side * 7 * s)} ${n(-7 * s)}V${n(y - high * s)}`; return { path: `M${n(x)} ${n(y + 6)}V${n(y - 78 * s)}` + arm(-1, 30, 58) + arm(1, 42, 70), wide: 11 * s }; };
        const back = hills(300, 10, 260), middle = hills(328, 24, 240, 500), front = hills(372, 16, 200, 220);
        const plants = [[210, 1, 1], [520, .62, 0], [905, .7, 0], [1130, 1.2, 1], [1395, .66, 0], [1530, .95, 1], [40, .8, 1], [700, .85, 1]];
        const at = layer => plants.filter(plant => plant[2] === layer).map(([x, s]) => cactus(x, (layer ? front : middle).at(x), s));
        let stones = ''; for (let x = 60; x < 1600; x += random(90, 260)) stones += ball(x, front.at(x) + 1, Math.round(random(4, 11)));
        return { layers: [back.path + mesa(70, 330, 120) + mesa(560, 170, 170) + mesa(960, 420, 92) + mesa(1420, 210, 180), middle.path, front.path + stones], plants: [at(0), at(1)] };
    }
    function farm() {
        seed = 17;
        const back = hills(290, 24, 250, 130), middle = hills(332, 14, 210, 20), front = hills(376, 7, 230, 60);
        let far = back.path, near = front.path;
        for (let x = 30; x < 1600; x += random(40, 210)) far += ball(x, back.at(x) - 10, Math.round(random(12, 22))) + box(x - 2, back.at(x) - 10, 4, 16);
        const barn = (x, w, h) => { const y = middle.at(x + w / 2) + 8; return box(x, y - h, w, h + 14) + shape([[x - 8, y - h + 2], [x + w * .14, y - h - w * .3], [x + w / 2, y - h - w * .46], [x + w * .86, y - h - w * .3], [x + w + 8, y - h + 2]]); };
        const silo = (x, h) => { const y = middle.at(x) + 8; return box(x, y - h, 40, h + 14) + `M${x} ${n(y - h + 1)}a20 20 0 0 1 40 0Z`; };
        const pump = x => {
            const y = middle.at(x) + 6, top = y - 158; let path = lattice(x, y, 150, 50, 9, 6, 2.6);
            for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; path += shape([[x + Math.cos(a - .05) * 8, top + Math.sin(a - .05) * 8], [x + Math.cos(a - .19) * 36, top + Math.sin(a - .19) * 36], [x + Math.cos(a + .15) * 36, top + Math.sin(a + .15) * 36], [x + Math.cos(a + .05) * 8, top + Math.sin(a + .05) * 8]]); }
            return path + ball(x, top, 7) + shape([[x, top - 2], [x + 42, top - 3], [x + 66, top - 15], [x + 66, top + 15], [x + 42, top + 3], [x, top + 2]]);
        };
        const by = middle.at(1090) + 8, hy = middle.at(300) + 8;
        const mid = middle.path + barn(1000, 180, 78) + silo(1194, 142) + silo(1240, 112) + pump(620) + pump(1450) + box(250, hy - 50, 104, 60) + shape([[240, hy - 48], [302, hy - 96], [364, hy - 48]]) + box(326, hy - 98, 13, 34);
        for (let x = -10; x < 1610; x += 46) near += box(x, front.at(x) - 34, 6, 44);
        for (const up of [28, 15]) for (let x = -10; x < 1600; x += 46) near += line(x, front.at(x) - up, x + 48, front.at(x + 46) - up, 4);
        for (const x of [180, 780, 830, 1330]) near += ball(x, front.at(x) - 20, 24);
        return { layers: [far, mid, near], behind: box(1078, by - 104, 24, 20) + box(268, hy - 36, 14, 16) + box(312, hy - 36, 14, 16) };
    }

    // What the search box rests on, 620 wide, from its lower edge down. The favourites lie in front of the upper part.
    const windows = (xs, from, to, step, share = .5) => { let path = ''; for (let y = from; y < to; y += step) for (const x of xs) if (random(0, 1) < share) path += box(x, y, 13, 19); return path; };
    const stands = {
        // A billboard on a roof
        city: () => {
            seed = 41; let struts = box(130, -4, 360, 8);
            for (const x of [160, 260, 360, 460]) struts += line(x, 0, x, 150, 5);
            for (const x of [160, 260, 360]) struts += line(x, 6, x + 100, 146, 2.5) + line(x + 100, 6, x, 146, 2.5);
            return { path: struts + box(128, 146, 364, 14) + box(142, 158, 336, 1100), stripes: box(142, 160, 336, 7), lights: windows([160, 190, 220, 250, 280, 327, 357, 387, 417, 447], 190, 1200, 40, .42) };
        },
        mountains: () => ({
            path: shape([[222, -6], [404, -6], [424, 60], [458, 108], [474, 176], [528, 246], [552, 330], [622, 430], [690, 560], [820, 800], [1000, 1200], [-380, 1200], [-200, 810], [-76, 570], [-8, 440], [62, 344], [92, 252], [148, 180], [164, 104], [204, 58]]),
            snow: shape([[222, -6], [404, -6], [424, 60], [445, 92], [420, 84], [396, 122], [366, 96], [330, 127], [300, 98], [266, 123], [236, 92], [206, 116], [174, 92], [204, 58]]),
        }),
        masts: () => ({ path: box(190, -4, 240, 10) + lattice(310, 1200, 1194, 620, 120, 11, 9), lamps: ball(190, 4, 7) + ball(430, 4, 7) }),
        // The ridge of a house, chimney and all
        village: () => ({
            path: shape([[262, -6], [358, -6], [536, 206], [516, 222], [310, -24 + 40], [104, 222], [84, 206]]) + shape([[310, 0], [500, 214], [500, 1200], [120, 1200], [120, 214]]) + box(420, 34, 34, 90) + box(414, 28, 46, 10),
            stripes: line(310, 26, 112, 236, 7) + line(310, 26, 508, 236, 7),
            lights: ball(310, 184, 19) + [262, 400, 538, 676, 814].map(y => box(168, y, 46, 58) + box(406, y, 46, 58)).join(''), bars: [262, 400, 538, 676, 814].map(y => [191, 429].map(x => box(x - 2, y, 4, 58) + box(x - 23, y + 26, 46, 4)).join('')).join('') + box(308, 164, 4, 40) + box(290, 182, 40, 4),
        }),
        // The lighthouse, its lamp just under the favourites
        sea: () => ({
            path: box(230, -4, 160, 8) + box(304, 0, 12, 112) + shape([[238, 162], [262, 124], [310, 104], [358, 124], [382, 162]]) + box(248, 160, 8, 66) + box(364, 160, 8, 66) + box(306, 160, 8, 66) + box(212, 224, 196, 12) + box(220, 198, 180, 4) + [220, 256, 292, 326, 362, 396].map(x => box(x, 198, 4, 28)).join('') + shape([[240, 234], [380, 234], [440, 1200], [180, 1200]]),
            stripes: [[290, 345], [405, 465], [540, 610], [690, 765]].map(([y1, y2]) => { const half = y => 70 + (y - 234) * .0621; return shape([[310 - half(y1), y1], [310 + half(y1), y1], [310 + half(y2), y2], [310 - half(y2), y2]]); }).join(''),
            behind: box(254, 162, 112, 62), beam: shape([[256, 182], [-900, 80], [-900, 320], [256, 206]]) + shape([[364, 182], [1520, 80], [1520, 320], [364, 206]]),
        }),
        // A rock the wind has worn
        desert: () => ({
            path: shape([[150, -6], [474, -6], [496, 30], [470, 72], [426, 96], [404, 150], [396, 226], [414, 300], [440, 348], [470, 452], [560, 560], [650, 800], [700, 1200], [-90, 1200], [-20, 790], [60, 566], [150, 462], [186, 350], [214, 296], [226, 220], [216, 146], [192, 98], [140, 74], [124, 34]]),
            stripes: shape([[137, 52], [484, 44], [471, 70], [143, 74]]) + shape([[224, 204], [397, 198], [399, 236], [225, 242]]) + shape([[194, 336], [428, 326], [441, 352], [184, 362]]),
        }),
        // The hayloft of a barn
        farm: () => ({
            path: shape([[234, -6], [386, -6], [496, 88], [536, 214], [518, 220], [506, 200], [506, 1200], [114, 1200], [114, 200], [102, 220], [84, 214], [124, 88]]),
            stripes: line(236, 6, 132, 94, 6) + line(384, 6, 488, 94, 6) + line(132, 94, 96, 212, 6) + line(488, 94, 524, 212, 6) + line(190, 330, 430, 660, 11) + line(430, 330, 190, 660, 11) + box(178, 318, 264, 12) + box(178, 660, 264, 12) + box(178, 318, 12, 890) + box(430, 318, 12, 890),
            lights: box(278, 176, 64, 62), bars: box(308, 176, 4, 62) + box(278, 205, 64, 4),
        }),
    };

    const draw = { city, mountains, masts, village, sea, desert, farm };
    const names = { woods: T('Wald', 'Woods'), city: T('Stadt', 'City'), mountains: T('Berge', 'Mountains'), masts: T('Funkmasten', 'Radio masts'), village: T('Dorf', 'Village'), sea: T('Leuchtturm', 'Lighthouse'), desert: T('Wüste', 'Desert'), farm: T('Bauernhof', 'Farm') };
    const path = (d, name) => d ? `<path${name ? ` class="${name}"` : ''} d="${d}"/>` : '';
    const rows = ['far', 'mid', 'near'], woods = document.querySelector('#sky .woods').innerHTML.replace(/<path /g, () => `<path class="${rows.shift()}" `);
    const drawn = {};
    return {
        names,
        // The inside of an svg of 1600 x 400
        view(home) {
            if (home === 'woods') return woods;
            return drawn[home] ??= (({ layers: [far, mid, near], lights, behind, lamps, snow, wires, beam, plants = [[], []] }) => {
                const grown = (list, layer) => list.map(({ path, wide }) => `<path class="plant ${layer}" d="${path}" stroke-width="${n(wide)}"/>`).join('');
                return path(far, 'far') + path(snow, 'snow') + path(lamps, 'lamps') + path(beam, 'beam') + path(wires, 'wires') + path(mid, 'mid') + path(behind, 'lights') + grown(plants[0], 'mid') + path(near, 'near') + grown(plants[1], 'near') + path(lights, 'lights');
            })(draw[home]());
        },
        stand(home) {
            if (!stands[home]) return '';
            const { path: body, lights, snow, stripes, bars, lamps, beam, behind } = stands[home]();
            return path(beam, 'beam') + path(behind, 'lights') + path(body, 'body') + path(stripes, 'stripes') + path(snow, 'snow') + path(lights, 'lights') + path(bars, 'body') + path(lamps, 'lamps');
        },
        // Moves the bird there, on the start page and in the dark
        move(home) {
            const next = this.today(home), scene = document.getElementById('palette');
            if (scene.dataset.home === next) return;
            scene.dataset.home = next;
            for (const land of document.querySelectorAll('.woods')) land.innerHTML = this.view(next);
            document.getElementById('stand').innerHTML = `<svg viewBox="0 0 620 1200">${this.stand(next)}</svg>`;
        },
        // "daily" moves on every midnight
        today(home) { const all = Object.keys(names), date = new Date(); return home === 'daily' ? all[Math.floor((date - date.getTimezoneOffset() * 60_000) / 86_400_000) % all.length] : all.includes(home) ? home : 'woods'; },
    };
})();
