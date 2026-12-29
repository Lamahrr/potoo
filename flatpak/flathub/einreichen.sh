#!/bin/bash
# Puts the files for the pull request to Flathub into target/flathub/, with the newest version as the source.
set -euo pipefail
cd "$(dirname "$0")/../.."
tag=$(git describe --tags --abbrev=0 --match 'v*') commit=$(git rev-parse "$(git describe --tags --abbrev=0 --match 'v*')^{commit}")
url=https://github.com/Lamahrr/potoo.git out=target/flathub
rm -rf "$out"; mkdir -p "$out"
cd flatpak/flathub
cp -r cargo-sources.json bootstrap.sh install-cef.sh cef-ohne-git.py patches cef-patches "../../$out/"
python3 - "$url" "$tag" "$commit" "../../$out/io.github.lamahrr.Potoo.yml" <<'END'
import re, sys
url, tag, commit, out = sys.argv[1:]
text = open('io.github.lamahrr.Potoo.yml').read()
text, count = re.subn(r"      # For Flathub: .*\n      - type: dir\n        path: \.\./\.\.\n        skip:\n(?:          - .*\n)+",
    f'      - type: git\n        url: {url}\n        tag: {tag}\n        commit: {commit}\n', text)
assert count == 1, 'the source of the module potoo was not found'
open(out, 'w').write(text)
END
echo "$tag ($commit) liegt in $out/"
if GIT_TERMINAL_PROMPT=0 git -c credential.helper= ls-remote --exit-code "$url" "refs/tags/$tag" >/dev/null 2>&1; then echo "GitHub gibt $tag öffentlich her."
else echo "Noch nicht öffentlich unter $url (Schritt 1 und 4)."; fi
