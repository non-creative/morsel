// Gemini access: own key or Supabase proxy (supabase/functions/morsel-gemini),
// AI settings UI, and callGemini() with model fallback.

function getGeminiKey() {
  return localStorage.getItem('morsel_gemini_key') || '';
}
// AI can run with a Gemini key stored on this device, or through the
// "gemini" Edge Function in your Supabase project, which keeps the key on
// the server (see supabase/functions/morsel-gemini). The proxy wins when it is on.
function isAIProxyOn() {
  return localStorage.getItem('morsel_ai_proxy') === '1';
}
function getAITransport() {
  if (isAIProxyOn()) {
    var cfg = getSupabaseConfig();
    if (hasSupabaseConfig(cfg)) return { kind: 'proxy', url: cfg.url + '/functions/v1/morsel-gemini', anonKey: cfg.key };
  }
  var key = getGeminiKey();
  return key ? { kind: 'key', key: key } : null;
}
function hasAI() {
  return !!getAITransport();
}
function updateAISettingsUI() {
  var t = getAITransport();
  var badge = document.getElementById('acc-ai-badge');
  if (badge) badge.textContent = !t ? 'Off' : (t.kind === 'proxy' ? 'Proxy' : 'Own key');
  var proxyEl = document.getElementById('ai-use-proxy');
  var keyEl = document.getElementById('ai-key');
  if (proxyEl) proxyEl.checked = isAIProxyOn();
  if (keyEl) keyEl.value = getGeminiKey();
  toggleAIKeyField();
}
function toggleAIKeyField() {
  var proxyEl = document.getElementById('ai-use-proxy');
  var field = document.getElementById('ai-key-field');
  if (field) field.style.display = proxyEl && proxyEl.checked ? 'none' : '';
}
function saveAISettings() {
  var proxy = !!(document.getElementById('ai-use-proxy') || {}).checked;
  var key = ((document.getElementById('ai-key') || {}).value || '').trim();
  if (proxy && !hasSupabaseConfig()) {
    document.getElementById('ai-use-proxy').checked = false;
    toggleAIKeyField();
    showToast('Set up Sync first: the proxy runs in your Supabase project');
    return;
  }
  if (proxy) {
    localStorage.setItem('morsel_ai_proxy', '1');
    localStorage.removeItem('morsel_gemini_key');
  } else {
    localStorage.removeItem('morsel_ai_proxy');
    if (key) localStorage.setItem('morsel_gemini_key', key);
    else localStorage.removeItem('morsel_gemini_key');
  }
  updateAISettingsUI();
  setAIStatus('', '');
  showToast(proxy ? 'Using your AI proxy. The key was removed from this device.' : (key ? 'Gemini key saved' : 'AI turned off'));
}
function setAIStatus(type, msg) {
  var el = document.getElementById('ai-status');
  if (!el) return;
  el.innerHTML = msg ? '<div class="ocr-st ' + type + '">' + (type === 'loading' ? '<div class="spin"></div>' : '') + esc(msg) + '</div>' : '';
}
async function testAI() {
  if (!hasAI()) { setAIStatus('err', 'Save a key or turn on the proxy first.'); return; }
  setAIStatus('loading', 'Testing…');
  try {
    var r = await callGemini('Return exactly this JSON and nothing else: {"ok": true}', { temperature: 0 });
    setAIStatus(r && r.ok ? 'ok' : 'err', r && r.ok ? 'AI is working.' : 'The AI answered, but not as expected.');
  } catch (e) {
    setAIStatus('err', e.message || 'AI test failed');
  }
}

// Google has been retiring Gemini models earlier than their own posted
// deprecation dates (2.0 Flash and 2.5 Flash both went dark ahead of
// schedule in 2026), so hardcoding one model name keeps breaking. Try a
// short list of current candidates in order and fall through to the next
// one specifically on a "model not found/retired" response, rather than
// failing outright. Newest/likely-free-tier first.
var GEMINI_MODEL_CANDIDATES = [
  'gemini-flash-latest',
  'gemini-3-flash',
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash-lite'
];

// input: a prompt string, or an array of Gemini "parts" (text and images).
// options.temperature defaults to 0.4. Always asks for a JSON response.
async function callGemini(input, options) {
  var opts = options || {};
  var transport = getAITransport();
  if (!transport) throw new Error('AI is not set up. Add a Gemini key or the proxy in Settings, under AI.');
  var parts = Array.isArray(input) ? input : [{text: String(input)}];
  var payload = {
    contents: [{parts: parts}],
    generationConfig: {responseMimeType: 'application/json', temperature: opts.temperature != null ? opts.temperature : 0.4}
  };

  var lastError = null;
  for (var i = 0; i < GEMINI_MODEL_CANDIDATES.length; i++) {
    var model = GEMINI_MODEL_CANDIDATES[i];
    var url, headers = {'Content-Type': 'application/json'}, body;
    if (transport.kind === 'proxy') {
      url = transport.url;
      headers.Authorization = 'Bearer ' + transport.anonKey;
      headers.apikey = transport.anonKey;
      body = JSON.stringify(Object.assign({model: model}, payload));
    } else {
      url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(transport.key);
      body = JSON.stringify(payload);
    }
    var res;
    try {
      res = await fetch(url, {method: 'POST', headers: headers, body: body});
    } catch(networkErr) {
      lastError = new Error(transport.kind === 'proxy' ? 'Network error reaching your AI proxy' : 'Network error reaching Gemini');
      continue;
    }

    if (res.status === 404) {
      var notFound = await res.text().catch(function(){ return ''; });
      // A 404 from Supabase itself means the function isn't deployed.
      if (transport.kind === 'proxy' && !/models\//.test(notFound) && /function|not found/i.test(notFound)) {
        throw new Error('The AI proxy is not deployed. Deploy supabase/functions/morsel-gemini to your project.');
      }
      lastError = new Error('Model unavailable');
      continue;
    }
    if (!res.ok) {
      var errText = await res.text().catch(function(){ return ''; });
      var detail = '';
      try { detail = (JSON.parse(errText).error || {}).message || JSON.parse(errText).error || ''; } catch(pe) { detail = errText.slice(0, 150); }
      if (transport.kind === 'proxy' && res.status === 401) throw new Error('The AI proxy refused your Supabase key');
      if (/api key/i.test(String(detail)) || res.status === 403) {
        throw new Error(transport.kind === 'proxy' ? 'The proxy\'s MORSEL_GEMINI_API_KEY secret is missing or invalid' : 'Invalid API key');
      }
      throw new Error('Gemini error ' + res.status + (detail ? ': ' + String(detail).slice(0, 150) : ''));
    }

    var data = await res.json();
    var text = data && data.candidates && data.candidates[0] && data.candidates[0].content &&
               data.candidates[0].content.parts && data.candidates[0].content.parts[0] &&
               data.candidates[0].content.parts[0].text;
    if (!text) throw new Error('Empty response from AI');
    try { return JSON.parse(text); }
    catch(e) { throw new Error('AI response was not valid JSON'); }
  }

  throw new Error('None of the current Gemini models responded — Google may have changed its lineup again. ' + (lastError ? lastError.message : ''));
}

