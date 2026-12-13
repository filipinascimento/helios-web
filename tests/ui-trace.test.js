// The geometry of a trace: docs/ui/spec/09_data_and_charts.md, section 10.5, rule 2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatReading, TRACE_BOX, tracePoints } from '../src/ui/components/charts/trace.js';

test('x runs from 1 to 119 over the samples, and y from 22 for the least value to 2 for the greatest', () => {
  assert.deepEqual(TRACE_BOX, { width: 120, height: 24 });
  assert.deepEqual(tracePoints([]), []);
  // A single sample is at the right end.
  assert.deepEqual(tracePoints([5]), [[119, 22]]);
  assert.deepEqual(tracePoints([0, 10]), [[1, 22], [119, 2]]);
  assert.deepEqual(tracePoints([10, 5, 0]), [[1, 2], [60, 12], [119, 22]]);
  // Twenty samples, evenly spaced.
  const twenty = tracePoints(Array.from({ length: 20 }, (_, index) => index));
  assert.equal(twenty.length, 20);
  assert.deepEqual([twenty[0][0], twenty.at(-1)[0]], [1, 119]);
  assert.ok(twenty.every(([x], index) => index === 0 || x > twenty[index - 1][0]));
});

test('fixed bounds place the samples and clamp what is outside them; a bound may be a function, and one that gives nothing falls back to the samples', () => {
  assert.deepEqual(tracePoints([0.5], { min: 0, max: 1 }), [[119, 12]]);
  assert.deepEqual(tracePoints([-1, 2], { min: 0, max: 1 }), [[1, 22], [119, 2]]);
  assert.deepEqual(tracePoints([2, 4], { min: () => 0, max: () => 4 }), [[1, 12], [119, 2]]);
  assert.deepEqual(tracePoints([2, 4], { min: () => null, max: 4 }), [[1, 22], [119, 2]]);
  // Samples that are all the same do not divide by nothing.
  assert.deepEqual(tracePoints([3, 3, 3]).map(([, y]) => y), [22, 22, 22]);
  // What is not a finite number is left out.
  assert.deepEqual(tracePoints([1, NaN, 3, Infinity]), [[1, 22], [119, 2]]);
});

test('a logarithmic trace plots the powers of ten evenly, and nothing below a millionth', () => {
  assert.deepEqual(tracePoints([1, 0.1, 0.01], { scale: 'log' }), [[1, 2], [60, 12], [119, 22]]);
  assert.deepEqual(tracePoints([0.001], { scale: 'log', min: 0.000001, max: 1 }), [[119, 12]]);
  assert.deepEqual(tracePoints([0, 1], { scale: 'log' }), [[1, 22], [119, 2]]);
  assert.deepEqual(tracePoints([1e-9, 1e-6, 1], { scale: 'log' }).map(([, y]) => y), [22, 22, 2]);
});

test('a reading has three significant digits', () => {
  assert.equal(formatReading(0.041987), '0.042');
  assert.equal(formatReading(12.3456), '12.3');
  assert.equal(formatReading(1), '1');
  assert.equal(formatReading(1234567), '1230000');
  assert.equal(formatReading(NaN), '');
});
