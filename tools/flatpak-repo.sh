#!/bin/bash
# Puts the Flatpak from tools/flatpak.sh, signed, into a repository from which installed Potoos update themselves.
#   tools/flatpak-repo.sh <folder> <its web address> <gpg folder>
# The folder keeps the version before, so that most only load what has changed. It can be served as it is.
set -euo pipefail
cd "$(dirname "$0")/.."
id=io.github.lamahrr.Potoo branch=${BRANCH:-stable}
site=$(realpath -m "$1") url=${2%/} keys=$(realpath "$3")
export GNUPGHOME=$keys
key=$(gpg --list-secret-keys --with-colons | awk -F: '/^fpr/{print $10; exit}')
[ -n "$key" ] || { echo "No key in $keys" >&2; exit 1; }
[ -d "$site/repo" ] || { mkdir -p "$site"; ostree init --repo="$site/repo" --mode=archive-z2; }
flatpak build-commit-from --no-update-summary --src-repo=target/flatpak/repo --src-ref=app/$id/x86_64/master \
    --gpg-sign="$key" --gpg-homedir="$keys" "$site/repo" app/$id/x86_64/$branch
flatpak build-update-repo --title=Potoo --default-branch="$branch" --homepage=https://lamahrr.github.io/potoo/ \
    --gpg-sign="$key" --gpg-homedir="$keys" --generate-static-deltas --prune --prune-depth=1 "$site/repo" > /dev/null
cat > "$site/potoo.flatpakref" <<END
[Flatpak Ref]
Name=$id
Branch=$branch
Title=Potoo
IsRuntime=false
Url=$url/repo/
SuggestRemoteName=potoo
RuntimeRepo=https://flathub.org/repo/flathub.flatpakrepo
GPGKey=$(gpg --export "$key" | base64 -w0)
END
du -sh "$site"; ostree refs --repo="$site/repo"
