import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getSqliteTokenRoots,
  matchesFoodSearchQuery,
  normalizeSearchText,
  parseSearchQuery,
  scoreFoodSearchRelevance,
  stemSearchToken,
} from '../../src/utils/food/foodSearchQuery.ts';

const food = (name: string, extra: Record<string, unknown> = {}) => ({
  id: `f_${name}`,
  name,
  category: 'protein',
  ...extra,
});

test('stemSearchToken normalizes plurals and US/UK spelling aliases symmetrically', () => {
  assert.equal(stemSearchToken('eggs'), stemSearchToken('egg'));
  assert.equal(stemSearchToken('whites'), stemSearchToken('white'));
  assert.equal(stemSearchToken('strawberries'), stemSearchToken('strawberry'));
  assert.equal(stemSearchToken('cookies'), stemSearchToken('cookie'));
  assert.equal(stemSearchToken('potatoes'), stemSearchToken('potato'));
  assert.equal(stemSearchToken('peaches'), stemSearchToken('peach'));
  assert.equal(stemSearchToken('chops'), stemSearchToken('chop'));
  assert.equal(stemSearchToken('yoghurt'), stemSearchToken('yogurt'));
  assert.equal(stemSearchToken('omelettes'), stemSearchToken('omelet'));
  assert.equal(stemSearchToken('courgettes'), stemSearchToken('zucchini'));
  assert.equal(stemSearchToken('aubergine'), stemSearchToken('eggplant'));

  // Non-plural trailing-s words stay intact.
  assert.equal(stemSearchToken('hummus'), 'hummus');
  assert.equal(stemSearchToken('asparagus'), 'asparagus');
  assert.equal(stemSearchToken('bass'), 'bass');
  assert.equal(stemSearchToken('swiss'), 'swiss');
});

test('getSqliteTokenRoots exposes safe LIKE stems for singular/plural and alias queries', () => {
  assert.ok(getSqliteTokenRoots('strawberry').includes('strawberr'));
  assert.ok(getSqliteTokenRoots('strawberries').includes('strawberr'));
  assert.ok(getSqliteTokenRoots('eggs').includes('egg'));
  assert.ok(getSqliteTokenRoots('yoghurt').includes('yogurt'));
  assert.ok(getSqliteTokenRoots('omelette').includes('omelet'));
});

test('matchesFoodSearchQuery matches inverted USDA names, ratios, plurals, aliases, and compounds', () => {
  assert.equal(
    matchesFoodSearchQuery(
      'ground beef',
      food('Beef, ground, 80% lean meat / 20% fat, raw')
    ),
    true
  );
  assert.equal(
    matchesFoodSearchQuery(
      '93/7 ground beef',
      food('Beef, ground, 93% lean meat / 7% fat, raw')
    ),
    true
  );
  assert.equal(
    matchesFoodSearchQuery(
      'hard-boiled egg',
      food('Egg, whole, cooked, hard-boiled')
    ),
    true
  );
  assert.equal(
    matchesFoodSearchQuery('egg whites', food('Egg, white, raw, fresh')),
    true
  );
  assert.equal(
    matchesFoodSearchQuery('strawberry', food('Strawberries, raw')),
    true
  );
  assert.equal(
    matchesFoodSearchQuery(
      'low fat greek yogurt',
      food('Yogurt, Greek, plain, lowfat')
    ),
    true
  );
  assert.equal(
    matchesFoodSearchQuery(
      'lowfat cottage cheese',
      food('Cheese, cottage, low fat')
    ),
    true
  );
  assert.equal(
    matchesFoodSearchQuery(
      'non fat greek yogurt',
      food('Yogurt, Greek, plain, nonfat')
    ),
    true
  );
  assert.equal(
    matchesFoodSearchQuery('oat meal', food('Oatmeal, multigrain')),
    true
  );
  assert.equal(
    matchesFoodSearchQuery('yoghurt', food('Yogurt, plain, low fat')),
    true
  );
  assert.equal(
    matchesFoodSearchQuery('omelette', food('Egg, whole, cooked, omelet')),
    true
  );

  // Multi-word queries must not falsely match mid-word substrings ("oat" inside "coated"/"goat").
  assert.equal(
    matchesFoodSearchQuery('oat milk', food('Chocolate coated milk')),
    false
  );
  assert.equal(matchesFoodSearchQuery('oat milk', food('Goat milk')), false);
});

