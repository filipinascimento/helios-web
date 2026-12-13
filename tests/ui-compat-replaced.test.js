// What the replaced 0.12 tests asserted and no other test of the new library does, and the runs of existing
// files that some checks are. docs/ui/spec/14_compatibility.md, section 13 (groups A and C).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { applyInterfaceBehaviorState, INTERFACE_LAYOUT } from '../src/ui/compat/interface.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Runs test files of the package with the Node test runner, as `npm test` does, and gives the exit code and output.
function runFiles(...files) {
  // The runner marks its child processes with NODE_TEST_CONTEXT; this run is a runner of its own.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--test', ...files.map((file) => `tests/${file}`)], { cwd: ROOT, encoding: 'utf8', env });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

// A workspace element as applyInterfaceBehaviorState sees it: an attribute and the layoutMode property.
function fakeWorkspace() {
  const attributes = new Map();
  return {
    layoutMode: 'desktop',
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => { attributes.set(name, String(value)); },
  };
}

test('interfaceMobileUi (replaced): the three modes of InterfaceBehavior become two layouts, and desktop comes back after fullscreen', () => {
  assert.deepEqual({ ...INTERFACE_LAYOUT }, { desktop: 'desktop', compact: 'desktop', fullscreen: 'phone' });
  const element = fakeWorkspace();
  const ui = { element };

  // The behavior drives the layout when the host gave it breakpoints.
  assert.equal(applyInterfaceBehaviorState(ui, { mode: 'compact', dockSide: 'left', controlsOpen: false }, true), 'desktop');
  assert.equal(element.layoutMode, 'desktop');
  assert.equal(element.getAttribute('data-interface-mode'), 'compact');

  assert.equal(applyInterfaceBehaviorState(ui, { mode: 'fullscreen', controlsOpen: true }, true), 'phone');
  assert.equal(element.layoutMode, 'phone');
  assert.equal(element.getAttribute('data-interface-mode'), 'fullscreen');

  // Return to desktop: the layout is desktop again (the docks come back, docks-layout-02 in tests/ui-docks.spec.js).
  assert.equal(applyInterfaceBehaviorState(ui, { mode: 'desktop' }, true), 'desktop');
  assert.equal(element.layoutMode, 'desktop');
  assert.equal(element.getAttribute('data-interface-mode'), 'desktop');

  // An unknown mode is desktop.
  assert.equal(applyInterfaceBehaviorState(ui, { mode: 'tablet' }, true), 'desktop');
  assert.equal(element.getAttribute('data-interface-mode'), 'desktop');
});

test('interfaceMobileUi (replaced): without breakpoints from the host the mode is recorded and the layout follows the size of the workspace', () => {
  const element = fakeWorkspace();
  element.layoutMode = 'desktop';
  assert.equal(applyInterfaceBehaviorState({ element }, { mode: 'fullscreen' }, false), null);
  assert.equal(element.layoutMode, 'desktop');
  assert.equal(element.getAttribute('data-interface-mode'), 'fullscreen');
});

test('docks-compat-04: tests/ui-docking.test.js and tests/ui-resize.test.js pass unchanged', () => {
  const { status, output } = runFiles('ui-docking.test.js', 'ui-resize.test.js');
  assert.equal(status, 0, output);
});

test('data-rule-07: tests/mapper-rules.test.js and tests/attribute-ranges.test.js pass unchanged', () => {
  const { status, output } = runFiles('mapper-rules.test.js', 'attribute-ranges.test.js');
  assert.equal(status, 0, output);
});

test('views-scene-12: tests/cameraPanel.test.js passes through the deprecated layer', () => {
  const { status, output } = runFiles('cameraPanel.test.js');
  assert.equal(status, 0, output);
});
