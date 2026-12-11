// ─────────────────────────────────────────────
//  RENDER TODAY
// ─────────────────────────────────────────────
// Sums a day's logged items into daily totals. Shared by renderToday()
// and the library macro-suggestion feature so both agree on the same
// stored-cal-first, Atwater-fallback logic.
function computeDayTotals(day) {
  var totCal=0, totProt=0, totCarbs=0, totFat=0;
  for (var mi=0; mi<MEALS.length; mi++) {
    var m = MEALS[mi];
    var items = (day.meals && day.meals[m]) || [];
    for (var ii=0; ii<items.length; ii++) {
      var it  = items[ii];
      var ip  = Number(it.prot)  || 0;
      var ic  = Number(it.carbs) || 0;
      var iff = Number(it.fat)   || 0;
      totProt  += ip;
      totCarbs += ic;
      totFat   += iff;
      var storedCal = Number(it.cal) || 0;
      totCal += storedCal > 0 ? storedCal : (ip*4 + ic*4 + iff*9);
    }
  }
  return {
    cal:   Math.round(totCal),
    prot:  Math.round(totProt  * 10) / 10,
    carbs: Math.round(totCarbs * 10) / 10,
    fat:   Math.round(totFat   * 10) / 10
  };
}

function renderToday() {
  // Auto-advance to today if the calendar date has rolled over since last render
  var todayIso = isoToday();
  if (currentDate < todayIso && currentDate === shiftDate(todayIso, -1)) {
    // currentDate is "yesterday" and today has started — keep it unless user
    // manually navigated back. Only auto-advance if we were showing today.
    // (changeDay navigation sets currentDate explicitly, so this only fires
    //  for the automatic midnight case when the user left the app open.)
  }
  var s   = getState();
  var g   = s.goals;
  var day = getDay(currentDate);

  // Accumulate totals — use stored cal when present (respects manual edits).
  // Fall back to Atwater (prot×4 + carbs×4 + fat×9) only when cal=0.
  // This ensures: editing calories directly → reflected immediately.
  //               editing macros → auto-calc updates cal on save → reflected.
  //               all macros over their goals → cal will also be over
  //               (because saveEditedEntry always derives cal from macros
  //                when user edits macros, keeping them in sync).
  var totals   = computeDayTotals(day);
  var totCal   = totals.cal;
  var totProt  = totals.prot;
  var totCarbs = totals.carbs;
  var totFat   = totals.fat;

  // Calorie goal is the single source of truth for "remaining"
  // It is independent of macro goals (you can exceed macro gram-goals
  // while still being under calorie goal if other meals were light).
  // This is correct nutritional behaviour.
  var rem  = g.cal - totCal;
  var over = totCal > g.cal;

  // ring
  var circ = 263.9;
  var pct  = Math.min(totCal / (g.cal || 1), 1);
  var ringMain = document.getElementById('ring-main');
  var ringOver = document.getElementById('ring-over');
  ringMain.style.strokeDashoffset = over ? circ : circ - circ * pct;
  ringMain.style.stroke = over ? 'transparent' : 'var(--primary)';
  ringOver.style.strokeDashoffset = over
    ? circ - circ * Math.min((totCal - g.cal) / (g.cal || 1), 1)
    : circ;

  // Integers only on home screen — no decimals for cal eaten/remaining
  document.getElementById('ring-num').textContent  = totCal;
  var crEl = document.getElementById('cal-remain');
  crEl.textContent = Math.abs(rem);
  crEl.className   = over ? 'cal-remain over' : 'cal-remain';
  document.getElementById('cal-tag').textContent  = over ? 'kcal over goal' : 'kcal remaining';
  document.getElementById('goal-lbl').textContent = g.cal + ' goal';

  // macro bars — show 1dp for grams (clean, not excessive)
  function setMacro(pfId, mvId, mgId, eaten, goal) {
    document.getElementById(pfId).style.width = Math.min(eaten / (goal || 1) * 100, 100) + '%';
    document.getElementById(mvId).textContent = eaten;
    document.getElementById(mgId).textContent = '/ ' + goal + 'g';
  }
  setMacro('pf-prot','mv-prot','mg-prot', totProt,  g.prot);
  setMacro('pf-carb','mv-carb','mg-carb', totCarbs, g.carbs);
  setMacro('pf-fat', 'mv-fat', 'mg-fat',  totFat,   g.fat);

  // date label
  var today = isoToday();
  var d     = localDateFromISO(currentDate);
  document.getElementById('date-label').textContent =
    currentDate === today                ? 'Today'
    : currentDate === shiftDate(today,-1) ? 'Yesterday'
    : d.toLocaleDateString('en',{weekday:'short',month:'short',day:'numeric'});

  // meals
  var wrap = document.getElementById('meals-wrap');
  wrap.innerHTML = '';
  for (var mi2=0; mi2<MEALS.length; mi2++) { var m=MEALS[mi2];
    var items = day.meals[m] || [];
    var mCal  = 0;
    items.forEach(function(it) {
      var c = Number(it.cal) || 0;
      if (c === 0 && (it.prot || it.carbs || it.fat)) {
        c = (Number(it.prot)||0)*4 + (Number(it.carbs)||0)*4 + (Number(it.fat)||0)*9;
      }
      mCal += c;
    });
    mCal = Math.round(mCal);

    var sec = document.createElement('div');
    sec.className = 'meal-section';

    var hdr = document.createElement('div');
    hdr.className = 'meal-hdr';
    hdr.innerHTML =
      '<span class="meal-label">' + MEAL_LABELS[m] + '</span>' +
      '<span class="meal-kcal">'  + mCal + ' kcal</span>';
    sec.appendChild(hdr);

    if (items.length > 0) {
      var list = document.createElement('div');
      list.className = 'food-list';
      items.forEach(function(it, idx) {
        var row = document.createElement('div');
        row.className = 'food-row';
        var displayCal = Number(it.cal) || Math.round(
          (Number(it.prot)||0)*4 + (Number(it.carbs)||0)*4 + (Number(it.fat)||0)*9
        );        var macros =
          'P '  + (Math.round((Number(it.prot)||0)*10)/10)  + 'g · ' +
          'C '  + (Math.round((Number(it.carbs)||0)*10)/10) + 'g · ' +
          'F '  + (Math.round((Number(it.fat)||0)*10)/10)   + 'g' +
          (it.serving ? ' · ' + it.serving + (it.unit||'g') : '') +
          (it.scanned    ? ' · 📷' : '');
        row.innerHTML =
          '<div class="food-info">' +
            '<div class="food-name">'   + esc(it.name)  + '</div>' +
            '<div class="food-macros">' + esc(macros)   + '</div>' +
          '</div>' +
          '<span class="food-kcal">' + Math.round(displayCal) + ' kcal</span>' +
          '<div class="food-row-actions">' +
            '<button class="edit-btn" aria-label="Edit">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>' +
            '</button>' +
            '<button class="del-btn" aria-label="Delete">' +
              '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>' +
            '</button>' +
          '</div>';
        row.querySelector('.del-btn').addEventListener('click', (function(meal, i) {
          return function() { delItem(meal, i); };
        })(m, idx));
        row.querySelector('.edit-btn').addEventListener('click', (function(meal, i) {
          return function() { openEditEntry(meal, i); };
        })(m, idx));
        list.appendChild(row);
      });
      sec.appendChild(list);
    }

    var addRow = document.createElement('div');
    addRow.className = 'add-row';
    addRow.innerHTML =
      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>' +
      'Add food';
    addRow.addEventListener('click', (function(meal) {
      return function() { openAddSheet(meal); };
    })(m));
    sec.appendChild(addRow);

    wrap.appendChild(sec);
  }
}

