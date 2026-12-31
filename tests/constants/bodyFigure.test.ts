/**
 * The body figure is copied-in artwork under MIT: these keep every muscle, and
 * the license notice it may only be shipped with.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  FIGURE_CROPS,
  HIDDEN_PARTS,
  REGION_SCENES,
  getFigureScene,
} from '../../src/constants/activity/bodyFigure/scenes.ts';
import { loadFigure } from '../../src/constants/activity/bodyFigure/loadFigure.ts';
import { BODY_REGIONS } from '../../src/constants/activity/trainingEffort.ts';
import type {
  BodyFigureView,
  BodyPartId,
} from '../../src/constants/activity/bodyFigure/types.ts';

const FOLDER = '../../src/constants/activity/bodyFigure/';
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

const FRONT: BodyPartId[] = [
  'abs',
  'adductors',
  'ankles',
  'biceps',
  'calves',
  'chest',
  'deltoids',
  'feet',
  'forearm',
  'hair',
  'hands',
  'head',
  'knees',
  'neck',
  'obliques',
  'quadriceps',
  'tibialis',
  'trapezius',
  'triceps',
];
const BACK: BodyPartId[] = [
  'adductors',
  'calves',
  'deltoids',
  'feet',
  'forearm',
  'gluteal',
  'hair',
  'hamstring',
  'hands',
  'lowerBack',
  'neck',
  'trapezius',
  'triceps',
  'upperBack',
];
const EXPECTED: Record<BodyFigureView, BodyPartId[]> = {
  maleFront: FRONT,
  maleBack: [...BACK, 'ankles', 'head'].sort() as BodyPartId[],
  femaleFront: FRONT,
  femaleBack: BACK,
};
const VIEWS = Object.keys(EXPECTED) as BodyFigureView[];

for (const view of VIEWS) {
  test(`${view} keeps its outline and every part`, async () => {
    const drawing = await loadFigure(view);
    assert.ok(drawing);
    assert.match(drawing.outline, /^m/i);
    assert.deepEqual(Object.keys(drawing.parts).sort(), EXPECTED[view]);
    for (const [part, path] of Object.entries(drawing.parts)) {
      assert.match(path, /^M/, part);
    }
  });
}

test('every body region lights muscles its crop can show, on both figures', async () => {
  assert.deepEqual(
    Object.keys(REGION_SCENES).sort(),
    BODY_REGIONS.map((region) => region.id).sort()
  );
  for (const gender of ['male', 'female'] as const) {
    for (const { id } of BODY_REGIONS) {
      const { crop, muscles } = getFigureScene(gender, id);
      const drawing = await loadFigure(crop.view);
      assert.ok(muscles.length > 0);
      for (const muscle of muscles) {
        assert.ok(drawing?.parts[muscle], `${gender} ${id}: ${muscle}`);
        assert.ok(!HIDDEN_PARTS.includes(muscle));
      }
    }
  }
});

test('a session without a region shows the figure unlit', () => {
  const scene = getFigureScene('female', undefined);
  assert.equal(scene.crop, FIGURE_CROPS.female.torsoFront);
  assert.deepEqual(scene.muscles, []);
});

test('harder sessions light up more', () => {
  const [light, moderate, vigorous] = (
    ['light', 'moderate', 'vigorous'] as const
  ).map((intensity) => getFigureScene('male', 'upper', intensity).light);
  assert.ok(light < moderate && moderate < vigorous);
});

test('the drawings ship with their license', () => {
  const license = read(`${FOLDER}LICENSE`).trim();
  assert.match(license, /^MIT License/);
  assert.match(license, /Copyright \(c\) 2022 ELABBASSI Hicham/);
  assert.ok(
    read('../../THIRD_PARTY_NOTICES.md').includes(license),
    'Run `npm run licenses:generate`'
  );
  for (const view of VIEWS) {
    assert.match(read(`${FOLDER}${view}.ts`), /MIT.*ELABBASSI Hicham/);
  }
});
