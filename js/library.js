// ═══════════════════════════════════════════════════════
//  FOOD LIBRARY  —  local + Supabase sync
//  Storage key: morsel_foods (array of food objects)
//  Supabase table: morsel_foods
//  Schema: id(text PK), name, refsize, unit,
//          cal, prot, carbs, fat, fiber, sodium,
//          updated_at(bigint)
// ═══════════════════════════════════════════════════════

// ── Local library storage ──────────────────────────────
function getLibrary() {
  var foods = _storeRead('foods');
  return Array.isArray(foods) ? foods : [];
}
function saveLibrary(foods) {
  return _storeWrite('foods', foods);
}
function findLibraryFoodByBarcode(barcode) {
  var code = cleanBarcodeForStorage(barcode);
  if (!code) return null;
  var variants = barcodeVariants(code);
  var lib = getLibrary();
  for (var i = 0; i < lib.length; i++) {
    var saved = cleanBarcodeForStorage(lib[i].barcode);
    if (saved && variants.indexOf(saved) !== -1) return lib[i];
  }
  return null;
}

// A compact fallback database for whole/common foods that product-barcode
// databases often miss. Values are approximate per 100g unless noted.
var COMMON_FOODS = [
  {name:'Banana',aliases:['bananas','banaan','bananen'],cal:89,prot:1.1,carbs:22.8,fat:0.3,fiber:2.6,sodium:1},
  {name:'Apple',aliases:['apples','appel','appels'],cal:52,prot:0.3,carbs:13.8,fat:0.2,fiber:2.4,sodium:1},
  {name:'Pear',aliases:['pears','peer','peren'],cal:57,prot:0.4,carbs:15.2,fat:0.1,fiber:3.1,sodium:1},
  {name:'Orange',aliases:['oranges','sinaasappel','sinaasappels'],cal:47,prot:0.9,carbs:11.8,fat:0.1,fiber:2.4,sodium:0},
  {name:'Kiwi',aliases:['kiwis'],cal:61,prot:1.1,carbs:14.7,fat:0.5,fiber:3,sodium:3},
  {name:'Strawberries',aliases:['strawberry'],cal:32,prot:0.7,carbs:7.7,fat:0.3,fiber:2,sodium:1},
  {name:'Blueberries',aliases:['blueberry'],cal:57,prot:0.7,carbs:14.5,fat:0.3,fiber:2.4,sodium:1},
  {name:'Grapes',aliases:['grape'],cal:69,prot:0.7,carbs:18.1,fat:0.2,fiber:0.9,sodium:2},
  {name:'Avocado',aliases:['avocados'],cal:160,prot:2,carbs:8.5,fat:14.7,fiber:6.7,sodium:7},
  {name:'Tomato',aliases:['tomatoes','tomaat','tomaten'],cal:18,prot:0.9,carbs:3.9,fat:0.2,fiber:1.2,sodium:5},
  {name:'Cucumber',aliases:['cucumbers','komkommer'],cal:15,prot:0.7,carbs:3.6,fat:0.1,fiber:0.5,sodium:2},
  {name:'Carrot',aliases:['carrots','wortel','wortels'],cal:41,prot:0.9,carbs:9.6,fat:0.2,fiber:2.8,sodium:69},
  {name:'Onion',aliases:['onions','ui','uien'],cal:40,prot:1.1,carbs:9.3,fat:0.1,fiber:1.7,sodium:4},
  {name:'Bell pepper',aliases:['pepper','paprika'],cal:31,prot:1,carbs:6,fat:0.3,fiber:2.1,sodium:4},
  {name:'Zucchini',aliases:['courgette'],cal:17,prot:1.2,carbs:3.1,fat:0.3,fiber:1,sodium:8},
  {name:'Potato, boiled',aliases:['boiled potato','potatoes','aardappel','aardappelen'],cal:87,prot:1.9,carbs:20.1,fat:0.1,fiber:1.8,sodium:4},
  {name:'Sweet potato, baked',aliases:['sweet potatoes'],cal:90,prot:2,carbs:20.7,fat:0.2,fiber:3.3,sodium:36},
  {name:'Broccoli, cooked',aliases:['broccoli'],cal:35,prot:2.4,carbs:7.2,fat:0.4,fiber:3.3,sodium:41},
  {name:'Cauliflower, cooked',aliases:['cauliflower','bloemkool'],cal:23,prot:1.8,carbs:4.1,fat:0.5,fiber:2.3,sodium:15},
  {name:'Spinach, raw',aliases:['spinach'],cal:23,prot:2.9,carbs:3.6,fat:0.4,fiber:2.2,sodium:79},
  {name:'Mushrooms',aliases:['mushroom'],cal:22,prot:3.1,carbs:3.3,fat:0.3,fiber:1,sodium:5},
  {name:'White rice, cooked',aliases:['rice','cooked rice','rijst'],cal:130,prot:2.7,carbs:28.2,fat:0.3,fiber:0.4,sodium:1},
  {name:'Brown rice, cooked',aliases:['brown rice'],cal:123,prot:2.7,carbs:25.6,fat:1,fiber:1.6,sodium:4},
  {name:'Pasta, cooked',aliases:['spaghetti cooked','macaroni cooked'],cal:158,prot:5.8,carbs:30.9,fat:0.9,fiber:1.8,sodium:1},
  {name:'Noodles, cooked',aliases:['noodles','mie'],cal:138,prot:4.5,carbs:25, fat:2.1,fiber:1.2,sodium:5},
  {name:'Quinoa, cooked',aliases:['quinoa'],cal:120,prot:4.4,carbs:21.3,fat:1.9,fiber:2.8,sodium:7},
  {name:'Couscous, cooked',aliases:['couscous'],cal:112,prot:3.8,carbs:23.2,fat:0.2,fiber:1.4,sodium:5},
  {name:'Oats, dry',aliases:['oatmeal dry','rolled oats'],cal:389,prot:16.9,carbs:66.3,fat:6.9,fiber:10.6,sodium:2},
  {name:'Bread, whole wheat',aliases:['whole wheat bread','brown bread','volkoren brood'],cal:247,prot:13,carbs:41, fat:4.2,fiber:7,sodium:400},
  {name:'Bread, white',aliases:['white bread','wit brood'],cal:265,prot:9,carbs:49, fat:3.2,fiber:2.7,sodium:491},
  {name:'Tortilla wrap',aliases:['wrap','tortilla'],cal:310,prot:8.5,carbs:50,fat:8.5,fiber:3,sodium:650},
  {name:'Egg, whole',aliases:['eggs','boiled egg','fried egg','ei','eieren'],cal:143,prot:12.6,carbs:0.7,fat:9.5,fiber:0,sodium:142},
  {name:'Chicken breast, cooked',aliases:['chicken','chicken breast','kip','kipfilet'],cal:165,prot:31,carbs:0,fat:3.6,fiber:0,sodium:74},
  {name:'Chicken thigh, cooked',aliases:['chicken thigh'],cal:209,prot:26,carbs:0,fat:10.9,fiber:0,sodium:95},
  {name:'Turkey breast, cooked',aliases:['turkey'],cal:135,prot:30,carbs:0,fat:1,fiber:0,sodium:55},
  {name:'Lean beef, cooked',aliases:['beef','steak'],cal:217,prot:26.1,carbs:0,fat:11.8,fiber:0,sodium:72},
  {name:'Ground beef, cooked',aliases:['beef mince','minced beef','gehakt'],cal:250,prot:26,carbs:0,fat:15,fiber:0,sodium:72},
  {name:'Pork loin, cooked',aliases:['pork'],cal:242,prot:27.3,carbs:0,fat:13.9,fiber:0,sodium:62},
  {name:'Ham',aliases:['ham slices','achterham'],cal:145,prot:21,carbs:1.5,fat:5.5,fiber:0,sodium:1200},
  {name:'Salmon, cooked',aliases:['salmon','zalm'],cal:206,prot:22.1,carbs:0,fat:12.4,fiber:0,sodium:59},
  {name:'Tuna, canned in water',aliases:['tuna'],cal:116,prot:25.5,carbs:0,fat:0.8,fiber:0,sodium:338},
  {name:'Cod, cooked',aliases:['cod fish','cod'],cal:105,prot:22.8,carbs:0,fat:0.9,fiber:0,sodium:78},
  {name:'Mackerel, smoked',aliases:['mackerel','makreel'],cal:305,prot:18.5,carbs:0,fat:25.1,fiber:0,sodium:445},
  {name:'Shrimp, cooked',aliases:['prawns','shrimp'],cal:99,prot:24,carbs:0.2,fat:0.3,fiber:0,sodium:111},
  {name:'Mussels, cooked',aliases:['mussels','mosselen'],cal:172,prot:24,carbs:7.4,fat:4.5,fiber:0,sodium:369},
  {name:'Lobster, cooked',aliases:['lobsters','lobster','kreeft'],cal:89,prot:19,carbs:0,fat:0.9,fiber:0,sodium:486},
  {name:'Greek yogurt, plain',aliases:['greek yoghurt','plain greek yogurt'],cal:97,prot:9,carbs:3.6,fat:5,fiber:0,sodium:36},
  {name:'Yogurt, plain low-fat',aliases:['yoghurt','plain yogurt'],cal:63,prot:5.3,carbs:7, fat:1.6,fiber:0,sodium:70},
  {name:'Skyr, plain',aliases:['skyr'],cal:63,prot:11,carbs:4,fat:0.2,fiber:0,sodium:40},
  {name:'Quark, low-fat',aliases:['kwark','magere kwark'],cal:56,prot:10,carbs:3.9,fat:0.2,fiber:0,sodium:45},
  {name:'Milk, semi-skimmed',aliases:['milk','halfvolle melk'],cal:47,prot:3.5,carbs:4.8,fat:1.6,fiber:0,sodium:44},
  {name:'Cottage cheese',aliases:['cottage cheese'],cal:98,prot:11.1,carbs:3.4,fat:4.3,fiber:0,sodium:364},
  {name:'Gouda cheese',aliases:['cheese','kaas','gouda'],cal:356,prot:25,carbs:2.2,fat:27.4,fiber:0,sodium:819},
  {name:'Cheddar cheese',aliases:['cheddar'],cal:403,prot:24.9,carbs:1.3,fat:33.1,fiber:0,sodium:621},
  {name:'Mozzarella',aliases:['mozzarella cheese'],cal:280,prot:28,carbs:3.1,fat:17.1,fiber:0,sodium:627},
  {name:'Butter',aliases:['roomboter'],cal:717,prot:0.9,carbs:0.1,fat:81.1,fiber:0,sodium:11},
  {name:'Olive oil',aliases:['extra virgin olive oil','olijfolie'],cal:884,prot:0,carbs:0,fat:100,fiber:0,sodium:2},
  {name:'Peanut butter',aliases:['pindakaas'],cal:588,prot:25.1,carbs:20, fat:50, fiber:6,sodium:459},
  {name:'Almonds',aliases:['almond'],cal:579,prot:21.2,carbs:21.6,fat:49.9,fiber:12.5,sodium:1},
  {name:'Walnuts',aliases:['walnut'],cal:654,prot:15.2,carbs:13.7,fat:65.2,fiber:6.7,sodium:2},
  {name:'Lentils, cooked',aliases:['lentils'],cal:116,prot:9,carbs:20.1,fat:0.4,fiber:7.9,sodium:2},
  {name:'Chickpeas, cooked',aliases:['chickpeas','garbanzo beans'],cal:164,prot:8.9,carbs:27.4,fat:2.6,fiber:7.6,sodium:7},
  {name:'Black beans, cooked',aliases:['black beans'],cal:132,prot:8.9,carbs:23.7,fat:0.5,fiber:8.7,sodium:1},
  {name:'Tofu, firm',aliases:['tofu'],cal:144,prot:17.3,carbs:2.8,fat:8.7,fiber:2.3,sodium:14},
  {name:'Hummus',aliases:['houmous'],cal:166,prot:7.9,carbs:14.3,fat:9.6,fiber:6,sodium:379},
  {name:'Dark chocolate',aliases:['chocolate','pure chocolade'],cal:598,prot:7.8,carbs:45.9,fat:42.6,fiber:10.9,sodium:20},
  {name:'Protein powder, whey',aliases:['whey protein','protein powder'],cal:400,prot:80,carbs:8,fat:6,fiber:0,sodium:250}
].map(function(food, i) {
  food.id = 'common_' + i;
  food.refsize = 100;
  food.unit = 'g';
  food.source = 'Common food';
  return food;
});

