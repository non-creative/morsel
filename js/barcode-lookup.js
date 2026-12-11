/* BARCODE-MODULE-START */
// ══════════════════════════════════════════════════════════════════════
//  BARCODE → PRODUCT LOOKUP
//  Order: your library → barcode cache → Open Food Facts (NL + world,
//  every barcode variant) → OFF search by code, sister databases and
//  USDA branded foods → UPCitemdb (name only) → manual entry.
//  Every online hit is checked against the scanned barcode, so a
//  look-alike product can never be shown for the wrong code.
// ══════════════════════════════════════════════════════════════════════

// ── Barcode helpers ───────────────────────────────────────────────────
// Handles EAN-13, EAN-8, UPC-A (12), UPC-E (8, zero-suppressed) and
// GTIN-14 (outer-carton / multipack codes).
function normalizeBarcode(value) {
  return String(value || '').replace(/\D/g, '');
}

function eanChecksumOk(code) {
  code = String(code || '');
  if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(code)) return true;
  var body = code.slice(0, -1);
  var check = Number(code.slice(-1));
  var sum = 0;
  for (var i = body.length - 1, pos = 0; i >= 0; i--, pos++) {
    sum += Number(body.charAt(i)) * (pos % 2 === 0 ? 3 : 1);
  }
  return ((10 - (sum % 10)) % 10) === check;
}

// Expand a UPC-E code (number system 0/1) to its 12-digit UPC-A form.
function upcEToUpcA(code) {
  if (!/^[01]\d{7}$/.test(code)) return '';
  var b = code.slice(1, 7), x = b.charAt(5), body;
  if (x === '0' || x === '1' || x === '2') body = b.slice(0, 2) + x + '0000' + b.slice(2, 5);
  else if (x === '3') body = b.slice(0, 3) + '00000' + b.slice(3, 5);
  else if (x === '4') body = b.slice(0, 4) + '00000' + b.charAt(4);
  else body = b.slice(0, 5) + '0000' + x;
  return code.charAt(0) + body + code.charAt(7);
}

// The EAN-13 hiding inside a GTIN-14 (drop the packaging indicator digit).
function gtin14ToEan13(code) {
  var body = code.slice(1, 13), sum = 0;
  for (var i = body.length - 1, pos = 0; i >= 0; i--, pos++) {
    sum += Number(body.charAt(i)) * (pos % 2 === 0 ? 3 : 1);
  }
  return body + ((10 - (sum % 10)) % 10);
}

function isLikelyRetailBarcode(code) {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(code)) return false;
  if (eanChecksumOk(code)) return true;
  // UPC-E carries the check digit of its expanded UPC-A, so it fails the EAN-8 test.
  if (code.length === 8) {
    var a = upcEToUpcA(code);
    return !!a && eanChecksumOk(a);
  }
  return false;
}

// Other ways the same product may be stored in a database.
function barcodeVariants(code) {
  var out = [code];
  function add(v) { if (v && out.indexOf(v) === -1) out.push(v); }
  if (code.length === 8 && !eanChecksumOk(code)) { var a = upcEToUpcA(code); add(a); add('0' + a); }
  if (code.length === 12) add('0' + code);
  if (code.length === 13 && code.charAt(0) === '0') add(code.slice(1));
  if (code.length === 14) add(code.charAt(0) === '0' ? code.slice(1) : gtin14ToEan13(code));
  return out;
}

function sameBarcode(a, b) {
  var x = String(a || '').replace(/^0+/, '');
  return x !== '' && x === String(b || '').replace(/^0+/, '');
}

// GS1 prefixes 20–29: weighed / price-labelled in-store items (deli,
// bakery, loose produce). They are not in public databases.
function isInStoreBarcode(code) {
  return /^2\d{12}$/.test(code);
}

function cleanBarcodeForStorage(value) {
  var code = normalizeBarcode(value);
  return isLikelyRetailBarcode(code) ? code : '';
}

// ── Network helpers (also used by the online food search) ─────────────
function fetchWithTimeout(url, ms) {
  var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var tid  = ctrl ? setTimeout(function(){ ctrl.abort(); }, ms) : null;
  function done() { if (tid) clearTimeout(tid); }
  return fetch(url, ctrl ? {signal: ctrl.signal} : {}).then(
    function(res) { done(); return res; },
    function(err) { done(); throw err; }
  );
}

