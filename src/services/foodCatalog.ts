import initSqlJs from 'sql.js';
import sqliteWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import foodDatabaseSqliteUrl from '../constants/food/foodDatabase.sqlite?url';
import {
  getSqliteTokenRoots,
  matchesFoodSearchQuery,
  parseSearchQuery,
  scoreFoodSearchRelevance,
} from '../utils/food/foodSearchQuery.ts';
import type { ParsedSearchQuery } from '../utils/food/foodSearchQuery.ts';
import type { FoodItem, FoodPortion, NutritionValues } from '../types/food.ts';
import type { Database, SqlRow, SqlValue } from 'sql.js';

type SqlParams = Record<string, SqlValue>;

export interface CatalogSearchOptions {
  query?: string;
  category?: string | null;
  subcategory?: string | null;
  sortBy?: string;
  sortOrder?: string;
  preferBrandMatches?: boolean;
  limit?: number;
  offset?: number;
}

const DEFAULT_LIMIT = 300;
const SORTABLE_COLUMNS: Record<string, string> = {
  name: 'name',
  calories: 'calories',
  protein: 'protein',
  carbs: 'carbs',
  fats: 'fats',
  fiber: 'fiber',
  sodium: 'sodium',
  saturatedFats: 'saturated_fats',
  sugars: 'sugars',
};

// Shared select fragment: micro nutrients are nullable (null = untracked). The
// old packed DBs lacked these columns, so legacy rows resolve to null and the
// UI renders "—" instead of misleading zeros.
const MICRO_SELECT = ', fiber, sodium, saturated_fats, sugars';

let dbPromise: Promise<Database> | null = null;
let foodsTableColumnsPromise: Promise<Set<string>> | null = null;

const escapeSqlLike = (value: unknown) =>
  String(value ?? '').replace(/[\\%_]/g, '\\$&');

const parsePortions = (rawPortions: unknown): FoodPortion[] => {
  if (!rawPortions) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawPortions as string);
    return Array.isArray(parsed) ? (parsed as FoodPortion[]) : [];
  } catch {
    return [];
  }
};

const mapFoodRow = (row: SqlRow): FoodItem => ({
  id: String(row.id ?? ''),
  name: String(row.name ?? ''),
  brand: row.brand ? String(row.brand) : null,
  category: row.category ? String(row.category) : 'uncategorized',
  subcategory: row.subcategory ? String(row.subcategory) : null,
  per100g: {
    calories: Number(row.calories ?? 0),
    protein: Number(row.protein ?? 0),
    carbs: Number(row.carbs ?? 0),
    fats: Number(row.fats ?? 0),
    fiber: row.fiber == null ? null : Number(row.fiber),
    sodium: row.sodium == null ? null : Number(row.sodium),
    saturatedFats:
      row.saturated_fats == null ? null : Number(row.saturated_fats),
    sugars: row.sugars == null ? null : Number(row.sugars),
  },
  portions: parsePortions(row.portions),
});

const runSelect = (db: Database, sql: string, params: SqlParams = {}) => {
  const statement = db.prepare(sql);
  try {
    statement.bind(params);

    const rows: SqlRow[] = [];
    while (statement.step()) {
      rows.push(statement.getAsObject());
    }

    return rows;
  } finally {
    statement.free();
  }
};

const getFoodsTableColumns = async () => {
  if (foodsTableColumnsPromise) {
    return foodsTableColumnsPromise;
  }

  foodsTableColumnsPromise = (async () => {
    const db = await getDatabase();
    const rows = runSelect(db, "PRAGMA table_info('foods')");

    return new Set(
      rows
        .map((row) => String(row.name ?? '').trim())
        .filter(Boolean)
        .map((columnName) => columnName.toLowerCase())
    );
  })().catch((error) => {
    foodsTableColumnsPromise = null;
    throw error;
  });

  return foodsTableColumnsPromise;
};

const getDatabase = async () => {
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = (async () => {
    const SQL = await initSqlJs({
      locateFile: () => sqliteWasmUrl,
    });

    const fetchFn = globalThis.fetch?.bind(globalThis);
    if (!fetchFn) {
      throw new Error('Fetch API unavailable for loading food database.');
    }

    const sqliteResponse = await fetchFn(foodDatabaseSqliteUrl);
    if (!sqliteResponse.ok) {
      throw new Error(
        `Failed to load food database (${sqliteResponse.status})`
      );
    }

    const databaseBuffer = await sqliteResponse.arrayBuffer();
    return new SQL.Database(new Uint8Array(databaseBuffer));
  })().catch((error) => {
    dbPromise = null;
    foodsTableColumnsPromise = null;
    throw error;
  });

  return dbPromise;
};

// Best-effort idle warm-up: initialises the sql.js WASM engine, fetches and
// parses the bundled SQLite catalog, and primes the `foods` table-column
// detection — everything the first real query pays for. Called from the
// orchestrator's idle warm-up hook (hooks/useFoodCatalogWarmUp.ts) so the
// first Food Search open does not stall on all of it at once. Safe to call
// repeatedly: both initialisation steps are singletons, and failures simply
// fall back to the existing lazy first-query path.
export const warmUpFoodCatalog = async () => {
  await getDatabase();
  await getFoodsTableColumns();
};

