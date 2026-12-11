// ─────────────────────────────────────────────
//  MEAL PLAN — manual (library) + optional AI (Gemini)
// ─────────────────────────────────────────────
// Plans live in their own storage (s.plans, via getPlanDay/savePlanDay —
// see near saveDay) completely separate from real logs (s.days). Nothing
// here is counted by streaks, weekly stats, or "remaining today" math
// until you explicitly tap "Log this meal", which copies items into the
// real log for whichever date was being planned.
//
// AI generation goes through callGemini() in js/ai.js (your own key or
// your Supabase proxy). It only proposes foods from your library, and
// every number shown is recomputed locally from that food's reference
// macros, never trusted from the AI. Manual planning needs no AI at all.

var mpTargetDate = null; // ISO date string currently being planned

function saveGeminiKey() {
  var el = document.getElementById('mp-api-key');
  var key = el ? el.value.trim() : '';
  if (!key) { showToast('Enter an API key'); return; }
  localStorage.setItem('morsel_gemini_key', key);
  showToast('API key saved');
  initMealPlanSheet();
}
function skipGeminiSetup() {
  localStorage.setItem('morsel_gemini_skip', '1');
  initMealPlanSheet();
}
function initMealPlanSheet() {
  var hasKey  = hasAI();
  var skipped = localStorage.getItem('morsel_gemini_skip') === '1';
  var showReady = hasKey || skipped;

  var setupEl = document.getElementById('mp-setup');
  var readyEl = document.getElementById('mp-ready');
  if (setupEl) setupEl.style.display = showReady ? 'none' : 'block';
  if (readyEl) readyEl.style.display = showReady ? 'block' : 'none';

  var aiSection = document.getElementById('mp-ai-section');
  var addAiBtn  = document.getElementById('mp-add-ai-btn');
  if (aiSection) aiSection.style.display = hasKey ? 'block' : 'none';
  if (addAiBtn)  addAiBtn.style.display  = hasKey ? 'none'  : 'block';

  if (showReady) {
    if (!mpTargetDate) mpTargetDate = shiftDate(isoToday(), 1); // default: plan tomorrow
    refreshMealPlanDateUI();
  }
}

function setMealPlanDate(which) {
  if (which === 'today') mpTargetDate = isoToday();
  else if (which === 'tomorrow') mpTargetDate = shiftDate(isoToday(), 1);
  else if (which === 'custom') {
    var picker = document.getElementById('mp-date-picker');
    if (picker && picker.value) mpTargetDate = picker.value;
  }
  refreshMealPlanDateUI();
}
function refreshMealPlanDateUI() {
  var todayBtn = document.getElementById('mp-date-today');
  var tmrwBtn  = document.getElementById('mp-date-tomorrow');
  var tomorrow = shiftDate(isoToday(), 1);
  if (todayBtn) todayBtn.classList.toggle('active', mpTargetDate === isoToday());
  if (tmrwBtn)  tmrwBtn.classList.toggle('active', mpTargetDate === tomorrow);
  var picker = document.getElementById('mp-date-picker');
  if (picker) picker.value = mpTargetDate;
  renderPlanFoodPicker('');
  refreshMealPlanView();
}

function computeItemMacros(food, amount) {
  var refsize = Number(food.refsize) || 100;
  var factor  = refsize > 0 ? (amount / refsize) : 0;
  var calBase = Number(food.cal) || (Number(food.prot||0)*4 + Number(food.carbs||0)*4 + Number(food.fat||0)*9);
  return {
    cal:   Math.round(calBase * factor),
    prot:  Math.round((Number(food.prot)  || 0) * factor * 10) / 10,
    carbs: Math.round((Number(food.carbs) || 0) * factor * 10) / 10,
    fat:   Math.round((Number(food.fat)   || 0) * factor * 10) / 10,
    fiber: Math.round((Number(food.fiber) || 0) * factor * 10) / 10
  };
}

