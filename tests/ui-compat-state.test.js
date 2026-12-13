// The saved state of 0.12: docs/ui/spec/14_compatibility.md, section 11, and 07, section 13 (core change C6).
// The fixture is a `serializeState()` of the 0.12 app (docs/app/main.js at 489f14a: Scene with Data, Metrics on
// the left; Mappers, Layout, Legends, Inspector, Filter, Camera, Selection and Debug on the right), after the user
// floated the Camera panel, widened two panels and collapsed three.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createDefaultUIState, normalizeVisualizationPayload } from '../src/persistence/schema.js';
import { ArrangementModel, UIRegistry, registerBuiltinViews } from '../src/ui/index.js';

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/ui-state-0.12.json', import.meta.url), 'utf8'));

function builtinModel() {
  const registry = registerBuiltinViews(new UIRegistry());
  return new ArrangementModel({ panels: registry.panels });
}

test('docks-compat-01: the state object of 0.12 restores the same panels in the same docks and order, with nothing pending', () => {
  const model = builtinModel();
  assert.equal(model.restore(FIXTURE), true);
  const { state } = model;
  // The 0.12 corner docks are the side docks of their side; the order is the order of dockOrder; a free panel floats.
  // Inspector and Selection are one panel now: it stands where the first of them stood.
  assert.deepEqual(state.docks, {
    left: ['data', 'scene', 'analyze'],
    right: ['mapping', 'layout', 'legends', 'inspect', 'filters', 'workspace'],
    top: [], bottom: [], float: ['camera'], external: [],
  });
  assert.deepEqual(state.pending, []);
  // Every 0.12 panel is pinned, as no 0.12 panel closed to make room.
  for (const key of model.openKeys()) assert.equal(model.panel(key).pinned, true, key);
  // The collapsed flags.
  assert.deepEqual(model.openKeys().filter((key) => model.panel(key).collapsed).sort(), ['analyze', 'legends', 'workspace']);
  // The free position and width of the floating panel.
  assert.deepEqual([model.panel('camera').x, model.panel('camera').y, model.panel('camera').width], [612, 148, 300]);
  // A side dock has one width: that of its first panel (the Data panel had none, so its own; Mappers was 372).
  assert.deepEqual(state.sideWidths, { left: 390, right: 372 });
  // A 0.12 panel that is a tab now opens at that tab: Inspector (the first of the two that are Inspect now), Debug.
  assert.deepEqual([model.panel('inspect').tab, model.panel('inspect').y], ['inspect', 12]);
  assert.equal(model.panel('workspace').tab, 'debug');
  // The fields of 0.12 that are not the arrangement's are not written again.
  const saved = model.snapshot();
  assert.equal(['theme', 'dockOrder', 'interface'].some((name) => name in saved), false);
  // What was restored restores to itself.
  const again = builtinModel();
  again.restore(saved);
  assert.deepEqual(again.snapshot(), saved);
});

test('a 0.12 state without the panels that 0.12 ids name keeps them pending, and opens them once they are registered', () => {
  const registry = new UIRegistry();
  const model = new ArrangementModel({ panels: registry.panels });
  model.restore(FIXTURE);
  assert.deepEqual(model.openKeys(), []);
  assert.equal(model.state.pending.length, 11);
  registerBuiltinViews(registry);
  const adopted = model.adoptPending();
  assert.deepEqual(adopted.sort(), ['analyze', 'camera', 'data', 'filters', 'inspect', 'layout', 'legends', 'mapping', 'scene', 'workspace']);
  assert.deepEqual(model.state.pending, []);
  assert.deepEqual(model.keys('left'), ['data', 'scene', 'analyze']);
  assert.equal(model.dockOf('camera'), 'float');
  // As when they are registered at once: the first of Inspector and Selection, at its tab.
  assert.equal(model.panel('inspect').tab, 'inspect');
  assert.equal(model.panel('workspace').tab, 'debug');
});

test('C6: createDefaultUIState gives { theme, arrangement, interface } and reads the shape of 0.12', () => {
  // Nothing: the new shape, empty.
  assert.deepEqual(createDefaultUIState(), { theme: null, arrangement: null, interface: {} });
  assert.deepEqual(createDefaultUIState(null), { theme: null, arrangement: null, interface: {} });
  // The new shape is kept, as a copy.
  const arrangement = builtinModel();
  arrangement.open('mapping', { dock: 'left', pin: true });
  const snapshot = arrangement.snapshot();
  const given = { theme: 'light', arrangement: snapshot, interface: { mode: 'compact' }, extra: 1 };
  const state = createDefaultUIState(given);
  assert.deepEqual(state, { theme: 'light', arrangement: snapshot, interface: { mode: 'compact' } });
  assert.notEqual(state.arrangement, snapshot);
  state.arrangement.docks.left.push('changed');
  assert.deepEqual(snapshot.docks.left, ['mapping']);
  // The shape of 0.12: its panels and dock order become an arrangement the model reads as 0.12's.
  const old = createDefaultUIState(FIXTURE);
  assert.deepEqual(Object.keys(old), ['theme', 'arrangement', 'interface']);
  assert.equal(old.theme, 'dark');
  assert.deepEqual(old.interface, FIXTURE.interface);
  assert.deepEqual(old.arrangement, { panels: FIXTURE.panels, dockOrder: FIXTURE.dockOrder });
  const fromOld = builtinModel();
  fromOld.restore(old.arrangement);
  const fromFixture = builtinModel();
  fromFixture.restore(FIXTURE);
  assert.deepEqual(fromOld.snapshot(), fromFixture.snapshot());
  // 0.12 panels without a dock order.
  assert.deepEqual(createDefaultUIState({ panels: { 'helios-ui-layout': { dock: 'top-right' } } }).arrangement, { panels: { 'helios-ui-layout': { dock: 'top-right' } }, dockOrder: {} });
  // A session's or a visualization file's payload carries the new shape.
  assert.deepEqual(normalizeVisualizationPayload({ uiState: FIXTURE }).uiState, old);
  assert.deepEqual(normalizeVisualizationPayload({}).uiState, { theme: null, arrangement: null, interface: {} });
});
