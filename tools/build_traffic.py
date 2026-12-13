#!/usr/bin/env python3
"""Builds data/traffic.json: main-road graph around the course + FY2021 road traffic census sections.
Run tools/fetch_traffic.sh first. Graph building is adapted from Higashikurume Urban Lab (tools/build_data.py).

Census sections are matched to OpenStreetMap by route number: the published start / end crossing routes give
candidate junctions, and the pair whose route length is closest to the published section length is used.
"""
import collections, csv, heapq, io, itertools, json, math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
C = ROOT / 'tools' / '.cache' / 'traffic'
W0, S0, E0, N0 = 137.325, 34.797, 137.418, 34.866   # analysed area
CITY = '23207'
KX, KY = 111320 * math.cos(math.radians(34.832)), 110950
dist = lambda a, b: math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)
length = lambda g: sum(dist(a, b) for a, b in zip(g, g[1:]))
pt = lambda x, y: (round(x, 7), round(y, 7))
WIDE = (137.300, 34.780, 137.440, 34.885)             # sections are matched on a wider network, then cut to the area
inside = lambda p: W0 <= p[0] <= E0 and S0 <= p[1] <= N0
wide = lambda p: WIDE[0] <= p[0] <= WIDE[2] and WIDE[1] <= p[1] <= WIDE[3]

# ---------- regulation: which road pieces are closed, and in which direction ----------
REG = json.loads((ROOT / 'data' / 'regulation.geojson').read_text())['features']
reg_seg = collections.defaultdict(list)   # (p, q) -> [(regulation id, type, role)]
for f in REG:
    g = [pt(*c) for c in f['geometry']['coordinates']]; p = f['properties']
    for a, b in zip(g, g[1:]):
        reg_seg[a, b].append((p['id'], p['type'], p.get('direction') or '', 'f')); reg_seg[b, a].append((p['id'], p['type'], p.get('direction') or '', 'b'))

# ---------- main-road graph ----------
CLS = {'trunk': 0, 'primary': 1, 'secondary': 2, 'tertiary': 3, 'unclassified': 4, 'residential': 4}
ways = []
for w in json.loads((C / 'ways.json').read_text())['elements']:
    t = w['tags']; h = t['highway'].replace('_link', '')
    if h not in CLS: continue  # motorways are not part of the local network
    g = [pt(p['lon'], p['lat']) for p in w['geometry']]
    if CLS[h] == 4 and not any((a, b) in reg_seg for a, b in zip(g, g[1:])): continue
    ways.append((t, CLS[h], g, '_link' in t['highway']))
# A closure line may run a few metres along a numbered road where it meets a junction (e.g. r-west on Himekaido, which
# stays open with one lane closed). Such stubs do not close the numbered road.
STUB = 15
stub = collections.Counter()
for t, c, g, link in ways:
    if not t.get('ref'): continue
    for a, b in zip(g, g[1:]):
        for r in reg_seg.get((a, b), []): stub[r[0], t['ref']] += dist(a, b)
for t, c, g, link in ways:
    if not t.get('ref'): continue
    for a, b in itertools.chain(zip(g, g[1:]), zip(g[1:], g)):
        if (a, b) in reg_seg:
            drop = [r for r in reg_seg[a, b] if r[1] == 'closed' and stub[r[0], t['ref']] < STUB]
            if drop: print('stub ignored', t['ref'], t.get('name'), drop[0][0], round(stub[drop[0][0], t['ref']], 1), 'm')
            reg_seg[a, b] = [r for r in reg_seg[a, b] if r not in drop]
def reg_key(a, b):
    """Regulations on a -> b: closed ids, one-lane ids with their direction, and permitted direction."""
    return tuple(sorted(reg_seg.get((a, b), [])))
use = collections.Counter(); segs = []
for t, c, g, link in ways:
    cur = []
    for p in g + [None]:
        if p and wide(p): cur.append(p); continue
        if len(cur) > 1: segs.append((t, c, cur, link))
        cur = []
for _, _, g, _ in segs:
    for p in g[1:-1]: use[p] += 2
    use[g[0]] += 1; use[g[-1]] += 1
