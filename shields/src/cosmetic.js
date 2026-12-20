function(config, lookup) {
    'use strict';
    // Runs before any page script, so keep private references to what we use.
    const doc = document;
    const { parse, stringify } = JSON;
    const sheet = new CSSStyleSheet();
    const addRule = rule => { try { sheet.insertRule(rule, sheet.cssRules.length); } catch { } };
    const hide = selectors => { for (const s of selectors) addRule(s + '{display:none!important}'); };
    // Adopted sheets are not subject to the page's CSP. Pages may replace the
    // list, so this is called again on every DOM change.
    const adopt = () => {
        if (!doc.adoptedStyleSheets.includes(sheet)) {
            doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
        }
    };

    // --- Procedural filters ---
    const isRegex = text => /^\/.+\/[a-z]*$/.test(text);
    const toMatcher = text => {
        if (isRegex(text)) {
            const end = text.lastIndexOf('/');
            const regex = new RegExp(text.slice(1, end), text.slice(end + 1));
            return value => regex.test(value);
        }
        if (text.length > 1 && text[0] === '"' && text.at(-1) === '"') text = text.slice(1, -1);
        return value => value.includes(text);
    };
    const matchesCss = (arg, pseudo) => {
        const at = arg.indexOf(':');
        const prop = arg.slice(0, at).trim();
        const want = arg.slice(at + 1).trim();
        const test = isRegex(want) ? toMatcher(want) : value => value === want;
        return nodes => nodes.filter(n => test(getComputedStyle(n, pseudo).getPropertyValue(prop)));
    };
    const operators = {
        'css-selector': (arg, first) => {
            if (first) return () => [...doc.querySelectorAll(arg)];
            // Selectors after another operator are relative to its result.
            const text = arg.trim();
            if (/^[>+~]/.test(text)) {
                return nodes => nodes.flatMap(n => {
                    const parent = n.parentElement;
                    if (!parent) return [];
                    const index = [...parent.children].indexOf(n) + 1;
                    return [...parent.querySelectorAll(`:scope > :nth-child(${index}) ${text}`)];
                });
            }
            if (/^\s/.test(arg)) return nodes => nodes.flatMap(n => [...n.querySelectorAll(text)]);
            return nodes => nodes.filter(n => n.matches(text));
        },
        'has-text': arg => { const t = toMatcher(arg); return nodes => nodes.filter(n => t(n.textContent)); },
        'min-text-length': arg => nodes => nodes.filter(n => n.textContent.length >= +arg),
        'matches-attr': arg => {
            const [, rawName, rawValue] = /^("[^"]*"|\/.+?\/[a-z]*|[^=]+)(?:=(.+))?$/.exec(arg);
            const plain = rawName.replace(/^"|"$/g, '');
            const name = isRegex(rawName) ? toMatcher(rawName) : value => value === plain;
            const value = rawValue ? toMatcher(rawValue) : () => true;
            return nodes => nodes.filter(n => [...n.attributes].some(a => name(a.name) && value(a.value)));
        },
        'matches-css': arg => matchesCss(arg, null),
        'matches-css-before': arg => matchesCss(arg, '::before'),
        'matches-css-after': arg => matchesCss(arg, '::after'),
        'matches-path': arg => {
            const t = toMatcher(arg);
            return nodes => t(location.pathname + location.search) ? nodes : [];
        },
        'upward': arg => /^\d+$/.test(arg)
            ? nodes => nodes.map(n => { for (let i = +arg; i > 0 && n; i--) n = n.parentElement; return n; }).filter(Boolean)
            : nodes => nodes.map(n => n.parentElement?.closest(arg)).filter(Boolean),
        'xpath': (arg, first) => nodes => (first ? [doc] : nodes).flatMap(n => {
            const r = doc.evaluate(arg, n, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
            return Array.from({ length: r.snapshotLength }, (_, i) => r.snapshotItem(i)).filter(x => x.nodeType === 1);
        }),
    };
    const hideNode = n => {
        if (n.style.getPropertyValue('display') !== 'none' || n.style.getPropertyPriority('display') !== 'important') {
            n.style.setProperty('display', 'none', 'important');
        }
    };
    const styled = new WeakMap();
    const actions = {
        'remove': () => n => n.remove(),
        'style': arg => n => {
            const done = styled.get(n) ?? new Set();
            if (done.has(arg)) return;
            styled.set(n, done.add(arg));
            n.style.cssText += ';' + arg;
        },
        'remove-attr': arg => n => { if (n.hasAttribute(arg)) n.removeAttribute(arg); },
        'remove-class': arg => n => { if (n.classList.contains(arg)) n.classList.remove(arg); },
    };
    const procedural = [];
    for (const { selector, action } of config.procedural) {
        try {
            // Plain CSS does not need to be re-evaluated on every change.
            if (selector.length === 1 && selector[0].type === 'css-selector') {
                if (!action) { hide([selector[0].arg]); continue; }
                if (action.type === 'style') { addRule(`${selector[0].arg}{${action.arg}}`); continue; }
            }
            // A leading filter operator, e.g. `:matches-path()`, starts from all elements.
            const findsNodes = ['css-selector', 'xpath'].includes(selector[0].type);
            procedural.push({
                steps: selector.map((op, i) => operators[op.type](op.arg, i === 0)),
                start: findsNodes ? () => [] : () => [...doc.querySelectorAll('*')],
                apply: action ? actions[action.type](action.arg) : hideNode,
            });
        } catch { }
    }
    const runProcedural = () => {
        for (const { steps, start, apply } of procedural) {
            try { new Set(steps.reduce((nodes, step) => step(nodes), start())).forEach(apply); } catch { }
        }
    };

    // --- Generic rules: ask the engine only about classes and ids the page really uses ---
    const seen = new Set();
    let classes = [], ids = [];
    const note = element => {
        const id = element.getAttribute('id');
        if (id && !seen.has('#' + id)) { seen.add('#' + id); ids.push(id); }
        for (const c of element.classList) {
            if (!seen.has('.' + c)) { seen.add('.' + c); classes.push(c); }
        }
    };
    const runGeneric = () => {
        if (!classes.length && !ids.length) return;
        const found = lookup(stringify(classes), stringify(ids));
        classes = []; ids = [];
        hide(parse(found));
    };

    let csp = config.csp;
    let scheduled = false;
    const observe = records => {
        if (csp && doc.head) {
            const meta = doc.createElement('meta');
            meta.httpEquiv = 'Content-Security-Policy';
            meta.content = csp;
            csp = null;
            doc.head.prepend(meta);
            meta.remove(); // The policy stays in force.
        }
        adopt();
        if (config.generic) {
            for (const r of records) {
                if (r.type === 'attributes') { note(r.target); continue; }
                for (const n of r.addedNodes) {
                    if (n.nodeType !== 1) continue;
                    note(n);
                    for (const e of n.querySelectorAll('[id],[class]')) note(e);
                }
            }
            // Mutation observers run before the next paint, so nothing flashes.
            runGeneric();
        }
        if (procedural.length && !scheduled) {
            scheduled = true;
            setTimeout(() => { scheduled = false; runProcedural(); }, 50);
        }
    };

    hide(config.hide);
    adopt();
    new MutationObserver(observe).observe(doc, {
        subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'id'],
    });
    if (doc.documentElement) observe([{ type: 'childList', addedNodes: [doc.documentElement] }]);
}
