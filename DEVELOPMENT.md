# Working on Potoo

Chromium (CEF, Chrome style) + Rust + Brave's `adblock-rust` + uBlock Origin's scriptlets.

## Layout

| Where | What |
|---|---|
| `shields/` | The blocker: loads the lists, checks requests, cosmetic filters, CNAME. Runs without Chromium |
| `browser/src/` | The browser itself. `shell.rs` holds windows and tabs, `pages.rs` talks to the pages, `state.rs` keeps the data folder |
| `browser/shell/` | The interface (HTML, CSS, JS) and the bird |
- The bird's homes are drawn in `homes.js`: a landscape in three layers (`far`, `mid`, `near`) and a stand the search box rests on. The colours come from `shell.css`. A new one needs an entry in `draw`, `stands`, `names`, `VIEWS` (`shell.js`) and `HOMES` (`settings.rs`).
| `tools/cef-patches/` | Potoo's changes to CEF and Chromium, with a README (German) |
| `flatpak/` | The Flatpak, and in `flatpak/flathub/` the build from source |
| `tools/video/`, `tools/messen/` | Recording clips, measuring memory and start |

## Build

With Rust and a C++ toolchain installed:

```sh
tools/build.sh          # downloads CEF on the first run, puts the program into dist/
dist/potoo-browser
```

The ready-made CEF plays no H.264 and lacks Potoo's patches (`tools/cef-patches`), which extensions need to see the tabs. `tools/cef-bauen.sh` builds one with both; that takes hours and a lot of disk space. `tools/flatpak.sh` makes a Flatpak.

## Commands

| Command | What it does |
|---|---|
| `tools/build.sh` | Builds and packs into `dist/`. `POTOO_CEF` picks another CEF, `POTOO_DIST` another folder |
| `tools/test-neu.sh [group …]` | Tests in the real browser on an invisible screen: `fenster fragen suche bibliothek komfort vogel anmelden seiten englisch erweiterungen suchfilter suchfilter-en suchfilter-ddg` |
| `tools/smoke.sh` | Checks the blocker against the real lists |
| `cargo run --release -p potoo-shields --example speed -- target/smoke` | Measures how long the blocker takes per request (after `tools/smoke.sh`) |
| `tools/test-browser.sh [off]` | Checks blocking in the real browser, `off` as the counter-check |
| `tools/cef-bauen.sh [version]` | Builds CEF with the patches (hours) |
| `tools/update.sh` | Builds against a newer Chromium and tests it, the result goes to `dist-next/` |
| `tools/sicherheit.py` | Shows how far the Chromium inside is behind Chrome |
| `tools/sicherheit.py` | How far Potoo's Chromium is behind Chrome, and what to build next |
| `tools/auto-update.sh` | Finds, builds, tests and installs a new Chromium by itself (for a daily timer) |
| `tools/cef-patches/pruefen.py 160.1.0` | Do the patches fit that CEF? Builds nothing |
| `tools/flatpak-test.sh` | Plays H.264 and AAC, tries the search filter in the installed Flatpak and checks the sandbox |
| `tools/flatpak.sh` | Makes a Flatpak from `dist/` |
| `tools/version.sh` | Lists, saves and restores versions |

The Rust tests need the CEF folder: `CEF_PATH=$(cat .cef-path) cargo test -p potoo-browser`.

Text in the interface always comes in both languages: `T('de', 'en')` in JS, `state::tr(de, en)` in Rust. The test group `englisch` reports leftover German.

`libffmpeg.so` from a CEF with H.264 must not be passed on. The Flatpak contains a free one that uses the decoders of the Flatpak runtime (`codecs/`).

