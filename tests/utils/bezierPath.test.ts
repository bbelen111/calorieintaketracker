import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildBezierPaths,
  buildGapAwarePathRuns,
  GAP_DASH_PATTERN,
} from '../../src/utils/visuals/bezierPath.ts';

const pt = (x: number, y: number, extra: object = {}) => ({
  x,
  y,
  ...extra,
});

test('buildGapAwarePathRuns keeps untagged points in a single solid run', () => {
  const runs = buildGapAwarePathRuns([pt(0, 10), pt(10, 20), pt(20, 15)]);

  assert.equal(runs.length, 1);
  assert.equal(runs[0].dashArray, null);
  assert.equal(runs[0].points.length, 3);
});

test('buildGapAwarePathRuns skips null padding slots', () => {
  const runs = buildGapAwarePathRuns([null, pt(5, 10), null, pt(15, 12), null]);

  assert.equal(runs.length, 1);
  assert.equal(runs[0].points.length, 2);
});

test('short gaps merge seamlessly into the surrounding solid run', () => {
  const runs = buildGapAwarePathRuns([
    pt(0, 10), // real
    pt(10, 11, { isInterpolated: true, gapLength: 3 }),
    pt(20, 12, { isInterpolated: true, gapLength: 3 }),
    pt(30, 13), // real
  ]);

  assert.equal(runs.length, 1);
  assert.equal(runs[0].dashArray, null);
  assert.deepEqual(runs[0].points, [
    { x: 0, y: 10 },
    { x: 10, y: 11 },
    { x: 20, y: 12 },
    { x: 30, y: 13 },
  ]);
});

test('medium gaps (8-14 days) bridge with a dashed run anchored at the previous real point', () => {
  const slots = [pt(0, 10)];
  for (let i = 1; i <= 9; i += 1) {
    slots.push(pt(i * 10, 11, { isInterpolated: true, gapLength: 9 }));
  }
  slots.push(pt(100, 12));

  const runs = buildGapAwarePathRuns(slots);
  assert.equal(runs.length, 3);

  // Leading solid fragment (a lone point — safe if not drawable).
  assert.equal(runs[0].dashArray, null);
  assert.deepEqual(runs[0].points, [{ x: 0, y: 10 }]);

  // Dashed bridge starts at the anchor real point and closes on the next one.
  assert.equal(runs[1].dashArray, GAP_DASH_PATTERN);
  assert.equal(runs[1].points.length, 11); // anchor + 9 interpolated + closing real
  assert.deepEqual(runs[1].points[0], { x: 0, y: 10 });
  assert.deepEqual(runs[1].points[runs[1].points.length - 1], {
    x: 100,
    y: 12,
  });

  // Solid run resumes from the shared closing point.
  assert.equal(runs[2].dashArray, null);
  assert.deepEqual(runs[2].points, [{ x: 100, y: 12 }]);
});

test('wide gaps (>14 days) are still bridged with a dashed run', () => {
  const runs = buildGapAwarePathRuns([
    pt(0, 10),
    pt(10, 11),
    pt(20, 12, { isInterpolated: true, gapLength: 20 }),
    pt(30, 13, { isInterpolated: true, gapLength: 20 }),
    pt(40, 14),
    pt(50, 15),
  ]);

  assert.equal(runs.length, 3);
  assert.equal(runs[0].dashArray, null);
  assert.equal(runs[1].dashArray, GAP_DASH_PATTERN);
  assert.deepEqual(runs[1].points[0], { x: 10, y: 11 });
  assert.deepEqual(runs[1].points[runs[1].points.length - 1], { x: 40, y: 14 });
  assert.equal(runs[2].dashArray, null);
});

test('an explicit dashedMaxGapDays still splits gaps wider than it', () => {
  const runs = buildGapAwarePathRuns(
    [
      pt(0, 10),
      pt(10, 11),
      pt(20, 12, { isInterpolated: true, gapLength: 20 }),
      pt(30, 13, { isInterpolated: true, gapLength: 20 }),
      pt(40, 14),
      pt(50, 15),
    ],
    { dashedMaxGapDays: 14 }
  );

  assert.equal(runs.length, 2);
  runs.forEach((run) => assert.equal(run.dashArray, null));
});

test('collinear points render as a straight line, not a wobble', () => {
  const { pathData } = buildBezierPaths(
    [pt(0, 0), pt(10, 5), pt(20, 10), pt(30, 15)],
    { chartWidth: 30, chartHeight: 20 }
  );
  const controls = [
    ...pathData.matchAll(/C ([\d. -]+?) ([\d. -]+?) ([\d. -]+?) ([\d. -]+?) /g),
  ];
  assert.equal(controls.length, 3);
  controls.forEach((m) => {
    // every control point sits on y = x / 2
    assert.ok(Math.abs(Number(m[2]) - Number(m[1]) / 2) < 1e-9);
    assert.ok(Math.abs(Number(m[4]) - Number(m[3]) / 2) < 1e-9);
  });
});

