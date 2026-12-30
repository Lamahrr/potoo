#!/usr/bin/env python3
"""Is there a newer CEF from potoo-engine than the one in tools/github/engine?
Prints "<CEF version> <cef crate>", or nothing. --test tries the choice with made-up versions.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent)); sys.dont_write_bytecode = True
import sicherheit


def choose(ours, built, crates):
    # potoo-engine has decided already which branches to follow
    found = sicherheit.choose(ours, {cef: '' for cef in built}, crates, {sicherheit.major(cef) for cef in built})
    return ' '.join(found) if found else ''


def test():
    crates = ['158.1.1+158.0.7', '160.0.0+160.0.3', '160.1.0+160.0.8', '160.2.0+160.0.12']
    for what, want, ours, built in [
        ('nothing new', '', '158.0.7', ['158.0.7']),
        ('fixes, same crate', '158.0.9 158.1.1+158.0.7', '158.0.7', ['158.0.7', '158.0.9']),
        ('the next branch, a crate that is not newer', '160.0.9 160.1.0+160.0.8', '158.0.7', ['158.0.9', '160.0.9']),
        ('no crate for it yet', '', '160.0.9', ['160.0.9', '164.0.3']),
        ('never back', '', '160.0.9', ['158.0.7', '160.0.4']),
    ]:
        got = choose(ours, built, crates)
        assert got == want, f'{what}: "{got}" instead of "{want}"'
        print('ok    ', what)


if sys.argv[1:] == ['--test']:
    test()
else:
    releases = sicherheit.get('https://api.github.com/repos/Lamahrr/potoo-engine/releases?per_page=100')
    built = [r['tag_name'][4:] for r in releases if r['tag_name'].startswith('cef-') and any(a['name'].endswith('.sha256') for a in r['assets'])]
    print(choose(Path(__file__).with_name('engine').read_text().strip(), built, sicherheit.cef_crates()))
