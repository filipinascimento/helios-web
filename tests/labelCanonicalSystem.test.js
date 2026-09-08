import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LABEL_VALIDITY_FLAGS,
  MAX_LABEL_OFFSET_PX,
  computeLabelPackedPriority,
  normalizeLabelOffsetPx,
  normalizeLabelPriorityWeights,
  quantizeLabelFeatures,
  resolveLabelSlotRect,
} from '../src/labels/labelTypes.js';
import {
  CpuLabelCandidateReducer,
} from '../src/labels/CpuLabelCandidateReducer.js';
import {
  LabelCanonicalSelector,
} from '../src/labels/LabelCanonicalSelector.js';

function candidate(id, anchorX, anchorY, overrides = {}) {
  return {
    id,
    identityEpoch: 7,
    anchorX,
    anchorY,
    areaBand: 4,
    visibilityBand: 255,
    densityBand: 0,
    semanticBand: 1,
    widthPx: 24,
    heightPx: 12,
    ...overrides,
  };
}

function reverseInChunks(values) {
  if (values.length <= 1) return [...values];
  const result = [];
  const used = new Set();
  let index = values.length - 1;
  while (result.length < values.length) {
    if (!used.has(index)) {
      result.push(values[index]);
      used.add(index);
    }
    index = (index + 17) % values.length;
    if (used.has(index)) index = (index + 1) % values.length;
  }
  return result;
}

function serializeReduction(result) {
  const columns = result.canonicalCandidates;
  return {
    ids: columns.ids,
    epochs: columns.identityEpochs,
    x: Array.from(columns.anchorX),
    y: Array.from(columns.anchorY),
    priorities: Array.from(columns.packedPriorities),
    semantics: Array.from(columns.semanticBand),
  };
}

function serializeTarget(target) {
  return target.entries.map((entry) => ({
    id: entry.id,
    epoch: entry.identityEpoch,
    priority: entry.packedPriority,
    slot: entry.slot,
    offsetX: entry.offsetX,
    offsetY: entry.offsetY,
    rect: entry.rect,
  }));
}

test('label feature ranking uses quantized integer utility with ID outside the score', () => {
  const bands = quantizeLabelFeatures({
    projectedAreaPx2: 32,
    visibleFraction: 0.5,
    localDensity: 3,
    semanticPriority: 4,
  });
  assert.deepEqual(bands, {
    areaBand: 6,
    visibilityBand: 127,
    densityBand: 2,
    semanticBand: 4,
  });
  assert.equal(Number.isInteger(computeLabelPackedPriority(bands)), true);
  assert.equal(
    computeLabelPackedPriority({ ...bands, id: 1 }),
    computeLabelPackedPriority({ ...bands, id: 999 }),
  );
});

test('CPU reduction uses both normal and half-tile-shifted grids', () => {
  const reducer = new CpuLabelCandidateReducer({
    tileSizePx: 48,
    perTileLimit: 1,
    globalReservoirSize: 0,
    maxReducedCandidates: 8,
  });
  const result = reducer.reduce({
    viewport: { width: 240, height: 160 },
    candidates: [
      candidate(9, 20, 40, { semanticBand: 1 }),
      candidate(2, 40, 40, { semanticBand: 5 }),
    ],
  });

  // Both anchors share the normal grid's tile. The shifted grid separates
  // them, retaining the lower-priority spatial alternative.
  assert.deepEqual(new Set(result.canonicalCandidates.ids), new Set([2, 9]));
  assert.equal(result.canonicalCandidates.count, 2);
  assert.ok(result.reductionMetrics.duplicateMergeCount > 0);
});

test('CPU reduction keeps a bounded global priority reservoir for dense tiles', () => {
  const reducer = new CpuLabelCandidateReducer({
    tileSizePx: 64,
    perTileLimit: 1,
    globalReservoirSize: 2,
    maxReducedCandidates: 8,
  });
  const result = reducer.reduce({
    viewport: { width: 320, height: 200 },
    candidates: [
      candidate(10, 100, 100, { semanticBand: 10 }),
      candidate(11, 101, 101, { semanticBand: 9 }),
      candidate(12, 102, 102, { semanticBand: 8 }),
    ],
  });

  assert.deepEqual(new Set(result.canonicalCandidates.ids), new Set([10, 11]));
  assert.equal(result.reductionMetrics.globalReservoirCount, 2);
});