**On GitHub:** Actions > Build (`.github/workflows/build.yml`) takes the CEF named in `tools/github/engine` from
[potoo-engine](https://github.com/Lamahrr/potoo-engine), builds Potoo and the Flatpak and runs all tests, in about 16 minutes.
The Flatpak is kept with the run for 14 days. There is no graphics card, so crashes of a driver do not show up.

**Security updates without anybody's help:** potoo-engine builds every new CEF. `update.yml` looks for it every six hours,
raises the number (`tools/neue-version.py`), builds, runs all tests and only then commits, tags and puts `potoo.flatpak` into
the release (`tools/github/release.sh`). The repository potoo-updates takes it from there, signs it and puts it online. After
two failures it waits for a change on main. So `git pull` before you start working. For a version of your own:
`tools/version.sh save` (with `halten` it is built and tested, but not sent out).

## How it works

- In a Flatpak, Potoo asks the Flatpak portal for updates and has them installed while it runs (`flatpak.rs`). `tools/flatpak-repo.sh` makes the
  signed repository they come from. Updates that want new permissions are refused by the portal, so a new `finish-args` line needs the user.
- To try updates, start everything with `env -i` **before** `dbus-run-session` (own HOME, DISPLAY and XDG_RUNTIME_DIR). Otherwise the services of
  the test bus open their dialogs on the real screen, write into the real permissions and unmount `/run/user/…/doc` when they end.
- Normal tabs are real Chrome tabs in one Chrome view (patch, `--cef-views-tabbed`), so extensions see them. Private tabs are Alloy views.
- Chromium's own keyboard commands are off. Potoo handles the keys and decides what has the focus.
- Sleeping tabs use Chrome's own discarding: the page goes, the tab stays.
- Only Potoo's own window may send commands to the interface. The check is on the browser, not on the address.
- What goes into the interface is passed as JSON and set as `textContent`.
- For passwords the origin comes from the frame's real address. Potoo fills in only after a click and never carries a password from https to http.
- The search filter hides hits on the page that has already arrived and asks nobody. `browser/src/search/engines.json` holds the selectors, `filter.js` works in the page, `search.rs` keeps the list in `search-filter.json`. The page process answers block or not per host, so the list never gets into the page. When a selector no longer fits, nothing happens.
- `shields::lists::FIXES` holds Potoo's corrections to the lists. Raise `FIXES_VERSION` after a change. `POTOO_DEBUG=1` prints every blocked address.

## Pitfalls

**CEF and cef-rs**
- The profile path has to be resolved. With a symlink in it (`/home` on some systems) Chromium keeps everything in memory only.
- `set_preference` needs a non-empty error string, otherwise nothing happens. Never write a preference that does not exist on Linux: Chromium quits.
- `clear_http_cache(None)` crashes the browser. Always pass a callback.
- CEF fetches the `BrowserProcessHandler` anew each time, so keep nothing in it.
- `can_download` returns 0 (forbidden) by default. `do_close` has to return 1 for tabs, otherwise `window.close()` closes the browser.
- Texts in output structures (`linux_window_properties`) get lost, and `ResourceBundleHandler` cannot deliver images.
- Printing without size and resolution in `on_print_settings` reports a missing printer.
- `find` only counts on the first call. The next step selects a match.
- `on_context_created` also comes for the world of each extension in a page. Compare with `frame.v8_context()`, or our scripts run twice.
- `execute_function` fails as a whole when one argument is `None`.

**Views and tabs**
- Never hold the lock on `SHELL` while changing CEF views.
- Never place tabs with `set_bounds`. Their place is a rule in `arrange`.
- The Chrome view has to be the first one in the window, and its first tab (`ANCHOR`) always stays.
- Downloads report progress only while their tab lives, so closed tabs stay hidden until they are done (`leaving`).
- `document.visibilityState` says "visible" for new tabs even when their view is hidden.
- No window of Chromium's own may ever be seen. `look_for_strays` finds tabs that sit in one by its address bar
  (`IDC_FOCUS_LOCATION` is off in our window) and brings them back. `window_handle` does not help, it goes on naming our window.
- `IDC_NEW_TAB` opens its tab in the normal window used last, which may be one of Chromium's own (`AskAgain`).
- After the last private tab closes, the window misses colour changes: call `theme_changed`.

**Websites**
- Google hides where a hit leads (`/goto?url=…`). Only the shown address (`cite`) tells.
- FedCM ("Sign in with Google" by the browser) crashes in Alloy tabs and is off.
- uBlock's exceptions for CNAMEs apply to the bare host, hence `Shields::check_alias`.
- The sandbox of the graphics process forbids `mremap` and ends the process for it. Chrome never notices, it has its own
  allocator. CEF uses glibc's, which makes large blocks longer that way, so the graphics process gets none (`tame_malloc`).
  It looked like a bug of the NVIDIA driver. Seen with a WebGL game on itch.io: crashed on every start, then 0 of 6.
  Costs about 20 MB on a normal page and 190 MB in that game. Allowing `mremap` in CEF's sandbox would save them.
  To find such a case: "seccomp-bpf failure in syscall" in the program's output.
- WebGPU is off with an NVIDIA card (`app.rs`): `vkCreateGraphicsPipelines` crashes in driver 620.85.02, called from Dawn's
  `CreatePipelineAsync`. Chromium then turns off WebGL too. Seen with the game Eat the Earth, 3 of 3 starts; off, 0 of 3.
  Not checked again since the `mremap` fix; the cause may be the same.
  Inside the Flatpak only `/proc/driver/nvidia/version` is visible, not `/sys/module/nvidia`.
- Picture in picture needs a click in the page. The button passes one on through DevTools (`pages::open_mini`).

**Tests**
- The lists exclude `localhost` from hiding and block `127.0.0.1` in frames, so tests use `potoo-test.example`.
- Chromium deletes extension folders it does not know at the next start. Use a new profile each time.

## Limits

- The ready-made CEF plays no H.264 or AAC. Netflix needs Widevine, which Potoo does not have.
- Security fixes from Chrome arrive once there is a CEF for them and Potoo has been built again.
