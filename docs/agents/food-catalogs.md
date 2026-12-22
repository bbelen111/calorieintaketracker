# Local SQLite Food Catalog, Online Catalog & OpenFoodFacts

> **See also:** `docs/agents/food-search.md`, `docs/agents/ai-parsing.md`, `docs/agents/storage-and-schemas.md`

## Local Food Catalog (SQLite)

Food search now reads from `src/constants/food/foodDatabase.sqlite` through `src/services/foodCatalog.js` using `sql.js`.

**Runtime service surface (`services/foodCatalog.js`):**
- `searchFoods({ query, category, subcategory, sortBy, sortOrder, limit, offset })`
- `getFoodById(id)`
- `getFoodsByIds(ids)`
- `getDistinctSubcategories(category)`
- `warmUpFoodCatalog()` — initialises the sql.js WASM engine + fetches/parses the bundled SQLite DB + primes the `foods` table-column detection (best-effort, singleton-backed; failures fall back to the lazy first-query path). Called from `hooks/useFoodCatalogWarmUp.js` during idle time after hydration so the first Food Search open does not pay all of it at once. The import in that hook must stay **dynamic** — a static import anywhere on the boot path would pull the catalog back into the eager bundle.

`searchFoods(...)`, `buildLocalFoodList(...)`, Favourites search, and `searchRecentFoods(...)` share `src/utils/food/foodSearchQuery.js` (`parseSearchQuery`, `matchesFoodSearchQuery`, `scoreFoodSearchRelevance`) so multi-word order-independent queries (`"ground beef"` → `"Beef, ground, ..."`), ratios (`"93/7 ground beef"`), singular/plural pairs (`"egg whites"` → `"Egg, white, ..."`), US/UK spelling aliases (`"yoghurt"`, `"omelette"`), and culinary compounds (`"low fat"` ↔ `"lowfat"`) match and rank consistently across SQLite, local UI filtering, and AI lookup.

**Canonical module note:**
- Use `src/constants/food/foodDatabase.js` as the only JS catalog entrypoint.
- `FOOD_DATABASE` remains an intentionally empty compatibility array inside the canonical module; do not repopulate static inline food data.
- Root-level `src/constants/foodDatabase.js` no longer exists.

**Offline cleanup pipeline:**
- `scripts/food-db/index.js` performs audit/clean/rebuild/replace. The rebuild writes the nullable micro columns (`fiber`, `sodium`, `saturated_fats`, `sugars`); legacy DBs without them are loaded defensively via `PRAGMA table_info` detection.
- `scripts/food-db/build.js` is the **from-scratch catalog builder**. It ingests the raw FDC CSV downloads under `scripts/food-db/fdc-download/` (Foundation `foundation_food` + SR Legacy `sr_legacy_food` + Survey/FNDDS `survey_fndds_food` — Survey is on by default via `CURATION.useSurvey`), assembles per-100g macros + micros + household portions in one pass, then applies the curation rules in `scripts/food-db/config/curation.js` (junk-exclusion patterns, include/exclude overrides by `fdc_id`, and cut-variant collapsing that keeps at most one raw + one cooked representative per group). Nutrient ids are dual-scheme: SR/Foundation `food_nutrient.nutrient_id` carries the internal FDC id (energy `1008`, protein `1003`, …), while Survey/FNDDS carries the nutrient NUMBER directly (`208`, `203`, …) — both are mapped (note `1002` is NITROGEN, never energy). A post-collapse display-name pass rewrites poultry/pork into friendly labels (`Chicken, broilers or fryers, breast, meat only, raw` → `Chicken breast, raw`; the raw skinless-boneless breast is the canonical "Chicken breast, raw") with a rename-collision guard. Curated recoveries live in `scripts/food-db/config/curation.js`: `includeFdcIds` force-keeps real SR staples that the ALL-CAPS brand detector drops (e.g. `Cereals, CREAM OF WHEAT, ...`), and `manualFoods` adds branded-only common foods (`Chicken breast, raw, frozen`, jasmine/basmati rice, penne) by CLONING nutrition + portions from a documented donor `fdc_id` (`curated_` ids) so numbers are never invented. Every decision is written to `reports/curation.json`; `--replace` swaps the bundled DB (backup automatically), `--write` emits `scripts/food-db/foodDatabase.curated.sqlite`, and the default is a DB-free dry-run for iterative refinement.
- `scripts/food-db/enrich-nutrients.js` joins bundled catalog `usda_<fdcId>` rows against the official FDC bulk CSVs (`food_nutrient.csv`/`nutrient.csv` from Foundation/SR Legacy, optional Branded) to backfill the micro columns; unmatched rows stay `NULL`.
- `scripts/food-db/config/taxonomy.js` contains canonical category/subcategory maps and aliases.
- NPM scripts:
  - `npm run db:food:audit`
  - `npm run db:food:clean:dry`
  - `npm run db:food:clean`
  - `npm run db:food:build` (syntax: `node scripts/food-db/build.js [--survey] [--write|--replace]`)
  - `npm run db:food:enrich` (syntax: `node scripts/food-db/enrich-nutrients.js [--dir <extract-dir>] [--replace]`)