async function safeJson(res) {
  try { return await res.json(); } catch(e) { return null; }
}

// GET → parsed JSON, or null. `stats` tells "database said no" (answered)
// apart from "could not reach it" (failed), so offline is not reported as
// "product not found".
async function fetchJson(url, ms, stats) {
  try {
    var res = await fetchWithTimeout(url, ms);
    if (res.status >= 500 || res.status === 429) { stats.failed++; return null; }
    stats.ok++;
    return await safeJson(res);
  } catch(e) {
    stats.failed++;
    return null;
  }
}

function hasArabicScript(text) {
  return /[؀-ۿ]/.test(String(text || ''));
}

// ── Open Food Facts parsing ───────────────────────────────────────────
var OFF_NAME_FIELDS_EN = ['product_name_en','product_name_nl','generic_name_en','generic_name_nl','product_name','generic_name'];
// Barcode lookups show the name printed on the shelf label (Dutch first).
var OFF_NAME_FIELDS_LABEL = ['product_name_nl','product_name','product_name_en','generic_name_nl','generic_name','generic_name_en','abbreviated_product_name'];
var OFF_PRODUCT_FIELDS = [
  'code','product_name','product_name_nl','product_name_en',
  'generic_name','generic_name_nl','generic_name_en','abbreviated_product_name',
  'brands','brands_tags','stores','stores_tags','nutriments','nutrition_data_per',
  'serving_size','serving_quantity','serving_quantity_unit'
].join(',');

function pickOFFName(p, fields) {
  fields = fields || OFF_NAME_FIELDS_EN;
  for (var i = 0; i < fields.length; i++) {
    var n = String(p[fields[i]] || '').trim();
    if (n && !hasArabicScript(n)) return n;
  }
  return '';
}

function offNutriment(nm, keys) {
  for (var i = 0; i < keys.length; i++) {
    var v = nm[keys[i]];
    if (v !== undefined && v !== null && v !== '' && !isNaN(v)) return Number(v);
  }
  return 0;
}

// Dutch supermarket chains and their house brands, keyed by OFF tag.
var NL_STORE_GROUPS = {
  'Albert Heijn': ['albert-heijn','ah','ah-basic','ah-biologisch','ah-excellent','ah-terra'],
  'Jumbo':        ['jumbo'],
  'Lidl':         ['lidl','milbona','vitasia','pilos'],
  'Aldi':         ['aldi','milsani'],
  'Plus':         ['plus'],
  'Dirk':         ['dirk'],
  'Coop':         ['coop'],
  'Hoogvliet':    ['hoogvliet'],
  'Vomar':        ['vomar'],
  'Spar':         ['spar'],
  'Deen':         ['deen'],
  'Poiesz':       ['poiesz'],
  'Ekoplaza':     ['ekoplaza']
};
var NL_STORE_BY_TAG = (function() {
  var map = {};
  Object.keys(NL_STORE_GROUPS).forEach(function(store) {
    NL_STORE_GROUPS[store].forEach(function(tag) { map[tag] = store; });
  });
  return map;
})();

function detectNlStore(p) {
  function asList(v) { return Array.isArray(v) ? v : (typeof v === 'string' ? v.split(',') : []); }
  var raw = [].concat(asList(p.stores_tags), asList(p.stores), asList(p.brands_tags), asList(p.brands));
  for (var i = 0; i < raw.length; i++) {
    var slug = String(raw[i]).toLowerCase().replace(/^[a-z]{2}:/, '').trim()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (NL_STORE_BY_TAG[slug]) return NL_STORE_BY_TAG[slug];
  }
  return '';
}

// Serving size printed on the pack → {qty, unit}. Falls back to 100 g.
function parseServing(p) {
  var qty = parseFloat(p.serving_quantity) || 0;
  var unit = p.serving_quantity_unit === 'ml' ? 'ml' : 'g';
  if (!qty && p.serving_size) {
    var m = String(p.serving_size).match(/(\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)?/);
    if (m) {
      var n = parseFloat(m[1].replace(',', '.'));
      var u = (m[2] || 'g').toLowerCase();
      var factor = {g:1, gr:1, gram:1, grams:1, kg:1000, ml:1, cl:10, dl:100, l:1000}[u];
      if (n > 0 && factor) {
        qty = n * factor;
        unit = (u === 'ml' || u === 'cl' || u === 'dl' || u === 'l') ? 'ml' : 'g';
      }
    }
  }
  return {qty: qty > 0 ? qty : 100, unit: unit};
}

