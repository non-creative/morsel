// ═══════════════════════════════════════════════════════
// ZXing loader — fetched on first use (and preloaded when idle) instead of
// blocking first paint. sw.js precaches the same URL for offline use.
// ═══════════════════════════════════════════════════════
var ZXING_SRC = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.20.0/umd/index.min.js';
var _zxingPromise = null;
function loadZXing() {
  if (typeof ZXing !== 'undefined') return Promise.resolve(true);
  if (_zxingPromise) return _zxingPromise;
  _zxingPromise = new Promise(function(resolve) {
    var tag = document.createElement('script');
    tag.src = ZXING_SRC;
    tag.async = true;
    tag.onload  = function() { resolve(typeof ZXing !== 'undefined'); };
    tag.onerror = function() { _zxingPromise = null; tag.remove(); resolve(false); };
    document.head.appendChild(tag);
  });
  return _zxingPromise;
}
window.addEventListener('load', function() {
  var idle = window.requestIdleCallback || function(fn) { return setTimeout(fn, 1500); };
  idle(function() { loadZXing(); });
});

// ═══════════════════════════════════════════════════════
// SCAN ENGINE  —  ZXing barcode + Upload scan
//  Clean rewrite — no auto-capture bugs, no permission loops
// ═══════════════════════════════════════════════════════

// ── State ──────────────────────────────────────────────
var bcStream     = null;   // barcode camera stream (released after scan)
var torchOnBC    = false;
var capturedB64  = null;
var uploadedB64  = null;
var scanMode     = 'barcode';
var bcReader     = null;
var bcActive     = false;
var lastBarcode  = '';
var lastBarcodeTs = 0;
var bcNativeTimer = null;
var bcNativeBusy  = false;
// Auto-capture state — counts stable sharp frames
// Auto-capture fires after this many consecutive stable high-edge frames
// Each rAF ~60fps → 40 frames = ~0.67s of stability required
// Edge density threshold — a nutrition label held 20cm away scores ~25-40%
// A plain background / unfocused scene is usually < 12%
// Cap auto-capture to prevent it firing on ANY textured scene
// User must also be within 10% variance frame-to-frame (stable = not moving)


// ── Scan mode tab switcher ─────────────────────────────────────────────
function setScanMode(mode) {
  scanMode = mode;
  stopBarcode();

  document.getElementById('scan-barcode-area').style.display = mode==='barcode' ? 'block':'none';
  document.getElementById('scan-upload-area').style.display  = mode==='upload'  ? 'block':'none';

  ['stab-barcode','stab-upload'].forEach(function(id){
    var el = document.getElementById(id);
    if (el) el.classList.toggle('active', id==='stab-'+mode);
  });

  document.getElementById('ocr-status-wrap').innerHTML   = '';
  document.getElementById('scan-fields').style.display   = 'none';
}

// ══════════════════════════════════════════════════════════════════════
//  BARCODE SCANNER  —  ZXing v0.20
//  Key rules:
//  - Always create a NEW bcReader instance on each scan start
//  - bcReader.reset() fully releases camera on stop
//  - bcActive guard prevents double-fire from ZXing callback
// ══════════════════════════════════════════════════════════════════════
function createBarcodeHints() {
  var hints = null;
  try {
    hints = new Map();
    hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [
      ZXing.BarcodeFormat.EAN_13,
      ZXing.BarcodeFormat.EAN_8,
      ZXing.BarcodeFormat.UPC_A,
      ZXing.BarcodeFormat.UPC_E,
      ZXing.BarcodeFormat.CODE_128,
      ZXing.BarcodeFormat.CODE_39,
      ZXing.BarcodeFormat.ITF
    ].filter(Boolean));
    hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
  } catch(eh) { hints = null; }
  return hints;
}

function stopNativeBarcodeLoop() {
  if (bcNativeTimer) {
    clearTimeout(bcNativeTimer);
    bcNativeTimer = null;
  }
  bcNativeBusy = false;
}

