#!/bin/bash
# Turns GitHub's Ubuntu into what the other scripts expect: the tools of the "browserdev" distrobox, Flatpak, and
# the CEF that potoo-engine has built. Only for .github/workflows/build.yml.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -n "${GITHUB_ACTIONS:-}" ] || { echo "Only for GitHub's machines" >&2; exit 1; }

sudo rm -rf /usr/local/lib/android /usr/share/dotnet /usr/share/swift /opt/ghc /usr/local/.ghcup
sudo apt-get update -qq
sudo apt-get install -y -qq --no-install-recommends clang cmake ninja-build pkg-config flatpak xvfb openbox xdotool x11-utils imagemagick ffmpeg \
    dbus-x11 python3-dbus python3-gi python3-pil fonts-noto-core fonts-noto-color-emoji sqlite3 \
    libnss3 libasound2t64 libatk-bridge2.0-0t64 libcups2t64 libgbm1 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libpango-1.0-0 > /dev/null
sudo locale-gen de_DE.UTF-8 en_US.UTF-8 > /dev/null
# Ubuntu does not let programs build a sandbox of their own unless they are on its list
sudo sysctl -q kernel.apparmor_restrict_unprivileged_userns=0
rustup toolchain install 1.100.1 --profile minimal > /dev/null && rustup default 1.100.1

# "distrobox enter browserdev -- command" runs the command right here
sudo tee /usr/local/bin/distrobox > /dev/null <<'END'
#!/bin/bash
while [ "$1" != -- ]; do shift; done; shift; exec "$@"
END
sudo chmod +x /usr/local/bin/distrobox

flatpak remote-add --user --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo
flatpak install --user --noninteractive flathub org.flatpak.Builder org.freedesktop.Platform//25.08 org.freedesktop.Sdk//25.08 \
    org.electronjs.Electron2.BaseApp//25.08 org.freedesktop.Platform.codecs-extra//25.08-extra > /dev/null
node --version; flatpak list --user --columns=application,branch

cef=$(cat tools/github/engine)
name=potoo-cef-$cef; mkdir -p target/engine
from=https://github.com/Lamahrr/potoo-engine/releases/download/cef-$cef
curl -fsSL --retry 3 -o "target/engine/$name.tar.xz" "$from/$name.tar.xz"
curl -fsSL --retry 3 -o "target/engine/$name.tar.xz.sha256" "$from/$name.tar.xz.sha256"
(cd target/engine && sha256sum -c "$name.tar.xz.sha256" && tar xJf "$name.tar.xz" && rm "$name.tar.xz")
folder=$PWD/target/engine/$name
# cef-dll-sys only takes a folder with this note in it, and none that is newer than itself. A newer CEF of the same
# branch has the same interface, so the note names the branch.
printf '{ "type": "minimal", "name": "cef_binary_%s.0.0+potoo_linux64_minimal.tar.bz2", "sha1": "" }\n' "${cef%%.*}" > "$folder/archive.json"
ln -s libffmpeg.so "$folder/libffmpeg-frei.so"   # This one is the free one already
echo "$folder" > .cef-path
mkdir -p target/codecs/vid && cp tools/github/he.m4a target/codecs/vid/
echo "CEF $cef"; df -h / | tail -1
