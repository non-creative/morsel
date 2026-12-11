# Morsel

A calorie and macro tracker that installs as an app from the browser (PWA). It logs food by barcode, label photo or name search, keeps a personal food library, plans meals with AI, and can sync between devices through your own Supabase project. Everything is plain HTML, CSS and JavaScript, so there is no build step.

## Run it locally

```bash
cd Morsel
python3 -m http.server 8080
# open http://localhost:8080
```

The camera, the service worker and installing all need `https` or `localhost`.

## Deploy

Morsel is published with GitHub Pages from `github.com/non-creative/nutriscan` and is live at `https://nikhilkunnath.online/morsel/` (the account's custom domain; `non-creative.github.io` redirects there). Pushing to `main` publishes:

```bash
bash tests/run_all.sh && git add -A && git commit -m "Describe the change" && git push
```

Any other static host works too. Keep `index.html`, `sw.js`, `manifest.webmanifest`, `css/`, `js/` and `icons/` together; `tests/` and `supabase/` are optional and hold no secrets.

## Project layout

| Path | What it is |
| --- | --- |
| `index.html` | Markup for every screen and sheet |
| `css/app.css` | All styles; light and dark themes via CSS variables |
| `js/boot.js` | Runs before first paint: old-data migration, theme, service worker |
| `js/config.js` | Optional hard-coded Supabase details |
| `js/core.js` | Constants, storage engine (IndexedDB), state, plans, portion maths |
| `js/today.js` | Today view, diary, add-food form |
| `js/calculators.js` | Calorie and macro goals, Navy body fat |
| `js/scanner.js` | ZXing loader and camera barcode scanning |
| `js/barcode-lookup.js` | Barcode maths and the database lookup chain (no DOM except the result card) |
| `js/scan-form.js` | Photo upload, label reading with AI, scan form |
| `js/sync.js` | Supabase sync of diary entries |
| `js/ui.js` | Sheets, navigation, theme, settings, dialogs, weekly view |
| `js/library.js` | Food library and online food search |
| `js/ai.js` | Gemini access (own key or proxy), AI settings, `callGemini()` |
| `js/meal-plan.js` | Day-ahead meal planner |
| `js/library-actions.js` | Quick add, food editing, library sync |
| `js/app.js` | Edit logged entry, global listeners, start-up |
| `sw.js` | Service worker for offline use |
| `supabase/functions/morsel-gemini/` | Edge Function that keeps the Gemini key on the server |
| `tests/` | Automated checks (see below) |

The scripts are classic scripts that share one global scope and load in the order listed in `index.html`. Functions declared in a later file can be called at runtime, but not while an earlier file is still loading.

## Data and storage

- The diary, goals, meal plans and food library are kept in IndexedDB, with a copy in memory. Small settings stay in `localStorage`. Data from NutriScan, the app's old name, moves over by itself on first launch.
- **Settings → Import & export** saves a full backup (`morsel-backup-YYYY-MM-DD.json`) including the library and plans.

## AI (label reading and meal plans)

You can set it up in two ways, in **Settings → AI**:

1. **Your own key.** Paste a free key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey). It is stored on that device only.
2. **The proxy (recommended).** The key stays in your Supabase project and never reaches the device. This needs Sync set up first. Then, with the [Supabase CLI](https://supabase.com/docs/guides/cli):

   ```bash
   supabase link --project-ref <your-project-ref>
   supabase secrets set MORSEL_GEMINI_API_KEY=AIza...
   supabase secrets set MORSEL_ALLOWED_ORIGIN=https://nikhilkunnath.online   # optional: the site the app runs on
   supabase functions deploy morsel-gemini
   ```

   Then tick **Use my Supabase AI proxy** in Settings → AI, press **Save**, then **Test**. If your project uses the newer `sb_publishable_…` keys instead of the JWT anon key, deploy with `--no-verify-jwt`.

Until the app has sign-in, anyone who has your anon key can use the proxy, so set a usage limit on the Gemini key.

## Sharing a Supabase project with another app

Morsel can live in the same Supabase project as another app (it currently shares Qorvexa's). Everything Morsel creates has its own name, so nothing overlaps:

| Morsel uses | Qorvexa uses |
| --- | --- |
| Tables `morsel_logs`, `morsel_foods` | Table `gym_data` |
| Function `morsel-gemini` | (none) |
| Secrets `MORSEL_GEMINI_API_KEY`, `MORSEL_ALLOWED_ORIGIN` | (none) |

- Morsel refuses any table whose name doesn't start with `morsel_` (or `nutriscan_` from older setups), both in Settings and in the sync code, so it can never read or write another app's tables.
- The setup SQL in Settings → Sync only creates and changes `morsel_*` tables and their policies. It never drops tables.
- Both apps use the project's one anon key. Each app's tables are open to that key, so treat the key as private.
- If both apps are hosted on the same website (for example two GitHub Pages repos under one account), Morsel only manages its own service worker and only deletes its own offline caches.

## Tests

```bash
pip install playwright && python3 -m playwright install chromium   # once
bash tests/run_all.sh
```

| Suite | Checks |
| --- | --- |
| `static_check.py` | Syntax of every script, HTML structure, ids, handlers, service worker precache list |
| `barcode.test.mjs` | Barcode maths and the lookup chain against fake databases (Node only) |
| `proxy.test.mjs` | The Supabase AI proxy (Node only) |
| `e2e_core.py` | Upgrade from NutriScan data, adding food, backups, offline loading, escaping, screenshots |
| `e2e_storage_ai.py` | IndexedDB (including a diary bigger than `localStorage` allows), label reading, AI proxy |
| `e2e_barcode.py` | Barcode lookup in the browser |
| `e2e_sync_paging.py` | Sync pulls whole tables past Supabase's 1,000-row limit, without duplicates |
| `e2e_shared_project.py` | Sharing a Supabase project and a website with another app: own tables, function, service worker and caches only |

Browser tests block the internet and answer every outside service with fake responses, so they run offline and never use real API quota. Screenshots go to `tests/screenshots/`.
