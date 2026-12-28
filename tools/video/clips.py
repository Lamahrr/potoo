#!/usr/bin/env python3
# clips.py <scene|all> <de|en|both>: records the showcase clips on Xvfb :148, cuts and encodes them into
# target/video/<scene>-<lang>.{webm,mp4} and <scene>-<lang>-poster.webp. The mouse and keys are in scenes.py.
# (The ad blocker clip `demo` has its own script, take.py.)
import hashlib, http.server, json, os, shutil, ssl, subprocess, sys, threading, time, urllib.request

ROOT = os.path.expanduser('~/Projekte/violet-browser')
HERE, V, D = f'{ROOT}/tools/video', f'{ROOT}/target/video', f'{ROOT}/target/tabs/data'
GO = '/tmp/potoo-clip-go'
FULL = '1280:820:0:20'
# scene: crop of the 1280x860 screen, second shown as the still picture (counted in the finished clip)
SCENES = {'suche': (FULL, 3.2), 'erweiterungen': (FULL, 4.5), 'einstellungen': (FULL, 2.5),
          'schild': (FULL, 2.0),
          'jagd': ('640:410:0:20', 1.6), 'pizza': ('800:512:268:150', 3.0), 'katze': ('800:512:268:150', 2.6)}


def serve(folder, port):
    """The made-up sites over https, with a throwaway certificate that only this test browser accepts."""
    cert = f'{V}/test.pem'
    if not os.path.exists(cert):
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-subj', '/CN=showcase.example',
                        '-addext', 'subjectAltName=DNS:*.example,DNS:vogelkunde.example,DNS:birdnotes.example,DNS:kiosk.example', '-keyout', cert, '-out', cert + '.crt'], check=True, capture_output=True)
        open(cert, 'a').write(open(cert + '.crt').read())
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args): super().__init__(*args, directory=f'{HERE}/{folder}')
        def log_message(self, *args): pass
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); context.load_cert_chain(cert)
    server = http.server.ThreadingHTTPServer(('127.0.0.1', port), Quiet)
    server.handle_error = lambda *args: None      # the browser hangs up when it is stopped
    server.socket = context.wrap_socket(server.socket, server_side=True, do_handshake_on_connect=False)
    threading.Thread(target=server.serve_forever, daemon=True).start()


def run_sh(*args, **env):
    subprocess.run([f'{ROOT}/target/tabs/run.sh', *args], env=dict(os.environ, **env), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def take(scene, lang):
    run_sh('stop'); time.sleep(1)
    shutil.rmtree(D, ignore_errors=True)
    P = f'{D}/potoo-browser-neu'
    os.makedirs(f'{P}/shields'); open(f'{P}/welcomed', 'w').close()
    shutil.copy(f'{ROOT}/target/smoke/engine.dat', f'{P}/shields/'); shutil.copytree(f'{ROOT}/target/smoke/lists', f'{P}/shields/lists')
    env = dict(DIST='dist', EXTRA='--host-resolver-rules=' + ','.join(f'MAP {host}:443 127.0.0.1:{port}' for host, port in (('vogelkunde.example', 9601), ('birdnotes.example', 9602), ('kiosk.example', 9603 if lang == 'de' else 9604))),
               EXTRA2='--ignore-certificate-errors', SPRACHE='de_DE.UTF-8' if lang == 'de' else 'en_US.UTF-8')
    if scene == 'erweiterungen':
        ext = os.path.realpath(f'{HERE}/ext')
        name = ''.join(chr(ord('a') + int(c, 16)) for c in hashlib.sha256(ext.encode()).hexdigest()[:32])
        shutil.copytree(ext, f'{P}/profile/Default/Extensions/{name}/1.0_0')
        open(f'{P}/pinned-extensions.json', 'w').write(f'["{name}"]')
        env['EXT'] = ext
    run_sh('keep', 'https://vogelkunde.example/' if lang == 'de' else 'https://birdnotes.example/', **env)
    for _ in range(60):     # up, and the first page is there
        try:
            if any(t['url'].startswith('https://') and t['title'] and '.example' not in t['title'] for t in json.load(urllib.request.urlopen('http://127.0.0.1:9572/json/list', timeout=1))): break
        except OSError: pass
        time.sleep(0.25)
    time.sleep(1.5)
    if os.path.exists(GO): os.remove(GO)
    mouse = subprocess.Popen(['distrobox', 'enter', 'browserdev', '--', 'python3', f'{HERE}/scenes.py', scene, lang])
    while not os.path.exists(GO):
        if mouse.poll() is not None: sys.exit(f'{scene}-{lang}: the scene stopped before it began')
        time.sleep(0.02)
    raw = f'{V}/roh-{scene}-{lang}.mkv'
    rec = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '1', '-framerate', '30', '-video_size', '1280x860',
                            '-i', ':148', '-c:v', 'ffv1', raw], stdin=subprocess.PIPE)
    time.sleep(1.5)
    os.remove(GO)
    if mouse.wait(): print(f'{scene}-{lang}: FAILED scene')
    rec.communicate(b'q')
    run_sh('stop')
    encoding.append((scene, lang, threading.Thread(target=encode, args=(scene, lang, raw)))); encoding[-1][2].start()


def encode(scene, lang, raw):
    crop, still = SCENES[scene]
    cut = ['ffmpeg', '-y', '-loglevel', 'error', '-ss', '1.5', '-i', raw, '-an', '-vf', f'crop={crop},format=yuv420p']
    out = f'{V}/{scene}-{lang}'
    subprocess.run([*cut, '-c:v', 'libvpx-vp9', '-crf', '36', '-b:v', '0', '-row-mt', '1', '-cpu-used', '2', f'{out}.webm'], check=True, stdin=subprocess.DEVNULL)
    subprocess.run([*cut, '-c:v', 'libx264', '-crf', '26', '-preset', 'slow', '-movflags', '+faststart', f'{out}.mp4'], check=True, stdin=subprocess.DEVNULL)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', str(still), '-i', f'{out}.mp4', '-frames:v', '1', '-c:v', 'libwebp', '-quality', '80', f'{out}-poster.webp'], check=True, stdin=subprocess.DEVNULL)
    print(scene, lang, 'ok', flush=True)


encoding = []
os.makedirs(V, exist_ok=True)
for folder, port in (('voegel/de', 9601), ('voegel/en', 9602), ('kiosk/de', 9603), ('kiosk/en', 9604)): serve(folder, port)
for scene in SCENES if sys.argv[1] == 'all' else sys.argv[1].split(','):
    for lang in ('de', 'en') if sys.argv[2] == 'both' else (sys.argv[2],):
        take(scene, lang)
for *_, thread in encoding: thread.join()