// ─────────────────────────────────────────────
//  DIARY
// ─────────────────────────────────────────────
function renderDiary() {
  var s     = getState();
  var g     = s.goals;
  var today = isoToday();
  var days  = [];

  for (var i = 6; i >= 0; i--) {
    var key  = shiftDate(today, -i);
    var data = s.days[key];
    var cal=0, prot=0, carbs=0, fat=0;
    if (data) {
      for (var mxi=0; mxi<MEALS.length; mxi++) { var m=MEALS[mxi];
        var _xitems=data.meals[m]||[]; for (var xii=0; xii<_xitems.length; xii++) { var it=_xitems[xii];
          cal   += Number(it.cal)   || 0;
          prot  += Number(it.prot)  || 0;
          carbs += Number(it.carbs) || 0;
          fat   += Number(it.fat)   || 0;
        }
      }
    }
    var d   = localDateFromISO(key);
    var lbl = i===0 ? 'Today'
      : i===1 ? 'Yesterday'
      : d.toLocaleDateString('en',{weekday:'short',month:'short',day:'numeric'});
    cal   = Math.round(cal   * 100) / 100;
    prot  = Math.round(prot  * 100) / 100;
    carbs = Math.round(carbs * 100) / 100;
    fat   = Math.round(fat   * 100) / 100;
    days.push({key:key,lbl:lbl,cal:cal,prot:prot,carbs:carbs,fat:fat});
  }

  // bar chart
  var maxCal   = Math.max.apply(null, days.map(function(d){return d.cal;}));
  var chartMax = Math.max(maxCal, g.cal, 1);
  var W=280, H=60, slots=7, gap=10;
  var sw = (W - (slots-1)*gap) / slots;
  var svg = '';
  days.forEach(function(d, i) {
    var x  = i * (sw + gap);
    var bh = Math.max(Math.round((d.cal / chartMax) * H), d.cal > 0 ? 3 : 0);
    var y  = H - bh;
    var isT = d.key === today;
    svg += '<rect x="' + x + '" y="' + y + '" width="' + sw + '" height="' + bh + '" rx="4" fill="' + (isT ? 'var(--primary)' : 'var(--outline)') + '"/>';
    svg += '<text x="' + (x + sw/2) + '" y="' + (H+14) + '" text-anchor="middle" font-size="9" fill="var(--on-surf2)" font-family="Roboto,sans-serif">' + d.lbl.split(' ')[0] + '</text>';
    if (d.cal > 0) {
      svg += '<text x="' + (x + sw/2) + '" y="' + (y-3) + '" text-anchor="middle" font-size="9" fill="' + (isT ? 'var(--primary)' : 'var(--on-surf2)') + '" font-family="Roboto,sans-serif">' + Math.round(d.cal||0) + '</text>';
    }
  });
  var gy = H - Math.round((g.cal / chartMax) * H);
  svg += '<line x1="0" y1="' + gy + '" x2="' + W + '" y2="' + gy + '" stroke="var(--accent-cal)" stroke-width="1" stroke-dasharray="4,3" opacity=".7"/>';
  document.getElementById('week-svg').innerHTML = svg;

  // list
  var list = document.getElementById('diary-list');
  list.innerHTML = '';
  var reversed = days.slice().reverse();
  reversed.forEach(function(d) {
    if (!d.cal && d.key !== today) return;
    var card = document.createElement('div');
    card.className = 'diary-day';
    card.innerHTML =
      '<div>' +
        '<div class="diary-day-name">'   + d.lbl + '</div>' +
        '<div class="diary-day-macros">P ' + Math.round(d.prot) + 'g · C ' + Math.round(d.carbs) + 'g · F ' + Math.round(d.fat) + 'g</div>' +
      '</div>' +
      '<div class="diary-day-cal">' + Math.round(d.cal||0) + '</div>';
    card.addEventListener('click', function() {
      currentDate = d.key;
      goPage('today');
    });
    list.appendChild(card);
  });
  if (!list.children.length) {
    list.innerHTML = '<div style="padding:20px;font-size:14px;color:var(--on-surf2)">No data yet.</div>';
  }
}