edges = []
for t, c, g, link in segs:
    cur = [g[0]]
    for i, p in enumerate(g[1:], 1):
        cur.append(p)
        nxt = reg_key(p, g[i + 1]) if i < len(g) - 1 else None
        if use[p] > 2 or nxt is None or nxt != reg_key(g[i - 1], p):
            refs = tuple(r for r in t.get('ref', '').split(';') if r)
            edges.append({'g': cur, 'cls': c, 'name': t.get('name', ''), 'refs': refs, 'one': t.get('oneway') == 'yes' or t.get('junction') == 'roundabout',
                          'lanes': int(t['lanes']) if t.get('lanes', '').isdigit() else None, 'link': link, 'reg': reg_key(cur[0], cur[1])})
            cur = [p]
# largest connected component
adj = collections.defaultdict(set)
for e in edges: adj[e['g'][0]].add(e['g'][-1]); adj[e['g'][-1]].add(e['g'][0])
seen = set(); best = set()
for n in adj:
    if n in seen: continue
    comp = {n}; st = [n]
    while st:
        for q in adj[st.pop()]:
            if q not in comp: comp.add(q); st.append(q)
    seen |= comp
    if len(comp) > len(best): best = comp
edges = [e for e in edges if e['g'][0] in best]

# ---------- census ----------
rows = lambda n: list(csv.reader(io.StringIO((C / n).read_bytes().decode('cp932'))))
K = rows('kasyo23.csv'); ix = {n: i for i, n in enumerate(K[0])}
num = lambda s: float(s) if s.strip() else None
hourly = {}
for z in rows('zkntrf23.csv')[1:]:
    if z[0] != '23000': continue
    a = hourly.setdefault((z[1], z[9]), [0] * 24 + [True])   # z[10]: 1 small, 2 large vehicles
    for k in range(24):
        v = z[11 + k].strip()
        if v: a[(7 + k) % 24] += int(v)
        elif k >= 12: a[24] = False                            # 12-hour survey: no night values
NIGHT = {19: 3.2, 20: 2.5, 21: 1.9, 22: 1.4, 23: 0.95, 0: 0.6, 1: 0.4, 2: 0.35, 3: 0.4, 4: 0.6, 5: 1.2, 6: 2.6}  # assumed split of the published night total
def section(r):
    g = lambda k: r[ix[k]].strip()
    u = g('交通量／調査単位区間番号'); d8 = g('上り／交通量観測年月日'); at = g('上り／観測地点交通調査基本区間番号')
    v24 = num(g('２４時間自動車類交通量（上下合計）／合計（台）'))
    out = {'ref': g('路線番号'), 'route': g('路線名'), 'from': g('起点側／路線名等'), 'to': g('終点側／路線名等'), 'km': num(g('区間延長（ｋｍ）')),
           'point': g('上り／交通量観測地点地名'), 'date': d8 or None, 'lanes': int(g('車線数')),
           # observed in the FY2021 survey / not observed (value published from another survey or estimated) / no volume published
           'kind': 'none' if v24 is None else 'observed' if g('上り／令和３年度調査交通量観測・非観測の別') == '1' else 'estimated',
           'reused': g('上り／個別調査結果活用の別') == '1', 'here': at == r[0],
           'congestion': num(g('混雑度')), 'v12': num(g('昼間１２時間自動車類交通量（上下合計）／合計（台）')), 'v24': v24, 'largePct': num(g('昼間１２時間大型車混入率（％）')),
           'speed': {k: [num(g(f'{t}／{d}／旅行速度／合計（ｋｍ／ｈ）')) for d in ('上り', '下り')] for k, t in (('peak', '朝夕（混雑時）'), ('off', '昼間（非混雑時）'))}}
    if v24 is None: return out
    for key, d, n in (('up', '上り', '1'), ('down', '下り', '2')):
        src = hourly[u, n]; a = src[:24]; v12 = num(g(f'{d}／昼間１２時間自動車類交通量／合計（台）')); vd = num(g(f'{d}／２４時間自動車類交通量／合計（台）'))
        assert sum(a[7:19]) == v12, (r[0], d, sum(a[7:19]), v12)
        if not src[24]:
            night = vd - v12; s = sum(NIGHT.values())
            for h, w in NIGHT.items(): a[h] = round(night * w / s)
            a[19] += round(vd - sum(a))
        out[key] = a
    out['night'] = 'published' if hourly[u, '1'][24] and hourly[u, '2'][24] else 'assumed'
    return out
