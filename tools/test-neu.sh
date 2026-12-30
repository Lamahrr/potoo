#!/bin/bash
# Tests the new interface on invisible screens, with throwaway data and downloads.
# The parts run at the same time; name some to run only those: tools/test-neu.sh suche
# POTOO_DIST tests another build folder, such as dist-next.
cd "$(dirname "$0")/.." || exit 1
mkdir -p target/shots
[ $# = 0 ] && set -- fenster fragen suche bibliothek komfort vogel anmelden seiten englisch erweiterungen suchfilter suchfilter-en suchfilter-ddg

part() {
    local name=$1 number=$2 data=$PWD/target/testneu-$1 log=target/test-neu-$1 screen browser tests result
    local display=:$((number)) port=$((9300 + number * 2))
    rm -rf "$data"; mkdir -p "$data/config" "$data/home" "$data/Downloads" "$data/potoo-browser-neu/shields"
    cp -r target/smoke/engine.dat target/smoke/lists "$data/potoo-browser-neu/shields/"
    echo "XDG_DOWNLOAD_DIR=\"$data/Downloads\"" > "$data/config/user-dirs.dirs"
    if [ "$name" = anmelden ]; then
        # Brave with a password of the common key ("Tagschläfer-42"), one with the key from KWallet and one
        # whose key no store has; Chrome with one from the Secret Service. All made up (tools/schluesselbund.py).
        python3 - "$data/home" <<'END'
import hashlib, os, sqlite3, subprocess, sys
def secret(word, password=None):
    key = hashlib.pbkdf2_hmac('sha1', password.encode(), b'saltysalt', 1, 16).hex() if password else 'fd621fe5a2b402539dfa147ca9272778'
    return (b'v11' if password else b'v10') + subprocess.run(['openssl', 'enc', '-aes-128-cbc', '-K', key, '-iv', '20' * 16], input=word.encode(), capture_output=True, check=True).stdout
for folder, rows in [('.config/BraveSoftware/Brave-Browser/Default', [('https://brave.example/', 'brave@example.org', secret('Tagschläfer-42'), 0),
        ('https://kwallet.example/', 'kw', secret('Ast-im-Wind-3', 'brave-test-geheim'), 0), ('https://zu.example/', 'zu', secret('Ast-im-Wind-3', 'kein-schluessel'), 0), ('https://nie.example/', '', b'', 1)]),
        ('.config/google-chrome/Default', [('https://chrome.example/', 'chrome@example.org', secret('Nachtfalter-7', 'chrome-test-geheim'), 0)])]:
    os.makedirs(f'{sys.argv[1]}/{folder}')
    with sqlite3.connect(f'{sys.argv[1]}/{folder}/Login Data') as db:
        db.execute('CREATE TABLE logins (signon_realm, username_value, password_value BLOB, blacklisted_by_user, scheme)')
        db.executemany('INSERT INTO logins VALUES (?, ?, ?, ?, 0)', rows)
END
    fi
    distrobox enter browserdev -- sh -c "Xvfb $display -screen 0 1280x820x24 >/dev/null 2>&1 & echo \$! > $log.pid; DISPLAY=$display openbox >/dev/null 2>&1 & wait" & screen=$!
    # Several screens starting at once can take longer than a moment.
    for _ in $(seq 100); do [ -S "/tmp/.X11-unix/X${display#:}" ] && break; sleep .2; done
    sleep 1
    # Stands in for the programs of the system and writes down what it should open.
    mkdir -p "$data/bin"; printf '#!/bin/sh\necho "$1" >> "%s/opened"\n' "$data" > "$data/bin/xdg-open"; chmod +x "$data/bin/xdg-open"
    local bus bus_pid notes; exec {bus_out}< <(exec dbus-daemon --config-file=tools/stiller-bus.conf --nofork --print-address=1); bus_pid=$!
    read -r bus <&"$bus_out"; DBUS_SESSION_BUS_ADDRESS=$bus python3 tools/meldungen.py > "$data/notifications" & notes=$!
    local stores=; [ "$name" = anmelden ] && { DBUS_SESSION_BUS_ADDRESS=$bus python3 tools/schluesselbund.py > "$data/keyring" & stores=$!; }
    # The desktop says "light"; the tests switch it over by writing into the file
    echo 2 > "$data/scheme"; DBUS_SESSION_BUS_ADDRESS=$bus python3 tools/portal.py "$data/scheme" > "$data/portal" & stores="$stores $!"
    # "englisch" and "…-en" run on an English system, the rest on a German one.
    local language=(LANG=de_DE.UTF-8 LANGUAGE=de); case $name in englisch|*-en) language=(LANG=en_US.UTF-8 LANGUAGE=en);; esac
    # "erweiterungen" gets the two test extensions.
    local extensions=(); [ "$name" = erweiterungen ] && extensions=(--disable-features=DisableLoadExtensionCommandLineSwitch "--load-extension=$PWD/tools/testerweiterungen/seitenleiste,$PWD/tools/testerweiterungen/popup")
    # An extension that reads along: Potoo's scripts must not run a second time in its world.
    case $name in suchfilter*) extensions=(--disable-features=DisableLoadExtensionCommandLineSwitch "--load-extension=$PWD/tools/testerweiterungen/mitleser");; esac
    # "suchfilter" gets its own Google on this computer (tools/suchseiten)
    local google= trust=(); case $name in suchfilter*)
        openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=www.google.com -keyout "$data/key.pem" -out "$data/cert.pem" 2>/dev/null
        google=", MAP www.google.com 127.0.0.1:$((port + 1001)), MAP duckduckgo.com 127.0.0.1:$((port + 1001))"; trust=(--ignore-certificate-errors);; esac
    local start=(env -u WAYLAND_DISPLAY PULSE_SERVER=unix:/nonexistent PIPEWIRE_REMOTE=none DBUS_SESSION_BUS_ADDRESS="$bus" PATH="$data/bin:$PATH" DISPLAY="$display" HOME="$data/home" XDG_CONFIG_HOME="$data/config" XDG_DATA_HOME="$data" XDG_CACHE_HOME="$data/cache" POTOO_DEBUG=1
        "${language[@]}"
        "${POTOO_DIST:-dist}"/potoo-browser --neu --ozone-platform=x11 --mute-audio "${extensions[@]}")
    "${start[@]}" --remote-debugging-port=$port --host-resolver-rules="MAP *.example 127.0.0.1$google" "${trust[@]}" \
        --use-fake-device-for-media-stream --unsafely-treat-insecure-origin-as-secure=http://potoo-test.example:$((port + 1)) > "$log.log" 2>&1 & browser=$!
    distrobox enter browserdev -- env DISPLAY="$display" timeout 120 node tools/e2e-neu.mjs "$name" $port "$data" "$PWD/target/shots" & tests=$!
    if [ "$name" = suche ]; then
        # A second start, as with a click on the desktop icon, once the tests ask for it
        until [ -e "$data/again" ] || ! kill -0 $tests 2>/dev/null; do sleep .3; done
        timeout 20 "${start[@]}" "http://potoo-test.example:$((port + 1))/zweitstart" > "$log-again.log" 2>&1
    fi
    wait $tests; result=$?
    kill $browser 2>/dev/null; wait $browser; echo "browser exit code: $?"
    # Both cleared the history, so Chromium's own list has to go too: with a normal end at once,
    # after being killed with the next start
    if [ "$name" = bibliothek ]; then
        "${start[@]}" > "$log-again.log" 2>&1 & browser=$!
        for _ in $(seq 50); do [ -e "$data/potoo-browser-neu/clear-history" ] || break; sleep .2; done
        kill $browser; wait $browser
    fi
    if [ "$name" = bibliothek ] || [ "$name" = fenster ]; then
        if [ ! -e "$data/potoo-browser-neu/clear-history" ] && ! grep -qs potoo-test "$data/potoo-browser-neu/profile/Default/History"; then
            echo "ok     Chromium's own history is gone"
        else echo "FAILED Chromium's own history is still there"; result=1; fi
    fi
    if [ "$name" = komfort ]; then
        # The next start brings the tabs back, but only loads the one that was shown
        "${start[@]}" --remote-debugging-port=$port > "$log-again.log" 2>&1 & browser=$!
        sleep 4; node_check=$(distrobox enter browserdev -- timeout 20 node tools/restored.mjs $port "$data"); echo "$node_check"
        case $node_check in ok*) ;; *) result=1;; esac
        kill $browser; wait $browser
        if [ -e "$data/potoo-browser-neu/clear-sites" ] || [ -e "$data/potoo-browser-neu/profile/Default/Local Storage/leveldb/LOCK.alt" ]; then echo "FAILED site data was not deleted"; result=1; fi
    fi
    kill $notes $stores $bus_pid
    grep -E 'potoo:|panick|FATAL' "$log.log"
    distrobox enter browserdev -- sh -c "kill \$(cat $log.pid); rm $log.pid"; wait $screen
    return $result
}

number=95; jobs=()
for name; do
    number=$((number + 1))
    part "$name" $number > "target/test-neu-$name.out" 2>&1 & jobs+=($!)
done
failed=0; index=0
for name; do
    wait "${jobs[$index]}" || failed=1; index=$((index + 1))
    echo "--- $name"; cat "target/test-neu-$name.out"
done
exit $failed
