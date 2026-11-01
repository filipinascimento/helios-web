import test from 'node:test';
import assert from 'node:assert/strict';
import { labelCaptureReady, waitForStableLabels } from '../scripts/performance/label-settle.mjs';
import { parseOptions } from '../scripts/performance/core.mjs';

test('label capture rejects empty, moving and asynchronous output even when an idle flag is stale', () => {
  const ready = { labels: [{ id: 1 }], quiescent: true, pending: { reduction: 0, wake: false } };
  assert.equal(parseOptions(['--settleLabels', 'true']).settleLabels, true);
  assert.throws(() => parseOptions(['--discardOracle', 'true']), /requires/);
  assert.equal(parseOptions(['--discardOracle', 'true', '--experiment', 'discard-vertex']).discardOracle, true);
  assert.equal(labelCaptureReady(ready), true);
  for (const state of [{ ...ready, labels: [] }, { ...ready, quiescent: false },
    { ...ready, pending: { reduction: 1 } }, { ...ready, pending: { wake: true } },
    { ...ready, pending: { missingDiagnostic: undefined } }]) assert.equal(labelCaptureReady(state), false);
});

test('capture requires continuous stable output and does not accept a transient idle sample', async () => {
  let time = 0;
  const read = () => ({ labels: [{ id: time < 300 ? 1 : 2 }], quiescent: time !== 600, pending: { read: 0 } });
  const result = await waitForStableLabels(read, { now: () => time, sleep: async ms => { time += ms; }, timeoutMs: 2000 });
  assert.equal(result.waitMs, 1200);
  assert.deepEqual(result.before.labels, [{ id: 1 }]);
  assert.deepEqual(result.after.labels, [{ id: 2 }]);
});

test('unsettled capture fails instead of silently taking a potentially stale image', async () => {
  let time = 0;
  await assert.rejects(waitForStableLabels(() => ({ labels: [{ id: 1 }], quiescent: false, pending: {} }),
    { now: () => time, sleep: async ms => { time += ms; }, timeoutMs: 500 }), /did not become idle/);
});
