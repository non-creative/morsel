# Morsel — Handover

Dec 11, 2026 · @Nick

## Summary

Morsel (formerly NutriScan) is a calorie and macro tracker that installs as a PWA. It is a static site with no build step. Version 3 (7 Dec 2026) adds label reading with Gemini, an AI proxy that keeps the Gemini key off the device, IndexedDB storage, a split into separate CSS and JS files, and an automated test suite in `tests/`. All eight test suites pass.

To continue in a new chat, connect `~/Downloads/Projects` in the Claude desktop app (or, without the Mac link, zip and attach the repo folder `~/Downloads/Projects/Nutriscan/nutriscan.github.io`, which includes this file), and have Claude run `shasum -a 256 -c checksums.sha256`, then `bash tests/run_all.sh`, before changing anything. A changed checksum means a file was edited after delivery, so say what changed. `README.md` covers running, deploying, AI setup and the file layout.

## Where the code lives and how it is published

- **Source of truth:** the git repo `~/Downloads/Projects/Nutriscan/nutriscan.github.io`, remote `https://github.com/non-creative/nutriscan.git`. The repo was renamed from `nutriscan.github.io` to `nutriscan` on GitHub; the local folder keeps the old name.
- **Live app:** `https://nikhilkunnath.online/morsel/` (checked 11 Dec 2026). GitHub Pages serves the `non-creative` account on the custom domain `nikhilkunnath.online`, and `non-creative.github.io` redirects there; the repo's About section links this address. `/nutriscan/` no longer loads. Browser data belongs to `nikhilkunnath.online`, so it survives repo renames and folder moves; a move only means re-adding the home-screen app. If you lock the AI proxy to one site, set `MORSEL_ALLOWED_ORIGIN=https://nikhilkunnath.online` (an origin has no path).
- **Only copy:** the repo is the only copy of the code (the old chat mirror folder and `Morsel-v*.zip` files were removed on 11 Dec 2026). The old NutriScan data import (`NutriScan data import 2026-11-07.sql`) sits next to the repo in `~/Downloads/Projects/Nutriscan/`, outside git on purpose. After a change, publish:
  ```bash
  cd ~/Downloads/Projects/Nutriscan/nutriscan.github.io
  bash tests/run_all.sh && git add -A && git commit -m "Describe the change" && git push
  ```
- The repo publishes everything, including `tests/` and `supabase/`. Neither holds secrets.
- Other apps published from the `non-creative` account share the website `nikhilkunnath.online` with Morsel (Qorvexa is at `/qorvexa/`). See the next section for why that is safe on Morsel's side.

## Sync: shared with Qorvexa's Supabase project (11 Dec 2026)

The Supabase free plan allows two projects and both are in use, so Morsel's sync lives in **Qorvexa's project**. Qorvexa only uses the table `gym_data` and has no Edge Functions or secrets. Morsel uses only `morsel_logs`, `morsel_foods`, the function `morsel-gemini` and the secrets `MORSEL_GEMINI_API_KEY` / `MORSEL_ALLOWED_ORIGIN`. Rules that keep them apart:

- `isMorselTableName()` (`core.js`) allows only `morsel_*` and `nutriscan_*` table names. `hasSupabaseConfig()` is false for anything else, so no sync request is ever made to another app's table, even if the saved setting is tampered with. Settings refuses such names, and the two table names must differ.
- `useCurrentTableNamesForNewProject()` (`ui.js`): when the project URL changes, the old `nutriscan_logs` / `nutriscan_foods` names switch to `morsel_logs` / `morsel_foods`.
- Shared website: `boot.js` only unregisters a stale worker in Morsel's own scope, and `sw.js` only deletes caches named `morsel-*` or `nutriscan-*` (cache now `morsel-shell-v3`). Before this, Morsel unregistered every other service worker on the site and deleted every other cache, Qorvexa's included.
- **Qorvexa's side (fixed 11 Dec 2026):** Qorvexa's old in-page service worker never actually registered (browsers refuse `blob:` workers), so it never deleted Morsel's caches. Qorvexa now ships a real `sw.js` (cache `qorvexa-shell-v1`) that only deletes caches starting with `qorvexa-`. Checked with both apps served from one local site: each keeps its own offline copy and opens offline after the other has run.
- `tests/e2e_shared_project.py` covers all of this with a fake second app on the same site. Against the previous version it fails 7 of 14 checks.