test('scoreFoodSearchRelevance ranks plain ground beef above composite ground beef dishes', () => {
  const rank = (name: string) =>
    scoreFoodSearchRelevance('ground beef', food(name));

  const exact = rank('Beef, ground');
  const leanRaw = rank('Beef, ground, 80% lean meat / 20% fat, raw');
  const grassFed = rank('Beef, grass-fed, ground, raw');
  const withEgg = rank('Beef, ground, with egg and onion');
  const stewed = rank('Stewed seasoned ground beef, Mexican style');
  const spanishRice = rank('Spanish rice with ground beef');

  assert.ok(exact > leanRaw, `${exact} should beat ${leanRaw}`);
  assert.ok(leanRaw > grassFed, `${leanRaw} should beat ${grassFed}`);
  assert.ok(grassFed > withEgg, `${grassFed} should beat ${withEgg}`);
  assert.ok(withEgg > stewed, `${withEgg} should beat ${stewed}`);
  assert.ok(stewed > spanishRice, `${stewed} should beat ${spanishRice}`);
});

test('scoreFoodSearchRelevance ranks inverted USDA staples above dishes and snacks across common queries', () => {
  const compare = (query: string, betterName: string, worseName: string) => {
    const better = scoreFoodSearchRelevance(query, food(betterName));
    const worse = scoreFoodSearchRelevance(query, food(worseName));
    assert.ok(
      better > worse,
      `For "${query}", "${betterName}" (${better}) should outrank "${worseName}" (${worse})`
    );
  };

  compare(
    'brown rice',
    'Rice, brown, long-grain, cooked',
    'Beans and brown rice'
  );
  compare(
    'brown rice',
    'Rice, brown, long-grain, raw',
    'Snacks, brown rice chips'
  );
  compare(
    'white rice',
    'Rice, white, cooked, no added fat',
    'Beans and white rice'
  );
  compare('whole milk', 'Milk, whole', 'Yogurt, plain, whole milk');
  compare(
    'whole milk',
    'Milk, whole, 3.25% milkfat, without added vitamin A and vitamin D',
    'Cheese, ricotta, whole milk'
  );
  compare(
    'cheddar cheese',
    'Cheese, cheddar',
    'Cheese sandwich, cheddar cheese, on wheat bread'
  );
  compare(
    'cottage cheese',
    'Cheese, cottage, low fat',
    'Cheese, cottage cheese, with gelatin dessert'
  );
  compare(
    'greek yogurt',
    'Yogurt, Greek, plain, nonfat',
    'Yogurt, Greek, with oats'
  );
  compare(
    'boiled egg',
    'Egg, whole, cooked, hard-boiled',
    'Eggplant, cooked, boiled, drained, without salt'
  );
  compare(
    'scrambled eggs',
    'Egg, whole, cooked, scrambled',
    'Eggs, scrambled, frozen mixture'
  );
  compare('eggs', 'Egg, whole, raw, fresh', 'Egg, yolk only, raw');
  compare('eggs', 'Egg, whole, raw, fresh', 'Eggnog');
  compare(
    'eggs',
    'Egg, whole, raw, fresh',
    'Livers, chicken, chopped, with eggs and onion'
  );
  compare(
    'sweet potato',
    'Sweet potato, raw, unprepared',
    'Sweet potato, candied'
  );
  compare('sweet potato', 'Sweet potato, raw, unprepared', 'Sweet potato tots');
  compare('salmon', 'Fish, salmon, raw', 'Salmon salad');
  compare('tuna', 'Fish, tuna, raw', 'Tuna salad sandwich wrap');
  compare('pork chop', 'Pork, chop, lean only eaten', 'Pork, chop, stuffed');
  compare(
    'olive oil',
    'Oil, olive, salad or cooking',
    'Mayonnaise, reduced fat, with olive oil'
  );
  compare('chicken', 'Chicken breast, raw', 'Chicken, meatless');
  compare('milk', 'Milk, whole', 'Milk, evaporated, whole');
});

test('scoreFoodSearchRelevance respects explicit user intent for with/baby/meatless queries', () => {
  const withOatsForPlain = scoreFoodSearchRelevance(
    'greek yogurt',
    food('Yogurt, Greek, with oats')
  );
  const withOatsExplicit = scoreFoodSearchRelevance(
    'greek yogurt with oats',
    food('Yogurt, Greek, with oats')
  );
  assert.ok(withOatsExplicit > withOatsForPlain);

  const babyExplicit = scoreFoodSearchRelevance(
    'baby yogurt',
    food('Baby Toddler yogurt, plain')
  );
  const babyImplicit = scoreFoodSearchRelevance(
    'yogurt',
    food('Baby Toddler yogurt, plain')
  );
  assert.ok(babyExplicit > 0);
  assert.ok(
    scoreFoodSearchRelevance('yogurt', food('Yogurt, plain, low fat')) >
      babyImplicit
  );
});

test('parseSearchQuery and normalizeSearchText handle blank and null input safely', () => {
  assert.equal(
    normalizeSearchText('  93/7  Beef, GROUND! '),
    '93 7 beef ground'
  );
  assert.equal(parseSearchQuery('   '), null);
  assert.equal(parseSearchQuery(null), null);
  assert.equal(matchesFoodSearchQuery('', food('Anything')), true);
  assert.equal(scoreFoodSearchRelevance('', food('Anything')), 0);
});