// Per-100g/ml REFERENCE values — scalePortions() applies the user's portion
// later, so nothing is pre-scaled here (that once caused double-scaling).
function parseOFFProduct(p, label, code) {
  if (!p) return null;
  var nm = p.nutriments || {};
  var per100 = p.nutrition_data_per === '100g';
  // "_100g" fields are always per 100 g; unprefixed ones are per-serving
  // when the label is per serving, so only trust them for "per 100g" labels.
  function n100(keys) {
    var all = keys.map(function(k){ return k + '_100g'; });
    return offNutriment(nm, per100 ? all.concat(keys) : all);
  }

  var cal = offNutriment(nm, ['energy-kcal_100g']);
  if (!cal && Number(nm['energy_100g']) > 0) cal = Number(nm['energy_100g']) / 4.184;          // kJ → kcal
  if (!cal && per100) cal = offNutriment(nm, ['energy-kcal']) || (Number(nm['energy']) > 0 ? Number(nm['energy']) / 4.184 : 0);
  var hasEnergy = (nm['energy-kcal_100g'] != null && nm['energy-kcal_100g'] !== '') ||
                  (nm['energy_100g'] != null && nm['energy_100g'] !== '');

  var prot  = n100(['proteins', 'protein']);
  var carbs = n100(['carbohydrates', 'carbohydrate']);
  var fat   = n100(['fat', 'lipids']);
  var fiber = n100(['fiber', 'fibers']);
  var sodiumG = n100(['sodium']);
  var sodMg = sodiumG > 0 ? sodiumG * 1000 : n100(['salt']) * 400;                              // salt g → sodium mg

  var hasMacros = prot > 0 || carbs > 0 || fat > 0;
  var noNutrition = !hasEnergy && !hasMacros;
  var calEstimated = false;
  if (!noNutrition && !(cal > 0) && hasMacros) {
    cal = prot * 4 + carbs * 4 + fat * 9;                                                        // Atwater estimate
    calEstimated = true;
  }

  var serving = parseServing(p);
  return {
    name:         pickOFFName(p, OFF_NAME_FIELDS_LABEL) || ('Product ' + code),
    brand:        String(p.brands || '').split(',')[0].trim(),
    store:        detectNlStore(p),
    source:       label || 'Open Food Facts',
    barcode:      code,
    refSize:      100,
    labelServing: serving.qty,
    unit:         serving.unit,
    cal:   rnd(noNutrition ? 0 : cal),
    prot:  rnd(prot),
    carbs: rnd(carbs),
    fat:   rnd(fat),
    fiber: rnd(fiber),
    sod:   rnd(sodMg),
    noNutrition:  noNutrition,
    calEstimated: calEstimated
  };
}

// USDA branded-food record (values are per 100 g / 100 ml).
function parseUSDABranded(food, code) {
  var v = {};
  (food.foodNutrients || []).forEach(function(n) {
    var name = String(n.nutrientName || '').toLowerCase();
    var unit = String(n.unitName || '').toUpperCase();
    var val = Number(n.value);
    if (!(val >= 0)) return;
    if (name === 'energy' && unit === 'KCAL') v.cal = val;
    else if (name === 'energy' && unit === 'KJ') v.kj = val;
    else if (name === 'protein') v.prot = val;
    else if (name === 'carbohydrate, by difference') v.carbs = val;
    else if (name === 'total lipid (fat)') v.fat = val;
    else if (name === 'fiber, total dietary') v.fiber = val;
    else if (name === 'sodium, na') v.sod = unit === 'G' ? val * 1000 : val;
  });
  if (v.cal === undefined && v.kj > 0) v.cal = v.kj / 4.184;
  var hasData = v.cal > 0 || v.prot > 0 || v.carbs > 0 || v.fat > 0;
  var title = String(food.description || '').toLowerCase().replace(/\b\w/g, function(c){ return c.toUpperCase(); });
  var servingUnit = /ml|mlt/i.test(String(food.servingSizeUnit || '')) ? 'ml' : 'g';
  var servingQty = Number(food.servingSize) > 0 ? Number(food.servingSize) : 100;
  return {
    name:         title || ('Product ' + code),
    brand:        String(food.brandName || food.brandOwner || '').trim(),
    store:        '',
    source:       'USDA FoodData Central',
    barcode:      code,
    refSize:      100,
    labelServing: servingQty,
    unit:         servingUnit,
    cal:   rnd(v.cal || 0),
    prot:  rnd(v.prot || 0),
    carbs: rnd(v.carbs || 0),
    fat:   rnd(v.fat || 0),
    fiber: rnd(v.fiber || 0),
    sod:   rnd(v.sod || 0),
    noNutrition: !hasData
  };
}

