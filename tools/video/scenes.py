#!/usr/bin/env python3
# scenes.py <scene> <de|en>: mouse and keys of one clip, run inside the browserdev box by clips.py.
import json, os, subprocess, sys, time, urllib.request
scene, lang = sys.argv[1:]
DE = lang == 'de'
os.environ['DISPLAY'] = ':148'
GO = '/tmp/potoo-clip-go'
BIRDS = 'https://vogelkunde.example' if DE else 'https://birdnotes.example'
KIOSK = 'https://kiosk.example'
pos = [760, 620]
wait = time.sleep


def x(*args): subprocess.run(['xdotool', *map(str, args)], check=True)
def key(name): x('key', name)
def click(button=1): x('click', button)
def write(text, pace=0.13):
    for letter in text:
        x('type', letter); wait(pace)
def glide(tx, ty, seconds=0.6):
    steps = max(int(seconds * 60), 2); chain = []
    for i in range(1, steps + 1):
        t = i / steps; e = t * t * (3 - 2 * t)
        chain += ['mousemove', round(pos[0] + (tx - pos[0]) * e), round(pos[1] + (ty - pos[1]) * e), 'sleep', f'{seconds / steps:.4f}']
    x(*chain); pos[:] = [tx, ty]
def js(code):
    """Runs code in Potoo's interface."""
    page = next(t for t in json.load(urllib.request.urlopen('http://127.0.0.1:9572/json/list')) if t['url'] == 'potoo://shell/')
    out = subprocess.run(['node', '-e', f"""const ws = new WebSocket({json.dumps(page['webSocketDebuggerUrl'])});
ws.onopen = () => ws.send(JSON.stringify({{ id: 1, method: 'Runtime.evaluate', params: {{ expression: {json.dumps(code)}, returnByValue: true, awaitPromise: true }} }}));
ws.onmessage = ({{ data }}) => {{ const m = JSON.parse(data); if (m.id === 1) {{ console.log(JSON.stringify(m.result.result.value ?? null)); process.exit(0); }} }};"""], capture_output=True, text=True)
    return json.loads(out.stdout)
def at(selector):
    """Where an element of the interface sits on the screen. The window begins 20 px below the top."""
    a, b = js(f"(r => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)])(document.querySelector({json.dumps(selector)}).getBoundingClientRect())")
    return a, b + 20
def go(url, new=False): js(f"send('go', {json.dumps({'url': url, 'newTab': new})}); 0")
def action():
    """Everything after this is in the clip."""
    open(GO, 'w').close()
    while os.path.exists(GO): wait(0.02)


x('mousemove', *pos)
if scene == 'suche':
    for page in ('gesang', 'nachts'): go(f'{BIRDS}/{page}.html'); wait(2)
    go(BIRDS + '/'); wait(2.5)
    action(); wait(0.8)
    key('ctrl+l'); wait(0.8)
    write('vogel' if DE else 'bird', 0.17); wait(0.9)
    key('Down'); wait(0.5); key('Down'); wait(0.7)
    key('Return'); wait(2.0)
    # The start page: the bird pecks along and carries the search off
    key('ctrl+t'); wait(1.5)
    write('gesang' if DE else 'dawn', 0.2); wait(0.7)
    key('Down'); wait(0.6)
    key('Return'); wait(2.8)
elif scene == 'erweiterungen':
    go(BIRDS + '/nachts.html', True); wait(3)
    icon = at('#pinned button')
    action(); wait(0.6)
    glide(*icon, 0.9); wait(0.25); click(); wait(1.4)
    glide(1080, 352, 0.7); click(); wait(0.3)
    write('Abends zuhören gehen' if DE else 'Go listening tonight', 0.055); wait(0.35); key('Return'); wait(1.0)
    glide(28, 100, 1.0); wait(0.2)      # the other tab, its own notes
    x('mousemove', 28, 80); click(); wait(0.5); glide(620, 460, 0.7); wait(1.6)
    glide(1249, 81, 0.8); wait(0.3); click(); glide(900, 420, 0.7); wait(1.0)
elif scene == 'einstellungen':
    action(); wait(0.6)
    glide(28, 768, 0.8); wait(0.5); glide(92, 768, 0.3); wait(0.2); click(); wait(0.5)
    glide(700, 560, 0.6); wait(0.9)
    for _, rest in (('light', 1.3), ('dark', 1.0)):
        glide(*at('#pages select[aria-label="%s"]' % ('Aussehen' if DE else 'Appearance')), 0.6); wait(0.2); click(); wait(0.7)
        key('Down'); wait(0.45); key('Return'); wait(rest)
    glide(700, 600, 0.5)
    for _ in range(6): click(5); wait(0.12)
    wait(1.4)
elif scene == 'schild':      # only a still, for the store
    go(KIOSK + '/#ruhig'); wait(5)     # without the newsletter box
    action(); glide(28, 640, 0.6); glide(110, 560, 0.5); wait(2.5)
elif scene == 'jagd':
    action(); wait(0.5)
    go(KIOSK + '/'); wait(3.4); key('ctrl+r'); wait(3.6)     # two helpings
else:
    key('ctrl+t'); wait(2.5)
    action(); wait(0.6)
    write('pizza' if scene == 'pizza' else 'katze' if DE else 'cat', 0.22)
    wait(4.2)
