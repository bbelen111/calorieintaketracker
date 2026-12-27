import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('sql.js/dist/sql-wasm.wasm?url', () => ({
  default: path.resolve(
    process.cwd(),
    'node_modules/sql.js/dist/sql-wasm.wasm'
  ),
}));

const SQLITE_PATH = path.resolve(
  process.cwd(),
  'src/constants/food/foodDatabase.sqlite'
);

let searchFoods: typeof import('./foodCatalog.ts').searchFoods;
let originalFetch: typeof fetch;

beforeAll(async () => {
  const sqliteBytes = fs.readFileSync(SQLITE_PATH);
  originalFetch = globalThis.fetch;

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      const arrayBuffer = sqliteBytes.buffer.slice(
        sqliteBytes.byteOffset,
        sqliteBytes.byteOffset + sqliteBytes.byteLength
      );
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => arrayBuffer,
      };
    })
  );

  // Import after stubbing fetch so sql.js loads the real bundled catalog.
  const catalog = await import('./foodCatalog.ts');
  searchFoods = catalog.searchFoods;
});

afterAll(() => {
  if (originalFetch) {
    vi.stubGlobal('fetch', originalFetch);
  } else {
    vi.unstubAllGlobals();
  }
});

describe('foodCatalog searchFoods against bundled SQLite catalog', () => {
  it('returns plain ground beef ahead of composite dishes for "ground beef"', async () => {
    const results = await searchFoods({ query: 'ground beef', limit: 10 });
    const names = results.map((food) => food.name);

    expect(results.length).toBeGreaterThanOrEqual(5);
    expect(names[0]).toBe('Beef, ground');
    expect(
      names.slice(1, 5).every((name) => name.startsWith('Beef, ground,'))
    ).toBe(true);
    expect(names.slice(0, 5)).not.toContain('Spanish rice with ground beef');
  });

  it('finds inverted USDA staples, ratios, plurals, spelling aliases, and compounds', async () => {
    const topName = async (query: string) => {
      const results = await searchFoods({ query, limit: 5 });
      expect(results.length, `expected results for "${query}"`).toBeGreaterThan(
        0
      );
      return results[0].name;
    };

    expect(await topName('93/7 ground beef')).toContain('Beef, ground, 93%');
    expect(await topName('80/20 ground beef')).toContain('Beef, ground, 80%');
    expect(await topName('ground turkey')).toMatch(/^Turkey, [Gg]round/);
    expect(await topName('brown rice')).toMatch(/^Rice, brown,/);
    expect(await topName('greek yogurt')).toBe('Yogurt, Greek, plain, lowfat');
    expect(await topName('low fat greek yogurt')).toBe(
      'Yogurt, Greek, plain, lowfat'
    );
    expect(await topName('non fat greek yogurt')).toBe(
      'Yogurt, Greek, plain, nonfat'
    );
    expect(await topName('whole milk')).toBe('Milk, whole');
    expect(await topName('milk')).toBe('Milk, whole');
    expect(await topName('cheddar cheese')).toBe('Cheese, cheddar');
    expect(await topName('cottage cheese')).toMatch(/^Cheese, cottage,/);
    expect(await topName('egg whites')).toMatch(/^Egg, white,/);
    expect(await topName('eggs')).toBe('Egg, whole, raw, fresh');
    expect(await topName('boiled egg')).toMatch(/^Egg, whole,.*boiled/);
    expect(await topName('scrambled eggs')).toBe(
      'Egg, whole, cooked, scrambled'
    );
    expect(await topName('pork chop')).toMatch(/^Pork, chop, lean/);
    expect(await topName('canned tuna')).toBe('Fish, tuna, canned');
    expect(await topName('sweet potato')).toBe('Sweet potato, raw, unprepared');
    expect(await topName('strawberry')).toBe('Strawberries, raw');
    expect(await topName('yoghurt')).toMatch(/^Yogurt,/);
    expect(await topName('omelette')).toBe('Egg, whole, cooked, omelet');
  });

  it('supports offset pagination, macro sorting, and single-character queries', async () => {
    const page1 = await searchFoods({
      query: 'ground beef',
      limit: 5,
      offset: 0,
    });
    const page2 = await searchFoods({
      query: 'ground beef',
      limit: 5,
      offset: 5,
    });
    expect(page1).toHaveLength(5);
    expect(page2).toHaveLength(5);
    expect(page1.map((f) => f.id)).not.toEqual(page2.map((f) => f.id));

    const byProtein = await searchFoods({
      query: 'ground beef',
      sortBy: 'protein',
      sortOrder: 'desc',
      limit: 5,
    });
    expect(byProtein).toHaveLength(5);
    expect(byProtein[0].per100g.protein).toBeGreaterThanOrEqual(
      byProtein[4].per100g.protein
    );

    const singleChar = await searchFoods({ query: 'g', limit: 5 });
    expect(singleChar).toHaveLength(5);
    expect(singleChar[0].name.toLowerCase().startsWith('g')).toBe(true);
  });
});
