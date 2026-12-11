// ─────────────────────────────────────────────
//  CONSTANTS & STATE
// ─────────────────────────────────────────────
var MEALS       = ['breakfast','lunch','dinner','snacks'];
var MEAL_LABELS = {breakfast:'Breakfast',lunch:'Lunch',dinner:'Dinner',snacks:'Snacks'};

var knownToday  = isoToday();
var currentDate = knownToday;

function pad2(n) {
  return String(n).padStart(2, '0');
}
function localISOFromDate(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function isoToday() {
  return localISOFromDate(new Date());
}
function shiftDate(iso, n) {
  var parts = String(iso || isoToday()).split('-').map(Number);
  var d = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 12, 0, 0);
  d.setDate(d.getDate() + n);
  return localISOFromDate(d);
}
function localDateFromISO(iso) {
  var parts = String(iso || isoToday()).split('-').map(Number);
  return new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 12, 0, 0);
}

// ─────────────────────────────────────────────
//  STORAGE
// ─────────────────────────────────────────────
// ── Storage engine ─────────────────────────────────────────────
// The diary (state) and the food library live in IndexedDB, which has far
// more room than localStorage (about 5 MB). An in-memory copy keeps
// getState()/getLibrary() synchronous. On first run, and whenever an older
// version of the app has written to localStorage since, that data is moved
// into IndexedDB and removed from localStorage. If IndexedDB can't be opened
// on a device that never used it, the app keeps working on localStorage.
var STORE_LS_KEYS = { state: 'morsel', foods: 'morsel_foods' };
var _store = { mode: 'booting', db: null, data: {} };

