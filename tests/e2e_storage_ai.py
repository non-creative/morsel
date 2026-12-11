"""Morsel v2 checks: IndexedDB storage, label reading, AI proxy."""
import json, sys, os, threading, functools, http.server, socketserver, datetime, io
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)
SHOTS = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, 'screenshots')
os.makedirs(SHOTS, exist_ok=True)
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT); H.log_message = lambda *a: None
srv = socketserver.TCPServer(('127.0.0.1', 0), H); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{port}/index.html'
today = datetime.date.today().isoformat()

results = []
def check(name, cond, info=''):
    results.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (('  -> ' + str(info)[:300]) if (info and not cond) else ''))

# a label-ish photo
img = Image.new('RGB', (1200, 1600), 'white'); d = ImageDraw.Draw(img)
for i, line in enumerate(['Voedingswaarde per 100 g', 'Energie 62 kcal', 'Eiwitten 10 g', 'Koolhydraten 4 g', 'Vetten 0.2 g', 'Zout 0.1 g']):
    d.text((80, 100 + i * 80), line, fill='black')
buf = io.BytesIO(); img.save(buf, 'PNG'); PNG = buf.getvalue()

LABEL_JSON = {'found': True, 'name': 'Magere kwark', 'per': 100, 'unit': 'g', 'kcal': 62, 'protein': 10,
              'carbs': 4, 'fat': 0.2, 'fiber': None, 'salt_g': 0.1, 'sodium_mg': None}
def gemini_reply(obj):
    return json.dumps({'candidates': [{'content': {'parts': [{'text': json.dumps(obj)}]}}]})

calls = []
def router(route):
    req = route.request; url = req.url
    if url.startswith(f'http://127.0.0.1:{port}'): return route.continue_()
    if 'jsdelivr' in url: return route.fulfill(status=200, content_type='application/javascript', body='window.ZXing={};')
    if 'generativelanguage.googleapis.com' in url or '/functions/v1/morsel-gemini' in url:
        body = json.loads(req.post_data or '{}')
        calls.append({'url': url, 'headers': req.headers, 'body': body})
        model = body.get('model') or url.split('/models/')[1].split(':')[0]
        if model == 'gemini-flash-latest':   # retired model: fall through to the next
            return route.fulfill(status=404, content_type='application/json', body='{"error":{"message":"models/gemini-flash-latest is not found"}}')
        parts = body['contents'][0]['parts']
        if any('inline_data' in p for p in parts): return route.fulfill(status=200, content_type='application/json', body=gemini_reply(LABEL_JSON))
        return route.fulfill(status=200, content_type='application/json', body=gemini_reply({'ok': True}))
    if 'supabase.co' in url: return route.fulfill(status=200, content_type='application/json', body='[]')
    return route.fulfill(status=503, body='blocked in test')

def new_page(b, errors, init=None):
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, service_workers='block')
    ctx.route('**/*', router)
    if init: ctx.add_init_script(init)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and '503' not in m.text and 'Failed to load resource' not in m.text else None)
    return ctx, page

def ready(page): page.evaluate('storageReady')