- Local intermediate artifacts (`foodDatabase.curated.sqlite`, `foodDatabase.backup.sqlite`, `fdc-download/`) are gitignored; keep the raw downloads local for rebuilds.

The cleanup path is source-first. Do not add per-query runtime quality enforcement back into the app for catalog normalization.

---

## Online Catalog Search + OpenFoodFacts Barcode Integration

Online text search and barcode lookup are split across two proxied services for consistent error handling and centralized credentials. Online text search is backed by the curated Supabase catalog (pipeline-seeded `public.foods`), while barcode lookup stays OpenFoodFacts-backed.

**Architecture:**
- `services/foodCloud.js` — Client service for online text search (Supabase-backed curated catalog), with timeout + native base URL guard; maps canonical catalog rows to the app food shape.
- `api/foods.js` — Vercel proxy for `action=search` over the Supabase PostgREST RPC `search_foods` (read-only **anon** key; RLS grants public SELECT + the RPCs are EXECUTE-granted to anon). Responses are **lean by default** — `{ catalogFoods, page }`; the legacy FDC `foods` envelope and the `search_foods_total` count RPC are only exercised when a caller opts in via `legacy=1` (or when served through `/api/usda`) so already-shipped native builds keep working while modern clients skip the duplicate payload + extra count call. Responses carry `Cache-Control: public, s-maxage=120, stale-while-revalidate=600`. Payload builders live in `api/foodRows.js` (canonical `catalogFoods` always, synthetic FDC `foods` envelope only on the legacy path).
- `api/usda.js` — legacy alias of `api/foods.js` serving the old `/api/usda` URL so already-shipped builds keep working.
- `services/openFoodFacts.js` — Client service for barcode lookups.
- `api/openfoodfacts.js` — Vercel proxy supporting `action=barcode` (product lookup).

**Configuration:**
- Native builds: set `VITE_FOODS_API_BASE` for the online catalog search and `VITE_OPENFOODFACTS_API_BASE` for barcode lookup. Legacy `VITE_USDA_API_BASE` is still honored and `/api/usda` remains served as an alias.
- Defaults:
  - Online catalog: `https://calorieintaketracker.vercel.app/api/foods`
  - OpenFoodFacts barcode: `https://calorieintaketracker.vercel.app/api/openfoodfacts`
- Recommended Vercel env vars:
  - `SUPABASE_URL=<project url>` and `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`) — required for read-only search (RLS + anon RPC EXECUTE). The `SUPABASE_SERVICE_ROLE_KEY` is NEVER used in this deploy; it belongs to the pipeline seeder only.
  - `OPENFOODFACTS_USER_AGENT=EnergyMapCalorieTracker/1.0 (contact@example.com)`
  - Optional: `OPENFOODFACTS_API_BASE` (defaults to `https://world.openfoodfacts.org`)
  - The legacy `USDA_API_KEY` / `USDA_USER_AGENT` vars are obsolete (FDC is never called at runtime)

**Deployment shape (API-only):** the Vercel project ships **only** the `api/` functions. the 404s come from a `routes` block alone - `/api/(.*)` proxied to the function, then `/(.*)` returning `status: 404` - and because routing is evaluated **before** file serving, every non-API path 404s regardless of what the build produced. Never add `framework` / `buildCommand` / `outputDirectory` overrides: setting them (even to `null`) stopped the deployment from landing. There is no public web app (distribution is native iOS/Android only; the web target is dev-only). The native app bundles `dist/` itself through `npx cap sync`. **Never rename, move or delete the project, and never change `calorieintaketracker.vercel.app`:** that host is the baked-in default base URL behind the three `VITE_*_API_BASE` defaults as well as `/api/usda` (legacy alias for shipped builds), so the domain is a hard compatibility contract with installed apps.

**Key functions:**
```javascript
import { searchFoods as searchOnlineFoods } from './services/foodCloud';
import { searchBarcode } from './services/openFoodFacts';

const results = await searchOnlineFoods('chicken breast', { page: 1, pageSize: 20 });
const food = await searchBarcode('012345678901');
```