// ── manual add — no AI, no key needed ──
function renderPlanFoodPicker(query) {
  var el = document.getElementById('mp-food-picker');
  if (!el) return;
  var q = (query || '').trim().toLowerCase();
  var full = getLibrary();
  var lib = q ? full.filter(function(f) { return (f.name || '').toLowerCase().indexOf(q) !== -1; }) : full;
  lib = lib.slice(0, 20); // cap the list for a fast, scrollable render

  if (!lib.length) {
    el.innerHTML = '<div class="sugg-empty-note">' + (full.length ? 'No matches' : 'Your library is empty — add foods there first') + '</div>';
    return;
  }

  el.innerHTML = lib.map(function(f) {
    var amt = Number(f.refsize) || 100;
    return '<div class="mp-pick-row">' +
      '<span class="mp-pick-name">' + esc(f.name) + '</span>' +
      '<input class="mp-pick-amt" type="number" inputmode="decimal" value="' + amt + '" id="mp-amt-' + esc(f.id) + '">' +
      '<span class="mp-pick-unit">' + esc(f.unit || 'g') + '</span>' +
      '<select class="mp-pick-meal" id="mp-meal-' + esc(f.id) + '">' +
        MEALS.map(function(m) { return '<option value="' + m + '">' + MEAL_LABELS[m] + '</option>'; }).join('') +
      '</select>' +
      '<button class="mp-pick-add" onclick="addFoodToPlan(' + esc(JSON.stringify(String(f.id))) + ')">+</button>' +
    '</div>';
  }).join('');
}

function addFoodToPlan(foodId) {
  var food = getLibrary().filter(function(f) { return f.id === foodId; })[0];
  if (!food) return;
  var amtEl  = document.getElementById('mp-amt-' + foodId);
  var mealEl = document.getElementById('mp-meal-' + foodId);
  var amount = amtEl ? Number(amtEl.value) : 0;
  var meal   = mealEl ? mealEl.value : 'breakfast';
  if (!amount || amount <= 0) { showToast('Enter an amount'); return; }

  var macros  = computeItemMacros(food, amount);
  var planDay = getPlanDay(mpTargetDate);
  planDay.meals[meal].push({
    name: food.name, barcode: food.barcode || '',
    cal: macros.cal, prot: macros.prot, carbs: macros.carbs, fat: macros.fat, fiber: macros.fiber,
    serving: amount, unit: food.unit || 'g'
  });
  savePlanDay(mpTargetDate, planDay);
  showToast(food.name + ' added to ' + MEAL_LABELS[meal].toLowerCase() + ' plan');
  refreshMealPlanView();
}

function removePlanItem(mealKey, idx) {
  var planDay = getPlanDay(mpTargetDate);
  if (planDay.meals[mealKey] && planDay.meals[mealKey][idx]) {
    planDay.meals[mealKey].splice(idx, 1);
    savePlanDay(mpTargetDate, planDay);
    refreshMealPlanView();
  }
}

