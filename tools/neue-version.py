#!/usr/bin/env python3
"""Raises Potoo's number for a security update and writes the note for the store.

    tools/neue-version.py 160.0.9 160.1.0    CEF version and cef crate; prints the new number
"""
import datetime, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent)); sys.dont_write_bytecode = True
import sicherheit

ROOT = Path(__file__).resolve().parent.parent


def change(path, pattern, new):
    text = (ROOT / path).read_text()
    text, count = re.subn(pattern, lambda _: new, text, count=1, flags=re.M)
    assert count == 1, f'{path}: {pattern}'
    (ROOT / path).write_text(text)


def main(cef, crate, chromium=None):
    chromium = chromium or sicherheit.chromium_in(cef)
    old = re.search(r'^version = "(\d+)\.(\d+)\.(\d+)"', (ROOT / 'Cargo.toml').read_text(), re.M).groups()
    number = f'{old[0]}.{old[1]}.{int(old[2]) + 1}'
    change('Cargo.toml', r'^version = ".*"', f'version = "{number}"')
    change('browser/Cargo.toml', r'^cef = \{ version = "[^"]*"', f'cef = {{ version = "={crate.split("+")[0]}"')
    change('tools/github/engine', r'^.*$', cef)
    change('flatpak/potoo.metainfo.xml', r'^  <releases>\n', f'''  <releases>
    <release version="{number}" date="{datetime.date.today()}">
      <description>
        <p>Security fixes: Chromium {chromium}</p>
      </description>
    </release>
''')
    print(number, chromium)


if __name__ == '__main__':
    main(*sys.argv[1:])
