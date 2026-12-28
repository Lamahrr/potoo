#!/usr/bin/env python3
# take.py <de|en>: records the showcase clip on Xvfb :148 into target/video/roh-<lang>.mkv.
# Serves the made-up kiosk site itself (de on 9585, en on 9586). Afterwards, cut and encode:
#   ffmpeg -ss 1.2 -i roh-de.mkv -vf crop=1280:820:0:20,format=yuv420p -an -c:v libvpx-vp9 -crf 36 -b:v 0 demo-de.webm
#   (and the same with libx264 -crf 26 -movflags +faststart into demo-de.mp4)
import os, subprocess, sys, time

lang = sys.argv[1]
ROOT = os.path.expanduser('~/Projekte/violet-browser')
V = f'{ROOT}/target/video'
KIOSK = f'{ROOT}/tools/video/kiosk'
os.makedirs(V, exist_ok=True)
D = f'{ROOT}/target/tabs/data'
port = 9585 if lang == 'de' else 9586
pos = [640, 560]


def x(*args):
    subprocess.run(['distrobox', 'enter', 'browserdev', '--', 'sh', '-c', 'DISPLAY=:148 xdotool ' + ' '.join(map(str, args))], check=True)


def glide(tx, ty, seconds=0.7):
    """Moves the mouse along an eased path, in one xdotool call."""
    steps = max(int(seconds * 60), 2)
    chain = []
    for i in range(1, steps + 1):
        t = i / steps
        e = t * t * (3 - 2 * t)
        chain += ['mousemove', round(pos[0] + (tx - pos[0]) * e), round(pos[1] + (ty - pos[1]) * e), 'sleep', f'{seconds / steps:.4f}']
    x(*chain)
    pos[:] = [tx, ty]


for code, port_ in (('de', 9585), ('en', 9586)):
    if subprocess.run(['pgrep', '-f', f'http.server {port_}'], capture_output=True).returncode:
        subprocess.Popen(['setsid', 'python3', '-m', 'http.server', str(port_), '--bind', '127.0.0.1'], cwd=f'{KIOSK}/{code}',
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
# A fresh profile with the blocker off on the kiosk
subprocess.run([f'{ROOT}/target/tabs/run.sh', 'stop'], capture_output=True)
time.sleep(1)
subprocess.run(['rm', '-rf', D])
os.makedirs(f'{D}/potoo-browser-neu/shields')
open(f'{D}/potoo-browser-neu/welcomed', 'w').close()
subprocess.run(['cp', '-r', f'{ROOT}/target/smoke/engine.dat', f'{ROOT}/target/smoke/lists', f'{D}/potoo-browser-neu/shields/'])
open(f'{D}/potoo-browser-neu/shields-off.txt', 'w').write('kiosk.example\n')
env = dict(os.environ, DIST='dist', EXTRA='--host-resolver-rules=MAP *.example 127.0.0.1', SPRACHE='de_DE.UTF-8' if lang == 'de' else 'en_US.UTF-8')
subprocess.run([f'{ROOT}/target/tabs/run.sh', 'keep', f'http://kiosk.example:{port}/'], env=env)
time.sleep(6)
# The mouse runs inside the box; it says when to start
subprocess.run(['rm', '-f', '/tmp/potoo-video-go'])
mouse = subprocess.Popen(['distrobox', 'enter', 'browserdev', '--', 'python3', f'{ROOT}/tools/video/moves.py'])
while not os.path.exists('/tmp/potoo-video-go'): time.sleep(0.02)
rec = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '1', '-framerate', '30', '-video_size', '1280x860',
                        '-i', ':148', '-c:v', 'ffv1', f'{V}/roh-{lang}.mkv'], stdin=subprocess.PIPE)
# Reload so the pop-up appears on camera, with its countdown at 10
subprocess.run(['distrobox', 'enter', 'browserdev', '--', 'node', f'{ROOT}/target/probe/ev2.mjs', '9572', 'kiosk.example', 'location.reload(); 1'], capture_output=True)
os.remove('/tmp/potoo-video-go')
mouse.wait()
rec.communicate(b'q')
subprocess.run([f'{ROOT}/target/tabs/run.sh', 'stop'], capture_output=True)
print('fertig', f'{V}/roh-{lang}.mkv')
