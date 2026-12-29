#!/usr/bin/env python3
"""Which update tools/sicherheit.py picks, with made-up versions."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location('sicherheit', Path(__file__).with_name('sicherheit.py'))
sicherheit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sicherheit)

STABLE = dict.fromkeys(['156.0.35', '158.0.7', '158.0.8', '160.0.4', '160.0.9', '162.0.5', '164.0.3'], '')
CRATES = ['156.7.0+156.0.31', '158.1.1+158.0.7', '160.0.0+160.0.4', '160.1.0+160.0.8', '162.0.0+162.0.5']
for what, want, ours, stable, crates, extended in [
    ('to the extended branch, past 162', ('160.0.9', '160.1.0+160.0.8'), '158.0.7', STABLE, CRATES, {156, 160}),
    ('fixes for its own branch while 160 has no crate', ('158.0.8', '158.1.1+158.0.7'), '158.0.7', STABLE, CRATES[:2], {156, 160}),
    ('stays on the extended branch', None, '160.0.9', STABLE, CRATES, {156, 160}),
    ('waits for the crate of the next one', None, '160.0.9', STABLE, CRATES, {156, 160, 164}),
    ('takes the next one', ('164.0.3', '164.0.0+164.0.3'), '160.0.9', STABLE, CRATES + ['164.0.0+164.0.3'], {160, 164}),
    ('no crate newer than the CEF', ('160.0.4', '160.0.0+160.0.4'), '158.0.8', {'160.0.4': ''}, CRATES, {160}),
    ('never back', None, '158.0.8', {'156.0.40': ''}, CRATES, {156, 160}),
]:
    got = sicherheit.choose(ours, stable, crates, extended)
    assert got == want, f'{what}: {got} instead of {want}'
    print('ok    ', what)
