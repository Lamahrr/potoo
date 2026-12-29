#!/usr/bin/env python3
"""Makes the website (lamahrr.github.io/potoo) out of the showcase page: without anything loaded from elsewhere.

    tools/seite.py [folder]      default: ~/Projekte/lamahrr.github.io
"""
import re, shutil, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FROM = ROOT / 'target/showcase'
to = Path(sys.argv[1] if len(sys.argv) > 1 else Path.home() / 'Projekte/lamahrr.github.io')
page = to / 'potoo'
URL = 'https://lamahrr.github.io/potoo/'
WHAT = 'Potoo, a browser for Linux that blocks ads by itself. Blends in. Blocks ads.'

html = (FROM / 'index.html').read_text()
head = f'''<meta name="description" content="{WHAT}">
<link rel="canonical" href="{URL}">
<link rel="icon" href="potoo.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:title" content="Potoo Browser">
<meta property="og:description" content="{WHAT}">
<meta property="og:url" content="{URL}">
<meta property="og:image" content="{URL}bilder/vorschau.png">
<meta name="twitter:card" content="summary_large_image">
'''
html, n = re.subn(r'<meta name="[a-z]+:search"[^>]*>\n', lambda _: head, html)
assert n == 1
html, n = re.subn(r'<link rel="preconnect" href="https://fonts\.googleapis\.com">\n<link href="https://fonts\.googleapis\.com[^>]*>\n', '', html)
assert n == 1
html = html.replace('<style>\n', '''<style>
@font-face{font-family:"Familjen Grotesk";font-weight:400 700;font-display:swap;src:url(familjen-grotesk.woff2) format("woff2")}
''', 1)
used = {m for m in re.findall(r'bilder/([\w.-]+\.\w+)', html) if m != 'vorschau.png'}
# The pictures the script puts together: bilder/${f}-${lang}...
for name in re.findall(r'\bbilder/\$\{f\}-\$\{lang\}([\w.-]*\.\w+)', html):
    used |= {f'{f}-{lang}{name}' for f in ('jagd', 'pizza', 'katze') for lang in ('de', 'en')}
(page / 'bilder').mkdir(parents=True, exist_ok=True)
for name in used:
    shutil.copy(FROM / 'bilder' / name, page / 'bilder' / name)
shutil.copy(ROOT / 'tools/potoo.svg', page)
(page / 'index.html').write_text(html)
(to / 'index.html').write_text('<!DOCTYPE html>\n<meta charset="utf-8">\n<title>Potoo</title>\n<meta http-equiv="refresh" content="0; url=potoo/">\n<a href="potoo/">Potoo</a>\n')
(to / '.nojekyll').touch()
left = [u for u in re.findall(r'https?://[^"\'\s)<]+', html) if not u.startswith((URL, 'http://www.w3.org/'))]
print(len(used), 'pictures and videos;', 'from elsewhere:', left or 'nothing')
missing = [f for f in ('potoo.svg', 'familjen-grotesk.woff2', 'bilder/vorschau.png') if not (page / f).exists()]
print('missing:', missing or 'nothing')
