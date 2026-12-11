// ─────────────────────────────────────────────
//  SHEETS + NAV
// ─────────────────────────────────────────────
function openSheet(id) {
  var scrimId = 'sc-' + id.replace('sh-','');
  document.getElementById(id).classList.add('open');
  document.getElementById(scrimId).classList.add('open');
  if (id === 'sh-settings') { updateSyncStatus(); updateAISettingsUI(); }
  if (id === 'sh-library') renderLibrary('');
  if (id === 'sh-mealplan') initMealPlanSheet();
}
function closeSheet(id) {
  var scrimId = 'sc-' + id.replace('sh-','');
  document.getElementById(id).classList.remove('open');
  document.getElementById(scrimId).classList.remove('open');
}
function goPage(name) {
  document.querySelectorAll('.page').forEach(function(p){ p.classList.remove('active'); });
  document.querySelectorAll('.nav-item').forEach(function(b){ b.classList.remove('active'); });
  document.getElementById('page-' + name).classList.add('active');
  var nb = document.getElementById('nav-' + name);
  if (nb) nb.classList.add('active');
  if (name === 'today') renderToday();
  if (name === 'diary') renderDiary();
}

// ─────────────────────────────────────────────
//  UTILS
// ─────────────────────────────────────────────
function changeDay(delta) {
  var next = shiftDate(currentDate, delta);
  if (next > isoToday()) return;
  currentDate = next;
  renderToday();
}
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// ── Appearance (light / dark / auto) ──
function getThemePreference() {
  return localStorage.getItem('morsel_theme') || 'auto';
}
function setThemePreference(pref) {
  localStorage.setItem('morsel_theme', pref);
  applyTheme();
}
function applyTheme() {
  var pref = getThemePreference();
  var dark = pref === 'dark' || (pref === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  var metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', dark ? '#1c1e2b' : '#ffffff');
  ['light','dark','auto'].forEach(function(p) {
    var el = document.getElementById('theme-tab-' + p);
    if (el) el.classList.toggle('active', p === pref);
  });
}
if (window.matchMedia) {
  var _themeMQ = window.matchMedia('(prefers-color-scheme: dark)');
  if (_themeMQ.addEventListener) {
    _themeMQ.addEventListener('change', function() {
      if (getThemePreference() === 'auto') applyTheme();
    });
  }
}

function updateSyncStatus() {
  var cfg = getSupabaseConfig();
  var urlEl = document.getElementById('sb-url');
  var keyEl = document.getElementById('sb-key');
  var logsEl = document.getElementById('sb-table-logs');
  var foodsEl = document.getElementById('sb-table-foods');
  if (urlEl) urlEl.value = cfg.url;
  if (keyEl) keyEl.value = cfg.key;
  if (logsEl) logsEl.value = cfg.logsTable;
  if (foodsEl) foodsEl.value = cfg.foodsTable;
  document.getElementById('sync-status').textContent = hasSupabaseConfig(cfg)
    ? 'Connected: ' + cfg.url.replace(/^https?:\/\//,'').split('.')[0] + ' · logs: ' + cfg.logsTable + ' · foods: ' + cfg.foodsTable
    : 'Not configured — paste your Supabase URL and anon key here.';
  var sqlHelpEl = document.getElementById('sb-sql-help');
  if (sqlHelpEl) sqlHelpEl.style.display = hasSupabaseConfig(cfg) ? 'none' : '';
  updateSettingsSyncDot();
}

function readSupabaseSettingsForm() {
  return {
    url: (document.getElementById('sb-url').value || '').trim().replace(/\/+$/, ''),
    key: (document.getElementById('sb-key').value || '').trim(),
    logsTable: (document.getElementById('sb-table-logs').value || 'morsel_logs').trim(),
    foodsTable: (document.getElementById('sb-table-foods').value || 'morsel_foods').trim()
  };
}

function validateSupabaseSettings(cfg) {
  if (!cfg.url || !cfg.key) {
    showToast('Enter Supabase URL and anon key');
    return false;
  }
  if (!/^https:\/\/[^/]+\.supabase\.co$/.test(cfg.url)) {
    showToast('Use your https://...supabase.co project URL');
    return false;
  }
  if (!cfg.logsTable || !cfg.foodsTable) {
    showToast('Enter both Supabase table names');
    return false;
  }
  if (!isMorselTableName(cfg.logsTable) || !isMorselTableName(cfg.foodsTable)) {
    showToast('Table names must start with morsel_ so Morsel never touches another app\'s tables');
    return false;
  }
  if (cfg.logsTable === cfg.foodsTable) {
    showToast('The logs and foods tables must be different');
    return false;
  }
  return true;
}

// Moving to a different Supabase project: old NutriScan table names only
// exist in the old project, so a new project uses the morsel_* tables.
function useCurrentTableNamesForNewProject(cfg) {
  var previous = getSupabaseConfig();
  if (previous.url && cfg.url && previous.url !== cfg.url) {
    if (cfg.logsTable === 'nutriscan_logs') cfg.logsTable = 'morsel_logs';
    if (cfg.foodsTable === 'nutriscan_foods') cfg.foodsTable = 'morsel_foods';
    var logsEl = document.getElementById('sb-table-logs');
    var foodsEl = document.getElementById('sb-table-foods');
    if (logsEl) logsEl.value = cfg.logsTable;
    if (foodsEl) foodsEl.value = cfg.foodsTable;
  }
  return cfg;
}

function saveSupabaseSettings() {
  var cfg = useCurrentTableNamesForNewProject(readSupabaseSettingsForm());
  if (!validateSupabaseSettings(cfg)) return;
  saveSupabaseConfig(cfg);
  updateSyncStatus();
  updateSettingsSyncDot(false);
  showToast('Supabase connection saved');
}

async function testSupabaseConnection() {
  var cfg = useCurrentTableNamesForNewProject(readSupabaseSettingsForm());
  if (!validateSupabaseSettings(cfg)) return;
  var statusEl = document.getElementById('sync-status');
  if (statusEl) statusEl.textContent = 'Testing Supabase connection…';

  async function testTable(table) {
    var res = await fetch(supabaseRestUrl(cfg, table, '?select=id&limit=1'), {
      headers: supabaseHeaders(cfg)
    });
    if (res.status === 401 || res.status === 403) throw new Error('Invalid or restricted anon key');
    if (res.status === 404) throw new Error('Table "' + table + '" not found');
    if (!res.ok) {
      var text = await res.text().catch(function(){ return ''; });
      throw new Error('HTTP ' + res.status + (text ? ': ' + text.slice(0, 120) : ''));
    }
  }

  try {
    await testTable(cfg.logsTable);
    await testTable(cfg.foodsTable);
    saveSupabaseConfig(cfg);
    updateSyncStatus();
    updateSettingsSyncDot(true);
    if (statusEl) statusEl.textContent = 'Connection OK · logs: ' + cfg.logsTable + ' · foods: ' + cfg.foodsTable;
    showToast('Supabase connection works');
  } catch(e) {
    updateSettingsSyncDot(false);
    if (statusEl) statusEl.textContent = 'Connection failed: ' + (e.message || e);
    showToast('Supabase test failed');
  }
}
function exportJSON() {
  // Full backup. goals/days/plans stay at the top level so older importers
  // can still read it; foods (the library) was missing from older exports.
  var backup = Object.assign({}, getState(), {
    app: 'morsel',
    formatVersion: 2,
    exportedAt: new Date().toISOString(),
    foods: getLibrary()
  });
  var blob = new Blob([JSON.stringify(backup, null, 2)], {type:'application/json'});
  var a    = document.createElement('a');
  a.href   = URL.createObjectURL(blob);
  a.download = 'morsel-backup-' + isoToday() + '.json';
  a.click();
  setTimeout(function() { URL.revokeObjectURL(a.href); }, 4000);
}
function importJSON() {
  var input = document.getElementById('import-file-input');
  if (input) input.click();
}
function handleImportFile(event) {
  var file = event.target.files && event.target.files[0];
  event.target.value = ''; // allow re-selecting the same file later
  if (!file) return;

  var reader = new FileReader();
  reader.onload = function(e) {
    var data;
    try {
      data = JSON.parse(e.target.result);
    } catch (err) {
      showToast('Invalid JSON file');
      return;
    }
    if (!data || typeof data !== 'object' || !data.days || typeof data.days !== 'object') {
      showToast("This doesn't look like a Morsel backup");
      return;
    }
    var hasFoods = Array.isArray(data.foods);
    showConfirmModal('Import this file?',
      'This replaces your diary, goals and meal plans' + (hasFoods ? ' and your food library' : '') + '. It cannot be undone.',
      function() {
      var base = mkState();
      var merged = {
        goals: (data.goals && typeof data.goals === 'object') ? Object.assign({}, base.goals, data.goals) : base.goals,
        days: data.days,
        plans: (data.plans && typeof data.plans === 'object') ? data.plans : {}
      };
      if (!saveState(merged)) return;
      if (hasFoods) saveLibrary(data.foods.filter(function(f) { return f && typeof f === 'object' && f.name; }));
      renderToday();
      var diaryPage = document.getElementById('page-diary');
      if (diaryPage && diaryPage.classList.contains('active')) renderDiary();
      showToast('Data imported');
    }, 'Import');
  };
  reader.onerror = function() {
    showToast('Could not read file');
  };
  reader.readAsText(file);
}
function clearAll() {
  showConfirmModal('Delete all data?', 'This cannot be undone.', function() {
    _storeClear('state');
    renderToday();
    showToast('All data cleared');
  }, 'Delete');
}
var toastTimer;
function showToast(msg) {
  var el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ el.classList.remove('show'); }, 2200);
}

