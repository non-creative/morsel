// ─────────────────────────────────────────────
//  TDEE CALCULATOR
//  Algorithm: Mifflin-St Jeor BMR
//  For recomp: slight deficit (~200 kcal) + high protein
//  Protein target: 2.2g/kg for muscle retention
// ─────────────────────────────────────────────
function calcTDEE() {
  var age      = Number(document.getElementById('td-age').value);
  var sex      = document.getElementById('td-sex').value;
  var weight   = Number(document.getElementById('td-weight').value);
  var height   = Number(document.getElementById('td-height').value);
  var activity = Number(document.getElementById('td-activity').value);
  var goal     = document.getElementById('td-goal').value;
  var currentBF = Number(document.getElementById('td-bf-current').value) || 0;
  var goalBF    = Number(document.getElementById('td-bf-goal').value) || 0;

  if (!age || !weight || !height) {
    showToast('Fill in age, weight and height');
    return;
  }

  // A body fat % outside this range is almost certainly a typo (or the
  // wrong field) — ignore it rather than let it silently skew the math.
  var hasCurrentBF = currentBF > 3 && currentBF < 60;
  var hasGoalBF    = goalBF    > 3 && goalBF    < 60;
  var lbm = hasCurrentBF ? weight * (1 - currentBF / 100) : null;

  // BMR: Katch-McArdle when body fat % is known — more accurate since it's
  // based on your actual lean mass instead of assuming an average build
  // for your height/weight/age. Falls back to Mifflin-St Jeor otherwise.
  var bmr, bmrFormula;
  if (hasCurrentBF) {
    bmr = 370 + 21.6 * lbm;
    bmrFormula = 'Katch-McArdle';
  } else {
    if (sex === 'm') {
      bmr = 10 * weight + 6.25 * height - 5 * age + 5;
    } else {
      bmr = 10 * weight + 6.25 * height - 5 * age - 161;
    }
    bmrFormula = 'Mifflin-St Jeor';
  }

  var tdee = Math.round(bmr * activity);

  // goal-based calorie targets
  var activityNote =
    activity <= 1.2   ? 'Your day-to-day activity is already factored in as sedentary.' :
    activity <= 1.375 ? 'Your day-to-day activity is already factored in as light (standing or walking work).' :
    activity <= 1.55  ? 'Your day-to-day activity and training are already factored into this number.' :
    activity <= 1.725 ? 'Your active job and training are already factored into this number.' :
                         'Your heavy activity and training are already factored into this number.';

  var targetCal, deficit, description, advice;
  if (goal === 'recomp') {
    targetCal   = tdee - 200;
    deficit     = -200;
    description = 'Body recomposition target';
    advice = 'A 200 kcal deficit is the sweet spot for recomp — large enough to slowly reduce fat, small enough to support muscle gain. Combined with high protein and resistance training, this drives body composition change without sacrificing performance. ' + activityNote;
  } else if (goal === 'cut') {
    targetCal   = tdee - 500;
    deficit     = -500;
    description = 'Fat loss target';
    advice = 'A 500 kcal deficit creates ~0.5 kg/week fat loss. Keep protein high to preserve muscle. ' + activityNote;
  } else if (goal === 'bulk') {
    targetCal   = tdee + 200;
    deficit     = +200;
    description = 'Lean bulk target';
    advice = 'A 200 kcal surplus enables slow muscle gain (~0.5–1 kg/month) with minimal fat. Prioritise progressive overload in training. ' + activityNote;
  } else {
    targetCal   = tdee;
    deficit     = 0;
    description = 'Maintenance';
    advice = 'Eating at TDEE maintains your current weight and body composition. ' + activityNote;
  }

  // macro targets — protein at 2.2g/kg of LEAN mass when body fat % is
  // known (fat mass doesn't need much protein to maintain, so this is
  // more accurate than the flat per-total-bodyweight fallback below,
  // especially for anyone carrying more fat mass to lose).
  var protTarget  = hasCurrentBF ? Math.round(2.2 * lbm) : Math.round(2.2 * weight);
  var fatTarget   = Math.round((targetCal * 0.25) / 9);
  var carbTarget  = Math.round((targetCal - protTarget * 4 - fatTarget * 9) / 4);
  var fiberTarget = Math.round(weight * 0.35); // ~0.35g per kg body weight

  // BMI
  var bmi    = (weight / ((height/100) * (height/100))).toFixed(1);
  var bmiCat = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Normal weight' : bmi < 30 ? 'Overweight' : 'Obese';

  // Goal body fat % → estimated target weight and rough timeline.
  // Assumes lean mass stays roughly constant (the standard simplifying
  // assumption for this kind of estimate) and ~7700 kcal per kg of fat.
  var bfProjectionHtml = '';
  if (hasCurrentBF && hasGoalBF) {
    var fatMassNow  = weight * (currentBF / 100);
    var leanMassNow = weight - fatMassNow;
    var goalWeight  = leanMassNow / (1 - goalBF / 100);
    var changeKg    = weight - goalWeight; // positive = fat to lose
    var direction   = changeKg >= 0 ? 'lose' : 'gain';
    var absChange   = Math.abs(changeKg);
    var weeklyDeficitKcal = Math.abs(deficit) * 7;
    // A timeline only makes sense when the calorie target actually moves you
    // toward the body-fat goal: a deficit to lose fat, a surplus to gain.
    var movesTowardGoal = (deficit < 0 && changeKg > 0) || (deficit > 0 && changeKg < 0);
    var weeksEstimate = (movesTowardGoal && absChange > 0.05)
      ? Math.round((absChange * 7700) / weeklyDeficitKcal)
      : null;
    var timelineHtml = '';
    if (weeksEstimate !== null) {
      timelineHtml = '<div class="tdee-row"><span>At this ' + (deficit < 0 ? 'deficit' : 'surplus') + '</span><strong>~' +
        weeksEstimate + ' week' + (weeksEstimate !== 1 ? 's' : '') + '</strong></div>';
    } else if (absChange > 0.05) {
      timelineHtml = '<div class="tdee-row"><span>Timeline</span><strong>n/a for this goal</strong></div>';
    }

    bfProjectionHtml =
      '<div class="fsec" style="margin-top:20px;">Goal body fat projection</div>' +
      '<div class="tdee-breakdown">' +
        '<div class="tdee-row"><span>Current</span><strong>~' + (Math.round(fatMassNow*10)/10) + 'kg fat · ' + currentBF + '%</strong></div>' +
        '<div class="tdee-row"><span>Estimated weight at ' + goalBF + '%</span><strong>~' + (Math.round(goalWeight*10)/10) + 'kg</strong></div>' +
        '<div class="tdee-row"><span>To ' + direction + '</span><strong>~' + (Math.round(absChange*10)/10) + 'kg</strong></div>' +
        timelineHtml +
      '</div>' +
      ((weeksEstimate === null && absChange > 0.05)
        ? '<div class="info-box" style="font-size:11.5px;margin-top:10px;">' +
            (deficit < 0
              ? 'A ' + goalBF + '% target would mean gaining weight, but this calorie target is a deficit. Pick Muscle gain or Maintain to match it, or lower the goal body fat %.'
              : 'This calorie target ' + (deficit > 0 ? 'is a surplus' : 'is maintenance') + ', so it won\'t move you toward ' + goalBF + '% body fat. Pick Fat loss or Body recomposition to get a timeline.') +
          '</div>'
        : '') +
      '<div class="info-box" style="font-size:11.5px;margin-top:10px;">' +
        'This assumes your lean mass stays roughly constant while you lose fat, and ~7700 kcal per kg of fat — a rough guide, not a schedule. Real progress depends on water weight, training, and adherence, and body fat % itself is usually an estimate (calipers, scans, and smart scales can all disagree by several points).' +
      '</div>';
  } else if (hasCurrentBF && goalBF > 0 && !hasGoalBF) {
    bfProjectionHtml = '<div class="info-box" style="margin-top:16px;">That goal body fat % looks out of range — leave it blank or double-check it to see a projection.</div>';
  }

  // what to track most — priority for recomp
  var trackPriority = goal === 'recomp' || goal === 'cut'
    ? ['Protein (most important — hit this every day)',
       'Total calories (stay within ±100 kcal of target)',
       'Fiber (keeps you full, improves gut health)',
       'Water (8 glasses/day minimum)']
    : ['Total calories', 'Protein', 'Fiber', 'Water'];

  var wrap = document.getElementById('tdee-result-wrap');
  wrap.innerHTML =
    '<div class="tdee-result">' +
      '<div class="big">' + targetCal + ' kcal</div>' +
      '<div class="sub">' + description + (deficit !== 0 ? ' (' + (deficit > 0 ? '+' : '') + deficit + ' from TDEE ' + tdee + ')' : '') + '</div>' +
      '<div class="tdee-breakdown">' +
        '<div class="tdee-row"><span>BMR (' + bmrFormula + ')</span><strong>' + Math.round(bmr) + ' kcal</strong></div>' +
        '<div class="tdee-row"><span>TDEE (with activity)</span><strong>' + tdee + ' kcal</strong></div>' +
        (hasCurrentBF ? '<div class="tdee-row"><span>Lean body mass</span><strong>' + (Math.round(lbm*10)/10) + 'kg</strong></div>' : '') +
        '<div class="tdee-row"><span>Protein target</span><strong>' + protTarget + 'g (' + (protTarget * 4) + ' kcal)</strong></div>' +
        '<div class="tdee-row"><span>Carb target</span><strong>' + Math.max(carbTarget, 0) + 'g (' + (Math.max(carbTarget,0) * 4) + ' kcal)</strong></div>' +
        '<div class="tdee-row"><span>Fat target</span><strong>' + fatTarget + 'g (' + (fatTarget * 9) + ' kcal)</strong></div>' +
        '<div class="tdee-row"><span>Fiber target</span><strong>' + fiberTarget + 'g</strong></div>' +
        '<div class="tdee-row"><span>BMI</span><strong>' + bmi + ' (' + bmiCat + ')</strong></div>' +
      '</div>' +
    '</div>' +
    bfProjectionHtml +
    '<div class="info-box"><strong>What to track — priority order:</strong><ol style="margin:8px 0 0 16px;">' +
      trackPriority.map(function(t){ return '<li style="margin-bottom:4px;">' + t + '</li>'; }).join('') +
    '</ol></div>' +
    '<div class="info-box"><strong>Why:</strong> ' + advice + '</div>' +
    '<button class="btn-p" onclick="applyTDEEGoals(' + targetCal + ',' + protTarget + ',' + Math.max(carbTarget,0) + ',' + fatTarget + ',' + fiberTarget + ')">Apply these goals</button>';
}

