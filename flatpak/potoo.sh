#!/bin/sh
# zypak lets Chromium's sandbox work inside the one of Flatpak. Its newer "spawn" way loses its
# connection with CEF (Bad file descriptor), the older "mimic" way works: chrome://sandbox says
# "adequately sandboxed".
export ZYPAK_ZYGOTE_STRATEGY_SPAWN=0
# Page processes run in a sandbox of their own that shows them nothing of the profile. They get to read
# this one folder, with the ad blocking rules (state::share_with_pages). zypak only knows the variable
# for Widevine for that, which is the same thing: one folder, read only. It takes only a folder named WidevineCdm.
pages="${XDG_DATA_HOME:-$HOME/.local/share}/potoo-browser-neu/for-pages/WidevineCdm"
mkdir -p "$pages"
export ZYPAK_EXPOSE_WIDEVINE_PATH="$pages"
exec zypak-wrapper /app/potoo/potoo-browser --neu "$@"
