function rnd(v)    { return Math.round((+v||0)*100)/100; }
function setF(id,v){ var el=document.getElementById(id); if(el) el.value = (v == null ? '' : v); }

// ── Upload ────────────────────────────────────────────────────────────
var nativeBarcodeDetectorPromise = null;

async function getNativeBarcodeDetector() {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) return null;
  if (nativeBarcodeDetectorPromise) return nativeBarcodeDetectorPromise;
  nativeBarcodeDetectorPromise = (async function() {
    var Detector = window.BarcodeDetector;
    var requested = ['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf'];
    var formats = requested;
    try {
      if (Detector.getSupportedFormats) {
        var supported = await Detector.getSupportedFormats();
        formats = requested.filter(function(fmt){ return supported.indexOf(fmt) !== -1; });
      }
      if (!formats.length) return null;
      return new Detector({formats: formats});
    } catch(e) {
      return null;
    }
  })();
  return nativeBarcodeDetectorPromise;
}

async function decodeBarcodeNative(src) {
  var detector = await getNativeBarcodeDetector();
  if (!detector) return '';
  var img = await loadImageElement(src);
  var found = await detector.detect(img);
  if (found && found.length) return found[0].rawValue || '';
  return '';
}

function loadImageElement(src) {
  return new Promise(function(resolve, reject) {
    var img = new Image();
    img.onload = function(){ resolve(img); };
    img.onerror = reject;
    img.src = src;
  });
}

function makeBarcodePhotoVariants(src) {
  return loadImageElement(src).then(function(img) {
    var variants = [src];
    var maxSide = 1800;
    var scale = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    var w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    var h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

    function drawVariant(rotation, contrast, binary, invert) {
      var rot = rotation || 0;
      var cw = Math.abs(rot) === 90 ? h : w;
      var ch = Math.abs(rot) === 90 ? w : h;
      var canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      var ctx = canvas.getContext('2d', {willReadFrequently:true});
      ctx.save();
      if (rot === 90) {
        ctx.translate(cw, 0);
        ctx.rotate(Math.PI / 2);
      } else if (rot === -90) {
        ctx.translate(0, ch);
        ctx.rotate(-Math.PI / 2);
      } else if (rot === 180) {
        ctx.translate(cw, ch);
        ctx.rotate(Math.PI);
      }
      ctx.drawImage(img, 0, 0, w, h);
      ctx.restore();

      if (contrast || binary || invert) {
        var imageData = ctx.getImageData(0, 0, cw, ch);
        var data = imageData.data;
        var c = contrast || 80;
        var factor = (259 * (c + 255)) / (255 * (259 - c));
        for (var i=0; i<data.length; i+=4) {
          var lum = data[i] * 0.299 + data[i+1] * 0.587 + data[i+2] * 0.114;
          var v = binary ? (lum > 138 ? 255 : 0) : Math.max(0, Math.min(255, factor * (lum - 128) + 128));
          if (invert) v = 255 - v;
          data[i] = data[i+1] = data[i+2] = v;
        }
        ctx.putImageData(imageData, 0, 0);
      }
      return canvas.toDataURL('image/png');
    }

    variants.push(drawVariant(0, 0, false));
    variants.push(drawVariant(0, 95, false));
    variants.push(drawVariant(0, 125, false));
    variants.push(drawVariant(0, 0, true));
    variants.push(drawVariant(0, 0, true, true));
    variants.push(drawVariant(90, 95, false));
    variants.push(drawVariant(-90, 95, false));
    variants.push(drawVariant(90, 0, true));
    variants.push(drawVariant(-90, 0, true));
    variants.push(drawVariant(180, 95, false));
    return variants.filter(function(v, i, arr){ return arr.indexOf(v) === i; });
  });
}

async function decodeBarcodeImageSrc(src) {
  try {
    var nativeText = await decodeBarcodeNative(src);
    if (nativeText) return nativeText;
  } catch(nativeErr) {}

  var reader = new ZXing.BrowserMultiFormatReader(createBarcodeHints(), 120);
  var img = await loadImageElement(src);
  img.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;';
  document.body.appendChild(img);
  try {
    var result = await reader.decodeFromImageElement(img);
    return result && result.getText ? result.getText() : String(result || '');
  } finally {
    try { reader.reset(); } catch(e) {}
    if (img.parentNode) img.parentNode.removeChild(img);
  }
}

