// The assignment table's pure functions (docs/ui/spec/10_editors.md, section 7)
// and the registry of channel methods (section 6, "Extending"), the latter
// against the engine: a real helios-network network, MapperCollection and MappersBehavior.
import test from 'node:test';
import assert from 'node:assert/strict';
import HeliosNetwork, { AttributeType } from 'helios-network';
import { MapperCollection } from '../src/pipeline/Mapper.js';
import { MappersBehavior } from '../src/behaviors/MappersBehavior.js';
import {
  BUILTIN_CHANNEL_METHODS, DEFAULT_CATEGORY_CAP, applicableChannelMethods, applyDraft, configFromDraft, createChannelMethods,
  draftOfConfig, engineDraftOf, isSpecialNoneCategoryLabel, listChannelMethods, nextRangeBoundary, orderCategoricalEntries,
  UIRegistry, registerBuiltinChannelMethods, registerChannelMethod, spreadOver, suggestRangeBoundary,
} from '../src/ui/index.js';

const SIX = [
  { id: 0, label: 'item 10', count: 3 },
  { id: 1, label: 'Beta', count: 9 },
  { id: 2, label: 'item 2', count: 3 },
  { id: 3, label: 'alpha', count: 1 },
  { id: 4, label: 'Gamma', count: 5 },
  { id: 5, label: 'item 1', count: 7 },
];
const labels = (list) => list.map((entry) => entry.label);

test('edit-assign-01: the four orders list six categories in the expected sequences', () => {
  assert.deepEqual(labels(orderCategoricalEntries(SIX, { sortOrder: 'frequency' })), ['Beta', 'item 1', 'Gamma', 'item 10', 'item 2', 'alpha']);
  assert.deepEqual(labels(orderCategoricalEntries(SIX, { sortOrder: 'alphabetical' })),
    [...labels(SIX)].sort((a, b) => a.localeCompare(b)));
  assert.deepEqual(labels(orderCategoricalEntries(SIX, { sortOrder: 'natural' })), ['alpha', 'Beta', 'Gamma', 'item 1', 'item 2', 'item 10']);
  assert.deepEqual(labels(orderCategoricalEntries(SIX, { sortOrder: 'manual', manualOrder: [4, 2, 0] })), ['Gamma', 'item 2', 'item 10', 'Beta', 'alpha', 'item 1']);
  assert.deepEqual(orderCategoricalEntries([], { sortOrder: 'frequency' }), []);
  // The entries are the same objects, and the input is not changed.
  const before = labels(SIX);
  assert.equal(orderCategoricalEntries(SIX)[0], SIX[1]);
  assert.deepEqual(labels(SIX), before);
  assert.equal(DEFAULT_CATEGORY_CAP, 64);
});

test('edit-assign-02: with a cap of 4 and seven categories, four rows are shown and the None category is not among them', () => {
  const seven = [...SIX, { id: 6, label: 'None', count: 100 }];
  const shown = orderCategoricalEntries(seven, { sortOrder: 'frequency', maxCategories: 4 });
  assert.equal(shown.length, 4);
  assert.ok(!labels(shown).includes('None'));
  assert.deepEqual(labels(shown), ['Beta', 'item 1', 'Gamma', 'item 10']);
});

// The three cases of helios-web/tests/mappersPanel.test.js.
test('edit-assign-02: special None labels collapse into Others when categories overflow', () => {
  const ordered = orderCategoricalEntries([
    { id: 0, label: 'None', count: 100, specialNone: true },
    { id: 1, label: 'Alpha', count: 90 },
    { id: 2, label: 'Beta', count: 80 },
  ], { sortOrder: 'frequency', maxCategories: 2 });
  assert.deepEqual(labels(ordered), ['Alpha', 'Beta']);
});

test('edit-assign-02: special None labels move to the end when no Others bucket is needed', () => {
  const ordered = orderCategoricalEntries([
    { id: 0, label: 'beta', count: 2 },
    { id: 1, label: 'None', count: 10, specialNone: true },
    { id: 2, label: 'alpha', count: 3 },
  ], { sortOrder: 'alphabetical' });
  assert.deepEqual(labels(ordered), ['alpha', 'beta', 'None']);
});