// ── in-app confirm dialog (replaces native confirm()) ──
var _confirmCallback = null;
function showConfirmModal(title, msg, onConfirm, confirmLabel) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-msg').textContent = msg;
  document.getElementById('confirm-ok-btn').textContent = confirmLabel || 'Delete';
  _confirmCallback = onConfirm;
  document.getElementById('sc-confirm').classList.add('open');
  document.getElementById('confirm-modal').classList.add('open');
}
function closeConfirmModal() {
  document.getElementById('sc-confirm').classList.remove('open');
  document.getElementById('confirm-modal').classList.remove('open');
  _confirmCallback = null;
}
function confirmModalOk() {
  var cb = _confirmCallback;
  closeConfirmModal();
  if (cb) cb();
}


// ─────────────────────────────────────────────
//  VIEW TOGGLE  (Daily / Weekly)
// ─────────────────────────────────────────────
var currentView = 'daily';

function setView(v) {
  currentView = v;
  document.getElementById('view-daily').style.display  = v === 'daily'  ? 'flex' : 'none';
  document.getElementById('view-weekly').style.display = v === 'weekly' ? 'flex' : 'none';
  document.getElementById('vt-daily').classList.toggle('active',  v === 'daily');
  document.getElementById('vt-weekly').classList.toggle('active', v === 'weekly');
  if (v === 'weekly') renderWeekly();
  if (v === 'daily')  renderToday();
}

