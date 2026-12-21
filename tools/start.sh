#!/bin/bash
# Starts Potoo. A finished update (dist-next/, from tools/update.sh) is taken first, unless Potoo runs:
# then a new start only opens a tab in the running one. "--nur-tauschen" only takes the update,
# "--nach-ende" waits for the running Potoo to end first (a restart from the settings).
cd "$(dirname "$0")/.." || exit 1
running() {
    local exe
    for exe in /proc/[0-9]*/exe; do [[ $(readlink "$exe" 2>/dev/null) == "$(realpath dist)/potoo-browser"* ]] && return 0; done
    return 1
}
if [ "${1:-}" = --nach-ende ]; then
    shift
    for _ in $(seq 120); do running || break; sleep .5; done
fi
if [ -e dist-next/.fertig ] && [ -x dist-next/potoo-browser ] && ! running; then
    rm -rf dist-old && mv dist dist-old && mv dist-next dist && rm dist/.fertig
fi
[ "${1:-}" = --nur-tauschen ] && exit 0
exec dist/potoo-browser "$@"
