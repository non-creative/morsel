// ─────────────────────────────────────────────
// ─────────────────────────────────────────────
//  SUPABASE SYNC
// ─────────────────────────────────────────────
function syncAuto() {
  if (hasSupabaseConfig()) {
    syncNow().catch(function() {});
  }
}

// ── LOGS: push local entries (upsert) ──
async function pushLogRows(cfg) {
  var s    = getState();
  var rows = [];
  var days = s.days || {};
  Object.keys(days).forEach(function(date) {
    var day = days[date];
    if (!day || !day.meals) return;
    MEALS.forEach(function(meal) {
      (day.meals[meal] || []).forEach(function(item) {
        rows.push({
          id:     String(item.ts || Date.now()),
          date:   date,
          meal:   meal,
          name:   item.name    || '',
          barcode: cleanBarcodeForStorage(item.barcode || ''),
          cal:    item.cal     || 0,
          prot:   item.prot    || 0,
          carbs:  item.carbs   || 0,
          fat:    item.fat     || 0,
          fiber:  item.fiber   || 0,
          sugar:  item.sugar   || 0,
          sodium: item.sodium  || 0,
          serving:item.serving || '',
          unit:   item.unit    || 'g',
          scanned:item.scanned ? true : false,
          ts:     item.ts      || 0
        });
      });
    });
  });
  if (!rows.length) return 0;

  // Supabase upsert: POST with Prefer: resolution=merge-duplicates
  // Requires table to have primary key "id" (text)
  var res = await fetch(supabaseRestUrl(cfg, cfg.logsTable), {
    method: 'POST',
    headers: supabaseHeaders(cfg, {
      'Content-Type':  'application/json',
      'Prefer':        'return=minimal,resolution=merge-duplicates'
    }),
    body: JSON.stringify(rows)
  });

  if (res.status === 401) throw new Error('Invalid API key');
  if (res.status === 404) throw new Error('Table "' + cfg.logsTable + '" not found — create it first');
  if (res.status === 409) {
    // conflict — table may lack unique constraint on id, try without merge
    var res2 = await fetch(supabaseRestUrl(cfg, cfg.logsTable), {
      method: 'POST',
      headers: supabaseHeaders(cfg, {
        'Content-Type':  'application/json',
        'Prefer':        'return=minimal'
      }),
      body: JSON.stringify(rows)
    });
    if (!res2.ok) throw new Error('HTTP ' + res2.status + ' — check table has id as primary key');
  } else if (!res.ok) {
    var errText = await res.text().catch(function(){return '';});
    throw new Error('HTTP ' + res.status + (errText ? ': ' + errText.slice(0,100) : ''));
  }
  return rows.length;
}

// ── LOGS: push pending deletions, clearing tombstones that succeed ──
async function pushDeletedLogRows(cfg) {
  var ids = getDeletedLogIds();
  if (!ids.length) return 0;
  var succeeded = [];
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i];
    try {
      var res = await fetch(supabaseRestUrl(cfg, cfg.logsTable, '?id=eq.' + encodeURIComponent(id)), {
        method: 'DELETE',
        headers: supabaseHeaders(cfg, {'Prefer': 'return=minimal'})
      });
      if (res.status === 404) throw new Error('Table "' + cfg.logsTable + '" not found — create it first');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      succeeded.push(id);
    } catch(e) {
      // stop early on a real error; leave remaining tombstones queued for next sync
      clearDeletedLogIds(succeeded);
      throw e;
    }
  }
  clearDeletedLogIds(succeeded);
  return succeeded.length;
}

// ── LOGS: pull remote rows not already present locally (additive merge — never overwrites local edits) ──
// Supabase returns at most 1,000 rows per request (often less), so read a
// table page by page, in a stable order, until a page comes back empty.
async function fetchAllRows(cfg, table) {
  var all = [];
  var pageSize = 1000;
  for (var page = 0; page < 1000; page++) {
    var res = await fetch(supabaseRestUrl(cfg, table,
      '?select=*&order=id.asc&limit=' + pageSize + '&offset=' + all.length), {
      headers: supabaseHeaders(cfg)
    });
    if (res.status === 404) throw new Error('Table "' + table + '" not found — create it first');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var rows = await res.json();
    if (!Array.isArray(rows)) throw new Error('Invalid response');
    if (!rows.length) break;
    all = all.concat(rows);
  }
  return all;
}

