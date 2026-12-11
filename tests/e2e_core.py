import json, sys, os, threading, functools, http.server, socketserver, datetime
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)
SHOTS = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, 'screenshots')
os.makedirs(SHOTS, exist_ok=True)
Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
Handler.log_message = lambda *a: None
srv = socketserver.TCPServer(('127.0.0.1', 0), Handler)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{port}/index.html'

results = []
def check(name, cond, info=''):
    results.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (('  -> ' + str(info)) if (info and not cond) else ''))

ZX_STUB = 'window.ZXing={DecodeHintType:{},BarcodeFormat:{},BrowserMultiFormatReader:function(){}};window.__zxLoads=(window.__zxLoads||0)+1;'
zx_requests = []

def route_all(route):
    url = route.request.url
    if url.startswith(f'http://127.0.0.1:{port}'):
        return route.continue_()
    if 'jsdelivr' in url:
        zx_requests.append(url)
        return route.fulfill(status=200, content_type='application/javascript', body=ZX_STUB)
    if 'supabase.co' in url:
        return route.fulfill(status=200, content_type='application/json', body='[]')
    if 'fonts.g' in url:
        return route.fulfill(status=200, content_type='text/css', body='')
    return route.fulfill(status=503, body='blocked in test')

today = datetime.date.today().isoformat()
OLD = {
  'ns3': json.dumps({'goals': {'cal': 2100, 'prot': 170, 'carbs': 210, 'fat': 70, 'fiber': 32},
                     'days': {today: {'meals': {'breakfast': [{'name': 'Kwark (old app)', 'cal': 123, 'prot': 20, 'carbs': 8, 'fat': 0.5, 'serving': '200', 'unit': 'g', 'ts': 1}],
                                                'lunch': [], 'dinner': [], 'snacks': []}}},
                     'plans': {}}),
  'ns3_foods': json.dumps([{'id': 'f1', 'name': 'Kwark', 'refsize': 100, 'unit': 'g', 'cal': 62, 'prot': 10, 'carbs': 4, 'fat': 0.2}]),
  'ns3_supabase': json.dumps({'url': 'https://demo.supabase.co', 'key': 'anon'}),
  'ns3_theme': 'dark',
  'ns3_gemini_key': 'KEY123',
}

