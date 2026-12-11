"""Morsel sharing a Supabase project and a website with another app (Qorvexa).
Checks that Morsel only ever touches its own tables, function, service worker
and caches.   python3 tests/e2e_shared_project.py"""
import json, os, sys, re, shutil, tempfile, threading, functools, http.server, socketserver
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
APP = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)

# One site, two apps in different folders (like two GitHub Pages repos).
site = tempfile.mkdtemp(prefix='morsel-site-')
shutil.copytree(APP, os.path.join(site, 'morsel'), ignore=shutil.ignore_patterns('tests', 'supabase'))
os.makedirs(os.path.join(site, 'qorvexa'))
open(os.path.join(site, 'qorvexa', 'index.html'), 'w').write(
    "<!doctype html><title>Other app</title><script>localStorage.setItem('qorvexa_v1','{\"plans\":[1]}');"
    "navigator.serviceWorker.register('worker.js');</script>")
open(os.path.join(site, 'qorvexa', 'worker.js'), 'w').write(
    "self.addEventListener('install',e=>e.waitUntil(caches.open('qorvexa-v3').then(c=>c.put('/qorvexa/x',new Response('keep')))));"
    "self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));")
http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=site)
srv = socketserver.TCPServer(('127.0.0.1', 0), H); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
ORIGIN = f'http://127.0.0.1:{port}'

results = []
def check(name, cond, info=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or info == '' else '  -> ' + str(info)[:300]))

supa_paths = []
def router(route):
    u = route.request.url
    if u.startswith(ORIGIN): return route.continue_()
    if 'supabase.co' in u:
        supa_paths.append(route.request.method + ' ' + u.split('.supabase.co')[1].split('?')[0])
        return route.fulfill(status=200, content_type='application/json', body='[]')
    if 'jsdelivr' in u: return route.fulfill(status=200, content_type='application/javascript', body='window.ZXing={};')
    return route.fulfill(status=503, body='blocked')