function parseLibraryProduct(food, code) {
  if (!food) return null;
  var refSize = parseFloat(food.refsize) || 100;
  return {
    name: food.name || ('Product ' + code),
    brand: '',
    store: '',
    source: 'Your library',
    barcode: code,
    refSize: refSize,
    labelServing: refSize,
    unit: food.unit || 'g',
    cal: rnd(food.cal || 0),
    prot: rnd(food.prot || 0),
    carbs: rnd(food.carbs || 0),
    fat: rnd(food.fat || 0),
    fiber: rnd(food.fiber || 0),
    sod: rnd(food.sodium || 0)
  };
}

// ── Local barcode cache (works offline) ───────────────────────────────
var BARCODE_CACHE_KEY = 'morsel_barcode_cache';
var BARCODE_CACHE_MAX = 200;
var BARCODE_CACHE_TTL = 1000 * 60 * 60 * 24 * 90;

function getBarcodeCache() {
  try { return JSON.parse(localStorage.getItem(BARCODE_CACHE_KEY) || '{}') || {}; }
  catch(e) { return {}; }
}
function saveBarcodeCache(cache) {
  try { localStorage.setItem(BARCODE_CACHE_KEY, JSON.stringify(cache || {})); } catch(e) {}
}
function getCachedBarcodeProduct(barcode) {
  var code = cleanBarcodeForStorage(barcode);
  if (!code) return null;
  var cache = getBarcodeCache();
  var variants = barcodeVariants(code);
  for (var i = 0; i < variants.length; i++) {
    var entry = cache[variants[i]];
    if (entry && entry.product && Date.now() - (entry.ts || 0) < BARCODE_CACHE_TTL) {
      var product = Object.assign({}, entry.product);
      product.barcode = code;
      return product;
    }
  }
  return null;
}
function saveBarcodeProductCache(barcode, product) {
  var code = cleanBarcodeForStorage(barcode);
  if (!code || !product) return;
  var cache = getBarcodeCache();
  cache[code] = {
    ts: Date.now(),
    product: {
      name: product.name || ('Product ' + code),
      brand: product.brand || '',
      store: product.store || '',
      source: product.source || '',
      barcode: code,
      refSize: product.refSize || 100,
      labelServing: product.labelServing || product.refSize || 100,
      unit: product.unit || 'g',
      cal: rnd(product.cal || 0),
      prot: rnd(product.prot || 0),
      carbs: rnd(product.carbs || 0),
      fat: rnd(product.fat || 0),
      fiber: rnd(product.fiber || 0),
      sod: rnd(product.sod || 0),
      noNutrition: !!product.noNutrition,
      calEstimated: !!product.calEstimated,
      nonFood: !!product.nonFood
    }
  };
  var keys = Object.keys(cache).sort(function(a, b){ return (cache[b].ts || 0) - (cache[a].ts || 0); });
  for (var i = BARCODE_CACHE_MAX; i < keys.length; i++) delete cache[keys[i]];
  saveBarcodeCache(cache);
}

// ── Online providers: each resolves to an array of verified products ──
// ctx = { code, variants, stats }

