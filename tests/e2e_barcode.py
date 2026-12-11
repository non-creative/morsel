"""Browser check: barcode lookup end to end with a mocked Open Food Facts."""
import json, os, sys, threading, functools, http.server, socketserver
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT); H.log_message = lambda *a: None
srv = socketserver.TCPServer(('127.0.0.1', 0), H); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

CODE = '8718452123452'
PRODUCT = {'status': 1, 'product': {'code': CODE, 'product_name_nl': 'Magere kwark', 'brands': 'Albert Heijn',
           'nutrition_data_per': '100g',
           'nutriments': {'energy-kcal_100g': 62, 'proteins_100g': 10, 'carbohydrates_100g': 4, 'fat_100g': 0.2}}}
hits = []
def route(r):
    u = r.request.url
    if u.startswith(f'http://127.0.0.1:{port}'): return r.continue_()
    if 'jsdelivr' in u: return r.fulfill(status=200, content_type='application/javascript', body='window.ZXing={};')
    if 'openfoodfacts.org/api/v2/product/' + CODE in u:
        hits.append(u); return r.fulfill(status=200, content_type='application/json', body=json.dumps(PRODUCT))
    return r.fulfill(status=404, content_type='application/json', body='{}')

results = []
def check(name, cond, info=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or not info else '  -> ' + str(info)))

with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
    c.route('**/*', route)
    pg = c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'http://127.0.0.1:{port}/index.html'); pg.evaluate('storageReady')
    pg.evaluate("openSheet('sh-scan')")
    pg.evaluate(f"fetchProduct('{CODE}')"); pg.wait_for_timeout(1500)
    txt = pg.inner_text('#bc-product-wrap')
    check('product found and shown', 'Magere kwark' in txt and '62 kcal' in txt, txt)
    check('store shown once', txt.count('Albert Heijn') == 1, txt)
    check('cached for offline use', CODE in (pg.evaluate("localStorage.getItem('morsel_barcode_cache')") or ''))
    n = len(hits); pg.evaluate(f"fetchProduct('{CODE}')"); pg.wait_for_timeout(800)
    check('second scan served from cache', len(hits) == n, (n, len(hits)))
    check('no JS errors', not errs, errs)
    b.close()
print(f'\n{sum(results)}/{len(results)} passed')
sys.exit(0 if all(results) else 1)