with sync_playwright() as p:
    b = p.chromium.launch()

    # ── service workers and caches on a shared site ──
    ctx = b.new_context()
    ctx.route('**/*', router)
    page = ctx.new_page()
    page.goto(ORIGIN + '/qorvexa/index.html')
    page.wait_for_timeout(1500)
    page.goto(ORIGIN + '/morsel/index.html'); page.wait_for_timeout(3000)
    page.reload(); page.wait_for_timeout(1500)   # second load: Morsel's worker is active and cleans up
    regs = page.evaluate("navigator.serviceWorker.getRegistrations().then(rs => rs.map(r => r.scope))")
    check("other app's service worker left registered", ORIGIN + '/qorvexa/' in regs, regs)
    check("Morsel's own service worker registered", ORIGIN + '/morsel/' in regs, regs)
    keys = page.evaluate("caches.keys()")
    check("other app's offline cache left alone", 'qorvexa-v3' in keys, keys)
    check("Morsel's cache present", 'morsel-shell-v3' in keys, keys)
    check("other app's local data untouched", page.evaluate("localStorage.getItem('qorvexa_v1')") == '{"plans":[1]}')
    ctx.close()

    # ── Supabase: only Morsel's tables ──
    ctx = b.new_context(service_workers='block')
    ctx.route('**/*', router)
    page = ctx.new_page()
    page.goto(ORIGIN + '/morsel/index.html'); page.evaluate('storageReady')
    page.evaluate("var s=getState(); s.days[isoToday()]={meals:{breakfast:[{id:'e1',name:'Oats',cal:300,prot:10,carbs:50,fat:5,ts:Date.now()}],lunch:[],dinner:[],snacks:[]}}; saveState(s);"
                  "saveLibrary([{id:'f1',name:'Oats',refsize:100,unit:'g',cal:370,prot:13,carbs:60,fat:7}]);")
    page.evaluate("openSheet('sh-settings')"); page.wait_for_timeout(300)
    page.evaluate("document.getElementById('sb-url').value='https://qorvexa-project.supabase.co';"
                  "document.getElementById('sb-key').value='ANON';"
                  "document.getElementById('sb-table-logs').value='gym_data';"
                  "document.getElementById('sb-table-foods').value='morsel_foods'; saveSupabaseSettings();")
    check("refuses another app's table (gym_data)", not page.evaluate('hasSupabaseConfig()') and 'morsel_' in page.inner_text('#toast'))
    page.evaluate("document.getElementById('sb-table-logs').value='morsel_logs'; saveSupabaseSettings();")
    check('accepts its own tables', page.evaluate('hasSupabaseConfig()'))
    supa_paths.clear()
    page.evaluate("Promise.all([syncNow().catch(()=>{}), pullFromCloud().catch(()=>{})])"); page.wait_for_timeout(800)
    page.evaluate("typeof syncAuto==='function' && syncAuto()"); page.wait_for_timeout(800)
    tables = sorted({re.sub(r'^\w+ /rest/v1/', '', x) for x in supa_paths if '/rest/v1/' in x})
    check('sync used only morsel_logs and morsel_foods', tables and set(tables) <= {'morsel_logs', 'morsel_foods'}, supa_paths)
    check('sync never touched gym_data', not any('gym_data' in x for x in supa_paths), supa_paths)
    # a tampered setting pointing at another app's table is ignored entirely
    page.evaluate("localStorage.setItem('morsel_supabase', JSON.stringify({url:'https://qorvexa-project.supabase.co', key:'ANON', logsTable:'gym_data', foodsTable:'morsel_foods'}))")
    supa_paths.clear()
    page.evaluate("Promise.all([syncNow().catch(()=>{}), pullFromCloud().catch(()=>{})])"); page.wait_for_timeout(800)
    check('stored setting with a foreign table: no requests at all', not supa_paths, supa_paths)
    # moving from an old NutriScan project: table names switch to morsel_*
    page.evaluate("saveSupabaseConfig({url:'https://old-project.supabase.co', key:'OLD', logsTable:'nutriscan_logs', foodsTable:'nutriscan_foods'}); updateSyncStatus();")
    page.evaluate("document.getElementById('sb-url').value='https://qorvexa-project.supabase.co'; document.getElementById('sb-key').value='ANON'; saveSupabaseSettings();")
    cfg = page.evaluate('getSupabaseConfig()')
    check('new project gets morsel_* tables instead of old nutriscan_*', cfg['logsTable'] == 'morsel_logs' and cfg['foodsTable'] == 'morsel_foods', cfg)
    # setup SQL only names Morsel's own tables
    page.evaluate("saveSupabaseConfig({}); updateSyncStatus();")
    sql = page.inner_text('#sb-sql-help')
    named = set(re.findall(r'\b(?:table(?:\s+if\s+(?:not\s+)?exists)?|on|into|update|from)\s+([a-z]+_[a-z0-9_]+)', sql, re.I))
    check('setup SQL only names morsel_* tables', named and all(n.startswith('morsel_') for n in named), named)
    check('setup SQL drops nothing but its own policies', not re.search(r'drop\s+(table|function|schema)', sql, re.I))
    # AI proxy uses Morsel's own function name
    page.evaluate("saveSupabaseConfig({url:'https://qorvexa-project.supabase.co', key:'ANON', logsTable:'morsel_logs', foodsTable:'morsel_foods'}); localStorage.setItem('morsel_ai_proxy','1');")
    check('AI proxy is the morsel-gemini function', page.evaluate('getAITransport().url') == 'https://qorvexa-project.supabase.co/functions/v1/morsel-gemini')
    ctx.close()
    b.close()

shutil.rmtree(site, ignore_errors=True)
print(f'\n{sum(results)}/{len(results)} passed')
sys.exit(0 if all(results) else 1)
