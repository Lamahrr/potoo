#!/bin/bash
# KDE would add a title bar of its own above Potoo's: CEF asks for one on Wayland and has no way to
# turn that off. This window rule prevents it. It shows up in the system settings under "Window Rules"
# and only applies to Potoo's main window. Can be run again; "remove" takes the rule away.
# Uses the format of Plasma 6.8.
set -euo pipefail
id=potoo-browser-rahmen file=kwinrulesrc
write_key() { kwriteconfig6 --file $file --group "$1" --key "$2" "$3"; }

order=$(kreadconfig6 --file $file --group General --key Order | tr ',' '\n' | grep -vx "$id" || true)
if [ "${1:-}" = remove ]; then
    for key in Description wmclass wmclassmatch title titlematch types decorationpolicy decorationpolicyrule; do
        kwriteconfig6 --file $file --group $id --key $key --delete ""
    done
else
    order=$(printf '%s\n%s' "$order" "$id")
    write_key $id Description "Potoo Browser: keine zweite Titelleiste"
    write_key $id wmclass potoo-browser
    write_key $id wmclassmatch 1
    write_key $id title Potoo
    write_key $id titlematch 1
    write_key $id types 1
    write_key $id decorationpolicy none
    write_key $id decorationpolicyrule 2
fi
write_key General Order "$(grep . <<< "$order" | paste -sd, || true)"
dbus-send --session --type=method_call --dest=org.kde.KWin /KWin org.kde.KWin.reconfigure