async function pullLogRows(cfg) {
  var remote = await fetchAllRows(cfg, cfg.logsTable);

  var s = getState();
  if (!s.days) s.days = {};
  var localIds = {};
  Object.keys(s.days).forEach(function(date) {
    var day = s.days[date];
    if (!day || !day.meals) return;
    MEALS.forEach(function(meal) {
      (day.meals[meal] || []).forEach(function(item) {
        if (item.ts) localIds[String(item.ts)] = true;
      });
    });
  });
  var tombstoned = {};
  getDeletedLogIds().forEach(function(id) { tombstoned[id] = true; });

  var added = 0;
  remote.forEach(function(row) {
    var id = String(row.id || row.ts || '');
    if (!id || localIds[id] || tombstoned[id]) return;
    if (!row.date || !row.meal || MEALS.indexOf(row.meal) === -1) return;
    if (!s.days[row.date]) s.days[row.date] = {meals:{breakfast:[],lunch:[],dinner:[],snacks:[]}};
    if (!s.days[row.date].meals[row.meal]) s.days[row.date].meals[row.meal] = [];
    s.days[row.date].meals[row.meal].push({
      name:    row.name    || '',
      barcode: row.barcode || '',
      cal:     row.cal     || 0,
      prot:    row.prot    || 0,
      carbs:   row.carbs   || 0,
      fat:     row.fat     || 0,
      fiber:   row.fiber   || 0,
      sugar:   row.sugar   || 0,
      sodium:  row.sodium  || 0,
      serving: row.serving || '',
      unit:    row.unit    || 'g',
      scanned: !!row.scanned,
      ts:      row.ts || Number(id) || Date.now()
    });
    localIds[id] = true;
    added++;
  });
  if (added) saveState(s);
  return added;
}

// ── Unified "Sync now" — push deletions, logs, and library in one go ──
async function syncNow() {
  var cfg = getSupabaseConfig();
  if (!hasSupabaseConfig(cfg)) {
    showToast('Add Supabase URL and key in Settings');
    return;
  }
  var el = document.getElementById('sync-status');
  if (el) el.textContent = 'Syncing…';
  try {
    var deletedCount = await pushDeletedLogRows(cfg);
    var logCount     = await pushLogRows(cfg);
    var foodCount    = await pushLibraryRows(cfg);

    var now = Date.now();
    localStorage.setItem('morsel_last_synced_at', String(now));
    updateSettingsSyncDot(true);

    var parts = [];
    if (logCount)     parts.push(logCount + ' entries');
    if (foodCount)    parts.push(foodCount + ' foods');
    if (deletedCount) parts.push(deletedCount + ' deleted');
    if (el) el.textContent = (parts.length ? 'Pushed ' + parts.join(', ') : 'Nothing new to push') + ' · ' + formatRelativeTime(now);

    var sqlHelpEl2 = document.getElementById('sb-sql-help');
    if (sqlHelpEl2) sqlHelpEl2.style.display = 'none';
    showToast('Synced ✓');
  } catch(e) {
    showToast('Sync error: ' + e.message);
    if (el) el.textContent = 'Sync error: ' + e.message;
    updateSettingsSyncDot(false);
  }
}

// ── Unified "Pull from cloud" — merge remote logs + library into local ──
async function pullFromCloud() {
  var cfg = getSupabaseConfig();
  if (!hasSupabaseConfig(cfg)) {
    showToast('Add Supabase URL and key in Settings');
    return;
  }
  var el = document.getElementById('sync-status');
  if (el) el.textContent = 'Pulling from cloud…';
  try {
    var newLogs  = await pullLogRows(cfg);
    var newFoods = await pullLibraryRows(cfg);

    var now = Date.now();
    localStorage.setItem('morsel_last_synced_at', String(now));
    updateSettingsSyncDot(true);

    renderToday();
    renderLibrary('');
    var diaryPage = document.getElementById('page-diary');
    if (diaryPage && diaryPage.classList.contains('active')) renderDiary();

    if (el) el.textContent = 'Pulled ' + newLogs + ' new entries, ' + newFoods + ' foods · ' + formatRelativeTime(now);
    showToast('Pulled from cloud ✓');
  } catch(e) {
    showToast('Pull error: ' + e.message);
    if (el) el.textContent = 'Pull error: ' + e.message;
    updateSettingsSyncDot(false);
  }
}
