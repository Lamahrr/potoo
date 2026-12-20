// Finds sign-in forms and fills them. Runs in every page before its own scripts; `tell` goes to
// logins.rs. A password only ever arrives here after the user has agreed to it in the header.
(tell => {
    const put = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const roots = new Set([document]);   // Also the shadow roots seen so far
    const secrets = new WeakSet();       // Stay password fields when the page shows them as text
    let last = null, lastField = null, timer = 0;

    const hint = field => (field.autocomplete || '').toLowerCase();
    const usable = field => !field.disabled && !field.readOnly && field.getClientRects().length > 0 && getComputedStyle(field).visibility !== 'hidden';
    const isCode = field => /one-time-code|cc-/.test(hint(field)) || (field.maxLength > 0 && field.maxLength <= 8 && /numeric|tel/.test(field.inputMode));
    const NAME = /^(identifier(id)?|login(fmt|[-_]?(id|name|field|email|username))?|user([-_]?(id|name))?|username[-_]?(field|input)|session.*(login|key|username).*|ap_email(_login)?|account[-_]?name|email[-_]?or[-_]?username)$/i;

    // Shadow roots are only searched where signing in is likely: on large pages this takes a while.
    function open(root) {
        for (const element of root.querySelectorAll('*')) {
            if (element.shadowRoot && !roots.has(element.shadowRoot)) { roots.add(element.shadowRoot); watch(element.shadowRoot); open(element.shadowRoot); }
        }
    }
    function look() {
        if (/log-?in|sign-?(in|up)|auth|account|anmeld|regist/i.test(location.href)) open(document);
        const fields = [];
        for (const root of roots) if (root === document || root.host.isConnected) fields.push(...root.querySelectorAll('input'));
        for (const field of fields) if (field.type === 'password') secrets.add(field);
        const words = fields.filter(field => secrets.has(field) && !isCode(field) && usable(field));
        const names = fields.filter(field => !secrets.has(field) && /^(text|email|tel)$/.test(field.type) && !isCode(field) && usable(field));
        const named = names.find(field => /username|webauthn/.test(hint(field))) ?? names.find(field => NAME.test(field.name) || NAME.test(field.id));
        if (!words.length) return { kind: named ? 'user' : 'none', user: named, words, fresh: [] };
        // Two or more: the last ones are for a new password, entered twice.
        const marked = words.filter(field => hint(field).includes('new-password'));
        const fresh = marked.length ? marked : words.length > 1 ? words.slice(words.length > 2 ? 1 : 0) : [];
        const before = names.filter(field => field.compareDocumentPosition(words[0]) & Node.DOCUMENT_POSITION_FOLLOWING || field.getRootNode() !== words[0].getRootNode());
        const own = before.filter(field => field.form === words[0].form);
        const near = own.length ? own : before;
        const user = near.find(field => /username/.test(hint(field))) ?? near.findLast(field => field.type === 'email' || NAME.test(field.name)) ?? near.at(-1);
        return { kind: fresh.length ? 'new' : 'login', user, words, fresh };
    }
    function report() {
        timer = 0;
        const { kind, words, user } = look(), field = words[0] ?? (kind === 'user' ? user : null);
        if (kind === last && field === lastField) return;
        last = kind; lastField = field;
        tell(kind, '', '');
    }
    const soon = (ms = 300) => { if (!timer) timer = setTimeout(report, ms); };
    const watch = root => new MutationObserver(() => soon()).observe(root, { childList: true, subtree: true });
    watch(document);

    // Before the page clears or hides its form
    function sent() {
        const { user, words, fresh } = look();
        const word = (fresh.length ? fresh.at(-1) : words[0])?.value ?? '', name = user?.value.trim() ?? '';
        if (word || name) tell('sent', name, word);
        setTimeout(report, 400); setTimeout(report, 1500);
    }
    const on = (name, run) => addEventListener(name, run, { capture: true, passive: true });
    on('submit', sent);
    on('keydown', event => { if (event.key === 'Enter' && event.composedPath()[0] instanceof HTMLInputElement) sent(); });
    on('click', event => { if (event.composedPath().some(element => element.matches?.('button, [role=button], [type=submit], [type=image], a'))) sent(); });
    on('focusin', event => {
        const field = event.composedPath()[0], root = field?.getRootNode?.();
        if (!(field instanceof HTMLInputElement)) return;
        if (!roots.has(root)) { roots.add(root); watch(root); }
        soon(0);
    });
    addEventListener('DOMContentLoaded', report);
    addEventListener('load', () => { report(); setTimeout(report, 1000); });

    function enter(field, text) {
        field.focus();
        put.call(field, text);
        field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText', data: text }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return (user, word, fresh) => {
        const form = look();
        if (form.user && user) enter(form.user, user);
        const old = form.words.filter(field => !form.fresh.includes(field));
        for (const field of fresh ? form.fresh : old.length ? old.slice(0, 1) : form.words.slice(0, 1)) enter(field, word);
    };
})