with sync_playwright() as p:
    b = p.chromium.launch()

    # ── IndexedDB ──
    errors = []
    ctx, page = new_page(b, errors)
    page.goto(BASE); ready(page)
    check('storage mode is IndexedDB', page.evaluate('_store.mode') == 'idb')
    big = page.evaluate("""() => { const s = mkState(); const meals = {breakfast:[],lunch:[],dinner:[],snacks:[]};
        for (let d = 0; d < 1500; d++) { const k = shiftDate(isoToday(), -d); s.days[k] = {meals: {breakfast: Array.from({length: 6}, (_, i) => ({name: 'Food item with a fairly long descriptive name ' + i + ' '.repeat(700), cal: 300, prot: 20, carbs: 30, fat: 10, ts: d * 10 + i})), lunch: [], dinner: [], snacks: []}}; }
        saveState(s); return JSON.stringify(s).length; }""")
    page.wait_for_timeout(1500)
    page.reload(); ready(page)
    n = page.evaluate('Object.keys(getState().days).length')
    check(f'diary larger than localStorage allows ({big/1e6:.1f} MB) saves and reloads', n == 1500 and big > 5_500_000, (n, big))
    check('nothing written to localStorage for the diary', page.evaluate("localStorage.getItem('morsel')") is None)
    page.evaluate('saveState(mkState())'); page.wait_for_timeout(300)

    # an older version wrote to localStorage after the move: that data wins and moves over
    page.evaluate(f"""localStorage.setItem('morsel', JSON.stringify({{goals:{{cal:1800,prot:150,carbs:180,fat:60,fiber:30}}, days:{{'{today}':{{meals:{{breakfast:[{{name:'Logged in old version',cal:200}}],lunch:[],dinner:[],snacks:[]}}}}}}}}))""")
    page.reload(); ready(page)
    check('data written by an older version is picked up', page.evaluate('getState().goals.cal') == 1800 and 'Logged in old version' in page.inner_text('#meals-wrap'))
    check('...and moved out of localStorage', page.evaluate("localStorage.getItem('morsel')") is None)
    page.evaluate("clearAll()"); page.click('#confirm-ok-btn'); page.wait_for_timeout(300); page.reload(); ready(page)
    check('Clear all data clears the IndexedDB diary', page.evaluate('getState().goals.cal') == 2000 and 'Logged in old version' not in page.inner_text('#meals-wrap'))
    check('no JS errors (IndexedDB)', not errors, errors)
    ctx.close()

    # IndexedDB broken on a device that already used it: refuse writes instead of losing data
    errors = []
    ctx, page = new_page(b, errors, init="localStorage.setItem('morsel_store','idb'); Object.defineProperty(window,'indexedDB',{value:{open(){throw new Error('broken')}}});")
    page.goto(BASE); ready(page)
    check('broken IndexedDB after use -> "unavailable" mode', page.evaluate('_store.mode') == 'unavailable')
    check('...and saving is refused with a message', page.evaluate('saveState(mkState())') is False and 'unavailable' in page.inner_text('#toast'))
    ctx.close()
    # IndexedDB missing on a device that never used it: keep working on localStorage
    ctx, page = new_page(b, errors, init="Object.defineProperty(window,'indexedDB',{value:undefined});")
    page.goto(BASE); ready(page)
    page.evaluate("var s=mkState(); s.goals.cal=2222; saveState(s);"); page.reload(); ready(page)
    check('no IndexedDB at all -> localStorage fallback still saves', page.evaluate('_store.mode') == 'ls' and page.evaluate('getState().goals.cal') == 2222)
    ctx.close()

    # ── Label reading with own key ──
    errors = []; calls.clear()
    ctx, page = new_page(b, errors)
    page.goto(BASE); ready(page)
    page.evaluate("openSheet('sh-scan'); setScanMode('upload');"); page.wait_for_timeout(300)
    page.set_input_files('#upload-zone input[type=file]', files=[{'name': 'label.png', 'mimeType': 'image/png', 'buffer': PNG}])
    page.wait_for_timeout(300)
    page.click("text=Read label"); page.wait_for_timeout(400)
    check('without AI: manual entry with a hint', 'set up AI in Settings' in page.inner_text('#ocr-status-wrap') and not calls)
    # set key in Settings > AI
    page.evaluate("closeSheet('sh-scan'); openSheet('sh-settings'); toggleAccordion('acc-ai')"); page.wait_for_timeout(300)
    page.fill('#ai-key', 'AIzaTESTKEY'); page.evaluate('saveAISettings()'); page.wait_for_timeout(200)
    check('AI badge shows own key', page.inner_text('#acc-ai-badge') == 'Own key')
    page.evaluate('testAI()'); page.wait_for_timeout(600)
    check('Test button reports AI working (after retired model falls through)', 'AI is working' in page.inner_text('#ai-status'), page.inner_text('#ai-status'))
    page.screenshot(path=f'{SHOTS}/settings-ai.png')
    page.evaluate("closeSheet('sh-settings'); openSheet('sh-scan'); setScanMode('upload');"); page.wait_for_timeout(300)
    calls.clear()
    page.click("text=Read label"); page.wait_for_timeout(1200)
    vals = page.evaluate("['scan-name','scan-serving','scan-unit','scan-cal','scan-prot','scan-carbs','scan-fat','scan-sodium'].map(id => document.getElementById(id).value)")
    check('label read into fields', vals == ['Magere kwark', '100', 'g', '62', '10', '4', '0.2', '40'], vals)
    sent = calls[-1] if calls else {}
    parts = sent.get('body', {}).get('contents', [{}])[0].get('parts', [])
    check('photo sent as downscaled JPEG', any(pp.get('inline_data', {}).get('mime_type') == 'image/jpeg' for pp in parts))
    check('temperature 0 for label reading', sent.get('body', {}).get('generationConfig', {}).get('temperature') == 0)
    check('label status asks to double-check', 'Check the values' in page.inner_text('#ocr-status-wrap'))
    page.fill('#scan-my-serving', '250'); page.evaluate("scalePortions('scan')")
    page.evaluate('submitScan()'); page.wait_for_timeout(300)
    logged = page.evaluate(f"(getState().days['{today}']||{{meals:{{}}}}).meals")
    entry = [e for m in logged.values() for e in m if e.get('name') == 'Magere kwark']
    check('logged from label with portion maths (62 x 2.5 = 155 kcal)', entry and round(entry[0]['cal']) == 155, logged)
    page.screenshot(path=f'{SHOTS}/label-read.png')

    # parser edge cases
    pr = page.evaluate("""[
      parseLabelResult({found:false}),
      parseLabelResult({found:true, per:30, unit:'g', kcal:null, protein:3, carbs:20, fat:5}),
      parseLabelResult({found:true, per:100, kcal:1200, protein:5, carbs:5, fat:5}),
      parseLabelResult({found:true, per:100, kcal:null, protein:null, carbs:null, fat:null}),
      parseLabelResult({found:true, per:100, kcal:50, protein:'2,5', carbs:5, fat:1, salt_g:1.25})
    ]""")
    check('parser: no table -> null', pr[0] is None)
    check('parser: kcal estimated from macros', pr[1]['kcal'] == 137 and pr[1]['estimated'] and pr[1]['per'] == 30)
    check('parser: implausible values flagged', pr[2]['suspect'] is True)
    check('parser: nothing usable -> null', pr[3] is None)
    check('parser: comma decimals, salt -> sodium', pr[4]['prot'] == 2.5 and pr[4]['sodium'] == 500)
    check('no JS errors (label)', not errors, errors)
    ctx.close()

    # ── Proxy ──
    errors = []; calls.clear()
    ctx, page = new_page(b, errors, init="if(!sessionStorage.getItem('seeded')){sessionStorage.setItem('seeded','1');localStorage.setItem('morsel_gemini_key','AIzaOLD');}")
    page.goto(BASE); ready(page)
    page.evaluate("openSheet('sh-settings'); toggleAccordion('acc-ai')"); page.wait_for_timeout(300)
    page.check('#ai-use-proxy'); page.evaluate('saveAISettings()'); page.wait_for_timeout(200)
    check('proxy refused without Sync set up', page.evaluate('isAIProxyOn()') is False and 'Sync' in page.inner_text('#toast'))
    page.evaluate("saveSupabaseConfig({url:'https://demo.supabase.co', key:'ANONKEY', logsTable:'morsel_logs', foodsTable:'morsel_foods'})")
    page.evaluate("updateAISettingsUI()"); page.check('#ai-use-proxy'); page.evaluate('saveAISettings()'); page.wait_for_timeout(200)
    check('proxy on, key removed from device', page.evaluate('isAIProxyOn()') and page.evaluate("localStorage.getItem('morsel_gemini_key')") is None)
    check('key field hidden in proxy mode', page.evaluate("document.getElementById('ai-key-field').style.display") == 'none')
    calls.clear(); page.evaluate('testAI()'); page.wait_for_timeout(600)
    c = calls[-1] if calls else {'url': '', 'headers': {}, 'body': {}}
    check('AI goes to the Supabase function', c['url'] == 'https://demo.supabase.co/functions/v1/morsel-gemini', c['url'])
    check('sends anon key, model in body, no Gemini key anywhere', c['headers'].get('authorization') == 'Bearer ANONKEY' and c['body'].get('model') == 'gemini-3-flash' and 'AIza' not in json.dumps(c))
    check('proxy test reports working', 'AI is working' in page.inner_text('#ai-status'))
    page.evaluate("closeSheet('sh-settings'); openSheet('sh-mealplan')"); page.wait_for_timeout(300)
    check('meal planner sees AI via proxy', page.evaluate("document.getElementById('mp-ai-section').style.display") == 'block')
    check('no JS errors (proxy)', not errors, errors)
    ctx.close()
    b.close()

fails = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(fails)}/{len(results)} passed')
sys.exit(1 if fails else 0)