function applyTDEEGoals(cal, prot, carbs, fat, fiber) {
  var s = getState();
  s.goals.cal   = cal;
  s.goals.prot  = prot;
  s.goals.carbs = carbs;
  s.goals.fat   = fat;
  s.goals.fiber = fiber;
  saveState(s);
  renderToday();
  closeSheet('sh-tdee');
  showToast('Goals updated from calculator');
}

// ═══════════════════════════════════════════════════════
// NAVY BODY FAT ESTIMATE — fully standalone, self-contained tool.
// Does not read, write, or call anything from the calorie calculator,
// goals, library, or sync — a bug here cannot affect anything else in
// the app, and nothing else in the app can affect this.
//
// US Navy circumference method (Hodgdon & Beckett, 1984), metric:
//   men:   BF% = 495 / (1.0324  - 0.19077*log10(waist-neck)          + 0.15456*log10(height)) - 450
//   women: BF% = 495 / (1.29579 - 0.35004*log10(waist+hip-neck)      + 0.22100*log10(height)) - 450
// ═══════════════════════════════════════════════════════
function toggleNavyHipField() {
  var sex = document.getElementById('nbf-sex').value;
  var hipField = document.getElementById('nbf-hip-field');
  if (hipField) hipField.style.display = (sex === 'f') ? 'block' : 'none';
}

