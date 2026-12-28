#!/usr/bin/env python3
"""Brings the Flathub recipe (flatpak/flathub/io.github.lamahrr.Potoo.yml) to the CEF that is built in ~/cefbau.

Run it after tools/update.sh (or tools/cef-bauen.sh) has built a new CEF: it reads the versions from that
source tree, fetches the checksums (downloads about 500 MB to hash them, nothing is kept) and writes them
into the recipe. Without changes it says so, so it also checks that the recipe fits the build.
    tools/flathub-versionen.py [CEF-Version]     default: the version tools/cef-bauen.sh built last
"""
import hashlib, json, os, re, subprocess, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RECIPE = ROOT / 'flatpak/flathub/io.github.lamahrr.Potoo.yml'
TREE = Path.home() / 'cefbau/src/chromium/src'


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'generic-client'}), timeout=120)


def sha256(url):
    print(f'  prüfe {url.rsplit("/", 1)[-1][:70]}', flush=True)
    h = hashlib.sha256()
    with get(url) as r:
        while chunk := r.read(1 << 20):
            h.update(chunk)
    return h.hexdigest()


def text(path):
    return (TREE / path).read_text()


def main():
    version = sys.argv[1] if len(sys.argv) > 1 else None
    if not version:
        lock = (ROOT / 'Cargo.lock').read_text()
        version = re.search(r'name = "cef"\nversion = "[^"+]*\+([^"]+)"', lock).group(1)
    builds = json.load(get('https://cef-builds.spotifycdn.com/index.json'))['linux64']['versions']
    full = next((b['cef_version'] for b in builds if b['cef_version'].startswith(version + '+')), None)
    if not full:
        sys.exit(f'CEF {version} ist unbekannt.')
    chromium = full.split('+chromium-')[1]
    major, minor, patch = version.split('.')

    # The tree must be the one this CEF was built from, or the toolchain versions would not fit.
    v = dict(line.split('=') for line in text('chrome/VERSION').split())
    tree_chromium = f"{v['MAJOR']}.{v['MINOR']}.{v['BUILD']}.{v['PATCH']}"
    commit = subprocess.check_output(['git', '-C', TREE / 'cef', 'rev-parse', 'HEAD'], text=True).strip()
    count = subprocess.check_output(['git', '-C', TREE / 'cef', 'rev-list', '--count', 'HEAD'], text=True).strip()
    short = full.split('+g')[1].split('+')[0]
    if tree_chromium != chromium or not commit.startswith(short):
        sys.exit(f'Im Quellbaum liegt Chromium {tree_chromium} (CEF {commit[:7]}), gebraucht wird {chromium} (CEF {short}).\n'
                 f'Erst tools/cef-bauen.sh {version} laufen lassen.')

    clang = re.search(r"^CLANG_REVISION = '([^']+)'", text('tools/clang/scripts/update.py'), re.M).group(1)
    clang_sub = re.search(r'^CLANG_SUB_REVISION = (\d+)', text('tools/clang/scripts/update.py'), re.M).group(1)
    rust = re.search(r"^RUST_REVISION = '([^']+)'", text('tools/rust/update_rust.py'), re.M).group(1)
    rust_sub = re.search(r'^RUST_SUB_REVISION = (\d+)', text('tools/rust/update_rust.py'), re.M).group(1)
    fonts = re.search(r"'src/third_party/test_fonts/test_fonts':.*?'object_name': '([0-9a-f]+)',\s*'sha256sum': '([0-9a-f]+)'",
                      text('DEPS'), re.S)
    go = re.search(r"'dawn_go_version': '([^']+)'", text('third_party/dawn/DEPS')).group(1)

    base = 'https://commondatastorage.googleapis.com/chromium-browser-clang/Linux_x64'
    chromium_url = f'https://commondatastorage.googleapis.com/chromium-browser-official/chromium-{chromium}-lite.tar.xz'
    with get(chromium_url + '.hashes') as r:
        chromium_sha = re.search(r'^sha256\s+([0-9a-f]{64})', r.read().decode(), re.M).group(1)
    cef_url = f'https://github.com/chromiumembedded/cef/archive/{commit}.tar.gz'
    data = {
        'chromium_url': chromium_url, 'chromium_sha256': chromium_sha,
        'cef_url': cef_url,
        'llvm_url': f'{base}/clang-{clang}-{clang_sub}.tar.xz',
        'libclang_url': f'{base}/libclang-{clang}-{clang_sub}.tar.xz',
        'rust_url': f'{base}/rust-toolchain-{rust}-{rust_sub}-{clang}.tar.xz',
        'fonts_url': f'https://storage.googleapis.com/chromium-fonts/{fonts.group(1)}', 'fonts_sha256': fonts.group(2),
        'go_url': f'https://chrome-infra-packages.appspot.com/dl/infra/3pp/tools/go/linux-amd64/+/{go}',
    }
    for name in ('llvm', 'libclang', 'rust', 'go'):
        data[name + '_sha256'] = sha256(data[name + '_url'])
    cef_sha = sha256(cef_url)

    recipe = old = RECIPE.read_text()
    for key, value in data.items():
        recipe, n = re.subn(rf'^(  - &{key} ).*$', lambda m: m.group(1) + value, recipe, flags=re.M)
        if n != 1:
            sys.exit(f'&{key} steht nicht genau einmal in der Anleitung.')
    replace = [
        (r'^# Chromium \S+ with CEF \S+\.', f'# Chromium {chromium} with CEF {version}.'),
        (r'(CEF_COMMIT_HASH: )\S+', rf'\g<1>{commit}'),
        (r"(CEF_COMMIT_NUMBER: ')\d+'", rf"\g<1>{count}'"),
        (r"(CEF_VERSION_MINOR: ')\d+'", rf"\g<1>{minor}'"),
        (r"(CEF_VERSION_PATCH: ')\d+'", rf"\g<1>{patch}'"),
        (r'(url: \*cef_url\n\s+sha256: )[0-9a-f]{64}', rf'\g<1>{cef_sha}'),
    ]
    for pattern, new in replace:
        recipe, n = re.subn(pattern, new, recipe, flags=re.M)
        if n != 1:
            sys.exit(f'{pattern} passt nicht genau einmal in der Anleitung.')

    if recipe == old:
        print(f'Die Flathub-Anleitung passt schon zu CEF {version} (Chromium {chromium}).')
        return
    RECIPE.write_text(recipe)
    print(f'Flathub-Anleitung auf CEF {version} (Chromium {chromium}) gebracht:')
    subprocess.run(['git', '-C', ROOT, '--no-pager', 'diff', '--stat', '--', RECIPE])
    if major != re.search(r'^# Chromium (\d+)\.', old, re.M).group(1):
        print('Neue Hauptversion: flatpak/flathub/patches/ mit Flathubs Chromium vergleichen '
              '(github.com/flathub/org.chromium.Chromium, Ordner patches/).')


if __name__ == '__main__':
    main()
