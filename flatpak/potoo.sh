#!/bin/sh
# zypak lets Chromium's sandbox work inside the one of Flatpak. Its newer "spawn" way loses its
# connection with CEF (Bad file descriptor), the older "mimic" way works: chrome://sandbox says
# "adequately sandboxed".
export ZYPAK_ZYGOTE_STRATEGY_SPAWN=0
exec zypak-wrapper /app/potoo/potoo-browser --neu "$@"