// ─────────────────────────────────────────────
//  ADD FOOD
// ─────────────────────────────────────────────
function openAddSheet(meal) {
  document.getElementById('add-meal').value = meal || 'breakfast';
  ['add-name','add-ref-size','add-serving','add-cal-ref','add-prot-ref','add-carbs-ref',
   'add-fat-ref','add-fiber-ref','add-sugar-ref','add-sodium-ref'].forEach(function(id) {
    document.getElementById(id).value = '';
  });
  document.getElementById('add-portions').value = '1';
  document.getElementById('add-unit').value = 'g';
  delete document.getElementById('add-serving').dataset.touched;
  var prev = document.getElementById('add-preview');
  if (prev) prev.style.display = 'none';
  resetAutoCalc('add');
  openSheet('sh-add');
}
function submitAdd() {
  var name = document.getElementById('add-name').value.trim();
  if (!name) { showToast('Enter a food name'); return; }

  var refSize   = parseFloat(document.getElementById('add-ref-size').value) || 0;
  var myServing = parseFloat(document.getElementById('add-serving').value)  || 0;
  var calRef    = Number(document.getElementById('add-cal-ref').value) || 0;
  var hasRef    = (calRef > 0 ||
    Number(document.getElementById('add-prot-ref').value) > 0 ||
    Number(document.getElementById('add-carbs-ref').value) > 0 ||
    Number(document.getElementById('add-fat-ref').value) > 0);

  if (!hasRef) { showToast('Enter calories or macros'); return; }

  // Block submission if a reference size was given but the actual amount
  // eaten was left blank — this is what previously caused a 100g/828kcal
  // olive-oil-spray reference to silently log the full 828kcal instead
  // of the ~1-2g (15kcal) actually used.
  if (refSize > 0 && myServing <= 0) {
    showToast('Enter how much you actually ate');
    return;
  }

  // Use the scaling engine — this correctly computes
  // cal = calRef × (myServing / refSize) × portions
  var scaled = getScaledEntry('add');
  var entry = {
    name:    name,
    cal:     scaled.cal,
    prot:    scaled.prot,
    carbs:   scaled.carbs,
    fat:     scaled.fat,
    fiber:   scaled.fiber,
    sugar:   scaled.sugar,
    sodium:  scaled.sodium,
    serving: scaled.serving,
    unit:    scaled.unit,
    ts:      Date.now()
  };
  logEntry(document.getElementById('add-meal').value, entry);

  // Always save to food library when not already there (or update if it is).
  // This means every new food you log becomes searchable next time.
  // The checkbox lets advanced users opt out; default is always-save.
  //
  // EXCEPTION: if no reference size was given ("direct entry" — you typed
  // the total calories for what you ate rather than a per-100g/per-serving
  // label value), there is no reference amount to save. Saving it anyway
  // with an assumed refsize would silently corrupt future re-use: picking
  // it later for a different serving size would wrongly scale a number
  // that was never meant to be scaled. So skip the save and say why,
  // rather than guessing — same rule as the earlier fix that blocks
  // submission when a reference size is given but the amount eaten isn't.
  var saveLibEl = document.getElementById('add-save-lib');
  var doSave = !saveLibEl || saveLibEl.checked;
  if (doSave && refSize > 0) {
    var libEntry = {
      name:    name,
      refsize: refSize,
      unit:    scaled.unit || 'g',
      cal:     calRef,
      prot:    parseFloat(document.getElementById('add-prot-ref').value)   || 0,
      carbs:   parseFloat(document.getElementById('add-carbs-ref').value)  || 0,
      fat:     parseFloat(document.getElementById('add-fat-ref').value)    || 0,
      fiber:   parseFloat(document.getElementById('add-fiber-ref').value)  || 0,
      sodium:  parseFloat(document.getElementById('add-sodium-ref').value) || 0
    };
    upsertToLibrary(libEntry);
    if (hasSupabaseConfig()) {
      syncLibrary().catch(function(){});
    }
  } else if (doSave && refSize === 0) {
    showToast('Logged — not saved to library (no reference size given)');
  }

  closeSheet('sh-add');
}

// Calories typed by the user vs. calories derived from macros: derived values
// carry the "auto" class (see scalePortions). Call this when a form is reset
// or refilled so a stale "auto" highlight doesn't linger on the calories field.
function resetAutoCalc(prefix) {
  var calEl = document.getElementById(prefix + '-cal');
  if (calEl) calEl.classList.remove('auto');
}

function logEntry(meal, entry) {
  var day = getDay(currentDate);
  day.meals[meal].push(entry);
  saveDay(currentDate, day);
  renderToday();
  showToast(entry.name + ' added');
  syncAuto();
}
function delItem(meal, idx) {
  var day = getDay(currentDate);
  var removed = (day.meals[meal] || [])[idx];
  day.meals[meal].splice(idx, 1);
  saveDay(currentDate, day);
  renderToday();
  showToast('Removed');
  if (removed && removed.ts) {
    addDeletedLogId(String(removed.ts));
    syncAuto();
  }
}
