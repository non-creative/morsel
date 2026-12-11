// ═══════════════════════════════════════════════════════
//  EDIT LOGGED ENTRY
// ═══════════════════════════════════════════════════════

// ── Edit-entry auto-calc ──────────────────────────────────────────────
var eeCalManual = false; // true when user manually typed a cal value


function eeScaleFromServing() {
  var srvEl = document.getElementById('ee-serving');
  if (!srvEl) return;
  var newServ  = parseFloat(srvEl.value) || 0;
  var origServ = parseFloat(srvEl.dataset.origServ) || 0;
  if (origServ <= 0 || newServ <= 0) return;

  var scale = newServ / origServ;
  var refP  = parseFloat(srvEl.dataset.refProt)  || 0;
  var refC  = parseFloat(srvEl.dataset.refCarbs) || 0;
  var refF  = parseFloat(srvEl.dataset.refFat)   || 0;

  var newP = Math.round(refP * scale * 10) / 10;
  var newC = Math.round(refC * scale * 10) / 10;
  var newF = Math.round(refF * scale * 10) / 10;

  document.getElementById('ee-prot').value  = newP;
  document.getElementById('ee-carbs').value = newC;
  document.getElementById('ee-fat').value   = newF;

  // Auto-recalc calories from the scaled macros
  eeCalManual = false;
  eeAutoCalc();
}
function eeAutoCalc() {
  if (eeCalManual) return; // user overrode — don't clobber
  var p = parseFloat(document.getElementById('ee-prot').value)  || 0;
  var c = parseFloat(document.getElementById('ee-carbs').value) || 0;
  var f = parseFloat(document.getElementById('ee-fat').value)   || 0;
  if (p > 0 || c > 0 || f > 0) {
    var calEl = document.getElementById('ee-cal');
    calEl.value = Math.round(p*4 + c*4 + f*9);
    calEl.classList.add('auto');
  }
}

function openEditEntry(meal, idx) {
  var day = getDay(currentDate);
  var it  = (day.meals[meal] || [])[idx];
  if (!it) return;
  eeCalManual = false; // reset manual flag
  document.getElementById('ee-meal').value    = meal;
  document.getElementById('ee-idx').value     = idx;
  document.getElementById('ee-name').value    = it.name    || '';
  document.getElementById('ee-prot').value    = it.prot    || '';
  document.getElementById('ee-carbs').value   = it.carbs   || '';
  document.getElementById('ee-fat').value     = it.fat     || '';
  document.getElementById('ee-fiber').value   = it.fiber   || '';
  document.getElementById('ee-sodium').value  = it.sodium  || '';
  document.getElementById('ee-serving').value = it.serving || '';
  document.getElementById('ee-unit').value    = it.unit    || 'g';
  // Show Atwater-derived calories (consistent with what the ring displays)
  var p = Number(it.prot)||0, c = Number(it.carbs)||0, ff = Number(it.fat)||0;
  var displayCal = (p>0||c>0||ff>0) ? Math.round(p*4+c*4+ff*9) : (Number(it.cal)||0);
  var calEl = document.getElementById('ee-cal');
  calEl.value = displayCal;
  calEl.classList.toggle('auto', p>0||c>0||ff>0);
  // Store the original logged values as reference for serving-based rescaling
  var srvEl = document.getElementById('ee-serving');
  if (srvEl) {
    srvEl.dataset.refProt   = p;
    srvEl.dataset.refCarbs  = c;
    srvEl.dataset.refFat    = ff;
    srvEl.dataset.refCal    = Number(it.cal)||0;
    srvEl.dataset.origServ  = Number(it.serving)||0;
  }
  openSheet('sh-editentry');
}