// ── shared view — reflects whatever's in plans[mpTargetDate], whether
//    it got there manually or from the AI ──
function refreshMealPlanView() {
  var el = document.getElementById('mp-result');
  var statusEl = document.getElementById('mp-status');
  if (!el || !mpTargetDate) return;

  var planDay = getPlanDay(mpTargetDate);
  var totals  = computeDayTotals(planDay);
  var g = getState().goals;

  var tomorrow  = shiftDate(isoToday(), 1);
  var dateLabel = mpTargetDate === isoToday() ? 'today' : mpTargetDate === tomorrow ? 'tomorrow' : mpTargetDate;
  var remainingCal = Math.max(0, Math.round((g.cal||0) - totals.cal));
  if (statusEl) statusEl.textContent = 'Planning for ' + dateLabel + ' — ' + Math.round(totals.cal) + ' kcal planned so far, ' + remainingCal + ' kcal of budget left.';

  var anyItems = MEALS.some(function(m) { return (planDay.meals[m] || []).length > 0; });
  if (!anyItems) {
    el.innerHTML = '<div class="sugg-empty-note">No meals planned yet — add foods manually below, or generate a plan with AI.</div>';
    return;
  }

  var html = '<div class="mp-totals">' +
    '<div class="mp-totals-row' + (totals.cal > (g.cal||0) + 5 ? ' over' : '') + '"><span>Calories</span><span>' + Math.round(totals.cal) + ' / ' + Math.round(g.cal||0) + '</span></div>' +
    '<div class="mp-totals-row"><span>Protein</span><span>' + Math.round(totals.prot)  + 'g / ' + Math.round(g.prot||0)  + 'g</span></div>' +
    '<div class="mp-totals-row"><span>Carbs</span><span>'   + Math.round(totals.carbs) + 'g / ' + Math.round(g.carbs||0) + 'g</span></div>' +
    '<div class="mp-totals-row"><span>Fat</span><span>'     + Math.round(totals.fat)   + 'g / ' + Math.round(g.fat||0)   + 'g</span></div>' +
  '</div>';

  MEALS.forEach(function(m) {
    var items = planDay.meals[m] || [];
    if (!items.length) return;
    var mealCal = items.reduce(function(s, it) { return s + (Number(it.cal) || 0); }, 0);
    html += '<div class="mp-meal" data-meal="' + m + '">' +
      '<div class="mp-meal-hdr"><span class="mp-meal-title">' + esc(MEAL_LABELS[m]) + '</span><span class="mp-meal-cal">' + Math.round(mealCal) + ' kcal</span></div>' +
      items.map(function(it, idx) {
        return '<div class="mp-item">' +
          '<span><span class="mp-item-name">' + esc(it.name) + '</span><span class="mp-item-amt">' + it.serving + (it.unit||'g') + '</span></span>' +
          '<span class="mp-item-macro">' + Math.round(it.cal) + 'kcal · P' + it.prot + ' C' + it.carbs + ' F' + it.fat +
            ' <button class="mp-item-del" onclick="removePlanItem(\'' + m + '\',' + idx + ')" title="Remove">✕</button></span>' +
        '</div>';
      }).join('') +
      '<button class="mp-log-btn" onclick="logPlannedMeal(\'' + m + '\')">Log this ' + esc(MEAL_LABELS[m].toLowerCase()) + '</button>' +
    '</div>';
  });

  el.innerHTML = html;
}

function logPlannedMeal(mealKey) {
  var planDay = getPlanDay(mpTargetDate);
  var items = planDay.meals[mealKey] || [];
  if (!items.length) return;

  var day = getDay(mpTargetDate);
  var baseTs = Date.now();
  items.forEach(function(it, i) {
    day.meals[mealKey].push({
      name:    it.name,
      barcode: it.barcode || '',
      cal:     it.cal,
      prot:    it.prot,
      carbs:   it.carbs,
      fat:     it.fat,
      fiber:   it.fiber,
      sugar:   0,
      sodium:  0,
      serving: it.serving,
      unit:    it.unit || 'g',
      scanned: false,
      ts:      baseTs + i // avoid id collisions if logged in the same millisecond
    });
  });
  saveDay(mpTargetDate, day);
  if (currentDate === mpTargetDate) renderToday();
  showToast(MEAL_LABELS[mealKey] + ' logged (' + items.length + ' item' + (items.length!==1?'s':'') + ')');
  syncAuto();

  // Clear the logged meal from the plan so it can't be double-logged
  planDay.meals[mealKey] = [];
  savePlanDay(mpTargetDate, planDay);
  refreshMealPlanView();
}

