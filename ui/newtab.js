const $ = id => document.getElementById(id);

const tick = () => {
    const now = new Date();
    $('clock').textContent = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    setTimeout(tick, 60_000 - (now % 60_000));
};
tick();

chrome.topSites.get().then(sites => {
    for (const { url, title } of sites.filter(s => s.url.startsWith('http') && !/^https:\/\/chrome(webstore)?\.google\.com\//.test(s.url)).slice(0, 6)) {
        const link = document.createElement('a');
        link.href = url;
        link.title = title;
        link.textContent = new URL(url).hostname.replace(/^www\./, '');
        $('sites').append(link);
    }
});

chrome.runtime.sendNativeMessage('potoo', { action: 'state' }).then(({ total }) => {
    if (total) $('blocked').textContent = `${total.toLocaleString('de-DE')} Anfragen in dieser Sitzung blockiert`;
}, () => { });
