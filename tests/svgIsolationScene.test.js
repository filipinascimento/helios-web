import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleScene, summarizeFrames } from '../scripts/performance/safari-labels/svg-isolation-scene.js';

test('SVG isolation keeps a bounded unique cohort and identical visible/hidden workloads', () => {
  for (const count of [100, 120]) for (let time = 0; time <= 12000; time += 125) {
    const visible = sampleScene(time, count, 'combined');
    assert.deepEqual(sampleScene(time, count, 'hidden'), visible);
    assert.deepEqual(sampleScene(time, count, 'empty'), visible);
    assert.equal(visible.length, count);
    assert.equal(new Set(visible.map(e => e.id)).size, count);
    assert(visible.every(e => Number.isFinite(e.x) && Number.isFinite(e.y) && e.opacity >= 0 && e.opacity <= 1));
  }
});

test('SVG isolation actually contracts, expands, clips during zoom, and changes identities through fades', () => {
  const span = time => { const entries = sampleScene(time, 100, 'cluster'); return Math.max(...entries.map(e => e.x)) - Math.min(...entries.map(e => e.x)); };
  assert(span(6000) < span(3000) * .12);
  assert(span(9000) > span(6000) * 7);
  assert(sampleScene(10500, 100).some(e => e.x < 0 || e.x > 1280 || e.y < 0 || e.y > 720));
  const before = sampleScene(3990, 100, 'turnover')[0], after = sampleScene(4010, 100, 'turnover')[0];
  assert.notEqual(before.id, after.id);
  assert(before.opacity < .1 && after.opacity < .1);
  assert.equal(before.state, 'exiting'); assert.equal(after.state, 'entering');
  assert.deepEqual(sampleScene(100, 100, 'static'), sampleScene(7000, 100, 'static'));
});

test('SVG isolation summary counts slow intervals independently of SVG callback time', () => {
  const summary = summarizeFrames([0, 16, 32, 72, 132].map(at => ({ at, prepareMs: 1, svgMs: 2 })));
  assert.equal(summary.intervalsOver25Ms, 2);
  assert.equal(summary.intervalsOver50Ms, 1);
  assert.equal(summary.intervalMaxMs, 60);
  assert.equal(summary.svgMeanMs, 2);
});
