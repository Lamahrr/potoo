#!/usr/bin/env python3
"""Puts Potoo's bird and name where Chromium's resource files have their own, for example in notifications.

eigenes-logo.py <dist>: finds the logos by how they look, as their numbers change with every version.
"""
import io, os, struct, sys
from pathlib import Path
from PIL import Image, ImageChops, ImageStat

here = Path(__file__).parent
small = lambda image: image.convert('RGBA').resize((16, 16), Image.LANCZOS)
wanted, bird = small(Image.open(here / 'chromium-logo.png')), Image.open(here.parent / 'browser/icons/icon128.png').convert('RGBA')

def alike(image):
    # Colours where nothing is visible do not count.
    both = [Image.alpha_composite(Image.new('RGBA', (16, 16), 'gray'), i).convert('RGB') for i in (wanted, small(image))]
    return max(ImageStat.Stat(ImageChops.difference(*both)).mean) < 42

def replaced(data):
    if data == b'Chromium':
        return b'Potoo'
    if not data.startswith(b'\x89PNG'):
        return data
    image = Image.open(io.BytesIO(data))
    if image.width != image.height or not 16 <= image.width <= 256 or not alike(image):
        return data
    out = io.BytesIO()
    bird.resize(image.size, Image.LANCZOS).save(out, 'PNG')
    return out.getvalue()

total = 0
for path in [*Path(sys.argv[1]).glob('*.pak'), *Path(sys.argv[1]).glob('locales/*.pak')]:
    data = path.read_bytes()
    version, encoding, count, aliases = struct.unpack_from('<IIHH', data)
    if version != 5:
        sys.exit(f'{path}: unknown format {version}')
    entries = [struct.unpack_from('<HI', data, 12 + 6 * i) for i in range(count + 1)]
    tail = data[12 + 6 * (count + 1):entries[0][1]]   # The aliases point to entries, not to places.
    items = [data[a[1]:b[1]] for a, b in zip(entries, entries[1:])]
    new = [replaced(item) for item in items]
    changed = sum(a != b for a, b in zip(items, new))
    if not changed:
        continue
    total += changed
    at, table = entries[0][1], b''
    for (number, _), item in zip(entries, [*new, b'']):
        table += struct.pack('<HI', number, at)
        at += len(item)
    # Replace instead of overwrite: a running Potoo reads from it.
    tmp = path.with_suffix('.new')
    tmp.write_bytes(struct.pack('<IIHH', version, encoding, count, aliases) + table + tail + b''.join(new))
    os.replace(tmp, path)
    print(f'{path.name}: {changed}')