Search results are cached at two layers:
- **In-memory query-result cache** (`FOODS_SEARCH_CACHE_TTL_MS` = 5 min, `FOODS_SEARCH_CACHE_MAX_ENTRIES` = 64, LRU-recency-refreshed) inside `services/foodCloud.js` — dedupes identical query/page/size reads within a session (`clearFoodsSearchCache()` clears it and is used by tests).
- **Persisted cache-on-select** in `userData.cachedFoods` — only foods the user actually selects/logs survive across sessions.

**Rename scope:** the online path is branded "online database / food cloud" end-to-end: `/api/foods` (+ legacy `/api/usda` alias), `VITE_FOODS_API_BASE`, `services/foodCloud.js`, `api/foodRows.js`, and the internal RAG pipeline is now cloud-native (`FOOD_SEARCH_SOURCE.CLOUD` = `'cloud'`, `cloud_search_failed`/`cloud_search_aborted`, `try_cloud`, `cloud_*` decision/telemetry keys, `defaultSource: 'cloud'`). Two deliberate exceptions stay USDA-encoded: the persisted `usda_<fdcId>` food-id prefix (data provenance; backs stored favourites/pins) and the `'usda'` nutrient-invariant scope in `constants/nutrients/nutrients.js` (US "carb by difference" semantics — a different domain, not the search source).

**Micro nutrient mapping (fiber / sodium / saturatedFats / sugars):**
- Micros are served **pre-curated per-100g** from the catalog (pipeline `build.js` normalization + source-scoped invariants) — the client no longer derives them from FDC `foodNutrients`, so `null` = untracked is inherited verbatim.
- OpenFoodFacts reports sodium in **grams** with an explicit `sodium_unit` marker. `services/openFoodFacts.js` converts g → mg when `sodium_unit` is `g` (or missing) and honors an explicit `mg` unit; when sodium is absent it derives sodium from `salt_100g` (`salt_g × 393.4` ≈ mg). `nutriments_estimated` is never ingested.
- EU labels report net carbs with fiber separate, so fiber is never clamped against OFF carbs; US/USDA "carb by difference" rows carry the stricter `sugars + fiber <= carbs` clamp applied at catalog build time. Cloud ranking (`search_foods` RPC, migration `foods_search_v5_inverted_and_relevance_ranking`) keeps the GIN FTS scan (`foods_fts_tsv_gin_idx`) with punctuation-split tokenization (`93/7`, `hard-boiled`), US/UK spelling normalization, bidirectional culinary compounds (`low fat`/`lowfat`, `non fat`/`nonfat`, `oat meal`/`oatmeal`, `soy milk`/`soymilk`), an additive unbranded-USDA preference (`brand IS NULL` when no brand intent is present), comma-inverted primary-segment & umbrella-prefix (`Fish, salmon`, `Fish, tuna`, `Cereals, oats`) ranking tiers, and penalties on composite `"with"` dishes, baby/toddler foods, meatless/imitation rows, specialty processed states, and negated/ingredient-only phrases (`"other than"`, `"as ingredient"`). `buildOnlineFoodList` preserves this server relevance order on the default sort (`sortBy === 'name' && sortOrder === 'asc'`) whenever a query is active.
- Per-100g result objects carry nullable micro fields; `null` = untracked.

---

## Pitfalls (Verbatim Extract)

46. **Local food catalog is SQLite-first:** Query local foods via `services/foodCatalog.js`; do not reintroduce full in-memory `FOOD_DATABASE` scans as a primary path.
47. **Food data hygiene is offline-first:** Keep taxonomy/portion normalization in `scripts/food-db` pipeline and avoid adding query-time normalization layers for category/subcategory cleanup.
48. **Backup/report artifacts are generated files:** `src/constants/*.backup.sqlite` and `scripts/food-db/reports/*.json` should remain ignored and not committed.
136. **Idle warm-up cleanup & dev-server 304 guard:** `useFoodCatalogWarmUp` wraps `window.cancelIdleCallback` / `window.clearTimeout` in arrow functions so teardown never calls them with `this === idleHandle` (`TypeError: Illegal invocation`). `vite.config.js` includes dev-only `disableDev304Plugin` (`configureServer`) to prevent Chrome `net::ERR_CACHE_READ_FAILURE` on `304 Not Modified` lazy dev module requests; production builds are unaffected.

## Additional Module Notes (from File Organization)

```text
│   ├─ useFoodCatalogWarmUp.js   # Idle warm-up for the local food catalog (sql.js WASM + bundled SQLite);
│   │                            #   dynamic import only — must never enter the boot-critical bundle
│   └─ useNetworkStatus.js       # Online/offline detection
│   │  ├─ enrich-nutrients.js    # FDC bulk CSV join -> backfills fiber/sodium/saturated_fats/sugars by fdc_id
```