test('CPU reduction is permutation-independent and preserves the snapshot token', () => {
  const candidates = Array.from({ length: 40 }, (_, index) => candidate(
    index,
    8 + (index % 10) * 29,
    8 + Math.floor(index / 10) * 37,
    {
      semanticBand: index % 7,
      areaBand: index % 11,
      densityBand: index % 5,
    },
  ));
  const reducer = new CpuLabelCandidateReducer({
    tileSizePx: 36,
    perTileLimit: 2,
    globalReservoirSize: 7,
    maxReducedCandidates: 24,
  });
  const snapshotToken = Object.freeze({ identityEpoch: 7, requestId: 81 });
  const first = reducer.reduce({
    candidates,
    viewport: { width: 320, height: 200 },
    snapshotToken,
  });
  const permuted = reducer.reduce({
    candidates: reverseInChunks(candidates),
    viewport: { width: 320, height: 200 },
    snapshotToken,
  });

  assert.deepEqual(serializeReduction(first), serializeReduction(permuted));
  assert.equal(first.snapshotToken, snapshotToken);
  assert.equal(permuted.snapshotToken, snapshotToken);
});

test('CPU reduction enforces hard output and tile-scratch bounds on columnar input', () => {
  const count = 20_000;
  const sceneCandidates = {
    count,
    ids: new Uint32Array(count),
    anchorX: new Float32Array(count),
    anchorY: new Float32Array(count),
    semanticBand: new Uint8Array(count),
    areaBand: new Uint8Array(count),
    visibilityBand: new Uint8Array(count).fill(255),
    densityBand: new Uint8Array(count),
    widthPx: new Float32Array(count).fill(30),
    heightPx: new Float32Array(count).fill(12),
  };
  for (let index = 0; index < count; index += 1) {
    sceneCandidates.ids[index] = index;
    sceneCandidates.anchorX[index] = index % 1000;
    sceneCandidates.anchorY[index] = Math.floor(index / 1000) * 20;
    sceneCandidates.semanticBand[index] = index % 32;
    sceneCandidates.areaBand[index] = index % 16;
  }

  const result = new CpuLabelCandidateReducer({
    tileSizePx: 16,
    perTileLimit: 3,
    globalReservoirSize: 16,
    maxReducedCandidates: 64,
  }).reduce({
    sceneCandidates,
    identityEpoch: 4,
    viewport: { width: 1000, height: 400 },
  });

  assert.equal(result.canonicalCandidates.count, 64);
  assert.ok(result.reductionMetrics.normalTileCount <= 11);
  assert.ok(result.reductionMetrics.shiftedTileCount <= 11);
  assert.equal(result.reductionMetrics.capped, true);
  assert.equal(result.canonicalCandidates.ids.length, 64);
  assert.equal(result.canonicalCandidates.payloads.length, 64);
});

test('CPU reduction rejects only explicit hard invalidity and invalid projection at this stage', () => {
  const result = new CpuLabelCandidateReducer({ maxReducedCandidates: 8 }).reduce({
    viewport: { width: 200, height: 100 },
    candidates: [
      candidate(1, 20, 20),
      candidate(2, 30, 30, { validityFlags: LABEL_VALIDITY_FLAGS.HARD_INVALID }),
      candidate(3, Number.NaN, 30),
      candidate(4, 300, 30),
    ],
  });

  assert.deepEqual(result.canonicalCandidates.ids, [1]);
  assert.equal(result.reductionMetrics.hardInvalidCount, 1);
  assert.equal(result.reductionMetrics.invalidProjectionCount, 1);
  assert.equal(result.reductionMetrics.outsideViewportCount, 1);
});

test('canonical selector uses integer rank, stable ID ties, deterministic slots, and collisions', () => {
  const candidates = [
    candidate(3, 100, 100, { semanticBand: 5 }),
    candidate(1, 100, 100, { semanticBand: 5 }),
    candidate(2, 100, 100, { semanticBand: 5 }),
  ];
  const reduction = new CpuLabelCandidateReducer({
    tileSizePx: 64,
    perTileLimit: 3,
    globalReservoirSize: 3,
    maxReducedCandidates: 8,
  }).reduce({
    candidates,
    viewport: { width: 300, height: 220 },
    snapshotToken: { identityEpoch: 7, requestId: 9 },
  });
  const target = new LabelCanonicalSelector({
    maxVisible: 3,
    placementSlots: ['upper-right', 'upper-left', 'lower-right', 'lower-left', 'right', 'left'],
    collisionClearancePx: 6,
    offsetPx: 4,
  }).select(reduction);

  assert.deepEqual(target.ids, [1, 2, 3]);
  assert.deepEqual(target.slots, ['upper-right', 'upper-left', 'lower-right']);
  assert.deepEqual(Array.from(target.utilityBands), Array.from(target.packedPriorities));
  assert.equal(target.entries[0].utilityBand, target.entries[0].packedPriority);
  assert.equal(target.snapshotToken, reduction.snapshotToken);
  assert.equal(target.targetVersion, reduction.snapshotToken);
});