function normalizeSearchText(value) {
  return String(value || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
function searchCommonFoods(query, existing) {
  var q = normalizeSearchText(query);
  if (!q) return [];
  var existingNames = {};
  (existing || []).forEach(function(f){ existingNames[normalizeSearchText(f.name)] = true; });
  return COMMON_FOODS.map(function(food) {
    var terms = [food.name].concat(food.aliases || []).map(normalizeSearchText);
    var best = 0;
    terms.forEach(function(term) {
      if (term === q) best = Math.max(best, 100);
      else if (term.indexOf(q) !== -1) best = Math.max(best, 80);
      else if (q.indexOf(term) !== -1) best = Math.max(best, 70);
      else {
        var bits = q.split(' ').filter(Boolean);
        var all = bits.length && bits.every(function(bit){ return term.indexOf(bit) !== -1; });
        if (all) best = Math.max(best, 60);
      }
    });
    return {food:food, score:best};
  }).filter(function(hit) {
    return hit.score > 0 && !existingNames[normalizeSearchText(hit.food.name)];
  }).sort(function(a,b){ return b.score - a.score || a.food.name.localeCompare(b.food.name); })
    .slice(0, 8)
    .map(function(hit){ return Object.assign({}, hit.food); });
}

// ── Generate a stable ID for a food (timestamp-based) ──
function foodId() {
  return 'f_' + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
}

// ── Add or update a food in the library ───────────────
// If a food with the same name already exists → update it
// Otherwise → add new entry
function upsertToLibrary(food) {
  var lib   = getLibrary();
  var norm  = normalizeSearchText(food.name);
  var barcode = cleanBarcodeForStorage(food.barcode);
  var hasBarcodeProp = Object.prototype.hasOwnProperty.call(food, 'barcode');
  var idx   = -1;
  for (var i=0; i<lib.length; i++) {
    var libBarcode = cleanBarcodeForStorage(lib[i].barcode);
    if ((barcode && libBarcode === barcode) || normalizeSearchText(lib[i].name) === norm) { idx=i; break; }
  }
  if (barcode) food.barcode = barcode;
  else if (hasBarcodeProp) food.barcode = '';
  else if (idx >= 0 && lib[idx].barcode) food.barcode = lib[idx].barcode;
  food.updated_at = Date.now();
  if (idx >= 0 && !food.id) food.id = lib[idx].id;
  if (!food.id) food.id = foodId();
  if (idx >= 0) {
    lib[idx] = Object.assign({}, lib[idx], food);  // update existing, keep old metadata
  } else {
    lib.push(food);   // add new
  }
  lib.sort(function(a,b){ return a.name.localeCompare(b.name); });
  saveLibrary(lib);
  return food;
}

// ── Delete from library ────────────────────────────────
function deleteLibraryFood(id) {
  if (!id) return;
  var lib = getLibrary().filter(function(f){ return f.id !== id; });
  saveLibrary(lib);
  closeSheet('sh-editfood');
  renderLibrary(document.getElementById('lib-filter') ? document.getElementById('lib-filter').value : '');
  showToast('Removed from library');
  if (hasSupabaseConfig()) deleteLibraryFoodRemote(id).catch(function(){});
}

async function deleteLibraryFoodRemote(id) {
  var cfg = getSupabaseConfig();
  await fetch(supabaseRestUrl(cfg, cfg.foodsTable, '?id=eq.' + encodeURIComponent(id)), {
    method: 'DELETE',
    headers: supabaseHeaders(cfg)
  });
}

// ── Search library (for add-food dropdown) ─────────────
// ── Debounce handle for online search ──────────────────
var _webSearchTimer = null;
var _webSearchSeq    = 0; // guards against stale async responses overwriting newer ones

function searchLibrary(query) {
  var resultsEl = document.getElementById('lib-results');
  if (!resultsEl) return;
  var q = (query || '').trim().toLowerCase();

  if (_webSearchTimer) { clearTimeout(_webSearchTimer); _webSearchTimer = null; }

  if (!q) { resultsEl.classList.remove('show'); resultsEl.innerHTML=''; return; }

  var lib  = getLibrary();
  var normQ = normalizeSearchText(q);
  if (!normQ && !/\d{6,}/.test(q)) { resultsEl.classList.remove('show'); resultsEl.innerHTML=''; return; }
  var qBarcode = normalizeBarcode(q);
  var hits = lib.filter(function(f){
    var nameHit = normQ && normalizeSearchText(f.name).indexOf(normQ) !== -1;
    var barcodeHit = qBarcode.length >= 6 && String(f.barcode || '').indexOf(qBarcode) !== -1;
    return nameHit || barcodeHit;
  }).slice(0,8);
  var commonHits = searchCommonFoods(q, hits).slice(0, Math.max(0, 8 - hits.length));
  hits = hits.concat(commonHits);

  renderLocalResults(resultsEl, hits, q);

  // If we have plenty of strong local matches, don't bother going online.
  // Otherwise, after a short pause in typing, search free food databases.
  if (hits.length < 4 && q.length >= 3) {
    var mySeq = ++_webSearchSeq;
    _webSearchTimer = setTimeout(function() {
      searchFoodOnline(q, mySeq, hits);
    }, 550);
  }
}

function renderLocalResults(resultsEl, hits, q, webHits, webLoading) {
  var html = '';

  if (hits.length) {
    html += hits.map(function(f) {
      var macros   = 'P '+(f.prot||0)+'g &middot; C '+(f.carbs||0)+'g &middot; F '+(f.fat||0)+'g';
      var perLabel = f.refsize ? ' / '+ f.refsize + (f.unit||'g') : '';
      var badge = f.source === 'Common food' ? 'Common' : 'Your library';
      return '<div class="food-result-item" data-kind="local" data-id="'+esc(f.id)+'">' +
        '<div><div class="fri-name">'+esc(f.name)+'<span class="fri-source-badge">'+esc(badge)+'</span></div>' +
        '<div class="fri-macros">'+(f.cal||0)+' kcal &middot; '+macros+perLabel+'</div></div>' +
      '</div>';
    }).join('');
  }

  if (webLoading) {
    html += '<div class="food-results-loading"><div class="spin" style="border-top-color:var(--primary)"></div>Searching food databases…</div>';
  } else if (webHits && webHits.length) {
    html += '<div class="food-results-section-hdr">From the internet</div>';
    html += webHits.map(function(f, i) {
      var macros = 'P '+(f.prot||0)+'g &middot; C '+(f.carbs||0)+'g &middot; F '+(f.fat||0)+'g';
      var perLabel = f.refsize ? ' / '+ f.refsize + (f.unit||'g') : '';
      return '<div class="food-result-item" data-kind="web" data-webidx="'+i+'">' +
        '<div><div class="fri-name">'+esc(f.name)+'<span class="fri-source-badge web">'+esc(f.source||'Web')+'</span></div>' +
        '<div class="fri-macros">'+(f.cal||0)+' kcal &middot; '+macros+perLabel+'</div></div>' +
      '</div>';
    }).join('');
  } else if (webHits && !webHits.length && !hits.length) {
    html += '<div class="food-results-empty">No matches found online either — fill in details below, or try a more specific name</div>';
  }

  if (!html) {
    html = '<div class="food-results-empty">No matches — fill in details below</div>';
  }

  resultsEl.innerHTML = html;
  resultsEl.classList.add('show');

  // Local result handlers
  var localItems = resultsEl.querySelectorAll('[data-kind="local"]');
  for (var i=0; i<localItems.length; i++) {
    var localFood = hits[i];
    localItems[i].addEventListener('click', (function(food) {
      return function() { fillFromLibrary(food); };
    })(localFood));
  }

  // Web result handlers (stored on a temp array so we don't re-fetch on click)
  if (webHits && webHits.length) {
    var webItems = resultsEl.querySelectorAll('[data-kind="web"]');
    for (var j=0; j<webItems.length; j++) {
      webItems[j].addEventListener('click', (function(food) {
        return function() { fillFromWebResult(food); };
      })(webHits[j]));
    }
  }
}

// ── Search free online food databases ──────────────────
// Tries Open Food Facts (global branded products) first, then
// USDA FoodData Central (best for generic/whole foods like "rice",
// "chicken breast", "banana" — exactly the case with no barcode/label).
// Both are free; OFF needs no key, USDA uses the public DEMO_KEY.
async function searchFoodOnline(query, mySeq, localHits) {
  var resultsEl = document.getElementById('lib-results');
  if (!resultsEl) return;
  renderLocalResults(resultsEl, localHits, query, null, true); // show loading state

  var results = [];
  var offFields = [
    'product_name','product_name_en','product_name_nl',
    'generic_name','generic_name_en','generic_name_nl',
    'brands','brands_tags','stores','stores_tags','countries_tags','languages_tags',
    'nutriments','serving_quantity','serving_quantity_unit'
  ].join(',');

  function searchTermsFor(term) {
    var raw = String(term || '').trim();
    var terms = raw ? [raw] : [];
    var norm = normalizeSearchText(raw);
    if (norm.length > 3 && /s$/.test(norm)) terms.push(norm.replace(/s$/, ''));
    if (/ies$/.test(norm)) terms.push(norm.replace(/ies$/, 'y'));
    return terms.filter(function(t, i, arr) {
      return t && arr.indexOf(t) === i;
    }).slice(0, 3);
  }

  function parseOFFSearchProduct(p, source) {
    var nm = p.nutriments || {};
    var baseName = pickOFFName(p);
    if (!baseName) return null;
    var qNorm = normalizeSearchText(query);
    var qFirst = qNorm.split(' ')[0];
    // Match the query against the product's English AND Dutch names (so
    // "kwark" finds a product whose English name is "quark"), and show the
    // name that actually matched.
    function nameMatches(name) {
      var text = normalizeSearchText(name + ' ' + (p.brands || ''));
      return !qNorm || text.indexOf(qFirst) !== -1 || qNorm.indexOf(text) !== -1;
    }
    if (!nameMatches(baseName)) {
      var labelName = pickOFFName(p, OFF_NAME_FIELDS_LABEL);
      if (!labelName || !nameMatches(labelName)) return null;
      baseName = labelName;
    }

    var calPer100 = offNutriment(nm, ['energy-kcal_100g','energy-kcal']);
    if (!calPer100 && nm['energy_100g']) calPer100 = Number(nm['energy_100g']) / 4.184;
    var prot = offNutriment(nm, ['proteins_100g','proteins','protein_100g','protein']);
    var carbs = offNutriment(nm, ['carbohydrates_100g','carbohydrates','carbohydrate_100g','carbohydrate']);
    var fat = offNutriment(nm, ['fat_100g','fat','lipids_100g','lipids']);
    if (!(calPer100 > 0 || prot > 0 || carbs > 0 || fat > 0)) return null;

    var brand = (p.brands || '').split(',')[0].trim();
    var storeText = [p.stores, p.stores_tags, p.brands, p.countries_tags].join(' ').toLowerCase();
    var store = detectNlStore(p);
    var unit = p.serving_quantity_unit === 'ml' ? 'ml' : 'g';
    var score = 0;
    if (source.indexOf('NL') !== -1 || /netherlands|nederland|nl/.test(storeText)) score += 30;
    if (store) score += 50;
    if (normalizeSearchText(baseName) === qNorm) score += 35;
    if (normalizeSearchText(baseName).indexOf(qNorm) !== -1) score += 20;
    if (brand) score += 5;

    return {
      name: baseName + (brand ? ' (' + brand + ')' : ''),
      source: store ? store : source,
      refsize: 100,
      unit: unit,
      cal: rnd(calPer100),
      prot: rnd(prot),
      carbs: rnd(carbs),
      fat: rnd(fat),
      fiber: rnd(offNutriment(nm, ['fiber_100g','fiber','fibers_100g','fibers'])),
      sodium: rnd(offNutriment(nm, ['sodium_100g','sodium']) * 1000),
      _score: score
    };
  }
  async function tryOFFTextSearch(host, term, source) {
    try {
      var url = 'https://' + host + '/cgi/search.pl?search_terms=' + encodeURIComponent(term) +
        '&search_simple=1&action=process&json=1&page_size=10&lc=en&fields=' + encodeURIComponent(offFields);
      var res = await fetchWithTimeout(url, 7500);
      if (!res.ok) return;
      var data = await safeJson(res);
      if (data && Array.isArray(data.products)) {
        data.products.forEach(function(p) {
          var parsed = parseOFFSearchProduct(p, source);
          if (parsed) results.push(parsed);
        });
      }
    } catch(e) {}
  }
  async function tryUSDAFoodData(term) {
    try {
      var url = 'https://api.nal.usda.gov/fdc/v1/foods/search?api_key=DEMO_KEY&pageSize=6&dataType=Foundation,SR%20Legacy,Survey%20(FNDDS)&query=' + encodeURIComponent(term);
      var res = await fetchWithTimeout(url, 7500);
      if (!res.ok) return;
      var data = await safeJson(res);
      if (!data || !Array.isArray(data.foods)) return;
      data.foods.forEach(function(food) {
        var nutrients = {};
        function keep(key, value) {
          if (value > 0 && (nutrients[key] === undefined || nutrients[key] === 0)) nutrients[key] = value;
        }
        (food.foodNutrients || []).forEach(function(n) {
          var nutrientName = (n.nutrientName || '').toLowerCase();
          var unitName = String(n.unitName || '').toUpperCase();
          var value = Number(n.value) || 0;
          if (nutrientName === 'energy' && unitName === 'KCAL') keep('cal', value);
          else if (nutrientName === 'energy' && !nutrients.cal && unitName === 'KJ') keep('cal', value / 4.184);
          else if (nutrientName === 'protein') keep('prot', value);
          else if (nutrientName === 'carbohydrate, by difference') keep('carbs', value);
          else if (nutrientName === 'total lipid (fat)') keep('fat', value);
          else if (nutrientName === 'fiber, total dietary') keep('fiber', value);
          else if (nutrientName === 'sodium, na') keep('sodium', value);
        });
        var name = String(food.description || '').toLowerCase().replace(/\b\w/g, function(c){ return c.toUpperCase(); });
        if (!name || hasArabicScript(name)) return;
        if (!(nutrients.cal > 0 || nutrients.prot > 0 || nutrients.carbs > 0 || nutrients.fat > 0)) return;
        results.push({
          name: name,
          source: 'USDA',
          refsize: 100, unit:'g',
          cal: rnd(nutrients.cal || 0),
          prot: rnd(nutrients.prot || 0),
          carbs: rnd(nutrients.carbs || 0),
          fat: rnd(nutrients.fat || 0),
          fiber: rnd(nutrients.fiber || 0),
          sodium: rnd(nutrients.sodium || 0),
          _score: 10
        });
      });
    } catch(e) {}
  }

  var searchTerms = searchTermsFor(query);
  for (var sti = 0; sti < searchTerms.length && results.length < 6; sti++) {
    await tryOFFTextSearch('nl.openfoodfacts.org', searchTerms[sti], 'Open Food Facts NL');
  }
  for (var stw = 0; stw < searchTerms.length && results.length < 5; stw++) {
    await tryOFFTextSearch('world.openfoodfacts.org', searchTerms[stw], 'Open Food Facts');
  }
  for (var stu = 0; stu < searchTerms.length && results.length < 4; stu++) {
    await tryUSDAFoodData(searchTerms[stu]);
  }

  // Discard stale results if the user kept typing and a newer search started
  if (mySeq !== _webSearchSeq) return;

  // De-duplicate near-identical names, cap at 6
  var seen = {};
  var deduped = [];
  results.sort(function(a,b){ return (b._score || 0) - (a._score || 0); });
  results.forEach(function(r) {
    var key = normalizeSearchText(r.name).slice(0, 45);
    if (!seen[key]) { seen[key] = true; deduped.push(r); }
  });
  deduped = deduped.slice(0, 6);

  renderLocalResults(resultsEl, localHits, query, deduped, false);
}

// ── Fill add-food form from an online search result ────
function fillFromWebResult(food) {
  document.getElementById('add-name').value = food.name;
  var refEl = document.getElementById('add-ref-size');
  if (refEl) refEl.value = food.refsize || 100;
  var unitEl = document.getElementById('add-unit');
  if (unitEl) unitEl.value = food.unit || 'g';

  var fmap = {
    'add-cal-ref':    food.cal,
    'add-prot-ref':   food.prot,
    'add-carbs-ref':  food.carbs,
    'add-fat-ref':    food.fat,
    'add-fiber-ref':  food.fiber,
    'add-sodium-ref': food.sodium
  };
  Object.keys(fmap).forEach(function(id) {
    var el = document.getElementById(id);
    if (el && fmap[id] != null) el.value = fmap[id];
  });

  var servEl = document.getElementById('add-serving');
  if (servEl) { servEl.value = food.refsize || 100; delete servEl.dataset.touched; }
  var refEl2 = document.getElementById('add-ref-size');
  if (refEl2) refEl2.value = food.refsize || 100;

  var res = document.getElementById('lib-results');
  if (res) { res.classList.remove('show'); res.innerHTML=''; }
  var srch = document.getElementById('lib-search');
  if (srch) srch.value = '';

  scalePortions('add');
  showToast(food.name + ' loaded from ' + (food.source || 'web') + ' — saved to your library too');

  // Auto-save to local library so the next search finds it instantly,
  // without needing to go back online.
  upsertToLibrary({
    name:    food.name,
    refsize: food.refsize || 100,
    unit:    food.unit || 'g',
    cal:     food.cal    || 0,
    prot:    food.prot   || 0,
    carbs:   food.carbs  || 0,
    fat:     food.fat    || 0,
    fiber:   food.fiber  || 0,
    sodium:  food.sodium || 0
  });
  if (hasSupabaseConfig()) {
    syncLibrary().catch(function(){});
  }
}

// ── Fill add-food form from a library food ─────────────
function fillFromLibrary(food) {
  document.getElementById('add-name').value = food.name;
  var refEl = document.getElementById('add-ref-size');
  if (refEl) refEl.value = food.refsize || 100;
  var unitEl = document.getElementById('add-unit');
  if (unitEl) unitEl.value = food.unit || 'g';

  // Fill reference macro fields
  var fmap = {
    'add-cal-ref':   food.cal,
    'add-prot-ref':  food.prot,
    'add-carbs-ref': food.carbs,
    'add-fat-ref':   food.fat,
    'add-fiber-ref': food.fiber,
    'add-sugar-ref': food.sugar,
    'add-sodium-ref':food.sodium
  };
  Object.keys(fmap).forEach(function(id) {
    var el = document.getElementById(id);
    if (el && fmap[id] != null) el.value = fmap[id];
  });

  // Set my-serving to reference size by default
  var servEl = document.getElementById('add-serving');
  if (servEl) servEl.value = food.refsize || 100;

  // Hide dropdown, clear search
  var res = document.getElementById('lib-results');
  if (res) { res.classList.remove('show'); res.innerHTML=''; }
  var srch = document.getElementById('lib-search');
  if (srch) srch.value = '';

  // Trigger scaling preview
  scalePortions('add');
  showToast(food.name + ' loaded');
}

// ── Render library sheet ───────────────────────────────

// Pure cooking fats — oils, butter, sprays — are technically "fat-dense",
// so an algorithmic pick (like the AI meal planner) would otherwise keep
// surfacing "40g of olive oil" as a realistic-looking suggestion.
// Mathematically fine, not a realistic food suggestion, so these are
// excluded outright. Includes Dutch terms since the library may have
// entries in either language. Nut butters (peanut butter, pindakaas,
// etc.) are real, diverse foods people eat — excepted so they aren't
// caught by the "butter" substring.
var SUGGESTION_EXCLUDE_TERMS = [
  // english
  'butter', 'margarine', 'oil', 'cooking spray', 'lard', 'shortening',
  'ghee', 'tallow', 'duck fat', 'bacon fat', 'schmaltz', 'drippings',
  // dutch
  'boter', 'olie', 'kookspray', 'bakspray', 'reuzel', 'frituurvet',
  'braadvet', 'spekvet', 'smeervet'
];
var SUGGESTION_EXCLUDE_EXCEPTIONS = [
  'peanut butter', 'almond butter', 'cashew butter', 'nut butter', 'seed butter',
  'pindakaas', 'amandelpasta', 'notenpasta', 'cashewpasta'
];
function isExcludedFromSuggestions(food) {
  var name = ' ' + (food.name || '').toLowerCase().trim() + ' ';
  var isException = SUGGESTION_EXCLUDE_EXCEPTIONS.some(function(ex) { return name.indexOf(ex) !== -1; });
  if (isException) return false;
  return SUGGESTION_EXCLUDE_TERMS.some(function(term) { return name.indexOf(term) !== -1; });
}