test('edit-assign-02: null category labels are treated as special None categories', () => {
  assert.equal(isSpecialNoneCategoryLabel(null), true);
  assert.equal(isSpecialNoneCategoryLabel('null'), true);
  assert.equal(isSpecialNoneCategoryLabel('None'), true);
  assert.equal(isSpecialNoneCategoryLabel('alpha'), false);
  const ordered = orderCategoricalEntries([
    { id: 0, label: 'None', rawLabel: null, count: 5, specialNone: true },
    { id: 1, label: 'Alpha', count: 4 },
  ], { sortOrder: 'frequency' });
  assert.deepEqual(labels(ordered), ['Alpha', 'None']);
  // The specification adds an empty label.
  assert.equal(isSpecialNoneCategoryLabel('  '), true);
});

test('range bounds: a suggestion is a round midpoint, a new break follows the last, numbers spread over an interval', () => {
  assert.equal(suggestRangeBoundary(0, 1), 0.5);
  assert.equal(suggestRangeBoundary(1, 1 + 1e-9), 1 + 0.5e-9);
  assert.equal(nextRangeBoundary([2], [0, 10]), 6);
  assert.equal(nextRangeBoundary([], [0, 10]), 5);
  assert.equal(nextRangeBoundary([12], [0, 10]), 13.2);
  assert.equal(nextRangeBoundary([0.5], null), 0.75);
  assert.ok(Number.isNaN(nextRangeBoundary([Number.MAX_VALUE], [0, 1])));
  assert.deepEqual(spreadOver(3, [1, 8]), [1, 4.5, 8]);
  assert.deepEqual(spreadOver(3, [1, 8], 'descending'), [8, 4.5, 1]);
  assert.deepEqual(spreadOver(1, [2, 4]), [2]);
});

// ---------------------------------------------------------------------------
// edit-channel-11: a registered method.

class Engine extends EventTarget {
  constructor(network) {
    super();
    this.network = network;
    const changed = (change) => this.dispatchEvent(Object.assign(new Event('mappers:changed'), { detail: change ?? {} }));
    this.nodeMapper = new MapperCollection('node', network, changed);
    this.edgeMapper = new MapperCollection('edge', network, changed);
    this.labelMapper = new MapperCollection('label', network, changed);
    const mappers = new MappersBehavior();
    mappers.attach({ helios: this, get network() { return network; }, subscribe: (target, name, handler) => target.on(name, handler), getBehavior: () => null });
    this.behavior = { mappers };
  }

  on(type, handler) {
    this.addEventListener(type, handler);
    return () => this.removeEventListener(type, handler);
  }
}

// "Quantile breaks": the bounds of a threshold config at the attribute's quartiles (given here), one shape each.
const QUANTILE_BREAKS = {
  id: 'quantile-breaks',
  label: 'Quantile breaks',
  engineType: 'threshold',
  applies: (scope, channel, attribute) => channel === 'shape' && attribute?.dimension === 1 && attribute.type === 'Float',
  toConfig: (draft) => ({
    type: 'threshold',
    attributes: draft.source.replace(/^attribute:/, ''),
    domain: draft.quantiles.map((q) => q / 4),
    range: ['circle', 'square', 'star', 'wye'].slice(0, draft.quantiles.length + 1),
    defaultValue: 'circle',
    meta: { method: 'quantile-breaks', quantiles: draft.quantiles },
  }),
  fromConfig: (config, { scope, channel }) => (config.meta?.method === 'quantile-breaks'
    ? { scope, channel, source: `attribute:${config.attributes}`, method: 'quantile-breaks', quantiles: [...config.meta.quantiles] }
    : null),
  create: ({ scope, channel, source }) => ({ scope, channel, source, method: 'quantile-breaks', quantiles: [1, 2, 3] }),
};