const getSortColumn = (sortBy: string) => SORTABLE_COLUMNS[sortBy] ?? 'name';
const getSortDirection = (sortOrder: unknown) =>
  String(sortOrder).toLowerCase() === 'desc' ? 'DESC' : 'ASC';

const buildSqliteQueryClause = (
  parsedQuery: ParsedSearchQuery,
  hasBrandColumn: boolean,
  params: SqlParams
) => {
  const combinedExpr = hasBrandColumn
    ? "LOWER(COALESCE(name, '') || ' ' || COALESCE(brand, '') || ' ' || COALESCE(category, '') || ' ' || COALESCE(subcategory, ''))"
    : "LOWER(COALESCE(name, '') || ' ' || COALESCE(category, '') || ' ' || COALESCE(subcategory, ''))";

  let paramIndex = 0;
  const addLikeParam = (root: string) => {
    const key = `:tok_${paramIndex}`;
    paramIndex += 1;
    params[key] = `%${escapeSqlLike(root)}%`;
    return `${combinedExpr} LIKE ${key} ESCAPE '\\'`;
  };

  const buildTokenGroup = (token: string) => {
    const roots = getSqliteTokenRoots(token);
    if (roots.length === 0) {
      return null;
    }
    const predicates = roots.map(addLikeParam);
    return predicates.length === 1
      ? predicates[0]
      : `(${predicates.join(' OR ')})`;
  };

  const unitClauses = parsedQuery.units
    .map((unit) => {
      const partClauses = unit.parts
        .map((part) => buildTokenGroup(part.token))
        .filter(Boolean);
      const partsExpr =
        partClauses.length > 1
          ? `(${partClauses.join(' AND ')})`
          : partClauses[0] || null;
      const joinedExpr = unit.joined
        ? buildTokenGroup(unit.joined.token)
        : null;

      if (partsExpr && joinedExpr) {
        return `(${partsExpr} OR ${joinedExpr})`;
      }
      return partsExpr || joinedExpr;
    })
    .filter(Boolean);

  params[':query'] = `%${escapeSqlLike(parsedQuery.normalized)}%`;
  const exactSubstringClause = `${combinedExpr} LIKE :query ESCAPE '\\'`;

  if (unitClauses.length === 0) {
    return exactSubstringClause;
  }

  return `(${exactSubstringClause} OR (${unitClauses.join(' AND ')}))`;
};

export const searchFoods = async ({
  query = '',
  category = null,
  subcategory = null,
  sortBy = 'name',
  sortOrder = 'asc',
  preferBrandMatches = false,
  limit = DEFAULT_LIMIT,
  offset = 0,
}: CatalogSearchOptions = {}): Promise<FoodItem[]> => {
  const db = await getDatabase();
  const foodsTableColumns = await getFoodsTableColumns();
  const hasBrandColumn = foodsTableColumns.has('brand');

  const parsedQuery = parseSearchQuery(query);
  const normalizedCategory = String(category ?? '').trim();
  const normalizedSubcategory = String(subcategory ?? '').trim();

  const normalizedLimit = Math.max(
    1,
    Math.min(Number(limit) || DEFAULT_LIMIT, 1000)
  );
  const normalizedOffset = Math.max(0, Math.floor(Number(offset) || 0));

  const clauses = ['1 = 1'];
  const params: SqlParams = {};

  if (parsedQuery) {
    clauses.push(buildSqliteQueryClause(parsedQuery, hasBrandColumn, params));
  }

  if (normalizedCategory) {
    clauses.push('category = :category');
    params[':category'] = normalizedCategory;
  }

  if (normalizedSubcategory) {
    clauses.push('subcategory = :subcategory');
    params[':subcategory'] = normalizedSubcategory;
  }

  const sortColumn = getSortColumn(sortBy);
  const sortDirection = getSortDirection(sortOrder);
  const selectBrandColumn = hasBrandColumn ? 'brand' : 'NULL AS brand';

  // When browsing without a search query, let SQLite sort and paginate directly.
  if (!parsedQuery) {
    params[':limit'] = normalizedLimit;
    params[':offset'] = normalizedOffset;

    const rows = runSelect(
      db,
      `
        SELECT id, name, ${selectBrandColumn}, category, subcategory, calories, protein, carbs, fats${MICRO_SELECT}, portions
        FROM foods
        WHERE ${clauses.join(' AND ')}
        ORDER BY ${sortColumn} ${sortDirection}, name ASC
        LIMIT :limit
        OFFSET :offset
      `,
      params
    );

    return rows.map(mapFoodRow);
  }

  // With a typed query, pull broad candidates from SQLite and apply the shared
  // token/stem filter + USDA-aware relevance scorer so pagination and AI lookup
  // slices always match the UI's exact ranking order. For single-character
  // keystrokes (e.g. "a" matching ~7,500 rows), cap candidates after a cheap
  // prefix/word SQL ordering so first-keystroke latency stays snappy.
  let candidateSql = `
      SELECT id, name, ${selectBrandColumn}, category, subcategory, calories, protein, carbs, fats${MICRO_SELECT}, portions
      FROM foods
      WHERE ${clauses.join(' AND ')}
    `;

  if (parsedQuery.normalized.length === 1 && sortBy === 'name') {
    const escapedSingle = escapeSqlLike(parsedQuery.normalized);
    params[':singlePrefix'] = `${escapedSingle}%`;
    params[':singleWord'] = `% ${escapedSingle}%`;
    params[':singleCap'] = Math.max(normalizedOffset + normalizedLimit, 600);
    candidateSql += `
      ORDER BY
        CASE
          WHEN LOWER(name) LIKE :singlePrefix ESCAPE '\\' THEN 0
          WHEN LOWER(name) LIKE :singleWord ESCAPE '\\' THEN 1
          ELSE 2
        END,
        LENGTH(name) ASC,
        name ASC
      LIMIT :singleCap
    `;
  }

  const candidateRows = runSelect(db, candidateSql, params);

  const matchedFoods = candidateRows
    .map(mapFoodRow)
    .filter((food) => matchesFoodSearchQuery(parsedQuery, food));

  if (sortBy === 'name') {
    const scored = matchedFoods.map((food) => ({
      food,
      score: scoreFoodSearchRelevance(parsedQuery, food, {
        preferBrandMatches,
      }),
    }));

    scored.sort((a, b) => {
      if (a.score !== b.score) {
        return b.score - a.score;
      }
      const lengthA = a.food.name.length;
      const lengthB = b.food.name.length;
      if (lengthA !== lengthB) {
        return lengthA - lengthB;
      }
      return a.food.name.localeCompare(b.food.name);
    });

    return scored
      .slice(normalizedOffset, normalizedOffset + normalizedLimit)
      .map((entry) => entry.food);
  }

  const isDesc = sortDirection === 'DESC';
  matchedFoods.sort((a, b) => {
    const aValue = Number(a?.per100g?.[sortBy as keyof NutritionValues] ?? 0);
    const bValue = Number(b?.per100g?.[sortBy as keyof NutritionValues] ?? 0);
    if (aValue !== bValue) {
      return isDesc ? bValue - aValue : aValue - bValue;
    }
    return a.name.localeCompare(b.name);
  });

  return matchedFoods.slice(
    normalizedOffset,
    normalizedOffset + normalizedLimit
  );
};