// ── AI generation — optional, fills only meals that are still empty ──
function buildMealPlanPrompt() {
  var g       = getState().goals;
  var planDay = getPlanDay(mpTargetDate);
  var totals  = computeDayTotals(planDay);
  var remaining = {
    cal:   Math.max(0, Math.round((g.cal   || 0) - totals.cal)),
    prot:  Math.max(0, Math.round((g.prot  || 0) - totals.prot)),
    carbs: Math.max(0, Math.round((g.carbs || 0) - totals.carbs)),
    fat:   Math.max(0, Math.round((g.fat   || 0) - totals.fat))
  };
  var mealsToFill = MEALS.filter(function(m) { return !(planDay.meals[m] && planDay.meals[m].length); });

  var lib = getLibrary().filter(function(f) { return !isExcludedFromSuggestions(f); });
  var libForPrompt = lib.map(function(f) {
    return {
      id: f.id, name: f.name,
      referenceAmount: (Number(f.refsize) || 100), unit: (f.unit || 'g'),
      cal: Math.round(Number(f.cal) || (Number(f.prot||0)*4 + Number(f.carbs||0)*4 + Number(f.fat||0)*9)),
      prot: Number(f.prot) || 0, carbs: Number(f.carbs) || 0, fat: Number(f.fat) || 0
    };
  });

  return 'You are a practical nutrition planning assistant. Build a realistic meal plan using ONLY the foods listed below — never invent a food that is not in the list, and always reference foods by their exact "id".\n\n' +
    'Remaining targets to fill: ' + JSON.stringify(remaining) + ' (cal, prot/carbs/fat in grams).\n' +
    'Meals still needed (only plan these — other meals already have something planned, leave them alone): ' + JSON.stringify(mealsToFill) + '.\n' +
    'Available foods (id, name, referenceAmount+unit, and cal/prot/carbs/fat AT that reference amount): ' + JSON.stringify(libForPrompt) + '.\n\n' +
    'Rules:\n' +
    '1. Only use food ids from the list above.\n' +
    '2. Each meal must be a coherent, realistic combination that actually goes together (e.g. a protein + a carb + a vegetable) — not a random assortment of unrelated items.\n' +
    '3. Favor foods and portions that are filling and higher in volume, not just calorie-dense — this is for satiety, not efficiency alone.\n' +
    '4. Total calories across all planned meals must not exceed the remaining calorie budget.\n' +
    '5. Get as close as reasonably possible to the remaining protein, carb, and fat targets across the whole plan.\n' +
    '6. For each food, specify "amount" as a realistic number in that food\'s own unit (grams, ml, or piece count), scaled sensibly from its referenceAmount — avoid absurd single-item amounts.\n' +
    '7. Only include keys for meals in the needed-meals list above.\n\n' +
    'Respond with ONLY valid JSON, no markdown, no commentary, matching exactly this shape:\n' +
    '{"meals":{"breakfast":[{"id":"<food id>","amount":<number>}],"lunch":[],"dinner":[],"snacks":[]},"note":"one short sentence on the approach"}';
}

