const $ = id => document.getElementById(id);
const call = (action, params = {}) => chrome.runtime.sendNativeMessage('potoo', { action, ...params });

(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const { site, off, blocked } = await call('state', { url: tab.url ?? '' });
    const show = on => {
        $('toggle').checked = on;
        $('status').textContent = !site ? 'Auf dieser Seite nicht nötig'
            : on ? `${blocked.toLocaleString('de-DE')} blockiert` : 'Blocker ist hier aus';
    };
    $('site').textContent = site || 'Potoo';
    $('toggle').disabled = !site;
    show(!!site && !off);

    $('toggle').addEventListener('change', async () => {
        await call('toggle', { url: tab.url });
        await chrome.tabs.reload(tab.id, { bypassCache: true });
        window.close();
    });
    $('update').addEventListener('click', async () => {
        $('update').disabled = true;
        $('update').textContent = 'Wird aktualisiert …';
        const { ok } = await call('update');
        $('update').textContent = ok ? 'Filterlisten sind aktuell' : 'Aktualisieren fehlgeschlagen';
    });
})();