function _clone(v) {
  if (v == null) return v;
  return typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v));
}
function _lsRead(name) {
  try {
    var raw = localStorage.getItem(STORE_LS_KEYS[name]);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function _idbOpen() {
  return new Promise(function(resolve, reject) {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB not supported'));
    var timer = setTimeout(function() { reject(new Error('IndexedDB timed out')); }, 8000);
    var req = indexedDB.open('morsel', 1);
    req.onupgradeneeded = function() { req.result.createObjectStore('kv'); };
    req.onsuccess = function() { clearTimeout(timer); resolve(req.result); };
    req.onerror   = function() { clearTimeout(timer); reject(req.error); };
    req.onblocked = function() { clearTimeout(timer); reject(new Error('IndexedDB blocked')); };
  });
}
function _idbRequest(db, mode, fn) {
  return new Promise(function(resolve, reject) {
    var tx = db.transaction('kv', mode);
    var req = fn(tx.objectStore('kv'));
    tx.oncomplete = function() { resolve(req ? req.result : undefined); };
    tx.onerror = tx.onabort = function() { reject(tx.error || new Error('IndexedDB write failed')); };
  });
}
var storageReady = (async function() {
  var usedIdbBefore = false;
  try { usedIdbBefore = localStorage.getItem('morsel_store') === 'idb'; } catch (e) {}
  try {
    var db = await _idbOpen();
    var names = ['state', 'foods'];
    for (var i = 0; i < names.length; i++) {
      var name = names[i];
      var fromLs = _lsRead(name);
      if (fromLs !== null) {
        await _idbRequest(db, 'readwrite', function(st) { return st.put(fromLs, name); });
        try { localStorage.removeItem(STORE_LS_KEYS[name]); } catch (e) {}
        _store.data[name] = fromLs;
      } else {
        _store.data[name] = await _idbRequest(db, 'readonly', function(st) { return st.get(name); });
      }
    }
    db.onversionchange = function() { db.close(); };
    _store.db = db;
    _store.mode = 'idb';
    try { localStorage.setItem('morsel_store', 'idb'); } catch (e) {}
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function() {});
  } catch (err) {
    if (typeof console !== 'undefined') console.warn('IndexedDB unavailable', err);
    // Never fall back to (empty) localStorage once data lives in IndexedDB:
    // saving there would later overwrite the real diary.
    _store.mode = usedIdbBefore ? 'unavailable' : 'ls';
  }
  return _store.mode;
})();

function _storeRead(name) {
  if (_store.mode === 'idb') return _clone(_store.data[name]);
  return _lsRead(name);
}
function _storeWrite(name, value) {
  if (_store.mode === 'booting') {
    storageReady.then(function() { _storeWrite(name, value); });
    return true;
  }
  if (_store.mode === 'unavailable') {
    showToast('Storage is unavailable right now. Close and reopen the app before making changes.');
    return false;
  }
  if (_store.mode === 'idb') {
    _store.data[name] = _clone(value);
    _idbRequest(_store.db, 'readwrite', function(st) { return st.put(_store.data[name], name); })
      .catch(reportStorageError);
    return true;
  }
  try {
    localStorage.setItem(STORE_LS_KEYS[name], JSON.stringify(value));
    return true;
  } catch (e) {
    reportStorageError(e);
    return false;
  }
}
function _storeClear(name) {
  if (_store.mode === 'idb') {
    _store.data[name] = null;
    _idbRequest(_store.db, 'readwrite', function(st) { return st.delete(name); }).catch(reportStorageError);
  } else if (_store.mode !== 'unavailable') {
    try { localStorage.removeItem(STORE_LS_KEYS[name]); } catch (e) {}
  }
}

function getState() {
  try {
    return _storeRead('state') || mkState();
  } catch(e) {
    return mkState();
  }
}
function mkState() {
  return {
    goals: {cal:2000,prot:160,carbs:200,fat:65,fiber:30},
    days:  {}
  };
}
function saveState(s) {
  return _storeWrite('state', s);
}
function reportStorageError(e) {
  if (typeof console !== 'undefined') console.warn('Storage write failed', e);
  if (typeof showToast === 'function') showToast('Could not save: device storage is full. Export a backup in Settings.');
}
// ── Deletion tombstones — log entry ids removed locally that still
//    need to be deleted on Supabase next time we sync ──
function getDeletedLogIds() {
  try {
    var raw = localStorage.getItem('morsel_deleted_log_ids');
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch(e) { return []; }
}
function addDeletedLogId(id) {
  if (!id) return;
  var ids = getDeletedLogIds();
  if (ids.indexOf(id) === -1) ids.push(id);
  localStorage.setItem('morsel_deleted_log_ids', JSON.stringify(ids));
}
function clearDeletedLogIds(idsToRemove) {
  var remaining = getDeletedLogIds().filter(function(id) { return idsToRemove.indexOf(id) === -1; });
  localStorage.setItem('morsel_deleted_log_ids', JSON.stringify(remaining));
}
function formatRelativeTime(ms) {
  var diff = Date.now() - (ms || 0);
  if (!ms || diff < 0) return '';
  if (diff < 5000) return 'just now';
  if (diff < 60000) return Math.floor(diff / 1000) + 's ago';
  if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
  if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
  return Math.floor(diff / 86400000) + 'd ago';
}
function getSupabaseConfig() {
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem('morsel_supabase') || '{}') || {}; }
  catch(e) { saved = {}; }
  var url = (saved.url || (typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : '') || '').trim();
  url = url.replace(/\/+$/, '');
  return {
    url: url,
    key: (saved.key || (typeof SUPABASE_KEY !== 'undefined' ? SUPABASE_KEY : '') || '').trim(),
    logsTable: (saved.logsTable || (typeof SUPABASE_TABLE !== 'undefined' ? SUPABASE_TABLE : '') || 'morsel_logs').trim(),
    foodsTable: (saved.foodsTable || (typeof SUPABASE_FOODS !== 'undefined' ? SUPABASE_FOODS : '') || 'morsel_foods').trim()
  };
}
function saveSupabaseConfig(cfg) {
  localStorage.setItem('morsel_supabase', JSON.stringify(cfg));
}
// Morsel can share a Supabase project with other apps (e.g. Qorvexa's
// gym_data). It only ever reads and writes tables named morsel_* (or the
// older nutriscan_*), so it can never touch another app's data.
function isMorselTableName(name) {
  return /^(morsel|nutriscan)_[a-z0-9_]{1,50}$/.test(String(name || ''));
}
function hasSupabaseConfig(cfg) {
  cfg = cfg || getSupabaseConfig();
  return !!(cfg.url && cfg.key && isMorselTableName(cfg.logsTable) &&
            isMorselTableName(cfg.foodsTable) && cfg.logsTable !== cfg.foodsTable);
}
function updateSettingsSyncDot(ok) {
  var configured = hasSupabaseConfig();
  if (!configured) {
    localStorage.removeItem('morsel_sync_ok');
  } else {
    if (ok === undefined) ok = localStorage.getItem('morsel_sync_ok') === '1';
    localStorage.setItem('morsel_sync_ok', ok ? '1' : '0');
  }
  var synced = configured && localStorage.getItem('morsel_sync_ok') === '1';

  var dot = document.getElementById('settings-sync-dot');
  if (dot) dot.classList.toggle('synced', synced);

  var accDot = document.getElementById('acc-sync-dot');
  if (accDot) accDot.classList.toggle('synced', synced);

  var badge = document.getElementById('acc-sync-badge');
  if (badge) {
    if (!configured) {
      badge.textContent = 'Not connected';
    } else if (synced) {
      var lastSync = parseInt(localStorage.getItem('morsel_last_synced_at') || '0', 10);
      var rel = formatRelativeTime(lastSync);
      badge.textContent = rel ? ('Synced ' + rel) : 'Connected';
    } else {
      badge.textContent = 'Needs attention';
    }
  }

  var section = document.getElementById('acc-sync');
  if (section) section.classList.toggle('open', !synced);
}
function toggleAccordion(id) {
  var el = document.getElementById(id);
  if (el) el.classList.toggle('open');
}
function supabaseRestUrl(cfg, table, query) {
  return cfg.url + '/rest/v1/' + encodeURIComponent(table) + (query || '');
}
function supabaseHeaders(cfg, extra) {
  var headers = {
    'apikey': cfg.key,
    'Authorization': 'Bearer ' + cfg.key
  };
  Object.keys(extra || {}).forEach(function(k){ headers[k] = extra[k]; });
  return headers;
}
function getDay(date) {
  var s = getState();
  if (!s.days[date]) {
    s.days[date] = {
      meals: {breakfast:[],lunch:[],dinner:[],snacks:[]},
    };
  }
  return s.days[date];
}
function saveDay(date, day) {
  var s = getState();
  if (!s.days) s.days = {};
  s.days[date] = day;
  saveState(s);
}

