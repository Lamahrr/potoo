<div align="center">

<img src="tools/potoo-ganz.svg" width="112" alt="">

# Potoo

### Der Browser, der Werbung frisst.

Potoo ist ein Chromium-Browser für Linux mit eingebautem Werbeblocker.<br>Und mit einem Nachtvogel, der alles verputzt, was der Blocker fängt.

<a href="https://lamahrr.github.io/potoo-updates/potoo.flatpakref"><img src=".github/readme/install-de.svg" height="52" alt="Für Linux installieren"></a>

Kostenlos · Kein Konto · Keine Krypto · Keine Telemetrie

[Webseite](https://lamahrr.github.io/potoo/) · [Neuigkeiten](https://github.com/Lamahrr/potoo/releases) · [English](README.md)

<img src=".github/readme/start-de.webp" width="860" alt="Potoos Startseite bei Nacht: Der Vogel sitzt auf dem Suchfeld, oben auf einem Leuchtturm">

</div>

## Dieselbe Seite, ohne und mit Potoo

Du musst keine Erweiterung installieren und nichts einstellen. Banner, Pop-ups und Tracker sind ab der ersten Seite weg, und YouTube-Werbung steht auch auf der Speisekarte. Stört noch etwas? Rechtsklick, »Etwas ausblenden«, und es kommt nicht wieder.

<div align="center"><img src=".github/readme/ads-de.webp" width="860" alt="Eine Nachrichtenseite voller Banner. Dann geht der Blocker an, und nur der Artikel bleibt übrig"></div>

## Was drin ist

- **Deine Chrome-Erweiterungen.** Sie kommen direkt aus dem Chrome Web Store, auch die mit Seitenleiste.
- **Platz für die Seite.** Die Tabs stehen links und klappen weg. Die Adressleiste kommt, wenn du Strg+L drückst.
- **Tippen ohne Zuschauer.** Vorschläge kommen aus deinen Tabs, Lesezeichen und deinem Verlauf. Erst mit Enter geht etwas ins Netz.
- **Tabs, die schlafen.** Was du nicht ansiehst, legt sich hin und gibt den Speicher frei.
- **Deine Passwörter.** Sie liegen verschlüsselt auf deinem Rechner. Aus Brave und Chrome kann Potoo sie übernehmen.
- **Aufgeräumte Suche.** Seiten, die du nie wieder sehen willst, sperrst du bei Google und DuckDuckGo.

## Der Vogel

<img src=".github/readme/hunt.webp" width="400" align="right" alt="Banner fliegen zum Vogel in der Ecke, und er schnappt sie aus der Luft">

Den Potoo gibt es wirklich, auf Deutsch heißt er Tagschläfer. Tagsüber tut er so, als wäre er ein Ast, nachts fängt er mit seinem riesigen Maul Insekten. Dieser hier fängt Werbung.

Er schaut deiner Maus nach, lebt nach deiner Uhr und hat eine Meinung zu Katzen und Pizza. Umziehen kann er auch: Wald, Stadt, Berge, Funkmasten, Dorf, Leuchtturm, Wüste oder Bauernhof, oder jeden Tag woandershin.

Du magst es ruhiger? Schalte in den Einstellungen »Faxen machen« aus.

<br clear="both">

<div align="center"><img src=".github/readme/homes.webp" width="860" alt="Die acht Zuhause des Vogels: Wald, Stadt, Berge, Funkmasten, Dorf, Leuchtturm, Wüste und Bauernhof"></div>

## Installieren

Klick oben auf den Knopf und öffne die Datei mit deiner Softwareverwaltung (Discover, GNOME Software). Oder im Terminal:

```sh
flatpak install --user https://lamahrr.github.io/potoo-updates/potoo.flatpakref
```

Du brauchst [Flatpak](https://flatpak.org/setup/) und einen 64-Bit-Rechner mit Intel oder AMD. Neue Versionen kommen von allein.

## Gut zu wissen

Potoo gibt es nur für Linux und ohne Abgleich zwischen Geräten. Netflix läuft nicht, denn es braucht einen Kopierschutz, den Potoo nicht hat.

Etwas ist kaputt? [Sag mir Bescheid](https://github.com/Lamahrr/potoo/issues). Du magst den Vogel? [Spendier ihm einen Snack](https://buymeacoffee.com/lamahr).

## Für Nerds

Rust auf [CEF](https://bitbucket.org/chromiumembedded/cef), dazu Braves `adblock-rust`, 33 Filterlisten und die Skripte von uBlock Origin. Wie man Potoo baut, wie es funktioniert und wo die Fallen sind, steht auf Englisch in [DEVELOPMENT.md](DEVELOPMENT.md).

<sub>GPL-3.0-or-later, siehe <a href="LICENSE">LICENSE</a>. Ein Projekt von Lamahr.</sub>