// Open Food Facts (and its sister projects) — direct product endpoint.
async function lookupOFFExact(host, variant, label, ctx, nameOnly) {
  var fields = nameOnly ? 'code,product_name,product_name_nl,product_name_en,brands' : OFF_PRODUCT_FIELDS;
  var d = await fetchJson('https://' + host + '/api/v2/product/' + encodeURIComponent(variant) +
    '.json?fields=' + encodeURIComponent(fields), 7000, ctx.stats);
  if (!d || !d.product) return [];
  if (d.product.code && !ctx.variants.some(function(v){ return sameBarcode(v, d.product.code); })) return [];
  // Sister databases are non-food catalogues: keep the name, never any figures.
  if (nameOnly) d.product.nutriments = {};
  var item = parseOFFProduct(d.product, label, ctx.code);
  if (item && nameOnly) item.nonFood = true;
  return item ? [item] : [];
}

// Open Food Facts search by code — catches records stored under another
// code format. Results are only kept when their code matches.
async function lookupOFFSearch(variant, ctx) {
  var d = await fetchJson('https://world.openfoodfacts.org/cgi/search.pl?code=' + encodeURIComponent(variant) +
    '&action=process&json=1&page_size=3&fields=' + encodeURIComponent(OFF_PRODUCT_FIELDS), 6000, ctx.stats);
  if (!d || !Array.isArray(d.products)) return [];
  var out = [];
  d.products.forEach(function(p) {
    if (p && p.code && ctx.variants.some(function(v){ return sameBarcode(v, p.code); })) {
      out.push(parseOFFProduct(p, 'Open Food Facts', ctx.code));
    }
  });
  return out;
}

// USDA FoodData Central — branded foods carry the UPC/GTIN (good for US imports).
async function lookupUSDABranded(variant, ctx) {
  var d = await fetchJson('https://api.nal.usda.gov/fdc/v1/foods/search?api_key=DEMO_KEY&dataType=Branded&pageSize=5&query=' +
    encodeURIComponent(variant), 7000, ctx.stats);
  if (!d || !Array.isArray(d.foods)) return [];
  var out = [];
  d.foods.forEach(function(f) {
    if (f && ctx.variants.some(function(v){ return sameBarcode(v, f.gtinUpc); })) {
      out.push(parseUSDABranded(f, ctx.code));
    }
  });
  return out;
}

// UPCitemdb — general product names (no nutrition).
async function lookupUPCItemDb(ctx) {
  var d = await fetchJson('https://api.upcitemdb.com/prod/trial/lookup?upc=' + encodeURIComponent(ctx.code), 5500, ctx.stats);
  if (!d || d.code !== 'OK' || !Array.isArray(d.items) || !d.items.length) return [];
  var item = d.items[0];
  return [{
    name: String(item.title || '').trim() || ('Product ' + ctx.code),
    brand: String(item.brand || '').trim(),
    store: '',
    source: 'UPCitemdb',
    barcode: ctx.code,
    refSize: 100, labelServing: 100, unit: 'g',
    cal: 0, prot: 0, carbs: 0, fat: 0, fiber: 0, sod: 0,
    noNutrition: true
  }];
}

function scoreBarcodeCandidate(c) {
  var s = 0;
  if (c.source === 'Your library') s += 300;
  if (!c.noNutrition) s += 100;
  if (c.source === 'Open Food Facts NL') s += 30;
  else if (c.source === 'Open Food Facts') s += 25;
  if (c.store) s += 10;
  if (c.brand) s += 5;
  return s;
}