**Old NutriScan cloud data (11 Dec 2026):** the old NutriScan Supabase project's backup (`db_cluster-07-11-2026`, 7 Nov 2026) held 155 foods and 566 diary entries (24 Jun to 7 Nov 2026), in tables whose columns match Morsel's exactly. `NutriScan data import 2026-11-07.sql` (in `~/Downloads/Projects/Nutriscan`, deliberately **not** in the public repo, because it is personal data) inserts them into `morsel_foods` / `morsel_logs` with `ON CONFLICT DO NOTHING`. It was rehearsed on Postgres 16 next to a copy of Qorvexa's `gym_data`: rows identical to the backup, safe to run twice, `gym_data` untouched, an existing row with the same id is kept. A browser check with that data confirmed a pull brings in all 566 entries without duplicates, keeps newer phone entries, and every day's calories match the backup.

**Pull paging:** `fetchAllRows()` (`sync.js`) reads a table in pages (`order=id.asc&limit=1000&offset=n`) until a page is empty, because Supabase returns at most 1,000 rows per request. Before this, a pull silently stopped at 1,000 diary entries. `tests/e2e_sync_paging.py` covers it with 2,500 made-up entries.

**Setting it up:** in Qorvexa's Supabase project, open the SQL editor and run the SQL shown in Morsel → Settings → Sync (it only creates `morsel_*` tables). In Morsel, enter that project's URL and anon key, keep the table names `morsel_logs` and `morsel_foods`, then Save and Test. Import your downloaded backup in Settings → Import & export; the next sync uploads it.

## Deploying this version

- Upload everything except `tests/` and `supabase/`: `index.html`, `sw.js`, `manifest.webmanifest`, `css/`, `js/`, `icons/`. The old single-file `index.html` is replaced by `index.html` plus `css/` and `js/`, so all of them must go up together.
- Same address as NutriScan or Morsel v1 → all data carries over by itself. On a new address, export a backup in the old app and import it.
- The service worker cache is now `morsel-shell-v3`. Morsel's own old caches are removed on first load.

## Upgrade paths that run automatically

1. **NutriScan → Morsel** (`js/boot.js`): copies every `ns3*` key in `localStorage` to `morsel*` once, sets `morsel_migrated`, and pins existing Supabase sync to `nutriscan_logs` / `nutriscan_foods`. Old keys are left in place for rollback.
2. **localStorage → IndexedDB** (`js/core.js`, storage engine): on start, if `morsel` or `morsel_foods` exists in `localStorage`, it is written to IndexedDB (`morsel` database, `kv` store, keys `state` and `foods`), then removed from `localStorage`. This also picks up anything an older version wrote after a rollback. `morsel_store=idb` records that IndexedDB is in use.

## Architecture and conventions

- **Files:** classic scripts sharing one global scope, loaded in the order in `index.html`: `core`, `today`, `calculators`, `scanner`, `barcode-lookup`, `scan-form`, `sync`, `ui`, `library`, `ai`, `meal-plan`, `library-actions`, `app`. Top-level code must not call a function from a later file while loading; calls at runtime are fine. Inline `onclick` handlers call global functions.
- **Storage engine** (`core.js`): `getState()` / `getLibrary()` return a copy of the in-memory data and stay synchronous; `saveState()` / `saveLibrary()` update memory and write to IndexedDB in the background. `storageReady` is a promise that resolves with the mode: `idb`; `ls` (IndexedDB missing on a device that never used it, so `localStorage` as before); or `unavailable` (IndexedDB broken on a device that already used it: saving is refused with a message rather than writing to an empty `localStorage` and later overwriting the real diary). Start-up rendering and the online-sync handler wait for `storageReady`. Writes made before it resolves are queued.
- **Storage keys** in `localStorage`: `morsel_barcode_cache` (200 entries, 90 days), `morsel_deleted_log_ids`, `morsel_supabase`, `morsel_sync_ok`, `morsel_last_synced_at`, `morsel_gemini_key`, `morsel_gemini_skip`, `morsel_ai_proxy`, `morsel_theme`, `morsel_migrated`, `morsel_store`. IndexedDB: `state` (`goals`, `days`, `plans`) and `foods`.
- **AI** (`ai.js`): `getAITransport()` returns the proxy (`<supabase url>/functions/v1/morsel-gemini`, anon key as `Authorization` and `apikey`) when `morsel_ai_proxy` is on and Sync is set up; otherwise the device key; otherwise nothing. `callGemini(input, {temperature})` takes a prompt string or Gemini `parts` (text plus `inline_data` images), always asks for JSON, and walks `GEMINI_MODEL_CANDIDATES`, moving on only after a 404. Turning the proxy on deletes the device key.
- **Proxy** (`supabase/functions/morsel-gemini/index.ts`): accepts `{model, contents, generationConfig}`, checks the model name, size (8 MB) and optional `MORSEL_ALLOWED_ORIGIN`, forwards only `contents` and `generationConfig` with the `MORSEL_GEMINI_API_KEY` secret in the `x-goog-api-key` header, and passes Google's status through. It is written without type annotations so the Node tests can run it.
- **Label reading** (`scan-form.js`): the photo is shrunk to at most 1,600 px JPEG, sent with `LABEL_PROMPT` at temperature 0, and checked by `parseLabelResult()`: per-100 g column preferred, kJ to kcal, salt to sodium (× 400), kcal estimated from macros when missing, and values flagged when over 105 g of macros or 950 kcal per 100 g. A newer photo cancels an older read. Without AI, the photo is only a reference for manual entry.
- **Unchanged rules:** portion maths `calories = caloriesPerReference × (myServing / referenceSize) × portions` in `scalePortions(prefix)`; direct entries without a reference size are never saved to the library; sheets via `openSheet('sh-x')` / `closeSheet('sh-x')` with an `sc-x` scrim; `showConfirmModal`, never `confirm()`; outside data goes through `esc()` (which escapes quotes) before `innerHTML`; macros from the AI planner are recomputed locally.
- **Service worker:** `index.html`, `js/` and `css/` are network-first (scripts revalidated) with a cache fallback; icons, manifest, fonts and ZXing are cache-first; all are precached on install; API calls are never cached. `tests/static_check.py` fails if a script is missing from the precache list, so add new files to `APP_FILES` in `sw.js`.

