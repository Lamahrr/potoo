// Tidies up the page of a search engine: hides hits from sites the user has blocked and says so.
// Runs before the page's own scripts. `engine` is an entry of engines.json, `words` the texts.
// `ask(hosts)` says for each host 0: no address, 1: fine, 2: blocked. The list itself never gets in
// here, where the page could find it. `tell(what, host)` goes to search.rs.
(engine, words, ask, tell) => {
    const doc = document, { parse, stringify } = JSON;
    const hits = new Map(), states = new Map(), held = new Set();
    let shown = false, quiet = false, over = false, returns = 0;

    // --- Where a hit leads ---
    // "https://www.example.com › Page", but not "630.670 views" or an address cut off with "…"
    const address = /^\s*(?:https?:\/\/)?((?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}[\p{L}\p{N}-]+)(?=[\s/›:]|$)/u;
    function hostOf(hit) {
        const link = hit.querySelector(engine.link);
        if (link && /^https?:$/.test(link.protocol) && link.hostname !== location.hostname) return link.hostname;
        const text = address.exec(hit.querySelector(engine.shown)?.textContent ?? '')?.[1];
        try { return text ? new URL('http://' + text).hostname : ''; } catch { return ''; }
    }
    // The page is still arriving and this hit may be incomplete.
    function arriving(hit) {
        if (doc.readyState !== 'loading') return false;
        for (let at = hit; at; at = at.parentElement) if (at.nextElementSibling) return false;
        return true;
    }

    // --- Potoo's own parts, out of reach for the page ---
    const LOOK = `:host { all: initial !important; color-scheme: inherit !important; font: 13px/20px system-ui, sans-serif !important; --accent: light-dark(#6d28d9, #a78bfa) }
        :host([dark]) { color-scheme: dark !important } :host([light]) { color-scheme: light !important }
        button { all: unset; cursor: pointer; color: var(--accent) } button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px }`;
    function make(style) {
        const host = doc.createElement('potoo-search'), root = host.attachShadow({ mode: 'closed' }), sheet = new CSSStyleSheet();
        sheet.replaceSync(LOOK + style);
        root.adoptedStyleSheets = [sheet];
        return [host, root];
    }
    function draw(box, ...shapes) {
        const make = (name, about) => { const e = doc.createElementNS('http://www.w3.org/2000/svg', name); for (const key in about) e.setAttribute(key, about[key]); return e; };
        const svg = make('svg', { viewBox: box, 'aria-hidden': 'true' });
        svg.append(...shapes.map(([name, about]) => make(name, about)));
        return svg;
    }
    // Only what the user really did. Ours come first at the window, so the page hears nothing of it.
    const buttons = new Map();
    function onOurs(event) {
        const found = buttons.get(event.target);
        if (!found || over) return;
        event.stopImmediatePropagation();
        if (event.type !== 'click') return;
        event.preventDefault();
        const [root, button, run] = found;
        const hit = event.detail ? root.elementFromPoint(event.clientX, event.clientY) : root.activeElement;
        if (event.isTrusted && button.contains(hit)) safely(run);
    }
    for (const name of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'keydown', 'keypress', 'keyup']) addEventListener(name, onOurs, true);

    const [bar, barRoot] = make(`:host { display: flex !important; align-items: center !important; gap: 7px !important; margin: 0 0 14px ${engine.indent ?? 0}px !important; min-height: 20px !important; color: light-dark(#5f5a6b, #a9a4b8) !important }
        svg { width: 20px; height: 20px; flex: none } button:hover { text-decoration: underline }`);
    const line = doc.createElement('span'), turn = doc.createElement('button');
    line.role = 'status';
    bar.title = words.why;
    barRoot.append(draw('6 31 240 232', ['path', { d: 'M226 112C216 84 196 62 168 50L146 34L143 43L114 33L116 43C82 48 60 72 54 106C50 134 40 158 28 186C18 210 12 234 10 262H204C210 236 206 214 204 196C202 172 208 152 226 134Z', fill: '#a78bfa' }],
        ['path', { d: 'M44 160C28 192 14 224 10 262H124C132 212 102 170 44 160Z', fill: '#6d4fd0' }], ['path', { d: 'M217 92C239 99 250 117 241 142C236 133 228 128 210 129Z', fill: '#7256d6' }],
        ['path', { d: 'M226 125C190 139 148 142 108 126', fill: 'none', stroke: '#2a1d52', 'stroke-width': 9, 'stroke-linecap': 'round' }],
        ['circle', { cx: 150, cy: 88, r: 36.6, fill: '#2a1d52' }], ['circle', { cx: 150, cy: 88, r: 30, fill: '#ffcf4a' }], ['circle', { cx: 152, cy: 88, r: 15.6, fill: '#1a1230' }]), line, turn);
    buttons.set(bar, [barRoot, turn, () => { shown = !shown; apply(); }]);

    // One button for all hits. It moves to the one under the mouse or with the focus.
    const [tool, toolRoot] = make(`:host { position: absolute !important; top: 0 !important; left: 100% !important; padding-left: 6px !important; z-index: 9 !important }
        :host([inside]) { left: auto !important; right: 0 !important }
        button { display: flex; align-items: center; height: 28px; border-radius: 14px; background: light-dark(#f1ecfd, #2c2640); white-space: nowrap }
        svg { width: 16px; height: 16px; margin: 6px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round }
        span { max-width: 0; overflow: hidden; transition: max-width .15s } button:is(:hover, :focus-visible) span { max-width: 220px; padding-right: 12px }
        @media (prefers-reduced-motion: reduce) { span { transition: none } }`);
    const block = doc.createElement('button'), label = doc.createElement('span');
    block.append(draw('0 0 24 24', ['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M5.8 5.8l12.4 12.4' }]), label);
    toolRoot.append(block);
    let at = null;
    buttons.set(tool, [toolRoot, block, () => { const host = hits.get(at); if (host) tell(states.get(host) === 2 ? 'allow' : 'block', host); }]);
    function offer(event) {
        if (!event.isTrusted || over || quiet) return;
        const hit = event.target instanceof Element ? event.target.closest(engine.hit) : null;
        if (hit === at) return;
        tool.remove();
        at = hits.has(hit) ? hit : null;
        if (!at) return;
        if (getComputedStyle(at).position === 'static') at.style.position = 'relative';
        tool.toggleAttribute('inside', at.getBoundingClientRect().right + 40 > doc.documentElement.clientWidth);
        name();
        at.append(tool);
    }
    const name = () => { label.textContent = block.ariaLabel = states.get(hits.get(at)) === 2 ? words.allow : words.block; };
    for (const kind of ['pointerover', 'focusin']) addEventListener(kind, offer, { capture: true, passive: true });

    // --- Hiding ---
    // Only takes back what came from here, never a style of the page's own
    const styled = new WeakMap();
    function set(element, name, value) {
        const ours = styled.get(element) ?? new Set();
        if (value) { if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value, 'important'); styled.set(element, ours.add(name)); }
        else if (ours.delete(name)) element.style.removeProperty(name);
    }
    const release = () => { for (const hit of held) set(hit, 'visibility', ''); held.clear(); };
    function apply() {
        const unknown = [...new Set(hits.values())].filter(host => !states.has(host));
        if (unknown.length) parse(ask(stringify(unknown))).forEach((state, at) => states.set(unknown[at], state));
        let eaten = 0, known = 0;
        for (const [hit, host] of hits) {
            if (!hit.isConnected) { hits.delete(hit); continue; }
            const state = states.get(host);
            if (!state) { hits.delete(hit); continue; }
            known++;
            if (state === 2) eaten++;
            set(hit, 'display', state === 2 && !shown ? 'none' : '');
            set(hit, 'opacity', state === 2 && shown ? '0.5' : '');
        }
        if (at) name();
        if (!eaten) shown = false;
        const text = !eaten ? words.hungry : shown ? words.back : (eaten === 1 ? words.one : words.many).replace('#', eaten);
        if (line.textContent !== text) line.textContent = text;
        turn.textContent = shown ? words.hide : words.show;
        turn.hidden = !eaten;
        turn.style.display = eaten ? '' : 'none';
        // Keeps its place from the start, so that nothing moves once the first hit is there
        set(bar, 'visibility', known ? '' : 'hidden');
        if (!known && doc.readyState === 'complete') bar.remove();
    }
    // Some pages are dark without telling the browser, so the background decides.
    function matchPage() {
        for (let e = bar.parentElement; e; e = e.parentElement) {
            const [r, g, b, alpha = 1] = getComputedStyle(e).backgroundColor.match(/^rgba?\((.*)\)$/)?.[1].split(/[ ,/]+/).map(Number) ?? [0, 0, 0, 0];
            if (!alpha) continue;
            const dark = r * .3 + g * .6 + b * .1 < 128;
            for (const part of [bar, tool]) { part.toggleAttribute('dark', dark); part.toggleAttribute('light', !dark); }
            return;
        }
    }
    function scan() {
        const results = doc.querySelector(engine.results);
        if (!results) return;
        for (const hit of doc.querySelectorAll(engine.hit)) {
            // Never more than one hit, and never the search box
            if (hits.has(hit) || hit.contains(results) || hit.querySelector(engine.hit) || hit.querySelector('[name="q"]')) continue;
            const host = hostOf(hit);
            if (host) { hits.set(hit, host); held.delete(hit); set(hit, 'visibility', ''); }
            else if (arriving(hit)) { held.add(hit); set(hit, 'visibility', 'hidden'); }
            else if (held.delete(hit)) set(hit, 'visibility', '');
        }
        // The page may throw it away while it builds itself up, but we do not fight about it.
        if (!bar.isConnected && returns < 20 && (hits.size || doc.readyState !== 'complete')) { returns++; results.before(bar); matchPage(); }
        apply();
    }
    // Puts everything back as it was.
    function end() {
        over = true;
        watcher.disconnect();
        release();
        for (const hit of hits.keys()) for (const name of ['display', 'opacity']) set(hit, name, '');
        bar.remove(); tool.remove();
    }
    const safely = run => { if (!over) try { run(); } catch { end(); } };
    // Runs before the next picture is drawn, so blocked hits never flash up.
    const watcher = new MutationObserver(() => safely(scan));
    watcher.observe(doc, { childList: true, subtree: true });
    for (const name of ['DOMContentLoaded', 'load']) addEventListener(name, () => { release(); safely(scan); safely(matchPage); }, { once: true });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTimeout(() => safely(matchPage), 300));
    setTimeout(release, 3000);

    return what => {
        if (what === 'again') safely(() => { states.clear(); apply(); });
        else if (what === 'off') { if (!over) end(); }
        else if (what === 'quiet') { quiet = true; at = null; tool.remove(); }
    };
}