async function decodeBarcodeFromUpload() {
  if (!uploadedB64) { showToast('Choose a photo first'); return; }
  if (typeof ZXing === 'undefined') await loadZXing();
  if (typeof ZXing === 'undefined') {
    setOcrStatus('err', 'Barcode scanner did not load — check your connection and reload');
    return;
  }
  setOcrStatus('loading', 'Scanning photo for barcode…');
  try {
    var variants = await makeBarcodePhotoVariants(uploadedB64);
    for (var i=0; i<variants.length; i++) {
      try {
        var raw = await decodeBarcodeImageSrc(variants[i]);
        var code = normalizeBarcode(raw);
        if (isLikelyRetailBarcode(code)) {
          if (navigator.vibrate) navigator.vibrate(60);
          setOcrStatus('ok', 'Barcode found: ' + esc(code));
          var input = document.getElementById('manual-barcode');
          if (input) input.value = code;
          setScanMode('barcode');
          fetchProduct(code);
          return;
        }
      } catch(decodeErr) {}
    }
    setOcrStatus('err', 'No barcode found in that photo. Try a clearer barcode crop or enter the number manually.');
  } catch(e) {
    setOcrStatus('err', 'Could not read that photo: ' + esc(e.message || e));
  }
}

function handleUpload(e) {
  var file = e.target.files[0];
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function(ev) {
    uploadedB64 = ev.target.result;
    document.getElementById('upload-img').src               = uploadedB64;
    document.getElementById('upload-preview').style.display = 'block';
    document.getElementById('upload-zone').style.display    = 'none';
  };
  reader.readAsDataURL(file);
}

// ── Label reading ──────────────────────────────────────────────
// With AI set up, Gemini reads the nutrition table from the photo and fills
// the fields; the user checks them before logging. Without AI, the photo is
// a reference while the user types the values.
var LABEL_PROMPT =
  'You read nutrition facts tables from product photos. The label may be in Dutch, English, German or French ' +
  '(for example Energie, Eiwitten, Koolhydraten, Vetten, Voedingsvezel, Zout). ' +
  'Return only JSON: {"found": boolean, "name": string or null, "per": number, "unit": "g" or "ml", ' +
  '"kcal": number or null, "protein": number or null, "carbs": number or null, "fat": number or null, ' +
  '"fiber": number or null, "salt_g": number or null, "sodium_mg": number or null}. ' +
  'Use the per 100 g or per 100 ml column when there is one (per = 100); otherwise use the per-portion column and set per to the portion size in g or ml. ' +
  'Energy in kcal; if only kJ is printed, divide by 4.184. carbs is total carbohydrate, not sugars. ' +
  'Use null for anything not printed and never guess. name only if a product name is visible. ' +
  'If there is no nutrition table in the photo, return {"found": false}.';
var _labelSeq = 0;

function shrinkImageForAI(dataUrl, maxSide) {
  return new Promise(function(resolve, reject) {
    var img = new Image();
    img.onload = function() {
      var w = img.naturalWidth, h = img.naturalHeight;
      var scale = Math.min(1, maxSide / Math.max(w, h));
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      var out = canvas.toDataURL('image/jpeg', 0.85);
      resolve({ mime: 'image/jpeg', data: out.slice(out.indexOf(',') + 1) });
    };
    img.onerror = function() { reject(new Error('This browser could not open that image. Try a JPG or PNG.')); };
    img.src = dataUrl;
  });
}

