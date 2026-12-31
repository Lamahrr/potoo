<div align="center">

<img src="tools/potoo-ganz.svg" width="112" alt="">

# Potoo

### The browser that eats ads.

Potoo is a Chromium browser for Linux with a built-in ad blocker.<br>And a night bird that gobbles up whatever the blocker catches.

<a href="https://lamahrr.github.io/potoo-updates/potoo.flatpakref"><img src=".github/readme/install-en.svg" height="52" alt="Install for Linux"></a>

Free · No account · No crypto · No telemetry

[Website](https://lamahrr.github.io/potoo/) · [What’s new](https://github.com/Lamahrr/potoo/releases) · [Deutsch](README.de.md)

<img src=".github/readme/start-en.webp" width="860" alt="Potoo’s start page at night: the bird sits on the search box, on top of a lighthouse">

</div>

## The same page, with and without Potoo

No extension to install, nothing to set up. Banners, pop-ups and trackers are gone from the first page on, and YouTube ads are on the menu too. Something still in your way? Right click, “Hide something”, and it stays gone.

<div align="center"><img src=".github/readme/ads-en.webp" width="860" alt="A news site full of banners. Then the blocker is switched on and only the article is left"></div>

## What you get

- **Your Chrome extensions.** They come straight from the Chrome Web Store, side panels included.
- **Room for the page.** Tabs sit on the left and fold away. The address bar shows up when you press Ctrl+L.
- **Private typing.** Suggestions come from your own tabs, bookmarks and history. Nothing goes online until you press Enter.
- **Tabs that nap.** The ones you don’t look at fall asleep and give their memory back.
- **Your passwords.** Stored encrypted on your computer. Potoo can take them over from Brave and Chrome.
- **Cleaner search results.** Block sites you never want to see again on Google and DuckDuckGo.

## Meet the bird

<img src=".github/readme/hunt.webp" width="400" align="right" alt="Banners fly up to the bird in the corner, and it snaps them out of the air">

A potoo is a real bird. By day it pretends to be a branch, at night it catches insects with its huge mouth. This one catches ads.

It watches your mouse, lives by your clock and has opinions about cats and pizza. It can also move house: woods, city, mountains, radio masts, village, lighthouse, desert or farm, or somewhere new every day.

Prefer it calm? Turn off “Antics” in the settings.

<br clear="both">

<div align="center"><img src=".github/readme/homes.webp" width="860" alt="The bird’s eight homes: woods, city, mountains, radio masts, village, lighthouse, desert and farm"></div>

## Install

Click the button at the top and open the file with your software centre (Discover, GNOME Software). Or in a terminal:

```sh
flatpak install --user https://lamahrr.github.io/potoo-updates/potoo.flatpakref
```

You need [Flatpak](https://flatpak.org/setup/) and a 64-bit Intel or AMD computer. New versions arrive by themselves.

## Good to know

Potoo is for Linux only and does not sync between devices. Netflix does not work, because it needs a copy protection that Potoo does not have.

Something broken? [Tell me about it](https://github.com/Lamahrr/potoo/issues). Do you like the bird? [Buy it a snack](https://buymeacoffee.com/lamahr).

## For nerds

Rust on top of [CEF](https://bitbucket.org/chromiumembedded/cef), with Brave’s `adblock-rust`, 33 filter lists and uBlock Origin’s scriptlets. How to build it, how it works and where the traps are: [DEVELOPMENT.md](DEVELOPMENT.md).

<sub>GPL-3.0-or-later, see <a href="LICENSE">LICENSE</a>. A project by Lamahr.</sub>
