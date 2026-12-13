// The arithmetic of the direction globe: docs/ui/spec/10_editors.md, section 2.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIAGONAL_DIRECTION,
  STORED_UNIT_TOLERANCE,
  UP_DIRECTION,
  aimDirection,
  defaultDirection,
  directionAngles,
  directionFromAngles,
  nearerAxisEnd,
  roundDirection,
  unitVector,
  updateBearings,
  withComponent,
} from '../src/ui/components/editors/direction.js';

const near = (actual, expected, tolerance = 1e-9) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) <= tolerance, `${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`));
};
const length = (vector) => Math.hypot(...vector);

test('direction: the defaults are the diagonal for a light and up for an axis', () => {
  near(defaultDirection('light'), [1, 1, 1].map((part) => part / Math.sqrt(3)));
  assert.deepEqual(defaultDirection('axis'), [0, 1, 0]);
  near(defaultDirection(), DIAGONAL_DIRECTION);
  // A copy: changing it leaves the constant alone.
  defaultDirection('axis')[0] = 5;
  assert.deepEqual([...UP_DIRECTION], [0, 1, 0]);
});

test('direction: a vector is scaled to unit length, and an input with no direction gives the fallback', () => {
  near(unitVector([3, 0, 4], UP_DIRECTION), [0.6, 0, 0.8]);
  near(unitVector(new Float32Array([0, 0, -2]), UP_DIRECTION), [0, 0, -1]);
  for (const bad of [[0, 0, 0], [1e-9, 0, 0], [1, 2], [1, 2, 3, 4], [Number.NaN, 0, 1], [Infinity, 0, 0], null, undefined, 'up', {}]) {
    assert.deepEqual(unitVector(bad, UP_DIRECTION), [0, 1, 0], JSON.stringify(bad));
  }
  // The fallback is copied, never handed out.
  const fallback = [0, 0, 1];
  assert.notEqual(unitVector(null, fallback), fallback);
});

test('direction: scaling twice changes nothing, and a stored vector that is nearly of unit length is kept', () => {
  const once = unitVector([0.3, 0.65, -0.7], UP_DIRECTION);
  assert.deepEqual(unitVector(once, UP_DIRECTION), once);
  const stored = [0.577350269, 0.577350269, 0.577350269];
  assert.deepEqual(unitVector(stored, UP_DIRECTION, STORED_UNIT_TOLERANCE), stored);
  assert.notDeepEqual(unitVector(stored, UP_DIRECTION), stored);
  assert.ok(Math.abs(length(unitVector(stored, UP_DIRECTION)) - 1) < 1e-15);
});

test('direction: azimuth runs from +Z toward +X and elevation toward +Y', () => {
  near(directionFromAngles(0, 0), [0, 0, 1]);
  near(directionFromAngles(90, 0), [1, 0, 0]);
  near(directionFromAngles(-90, 0), [-1, 0, 0]);
  near(directionFromAngles(0, 90), [0, 1, 0]);
  near(directionFromAngles(180, 0), [0, 0, -1]);
  const a = (-113.243 * Math.PI) / 180;
  const e = (4.893 * Math.PI) / 180;
  near(directionFromAngles(-113.243, 4.893), [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]);
  for (const [azimuth, elevation] of [[0, 0], [39, 17.5], [-113.243, 4.893], [135, 30], [-179, -89], [90, 45]]) {
    const angles = directionAngles(directionFromAngles(azimuth, elevation));
    assert.ok(Math.abs(angles.azimuth - azimuth) < 1e-9 && Math.abs(angles.elevation - elevation) < 1e-9, `${azimuth}, ${elevation}`);
  }
});

test('direction: at a pole the vector is exact and the azimuth is the one given', () => {
  assert.deepEqual(directionFromAngles(-113.243, 90), [0, 1, 0]);
  assert.deepEqual(directionFromAngles(27, -90), [0, -1, 0]);
  assert.deepEqual(directionAngles([0, 1, 0], -113.243), { azimuth: -113.243, elevation: 90 });
  assert.deepEqual(directionAngles([0, -1, 0], 12), { azimuth: 12, elevation: -90 });
  assert.equal(directionAngles([0, 1, 0]).azimuth, 0);
});

test('direction: a component keeps the bearing of the other two, and the last bearing at a pole', () => {
  const diagonal = [...DIAGONAL_DIRECTION];
  const bearings = updateBearings(diagonal, [[1, 0], [1, 0], [1, 0]]);
  near(bearings[2], [Math.SQRT1_2, Math.SQRT1_2]);
  const pole = withComponent(diagonal, 2, -1, bearings[2]);
  near(pole, [0, 0, -1]);
  // At the pole the bearing of x and y is undefined: the one from before stays.
  updateBearings(pole, bearings);
  near(bearings[2], [Math.SQRT1_2, Math.SQRT1_2]);
  near(withComponent(pole, 2, 0, bearings[2]), [Math.SQRT1_2, Math.SQRT1_2, 0]);
  near(withComponent(pole, 2, 1, bearings[2]), [0, 0, 1]);
  // The components after the one that is set come in order: y, then z, then x.
  near(withComponent([1, 0, 0], 1, 0.6, [0, 1]), [0.8, 0.6, 0]);
  // A value beyond the range is limited to it.
  near(withComponent(diagonal, 0, 7, bearings[0]), [1, 0, 0]);
  for (const value of [-1, -0.3, 0, 0.42, 1]) assert.ok(Math.abs(length(withComponent(diagonal, 1, value, bearings[1])) - 1) < 1e-12);
});

test('direction: aiming gives the facing hemisphere and is limited to the disc', () => {
  near(aimDirection(0, 0), [0, 0, 1]);
  near(aimDirection(0.5, -0.5), [0.5, -0.5, Math.SQRT1_2]);
  near(aimDirection(2, 2), [Math.SQRT1_2, Math.SQRT1_2, 0]);
  near(aimDirection(-3, 0), [-1, 0, 0]);
  near(aimDirection(-0.5, 0, -1), [0.5, 0, -Math.sqrt(0.75)]);
  for (const [x, y] of [[0.1, 0.2], [0.9, -0.4], [5, -7]]) assert.ok(Math.abs(length(aimDirection(x, y)) - 1) < 1e-12);
});

test('direction: the nearer end of an axis is the one a press takes', () => {
  assert.equal(nearerAxisEnd([0.6, 0, 0.8], -0.5, 0), -1);
  assert.equal(nearerAxisEnd([0.6, 0, 0.8], 0.5, 0), 1);
  assert.equal(nearerAxisEnd([0, 1, 0], 0, -3), -1);
  // Head-on both ends are at the centre: the positive one is taken.
  assert.equal(nearerAxisEnd([0, 0, 1], 0.3, 0.3), 1);
});

test('direction: numbers are shown with three decimals and no negative zero', () => {
  assert.equal(roundDirection(0.5773502691896258), 0.577);
  assert.equal(roundDirection(-113.2430000001), -113.243);
  assert.ok(Object.is(roundDirection(-0.0001), 0));
  assert.equal(roundDirection(0.123456, 1), 0.1);
});