SECT = {r[0]: section(r) for r in K[1:] if r[ix['市区町村コード']] == CITY}
refOf = {}
for s in SECT.values(): refOf[s['route']] = s['ref']

# ---------- match sections to edges ----------
by_ref = collections.defaultdict(list)
for i, e in enumerate(edges):
    for r in e['refs']: by_ref[r].append(i)
nodes_of = {r: {p for i in l for p in (edges[i]['g'][0], edges[i]['g'][-1])} for r, l in by_ref.items()}
def route(ref, src, goals):
    """Shortest path on one route. One-way pieces may be walked backwards (dual carriageways); returns {goal: (metres, [(edge, dir)])}."""
    out = collections.defaultdict(list)
    for i in by_ref[ref]:
        e = edges[i]; L = length(e['g'])
        out[e['g'][0]].append((e['g'][-1], L, i, 0)); out[e['g'][-1]].append((e['g'][0], L, i, 1))
    D = {src: 0}; via = {}; q = [(0, src)]; done = set()
    while q:
        d, u = heapq.heappop(q)
        if u in done: continue
        done.add(u)
        for v, L, i, k in out[u]:
            c = L * (1.02 if edges[i]['one'] and k else 1)
            if d + c < D.get(v, 1e9): D[v] = d + c; via[v] = (u, i, k); heapq.heappush(q, (D[v], v))
    res = {}
    for g in goals:
        if g not in D or g == src: continue
        p = []; n = g
        while n != src: u, i, k = via[n]; p.append((i, k)); n = u
        res[g] = (sum(length(edges[i]['g']) for i, _ in p), p[::-1])
    return res
order = [r[0] for r in K[1:] if r[0] in SECT]
unit = lambda s: (SECT[s]['ref'], SECT[s]['v12'], SECT[s]['kind'])
match = {}; report = []; todo = list(order)
# single sections first; what is left is tried as chains of 2-4 consecutive sections that share one observation
for n in (1, 2, 3, 4):
    for at0 in range(len(order) - n + 1):
        ch = order[at0:at0 + n]
        if any(c not in todo for c in ch) or len({unit(c) for c in ch}) > 1 or any(SECT[a]['to'] != SECT[b]['from'] for a, b in zip(ch, ch[1:])): continue
        s = SECT[ch[0]]; R = s['ref']; A, B = refOf.get(s['from']), refOf.get(SECT[ch[-1]]['to'])
        if R not in by_ref or not A or not B or not all(SECT[c]['km'] for c in ch): continue
        ja, jb = nodes_of[R] & nodes_of.get(A, set()), nodes_of[R] & nodes_of.get(B, set())
        target = sum(SECT[c]['km'] for c in ch) * 1000; tol = max(160, target * .12); cand = []
        for a in ja:
            for b, (d, p) in route(R, a, jb).items():
                if abs(d - target) < tol: cand.append((abs(d - target), a, b, d, p))
        if not cand: continue
        err, a, b, d, p = min(cand, key=lambda c: c[0])
        # the same two routes can meet more than once: several equally good places = ambiguous, leave unmatched
        amb = [c for c in cand if c[0] < err + 60 and dist(c[1], a) > 150]
        report.append((ch, s['route'], s['from'], SECT[ch[-1]]['to'], s['kind'], round(target), round(d), len(amb)))
        if amb and err > 40: continue
        for c in ch: todo.remove(c)
        pos = 0; bound = list(itertools.accumulate(SECT[c]['km'] * 1000 * d / target for c in ch))
        for i, k in p:
            L = length(edges[i]['g']); mid = pos + L / 2; pos += L
            sid = ch[next((j for j, x in enumerate(bound) if mid < x), n - 1)]
            match.setdefault((i, k), []).append((err / target + (n - 1), sid, 'down'))
