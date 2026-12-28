// The language of the interface: German where the system speaks it, English everywhere else.
// T('Deutsch', 'English') picks one. Loaded first, after the page itself.
'use strict';
const EN = !navigator.language.startsWith('de');
const T = (de, en) => EN ? en : de;
const LOCALE = EN ? 'en-US' : 'de-DE';

// The fixed texts of index.html.
if (EN) {
    document.documentElement.lang = 'en';
    const words = {
        'Zurück': 'Back', 'Vorwärts': 'Forward', 'Neu laden': 'Reload', 'Lesezeichen': 'Bookmarks', 'Lesezeichen setzen (Strg+D)': 'Bookmark this page (Ctrl+D)',
        'Mini-Fenster': 'Mini window', 'Suchen oder Adresse eingeben (Strg+L)': 'Search or enter address (Ctrl+L)', 'Auf der Seite suchen': 'Find on page',
        'Vorheriger Treffer': 'Previous match', 'Vorheriger Treffer (Umschalt+Enter)': 'Previous match (Shift+Enter)', 'Nächster Treffer': 'Next match',
        'Nächster Treffer (Enter)': 'Next match (Enter)', 'Suche beenden': 'End search', 'Suche beenden (Esc)': 'End search (Esc)', 'Konto': 'Account',
        'Ablehnen': 'Deny', 'Erlauben': 'Allow', 'Jetzt nicht': 'Not now', 'Minimieren': 'Minimize', 'Maximieren': 'Maximize', 'Schließen': 'Close',
        'Neuer Tab': 'New tab', 'Weiterladen': 'Keep downloading', 'Trotzdem beenden': 'Quit anyway', 'Download-Ordner öffnen': 'Open the downloads folder',
        'Lesezeichen (Strg+Umschalt+O) und Verlauf (Strg+H)': 'Bookmarks (Ctrl+Shift+O) and history (Ctrl+H)', 'Bibliothek': 'Library',
        'Einstellungen (Strg+Komma)': 'Settings (Ctrl+Comma)', 'Einstellungen': 'Settings', 'Duplizieren': 'Duplicate', 'Adresse kopieren': 'Copy address',
        'Kein Internet': 'No internet',
        'Fang Falter, bis das Netz wieder da ist. Die Seite lädt dann von selbst.': 'Catch moths until the net is back. The page then loads by itself.',
        'Suchen oder Adresse eingeben': 'Search or enter address', 'Meistbesucht': 'Most visited', 'Getarnt unterwegs': 'Out in disguise',
        'Potoo merkt sich hier nichts: kein Verlauf, und die Cookies sind weg, sobald du den letzten privaten Tab schließt. Websites und dein Netzwerk sehen dich trotzdem.':
            'Potoo keeps nothing here: no history, and the cookies are gone once you close the last private tab. Websites and your network still see you.',
        'Verlauf': 'History', 'Passwörter': 'Passwords', 'Erweiterungen': 'Extensions', 'Durchsuchen': 'Search', 'Schließen (Esc)': 'Close (Esc)',
        'Aus anderem Browser': 'From another browser', 'Aus CSV-Datei': 'From CSV file', 'Sperren': 'Lock', 'Neu': 'New',
        'Erweiterungen suchen': 'Find extensions', 'Verlauf löschen': 'Clear history',
        'Willkommen bei Potoo': 'Welcome to Potoo', 'Der Werbeblocker läuft schon. Wenn du magst, noch schnell:': 'The ad blocker is already on. If you like, two quick things:',
        'Als Standardbrowser festlegen': 'Make Potoo the default browser', 'Los geht’s': 'Let’s go', 'Alles Weitere steckt hinter': 'Everything else is behind',
        'oben. Die Einstellungen sind unten in der Leiste.': 'at the top. The settings are at the bottom of the sidebar.',
        'geschlossen': 'closed', 'Wiederherstellen': 'Restore',
        'Mehr': 'More', 'Privater Tab': 'Private tab',
        'Zuletzt geschlossen': 'Recently closed', 'Störendes ausblenden': 'Hide distractions',
        'Drucken': 'Print', 'Vollbild': 'Full screen', 'Verkleinern': 'Zoom out', 'Vergrößern': 'Zoom in',
        'Verkleinern (Strg+−)': 'Zoom out (Ctrl+−)', 'Vergrößern (Strg++)': 'Zoom in (Ctrl++)', 'Zurücksetzen (Strg+0)': 'Reset (Ctrl+0)',
        'Strg+Umschalt+N': 'Ctrl+Shift+N', 'Strg+Umschalt+T': 'Ctrl+Shift+T', 'Strg+F': 'Ctrl+F', 'Strg+P': 'Ctrl+P',
    };
    for (const element of document.querySelectorAll('body *')) {
        for (const name of ['title', 'placeholder', 'aria-label']) {
            const value = element.getAttribute(name);
            if (value in words) element.setAttribute(name, words[value]);
        }
        for (const node of element.childNodes) {
            const text = node.nodeType === Node.TEXT_NODE && node.textContent.trim();
            if (text in words) node.textContent = node.textContent.replace(text, words[text]);
        }
    }
}
