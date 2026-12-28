// A made-up notes extension for the showcase clip: notes for the active tab, Enter adds one.
const DE = navigator.language.startsWith('de'), $ = id => document.getElementById(id);
$('head').textContent = DE ? 'Notizen zu diesem Tab' : 'Notes for this tab';
$('new').placeholder = DE ? 'Neue Notiz …' : 'New note …';
const add = (head, text) => { const n = document.createElement('div'), b = document.createElement('b'); n.className = 'note'; b.textContent = head; n.append(b, text); $('notes').append(n); };
const NOTES = DE ? { index: [['Wichtig', 'Orientieren sich an Sternen und Magnetfeld.']], nachts: [['Merken', 'Tarnung: Augen zu, aussehen wie ein Ast.'], ['Wichtig', 'Jagen Falter im Flug.']] }
    : { index: [['Important', 'They navigate by stars and magnetic field.']], nachts: [['Remember', 'Camouflage: eyes shut, look like a branch.'], ['Important', 'They catch moths in flight.']] };
const show = async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    $('page').textContent = tab?.title ?? ''; $('notes').replaceChildren();
    for (const [head, text] of NOTES[/nachts/.test(tab?.url) ? 'nachts' : 'index']) add(head, text);
};
chrome.tabs.onActivated.addListener(show); chrome.tabs.onUpdated.addListener((id, change) => { if (change.status === 'complete') show(); }); show();
$('new').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); add(DE ? 'Neu' : 'New', $('new').value); $('new').value = ''; } });
