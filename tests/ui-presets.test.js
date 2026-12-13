// The presets of the interface: docs/ui/spec/13_shell_and_documents.md, section 3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UIRegistry } from '../src/ui/core/registry.js';
import { BUILTIN_PRESETS, DEFAULT_PRESET, registerBuiltinPresets, resolvePreset } from '../src/ui/workspace/presets.js';

test('the built-in presets are the four of the specification, and the default is the studio', () => {
  assert.equal(DEFAULT_PRESET, 'studio');
  assert.deepEqual(BUILTIN_PRESETS.map((preset) => preset.id), ['studio', 'panels', 'viewer', 'none']);
  assert.ok(Object.isFrozen(BUILTIN_PRESETS) && BUILTIN_PRESETS.every(Object.isFrozen));
  // Without a registry: the presets the library ships.
  assert.deepEqual(resolvePreset(null, undefined), {
    id: 'studio', frame: true, rail: true, docks: true, toolbar: true, status: true, documents: true, arrangement: 'explore', panels: true, shortcuts: 'document',
  });
  assert.deepEqual(resolvePreset(null, ''), resolvePreset(null, 'studio'));
  assert.deepEqual(resolvePreset(null, 'panels'), {
    id: 'panels', frame: true, rail: false, docks: true, toolbar: true, status: false, documents: false, arrangement: null, panels: true, shortcuts: 'workspace',
  });
  assert.deepEqual(resolvePreset(null, 'viewer'), {
    id: 'viewer', frame: true, rail: false, docks: false, toolbar: true, status: false, documents: false, arrangement: null, panels: false, shortcuts: 'workspace',
  });
  assert.deepEqual(resolvePreset(null, 'none'), {
    id: 'none', frame: false, rail: false, docks: false, toolbar: false, status: false, documents: false, arrangement: null, panels: true, shortcuts: false,
  });
});

test('a registry has the presets that were registered in it or in its parent; a host replaces one or adds its own', () => {
  const base = registerBuiltinPresets(new UIRegistry());
  const registry = new UIRegistry({ parent: base });
  assert.deepEqual(base.presets.ids().sort(), ['none', 'panels', 'studio', 'viewer']);
  assert.equal(resolvePreset(registry, 'viewer').panels, false);
  // Registering again keeps what is there.
  base.presets.set({ id: 'viewer', docks: false, panels: ['scene'] });
  registerBuiltinPresets(base);
  assert.deepEqual(resolvePreset(registry, 'viewer').panels, ['scene']);
  // A preset of the host's, in the registry of one interface.
  registry.presets.register({ id: 'kiosk', rail: { showStatus: false }, toolbar: false, shortcuts: false });
  assert.deepEqual(resolvePreset(registry, 'kiosk'), {
    id: 'kiosk', frame: true, rail: { showStatus: false }, docks: true, toolbar: false, status: false, documents: false, arrangement: null, panels: true, shortcuts: false,
  });
  assert.throws(() => resolvePreset(base, 'kiosk'), (error) => error instanceof RangeError && error.message.includes('"kiosk"') && error.message.includes('studio'));
});

test('a preset may be given as an object; the result is a new object with every part; without a frame there is no dock, rail or toolbar', () => {
  const given = { id: 'lab', rail: true, toolbar: { corner: false } };
  const resolved = resolvePreset(null, given);
  assert.notEqual(resolved, given);
  assert.deepEqual(resolved, {
    id: 'lab', frame: true, rail: true, docks: true, toolbar: { corner: false }, status: false, documents: false, arrangement: null, panels: true, shortcuts: 'workspace',
  });
  assert.deepEqual(given, { id: 'lab', rail: true, toolbar: { corner: false } });
  const bare = resolvePreset(null, { frame: false, rail: true, docks: true, toolbar: true });
  assert.deepEqual([bare.id, bare.frame, bare.rail, bare.docks, bare.toolbar], ['', false, false, false, false]);
  for (const wrong of [7, true, ['studio'], () => {}]) {
    assert.throws(() => resolvePreset(null, wrong), TypeError);
  }
  assert.throws(() => resolvePreset(null, 'nowhere'), (error) => error instanceof RangeError && error.message.includes('"nowhere"'));
});