with sync_playwright() as p:
    b = p.chromium.launch()

    # ── 1. Upgrade from NutriScan: data is migrated ──
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    ctx.route('**/*', route_all)
    errors = []
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'blocked in test' not in m.text and '503' not in m.text else None)
    page.goto(f'http://127.0.0.1:{port}/manifest.webmanifest')
    page.evaluate('o => { localStorage.clear(); for (const k in o) localStorage.setItem(k, o[k]); }', OLD)
    page.goto(BASE)
    page.wait_for_timeout(1200)
    ls = page.evaluate('() => Object.assign({}, localStorage)')
    check('migration: diary copied', page.evaluate('storageReady.then(()=>getState().goals.cal)') == 2100)
    check('migration: library copied', 'Kwark' in json.dumps(page.evaluate('getLibrary()')))
    sb = json.loads(ls.get('morsel_supabase', '{}'))
    check('migration: existing sync kept on old tables', sb.get('logsTable') == 'nutriscan_logs' and sb.get('foodsTable') == 'nutriscan_foods', sb)
    check('migration: old keys left intact', 'ns3' in ls and 'ns3_foods' in ls)
    check('migration: gemini key + theme', ls.get('morsel_gemini_key') == 'KEY123' and ls.get('morsel_theme') == 'dark')
    check('dark theme applied from migrated pref', page.evaluate("document.documentElement.getAttribute('data-theme')") == 'dark')
    check('old diary entry shows on Today', 'Kwark (old app)' in page.inner_text('#meals-wrap'))
    check('title + top bar say Morsel', page.title() == 'Morsel' and page.inner_text('.topbar-title') == 'Morsel')
    check('no NutriScan text visible', 'nutriscan' not in page.inner_text('body').lower())
    page.screenshot(path=f'{SHOTS}/today-dark.png')
    # second load must not re-run migration over newer data
    page.evaluate("localStorage.setItem('ns3_theme','light')")
    page.reload(); page.wait_for_timeout(500)
    check('migration runs once', page.evaluate("localStorage.getItem('morsel_theme')") == 'dark')
    check('no JS errors (upgrade path)', not errors, errors)
    ctx.close()

    # ── 2. Fresh install ──
    zx_requests.clear()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, accept_downloads=True)
    ctx.route('**/*', route_all)
    errors = []
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and '503' not in m.text else None)
    page.goto(BASE, wait_until='domcontentloaded')
    check('ZXing not loaded before first paint', page.evaluate('typeof ZXing') == 'undefined')
    page.wait_for_timeout(2500)
    check('ZXing preloaded when idle', page.evaluate('typeof ZXing') == 'object' and page.evaluate('window.__zxLoads') == 1)
    page.evaluate("localStorage.setItem('morsel_theme','light')"); page.reload(); page.wait_for_timeout(800)

    # manifest + icons
    man = page.evaluate("fetch(document.querySelector('link[rel=manifest]').href).then(r=>r.json())")
    check('manifest loads, name Morsel', man['name'] == 'Morsel')
    st = page.evaluate("Promise.all(['icons/icon.svg','icons/icon-192.png','icons/icon-512.png','icons/apple-touch-icon.png','icons/favicon-32.png'].map(u=>fetch(u).then(r=>r.status)))")
    check('all icon files served', st == [200] * 5, st)
    sw = page.evaluate("navigator.serviceWorker.getRegistration().then(r=>r && (r.active||r.installing||r.waiting) ? (r.active||r.installing||r.waiting).scriptURL : null)")
    check('service worker registered', sw and sw.endswith('/sw.js'), sw)
    page.wait_for_timeout(1000)
    cached = page.evaluate("caches.keys().then(ks=>Promise.all(ks.map(k=>caches.open(k).then(c=>c.keys()).then(rs=>[k, rs.map(r=>r.url)]))))")
    names = [c[0] for c in cached]; urls = [u for c in cached for u in c[1]]
    check('one cache, named morsel-shell-v3', names == ['morsel-shell-v3'], names)
    check('app scripts and styles precached', all(any(u.endswith(f) for u in urls) for f in ['js/core.js', 'js/app.js', 'css/app.css']), urls)
    check('icons + ZXing precached', any(u.endswith('icon-512.png') for u in urls) and any('zxing' in u for u in urls), urls)

    # manual add scaling: 370 kcal/100 g x 150 g x 2 = 1110
    page.evaluate("openAddSheet('lunch')"); page.wait_for_timeout(400)
    page.fill('#add-name', 'Granola')
    page.fill('#add-ref-size', '100'); page.fill('#add-cal-ref', '370'); page.fill('#add-prot-ref', '10')
    page.fill('#add-carbs-ref', '60'); page.fill('#add-fat-ref', '12')
    page.fill('#add-serving', '150'); page.fill('#add-portions', '2')
    page.evaluate("submitAdd()"); page.wait_for_timeout(400)
    day = page.evaluate(f"getState().days['{today}'].meals.lunch")
    check('manual add scales 370x150/100x2 = 1110 kcal', day and round(day[-1]['cal']) == 1110, day)
    check('food saved to library', 'Granola' in json.dumps(page.evaluate("getLibrary()")))
    page.screenshot(path=f'{SHOTS}/today-light.png')

    # plan something so the backup has plans
    page.evaluate(f"(function(){{var s=getState(); s.plans={{'{today}':{{meals:{{breakfast:[{{name:'Oats',cal:300}}],lunch:[],dinner:[],snacks:[]}}}}}}; saveState(s);}})()")

    # export -> full backup
    with page.expect_download() as dl:
        page.evaluate('exportJSON()')
    d = dl.value
    path = d.path(); data = json.load(open(path))
    check('backup filename', d.suggested_filename == f'morsel-backup-{today}.json', d.suggested_filename)
    check('backup includes library + plans', any(f['name'] == 'Granola' for f in data.get('foods', [])) and today in data.get('plans', {}))

    # wipe, then import
    page.evaluate("saveState(mkState()); saveLibrary([]); renderToday();")
    page.set_input_files('#import-file-input', path); page.wait_for_timeout(300)
    check('import asks for confirmation', 'food library' in page.inner_text('#confirm-msg'))
    page.click('#confirm-ok-btn'); page.wait_for_timeout(300)
    st2 = page.evaluate("getState()")
    check('import restores diary + plans', st2['days'][today]['meals']['lunch'][-1]['name'] == 'Granola' and today in st2.get('plans', {}))
    check('import restores library', 'Granola' in json.dumps(page.evaluate("getLibrary()")))

    # old-format export (no foods) still imports
    old_export = json.dumps({'goals': {'cal': 1900}, 'days': {today: {'meals': {'breakfast': [], 'lunch': [], 'dinner': [], 'snacks': []}}}})
    page.set_input_files('#import-file-input', files=[{'name': 'nutriscan-old.json', 'mimeType': 'application/json', 'buffer': old_export.encode()}])
    page.wait_for_timeout(300); page.click('#confirm-ok-btn'); page.wait_for_timeout(300)
    check('old NutriScan export still imports, library kept', page.evaluate("getState().goals.cal") == 1900 and 'Granola' in json.dumps(page.evaluate("getLibrary()")))

    # hostile food names / ids (from an import or sync) cannot inject markup
    page.evaluate("""saveLibrary([{id:"x'); window.__pwn=1; ('", name:'<img src=x onerror="window.__pwn=2">"Cheese"', refsize:100, unit:'g', cal:300, prot:20, carbs:1, fat:24}]);""")
    page.evaluate("renderLibrary && renderLibrary('')")
    page.evaluate("typeof initMealPlanSheet==='function' && initMealPlanSheet()"); page.wait_for_timeout(300)
    btn = page.query_selector('.mp-pick-add')
    if btn: btn.click(); page.wait_for_timeout(200)
    check('hostile name/id do not execute', page.evaluate('window.__pwn') is None)

    # Settings SQL never drops tables
    sql = page.inner_text('#sb-sql-help')
    check('setup SQL has no DROP TABLE, uses morsel_ tables', 'drop table' not in sql.lower() and 'morsel_logs' in sql)

    # screenshots of settings in light, then dark
    page.evaluate("openSheet('sh-settings')"); page.wait_for_timeout(500)
    page.screenshot(path=f'{SHOTS}/settings-light.png')
    page.evaluate("closeSheet('sh-settings')")
    page.evaluate("localStorage.setItem('morsel_theme','dark')"); page.reload(); page.wait_for_timeout(800)
    page.screenshot(path=f'{SHOTS}/today-dark-fresh.png')
    errors = [e for e in errors if 'Failed to load resource' not in e]
    check('no JS errors (fresh install)', not errors, errors)

    # offline: shell loads from the service worker
    page.wait_for_timeout(500)
    ctx.set_offline(True)
    try:
        page.reload(); page.wait_for_timeout(800)
        check('app loads offline', page.inner_text('.topbar-title') == 'Morsel')
    except Exception as e:
        check('app loads offline', False, e)
    ctx.close()
    b.close()

fails = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(fails)}/{len(results)} passed')
sys.exit(1 if fails else 0)