function startNativeBarcodeLoop(videoEl, onText) {
  stopNativeBarcodeLoop();
  if (!videoEl || typeof getNativeBarcodeDetector !== 'function') return;
  getNativeBarcodeDetector().then(function(detector) {
    if (!detector || !bcActive) return;

    function tick() {
      if (!bcActive || !videoEl || !videoEl.srcObject) { stopNativeBarcodeLoop(); return; }
      if (bcNativeBusy || videoEl.readyState < 2) {
        bcNativeTimer = setTimeout(tick, 140);
        return;
      }
      bcNativeBusy = true;
      detector.detect(videoEl).then(function(found) {
        bcNativeBusy = false;
        if (!bcActive) return;
        if (found && found.length) {
          var raw = found[0].rawValue || '';
          if (raw) {
            onText(raw, 'Native camera');
            return;
          }
        }
        bcNativeTimer = setTimeout(tick, 160);
      }, function() {
        bcNativeBusy = false;
        bcNativeTimer = setTimeout(tick, 220);
      });
    }

    tick();
  }).catch(function(){});
}

async function startBarcodeScanner() {
  var statusEl = document.getElementById('bc-status-wrap');

  if (typeof ZXing === 'undefined') {
    statusEl.innerHTML = '<div class="ocr-st loading"><div class="spin"></div>Loading scanner…</div>';
    await loadZXing();
  }
  if (typeof ZXing === 'undefined') {
    statusEl.innerHTML = '<div class="ocr-st err">The barcode scanner could not load. Check your connection and try again.</div>';
    return;
  }

  // Clean up any PRIOR reader/stream before starting a new one — but do
  // this without touching display/UI state, since we're about to show
  // the scanning UI immediately below. (Previously this called the full
  // stopBarcode() here too, which set the video element to display:none
  // right before we needed to show and use it — on some mobile WebViews
  // hidden <video> elements get their frame processing throttled, which
  // silently prevented ZXing from ever detecting a barcode even though
  // the camera permission and preview looked fine.)
  if (bcReader) { try { bcReader.reset(); } catch(e) {} bcReader = null; }
  bcActive = false;

  // Show scanning UI — video element must be visible BEFORE ZXing attaches
  // the stream to it, and must STAY visible for the entire scan duration.
  var vid = document.getElementById('bc-video');
  vid.style.display = 'block';
  vid.onloadedmetadata = function(){ setTimeout(updateBarcodeCameraControls, 150); };
  document.getElementById('vf-bc-ph').style.display      = 'none';
  document.getElementById('vf-bc-overlay').style.display = 'flex';
  document.getElementById('vf-bc-hint').style.display    = 'block';
  document.getElementById('bc-start').style.display      = 'none';
  document.getElementById('bc-stop').style.display       = 'flex';
  document.getElementById('bc-product-wrap').innerHTML   = '';
  statusEl.innerHTML = '<div class="ocr-st loading"><div class="spin"></div>Starting camera…</div>';

  // Always create a FRESH reader — never reuse after reset().
  // Limit formats to retail barcodes for faster, more stable detection.
  var hints = createBarcodeHints();
  bcReader = new ZXing.BrowserMultiFormatReader(hints, 180);
  bcActive = true;

  try {
    // Enumerate cameras to find rear-facing
    var devices = [];
    try { devices = await ZXing.BrowserMultiFormatReader.listVideoInputDevices(); } catch(e1) {
      try { devices = await bcReader.listVideoInputDevices(); } catch(e2) {}
    }

    var deviceId = undefined; // undefined = ZXing picks default
    for (var di = 0; di < devices.length; di++) {
      var lbl = (devices[di].label || '').toLowerCase();
      if (lbl.indexOf('back') !== -1 || lbl.indexOf('rear') !== -1 ||
          lbl.indexOf('environment') !== -1 || lbl.indexOf('camera 0') !== -1) {
        deviceId = devices[di].deviceId;
        break;
      }
    }
    if (deviceId === undefined && devices.length > 0) {
      deviceId = devices[devices.length - 1].deviceId;
    }

    statusEl.innerHTML = '<div class="ocr-st loading"><div class="spin"></div>Aim at the barcode. Fill the frame, keep it flat, and use good light.</div>';

    var handleDecodedBarcode = function(raw, source) {
      if (!bcActive) return;
      var code = normalizeBarcode(raw);
      if (!isLikelyRetailBarcode(code)) {
        statusEl.innerHTML = '<div class="ocr-st loading"><div class="spin"></div>Detected ' + esc(raw) + ', waiting for a valid EAN/UPC barcode…</div>';
        return;
      }
      var now = Date.now();
      if (code === lastBarcode && now - lastBarcodeTs < 1200) return;
      lastBarcode = code;
      lastBarcodeTs = now;
      bcActive = false;
      if (navigator.vibrate) navigator.vibrate([60, 30, 60]);
      stopBarcode();
      fetchProduct(code);
    };

    startNativeBarcodeLoop(vid, handleDecodedBarcode);

    var onDetected = function(result, err) {
      if (!bcActive) return;
      if (result) handleDecodedBarcode(result.getText ? result.getText() : String(result), 'ZXing camera');
      // err = NotFoundException every empty frame — completely normal, ignore
    };

    // Prefer browser camera constraints: rear camera, continuous focus, 720p.
    // Fall back to ZXing's device picker when a browser does not support it.
    if (bcReader.decodeFromConstraints) {
      try {
        await bcReader.decodeFromConstraints({
          audio: false,
          video: {
            facingMode: {ideal:'environment'},
            width: {ideal:1280},
            height:{ideal:720},
            focusMode: {ideal:'continuous'}
          }
        }, 'bc-video', onDetected);
      } catch(ec) {
        await bcReader.decodeFromVideoDevice(deviceId, 'bc-video', onDetected);
      }
    } else {
      await bcReader.decodeFromVideoDevice(deviceId, 'bc-video', onDetected);
    }

  } catch(e) {
    bcActive = false;
    stopBarcode();
    var msg = e.message || String(e);
    if (/permission|denied|notallowed/i.test(msg)) {
      statusEl.innerHTML = '<div class="ocr-st err">Camera access denied. Please allow camera access in your browser settings.</div>';
    } else {
      statusEl.innerHTML = '<div class="ocr-st err">Could not start scanner: ' + esc(msg) + '</div>';
    }
  }
}