// → { product, offline, unreachable }
async function resolveBarcode(code, onPhase) {
  var info = { product: null, offline: false, unreachable: false };
  var say = onPhase || function() {};

  var lib = parseLibraryProduct(findLibraryFoodByBarcode(code), code);
  if (lib) { info.product = lib; return info; }

  var cached = getCachedBarcodeProduct(code);
  // A cached name-only record does not stop us looking again: someone may
  // have added the nutrition data since.
  if (cached && !cached.noNutrition) { info.product = cached; return info; }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    info.product = cached;
    info.offline = !cached;
    return info;
  }

  var ctx = { code: code, variants: barcodeVariants(code), stats: { ok: 0, failed: 0 } };
  var found = cached ? [cached] : [];
  function collect(lists) { lists.forEach(function(list) { (list || []).forEach(function(c){ if (c) found.push(c); }); }); }
  function hasNutrition() { return found.some(function(c){ return !c.noNutrition; }); }

  // Stage 1 — Open Food Facts, NL + world, every barcode variant.
  var jobs = [];
  ctx.variants.forEach(function(v) {
    jobs.push(lookupOFFExact('nl.openfoodfacts.org', v, 'Open Food Facts NL', ctx));
    jobs.push(lookupOFFExact('world.openfoodfacts.org', v, 'Open Food Facts', ctx));
  });
  collect(await Promise.all(jobs));

  // Stage 2 — other databases, only when stage 1 gave no nutrition.
  if (!hasNutrition()) {
    say('Not in Open Food Facts yet — trying other databases…');
    var haveOFF = found.some(function(c){ return /^Open Food Facts/.test(c.source); });
    var jobs2 = [];
    ctx.variants.slice(0, 2).forEach(function(v) {
      jobs2.push(lookupUSDABranded(v, ctx));
      if (!haveOFF) {
        jobs2.push(lookupOFFSearch(v, ctx));
      }
    });
    if (!haveOFF && !found.length) {
      var v0 = ctx.variants[0];
      jobs2.push(lookupOFFExact('world.openproductsfacts.org', v0, 'Open Products Facts', ctx, true));
      jobs2.push(lookupOFFExact('world.openbeautyfacts.org',   v0, 'Open Beauty Facts',   ctx, true));
      jobs2.push(lookupOFFExact('world.openpetfoodfacts.org',  v0, 'Open Pet Food Facts', ctx, true));
    }
    collect(await Promise.all(jobs2));
  }

  // Stage 3 — general product-name database.
  if (!found.length) {
    say('Checking general product databases…');
    collect([await lookupUPCItemDb(ctx)]);
  }

  if (found.length) {
    found.sort(function(a, b){ return scoreBarcodeCandidate(b) - scoreBarcodeCandidate(a); });
    info.product = found[0];
  } else if (ctx.stats.ok === 0 && ctx.stats.failed > 0) {
    info.unreachable = true;
  }
  return info;
}

// ── UI ────────────────────────────────────────────────────────────────
var SCAN_FIELD_IDS = ['scan-name','scan-serving','scan-cal','scan-prot','scan-carbs','scan-fat','scan-fiber','scan-sodium','scan-my-serving'];

// Blank every scan-form field so nothing from a previous product leaks in.
function clearScanFields() {
  SCAN_FIELD_IDS.forEach(function(id){ setF(id, ''); });
  var msEl = document.getElementById('scan-my-serving');
  if (msEl) delete msEl.dataset.touched;
  setF('scan-portions', '1');
  setF('scan-unit', 'g');
  var prev = document.getElementById('scan-preview');
  if (prev) prev.style.display = 'none';
  resetAutoCalc('scan');
}

function bcLoadingHtml(msg) {
  return '<div class="ocr-st loading"><div class="spin"></div>' + esc(msg) + '</div>';
}

function renderBarcodeProduct(result, code) {
  var statusEl = document.getElementById('bc-status-wrap');
  var sourceLine = [result.store || '', result.source || ''].filter(Boolean).join(' · ');
  var note = result.noNutrition
    ? (result.nonFood ? 'Not a food product — check that you scanned the right item'
                      : 'Name found — fill in the nutrition values from the package label')
    : (sourceLine || 'Open product data') + ' · values are per 100' + result.unit +
      (result.calEstimated ? ' · calories estimated from macros' : '');

  statusEl.innerHTML = '<div class="ocr-st ok">✓ ' + esc(result.name) +
    (result.brand ? ' · <span style="color:var(--on-surf3)">' + esc(result.brand) + '</span>' : '') +
    '</div><div style="font-size:11px;color:var(--on-surf3);margin-top:4px">' + esc(note) + '</div>';

  document.getElementById('bc-product-wrap').innerHTML =
    '<div class="product-card">' +
      '<div class="pc-name">' + esc(result.name) + '</div>' +
      ((result.brand || sourceLine) ? '<div class="pc-brand">' + esc([result.brand, sourceLine].filter(Boolean).join(' · ').split(' · ')
          .filter(function(x, i, all) { return all.indexOf(x) === i; }).join(' · ')) + '</div>' : '') +
      (result.noNutrition ? '' :
        '<div class="pc-macros">' +
          '<div class="pc-macro" style="color:var(--accent-cal)">'  + result.cal   + ' kcal</div>' +
          '<div class="pc-macro" style="color:var(--accent-prot)">P ' + result.prot  + 'g</div>' +
          '<div class="pc-macro" style="color:var(--accent-carb)">C ' + result.carbs + 'g</div>' +
          '<div class="pc-macro" style="color:var(--accent-fat)">F '  + result.fat   + 'g</div>' +
          '<div style="font-size:10px;color:var(--on-surf3);margin-top:4px">per 100' + esc(result.unit) + '</div>' +
        '</div>') +
    '</div>';

  // Reference values (per 100 g) — scalePortions() handles the portion maths.
  clearScanFields();
  setF('scan-name', result.name);
  setF('scan-serving', result.refSize);
  if (!result.noNutrition) {
    setF('scan-cal', result.cal);
    setF('scan-prot', result.prot);
    setF('scan-carbs', result.carbs);
    setF('scan-fat', result.fat);
    setF('scan-fiber', result.fiber);
    setF('scan-sodium', result.sod);
  }
  // Pre-fill "my serving" with the labelled serving size (e.g. 30 g).
  setF('scan-my-serving', result.labelServing);
  setF('scan-unit', result.unit || 'g');
  scalePortions('scan');
  document.getElementById('scan-fields').style.display = 'block';
}