// ── Meal PLANS — deliberately stored under a separate top-level key
//    (s.plans) from real logs (s.days). A planned meal is not something
//    you've eaten — it must never be counted by streaks, weekly stats,
//    or the "remaining today" math elsewhere in the app. Only an
//    explicit "Log this meal" (see logPlannedMeal) moves items from
//    here into the real log. ──
function getPlanDay(date) {
  var s = getState();
  if (!s.plans) s.plans = {};
  if (!s.plans[date]) {
    s.plans[date] = {meals: {breakfast:[], lunch:[], dinner:[], snacks:[]}};
  }
  return s.plans[date];
}
function savePlanDay(date, planDay) {
  var s = getState();
  if (!s.plans) s.plans = {};
  s.plans[date] = planDay;
  saveState(s);
}

// ─────────────────────────────────────────────
//  RENDER TODAY


// ─────────────────────────────────────────────
//  DIARY


// ─────────────────────────────────────────────
//  ADD FOOD

// ═══════════════════════════════════════════════════════
//  PORTION SCALING ENGINE
//  Reference values (per 100g or per serving on label)
//  × (my_serving / ref_size) × portions  = logged values
// ═══════════════════════════════════════════════════════

// Per-prefix state: tracks whether the scaled cal was manually overridden
var scaleOverride = {}; // prefix → true means user typed cal manually

