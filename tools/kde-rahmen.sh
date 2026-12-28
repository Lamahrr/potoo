#!/bin/bash
# Two window rules for KDE. They show up in the system settings under "Window Rules" and only apply to
# Potoo. Can be run again; "remove" takes them away. Uses the format of Plasma 6.8.
# 1. KDE would add a title bar of its own above Potoo's. Since the CEF patch of 28.12. Potoo no longer asks for one,
#    so this rule is only needed for older versions.
# 2. On Wayland, a program cannot keep its own window above the others, as the mini window for videos needs.
set -euo pipefail
# The program itself, and the Flatpak, whose windows carry its id
class='^(potoo-browser|io\.github\.lamahrr\.Potoo)$'
file=kwinrulesrc ids="potoo-browser-rahmen potoo-browser-mini"
rule() {   # <id> <key> <value> ...
    local id=$1; shift
    while [ $# -gt 0 ]; do kwriteconfig6 --file $file --group "$id" --key "$1" "$2"; shift 2; done
}

order=$(kreadconfig6 --file $file --group General --key Order | tr ',' '\n' | grep -vxF "${ids// /$'\n'}" || true)
if [ "${1:-}" = remove ]; then
    for id in $ids; do
        for key in Description wmclass wmclassmatch title titlematch types decorationpolicy decorationpolicyrule \
            above aboverule position positionrule skiptaskbar skiptaskbarrule; do
            kwriteconfig6 --file $file --group $id --key $key --delete ""
        done
    done
else
    order=$(printf '%s\n' "$order" $ids)
    rule potoo-browser-rahmen Description "Potoo Browser: keine zweite Titelleiste" wmclass "$class" wmclassmatch 3 \
        title Potoo titlematch 1 types 1 decorationpolicy none decorationpolicyrule 2
    # 2: always, 4: as the user left it. 3 for the title: a regular expression
    rule potoo-browser-mini Description "Potoo Browser: Mini-Fenster im Vordergrund" wmclass "$class" wmclassmatch 3 \
        title '^(Bild im Bild|Picture.in.[Pp]icture)$' titlematch 3 types 1 above true aboverule 2 \
        positionrule 4 skiptaskbar true skiptaskbarrule 2
fi
kwriteconfig6 --file $file --group General --key Order "$(grep . <<< "$order" | paste -sd, || true)"
dbus-send --session --type=method_call --dest=org.kde.KWin /KWin org.kde.KWin.reconfigure
