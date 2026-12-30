#!/bin/bash
# All tests, two at a time (GitHub's machine has two cores). A part that fails gets a second chance on its own.
cd "$(dirname "$0")/../.." || exit 1
mkdir -p target/smoke target/log
[ -s target/smoke/engine.dat ] || cargo run -q --release -p potoo-shields -- update target/smoke || exit 1
again=(); failed=0
while read -r pair; do
    log="target/log/${pair// /-}.log"
    # In one call, so that each part gets a screen and a port of its own
    # shellcheck disable=SC2086
    if tools/test-neu.sh $pair > "$log" 2>&1 </dev/null; then echo "ok     $pair"
    else
        for part in $pair; do awk -v part="$part" '/^--- /{on = $2 == part} on && /^FAILED|^node:|^Error/{bad = 1} on && /^ALL OK/{ok = 1} END{exit !(ok && !bad)}' "$log" && echo "ok     $part" || { again+=("$part"); echo "again  $part"; }; done
    fi
done <<'END'
fenster fragen
suche bibliothek
komfort vogel
anmelden seiten
englisch erweiterungen
suchfilter suchfilter-en
suchfilter-ddg
END
for part in "${again[@]}"; do
    if tools/test-neu.sh "$part" > "target/log/$part-2.log" 2>&1; then echo "ok     $part (second try)"
    else failed=1; echo "FAILED $part"; grep -E "FAILED|Error|rror:" "target/log/$part-2.log" | cut -c1-300 | head -20; fi
done
exit $failed
