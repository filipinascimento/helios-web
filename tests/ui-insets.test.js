// The insets the engine is told: docs/ui/spec/07_docks_and_arrangement.md, section 10.
import assert from 'node:assert/strict';
import test from 'node:test';

import { INSET_GAP, computeInsets, normalizeInsets, sameInsets } from '../src/ui/index.js';

const box = (left, top, right, bottom) => ({ left, top, right, bottom });

test('docks-insets-01: the insets are the docks, the rows and the gap, measured against the canvas', () => {
  const surface = box(0, 0, 1300, 815);
  // Nothing open: the gap above the graph and beside the toolbar column.
  assert.deepEqual(computeInsets({ area: surface, surface }), { top: INSET_GAP, right: INSET_GAP, bottom: 0, left: 0 });
  // A 322 pixel panel at the right, with a toolbar column of 40.
  assert.deepEqual(computeInsets({ area: surface, surface, right: 322, tools: 40 }), { top: 8, right: 322 + 40 + 8, bottom: 0, left: 0 });
  // A row above of 180 and one below of 215, and a dock at each side.
  assert.deepEqual(
    computeInsets({ area: box(0, 180, 1300, 600), surface, left: 260, right: 322 }),
    { top: 188, right: 330, bottom: 215, left: 260 },
  );
  // A rail of 46 beside the canvas area, and a canvas that starts 10 to the left of the workspace.
  assert.deepEqual(
    computeInsets({ area: box(46, 0, 1300, 815), surface: box(-10, 0, 1300, 815), left: 300 }),
    { top: 8, right: 8, bottom: 0, left: 356 },
  );
});

test('docks-insets: a phone gives the height of its sheet up to the half limit, and a host adds its own room', () => {
  const surface = box(0, 0, 390, 844);
  // The canvas area ends where the sheet begins.
  assert.equal(computeInsets({ area: box(0, 0, 390, 544), surface, bottomLimit: 388 }).bottom, 300);
  assert.equal(computeInsets({ area: box(0, 0, 390, 203), surface, bottomLimit: 388 }).bottom, 388, 'a tall sheet counts as a half one');
  // A sheet beside the graph on a shallow landscape phone takes room at the right.
  assert.deepEqual(
    computeInsets({ area: box(0, 0, 450, 342), surface: box(0, 0, 750, 342), bottomLimit: 157 }),
    { top: 8, right: 308, bottom: 0, left: 0 },
  );
  // docks-external-04: what the host covers is added.
  assert.deepEqual(
    computeInsets({ area: surface, surface, left: 100, extra: { left: 200, top: 12.4, bottom: -5, right: 'x' } }),
    { top: 20, right: 8, bottom: 0, left: 300 },
  );
});

test('insets are whole pixels, never negative, and compared by value', () => {
  assert.deepEqual(normalizeInsets(null), { top: 0, right: 0, bottom: 0, left: 0 });
  assert.deepEqual(normalizeInsets({ top: 3.6, left: -4, right: NaN, bottom: '12' }), { top: 4, right: 0, bottom: 12, left: 0 });
  assert.equal(sameInsets({ top: 1, right: 2, bottom: 3, left: 4 }, { left: 4, bottom: 3, right: 2, top: 1 }), true);
  assert.equal(sameInsets({ top: 1, right: 2, bottom: 3, left: 4 }, { top: 1, right: 2, bottom: 3, left: 5 }), false);
  // A canvas that is smaller than the canvas area gives no negative room.
  assert.deepEqual(
    computeInsets({ area: box(0, 0, 1300, 815), surface: box(100, 100, 1200, 700) }),
    { top: 0, right: 0, bottom: 0, left: 0 },
  );
});
