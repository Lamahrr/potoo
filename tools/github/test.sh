#!/bin/bash
# All tests, two at a time (GitHub's machine has two cores). A part that fails gets a second chance on its own.
cd "$(dirname "$0")/../.." || exit 1
mkdir -p target/smoke target/log
[ -s target/smoke/engine.dat ] || cargo run -q --release -p potoo-shields -- update target/smoke || exit 1
parts=(fenster fragen suche bibliothek komfort vogel anmelden seiten englisch erweiterungen suchfilter suchfilter-en suchfilter-ddg)
again=(); failed=0
for ((i = 0; i < ${#parts[@]}; i += 2)); do
    for part in "${parts[@]:i:2}"; do
        tools/test-neu.sh "$part" > "target/log/$part.log" 2>&1 & pids[${#pids[@]}]=$!
    done
    for part in "${parts[@]:i:2}"; do
        if wait "${pids[0]}"; then echo "ok     $part"; else again+=("$part"); echo "again  $part"; fi; pids=("${pids[@]:1}")
    done
done
for part in "${again[@]}"; do
    if tools/test-neu.sh "$part" > "target/log/$part-2.log" 2>&1; then echo "ok     $part (second try)"
    else failed=1; echo "FAILED $part"; grep -E "FAILED|Error|rror:" "target/log/$part-2.log" | cut -c1-300 | head -20; fi
done
exit $failed