async function generateMealPlan() {
  var btn = document.getElementById('mp-generate-btn');
  var resultEl = document.getElementById('mp-result');

  var planDay = getPlanDay(mpTargetDate);
  var mealsToFill = MEALS.filter(function(m) { return !(planDay.meals[m] && planDay.meals[m].length); });
  if (!mealsToFill.length) { showToast('All meals are already planned — remove one first to regenerate it'); return; }

  if (btn) { btn.disabled = true; btn.textContent = '✨ Generating…'; }
  if (resultEl) resultEl.innerHTML = '<div class="ocr-st loading" style="justify-content:center;"><div class="spin"></div>Thinking through a plan…</div>';

  try {
    var lib = getLibrary();
    if (!lib.length) throw new Error('Your library is empty — add some foods first');

    var prompt = buildMealPlanPrompt();
    var plan   = await callGemini(prompt);
    if (!plan || !plan.meals || typeof plan.meals !== 'object') throw new Error('Unexpected response shape from AI');

    var libById = {};
    lib.forEach(function(f) { libById[f.id] = f; });

    var addedAny = false, skippedAny = false;
    mealsToFill.forEach(function(m) {
      var items = Array.isArray(plan.meals[m]) ? plan.meals[m] : [];
      items.forEach(function(it) {
        var food = libById[it && it.id];
        var amount = Number(it && it.amount) || 0;
        if (!food || amount <= 0) { skippedAny = true; return; }
        var macros = computeItemMacros(food, amount);
        planDay.meals[m].push({
          name: food.name, barcode: food.barcode || '',
          cal: macros.cal, prot: macros.prot, carbs: macros.carbs, fat: macros.fat, fiber: macros.fiber,
          serving: amount, unit: food.unit || 'g'
        });
        addedAny = true;
      });
    });

    if (!addedAny) throw new Error("The AI couldn't build a plan from your current library and remaining targets");

    savePlanDay(mpTargetDate, planDay);
    refreshMealPlanView();
    showToast(skippedAny ? 'Plan added — a couple of AI suggestions were skipped' : 'Plan added ✓');
  } catch(e) {
    if (resultEl) resultEl.innerHTML = '<div class="ocr-st err">'+esc(e.message || 'Something went wrong')+'</div>';
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✨ Fill remaining meals with AI'; }
  }
}

function renderLibrary(filter) {
  var el = document.getElementById('lib-list');
  if (!el) return;
  var lib = getLibrary();
  var q   = (filter||'').trim().toLowerCase();
  var filtered = q ? lib.filter(function(f){ return f.name.toLowerCase().indexOf(q)!==-1; }) : lib;

  if (!filtered.length) {
    el.innerHTML =
      '<div class="lib-empty">' +
        '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 19.5A2.5 2.5 0 016.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" stroke="currentColor" stroke-width="2" fill="none"/><line x1="12" y1="6" x2="12" y2="14" stroke="currentColor" stroke-width="2"/><line x1="8" y1="10" x2="16" y2="10" stroke="currentColor" stroke-width="2"/></svg>' +
        (q ? 'No foods match "' + esc(q) + '"' : 'No saved foods yet.<br>Foods you log with "Save to library" checked will appear here.') +
      '</div>';
    return;
  }

  el.innerHTML = filtered.map(function(f) {
    var macros = 'P '+(f.prot||0)+'g &middot; C '+(f.carbs||0)+'g &middot; F '+(f.fat||0)+'g';
    var perLabel = f.refsize ? 'per '+ f.refsize + (f.unit||'g') : '';
    return '<div class="lib-food-row">' +
      '<div class="lib-food-info">' +
        '<div class="lib-food-name">'+esc(f.name)+'</div>' +
        '<div class="lib-food-macro">'+(f.cal||0)+' kcal &middot; '+macros+(perLabel?' &middot; '+perLabel:'')+'</div>' +
      '</div>' +
      '<div class="lib-food-actions">' +
        '<button class="lib-btn lib-add-btn" data-id="'+esc(f.id)+'" title="Add to today">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>' +
        '</button>' +
        '<button class="lib-btn lib-edit-btn" data-id="'+esc(f.id)+'" title="Edit">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>' +
        '</button>' +
      '</div>' +
    '</div>';
  }).join('');

  // Attach handlers via closures — inline onclick with escaped quotes was unsafe
  var addBtns  = el.querySelectorAll('.lib-add-btn');
  var editBtns = el.querySelectorAll('.lib-edit-btn');
  for (var li=0; li<addBtns.length; li++) {
    addBtns[li].addEventListener('click', (function(id){ return function(){ quickAddFromLib(id); }; })(addBtns[li].getAttribute('data-id')));
  }
  for (var lei=0; lei<editBtns.length; lei++) {
    editBtns[lei].addEventListener('click', (function(id){ return function(){ openEditFood(id); }; })(editBtns[lei].getAttribute('data-id')));
  }
}