function parseLabelResult(r) {
  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(String(v).replace(',', '.'));
    return isFinite(n) && n >= 0 ? n : null;
  }
  if (!r || typeof r !== 'object' || r.found === false) return null;
  var out = {
    name:  typeof r.name === 'string' ? r.name.trim().slice(0, 120) : '',
    per:   num(r.per) || 100,
    unit:  String(r.unit || '').toLowerCase() === 'ml' ? 'ml' : 'g',
    kcal:  num(r.kcal),
    prot:  num(r.protein),
    carbs: num(r.carbs),
    fat:   num(r.fat),
    fiber: num(r.fiber),
    sodium: num(r.sodium_mg),
    estimated: false,
    suspect: false
  };
  if (out.sodium === null && num(r.salt_g) !== null) out.sodium = Math.round(num(r.salt_g) * 400);
  if (out.kcal === null && out.prot === null && out.carbs === null && out.fat === null) return null;
  if (out.kcal === null) {
    out.kcal = Math.round((out.prot || 0) * 4 + (out.carbs || 0) * 4 + (out.fat || 0) * 9);
    out.estimated = true;
  }
  // Per 100 g nothing can exceed ~100 g of macros or ~900 kcal (pure fat).
  var scale = 100 / out.per;
  if (((out.prot || 0) + (out.carbs || 0) + (out.fat || 0)) * scale > 105 || out.kcal * scale > 950) out.suspect = true;
  return out;
}

async function runOCR(source) {
  var imgSrc = source === 'camera' ? null : uploadedB64;
  if (!imgSrc) { showToast('No image uploaded'); return; }
  // Fresh entry: drop values and barcode left over from an earlier scan.
  clearScanFields();
  setF('manual-barcode', '');
  document.getElementById('scan-fields').style.display = 'block';

  if (!hasAI()) {
    setOcrStatus('ok', 'Image loaded. Fill in the values below from the label. To read labels automatically, set up AI in Settings.');
    return;
  }
  var seq = ++_labelSeq;
  setOcrStatus('loading', 'Reading the label…');
  try {
    var img = await shrinkImageForAI(imgSrc, 1600);
    var raw = await callGemini([
      {text: LABEL_PROMPT},
      {inline_data: {mime_type: img.mime, data: img.data}}
    ], {temperature: 0});
    if (seq !== _labelSeq || uploadedB64 !== imgSrc) return;   // a newer photo took over
    var v = parseLabelResult(raw);
    if (!v) {
      setOcrStatus('err', 'No nutrition table found in that photo. Fill in the values below, or try a sharper, straight-on photo.');
      return;
    }
    function r1(n) { return n === null ? '' : Math.round(n * 10) / 10; }
    if (v.name) setF('scan-name', v.name);
    setF('scan-serving', r1(v.per));
    setF('scan-unit', v.unit);
    setF('scan-cal', r1(v.kcal));
    setF('scan-prot', r1(v.prot));
    setF('scan-carbs', r1(v.carbs));
    setF('scan-fat', r1(v.fat));
    setF('scan-fiber', r1(v.fiber));
    setF('scan-sodium', v.sodium === null ? '' : Math.round(v.sodium));
    scalePortions('scan');
    var note = v.suspect ? 'Some values look too high. Check them against the package.'
             : (v.estimated ? 'Calories were not printed, so they were estimated from the macros. Check before logging.'
             : 'Label read. Check the values against the package before logging.');
    setOcrStatus(v.suspect ? 'err' : 'ok', esc(note));
  } catch (e) {
    if (seq !== _labelSeq) return;
    setOcrStatus('err', 'Could not read the label: ' + esc(e.message || 'unknown error') + '. Fill in the values below.');
  }
}
function setOcrStatus(type, msg) {
  document.getElementById('ocr-status-wrap').innerHTML =
    '<div class="ocr-st ' + type + '">' + (type==='loading'?'<div class="spin"></div>':'') + msg + '</div>';
}