test('the curve never overshoots a local extremum', () => {
  const { pathData } = buildBezierPaths([pt(0, 10), pt(10, 2), pt(20, 10)], {
    chartWidth: 20,
    chartHeight: 20,
  });
  const ys = [...pathData.matchAll(/-?\d+(?:\.\d+)? (-?\d+(?:\.\d+)?)/g)].map(
    (m) => Number(m[1])
  );
  assert.ok(Math.min(...ys) >= 2);
});

test('a trailing bridge without a closing real point is discarded', () => {
  const runs = buildGapAwarePathRuns([
    pt(0, 10),
    pt(10, 11, { isInterpolated: true, gapLength: 2 }),
  ]);

  assert.equal(runs.length, 1);
  assert.equal(runs[0].points.length, 1);
  assert.deepEqual(runs[0].points[0], { x: 0, y: 10 });
});

test('returned points expose clean geometry without interpolation tags', () => {
  const runs = buildGapAwarePathRuns([
    pt(0, 10),
    pt(10, 11, { isInterpolated: true, gapLength: 2 }),
    pt(20, 12),
  ]);

  assert.ok(runs.length >= 1);
  runs.forEach((run) =>
    run.points.forEach((point) => {
      assert.deepEqual(Object.keys(point).sort(), ['x', 'y']);
    })
  );
});

test('buildBezierPaths draws edge leaders for a lone boundary point', () => {
  const solo = [pt(40, 12)];
  const base = { chartWidth: 100, chartHeight: 50 };

  const left = buildBezierPaths(solo, { ...base, extendToEdges: 'left' });
  assert.equal(left.pathData, 'M 0 12 L 40 12');
  assert.equal(left.areaData, 'M 0 50 L 0 12 L 40 12 L 40 50 Z');

  const right = buildBezierPaths(solo, { ...base, extendToEdges: 'right' });
  assert.equal(right.pathData, 'M 40 12 L 100 12');
  assert.equal(right.areaData, 'M 40 50 L 40 12 L 100 12 L 100 50 Z');

  const both = buildBezierPaths(solo, { ...base, extendToEdges: true });
  assert.equal(both.pathData, 'M 0 12 L 40 12 L 100 12');
  assert.equal(both.areaData, 'M 0 50 L 0 12 L 40 12 L 100 12 L 100 50 Z');

  // Without edge extension a lone point still renders nothing.
  const none = buildBezierPaths(solo, base);
  assert.equal(none.pathData, '');
  assert.equal(none.areaData, '');

  // singlePointStretch keeps precedence over plain edge leaders.
  const stretched = buildBezierPaths(solo, {
    ...base,
    extendToEdges: true,
    singlePointStretch: true,
  });
  assert.equal(stretched.pathData, 'M 0 12 L 100 12');
});

test('buildBezierPaths supports directional edge extension', () => {
  const pts = [pt(10, 5), pt(90, 15)];

  const left = buildBezierPaths(pts, {
    chartWidth: 100,
    chartHeight: 50,
    extendToEdges: 'left',
  });
  assert.match(left.pathData, /^M 0 5 L 10 5/);
  assert.ok(!left.pathData.includes('L 100'));
  assert.match(left.areaData, /^M 0 50 L 0 5 L 10 5/);
  assert.match(left.areaData, /L 90 50 Z$/);

  const right = buildBezierPaths(pts, {
    chartWidth: 100,
    chartHeight: 50,
    extendToEdges: 'right',
  });
  assert.match(right.pathData, /^M 10 5 /);
  assert.match(right.pathData, /L 100 15$/);
  assert.match(right.areaData, /^M 10 50 L 10 5/);
  assert.match(right.areaData, /L 100 15 L 100 50 Z$/);

  const both = buildBezierPaths(pts, {
    chartWidth: 100,
    chartHeight: 50,
    extendToEdges: 'both',
  });
  assert.match(both.pathData, /^M 0 5 L 10 5/);
  assert.match(both.pathData, /L 100 15$/);

  // Boolean inputs keep their original behaviour.
  const legacyTrue = buildBezierPaths(pts, {
    chartWidth: 100,
    chartHeight: 50,
    extendToEdges: true,
  });
  assert.equal(legacyTrue.pathData, both.pathData);

  const none = buildBezierPaths(pts, { chartWidth: 100, chartHeight: 50 });
  assert.match(none.areaData, /L 90 50 Z$/);
});
