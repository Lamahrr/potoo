// Runs in every page before its own scripts: hides what the user has clicked away, lets them choose
// it, and keeps an eye on videos for the mini window. `tell(what, data)` goes to pages.rs.
(tell => {
    const doc = document, { parse, stringify } = JSON;

    // --- Hiding ---
    // A rule is { s: selector }. One that only counts elements is fragile, as the page may look
    // different next time: then it also knows the text (t) or picture (i), or is for one path (p).
    // `lock` means that the page could not be scrolled because of it.
    let rules = [], watcher = null, due = 0;
    const sheet = new CSSStyleSheet(), mine = new Set();
    const adopt = () => { if (!doc.adoptedStyleSheets.includes(sheet)) doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]; };
    // Not innerText, which changes once the element is hidden
    function words(element) {
        const walk = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let text = '';
        while (text.length < 200 && walk.nextNode()) if (!/^(script|style|noscript)$/i.test(walk.currentNode.parentElement?.localName)) text += walk.currentNode.data;
        return text.replace(/[\d\s]+/g, ' ').trim().slice(0, 60);
    }
    const picture = element => { const e = element.matches('img,iframe,video') ? element : element.querySelector('img,iframe,video'); return (e?.currentSrc || e?.src || '').split('?')[0]; };
    const find = selector => { try { return [...doc.querySelectorAll(selector)]; } catch { return []; } };
    const fits = (rule, element) => rule.t ? words(element) === rule.t : picture(element) === rule.i;
    function matches(rule) {
        const exact = find(rule.s).filter(element => fits(rule, element));
        if (exact.length) return exact;
        // It may have moved. Only if there is no doubt which one it is
        const moved = find(rule.s.replace(/:nth-of-type\(\d+\)/g, '')).slice(0, 500).filter(element => fits(rule, element));
        return moved.length === 1 ? moved : [];
    }
    function hideOthers() {
        due = 0;
        adopt();
        const now = new Set(rules.filter(rule => rule.t || rule.i).flatMap(matches));
        for (const element of mine) if (!now.has(element)) { element.style.removeProperty('display'); mine.delete(element); }
        for (const element of now) if (!mine.has(element) || element.style.display !== 'none') { element.style.setProperty('display', 'none', 'important'); mine.add(element); }
    }
    function hide(next) {
        rules = next;
        const here = rules.filter(rule => !rule.t && !rule.i && (!rule.p || rule.p === location.pathname)).map(rule => `${rule.s}{display:none!important}`);
        if (rules.some(rule => rule.lock)) here.push('html,body{overflow:auto!important}');
        sheet.replaceSync('');
        for (const rule of here) try { sheet.insertRule(rule); } catch { }
        hideOthers();
        if (!rules.length) { watcher?.disconnect(); watcher = null; }
        else if (!watcher) {
            watcher = new MutationObserver(() => { if (!due) due = setTimeout(hideOthers, 100); });
            watcher.observe(doc, { childList: true, subtree: true });
        }
    }

    // --- Naming an element ---
    // Not what a build tool made up, nor what changes while using the page
    const stable = name => name.length < 40 && /^-?[a-z]/i.test(name) && !/\d{3,}|[a-f\d]{8,}|^(css|sc|jsx?|emotion)-|[a-z][A-Z\d][a-z]*[A-Z\d]|_{1,2}[\w-]{5,}$/.test(name)
        && !/(^|[-_])(active|hover|focus(ed)?|open(ed)?|show(n)?|visible|selected|loading|loaded|in|out|fade|animated?)($|[-_])/i.test(name);
    function part(element) {
        const tag = CSS.escape(element.localName);
        if (element.id && stable(element.id) && find('#' + CSS.escape(element.id)).length === 1) return '#' + CSS.escape(element.id);
        let name = tag;
        const test = element.getAttribute('data-testid');
        if (test && stable(test)) name += `[data-testid="${CSS.escape(test)}"]`;
        for (const one of [...element.classList].filter(stable).slice(0, 3)) name += '.' + CSS.escape(one);
        return name;
    }
    function ruleFor(element) {
        let path = '', fragile = false;
        for (let at = element; at && at !== doc.documentElement; at = at.parentElement) {
            let name = at === doc.body ? 'body' : part(at);
            const own = name + (path && ' > ' + path);
            if (find(own).length === 1) { path = own; break; }
            if (at.parentElement && [...at.parentElement.children].some(other => other !== at && other.matches(name))) {
                // "tag.class:nth-of-type" counts all of the tag, so the classes may stay.
                name += `:nth-of-type(${[...at.parentElement.children].filter(other => other.localName === at.localName).indexOf(at) + 1})`;
                fragile = true;
            }
            path = name + (path && ' > ' + path);
            if (find(path).length === 1) break;
        }
        const rule = { s: path };
        if (fragile || /^(\w+ > )*\w+$/.test(path)) {
            const t = words(element), i = picture(element);
            if (t.length > 3) rule.t = t; else if (i.startsWith('http')) rule.i = i; else rule.p = location.pathname;
        }
        const stuck = [doc.documentElement, doc.body].some(e => /hidden|clip/.test(getComputedStyle(e).overflowY));
        if (stuck && /fixed|sticky|absolute/.test(getComputedStyle(element).position)) rule.lock = true;
        return rule;
    }

    // --- Choosing ---
    let picking = null;
    // Listening from the start puts us before the page, which should not notice these clicks.
    for (const name of ['click', 'keydown', 'contextmenu', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick']) {
        addEventListener(name, event => picking?.own[name](event), { capture: true });
    }
    function pick() {
        if (picking) return;
        const host = doc.createElement('div'), root = host.attachShadow({ mode: 'closed' }), style = new CSSStyleSheet();
        const box = doc.createElement('div'), label = doc.createElement('span');
        style.replaceSync(`:host { all: initial; position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: none !important; display: block !important; opacity: 1 !important; cursor: crosshair !important; z-index: 2147483647 !important; overflow: hidden !important }
            div { position: absolute; box-sizing: border-box; border: 2px solid #a78bfa; border-radius: 6px; background: #a78bfa3d; box-shadow: 0 0 0 1px #0008; transition: all .08s; pointer-events: none }
            div.gone { transition: all .22s ease-in; transform: scale(.02); opacity: 0 }
            span { position: absolute; left: 4px; top: 4px; padding: 2px 7px; border-radius: 5px; font: 600 12px system-ui, sans-serif; color: #1a1426; background: #a78bfa; white-space: nowrap }`);
        root.adoptedStyleSheets = [style]; box.append(label); root.append(box); box.hidden = true;
        host.popover = 'manual';
        // Everything outside an open dialog is out of reach.
        ([...doc.querySelectorAll('dialog:modal')].at(-1) ?? doc.documentElement).append(host);
        host.showPopover?.();
        let at = null, grown = null, spot = [0, 0];
        const usable = element => element && element !== doc.documentElement && element !== doc.body && element !== host;
        function under(x, y) {
            host.style.setProperty('pointer-events', 'none', 'important');
            let found = doc.elementFromPoint(x, y);
            host.style.removeProperty('pointer-events');
            if (!usable(found)) return null;
            // Players and the like are stacks of layers of the same size. Taking only the top one would change nothing.
            const size = found.getBoundingClientRect(), same = other => ['left', 'top', 'right', 'bottom'].every(side => Math.abs(size[side] - other[side]) < 8);
            while (usable(found.parentElement) && same(found.parentElement.getBoundingClientRect())) found = found.parentElement;
            return found;
        }
        function mark(element) {
            at = element; box.hidden = !at;
            if (!at) return;
            const { left, top, width, height } = at.getBoundingClientRect();
            box.className = '';
            Object.assign(box.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
            label.textContent = `${Math.round(width)} × ${Math.round(height)}`;
        }
        function take() {
            if (!at) return;
            const rule = ruleFor(at);
            hide([...rules, rule]);
            box.className = 'gone';
            at = grown = null;
            tell('rules', stringify(rules));
            setTimeout(() => { if (picking && !at) mark(under(...spot)); }, 260);
        }
        const stop = event => { event.preventDefault(); event.stopImmediatePropagation(); };
        const own = {
            pointermove(event) { spot = [event.clientX, event.clientY]; const next = under(...spot); if (next !== at && !(grown && next && grown.contains(next))) { grown = null; mark(next); } },
            click(event) { stop(event); if (event.isTrusted) { if (event.clientX || event.clientY) spot = [event.clientX, event.clientY]; if (!at) mark(under(...spot)); take(); } },
            keydown(event) {
                if (!event.isTrusted) return;
                const { key } = event;
                if (key === 'Escape') { stop(event); end(); tell('picked', ''); }
                else if (key === 'ArrowUp') { stop(event); if (usable(at?.parentElement)) { mark(grown = at.parentElement); } }
                else if (key === 'ArrowDown') { stop(event); const inner = under(...spot); let to = inner; while (to && to.parentElement !== at) to = to.parentElement; if (to) mark(grown = to); }
                else if (key === 'Enter') { stop(event); take(); }
                else if (key === 'Backspace' || (key === 'z' && event.ctrlKey)) { stop(event); undo(); }
            },
            scroll() { mark(null); },
            contextmenu: stop, pointerdown: stop, mousedown: stop, pointerup: stop, mouseup: stop, auxclick: stop,
        };
        for (const name of ['pointermove', 'scroll']) addEventListener(name, own[name], { capture: true });
        function end() {
            for (const name of ['pointermove', 'scroll']) removeEventListener(name, own[name], { capture: true });
            host.remove(); picking = null;
        }
        picking = { own, end, before: rules.length };
        tell('picking', String(rules.length));
    }
    function undo() {
        if (!rules.length || (picking && rules.length <= picking.before)) return;
        hide(rules.slice(0, -1));
        tell('rules', stringify(rules));
    }

    // --- Videos ---
    let video = null, ours = false;
    const area = v => { const { width, height } = v.getBoundingClientRect(); return Math.round(width * height); };
    function report() {
        if (!video) return;
        const mini = doc.pictureInPictureElement === video;
        tell('video', stringify({ playing: !video.paused && !video.ended, loud: !video.muted && video.volume > 0, area: area(video), mini }));
    }
    // Only what really happened: a page could fire these itself.
    const on = (name, run) => addEventListener(name, event => { if (event.isTrusted && event.target instanceof HTMLVideoElement) run(event.target); }, { capture: true, passive: true });
    on('playing', v => { if (!(video && doc.pictureInPictureElement === video) && area(v) >= 30000) video = v; if (v === video) report(); });
    for (const name of ['pause', 'ended', 'volumechange', 'enterpictureinpicture']) on(name, v => { if (v === video || name[1] === 'n') { video = v; report(); } });
    on('leavepictureinpicture', v => {
        const asked = ours; ours = false;
        // "Back to the tab" lets it play on, closing it pauses it.
        setTimeout(() => { report(); if (!asked && !v.paused && !v.ended) tell('back', ''); }, 200);
    });
    async function mini(open) {
        if (!open || doc.pictureInPictureElement) { if (doc.pictureInPictureElement) { ours = true; await doc.exitPictureInPicture().catch(() => { ours = false; }); } return; }
        const v = video?.isConnected ? video : [...doc.querySelectorAll('video')].filter(v => v.videoWidth).sort((a, b) => area(b) - area(a))[0];
        if (!v) return;
        video = v;
        v.disablePictureInPicture = false;
        // It takes a moment until the page counts as clicked, see mini.rs.
        for (let i = 0; i < 12; i++) {
            try { await v.requestPictureInPicture(); return; } catch (error) { if (error.name !== 'NotAllowedError') return; }
            await new Promise(r => setTimeout(r, 100));
        }
    }

    return (what, data) => {
        if (what === 'rules') { if (stringify(rules) !== data) hide(parse(data)); }
        else if (what === 'pick') pick();
        else if (what === 'undo') undo();
        else if (what === 'done') picking?.end();
        else if (what === 'mini') mini(data === 'open');
    };
})