// ── Submit / Reset ────────────────────────────────────────────────────
function submitScan() {
  var name   = document.getElementById('scan-name').value.trim() || 'Scanned item';
  // Only the barcode field counts: it is filled by a scan/lookup and cleared
  // on reset, so a food entered from a label photo can't inherit an old code.
  var scannedBarcode = cleanBarcodeForStorage((document.getElementById('manual-barcode') || {}).value);

  var refSize   = parseFloat(document.getElementById('scan-serving').value)    || 0;
  var myServing = parseFloat(document.getElementById('scan-my-serving').value) || 0;
  if (refSize > 0 && myServing <= 0) {
    showToast('Enter how much you actually ate');
    return;
  }

  var scaled = getScaledEntry('scan');
  if (!scaled.cal && !scaled.prot && !scaled.carbs && !scaled.fat) {
    showToast('Verify calories or macros first'); return;
  }
  var entry = {
    name: name, cal:scaled.cal, prot:scaled.prot, carbs:scaled.carbs,
    fat:scaled.fat, fiber:scaled.fiber, sodium:scaled.sodium,
    serving:scaled.serving, unit:scaled.unit, scanned:true, ts:Date.now()
  };
  if (scannedBarcode) entry.barcode = scannedBarcode;

  // Auto-save scanned food to library (reference values from label fields).
  // Skip when no reference size was given ("direct entry" — values typed
  // are the total for what was eaten, not a per-100g/per-serving label
  // value). Saving those under an assumed refsize would silently corrupt
  // future re-use at a different serving size. Same rule as the manual
  // add flow.
  if (refSize > 0) {
    var libFood = {
      name:    name,
      refsize: refSize,
      unit:    document.getElementById('scan-unit').value,
      cal:     parseFloat(document.getElementById('scan-cal').value)    || 0,
      prot:    parseFloat(document.getElementById('scan-prot').value)   || 0,
      carbs:   parseFloat(document.getElementById('scan-carbs').value)  || 0,
      fat:     parseFloat(document.getElementById('scan-fat').value)    || 0,
      fiber:   parseFloat(document.getElementById('scan-fiber').value)  || 0,
      sodium:  parseFloat(document.getElementById('scan-sodium').value) || 0
    };
    if (scannedBarcode) libFood.barcode = scannedBarcode;
    if (libFood.cal > 0 || libFood.prot > 0) {
      upsertToLibrary(libFood);
      if (hasSupabaseConfig()) syncLibrary().catch(function(){});
    }
  } else {
    showToast('Logged — not saved to library (no reference size given)');
  }

  logEntry(document.getElementById('scan-meal').value, entry);
  closeScanSheet();
}

function resetScan() {
  capturedB64 = null; uploadedB64 = null;
  stopBarcode();
  document.getElementById('ocr-status-wrap').innerHTML    = '';
  document.getElementById('scan-fields').style.display    = 'none';
  document.getElementById('bc-product-wrap').innerHTML    = '';
  document.getElementById('bc-status-wrap').innerHTML     = '';
  document.getElementById('upload-preview').style.display = 'none';
  document.getElementById('upload-zone').style.display    = 'block';
  var prev = document.getElementById('scan-preview');
  if (prev) prev.style.display = 'none';
  clearScanFields();
  lastBarcode = ''; lastBarcodeTs = 0;
  var mbEl = document.getElementById('manual-barcode');
  if (mbEl) mbEl.value = '';
  var uploadZone = document.getElementById('upload-zone');
  if (uploadZone) { var fi = uploadZone.querySelector('input[type=file]'); if (fi) fi.value = ''; }
  setScanMode('barcode');
}

function openScanSheet() {
  resetScan();
  document.getElementById('sh-scan').classList.add('open');
  document.getElementById('sc-scan').classList.add('open');
  document.getElementById('nav-scan').classList.add('active');
}

function closeScanSheet() {
  stopBarcode();
  document.getElementById('sh-scan').classList.remove('open');
  document.getElementById('sc-scan').classList.remove('open');
  document.querySelectorAll('.nav-item').forEach(function(b){ b.classList.remove('active'); });
  var nd = document.getElementById('nav-today');
  if (nd) nd.classList.add('active');
}

// ─────────────────────────────────────────────
//  AUTO-CALC CALORIES FROM MACROS
//  Logic:
//   • If calories field is empty (or was auto-set), and
//     any of prot/carbs/fat is entered, calculate:
//     cal = prot×4 + carbs×4 + fat×9
//   • If serving is also set (and nutrition is per 100g),
//     scale = serving / 100 → multiply all nutrients
//   • The calorie field gets the "auto" CSS class + hint shown
//   • If user manually types calories, auto-calc stops (flag cleared)
// ─────────────────────────────────────────────

// ─────────────────────────────────────────────
//  GOALS
// ─────────────────────────────────────────────
// ─────────────────────────────────────────────
//  TDEE CALCULATOR
//  Algorithm: Mifflin-St Jeor BMR
//  For recomp: slight deficit (~200 kcal) + high protein
//  Protein target: 2.2g/kg for muscle retention