// ─────────────────────────────────────────────
//  RENDER WEEKLY SUMMARY
// ─────────────────────────────────────────────
// Counts consecutive logged days ending at today, scanning back through full
// history (not capped to the visible 7-day chart). A not-yet-logged today
// doesn't break the streak — there's still time left in the day.
function computeLoggingStreak() {
  var s = getState();
  var days = s.days || {};
  function isLogged(key) {
    var d = days[key];
    if (!d || !d.meals) return false;
    return MEALS.some(function(m) { return (d.meals[m] || []).length > 0; });
  }
  var cursor = isoToday();
  if (!isLogged(cursor)) cursor = shiftDate(cursor, -1);
  var streak = 0;
  var guard  = 0;
  while (isLogged(cursor) && guard < 3650) {
    streak++;
    cursor = shiftDate(cursor, -1);
    guard++;
  }
  return streak;
}

function renderWeekly() {
  var s     = getState();
  var g     = s.goals;
  var today = isoToday();

  // build 7 days Mon→Sun of current week (or last 7 days rolling)
  var days = [];
  for (var i = 6; i >= 0; i--) {
    var key  = shiftDate(today, -i);
    var data = s.days[key] || null;
    var cal=0, prot=0, carbs=0, fat=0, fiber=0, logged=0;
    if (data) {
      MEALS.forEach(function(m) {
        (data.meals[m] || []).forEach(function(it) {
          cal   += Number(it.cal)   || 0;
          prot  += Number(it.prot)  || 0;
          carbs += Number(it.carbs) || 0;
          fat   += Number(it.fat)   || 0;
          fiber += Number(it.fiber) || 0;
          logged++;
        });
      });
    }
    var d    = localDateFromISO(key);
    var isT  = key === today;
    var short = isT ? 'Today'
      : d.toLocaleDateString('en',{weekday:'short'});
    days.push({key:key, label:short, cal:cal, prot:prot, carbs:carbs, fat:fat, fiber:fiber, logged:logged, isToday:isT});
  }

  // ── bar chart ────────────────────────────────────────────────
  var maxCal  = 0;
  days.forEach(function(d){ if(d.cal > maxCal) maxCal = d.cal; });
  var chartMax = Math.max(maxCal, g.cal, 100);
  var CHART_H  = 80; // px, must match CSS

  var barsEl = document.getElementById('wk-bars');
  barsEl.innerHTML = '';

  days.forEach(function(d) {
    var col = document.createElement('div');
    col.className = 'bar-col' + (d.isToday ? ' today' : '') + (d.cal > g.cal && d.cal > 0 ? ' bar-over' : '');

    var fillPct = d.cal > 0 ? Math.min(d.cal / chartMax * 100, 100) : 0;

    col.innerHTML =
      '<div class="bar-bg" style="height:' + CHART_H + 'px;">' +
        (d.cal > 0 ? '<div class="bar-fill" style="height:' + fillPct + '%;"></div>' : '') +
        (d.cal > 0 ? '<div class="bar-val">' + (d.cal >= 1000 ? (d.cal/1000).toFixed(1)+'k' : Math.round(d.cal)) + '</div>' : '') +
      '</div>' +
      '<span class="bar-label">' + d.label + '</span>';

    // click to jump to that day
    col.addEventListener('click', function() {
      currentDate = d.key;
      setView('daily');
    });

    barsEl.appendChild(col);
  });

  // goal line — positioned at correct % height inside bar-chart-wrap
  var wrapEl = document.getElementById('wk-bar-wrap');
  // remove old goal line
  var oldLine = wrapEl.querySelector('.goal-line');
  if (oldLine) oldLine.parentNode.removeChild(oldLine);
  var goalPct  = Math.min(g.cal / chartMax * 100, 100);
  var lineTop  = CHART_H - (CHART_H * goalPct / 100);
  var lineEl   = document.createElement('div');
  lineEl.className = 'goal-line';
  lineEl.style.top = lineTop + 'px';
  lineEl.innerHTML = '<span class="goal-line-label">' + g.cal + '</span>';
  wrapEl.insertBefore(lineEl, wrapEl.querySelector('.bar-chart'));

  // ── weekly macro totals ───────────────────────────────────────
  var wTotCal=0, wTotProt=0, wTotCarbs=0, wTotFat=0;
  days.forEach(function(d){ wTotCal+=d.cal; wTotProt+=d.prot; wTotCarbs+=d.carbs; wTotFat+=d.fat; });
  wTotCal   = Math.round(wTotCal   * 100) / 100;
  wTotProt  = Math.round(wTotProt  * 100) / 100;
  wTotCarbs = Math.round(wTotCarbs * 100) / 100;
  wTotFat   = Math.round(wTotFat   * 100) / 100;
  var daysLogged = days.filter(function(d){ return d.cal > 0; }).length;
  var avgCal     = daysLogged > 0 ? Math.round(wTotCal / daysLogged) : 0;

  var macroRowEl = document.getElementById('wk-macro-row');
  macroRowEl.innerHTML =
    wkChip(Math.round(wTotCal),  'Total kcal', 'var(--accent-cal)') +
    wkChip(Math.round(wTotProt),  'Protein g', 'var(--accent-prot)') +
    wkChip(Math.round(wTotCarbs), 'Carbs g',   'var(--accent-carb)') +
    wkChip(Math.round(wTotFat),   'Fat g',     'var(--accent-fat)');

  // ── week stats ───────────────────────────────────────────────
  var streak = computeLoggingStreak();
  var daysOnTarget = days.filter(function(d){ return d.cal > 0 && d.cal <= g.cal + 100; }).length;
  var goalDiff     = Math.round(g.cal * 7 - wTotCal);
  var goalDiffStr  = (goalDiff >= 0 ? '-' : '+') + Math.abs(goalDiff);

  var statsEl = document.getElementById('wk-stats-row');
  statsEl.innerHTML =
    wkStat(avgCal + ' kcal', 'Daily avg', daysLogged > 0) +
    wkStat(streak + ' day' + (streak !== 1 ? 's' : ''), 'Logging streak', streak > 0) +
    wkStat(daysOnTarget + '/7', 'Days on target', true) +
    wkStat(goalDiffStr, 'vs weekly goal', true);

  // ── day list ─────────────────────────────────────────────────
  var listEl = document.getElementById('wk-day-list');
  listEl.innerHTML = '';
  var reversedDays = days.slice().reverse();
  reversedDays.forEach(function(d) {
    var row = document.createElement('div');
    row.className = 'wk-day-row';
    var dotCls = d.cal === 0 ? '' : d.cal > g.cal ? 'filled over' : 'filled';
    var calCls = d.cal === 0 ? 'zero' : d.cal > g.cal ? 'over' : '';
    row.innerHTML =
      '<div class="wk-day-dot ' + dotCls + '"></div>' +
      '<div class="wk-day-info">' +
        '<div class="wk-day-name">' + d.label + '</div>' +
        '<div class="wk-day-macros">' +
          (d.cal > 0
            ? 'P ' + Math.round(d.prot) + 'g · C ' + Math.round(d.carbs) + 'g · F ' + Math.round(d.fat) + 'g'
            : 'No data') +
        '</div>' +
      '</div>' +
      '<div class="wk-day-cal ' + calCls + '">' +
        (d.cal > 0 ? Math.round(d.cal) + ' kcal' : '—') +
      '</div>';
    row.addEventListener('click', function() {
      currentDate = d.key;
      setView('daily');
    });
    listEl.appendChild(row);
  });
}

function wkChip(val, lbl, color) {
  return '<div class="week-macro-chip"><div class="wmc-val" style="color:' + color + '">' + val + '</div><div class="wmc-lbl">' + lbl + '</div></div>';
}
function wkStat(val, lbl, show) {
  if (!show) return '';
  return '<div class="week-stat"><div class="week-stat-val">' + val + '</div><div class="week-stat-lbl">' + lbl + '</div></div>';
}
