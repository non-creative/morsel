"""Sync pulls whole tables even past Supabase's row limit (1,000 per request
by default), without duplicates or losing local entries.   python3 tests/e2e_sync_paging.py"""
import json, os, sys, threading, functools, http.server, socketserver, urllib.parse, datetime
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)
http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
srv = socketserver.TCPServer(('127.0.0.1', 0), H); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

start = datetime.date(2025, 1, 1)
LOGS = [{'id': str(1700000000000 + i), 'ts': 1700000000000 + i, 'date': (start + datetime.timedelta(days=i // 5)).isoformat(),
         'meal': ['breakfast', 'lunch', 'dinner', 'snacks'][i % 4], 'name': f'Food {i}', 'barcode': '', 'cal': 100 + i % 7,
         'prot': 5, 'carbs': 10, 'fat': 2, 'fiber': 0, 'sugar': 0, 'sodium': 0, 'serving': '100', 'unit': 'g', 'scanned': False}
        for i in range(2500)]
FOODS = [{'id': f'f_{i:05d}', 'barcode': '', 'name': f'Library food {i}', 'refsize': 100, 'unit': 'g', 'cal': 100,
          'prot': 1, 'carbs': 1, 'fat': 1, 'fiber': 0, 'sodium': 0, 'updated_at': 1} for i in range(1200)]
MAX = 1000
reqs = []
def route(r):
    u = r.request.url
    if u.startswith(f'http://127.0.0.1:{port}'): return r.continue_()
    if 'supabase.co/rest/v1/' in u and r.request.method == 'GET':
        p = urllib.parse.urlparse(u); table = p.path.split('/')[-1]; q = dict(urllib.parse.parse_qsl(p.query))
        rows = {'morsel_logs': LOGS, 'morsel_foods': FOODS}.get(table)
        if rows is None: return r.fulfill(status=404, body='{}')
        off = int(q.get('offset', 0)); lim = min(int(q.get('limit', 10 ** 9)), MAX)
        reqs.append(table)
        return r.fulfill(status=200, content_type='application/json', body=json.dumps(rows[off:off + lim]))
    if 'supabase.co' in u: return r.fulfill(status=201, content_type='application/json', body='[]')
    return r.fulfill(status=503, body='')

results = []
def check(n, c, i=''):
    results.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + ('' if c or i == '' else '  -> ' + str(i)[:300]))

with sync_playwright() as p:
    b = p.chromium.launch(); c = b.new_context(service_workers='block'); c.route('**/*', route); pg = c.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'http://127.0.0.1:{port}/index.html'); pg.evaluate('storageReady')
    pg.evaluate("""(first) => { const s = mkState();
        for (const r of first) { s.days[r.date] = s.days[r.date] || {meals:{breakfast:[],lunch:[],dinner:[],snacks:[]}}; s.days[r.date].meals[r.meal].push({name:r.name, cal:r.cal, ts:r.ts}); }
        s.days['2030-01-01'] = {meals:{breakfast:[{name:'Local only', cal:50, ts:1900000000000}],lunch:[],dinner:[],snacks:[]}};
        saveState(s); saveLibrary([{id:'f_local', name:'Local food', refsize:100, unit:'g', cal:1}]);
        saveSupabaseConfig({url:'https://demo.supabase.co', key:'ANON', logsTable:'morsel_logs', foodsTable:'morsel_foods'}); }""", LOGS[:300])
    pg.evaluate('pullFromCloud()'); pg.wait_for_timeout(2500)
    count = lambda: pg.evaluate("Object.values(getState().days).reduce((a,d)=>a+Object.values(d.meals).reduce((x,m)=>x+m.length,0),0)")
    check('all 2,500 cloud entries + 1 local entry after one pull', count() == 2501, count())
    check('library: all 1,200 cloud foods + local food', len(pg.evaluate('getLibrary()')) == 1201)
    check('paged: 3 full pages + 1 empty page for logs', reqs.count('morsel_logs') == 4, reqs)
    pg.evaluate('pullFromCloud()'); pg.wait_for_timeout(2000)
    check('second pull adds nothing', count() == 2501, count())
    check('no JS errors', not errs, errs)
    b.close()
print(f'\n{sum(results)}/{len(results)} passed')
sys.exit(0 if all(results) else 1)
