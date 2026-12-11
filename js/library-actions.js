// ── Quick-add from library (opens add sheet pre-filled) ─
function quickAddFromLib(id, amountOverride) {
  var food = getLibrary().filter(function(f){ return f.id===id; })[0];
  if (!food) return;
  closeSheet('sh-library');
  openAddSheet(null);
  // fill after sheet opens (slight delay for DOM)
  setTimeout(function(){
    fillFromLibrary(food);
    if (amountOverride) {
      var servEl = document.getElementById('add-serving');
      if (servEl) {
        servEl.value = amountOverride;
        scalePortions('add');
      }
    }
  }, 80);
}

// ── Open edit sheet ────────────────────────────────────
function openEditFood(id) {
  var food = getLibrary().filter(function(f){ return f.id===id; })[0];
  if (!food) return;
  document.getElementById('ef-id').value    = food.id;
  document.getElementById('ef-name').value  = food.name;
  document.getElementById('ef-barcode').value = food.barcode || '';
  document.getElementById('ef-refsize').value= food.refsize||100;
  document.getElementById('ef-unit').value  = food.unit||'g';
  document.getElementById('ef-cal').value   = food.cal||'';
  document.getElementById('ef-prot').value  = food.prot||'';
  document.getElementById('ef-carbs').value = food.carbs||'';
  document.getElementById('ef-fat').value   = food.fat||'';
  document.getElementById('ef-fiber').value = food.fiber||'';
  document.getElementById('ef-sodium').value= food.sodium||'';
  openSheet('sh-editfood');
}

// ── Save edited food ────────────────────────────────────
function saveEditedFood() {
  var id   = document.getElementById('ef-id').value;
  var name = document.getElementById('ef-name').value.trim();
  if (!name) { showToast('Enter a food name'); return; }
  var food = {
    id:      id || foodId(),
    barcode: cleanBarcodeForStorage(document.getElementById('ef-barcode').value),
    name:    name,
    refsize: parseFloat(document.getElementById('ef-refsize').value) || 100,
    unit:    document.getElementById('ef-unit').value,
    cal:     parseFloat(document.getElementById('ef-cal').value)    || 0,
    prot:    parseFloat(document.getElementById('ef-prot').value)   || 0,
    carbs:   parseFloat(document.getElementById('ef-carbs').value)  || 0,
    fat:     parseFloat(document.getElementById('ef-fat').value)    || 0,
    fiber:   parseFloat(document.getElementById('ef-fiber').value)  || 0,
    sodium:  parseFloat(document.getElementById('ef-sodium').value) || 0,
    updated_at: Date.now()
  };
  upsertToLibrary(food);
  closeSheet('sh-editfood');
  renderLibrary(document.getElementById('lib-filter') ? document.getElementById('lib-filter').value : '');
  showToast('Saved');
  if (hasSupabaseConfig()) syncLibrary().catch(function(){});
}

// ── FOODS (library): push local rows (upsert) — used by both the
//    unified Settings sync and silent background auto-push ──
async function pushLibraryRows(cfg) {
  var lib = getLibrary();
  if (!lib.length) return 0;
  var rows = lib.map(function(f) {
    return {
      id: f.id || foodId(),
      barcode: cleanBarcodeForStorage(f.barcode || ''),
      name: f.name || '',
      refsize: parseFloat(f.refsize) || 100,
      unit: f.unit || 'g',
      cal: parseFloat(f.cal) || 0,
      prot: parseFloat(f.prot) || 0,
      carbs: parseFloat(f.carbs) || 0,
      fat: parseFloat(f.fat) || 0,
      fiber: parseFloat(f.fiber) || 0,
      sodium: parseFloat(f.sodium) || 0,
      updated_at: f.updated_at || Date.now()
    };
  });
  var res = await fetch(supabaseRestUrl(cfg, cfg.foodsTable), {
    method: 'POST',
    headers: supabaseHeaders(cfg, {
      'Content-Type': 'application/json',
      'Prefer':        'return=minimal,resolution=merge-duplicates'
    }),
    body: JSON.stringify(rows)
  });
  if (res.status === 404) throw new Error('Table "' + cfg.foodsTable + '" not found — create it first');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return rows.length;
}

// ── FOODS (library): pull remote rows, merging with local (remote wins on newer updated_at) ──
async function pullLibraryRows(cfg) {
  var res = await fetch(supabaseRestUrl(cfg, cfg.foodsTable, '?select=*&order=name.asc'), {
    headers: supabaseHeaders(cfg)
  });
  if (res.status === 404) throw new Error('Table "' + cfg.foodsTable + '" not found — create it first');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  var remote = await res.json();
  if (!Array.isArray(remote)) throw new Error('Invalid response');

  var local = getLibrary();
  var merged = {};
  local.forEach(function(f){ merged[f.id] = f; });
  remote.forEach(function(f) {
    f.barcode = cleanBarcodeForStorage(f.barcode || '');
    if (!merged[f.id] || (f.updated_at||0) >= (merged[f.id].updated_at||0)) {
      merged[f.id] = f;
    }
  });
  var arr = Object.values(merged).sort(function(a,b){ return a.name.localeCompare(b.name); });
  saveLibrary(arr);
  return remote.length;
}

// ── Silent background auto-push, called after local library edits.
//    Full push+pull with status/toast lives in Settings → Sync (syncNow/pullFromCloud) ──
function syncLibrary() {
  var cfg = getSupabaseConfig();
  if (!hasSupabaseConfig(cfg)) return Promise.resolve(0);
  return pushLibraryRows(cfg);
}

// renderLibrary hook is called directly from openSheet via id check below
// (no function overwrite needed — avoids timing issues)
