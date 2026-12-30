import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildChartRuns,
  chartPointRadius,
  isClearOfTags,
  placePlanTag,
  raiseScaleTop,
  selectionCardRoom,
} from '../../src/utils/visuals/chartLine.ts';

const BOX = { width: 100, height: 50 };
const at = (...xs: number[]) => xs.map((x) => ({ x, y: 10 }));

test('only the outer runs reach for the edges of the plot', () => {
  const gap = { y: 10, isInterpolated: true, gapLength: 9 };
  const points = [...at(20, 30), { x: 50, ...gap }, ...at(70, 80)];
  const runs = buildChartRuns(points, BOX);
  assert.deepEqual(
    runs.map(({ dashArray }) => dashArray !== null),
    [false, true, false]
  );
  assert.match(runs[0].pathData, /^M 0 10/);
  assert.match(runs[1].pathData, /^M 30 10/);
  assert.match(runs[2].pathData, /L 100 10$/);

  const [inner] = buildChartRuns(at(20, 30), { ...BOX, toEdges: false });
  assert.match(inner.pathData, /^M 20 10/);
  assert.match(inner.pathData, /30 10$/);
});

test('one reading is a flat line only where the line runs to the edges', () => {
  assert.equal(buildChartRuns(at(40), BOX)[0].pathData, 'M 0 10 L 100 10');
  assert.equal(
    buildChartRuns(at(40), { ...BOX, toEdges: false })[0].pathData,
    ''
  );
});

test('rings shrink with their spacing and go before they touch', () => {
  assert.equal(chartPointRadius(at(0, 47, 94)), 6);
  assert.equal(chartPointRadius(at(0, 11, 22)), 4);
  assert.equal(chartPointRadius(at(0, 8, 16)), 3);
  assert.equal(chartPointRadius(at(0, 5, 10)), 0);
  assert.equal(chartPointRadius(at(5)), 4);
});

test('axis tags keep apart and hide the numbers under them', () => {
  assert.equal(placePlanTag(200, 100), 200);
  assert.equal(placePlanTag(105, 100), 132);
  assert.equal(placePlanTag(95, 100), 68);
  assert.equal(isClearOfTags(110, [100, null]), false);
  assert.equal(isClearOfTags(130, [100, undefined]), true);
});

test('the selection card gets its height, but never most of a short plot', () => {
  assert.equal(selectionCardRoom(480, {}), 96);
  assert.equal(selectionCardRoom(480, { isReadOnly: true }), 70);
  assert.equal(selectionCardRoom(480, { scale: 1.25 }), 117);
  assert.equal(selectionCardRoom(150, {}), 90);
});

test('a raised scale puts the peak below the free share and keeps its base', () => {
  const top = raiseScaleTop({ min: 70, max: 74.4, peak: 74 }, 0.2);
  assert.equal(top, 75);
  assert.equal((top - 74) / (top - 70), 0.2);
  // A scale that already has the room stays as it is.
  assert.equal(raiseScaleTop({ min: 70, max: 80, peak: 72 }, 0.2), 80);
});
