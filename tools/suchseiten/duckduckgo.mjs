// A page of search results built like DuckDuckGo's (seen on 29.12.2026), with made-up content.
// Dark without telling the browser, like the real one. The page arrives empty and its script makes the hits, some at once and some a little later.
const HITS = [
    ['Kartoffelsuppe wie im Wald', 'https://www.example.com', 'Rezepte'], ['Zehn Suppen, die du kennen musst', 'https://spam.example.net', 'top10'],
    ['Suppe für kalte Nächte', 'https://kochen.example.org', 'suppe'], ['Kartoffelsuppe Kartoffelsuppe billig', 'https://shop.spam.example.net', 'kaufen'],
    ['Kartoffel – Lexikon', 'https://lexikon.example.org', 'Kartoffel'], ['Omas Suppentopf', 'https://www.example.co.uk', 'oma'],
];
const hit = ([title, site, path], n) => `<li class="wLL07_0Xnd1QZpzpfR4W" data-layout="organic"><article id="r1-${n}" class="yQDlj3B5DI5YO8c8Ulio" data-testid="result" data-nrn="result"><div><a data-testid="result-extras-url-link" href="${site}/${path}"><p>${site}<span> › ${path}</span></p></a></div><div><h2><a data-testid="result-title-a" href="${site}/${path}"><span>${title}</span></a></h2></div><div>Ein erfundener Text über Suppe, damit der Treffer so hoch ist wie ein echter. Er läuft über zwei Zeilen und sagt nichts.</div></article></li>`;
const ad = '<li data-layout="ad"><article id="ra-0" data-testid="ad" data-nrn="result"><h2><a href="https://spam.example.net/ad"><span>Anzeige</span></a></h2></article></li>';
const pictures = '<li data-layout="images"><div><article><a href="https://spam.example.net/bild">Bild</a></article></div></li>';
export const page = (mode, query, watch) => {
    const more = mode === 'nach' ? [hit(['Noch mehr Suppe', 'https://nach.example.org', 'mehr'], 7), hit(['Noch mehr Spam', 'https://spam.example.net', 'mehr'], 8)].join('') : '';
    const all = HITS.map(hit), parts = [ad + all.slice(0, 3).join('') + pictures, all.slice(3).join(''), more];
    const code = `const parts = ${JSON.stringify(parts)}, root = document.querySelector('#react-layout');
        const add = html => { const e = document.createElement('div'); e.innerHTML = html; document.querySelector('ol').append(...e.childNodes); };
        setTimeout(() => { root.innerHTML = '<div><div data-testid="${mode === 'kaputt' ? 'neu' : 'web-vertical'}"><section data-testid="mainline"><ol class="react-results--main"></ol></section></div></div>'; add(parts[0]); }, 150);
        setTimeout(() => add(parts[1]), 350); if (parts[2]) setTimeout(() => add(parts[2]), 900);`;
    return [`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${query} at DuckDuckGo</title><style>body { margin: 0; font: 14px/22px Arial, sans-serif; background: #1c1c1c; color: #ddd } #top { padding: 24px 44px } #react-layout { width: 672px; margin-left: 44px } ol { list-style: none; padding: 0; margin: 0 } h2 { font-size: 20px; font-weight: 400; margin: 4px 0 } p { margin: 0 } a { color: #99c3ff; text-decoration: none } article { margin-bottom: 26px; position: relative }</style>${watch}</head>
        <body class="body--serp"><div id="top"><form action="/"><input name="q" value="${query}"></form></div><div id="web_content_wrapper"><div id="react-layout"></div></div>`, `<script>${code}</script></body></html>`];
};
export const titles = HITS.map(([title]) => title), all = titles, address = 'https://duckduckgo.com/?q=suppe', path = '/';
export const own = { hit: 'li[data-layout=organic]', title: 'article[data-testid=result] h2', before: 'OL' };