test('every placement slot uses one finite bounded CSS-pixel gap contract', () => {
  assert.equal(normalizeLabelOffsetPx(-4), 0);
  assert.equal(normalizeLabelOffsetPx(Number.NaN), 4);
  assert.equal(normalizeLabelOffsetPx(Number.POSITIVE_INFINITY), 4);
  assert.equal(normalizeLabelOffsetPx(10_000), MAX_LABEL_OFFSET_PX);

  const anchorX = 100;
  const anchorY = 80;
  const widthPx = 120;
  const heightPx = 20;
  const gap = MAX_LABEL_OFFSET_PX;
  const expected = {
    above: { left: anchorX - widthPx * 0.5, top: anchorY - gap - heightPx },
    below: { left: anchorX - widthPx * 0.5, top: anchorY + gap },
    'upper-right': { left: anchorX + gap, top: anchorY - gap - heightPx },
    'upper-left': { left: anchorX - gap - widthPx, top: anchorY - gap - heightPx },
    'lower-right': { left: anchorX + gap, top: anchorY + gap },
    'lower-left': { left: anchorX - gap - widthPx, top: anchorY + gap },
    right: { left: anchorX + gap, top: anchorY - heightPx * 0.5 },
    left: { left: anchorX - gap - widthPx, top: anchorY - heightPx * 0.5 },
  };
  for (const [slot, position] of Object.entries(expected)) {
    const rect = resolveLabelSlotRect({
      slot,
      anchorX,
      anchorY,
      widthPx,
      heightPx,
      offsetPx: 10_000,
    });
    assert.equal(rect.x, position.left, slot);
    assert.equal(rect.y, position.top, slot);
    assert.equal(rect.gapPx, gap, slot);
    assert.ok(Object.values(rect).every(Number.isFinite), slot);
  }
});

test('canonical target is independent of candidate order and external display histories', () => {
  const candidates = [
    candidate(8, 50, 50, { semanticBand: 3 }),
    candidate(2, 120, 50, { semanticBand: 3 }),
    candidate(5, 190, 50, { semanticBand: 3 }),
    candidate(1, 260, 50, { semanticBand: 3 }),
  ];
  const reducer = new CpuLabelCandidateReducer({
    tileSizePx: 48,
    perTileLimit: 2,
    globalReservoirSize: 4,
    maxReducedCandidates: 16,
  });
  const selector = new LabelCanonicalSelector({ maxVisible: 4 });
  const viewport = { width: 340, height: 160 };
  const historyA = { displayedIds: [8, 5], priorSlots: ['left', 'right'] };
  const historyB = { displayedIds: [1], priorSlots: ['lower-left'] };

  const targetA = selector.select(reducer.reduce({ candidates, viewport }));
  void historyA;
  const targetB = selector.select(reducer.reduce({ candidates: [...candidates].reverse(), viewport }));
  void historyB;

  assert.deepEqual(serializeTarget(targetA), serializeTarget(targetB));
});

test('bounded dual-grid reduction matches an unreduced oracle on a spatial fixture', () => {
  const candidates = [];
  for (let row = 0; row < 12; row += 1) {
    for (let column = 0; column < 20; column += 1) {
      const id = row * 20 + column;
      candidates.push(candidate(
        id,
        16 + column * 31 + (row % 2) * 7,
        14 + row * 25,
        {
          areaBand: (id * 7) % 14,
          densityBand: (id * 3) % 8,
          semanticBand: (id * 11) % 9,
        },
      ));
    }
  }
  const viewport = { width: 660, height: 330 };
  const selector = new LabelCanonicalSelector({ maxVisible: 40 });
  const oracle = selector.select({ canonicalCandidates: candidates, viewport });
  const reduction = new CpuLabelCandidateReducer({
    tileSizePx: 48,
    perTileLimit: 3,
    globalReservoirSize: 80,
    maxReducedCandidates: 160,
  }).reduce({ candidates, viewport });
  const reduced = selector.select(reduction);
  const oracleIds = new Set(oracle.ids);
  const retained = reduced.ids.filter((id) => oracleIds.has(id)).length;
  const recall = oracleIds.size ? retained / oracleIds.size : 1;
  const utility = (target) => target.entries.reduce(
    (sum, entry) => sum + Number(entry.utilityBand ?? 0),
    0,
  );
  const utilityRegret = utility(oracle) - utility(reduced);
  const screenRegions = (target) => new Set(target.entries.map((entry) => (
    `${Math.floor(entry.anchorX / 96)}:${Math.floor(entry.anchorY / 96)}`
  ))).size;

  assert.equal(reduction.canonicalCandidates.count <= 160, true);
  assert.equal(recall, 1);
  assert.equal(utilityRegret, 0);
  assert.equal(screenRegions(reduced), screenRegions(oracle));
  assert.deepEqual(reduced.ids, oracle.ids);
});