function scalePortions(prefix) {
  var isAdd  = prefix === 'add';

  // ── Read reference fields ──────────────────────────────────────────
  var refSize   = parseFloat(document.getElementById(isAdd ? 'add-ref-size'  : 'scan-serving').value)    || 0;
  var calRef    = parseFloat(document.getElementById(isAdd ? 'add-cal-ref'   : 'scan-cal').value)         || 0;
  var protRef   = parseFloat(document.getElementById(isAdd ? 'add-prot-ref'  : 'scan-prot').value)        || 0;
  var carbRef   = parseFloat(document.getElementById(isAdd ? 'add-carbs-ref' : 'scan-carbs').value)       || 0;
  var fatRef    = parseFloat(document.getElementById(isAdd ? 'add-fat-ref'   : 'scan-fat').value)         || 0;
  var fiberRef  = parseFloat(document.getElementById(isAdd ? 'add-fiber-ref' : 'scan-fiber').value)       || 0;
  var sugarRef  = isAdd ? (parseFloat(document.getElementById('add-sugar-ref').value) || 0) : 0;
  var sodRef    = parseFloat(document.getElementById(isAdd ? 'add-sodium-ref': 'scan-sodium').value)      || 0;

  // ── Read portion fields ────────────────────────────────────────────
  var servingEl = document.getElementById(isAdd ? 'add-serving' : 'scan-my-serving');
  var myServing = parseFloat(servingEl.value) || 0;
  var portions  = parseFloat(document.getElementById(isAdd ? 'add-portions'  : 'scan-portions').value)    || 1;

  // Convenience: when a reference size is entered and the amount-eaten
  // field is still untouched, pre-fill it with the same value (1:1 case
  // — the common scenario). The user can then change it for cases like
  // "I only used 2g of this 100g olive oil spray". This writes a REAL
  // value (not just a placeholder) so there's never ambiguity about
  // what will be logged.
  if (refSize > 0 && myServing <= 0 && !servingEl.dataset.touched) {
    servingEl.value = refSize;
    myServing = refSize;
  }

  // ── Auto-calc cal from macros if no cal entered ────────────────────
  if (calRef === 0 && (protRef > 0 || carbRef > 0 || fatRef > 0)) {
    calRef = Math.round(protRef * 4 + carbRef * 4 + fatRef * 9);
    var calRefEl = document.getElementById(isAdd ? 'add-cal-ref' : 'scan-cal');
    if (calRefEl && !scaleOverride[prefix]) {
      calRefEl.value = calRef;
      calRefEl.classList.add('auto');
    }
  }

  // ── Scale factor ───────────────────────────────────────────────────
  // CRITICAL: never silently substitute refSize when myServing is blank.
  // That caused the olive-oil-spray bug: 100g/828kcal ref with blank
  // "Amount I ate" silently logged the full 828kcal instead of ~15kcal.
  // Require an explicit amount; if missing, factor stays 0 so the
  // preview clearly shows 0 instead of a misleadingly large number.
  var amountMissing = (myServing <= 0);
  var factor = 0;
  if (refSize > 0 && myServing > 0) {
    factor = (myServing / refSize) * portions;
  } else if (refSize === 0 && myServing > 0) {
    // No ref size given — direct entry, amount IS the value, just apply portions
    factor = portions;
  }

  // ── Compute scaled values ──────────────────────────────────────────
  function sc(v) { return Math.round(v * factor * 100) / 100; }
  var sCal   = sc(calRef);
  var sProt  = sc(protRef);
  var sCarb  = sc(carbRef);
  var sFat   = sc(fatRef);

  // ── Update preview panel ───────────────────────────────────────────
  var prevWrap = document.getElementById(isAdd ? 'add-preview' : 'scan-preview');
  if (prevWrap) {
    var hasRef = (calRef > 0 || protRef > 0 || carbRef > 0 || fatRef > 0);
    prevWrap.style.display = hasRef ? 'block' : 'none';
    if (hasRef) {
      var ids = isAdd
        ? ['prev-cal','prev-prot','prev-carb','prev-fat']
        : ['scan-prev-cal','scan-prev-prot','scan-prev-carb','scan-prev-fat'];
      var warnId = isAdd ? 'add-preview-warn' : 'scan-preview-warn';
      var warnEl = document.getElementById(warnId);
      if (amountMissing && refSize > 0) {
        // Show a clear warning instead of a silently wrong number
        document.getElementById(ids[0]).textContent = '—';
        document.getElementById(ids[1]).textContent = '—';
        document.getElementById(ids[2]).textContent = '—';
        document.getElementById(ids[3]).textContent = '—';
        if (warnEl) { warnEl.style.display = 'block'; warnEl.textContent = 'Enter how much you actually ate above ↑'; }
      } else {
        document.getElementById(ids[0]).textContent = sCal;
        document.getElementById(ids[1]).textContent = sProt + 'g';
        document.getElementById(ids[2]).textContent = sCarb + 'g';
        document.getElementById(ids[3]).textContent = sFat  + 'g';
        if (warnEl) warnEl.style.display = 'none';
      }
    }
  }
}

