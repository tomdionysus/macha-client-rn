"""Turn `pm dump-profiles` text (profman's dump) into baseline-prof.txt rules."""
import re, sys
PRIM = {'void':'V','boolean':'Z','byte':'B','char':'C','short':'S','int':'I','long':'J','float':'F','double':'D'}
def desc(t):
    t = t.strip(); dims = 0
    while t.endswith('[]'): t = t[:-2]; dims += 1
    return '[' * dims + (PRIM.get(t) or 'L' + t.replace('.', '/') + ';')
SEC = {'hot methods:':'H', 'startup methods:':'S', 'post startup methods:':'P'}
methods, classes, order = {}, set(), []
section = None
meth = re.compile(r'^(\S+) (\S+)\.([^.(]+)\(([^)]*)\)')
for raw in open(sys.argv[1], encoding='utf-8', errors='replace'):
    line = raw.strip()
    if not raw.startswith('\t'): section = None; continue
    if line in SEC: section = SEC[line]; continue
    if line in ('classes:', 'classes-no-preload:'): section = 'C' if line == 'classes:' else None; continue
    if not raw.startswith('\t\t') or section is None: continue
    for item in [line.rstrip(',').rstrip()]:
        if section == 'C':
            if item: classes.add('L' + item.replace('.', '/') + ';')
            continue
        item = re.sub(r'\[[^\]]*\]$', '', item.strip())
        m = meth.match(item)
        if not m: continue
        ret, cls, name, params = m.groups()
        key = f"{desc(cls)}->{name}({''.join(desc(p) for p in params.split(',') if p.strip())}){desc(ret)}"
        if key not in methods: methods[key] = set(); order.append(key)
        methods[key].add(section)
out = open(sys.argv[2], 'w')
for k in order:
    f = methods[k]; out.write(''.join(c for c in 'HSP' if c in f) + k + '\n')
for c in sorted(classes): out.write(c + '\n')
print(len(order), 'methods,', len(classes), 'classes', file=sys.stderr)
