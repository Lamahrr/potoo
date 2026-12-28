# measure.py <profile-folder> [kill]: the processes of one browser (profile in the command line or, for
# Potoo, XDG_DATA_HOME in the environment) and all below them. Prints "count MB" of PSS, or kills them.
import os, signal, sys
P, kill, detail, net = sys.argv[1], sys.argv[2:3] == ['kill'], sys.argv[2:3] == ['detail'], sys.argv[2:3] == ['net']
def read(pid, name):
    try: return open(f'/proc/{pid}/{name}', 'rb').read()
    except OSError: return b''
pids = [p for p in os.listdir('/proc') if p.isdigit()]
# Never this script or what started it
mine, p = set(), str(os.getpid())
while p not in ('0', ''):
    mine.add(p); stat = read(p, 'stat'); p = stat.rsplit(b')', 1)[1].split()[1].decode() if stat else ''
roots = {p for p in pids if p not in mine and (f'--user-data-dir={P}'.encode() in read(p, 'cmdline') or f'XDG_DATA_HOME={P}'.encode() in read(p, 'environ').split(b'\0'))}
kids = {}
for p in pids:
    stat = read(p, 'stat')
    if stat: kids.setdefault(stat.rsplit(b')', 1)[1].split()[1].decode(), []).append(p)
seen, todo = set(), list(roots)
while todo:
    p = todo.pop()
    if p not in seen and p not in mine: seen.add(p); todo += kids.get(p, [])
if kill:
    for p in seen:
        try: os.kill(int(p), signal.SIGTERM)
        except OSError: pass
    sys.exit()
if net:
    # What the network service read from its sockets and files, in MB
    total = 0
    for p in seen:
        if b'network.mojom.NetworkService' in read(p, 'cmdline'):
            total += next((int(l.split()[1]) for l in read(p, 'io').decode().splitlines() if l.startswith('rchar:')), -10**12)
    print(total // 1048576)
    sys.exit()
if detail:
    import re, json
    path = os.path.join(os.environ.get('OUT', '.'), 'types.json'); types = json.load(open(path)) if os.path.exists(path) else {}
    for p in sorted(seen, key=int):
        pss = next((int(l.split()[1]) for l in read(p, 'smaps_rollup').decode().splitlines() if l.startswith('Pss:')), 0)
        cmd = read(p, 'cmdline').replace(b'\0', b' ').decode(errors='replace')
        kind = re.search(r'--type=(\S+)', cmd); sub = re.search(r'--utility-sub-type=(\S+)', cmd)
        print(f"{pss // 1024:6} MB  {types.get(p, '?'):10} {(kind.group(1) if kind else 'main/' + cmd[:30])} {sub.group(1) if sub else ''}")
total = sum(next((int(l.split()[1]) for l in read(p, 'smaps_rollup').decode().splitlines() if l.startswith('Pss:')), 0) for p in seen)
print(len(seen), total // 1024)
