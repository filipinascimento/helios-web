import test from 'node:test';
import assert from 'node:assert/strict';
import { attributeCpu } from '../scripts/performance/safari-labels/cpu-attribution.js';

test('CPU attribution separates nested methods/getters and restores inherited members', () => {
  let time = 0;
  class Subject {
    get amount() { time += 2; return 4; }
    inner() { time += 5; return 3; }
    outer() { time += 3; return this.inner() + this.amount; }
  }
  const subject = new Subject();
  const trace = attributeCpu({ subject }, { now: () => time, phase: () => 'motion' });
  assert.equal(subject.outer(), 7);
  const result = trace.finish();
  const byName = Object.fromEntries(result.totals.map(row => [row.name, row]));
  assert.equal(byName['subject.outer'].inclusiveMs, 10);
  assert.equal(byName['subject.outer'].exclusiveMs, 3);
  assert.equal(byName['subject.inner'].exclusiveMs, 5);
  assert.equal(byName['subject.get:amount'].exclusiveMs, 2);
  assert.deepEqual(result.roots, [{ at: 0, phase: 'motion', name: 'subject.outer', ms: 10 }]);
  assert.deepEqual(Object.getOwnPropertyNames(subject), []);
});

test('CPU attribution preserves own descriptors, exceptions, and promise identity', async () => {
  let time = 0;
  const failure = new Error('expected'), promise = Promise.resolve(12);
  class Subject { fail() {} pending() {} }
  const subject = new Subject();
  Object.defineProperty(subject, 'fail', { configurable: true, writable: false,
    value() { time += 4; throw failure; } });
  subject.pending = () => { time += 1; return promise; };
  const descriptors = Object.getOwnPropertyDescriptors(subject);
  const trace = attributeCpu({ subject }, { now: () => time });
  assert.throws(() => subject.fail(), error => error === failure);
  assert.equal(subject.pending(), promise);
  const result = trace.finish();
  assert.deepEqual(Object.getOwnPropertyDescriptors(subject), descriptors);
  assert.deepEqual(result.roots.map(row => row.ms), [4, 1]);
  assert.equal(await promise, 12);
});