for r in report: print(*r)
for i, e in enumerate(edges):
    e['sec'] = [None, None]; e['way'] = [None, None]
    got = min(((*m, k) for k in (0, 1) for m in match.get((i, k), [])), default=None)
    if got: e['sec'] = [got[1]] * 2; e['way'] = ['down', 'up'] if got[3] == 0 else ['up', 'down']
# the other carriageway of a matched one-way piece: same route, opposite bearing, at most 35 m away
def near(p, g):
    best = 1e9, None
    for a, b in zip(g, g[1:]):
        ax, ay, bx, by = (a[0] - p[0]) * KX, (a[1] - p[1]) * KY, (b[0] - p[0]) * KX, (b[1] - p[1]) * KY
        dx, dy = bx - ax, by - ay; q = dx * dx + dy * dy
        t = max(0, min(1, -(ax * dx + ay * dy) / q)) if q else 0
        best = min(best, (math.hypot(ax + t * dx, ay + t * dy), (dx, dy)), key=lambda v: v[0])
    return best
def midway(g):
    h = length(g) / 2
    for a, b in zip(g, g[1:]):
        L = dist(a, b)
        if h <= L: f = h / (L or 1); return (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f), ((b[0] - a[0]) * KX, (b[1] - a[1]) * KY)
        h -= L
done_one = [e for e in edges if e['one'] and e['sec'][0] and not e['link']]
for e in edges:
    if not e['one'] or e['sec'][0] or not e['refs'] or e['link']: continue
    p, v = midway(e['g']); c = []
    for f in done_one:
        if not set(e['refs']) & set(f['refs']): continue
        d, w = near(p, f['g'])
        if d < 35 and v[0] * w[0] + v[1] * w[1] < 0: c.append((d, f['sec'][0], 'up' if f['way'][0] == 'down' else 'down'))
    if c: _, sid, way = min(c); e['sec'] = [sid] * 2; e['way'] = [way, 'up' if way == 'down' else 'down']
edges = [e for e in edges if inside(e['g'][0]) or inside(e['g'][-1])]

# ---------- merge chains through degree-2 nodes ----------
def flip(reg): return tuple(sorted((i, t, d, 'b' if r == 'f' else 'f') for i, t, d, r in reg))
def rev(e): return {**e, 'g': e['g'][::-1], 'sec': e['sec'][::-1], 'way': e['way'][::-1], 'reg': flip(e['reg'])}
key = lambda e: (e['cls'], e['name'], e['one'], tuple(e['sec']), tuple(e['way']), e['reg'])
changed = True
while changed:
    changed = False
    at = collections.defaultdict(list)
    for e in edges: at[e['g'][0]].append(e); at[e['g'][-1]].append(e)
    for p, es in at.items():
        if len(es) != 2 or es[0] is es[1]: continue
        for a, b in (es, es[::-1]):
            if a.get('gone') or b.get('gone'): break
            x = a if a['g'][-1] == p else None if a['one'] else rev(a)
            y = b if b['g'][0] == p else None if b['one'] else rev(b)
            if x and y and key(x) == key(y) and x['g'][0] != y['g'][-1]:
                a['gone'] = b['gone'] = True
                edges.append({**{k: v for k, v in x.items() if k != 'gone'}, 'g': x['g'] + y['g'][1:], 'lanes': x['lanes'] or y['lanes']}); changed = True
                break
    edges = [e for e in edges if not e.get('gone')]

# ---------- output ----------
def simplify(g, tol=1.2):
    if len(g) < 3: return g
    a, b = g[0], g[-1]; L = dist(a, b) or 1e-9; far, k = 0, 0
    for i, p in enumerate(g[1:-1], 1):
        d = abs((b[0] - a[0]) * KX * (a[1] - p[1]) * KY - (a[0] - p[0]) * KX * (b[1] - a[1]) * KY) / L if a != b else dist(a, p)
        if d > far: far, k = d, i
    return simplify(g[:k + 1], tol)[:-1] + simplify(g[k:], tol) if far > tol else [a, b]
