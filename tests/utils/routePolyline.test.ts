import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildStoredRoute,
  decodePolyline,
  encodePolyline,
} from '../../src/utils/sessions/routePolyline.ts';

test('encodes the published Google example', () => {
  const points = [
    { lat: 38.5, lng: -120.2 },
    { lat: 40.7, lng: -120.95 },
    { lat: 43.252, lng: -126.453 },
  ];
  const text = encodePolyline(points);
  assert.equal(text, '_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.deepEqual(decodePolyline(text), points);
});

test('a straight line keeps its ends, a corner stays', () => {
  const line = Array.from({ length: 200 }, (_, index) => ({
    lat: 10 + index * 1e-4,
    lng: 20,
  }));
  const corner = [...line, { lat: line.at(-1)!.lat, lng: 20.01 }];
  const route = buildStoredRoute([corner], 'gps');
  assert.equal(decodePolyline(route!.polylines[0]).length, 3);
  assert.deepEqual(route!.bounds, {
    minLat: 10,
    maxLat: line.at(-1)!.lat,
    minLng: 20,
    maxLng: 20.01,
  });
});

test('segments stay apart and bad fixes are dropped', () => {
  const route = buildStoredRoute(
    [
      [
        { lat: 1, lng: 1 },
        { lat: NaN, lng: 1 },
        { lat: 1.01, lng: 1 },
      ],
      [{ lat: 5, lng: 5 }],
      [
        { lat: 2, lng: 2 },
        { lat: 2.01, lng: 2 },
      ],
    ],
    'gps'
  );
  assert.equal(route!.polylines.length, 2);
  assert.equal(route!.bounds.maxLat, 2.01);
  assert.equal(buildStoredRoute([[{ lat: 1, lng: 1 }]], 'gps'), null);
  assert.equal(buildStoredRoute(undefined, 'gps'), null);
});

test('a long wandering route is capped', () => {
  const wander = Array.from({ length: 20000 }, (_, index) => ({
    lat: 10 + index * 2e-5 + Math.sin(index * 12.9) * 1e-3,
    lng: 20 + Math.sin(index * 78.2) * 1e-3,
  }));
  const { polylines } = buildStoredRoute([wander], 'gps')!;
  const points = decodePolyline(polylines[0]);
  assert.ok(points.length <= 1000 && points.length > 900, `${points.length}`);
});
