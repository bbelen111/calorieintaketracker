import assert from 'node:assert/strict';
import test from 'node:test';

import { encodePolyline } from '../../src/utils/sessions/routePolyline.ts';
import {
  ELEVATION_VIEW,
  ROUTE_VIEW,
  TRACK_LANES,
  buildElevationShape,
  buildRouteShape,
  buildTrackLanes,
} from '../../src/utils/visuals/cardioScene.ts';
import type { GeoPoint, SessionRoute } from '../../src/types/sessions.ts';

const toRoute = (...stretches: GeoPoint[][]): SessionRoute => ({
  polylines: stretches.map(encodePolyline),
  bounds: { minLat: 0, maxLat: 0, minLng: 0, maxLng: 0 },
});
const readPoints = (path: string) =>
  [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [
    Number(x),
    Number(y),
  ]);

test('a route keeps its proportions, north up, inside the picture', () => {
  // At 60° north a degree of longitude is half as long as one of latitude.
  const shape = buildRouteShape(
    toRoute([
      { lat: 60, lng: 10 },
      { lat: 60.01, lng: 10 },
      { lat: 60.01, lng: 10.02 },
      { lat: 60, lng: 10.02 },
    ])
  );
  assert.ok(shape);
  const points = readPoints(shape.paths[0]);
  const [first, second, third] = points;
  assert.ok(second[1] < first[1], 'north is up');
  assert.ok(third[0] > second[0], 'east is right');
  const height = first[1] - second[1];
  const width = third[0] - second[0];
  assert.ok(Math.abs(width / height - 1) < 0.01);
  for (const [x, y] of points) {
    assert.ok(x > 0 && x < ROUTE_VIEW.width && y > 0 && y < ROUTE_VIEW.height);
  }
});

test('pauses split the route; it starts in the first stretch and ends in the last', () => {
  const shape = buildRouteShape(
    toRoute(
      [
        { lat: 1, lng: 1 },
        { lat: 1.001, lng: 1 },
      ],
      [
        { lat: 1.002, lng: 1.001 },
        { lat: 1.003, lng: 1.002 },
      ]
    )
  );
  assert.equal(shape?.paths.length, 2);
  assert.ok(shape.start[1] > shape.end[1]);
});

test('no route without two different places', () => {
  assert.equal(buildRouteShape(null), null);
  assert.equal(buildRouteShape(toRoute([{ lat: 1, lng: 1 }])), null);
  const still = { lat: 1, lng: 1 };
  assert.equal(buildRouteShape(toRoute([still, still])), null);
});

test('a straight north-south route has a size', () => {
  const shape = buildRouteShape(
    toRoute([
      { lat: 1, lng: 1 },
      { lat: 1.01, lng: 1 },
    ])
  );
  assert.ok(shape);
  assert.doesNotMatch(shape.paths[0], /NaN|Infinity/);
});

const toTelemetry = (altitudeM: (number | null)[]) => ({
  t: altitudeM.map((_, index) => index * 10),
  altitudeM,
});

test('elevation spans the card and skips missing samples', () => {
  const shape = buildElevationShape(
    toTelemetry([10, 20, null, 60, 80, 110, 70, 50, 30, 10])
  );
  assert.ok(shape);
  const points = readPoints(shape.line);
  assert.equal(points[0][0], 0);
  assert.equal(points[points.length - 1][0], ELEVATION_VIEW.width);
  const highest = Math.min(...points.map(([, y]) => y));
  assert.equal(highest, 2);
  assert.ok(shape.area.startsWith(shape.line) && shape.area.endsWith('Z'));
});

test('flat ground is drawn low, not stretched to full height', () => {
  const shape = buildElevationShape(
    toTelemetry([10, 11, 10, 12, 11, 10, 11, 12, 10, 11])
  );
  assert.ok(shape);
  const highest = Math.min(...readPoints(shape.line).map(([, y]) => y));
  assert.ok(highest > ELEVATION_VIEW.height * 0.7);
});

test('too little altitude draws nothing', () => {
  assert.equal(buildElevationShape(null), null);
  assert.equal(buildElevationShape({ t: [0, 10] }), null);
  assert.equal(buildElevationShape(toTelemetry([1, 2, 3])), null);
});

test('the longest of the last four runs the full lap, the others their share', () => {
  const lanes = buildTrackLanes([20, 40, 10, 1, 500]);
  assert.equal(lanes.length, TRACK_LANES);
  const [newest, longest, short, shortest] = lanes.map((lane) => lane.share);
  assert.equal(longest, 0.985);
  assert.ok(Math.abs(newest - longest / 2) < 0.001);
  assert.ok(Math.abs(short - longest / 4) < 0.001);
  assert.equal(shortest, 0.06);
  // A fifth session has no lane and must not shrink the others.
  assert.deepEqual(
    lanes.map((lane) => lane.opacity),
    lanes.map((lane) => lane.opacity).sort((left, right) => right - left)
  );
});

test('missing sessions leave their lanes empty', () => {
  assert.deepEqual(
    buildTrackLanes([]).map((lane) => lane.share),
    [0, 0, 0, 0]
  );
  assert.deepEqual(
    buildTrackLanes([28]).map((lane) => lane.share),
    [0.985, 0, 0, 0]
  );
});

test('a full lap ends just before its start, anticlockwise', () => {
  const [lane] = buildTrackLanes([30]);
  const [[startX, startY]] = readPoints(lane.path);
  assert.ok(Math.hypot(lane.end[0] - startX, lane.end[1] - startY) < 10);
  assert.ok(lane.end[0] < startX);
  // Half a lap is on the opposite corner.
  const [half] = buildTrackLanes([50, 98.5]);
  assert.ok(half.end[0] > startX && half.end[1] < startY - 90);
});
