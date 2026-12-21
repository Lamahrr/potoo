#!/usr/bin/env python3
"""Lists every crate of Cargo.lock as a Flatpak source, so the Flathub build needs no internet.
Run after changing dependencies: flatpak/flathub/cargo-quellen.py > flatpak/flathub/cargo-sources.json"""
import json, pathlib, tomllib

root = pathlib.Path(__file__).resolve().parents[2]
lock = tomllib.loads((root / 'Cargo.lock').read_text())
sources = []
for package in lock['package']:
    if not package.get('source', '').startswith('registry+'):
        continue
    name, version, checksum = package['name'], package['version'], package['checksum']
    folder = f'cargo/vendor/{name}-{version}'
    sources.append({'type': 'archive', 'archive-type': 'tar-gzip',
                    'url': f'https://static.crates.io/crates/{name}/{name}-{version}.crate',
                    'sha256': checksum, 'dest': folder})
    sources.append({'type': 'inline', 'dest': folder, 'dest-filename': '.cargo-checksum.json',
                    'contents': json.dumps({'package': checksum, 'files': {}})})
sources.append({'type': 'inline', 'dest': 'cargo', 'dest-filename': 'config.toml', 'contents':
                '[source.crates-io]\nreplace-with = "vendored"\n\n[source.vendored]\ndirectory = "cargo/vendor"\n'})
print(json.dumps(sources, indent=1))
