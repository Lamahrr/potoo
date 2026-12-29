// A page of search results built like Google's (seen on 29.12.2026), with made-up content.
// Returns the parts in which the server sends it. `mode`: '' | 'kaputt' (other class names) | 'nach' (more hits later)
const HITS = [
    ['Kartoffelsuppe wie im Wald', 'https://www.example.com', 'Rezepte'], ['Zehn Suppen, die du kennen musst', 'https://spam.example.net', 'top10'],
    ['Suppe für kalte Nächte', 'https://kochen.example.org', 'suppe'], ['Kartoffelsuppe Kartoffelsuppe billig', 'https://shop.spam.example.net', 'kaufen'],
    ['Kartoffel – Lexikon', 'https://lexikon.example.org', 'Kartoffel'], ['Omas Suppentopf', 'https://www.example.co.uk', 'oma'],
];
// Google hides where the link leads, only the text shows it.
export const hit = ([title, site, path], n = 0) => `<div class="MjjYud"><div class="A6K0A" data-rpos="${n}"><div class="wHYlTd Ww4FFb tF2Cxc asEBEc vt6azd"><div class="srKDX"><div class="kb0PBd ieodic"><div class="yuRUbf"><div class="b8lM7"><span class="V9tjod"><a class="zReHs" href="/goto?url=CAES${n}x"><h3 class="LC20lb MBeuO DKV0Md">${title}</h3><br><div class="q0vns"><span class="VuuXrf">${site.split('.').at(-2)}</span><div class="byrV5b"><cite class="qLRx3b tjvcx GvPZzd cHaqb" role="text">${site}<span role="text"> › ${path}</span></cite></div></div></a></span></div></div></div><div class="kb0PBd"><div class="VwiC3b">Ein erfundener Text über Suppe, damit der Treffer so hoch ist wie ein echter. Er läuft über zwei Zeilen und sagt nichts.</div></div></div></div></div></div>`;
const empty = '<div class="MjjYud"></div><div class="WsWxhd vt6azd"><div class="CoFRkb HoA6Kb"></div></div>';
const video = '<div class="MjjYud"><div class="A6K0A"><div class="PmEWq wHYlTd Ww4FFb vt6azd"><div class="xe8e1b"><a class="zReHs" href="/goto?url=CAESv"><h3>Suppe im Video</h3><cite class="qLRx3b">Ca. 630.670&nbsp;Aufrufe  ·  vor 1 Jahr</cite></a></div></div></div></div>';
const box = (title, text) => `<div class="ULSxyf"><div class="MjjYud"><h3>${title}</h3><p>${text}</p></div></div>`;
// Notes in each picture which hits can be seen
const watch = `<script>window.seen = new Set(); window.clicks = 0; addEventListener('click', () => clicks++, true); addEventListener('mousedown', () => clicks++);
    const look = () => { for (const h of document.querySelectorAll('.tF2Cxc, .neu')) if (h.offsetHeight && getComputedStyle(h).visibility === 'visible') seen.add(h.querySelector('h3')?.textContent + '|' + (h.querySelector('cite')?.textContent ?? '')); requestAnimationFrame(look); }; look();</script>`;
export function google(mode, query) {
    const head = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${query} - Google Suche</title><style>:root { color-scheme: light dark } body { margin: 0; font: 14px/22px Arial, sans-serif; background: light-dark(#fff, #22242a); color: light-dark(#222, #ddd) } #top { padding: 24px 84px } #center_col { width: 652px; margin-left: 84px } h3 { font-size: 20px; font-weight: 400; margin: 4px 0; display: inline-block } a { color: light-dark(#1a0dab, #99c3ff); text-decoration: none } cite { font-style: normal; color: #999 } .tF2Cxc, .PmEWq { margin-bottom: 30px; position: relative } .ULSxyf { margin-bottom: 30px }</style>${watch}</head>`;
    const top = `<body id="gsr" class="srp"><div id="top"><form action="/search"><input name="q" value="${query}"></form></div><div id="main"><div id="cnt"><div id="rcnt"><div id="center_col"><div id="topstuff"></div><div id="search"><div><div id="rso" class="dURPMd">`;
    const end = `</div></div></div></div></div></div></div><script>const add = html => { const e = document.createElement('div'); e.innerHTML = html; document.querySelector('#rso').append(...e.childNodes); };
        const more = ${JSON.stringify(mode === 'nach' ? [hit(['Noch mehr Suppe', 'https://nach.example.org', 'mehr'], 7), hit(['Noch mehr Spam', 'https://spam.example.net', 'mehr'], 8)].join('') : '')}; if (more) setTimeout(() => add(more), 700);</script></body></html>`;
    // Cut in the middle of the third and fourth hit
    const hits = HITS.map(hit), cut = hits[3].indexOf('<cite') + 20;
    const body = [box('Rezepte', 'Suppe eins, Suppe zwei') + empty, hits[0], hits[1], hits[2], hits[3].slice(0, cut), hits[3].slice(cut) + box('Weitere Fragen', 'Was gehört in die Suppe?') + video, hits[4] + hits[5] + empty];
    const parts = [head + top, ...body, end];
    return mode === 'kaputt' ? parts.map(part => part.replaceAll('vt6azd', 'a1').replaceAll('Ww4FFb', 'b2')) : parts;
}
export const titles = HITS.map(([title]) => title);
