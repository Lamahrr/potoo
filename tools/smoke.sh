#!/bin/bash
# Checks the blocker against the real filter lists. Usage: tools/smoke.sh [data dir]
cd "$(dirname "$0")/.." || exit 1
dir=${1:-target/smoke}; bin=./target/release/shields
mkdir -p "$dir"; time $bin update "$dir" || exit 1
check() { printf '%-8s %s\n' "$1" "$2 [$4] => $($bin check "$dir" "$2" "$3" "$4" | cut -c1-90 | tr '\n' ' ')"; }
page() {
    $bin page "$dir" "$1" > "$dir/$2.js"
    node --check "$dir/$2.js" && echo "syntax ok: $1 ($(wc -c < "$dir/$2.js") bytes)"
}
N=https://www.spiegel.de/
{
check BLOCK https://securepubads.g.doubleclick.net/tag/js/gpt.js $N script &
check BLOCK https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js $N script &
check BLOCK https://www.google-analytics.com/analytics.js $N script &
check BLOCK https://www.googletagmanager.com/gtm.js?id=GTM-X $N script &
check BLOCK https://connect.facebook.net/en_US/fbevents.js $N script &
check BLOCK https://static.criteo.net/js/ld/ld.js $N script &
check BLOCK https://cdn.taboola.com/libtrc/x/loader.js $N script &
check BLOCK https://script.ioam.de/iam.js $N script &
check BLOCK https://static.hotjar.com/c/hotjar-1.js $N script &
check BLOCK https://bat.bing.com/bat.js $N script &
check ALLOW https://www.youtube.com/s/player/x/base.js https://www.youtube.com/ script &
check ALLOW https://code.jquery.com/jquery-3.7.1.min.js $N script &
check ALLOW https://upload.wikimedia.org/a.png https://de.wikipedia.org/ image &
check ALLOW https://github.githubassets.com/assets/app.js https://github.com/ script &
check REWRITE 'https://shop.test/?id=1&utm_source=x&fbclid=y' https://shop.test/ main_frame &
page https://www.youtube.com/watch?v=x youtube &
page https://www.spiegel.de/ spiegel &
page https://www.twitch.tv/ twitch &
page https://example.com/ example &
wait; } | sort