function saveEditedEntry() {
  var meal = document.getElementById('ee-meal').value;
  var idx  = parseInt(document.getElementById('ee-idx').value, 10);
  var name = document.getElementById('ee-name').value.trim();
  if (!name) { showToast('Enter a name'); return; }

  var prot  = parseFloat(document.getElementById('ee-prot').value)  || 0;
  var carbs = parseFloat(document.getElementById('ee-carbs').value) || 0;
  var fat   = parseFloat(document.getElementById('ee-fat').value)   || 0;
  var calField = parseFloat(document.getElementById('ee-cal').value) || 0;

  // Use manually-typed calories if set; otherwise derive from macros.
  // This way editing only the cal field works, AND editing macros auto-updates cal.
  var cal;
  if (eeCalManual && calField > 0) {
    // User typed a specific calorie value — respect it exactly
    cal = Math.round(calField);
  } else if (prot > 0 || carbs > 0 || fat > 0) {
    // Macros changed — derive from Atwater
    cal = Math.round(prot*4 + carbs*4 + fat*9);
  } else if (calField > 0) {
    // Pure-cal entry (no macros) — use the cal field
    cal = Math.round(calField);
  } else {
    showToast('Enter calories or macros'); return;
  }

  var day  = getDay(currentDate);
  if (!day.meals[meal] || !day.meals[meal][idx]) { showToast('Entry not found'); return; }
  var orig = day.meals[meal][idx];
  day.meals[meal][idx] = {
    name:    name,
    cal:     cal,
    prot:    prot,
    carbs:   carbs,
    fat:     fat,
    fiber:   parseFloat(document.getElementById('ee-fiber').value)  || 0,
    sodium:  parseFloat(document.getElementById('ee-sodium').value) || 0,
    serving: document.getElementById('ee-serving').value || '',
    unit:    document.getElementById('ee-unit').value,
    ts:      orig.ts || Date.now(),
    barcode: orig.barcode || '',
    scanned: orig.scanned || false
  };
  saveDay(currentDate, day);
  renderToday();
  closeSheet('sh-editentry');
  showToast('Entry updated ✓');
  syncAuto();
}

function deleteEditedEntry() {
  var meal = document.getElementById('ee-meal').value;
  var idx  = parseInt(document.getElementById('ee-idx').value, 10);
  closeSheet('sh-editentry');
  delItem(meal, idx);
}

// ── Close library search results on outside click ───────
document.addEventListener('click', function(e) {
  var wraps = ['lib-search'];
  wraps.forEach(function(inputId) {
    var input = document.getElementById(inputId);
    if (!input) return;
    var wrap = input.closest ? input.closest('.food-search-wrap') : null;
    if (wrap && !wrap.contains(e.target)) {
      var res = wrap.querySelector('.food-results');
      if (res) { res.classList.remove('show'); res.innerHTML=''; }
    }
  });
});

// ── Midnight auto-reset ───────────────────────────────────────────────
// When the clock rolls past midnight, snap the view to the new day so
// the calorie ring/remaining resets to zero for the fresh day.
function scheduleMidnightReset() {
  var now  = new Date();
  var previousToday = knownToday;
  var msUntilMidnight =
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2)
    - now; // 2-second buffer past local midnight
  setTimeout(function() {
    refreshLocalDay(previousToday);
    scheduleMidnightReset();
  }, msUntilMidnight);
}

function refreshLocalDay(previousToday) {
  var newToday = isoToday();
  var oldToday = previousToday || knownToday;
  if (newToday === oldToday) return;
  if (currentDate === oldToday) currentDate = newToday;
  knownToday = newToday;
  if (document.getElementById('page-today') &&
      document.getElementById('page-today').classList.contains('active')) {
    renderToday();
    if (currentView === 'weekly') renderWeekly();
  }
  if (document.getElementById('page-diary') &&
      document.getElementById('page-diary').classList.contains('active')) {
    renderDiary();
  }
}

document.addEventListener('visibilitychange', function() {
  if (!document.hidden) refreshLocalDay();
});
window.addEventListener('focus', function() { refreshLocalDay(); });

// Auto-sync (push + pull) the moment the connection comes back — so
// anything logged offline (and any pending deletions) reaches Supabase
// without needing to open Settings and tap Sync manually.
window.addEventListener('online', function() {
  storageReady.then(function() {
    if (hasSupabaseConfig()) {
      syncNow().catch(function(){});
      pullFromCloud().catch(function(){});
    }
  });
});

// ─── init ───────────────────────────────────
// Close library dropdown on outside click

applyTheme();
updateSettingsSyncDot();
scheduleMidnightReset();
storageReady.then(function(mode) {
  renderToday();
  if (mode === 'unavailable') {
    showToast('Storage is unavailable right now. Close and reopen the app before making changes.');
  }
});
