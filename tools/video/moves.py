#!/usr/bin/env python3
# moves.py: the mouse part of take.py, run inside the browserdev box so each step is quick.
import json, os, subprocess, time, urllib.request
os.environ['DISPLAY'] = ':148'
pos = [640, 560]
def x(*args): subprocess.run(['xdotool', *map(str, args)], check=True)
def glide(tx, ty, seconds=0.6):
    steps = max(int(seconds * 60), 2)
    chain = []
    for i in range(1, steps + 1):
        t = i / steps; e = t * t * (3 - 2 * t)
        chain += ['mousemove', round(pos[0] + (tx - pos[0]) * e), round(pos[1] + (ty - pos[1]) * e), 'sleep', f'{seconds / steps:.4f}']
    x(*chain); pos[:] = [tx, ty]
def done_button():
    shell = next(t for t in json.load(urllib.request.urlopen('http://127.0.0.1:9572/json/list')) if t['url'] == 'potoo://shell/')
    js = "(r => Math.round(r.x + r.width / 2) + ' ' + Math.round(r.y + r.height / 2))(document.querySelector('#ask [data-answer=allow]').getBoundingClientRect())"
    out = subprocess.run(['node', '-e', f"""const ws = new WebSocket({json.dumps(shell['webSocketDebuggerUrl'])});
ws.onopen = () => ws.send(JSON.stringify({{ id: 1, method: 'Runtime.evaluate', params: {{ expression: {json.dumps(js)}, returnByValue: true }} }}));
ws.onmessage = ({{ data }}) => {{ console.log(JSON.parse(data).result.result.value); process.exit(0); }};"""], capture_output=True, text=True).stdout.split()
    return int(out[0]), int(out[1])

x('mousemove', *pos)
open('/tmp/potoo-video-go', 'w').close()   # tells take.py to reload and record
while os.path.exists('/tmp/potoo-video-go'): time.sleep(0.02)
time.sleep(2.4)                      # the mess, the pop-up arrives
glide(28, 811, 1.0)                  # onto the narrow sidebar: the wide one opens
time.sleep(0.6)
glide(95, 811, 0.3); time.sleep(0.3)
x('click', 1)                        # blocker on, the page reloads clean
time.sleep(1.8)                      # "13 blocked"
glide(600, 520, 0.6)                 # away: narrow sidebar, the bird in the corner
time.sleep(1.2)
glide(1100, 760, 0.8); time.sleep(0.25)
x('click', 3); time.sleep(0.5)
glide(930, 707, 0.4); time.sleep(0.3)
x('click', 1); time.sleep(0.3)
glide(1100, 803, 0.35); time.sleep(0.7)
x('click', 1); time.sleep(0.8)
d = done_button(); d = (d[0], d[1] + 20)  # the window sits 20 px below the top of the screen
glide(*d, 0.7); time.sleep(0.25)
x('click', 1)
glide(640, 470, 0.8)
time.sleep(1.6)
