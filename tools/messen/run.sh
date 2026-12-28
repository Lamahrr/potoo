#!/bin/bash
# Needs Xvfb on :150 (start.sh: :151 and a page on 127.0.0.1:9584), see STATUS.md "Speicher und Start".
# run.sh <potoo|potoo-ohne|brave> <round>: starts on Xvfb :150 with a throwaway profile, opens the sites, waits, sums PSS.
J=$(dirname "$0"); OUT=$J/../../target/messen; mkdir -p $OUT; kind=$1; round=$2; P=/tmp/potoo-bench-$kind; port=9590
SITES="https://www.wetteronline.de/ https://www.chip.de/ https://www.merriam-webster.com/dictionary/nightjar https://www.xe.com/currencyconverter/ https://www.timeanddate.com/worldclock/ https://minecraft.fandom.com/wiki/Minecraft_Wiki https://stackoverflow.com/questions/11227809 https://www.youtube.com/ https://www.computerbild.de/ https://www.dictionary.com/browse/owl"
curl -s -m 1 -o /dev/null http://127.0.0.1:$port/json/version && { echo "Port $port belegt"; exit 1; }
rm -rf $P; mkdir -p $P
start=$(date +%s.%N)
case $kind in
potoo|potoo-ohne)
    mkdir -p $P/potoo-browser-neu/shields; cp -r ~/Projekte/violet-browser/target/smoke/engine.dat ~/Projekte/violet-browser/target/smoke/lists $P/potoo-browser-neu/shields/; touch $P/potoo-browser-neu/welcomed
    [ $kind = potoo-ohne ] && for s in $SITES; do h=${s#https://}; h=${h%%/*}; echo ${h#www.}; done > $P/potoo-browser-neu/shields-off.txt
    (cd ~/Projekte/violet-browser && setsid env -u WAYLAND_DISPLAY ${TUNE:+GLIBC_TUNABLES=$TUNE} DISPLAY=:150 XDG_DATA_HOME=$P XDG_CONFIG_HOME=$P/cfg XDG_CACHE_HOME=$P/cache LANG=de_DE.UTF-8 ./${DIST:-dist}/potoo-browser --neu --ozone-platform=x11 --remote-debugging-port=$port > $OUT/$kind.log 2>&1 < /dev/null &)
    how=potoo; marker="XDG_DATA_HOME=$P";;
brave)
    (setsid env -u WAYLAND_DISPLAY DISPLAY=:150 flatpak run com.brave.Browser --user-data-dir=$P --remote-debugging-port=$port --no-first-run --ozone-platform=x11 about:blank > $OUT/$kind.log 2>&1 < /dev/null &)
    how=cdp;;
esac
for i in $(seq 600); do curl -s -o /dev/null http://127.0.0.1:$port/json/version && break; sleep 0.05; done
ready=$(date +%s.%N)
[ $how = potoo ] && for i in $(seq 600); do curl -s http://127.0.0.1:$port/json/list | grep -q 'potoo://shell/' && break; sleep 0.05; done
loaded=$(distrobox enter browserdev -- node $(realpath $J)/open.mjs $port $how $SITES)
sleep 30
[ -n "$DETAIL" ] && distrobox enter browserdev -- node $(realpath $J)/types.mjs $port > $OUT/types.json; [ -n "$DETAIL" ] && OUT=$OUT python3 $J/measure.py $P detail > $OUT/detail-$kind.txt
all=$(python3 $J/measure.py $P)
LC_ALL=C printf '%s %s start=%.2fs tabs=%s procs+MB=%s\n' $kind $round $(echo "$ready - $start" | bc) $loaded "$all"
if [ -n "$SLEEP" ] && [ $how = potoo ]; then
    distrobox enter browserdev -- node ~/Projekte/violet-browser/target/probe/ev2.mjs $port potoo://shell/ "state.tabs.filter(t => t.id !== state.active).forEach(t => send('sleepTab', { id: t.id })); state.tabs.length" > /dev/null
    sleep 20
    LC_ALL=C printf '%s %s schlafend procs+MB=%s\n' $kind $round "$(python3 $J/measure.py $P)"
fi
[ -n "$KEEP" ] && exit 0
python3 $J/measure.py $P kill; sleep 4; python3 $J/measure.py $P kill; sleep 1; rm -rf $P
