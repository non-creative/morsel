// Unit tests for js/barcode-lookup.js, run in a Node sandbox with a fake
// fetch, localStorage and library. No packages needed:  node tests/barcode.test.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));
const code = readFileSync(root + 'js/barcode-lookup.js', 'utf8');

function makeSandbox(routes, { online = true, library = [] } = {}) {
  const store = new Map();
  const calls = [];
  const sandbox = {
    console, setTimeout, clearTimeout, AbortController, JSON, Math, Date, Promise,
    navigator: { onLine: online },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    fetch: async (url) => {
      calls.push(url);
      for (const [match, reply] of routes) {
        if (url.includes(match)) {
          const r = typeof reply === 'function' ? reply(url) : reply;
          if (r instanceof Error) throw r;
          return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
        }
      }
      return new Response('{}', { status: 404 });
    },
    rnd: v => Math.round((+v || 0) * 100) / 100,
    findLibraryFoodByBarcode: bc => library.find(f => f.barcode === bc) || null,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { sb: sandbox, calls };
}

let passed = 0, failed = 0;
function check(name, cond, info) {
  if (cond) { passed++; console.log('PASS ' + name); }
  else { failed++; console.log('FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}

const EAN = '8718452123452';            // valid EAN-13
const UPCA = '036000291452';            // valid UPC-A
const offProduct = (codeValue, extra = {}) => ({ body: { status: 1, product: {
  code: codeValue, product_name_nl: 'Magere kwark', brands: 'Albert Heijn', nutrition_data_per: '100g',
  nutriments: { 'energy-kcal_100g': 62, proteins_100g: 10, carbohydrates_100g: 4, fat_100g: 0.2, salt_100g: 0.1 }, ...extra } } });

// ── barcode maths ──
{
  const { sb } = makeSandbox([]);
  check('valid EAN-13 accepted', sb.isLikelyRetailBarcode(EAN));
  check('bad check digit rejected', !sb.isLikelyRetailBarcode('8718452123457'));
  check('valid UPC-A accepted', sb.isLikelyRetailBarcode(UPCA));
  check('UPC-E accepted via its UPC-A expansion', sb.isLikelyRetailBarcode('04252614'));
  check('short junk rejected', !sb.isLikelyRetailBarcode('12345'));
  check('UPC-A also tried as EAN-13', JSON.stringify(sb.barcodeVariants(UPCA)) === JSON.stringify([UPCA, '0' + UPCA]));
  check('GTIN-14 multipack yields inner EAN-13', sb.barcodeVariants('1' + EAN).length === 2 && sb.isLikelyRetailBarcode(sb.barcodeVariants('1' + EAN)[1]));
  check('in-store weighed codes detected', sb.isInStoreBarcode('2123456789012') && !sb.isInStoreBarcode(EAN));
  check('leading zeros ignored when comparing', sb.sameBarcode('0' + UPCA, UPCA));
  check('storage cleaning drops invalid codes', sb.cleanBarcodeForStorage(' 8718452123452 ') === EAN && sb.cleanBarcodeForStorage('123') === '');
}

// ── lookup chain ──
{
  const { sb, calls } = makeSandbox([['nl.openfoodfacts.org/api/v2/product/' + EAN, offProduct(EAN)]]);
  const info = await sb.resolveBarcode(EAN);
  const p = info.product;
  check('Open Food Facts hit parsed', p && p.name === 'Magere kwark' && p.cal === 62 && p.prot === 10);
  check('sodium derived from salt (0.1 g -> 40 mg)', p && p.sod === 40, p && p.sod);
  check('Dutch store detected from brand', p && /Albert Heijn/.test(p.store + p.brand));
  sb.saveBarcodeProductCache(EAN, p);
  const before = calls.length;
  const again = await sb.resolveBarcode(EAN);
  check('second lookup served from cache, no network', again.product && again.product.name === 'Magere kwark' && calls.length === before);
}
{
  const { sb, calls } = makeSandbox([], { library: [{ barcode: EAN, name: 'My kwark', refsize: 100, cal: 60, prot: 11 }] });
  const info = await sb.resolveBarcode(EAN);
  check('library match wins without network', info.product.source === 'Your library' && info.product.cal === 60 && calls.length === 0);
}
{
  const { sb } = makeSandbox([['openfoodfacts.org/api/v2/product/', offProduct('5000000000000')]]);
  const info = await sb.resolveBarcode(EAN);
  check('result for a different barcode is ignored', !info.product || info.product.name !== 'Magere kwark', info.product);
}
{
  const { sb } = makeSandbox([['nl.openfoodfacts.org/api/v2/product/' + EAN, offProduct(EAN, { nutriments: { energy_100g: 418.4 } })]]);
  const p = (await sb.resolveBarcode(EAN)).product;
  check('kJ-only energy converted to kcal', p && p.cal === 100, p && p.cal);
}
{
  const { sb } = makeSandbox([['nl.openfoodfacts.org/api/v2/product/' + EAN, offProduct(EAN, { nutriments: { proteins_100g: 10, carbohydrates_100g: 10, fat_100g: 10 } })]]);
  const p = (await sb.resolveBarcode(EAN)).product;
  check('missing calories estimated from macros and flagged', p && p.cal === 170 && p.calEstimated === true, p);
}
{
  const { sb } = makeSandbox([
    ['openfoodfacts.org/api/v2/product/', offProduct(EAN, { nutriments: {} })],
    ['api.nal.usda.gov', { body: { foods: [{ gtinUpc: EAN, description: 'LOW FAT QUARK', foodNutrients: [
      { nutrientName: 'Energy', unitName: 'KCAL', value: 65 }, { nutrientName: 'Protein', unitName: 'G', value: 11 }] }] } }],
  ]);
  const p = (await sb.resolveBarcode(EAN)).product;
  check('USDA used when Open Food Facts has no nutrition', p && p.source === 'USDA FoodData Central' && p.cal === 65, p);
}
{
  const { sb } = makeSandbox([['', { status: 503 }]]);
  const info = await sb.resolveBarcode(EAN);
  check('all databases down -> "unreachable"', !info.product && info.unreachable === true, info);
}
{
  const { sb } = makeSandbox([['', new Error('network')]]);
  const info = await sb.resolveBarcode(EAN);
  check('network errors -> "unreachable"', !info.product && info.unreachable === true, info);
}
{
  const { sb, calls } = makeSandbox([], { online: false });
  const info = await sb.resolveBarcode(EAN);
  check('offline -> "offline" without network calls', info.offline === true && calls.length === 0);
}
{
  const { sb } = makeSandbox([]);
  const info = await sb.resolveBarcode(EAN);
  check('unknown barcode -> no product, not unreachable', !info.product && !info.unreachable, info);
}
{
  const { sb } = makeSandbox([]);
  for (let i = 0; i < 230; i++) sb.saveBarcodeProductCache(String(i).padStart(13, '0'), { name: 'p' + i, cal: 1 });
  const size = Object.keys(JSON.parse(sb.localStorage.getItem('morsel_barcode_cache'))).length;
  check('barcode cache capped at 200 entries', size <= 200, size);
}

console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
