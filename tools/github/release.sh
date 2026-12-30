#!/bin/bash
# Saves a version that GitHub has built and tested (.github/workflows/build.yml) and puts its Flatpak into the release.
# potoo-updates takes it from there.   --probe: only say what it would do
set -euo pipefail
cd "$(dirname "$0")/../.."
do_it() { echo "+ $*"; [ -n "$probe" ] || "$@"; }
probe=; [ "${1:-}" = --probe ] && probe=1
if [ -s target/ready/change.patch ]; then
    git apply --index target/ready/change.patch
    git diff --cached --stat
fi
number=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1); tag=v${number%.0}
note=$(python3 - <<'END'
import xml.etree.ElementTree as tree
print('\n'.join('- ' + ' '.join(e.text.split()) for e in tree.parse('flatpak/potoo.metainfo.xml').find('releases/release').iter() if e.tag in ('p', 'li') and not e.attrib))
END
)
echo "$tag"; echo "$note"
if ! git diff --cached --quiet; then
    git config user.name "$(git log -1 --format=%an)"; git config user.email "$(git log -1 --format=%ae)"
    do_it git commit -qm "Potoo $number: security fixes from CEF $(cat tools/github/engine)"
    do_it git tag -a "$tag" -m "Security fixes"
    # Commit and version arrive together or not at all
    do_it git push --atomic origin HEAD:main "$tag"
fi
sha256sum target/ready/potoo.flatpak | awk '{print $1"  potoo.flatpak"}' > target/ready/potoo.flatpak.sha256
[ -n "$probe" ] || git rev-parse -q --verify "refs/tags/$tag" > /dev/null || { echo "::error::There is no $tag yet: tools/version.sh save first"; exit 1; }
if [ -n "$probe" ] || ! gh release view "$tag" > /dev/null 2>&1; then do_it gh release create "$tag" --verify-tag --title "Potoo $number" --notes "$note"; fi
do_it gh release upload "$tag" target/ready/potoo.flatpak target/ready/potoo.flatpak.sha256 --clobber
