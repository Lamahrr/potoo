# Eigene Änderungen an CEF/Chromium

Nur aktiv mit dem Schalter `--cef-views-tabbed`. Ohne ihn verhält sich CEF wie vorher.

- `cef-views-tabbed.patch`, gilt im Ordner `chromium/src/cef`. `chromium-views-tabbed.patch`, gilt im Ordner `chromium/src`, und zwar nach CEFs eigenen Patches.
- Wirkung: Eine Chrome-Ansicht (BrowserView im Chrome-Stil) in einem CEF-Views-Fenster bleibt ein normales Chrome-Fenster mit mehreren Tabs. Sie wird also nicht zu einem Popup mit nur einem Tab. Tab-Leiste, Toolbar, Adressleiste und Lesezeichenleiste sind ausgeblendet, und das Layout ist das schlichte Popup-Layout. Jeder weitere Tab bekommt einen eigenen CefBrowser mit dem Client des ersten Tabs, fasst aber die BrowserView und das Fenster nicht an. `CefBrowserHost::SetFocus(true)` macht einen Tab zum aktiven Tab. `CloseBrowser` schließt nur diesen Tab. Schließt man den ersten Tab, bleibt die Ansicht stehen.
- Neue Tabs anlegen: `execute_chrome_command(IDC_NEW_TAB = 34014)`. Erweiterungen (`chrome.tabs.create`) und Seiten öffnen ebenfalls Tabs in diesem Fenster.
- Popups: `window.open`, `target=_blank` und Popup-Fenster einer Seite werden Tabs in diesem Fenster (`use_default_browser_creation`, `AddWebContents`). `window.opener` bleibt erhalten, damit Anmelde-Popups funktionieren.
- Fokus: Laden und Navigieren holen sich nicht den Tastaturfokus (`kShowWindow`, `SetInitialFocus`), denn das entscheidet Potoo.
- Schlafende Tabs: `ExecuteChromeCommand(-20559)` (`cef::kPotooDiscardTab`) auf dem Host eines Tabs legt ihn schlafen wie `chrome.tabs.discard`. Mit `--enable-features=WebContentsDiscard` bleibt das WebContents (und damit der CefBrowser) erhalten; Chrome lädt den Tab neu, sobald er sichtbar wird. Verlauf und Tab bleiben, Erweiterungen sehen ihn mit `discarded: true`.
- Knopf einer Erweiterung: `Extensions.triggerAction` mit leerer `targetId` aus der DevTools-Sitzung eines Tabs (`CefBrowserHost::ExecuteDevToolsMethod`) drückt den Knopf der Erweiterung für diesen Tab, auch ohne Toolbar. Öffnet er eine Seitenleiste (`openPanelOnActionClick`), zeigt das Popup-Layout Chromes eigene Seitenleiste rechts neben der Seite. `chrome.sidePanel`, `tabs.query` und die Bindung an Tabs funktionieren dann wie in Chrome. Hat sie ein Popup, zeigt Chrome es unter der oberen rechten Ecke der Seite (`ExtensionPopup`, verankert am `top_container`), also unter Potoos Erweiterungsknöpfen.
- Wozu: Erweiterungen sehen und bedienen die Tabs nur, wenn sie echte Chrome-Tabs sind.
- Patches neu schreiben: `tools/cef-patches/erzeugen.sh` (auch die Kopie für den Flathub-Bau). `tools/cef-bauen.sh` und der Flathub-Bau wenden sie an.
- Bauen: Nach einer Änderung braucht `autoninja -C out/Release_GN_x64 libcef` in der Distrobox `cefbau` etwa 3 Minuten.
