/**
 * The arithmetic of a direction in space: unit vectors, angles and aiming.
 * No DOM.
 *
 * The vector is in view space: +X is to the right, +Y is up, +Z is toward
 * the viewer. Azimuth is measured in degrees from +Z toward +X, elevation
 * toward +Y.
 *
 * Specification: docs/ui/spec/10_editors.md, section 2.
 */

/** A vector shorter than this has no direction. */
export const DIRECTION_EPSILON = 1e-6;

/**
 * How far from 1 the length of a stored direction may be and still be taken
 * as it is: a default written with nine digits is not rewritten by showing it.
 */
export const STORED_UNIT_TOLERANCE = 1e-6;

/** The default direction of a light: the diagonal toward the upper right, in front. */
export const DIAGONAL_DIRECTION = Object.freeze([1, 1, 1].map((part) => part / Math.sqrt(3)));

/** The default of a signed axis: up. */
export const UP_DIRECTION = Object.freeze([0, 1, 0]);

// Adding zero turns a negative zero into zero: a direction never holds -0.
const positiveZero = (vector) => vector.map((part) => part + 0);

const toDegrees = (radians) => (radians * 180) / Math.PI;
const toRadians = (degrees) => (degrees * Math.PI) / 180;

/**
 * Rounds for display: three decimals by default.
 * @param {number} value
 * @param {number} [decimals]
 * @returns {number}
 */
export function roundDirection(value, decimals = 3) {
  const rounded = Number(Number(value).toFixed(decimals));
  return rounded === 0 ? 0 : rounded;
}

/**
 * The default direction of a mode.
 * @param {'light' | 'axis'} [mode]
 * @returns {number[]}
 */
export function defaultDirection(mode = 'light') {
  return mode === 'axis' ? UP_DIRECTION.slice() : DIAGONAL_DIRECTION.slice();
}

/**
 * Scales a vector to unit length. An input that is not three finite numbers,
 * or is shorter than a millionth, gives a copy of the fallback.
 * @public
 * @param {unknown} vector
 * @param {readonly number[]} fallback
 * @param {number} [tolerance] - A vector whose length is this close to 1 is returned as it is, so that scaling twice changes nothing.
 * @returns {number[]} A new array.
 */
export function unitVector(vector, fallback, tolerance = 1e-12) {
  const parts = Array.isArray(vector) || ArrayBuffer.isView(vector) ? Array.from(vector, Number) : [];
  const length = Math.hypot(...parts);
  if (parts.length !== 3 || !Number.isFinite(length) || length <= DIRECTION_EPSILON) return Array.from(fallback);
  if (Math.abs(length - 1) < tolerance) return positiveZero(parts);
  return positiveZero(parts.map((part) => part / length));
}

/**
 * The azimuth and elevation of a direction, in degrees. Azimuth is undefined
 * at the poles: there the given azimuth is kept.
 * @public
 * @param {readonly number[]} vector - A unit vector.
 * @param {number} [azimuth] - The azimuth to keep at a pole.
 * @returns {{ azimuth: number, elevation: number }}
 */
export function directionAngles(vector, azimuth = 0) {
  const [x, y, z] = vector;
  const planar = Math.hypot(x, z);
  return {
    azimuth: planar > DIRECTION_EPSILON ? toDegrees(Math.atan2(x, z)) : azimuth,
    elevation: toDegrees(Math.atan2(y, planar)),
  };
}

/**
 * The direction of an azimuth and an elevation, in degrees.
 * @public
 * @param {number} azimuth
 * @param {number} elevation
 * @returns {number[]}
 */
export function directionFromAngles(azimuth, elevation) {
  const a = toRadians(azimuth);
  const e = toRadians(elevation);
  // Exactly at a pole the cosine is not exactly zero.
  const planar = Math.abs(elevation) === 90 ? 0 : Math.cos(e);
  return positiveZero([Math.sin(a) * planar, Math.sin(e), Math.cos(a) * planar]);
}

/**
 * The bearing of the two other components as seen from each axis: what a
 * component slider keeps while it changes its own component. At a pole of an
 * axis the bearing is undefined, and the previous one is kept.
 * @param {readonly number[]} vector
 * @param {number[][]} previous - Three `[a, b]` pairs; changed in place.
 * @returns {number[][]} `previous`.
 */
export function updateBearings(vector, previous) {
  for (let index = 0; index < 3; index += 1) {
    const a = vector[(index + 1) % 3];
    const b = vector[(index + 2) % 3];
    const length = Math.hypot(a, b);
    if (length > DIRECTION_EPSILON) previous[index] = [a / length, b / length];
  }
  return previous;
}

/**
 * Sets one component and scales the other two to keep unit length, keeping
 * their bearing.
 * @public
 * @param {readonly number[]} vector
 * @param {number} index - 0, 1 or 2.
 * @param {number} value - From -1 to 1.
 * @param {readonly number[]} bearing - The `[a, b]` bearing of the two other components.
 * @returns {number[]}
 */
export function withComponent(vector, index, value, bearing) {
  const limited = Math.min(1, Math.max(-1, value));
  const remainder = Math.sqrt(Math.max(0, 1 - limited * limited));
  const next = Array.from(vector);
  next[index] = limited;
  next[(index + 1) % 3] = remainder * bearing[0];
  next[(index + 2) % 3] = remainder * bearing[1];
  return positiveZero(next);
}

/**
 * The direction under a point of the globe: `x` and `y` are the offset from
 * the centre as a fraction of the radius, limited to the disc; the direction
 * is on the facing hemisphere. `sign` -1 gives the opposite direction, for
 * the negative end of an axis.
 * @public
 * @param {number} x - To the right.
 * @param {number} y - Up.
 * @param {1 | -1} [sign]
 * @returns {number[]}
 */
export function aimDirection(x, y, sign = 1) {
  const radius = Math.hypot(x, y);
  const length = Math.max(1, radius);
  const px = x / length;
  const py = y / length;
  // On and beyond the rim the direction lies in the plane of the screen.
  const pz = radius >= 1 ? 0 : Math.sqrt(Math.max(0, 1 - px * px - py * py));
  return positiveZero([sign * px, sign * py, sign * pz]);
}

/**
 * Which end of an axis is nearer to a point of the globe.
 * @param {readonly number[]} vector - The axis.
 * @param {number} x
 * @param {number} y
 * @returns {1 | -1}
 */
export function nearerAxisEnd(vector, x, y) {
  const length = Math.max(1, Math.hypot(x, y));
  const px = x / length;
  const py = y / length;
  const positive = Math.hypot(px - vector[0], py - vector[1]);
  const negative = Math.hypot(px + vector[0], py + vector[1]);
  return negative < positive ? -1 : 1;
}