export const getFoodById = async (id: unknown): Promise<FoodItem | null> => {
  const normalizedId = String(id ?? '').trim();
  if (!normalizedId) {
    return null;
  }

  const db = await getDatabase();
  const foodsTableColumns = await getFoodsTableColumns();
  const selectBrandColumn = foodsTableColumns.has('brand')
    ? 'brand'
    : 'NULL AS brand';
  const rows = runSelect(
    db,
    `
      SELECT id, name, ${selectBrandColumn}, category, subcategory, calories, protein, carbs, fats${MICRO_SELECT}, portions
      FROM foods
      WHERE id = :id
      LIMIT 1
    `,
    { ':id': normalizedId }
  );

  if (rows.length === 0) {
    return null;
  }

  return mapFoodRow(rows[0]);
};

export const getFoodsByIds = async (
  ids: unknown[] | null = []
): Promise<FoodItem[]> => {
  const normalizedIds = Array.from(
    new Set(
      (Array.isArray(ids) ? ids : [])
        .map((id) => String(id ?? '').trim())
        .filter(Boolean)
    )
  ).slice(0, 250);

  if (normalizedIds.length === 0) {
    return [];
  }

  const db = await getDatabase();
  const foodsTableColumns = await getFoodsTableColumns();
  const selectBrandColumn = foodsTableColumns.has('brand')
    ? 'brand'
    : 'NULL AS brand';
  const placeholders = normalizedIds.map((_, index) => `:id_${index}`);
  const params = normalizedIds.reduce<SqlParams>((acc, id, index) => {
    acc[`:id_${index}`] = id;
    return acc;
  }, {});

  const rows = runSelect(
    db,
    `
      SELECT id, name, ${selectBrandColumn}, category, subcategory, calories, protein, carbs, fats${MICRO_SELECT}, portions
      FROM foods
      WHERE id IN (${placeholders.join(', ')})
    `,
    params
  );

  const rowById = new Map(rows.map((row) => [String(row.id ?? ''), row]));

  return normalizedIds
    .map((id) => rowById.get(id))
    .filter(Boolean)
    .map(mapFoodRow);
};

export const getDistinctSubcategories = async (
  category: unknown
): Promise<string[]> => {
  const normalizedCategory = String(category ?? '').trim();
  if (!normalizedCategory) {
    return [];
  }

  const db = await getDatabase();
  const rows = runSelect(
    db,
    `
      SELECT DISTINCT subcategory
      FROM foods
      WHERE category = :category
        AND subcategory IS NOT NULL
        AND subcategory != ''
      ORDER BY subcategory ASC
    `,
    { ':category': normalizedCategory }
  );

  return rows
    .map((row) => String(row.subcategory ?? '').trim())
    .filter(Boolean);
};