## Changes in version 3 (7 Dec 2026)

- **Label reading:** "Read label" fills name, reference size, unit, calories, macros, fiber and sodium from a photo, then asks you to check the values.
- **AI proxy:** new Settings → AI section (own key or proxy, Save, Test). The meal planner uses whichever is set up.
- **IndexedDB:** the diary is no longer limited by `localStorage`. Tested with a 7.4 MB diary, which the previous version refused as "storage full".
- **Split files:** `index.html` went from 6,458 lines to 848, with 1,008 lines of CSS, 13 app scripts of 131 to 646 lines, `boot.js` and `config.js`. A script checked that every line of code landed in exactly one file.
- **Tests in the project:** `tests/run_all.sh` runs eight suites.
- **Version 2 (earlier the same day):** rename, flat icon and manifest, setup SQL no longer drops tables, full backups, quote-safe `esc()`, storage-full message, service worker fixes, ZXing loaded on demand.

## Verification routine

Run `bash tests/run_all.sh` (needs Node 18+, Python 3, `pip install playwright` and `python3 -m playwright install chromium`). The 11 Dec run passed every suite:

| Suite | Result |
| --- | --- |
| `static_check.py` | all passed |
| `barcode.test.mjs` | 24/24 |
| `proxy.test.mjs` | 15/15 |
| `e2e_core.py` | 31/31 |
| `e2e_storage_ai.py` | 32/32 |
| `e2e_barcode.py` | 5/5 |
| `e2e_shared_project.py` | 14/14 |
| `e2e_sync_paging.py` | 5/5 |

For any UI change, also look at `tests/screenshots/` in light and dark. Browser tests that fake an API must use `service_workers='block'`, because Playwright cannot intercept requests that go through a service worker. Test barcodes need a valid check digit. For large edits, use exact-string replacements with assertions and keep the last delivered folder as the restore point.

## Known limits and open items

**Not confirmed on the real thing**

- Label reading and the proxy against real Gemini and a real Supabase project (tested with fake responses only). Real label accuracy depends on photo quality.
- Live Open Food Facts, USDA (`DEMO_KEY`, about 30 requests per hour) and UPCitemdb.
- IndexedDB migration, offline loading and the new icon on the iPhone home-screen app.
- Gemini model names change; update `GEMINI_MODEL_CANDIDATES` in `js/ai.js` if every model fails.

**Next steps, in priority order**

1. **Sign-in for sync and the proxy.** The setup SQL still grants `anon` full access to every row, and anyone with the anon key can use the proxy. Add Supabase Auth with a `user_id` column and `auth.uid() = user_id` policies, and set the proxy to require a signed-in user.
2. **Make "Clear all data" honest.** It clears only the diary, not the library or settings, and writes no tombstones, so with sync on the entries come back on the next pull.
3. **Pin ZXing** with a Subresource Integrity hash, or put a copy in `js/vendor/`.
4. **Accessibility audit** (Lighthouse or axe): button labels, contrast of grey text, larger text sizes.
5. Training-day and rest-day calorie split; weight log with calorie calibration; "find nutrition by name" for name-only barcode results.
