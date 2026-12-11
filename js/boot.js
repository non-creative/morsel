// Morsel boot: runs in <head> before first paint.
// 1) one-time NutriScan → Morsel storage migration  2) theme  3) service worker

// One-time migration from the app's old name (NutriScan, keys "ns3*") to
// Morsel ("morsel*"). Old keys are copied, never deleted, so rolling back
// to the old file loses nothing. Existing cloud sync keeps using the
// tables it was set up with (nutriscan_logs / nutriscan_foods).
(function() {
  try {
    if (localStorage.getItem('morsel_migrated') === '1') return;
    ['', '_foods', '_barcode_cache', '_deleted_log_ids', '_supabase', '_sync_ok',
     '_last_synced_at', '_gemini_key', '_gemini_skip', '_theme'].forEach(function(suffix) {
      var old = localStorage.getItem('ns3' + suffix);
      if (old !== null && localStorage.getItem('morsel' + suffix) === null) {
        localStorage.setItem('morsel' + suffix, old);
      }
    });
    var sb = JSON.parse(localStorage.getItem('morsel_supabase') || 'null');
    if (sb && sb.url) {
      if (!sb.logsTable)  sb.logsTable  = 'nutriscan_logs';
      if (!sb.foodsTable) sb.foodsTable = 'nutriscan_foods';
      localStorage.setItem('morsel_supabase', JSON.stringify(sb));
    }
    localStorage.setItem('morsel_migrated', '1');
  } catch (e) {}
})();

// Apply theme before first paint — avoids a flash of the wrong theme.
// 'morsel_theme' is 'light' | 'dark' | 'auto' (default 'auto' = follow system).
(function() {
  try {
    var pref = localStorage.getItem('morsel_theme') || 'auto';
    var dark = pref === 'dark' || (pref === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) {
      document.documentElement.setAttribute('data-theme', 'dark');
      document.querySelector('meta[name="theme-color"]').setAttribute('content', '#1c1e2b');
    }
  } catch(e) {}
})();

// Offline support. Registered from a real file (./sw.js), never a blob: URL:
// a blob-URL worker made the iOS home-screen app render raw code in an
// earlier version. If sw.js is missing on the host, registration fails
// quietly and the app simply works online-only.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function() {
    navigator.serviceWorker.getRegistrations().then(function(regs) {
      // Other apps can live on the same site (e.g. Qorvexa in another
      // folder). Only touch the registration for Morsel's own folder, and
      // only if it isn't Morsel's real sw.js (an old blob: worker).
      var ownScope = new URL('./', location.href).href;
      var ownScript = new URL('./sw.js', location.href).href;
      regs.forEach(function(r) {
        if (r.scope !== ownScope) return;
        var sw = r.active || r.installing || r.waiting;
        if (sw && sw.scriptURL !== ownScript) r.unregister();
      });
      navigator.serviceWorker.register('./sw.js').catch(function(){});
    }).catch(function(){});
  });
}
