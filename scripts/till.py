#!/usr/bin/env python3
"""The till (till/www) keeps a copy of itself in the browser (sw.js). The copy is
replaced when its name changes, so the name is made from the files themselves.

  python3 scripts/till.py          check; fails if sw.js or the headers are stale
  python3 scripts/till.py --write  put the right name into sw.js

It also checks that every node and rate source the till asks is allowed by the
Content-Security-Policy in _headers, and nothing else is."""
import hashlib, pathlib, re, sys

W = pathlib.Path(__file__).resolve().parent.parent / 'till' / 'www'
sw = (W / 'sw.js').read_text(encoding='utf-8')
files = ['index.html' if f == './' else f for f in re.findall(r"'([^']+)'", sw[sw.index('const FILES'):sw.index('];')])]
missing = [f for f in files if not (W / f).is_file()]
if missing: sys.exit('sw.js names files that are not there: ' + ', '.join(missing))
page = (W / 'index.html').read_text(encoding='utf-8')
used = [f for f in re.findall(r'(?:src|href)="([^":#]+)"', page) if f != 'icon-180.png']
left_out = [f for f in used if f not in files]
if left_out: sys.exit('the page uses files that sw.js does not keep: ' + ', '.join(left_out))
h = hashlib.sha256()
for f in files: h.update(f.encode() + b'\0' + (W / f).read_bytes())
want = 'till-' + h.hexdigest()[:12]
now = re.search(r"const CACHE = '([^']+)'", sw)[1]
core = (W / 'core.js').read_text(encoding='utf-8')
asked = {u for u in re.findall(r"https://[a-z0-9.-]+", core[core.index('const NETS'):core.index('const BIG')]) if not re.search(r'bscscan|etherscan|basescan|web3\.okx|explorer\.aptoslabs|solscan', u)}
asked |= set(re.findall(r"https://[a-z0-9.-]+", core[core.index('const RATE_SOURCES'):core.index('async function fetchRates')]))
asked.add(re.search(r"const SITE = '([^']+)'", core)[1])          # our own server: the list of payments, Solana, the amount for the printed code
allowed = set(re.findall(r"https://[a-z0-9.-]+", re.search(r'connect-src ([^;]+);', (W / '_headers').read_text())[1]))
if asked != allowed: sys.exit('_headers: missing %s, needless %s' % (sorted(asked - allowed), sorted(allowed - asked)))
if now != want:
    if '--write' not in sys.argv: sys.exit('sw.js is stale: run python3 scripts/till.py --write')
    (W / 'sw.js').write_text(sw.replace(now, want), encoding='utf-8'); print('sw.js:', want)
print('till: %d files, %d hosts, %s' % (len(files), len(asked), want))