def compass(a, b): return ['東', '北東', '北', '北西', '西', '南西', '南', '南東'][round(math.degrees(math.atan2((b[1] - a[1]) * KY, (b[0] - a[0]) * KX)) / 45) % 8]
def closure(e):
    """Per direction: regulation ids that close it / take one lane. An 'open ... forward' line keeps that direction passable."""
    out = []
    for k in (0, 1):
        reg = e['reg'] if k == 0 else flip(e['reg'])
        ok = any(t == 'open' and (d == 'both' or (d == 'forward' and r == 'f')) for _, t, d, r in reg)
        shut = [i for i, t, _, _ in reg if t == 'closed']
        one = [i for i, t, _, r in reg if t == 'one-lane' and r == 'f']  # the official map: eastbound (line direction)
        out.append({'closed': [] if ok else shut, 'lane': one})
    return out
edges.sort(key=lambda e: (e['cls'], e['name'], e['g'][0]))
nodes = {}; E = []
for i, e in enumerate(edges):
    g = simplify(e['g']); a, b = (nodes.setdefault(p, len(nodes)) for p in (g[0], g[-1]))
    s = e['sec'][0] or e['sec'][1]; cl = closure(e)
    o = {'id': i, 'a': a, 'b': b, 'cls': e['cls'], 'name': e['name'], 'ref': ';'.join(e['refs']), 'one': int(e['one']), 'lanes': SECT[s]['lanes'] if s else e['lanes'] or 2,
         'sec': s, 'fwd': e['way'][0] or ({'up': 'down', 'down': 'up'}.get(e['way'][1])), 'dir': [compass(g[0], g[-1]), compass(g[-1], g[0])],
         'len': round(length(e['g']), 1), 'g': [[round(x, 6), round(y, 6)] for x, y in g]}
    if any(c['closed'] or c['lane'] for c in cl):
        o['reg'] = cl
        # lanes that stay open under the one-lane regulation, relative to the lanes behind the census capacity
        if any(c['lane'] for c in cl): o['laneLeft'] = ((e['lanes'] or 4) / 2 - 1) / (o['lanes'] / 2)
    E.append(o)
deg = collections.Counter(n for e in E for n in (e['a'], e['b']))
edge_of_box = lambda p: not inside(p) or min((p[0] - W0) * KX, (E0 - p[0]) * KX, (p[1] - S0) * KY, (N0 - p[1]) * KY) < 250
gate = [i for p, i in nodes.items() if deg[i] == 1 and edge_of_box(p)]
try: SIG = [((e['lon'], e['lat']), e['tags']['name']) for e in json.loads((C / 'sig.json').read_text())['elements']]
except ValueError: SIG = []; print('warning: no signal names (sig.json missing), using poi.geojson only')
for f in json.loads((ROOT / 'data' / 'poi.geojson').read_text())['features']:
    if f['properties']['kind'] == 'intersection': SIG.append((tuple(f['geometry']['coordinates']), f['properties'].get('name_ja') or f['properties']['name']))
jn = {}
for p, i in nodes.items():
    d, n = min((dist(p, q), n) for q, n in SIG)
    if d < 45: jn[i] = n
used = sorted({e['sec'] for e in E if e['sec']})
km = lambda f: round(sum(e['len'] for e in E if f(e)) / 1000, 1)
print('edges', len(E), 'nodes', len(nodes), 'gateways', len(gate), 'km', km(lambda e: 1), 'matched sections', len(used))
print('km by data', {k: km(lambda e: (SECT[e['sec']]['kind'] if e['sec'] else 'unmatched' if e['ref'] else 'no census') == k) for k in ('observed', 'estimated', 'none', 'unmatched', 'no census')})
print('regulated edges', [(e['id'], e['name'] or e['cls'], e['sec'], e['dir'][0], e['reg']) for e in E if 'reg' in e])
for e in E:
    if e['ref'] and not e['sec']: print('  unmatched', e['ref'], e['name'], round(e['len']), e['g'][0], e['g'][-1], e['one'])
s = json.dumps({'area': [W0, S0, E0, N0], 'names': jn, 'nodes': [[round(x, 6), round(y, 6)] for x, y in nodes], 'gateways': gate, 'edges': E, 'sections': {k: SECT[k] for k in used}}, ensure_ascii=False, separators=(',', ':'))
(ROOT / 'data' / 'traffic.json').write_text(s); print('traffic.json', len(s) // 1024, 'KB')