function calcNavyBodyFat() {
  var sex    = document.getElementById('nbf-sex').value;
  var height = Number(document.getElementById('nbf-height').value);
  var neck   = Number(document.getElementById('nbf-neck').value);
  var waist  = Number(document.getElementById('nbf-waist').value);
  var hip    = Number(document.getElementById('nbf-hip').value);

  if (!height || !neck || !waist) {
    showToast('Fill in height, neck and waist');
    return;
  }
  if (sex === 'f' && !hip) {
    showToast('Fill in hip measurement');
    return;
  }
  if (waist <= neck && sex === 'm') {
    showToast('Waist should be larger than neck — check your measurements');
    return;
  }
  if ((waist + hip) <= neck && sex === 'f') {
    showToast('Waist + hip should be larger than neck — check your measurements');
    return;
  }

  var bf;
  if (sex === 'm') {
    bf = 495 / (1.0324 - 0.19077 * Math.log10(waist - neck) + 0.15456 * Math.log10(height)) - 450;
  } else {
    bf = 495 / (1.29579 - 0.35004 * Math.log10(waist + hip - neck) + 0.22100 * Math.log10(height)) - 450;
  }

  if (!isFinite(bf) || isNaN(bf)) {
    showToast('Could not calculate — check your measurements');
    return;
  }
  bf = Math.max(2, Math.min(60, bf)); // clamp to a physiologically sane range

  var category;
  if (sex === 'm') {
    category = bf < 6 ? 'Essential fat' : bf < 14 ? 'Athletic' : bf < 18 ? 'Fitness' : bf < 25 ? 'Average' : 'Above average';
  } else {
    category = bf < 14 ? 'Essential fat' : bf < 21 ? 'Athletic' : bf < 25 ? 'Fitness' : bf < 32 ? 'Average' : 'Above average';
  }

  var wrap = document.getElementById('navybf-result-wrap');
  wrap.innerHTML =
    '<div class="tdee-result">' +
      '<div class="big">' + bf.toFixed(1) + '%</div>' +
      '<div class="sub">Estimated body fat — ' + category + '</div>' +
      '<div class="tdee-breakdown">' +
        '<div class="tdee-row"><span>Method</span><strong>US Navy (tape)</strong></div>' +
        '<div class="tdee-row"><span>Typical accuracy</span><strong>±3–4 points</strong></div>' +
      '</div>' +
    '</div>' +
    '<div class="info-box" style="margin-top:12px;font-size:11.5px;">' +
      'This is an estimate, not a diagnosis. Compare it against your gym machine\'s reading taken under similar conditions — ' +
      'if they land within a few points of each other, that\'s a good sign both are roughly in the right range. Re-measure the ' +
      'same way each time (same tape tension, same time of day) so any change you see reflects real progress rather than measurement noise.' +
    '</div>';
}