test('a sub-two-pixel tile-boundary crossing keeps canonical membership stable', () => {
  const base = [
    candidate(1, 47.5, 40, { semanticBand: 9, widthPx: 20, heightPx: 10 }),
    candidate(2, 30, 40, { semanticBand: 8, widthPx: 20, heightPx: 10 }),
    candidate(3, 70, 40, { semanticBand: 7, widthPx: 20, heightPx: 10 }),
    candidate(4, 130, 40, { semanticBand: 6, widthPx: 20, heightPx: 10 }),
  ];
  const reducer = new CpuLabelCandidateReducer({
    tileSizePx: 48,
    perTileLimit: 2,
    globalReservoirSize: 1,
    maxReducedCandidates: 8,
  });
  const selector = new LabelCanonicalSelector({ maxVisible: 4 });
  const viewport = { width: 200, height: 100 };
  const before = selector.select(reducer.reduce({ candidates: base, viewport }));
  const after = selector.select(reducer.reduce({
    candidates: base.map((entry) => (
      entry.id === 1 ? { ...entry, anchorX: entry.anchorX + 1.5 } : entry
    )),
    viewport,
  }));

  assert.deepEqual(new Set(after.ids), new Set(before.ids));
  assert.deepEqual(
    after.entries.filter((entry) => entry.id !== 1).map((entry) => entry.id),
    before.entries.filter((entry) => entry.id !== 1).map((entry) => entry.id),
  );
});

test('scene-only module boundaries fail fast on temporal inputs', () => {
  const reducer = new CpuLabelCandidateReducer();
  assert.throws(() => reducer.reduce({
    candidates: [],
    viewport: { width: 100, height: 100 },
    displayedState: new Map(),
  }), /temporal field "displayedState"/);

  const selector = new LabelCanonicalSelector();
  assert.throws(() => selector.select({
    canonicalCandidates: [],
    viewport: { width: 100, height: 100 },
    history: [],
  }), /temporal field "history"/);
});


test('priority normalization reuses only owned immutable weights and honors caller mutations', () => {
  const input = { semantic: 3, area: 2, visibility: 1, density: 4 };
  const normalized = normalizeLabelPriorityWeights(input);
  assert.equal(Object.isFrozen(normalized), true);
  assert.equal(normalizeLabelPriorityWeights(normalized), normalized);
  const bands = { semanticBand: 5, areaBand: 6, visibilityBand: 7, densityBand: 2 };
  assert.equal(computeLabelPackedPriority(bands, normalized), 26);
  input.area = 10;
  assert.equal(computeLabelPackedPriority(bands, input), 74);
  assert.equal(computeLabelPackedPriority(bands, normalized), 26);
  assert.equal(computeLabelPackedPriority({ semanticBand: 255 }, { semantic: 0x7fffffff }), 0x7fffffff);
  assert.equal(computeLabelPackedPriority({ densityBand: 255 }, { density: 0x7fffffff }), -0x80000000);
});


test('default label placement centers variable-width labels over their nodes', () => {
  for (const widthPx of [24, 64, 180]) {
    const reduction = new CpuLabelCandidateReducer().reduce({
      candidates: [candidate(1, 200, 100, { widthPx, heightPx: 20 })],
      viewport: { width: 500, height: 300 },
    });
    const target = new LabelCanonicalSelector().select(reduction);
    assert.equal(target.entries.length, 1);
    const entry = target.entries[0];
    assert.equal(entry.slot, 'above');
    assert.equal(entry.offsetX + entry.widthPx / 2, 0, 'rectangle center shares the node x coordinate');
  }
});