function renderBarcodeMiss(code, info) {
  var statusEl = document.getElementById('bc-status-wrap');
  var linkStyle = 'color:var(--primary);font-weight:600';
  var msg, retry = false, web = true;
  if (info.offline) {
    web = false;
    msg = 'You’re offline, so online product databases can’t be checked. Enter the values from the package — they’ll be saved to your library with this barcode.';
  } else if (info.unreachable) {
    retry = true;
    msg = 'Couldn’t reach the product databases. Check your connection and retry, or enter the values from the package.';
  } else if (isInStoreBarcode(code)) {
    msg = 'This is a store-internal code (weighed or price-labelled items such as deli, bakery or loose produce), so it isn’t in any public database. Enter the values manually.';
  } else {
    msg = 'Barcode ' + code + ' isn’t in Open Food Facts, USDA or UPCitemdb yet. Enter the values from the package label — they’ll be saved to your library with this barcode, so the next scan finds it instantly.';
  }
  statusEl.innerHTML = '<div class="ocr-st err">' + esc(msg) + '</div>' +
    ((retry || web) ?
      '<div style="font-size:12px;margin:8px 0 14px;display:flex;gap:16px;flex-wrap:wrap">' +
        (retry ? '<a href="#" onclick="fetchProduct(\'' + code + '\');return false" style="' + linkStyle + '">Retry</a>' : '') +
        (web ? '<a href="https://www.google.com/search?q=' + encodeURIComponent(code) + '" target="_blank" rel="noopener" style="' + linkStyle + '">Search the web for this barcode ↗</a>' : '') +
      '</div>' : '');
  document.getElementById('bc-product-wrap').innerHTML = '';

  clearScanFields();
  setF('scan-serving', 100);
  setF('scan-my-serving', 100);
  document.getElementById('scan-fields').style.display = 'block';
}

var _bcLookupSeq = 0;

async function fetchProduct(barcode) {
  var statusEl = document.getElementById('bc-status-wrap');
  if (!statusEl) return;
  var code = normalizeBarcode(barcode);
  if (!isLikelyRetailBarcode(code)) {
    statusEl.innerHTML = '<div class="ocr-st err">That scan did not look like a valid retail barcode. Try again with the whole EAN/UPC in frame.</div>';
    return;
  }
  var seq = ++_bcLookupSeq;       // a newer scan/lookup supersedes this one
  setF('manual-barcode', code);
  document.getElementById('bc-product-wrap').innerHTML = '';
  statusEl.innerHTML = bcLoadingHtml('Looking up ' + code + '…');

  var info;
  try {
    info = await resolveBarcode(code, function(msg) {
      if (seq === _bcLookupSeq) statusEl.innerHTML = bcLoadingHtml(msg);
    });
  } catch(e) {
    info = { product: null, offline: false, unreachable: true };
  }
  if (seq !== _bcLookupSeq) return;

  if (info.product) {
    if (info.product.source !== 'Your library') saveBarcodeProductCache(code, info.product);
    renderBarcodeProduct(info.product, code);
  } else {
    renderBarcodeMiss(code, info);
  }
}
/* BARCODE-MODULE-END */
