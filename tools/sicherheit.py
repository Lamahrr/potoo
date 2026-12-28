#!/usr/bin/env python3
"""How far is Potoo's Chromium behind Chrome, and is there something to update to?

    tools/sicherheit.py            prints the state
    tools/sicherheit.py --melden   also a desktop notification when an update is ready (for a timer)

Exit status: 0 up to date, 1 an update is ready (run tools/update.sh), 2 behind Chrome, but there is no
stable CEF for a newer Chromium yet, 3 no connection.
"""
import json, re, subprocess, sys, urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'generic-client'})
    return json.load(urllib.request.urlopen(req, timeout=30))


def key(v):
    return [int(p) for p in v.split('.')]


def day(stamp):
    return date.fromisoformat(stamp[:10])


def main():
    notify = '--melden' in sys.argv
    lock = (ROOT / 'Cargo.lock').read_text()
    crate = re.search(r'name = "cef"\nversion = "([^"]+)"', lock).group(1)
    ours_cef = crate.split('+')[1]
    try:
        builds = get('https://cef-builds.spotifycdn.com/index.json')['linux64']['versions']
        chrome = get('https://versionhistory.googleapis.com/v1/chrome/platforms/linux/channels/stable/versions/all/releases'
                     '?pageSize=60')['releases']
        newest_crate = get('https://crates.io/api/v1/crates/cef')['crate']['max_stable_version']
    except OSError as e:
        print(f'Keine Verbindung: {e}')
        return 3

    # Old builds have another scheme (3.3626.1895.g7001d56): only the new ones, like 158.0.7+g8900448+chromium-…
    builds = [b for b in builds if re.match(r'\d+\.\d+\.\d+\+', b['cef_version'])]
    full = {b['cef_version'].split('+')[0]: b for b in builds}
    ours = full[ours_cef]['chromium_version']
    stable = sorted({b['cef_version'].split('+')[0] for b in builds if b['channel'] == 'stable'}, key=key)
    beta = sorted({b['cef_version'].split('+')[0] for b in builds if b['channel'] == 'beta'}, key=key)
    newest_cef = stable[-1]

    releases = sorted(((r['version'], day(r['serving']['startTime'])) for r in chrome), key=lambda r: key(r[0]))
    newer = [r for r in releases if key(r[0]) > key(ours)]
    same = [r for r in releases if key(r[0])[:3] == key(ours)[:3] and key(r[0]) <= key(ours)]
    today = date.today()

    print(f'Potoo:   Chromium {ours} (CEF {ours_cef})')
    if newer:
        first = newer[0][1]
        print(f'Chrome:  {releases[-1][0]} vom {releases[-1][1]:%d.%m.%Y}. Seit {first:%d.%m.} ({(today - first).days} Tage) '
              f'{len(newer)} neuere Chrome-Version{"en" if len(newer) > 1 else ""}, deren Sicherheitskorrekturen Potoo fehlen.')
    else:
        print(f'Chrome:  {releases[-1][0]}, Potoo ist auf dem Stand von Chrome.')
    if same:
        print(f'         Potoos Chromium kam bei Chrome am {same[-1][1]:%d.%m.%Y}.')

    if key(newest_cef) > key(ours_cef):
        if newest_crate.split('+')[-1] == newest_cef:
            print(f'Update:  CEF {newest_cef} (Chromium {full[newest_cef]["chromium_version"]}) ist da. tools/update.sh holt es.')
            if notify:
                subprocess.run(['notify-send', '-a', 'Potoo', '-i', 'io.github.lamahrr.Potoo', 'Potoo: Sicherheitsupdate',
                                f'Chromium {full[newest_cef]["chromium_version"]} ist da. tools/update.sh holt es.'])
            return 1
        print(f'Update:  CEF {newest_cef} ist da, aber cef-rs noch nicht (neueste Kiste: {newest_crate}). Warten.')
        return 2
    upcoming = [v for v in beta if key(v) > key(ours_cef)]
    if newer:
        hint = f', als Nächstes kommt {upcoming[-1].split(".")[0]} (jetzt Beta)' if upcoming else ''
        print(f'Update:  Kein neueres stabiles CEF{hint}. Potoo ist so aktuell, wie es geht.')
        return 2
    print('Update:  Nichts zu tun.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