test('edit-channel-11: a registered method appears in "Map with" for the attributes it applies to, and round trips its config', async () => {
  const network = await HeliosNetwork.create({ directed: true });
  try {
    network.addNodes(4);
    network.defineNodeAttribute('score', AttributeType.Float, 1);
    network.defineNodeAttribute('rank', AttributeType.Integer, 1);
    network.withBufferAccess(() => {
      const view = network.getNodeAttributeBuffer('score').view;
      [0, 0.3, 0.6, 0.9].forEach((value, id) => { view[id] = value; });
    });
    const helios = new Engine(network);
    // A registry has the built-in methods once the built-ins are registered, and a workspace's registry inherits
    // them: a method registered there is offered beside them.
    const base = registerBuiltinChannelMethods(new UIRegistry());
    const own = new UIRegistry({ parent: base });
    assert.deepEqual(listChannelMethods(own.channelMethods).map((method) => [method.id, method.builtin]), BUILTIN_CHANNEL_METHODS.map((method) => [method.id, true]));
    const removeOwn = own.channelMethods.register(QUANTILE_BREAKS);
    assert.deepEqual(listChannelMethods(own.channelMethods).map((method) => method.id).at(-1), 'quantile-breaks');
    assert.equal(own.channelMethods.get('quantile-breaks').builtin, false, 'a method of a host is never stored as built-in');
    assert.equal(typeof own.channelMethods.get('quantile-breaks').create, 'function', 'the registry fills the defaults of a method');
    assert.equal(base.channelMethods.has('quantile-breaks'), false);
    assert.throws(() => own.channelMethods.register({ id: 'broken' }), TypeError);
    removeOwn();
    const methods = createChannelMethods();
    assert.deepEqual(listChannelMethods(methods).map((method) => method.id), BUILTIN_CHANNEL_METHODS.map((method) => method.id));
    const remove = registerChannelMethod(methods, QUANTILE_BREAKS);
    const float = { type: 'Float', dimension: 1 };
    const ids = (scope, channel, attribute) => applicableChannelMethods(methods, scope, channel, attribute).map((method) => method.id);
    assert.deepEqual(ids('node', 'shape', float), ['ranges', 'quantile-breaks']);
    assert.deepEqual(ids('node', 'shape', { type: 'Integer', dimension: 1 }), ['ranges']);
    assert.deepEqual(ids('node', 'size', float), ['scale', 'passthrough']);

    // The draft the method creates is written through the engine, and the engine's config reads back as the method's draft.
    const draft = await methods.get('quantile-breaks').create({ scope: 'node', channel: 'shape', source: 'attribute:score' });
    const engine = engineDraftOf(methods, helios, draft);
    assert.equal(engine.error, undefined);
    assert.deepEqual(configFromDraft(helios, engine.draft).config, QUANTILE_BREAKS.toConfig(draft));
    assert.equal(applyDraft(helios, engine.draft).applied, true);
    const live = helios.behavior.mappers.getChannelConfig('node', 'shape');
    assert.equal(live.type, 'threshold');
    assert.deepEqual(draftOfConfig(methods, { helios, scope: 'node', channel: 'shape' }, live), draft);
    // Without the method the same config reads as built-in ranges.
    assert.equal(draftOfConfig(null, { helios, scope: 'node', channel: 'shape' }, live).method, 'ranges');

    // A method registered in one workspace's collection is not seen by another's.
    const root = createChannelMethods();
    const first = createChannelMethods({ parent: root });
    const second = createChannelMethods({ parent: root });
    registerChannelMethod(first, QUANTILE_BREAKS);
    assert.deepEqual(applicableChannelMethods(first, 'node', 'shape', float).map((method) => method.id), ['ranges', 'quantile-breaks']);
    assert.deepEqual(applicableChannelMethods(second, 'node', 'shape', float).map((method) => method.id), ['ranges']);
    assert.deepEqual(listChannelMethods(first).map((method) => method.id).slice(0, 5), BUILTIN_CHANNEL_METHODS.map((method) => method.id));

    // A method cannot add an engine type, and a refused draft is not written.
    assert.throws(() => registerChannelMethod(methods, { ...QUANTILE_BREAKS, id: 'other', engineType: 'spline' }), TypeError);
    assert.throws(() => registerChannelMethod(methods, { id: 'bare', engineType: 'linear' }), TypeError);
    registerChannelMethod(methods, { ...QUANTILE_BREAKS, id: 'liar', toConfig: () => ({ type: 'linear', attributes: 'score', domain: [0, 1], range: [0, 1] }) });
    assert.deepEqual(engineDraftOf(methods, helios, { ...draft, method: 'liar' }), { error: 'method' });
    remove();
    assert.deepEqual(ids('node', 'shape', float), ['ranges', 'liar']);
  } finally {
    network.dispose();
  }
});