// ── Helpers to read scaled final values for logging ───────────────
function getScaledEntry(prefix) {
  var isAdd  = prefix === 'add';
  var refSize  = parseFloat(document.getElementById(isAdd ? 'add-ref-size'  : 'scan-serving').value)   || 0;
  var calRef   = parseFloat(document.getElementById(isAdd ? 'add-cal-ref'   : 'scan-cal').value)        || 0;
  var protRef  = parseFloat(document.getElementById(isAdd ? 'add-prot-ref'  : 'scan-prot').value)       || 0;
  var carbRef  = parseFloat(document.getElementById(isAdd ? 'add-carbs-ref' : 'scan-carbs').value)      || 0;
  var fatRef   = parseFloat(document.getElementById(isAdd ? 'add-fat-ref'   : 'scan-fat').value)        || 0;
  var fiberRef = parseFloat(document.getElementById(isAdd ? 'add-fiber-ref' : 'scan-fiber').value)      || 0;
  var sugarRef = isAdd ? (parseFloat(document.getElementById('add-sugar-ref').value) || 0) : 0;
  var sodRef   = parseFloat(document.getElementById(isAdd ? 'add-sodium-ref': 'scan-sodium').value)     || 0;

  var myServing = parseFloat(document.getElementById(isAdd ? 'add-serving'  : 'scan-my-serving').value) || 0;
  var portions  = parseFloat(document.getElementById(isAdd ? 'add-portions' : 'scan-portions').value)   || 1;

  // auto-fill cal from macros if missing
  if (calRef === 0 && (protRef > 0 || carbRef > 0 || fatRef > 0)) {
    calRef = Math.round(protRef * 4 + carbRef * 4 + fatRef * 9);
  }

  // CRITICAL FIX: never silently substitute refSize when myServing is blank.
  // The old line "if (myServing<=0 && refSize>0) myServing=refSize" caused
  // a 100g/828kcal olive-oil-spray reference to log the FULL 828kcal even
  // when the user only wanted ~1-2g (one spray, ~15kcal). Submission is
  // blocked by submitAdd/submitScan when amount is genuinely missing, so
  // here we simply compute factor=0 in that case rather than guessing.
  var factor = 0;
  if (refSize > 0 && myServing > 0) factor = (myServing / refSize) * portions;
  else if (refSize === 0 && myServing > 0) factor = portions; // direct entry, no ref size given

  function sc(v) { return Math.round(v * factor * 100) / 100; }

  var servingLabel = myServing;

  return {
    cal:     sc(calRef),
    prot:    sc(protRef),
    carbs:   sc(carbRef),
    fat:     sc(fatRef),
    fiber:   sc(fiberRef),
    sugar:   sc(sugarRef),
    sodium:  sc(sodRef),
    serving: servingLabel > 0 ? servingLabel : '',
    unit:    document.getElementById(isAdd ? 'add-unit' : 'scan-unit').value,
    portions: portions,
    refSize:  refSize
  };
}
