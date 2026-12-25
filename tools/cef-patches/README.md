# Eigene Änderungen an CEF/Chromium

Nur aktiv mit dem Schalter `--cef-views-tabbed`. Ohne ihn verhält sich CEF wie vorher.

- `cef-views-tabbed.patch`, gilt im Ordner `chromium/src/cef`. `chromium-views-tabbed.patch`, gilt im Ordner `chromium/src`, und zwar nach CEFs eigenen Patches.
- Wirkung: Eine Chrome-Ansicht (BrowserView im Chrome-Stil) in einem CEF-Views-Fenster bleibt ein normales Chrome-Fenster mit mehreren Tabs. Sie wird also nicht zu einem Popup mit nur einem Tab. Tab-Leiste, Toolbar, Adressleiste und Lesezeichenleiste sind ausgeblendet, und das Layout ist das schlichte Popup-Layout. Jeder weitere Tab bekommt einen eigenen CefBrowser mit dem Client des ersten Tabs, fasst aber die BrowserView und das Fenster nicht an. `CefBrowserHost::SetFocus(true)` macht einen Tab zum aktiven Tab. `CloseBrowser` schließt nur diesen Tab. Schließt man den ersten Tab, bleibt die Ansicht stehen.
- Neue Tabs anlegen: `execute_chrome_command(IDC_NEW_TAB = 34014)`. Erweiterungen (`chrome.tabs.create`) und Seiten öffnen ebenfalls Tabs in diesem Fenster.
- Wozu: Erweiterungen sehen und bedienen die Tabs nur, wenn sie echte Chrome-Tabs sind.
- Bauen: Nach einer Änderung braucht `autoninja -C out/Release_GN_x64 libcef` in der Distrobox `cefbau` etwa 3 Minuten.
