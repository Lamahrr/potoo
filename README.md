# Potoo

*Blends in. Blocks ads.*

A Chromium browser for Linux with a built-in ad blocker and a night bird that eats the ads. Tabs on the left, no fixed address bar, English and German.

![A site without ads, the sidebar counts what was blocked](flatpak/screenshots/schild-en.png)

- **Ad blocking:** Brave's `adblock-rust` with 33 filter lists, plus uBlock Origin's scriptlets
- **Search box** that floats above the page and suggests open tabs, bookmarks and history. What you type stays on your computer until you press Enter
- **Chrome extensions** from the Web Store, with their popups and side panels
- **Tabs that sleep** when you don't look at them and give their memory back
- **Passwords** stored encrypted on your computer, importable from Brave and Chrome
- No account, no crypto, no telemetry

## Build

Potoo is written in Rust on top of [CEF](https://bitbucket.org/chromiumembedded/cef). With Rust and a C++ toolchain installed:

```sh
tools/build.sh          # downloads CEF on the first run, puts the program into dist/
dist/potoo-browser
```

The ready-made CEF plays no H.264 and lacks Potoo's patches (`tools/cef-patches`), which extensions need to see the tabs. `tools/cef-bauen.sh` builds one with both; that takes hours and a lot of disk space. `tools/flatpak.sh` makes a Flatpak.

Structure, commands and pitfalls are in [DEVELOPMENT.md](DEVELOPMENT.md).

## Deutsch

Potoo ist ein Chromium-Browser für Linux mit eingebautem Werbeblocker und einem Nachtvogel (Tagschläfer), der die Werbung frisst. Die Oberfläche richtet sich nach der Sprache deines Systems. Aufbau, Tests und Befehle stehen auf Englisch in [DEVELOPMENT.md](DEVELOPMENT.md).

## Licence

GPL-3.0-or-later, see [LICENSE](LICENSE). A project by Lamahr.