function lookupManualBarcode() {
  var input = document.getElementById('manual-barcode');
  var code = normalizeBarcode(input ? input.value : '');
  if (!isLikelyRetailBarcode(code)) {
    showToast('Enter a valid EAN or UPC barcode');
    return;
  }
  stopBarcode();
  fetchProduct(code);
}

function updateBarcodeCameraControls() {
  var vid = document.getElementById('bc-video');
  var tb = document.getElementById('torch-btn-bc');
  if (!vid || !vid.srcObject || !tb) return;
  try {
    var track = vid.srcObject.getVideoTracks()[0];
    var caps = track && track.getCapabilities ? track.getCapabilities() : {};
    if (caps && caps.torch) tb.style.display = 'flex';
  } catch(e) {}
}

function stopBarcode() {
  bcActive = false;
  stopNativeBarcodeLoop();
  // reset() stops the decode loop AND releases the camera track
  if (bcReader) {
    try { bcReader.reset(); } catch(e) {}
    bcReader = null;
  }
  // Belt-and-suspenders: stop any stream on the video element
  var vid = document.getElementById('bc-video');
  if (vid) {
    try {
      if (vid.srcObject) {
        vid.srcObject.getTracks().forEach(function(t) { try { t.stop(); } catch(e) {} });
        vid.srcObject = null;
      }
      vid.pause();
    } catch(e) {}
    vid.onloadedmetadata = null;
    vid.style.display = 'none';
  }
  // Stop module-level bcStream reference if set
  if (bcStream) {
    try { bcStream.getTracks().forEach(function(t){ t.stop(); }); } catch(e) {}
    bcStream = null;
  }
  torchOnBC = false;
  var els = {
    'vf-bc-ph':'flex', 'bc-start':'flex',
    'vf-bc-overlay':'none', 'vf-bc-hint':'none',
    'torch-btn-bc':'none', 'bc-stop':'none'
  };
  Object.keys(els).forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.style.display = els[id];
  });
}
function stopBarcodeScanner() { stopBarcode(); } // alias

async function toggleTorchBC() {
  var vid = document.getElementById('bc-video');
  if (!vid || !vid.srcObject) return;
  torchOnBC = !torchOnBC;
  try {
    var track = vid.srcObject.getVideoTracks()[0];
    if (track) await track.applyConstraints({advanced:[{torch:torchOnBC}]});
    var tb = document.getElementById('torch-btn-bc');
    if (tb) tb.style.background = torchOnBC ? 'rgba(255,220,0,.4)' : 'rgba(0,0,0,.4)';
  } catch(e) { torchOnBC = false; }
}
