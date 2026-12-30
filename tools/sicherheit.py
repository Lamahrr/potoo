#!/usr/bin/env python3
"""How far is Potoo's Chromium behind Chrome, and is there something to update to?

    tools/sicherheit.py            prints the state
    tools/sicherheit.py --melden   also a desktop notification when an update is ready (for a timer)
    tools/sicherheit.py --ziel     only what to build next: "<CEF version> <version of the cef crate>", or nothing
    tools/sicherheit.py --naechstes          the newest beta of the branch that comes after, or nothing
    tools/sicherheit.py --chromium 160.1.0   the Chromium version in a CEF version

Potoo follows Chrome's extended stable branch (156, 160, 164, ...). CEF only has every other Chromium, so
its newest one gets no fixes as soon as Chrome has moved on. The extended ones get them for eight weeks,
until the next one is there. Never goes back to an older Chromium: that would break the profile.

Exit status: 0 up to date, 1 an update is ready (run tools/update.sh), 2 behind Chrome, but there is
nothing to update to yet, 3 no connection.
"""
import json, re, subprocess, sys, urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'generic-client'})
    return json.load(urllib.request.urlopen(req, timeout=30))


def key(v):
    return [int(p) for p in v.split('+')[0].split('.')]


def day(stamp):
    return date.fromisoformat(stamp[:10])


def history(platform, channel, count):
    """Releases of a channel, oldest first: [(version, day it came)]."""
    url = f'https://versionhistory.googleapis.com/v1/chrome/platforms/{platform}/channels/{channel}/versions/all/releases'
    first = {}
    for release in get(f'{url}?pageSize={count}&order_by=starttime%20desc')['releases']:
        came = day(release['serving']['startTime'])
        first[release['version']] = min(came, first.get(release['version'], came))
    return sorted(first.items(), key=lambda r: key(r[0]))


def major(v):
    return key(v)[0]


def choose(ours, stable, crates, extended):
    """What to build next: (CEF version, crate version), or None. `stable`: {CEF version: Chromium version}."""
    best = None
    for cef in sorted(stable, key=key):
        # Within our branch always (only fixes), to another one only if it is an extended one
        if key(cef) <= key(ours) or (major(cef) != major(ours) and major(cef) not in extended):
            continue
        # The crate only has to know the branch. Its own CEF may be older, but not newer.
        fitting = [c for c in crates if major(c) == major(cef) and key(c.split('+')[1]) <= key(cef)]
        if fitting:
            best = cef, max(fitting, key=key)
    return best


def cef_builds():
    """The official builds. Old ones have another scheme (3.3626.1895.g7001d56): only the new ones, like 158.0.7+g8900448+chromium-…"""
    return [b for b in get('https://cef-builds.spotifycdn.com/index.json')['linux64']['versions'] if re.match(r'\d+\.\d+\.\d+\+', b['cef_version'])]


def cef_crates():
    return [v['num'] for v in get('https://crates.io/api/v1/crates/cef/versions')['versions'] if not v['yanked'] and '+' in v['num'] and '-' not in v['num']]


def chromium_in(cef):
    return next(b['chromium_version'] for b in cef_builds() if b['cef_version'].startswith(cef + '+'))


def main():
    built = (ROOT / '.cef-path').read_text().strip()
    ours_cef = re.search(r'potoo-cef-(\d+\.\d+\.\d+)$', built).group(1)
    try:
        builds = cef_builds()
        chrome = history('linux', 'stable', 60)
        # Only listed for Windows and Mac, but it is the same source code
        long = history('win', 'extended', 60)
        crates = cef_crates()
    except OSError as e:
        print(f'Keine Verbindung: {e}', file=sys.stderr)
        return 3

    full = {b['cef_version'].split('+')[0]: b['chromium_version'] for b in builds}
    stable = {b['cef_version'].split('+')[0]: b['chromium_version'] for b in builds if b['channel'] == 'stable'}
    ours, extended = full[ours_cef], {major(v) for v, _ in long}
    target = choose(ours_cef, stable, crates, extended)

    if '--chromium' in sys.argv:
        print(full[sys.argv[sys.argv.index('--chromium') + 1]])
        return 0
    if '--naechstes' in sys.argv:
        coming = [cef for cef in full if major(cef) == next_extended(ours) and cef not in stable]
        if coming:
            print(max(coming, key=key))
        return 0
    if '--ziel' in sys.argv:
        if target:
            print(*target)
        return 0

    on_extended = major(ours) in extended
    releases = [r for r in long if major(r[0]) == major(ours)] if on_extended else chrome
    newer = [r for r in releases if key(r[0]) > key(ours)]
    print(f'Potoo:   Chromium {ours} (CEF {ours_cef}), ' + ('Langzeit-Zweig' if on_extended else 'kein Langzeit-Zweig: bekommt keine Korrekturen mehr, sobald Chrome weiterzieht'))
    print(f'Chrome:  {chrome[-1][0]} vom {chrome[-1][1]:%d.%m.%Y}')
    if newer:
        print(f'         Seit {newer[0][1]:%d.%m.} ({(date.today() - newer[0][1]).days} Tage) fehlen Potoo die Sicherheitskorrekturen aus '
              f'{len(newer)} Version{"en" if len(newer) > 1 else ""}.')
    if target:
        print(f'Update:  CEF {target[0]} (Chromium {stable[target[0]]}) ist da. tools/update.sh holt es.')
        if '--melden' in sys.argv:
            subprocess.run(['notify-send', '-a', 'Potoo', '-i', 'io.github.lamahrr.Potoo', 'Potoo: Sicherheitsupdate',
                            f'Chromium {stable[target[0]]} ist da. tools/update.sh holt es.'])
        return 1
    if newer:
        print('Update:  Es gibt noch nichts Neueres zum Bauen' + ('.' if on_extended else f', Potoo wartet auf {next_extended(ours)}.'))
        return 2
    print('Update:  Nichts zu tun.')
    return 0


def next_extended(ours):
    return major(ours) // 4 * 4 + 4


if __name__ == '__main__':
    sys.exit(main())
