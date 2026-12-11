"""Static checks: syntax of every script, HTML structure, ids, handlers.
Needs Node on the PATH.   python3 tests/static_check.py"""
import re, os, sys, subprocess, collections

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)
html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
ok = True
def report(name, good, info=''):
    global ok
    ok &= bool(good)
    print(('PASS ' if good else 'FAIL ') + name + ('' if good or info == '' else '  -> ' + str(info)))

srcs = re.findall(r'<script src="(js/[^"]+)"', html)
inline = re.findall(r'<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>', html, re.S)
report('no inline scripts left in index.html', not [b for b in inline if b.strip()])
js = {}
for rel in srcs + ['sw.js']:
    path = os.path.join(ROOT, rel)
    report(f'{rel} exists', os.path.exists(path))
    if not os.path.exists(path): continue
    js[rel] = open(path, encoding='utf-8').read()
    r = subprocess.run(['node', '--check', path], capture_output=True, text=True)
    report(f'{rel} syntax', r.returncode == 0, r.stderr[:300])

app_js = '\n'.join(v for k, v in js.items() if k != 'sw.js')
body = re.sub(r'<script.*?</script>', '', html, flags=re.S)
o, c = len(re.findall(r'<div\b', body)), len(re.findall(r'</div>', body))
report(f'<div> balanced ({o}/{c})', o == c)
ids = re.findall(r'\bid="([^"]+)"', body)
dups = [k for k, v in collections.Counter(ids).items() if v > 1]
report('no duplicate ids', not dups, dups)
known = set(ids) | set(re.findall(r"id=\"([^\"'+]+)\"", app_js)) | set(re.findall(r"\.id\s*=\s*'([^']+)'", app_js))
missing = sorted({m for m in re.findall(r"getElementById\('([^']+)'\)", app_js) if m not in known})
report('every getElementById target exists', not missing, missing)
# top-level function declarations (column 0) must be unique across all files
decl = re.findall(r'^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(', app_js, re.M)
dd = [k for k, v in collections.Counter(decl).items() if v > 1]
report('no function declared twice', not dd, dd)
alldecl = set(re.findall(r'(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(', app_js))
calls = set(re.findall(r'on\w+="\s*([A-Za-z_$][\w$]*)\s*\(', html + app_js))
undef = sorted(x for x in calls if x not in alldecl and x not in ('document', 'event', 'this', 'window', 'setTimeout'))
report('inline handlers call defined functions', not undef, undef)
sw = js.get('sw.js', '')
uncached = [s for s in srcs if './' + s not in sw]
report('service worker precaches every script', not uncached, uncached)
report('service worker precaches the stylesheet', './css/app.css' in sw)
print('\nALL PASSED' if ok else '\nSOME CHECKS FAILED')
sys.exit(0 if ok else 1)
