import test from 'node:test';
import assert from 'node:assert/strict';

import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import * as optionSets from '../src/apiValues.js';
import * as heliosWeb from '../src/index.js';
import packageJson from '../package.json' with { type: 'json' };

test('package root exposes the stabilized public API and omits renderer internals', () => {
  assert.equal(typeof heliosWeb.Helios, 'function');
  assert.equal(typeof heliosWeb.EVENTS, 'object');
  assert.equal(typeof heliosWeb.BEHAVIOR_IDS, 'object');
  assert.equal(typeof heliosWeb.createDefaultBehaviorRegistry, 'function');
  assert.equal(typeof heliosWeb.HeliosStorageManager, 'function');
  assert.equal(typeof heliosWeb.BrowserStorageManager, 'function');
  assert.equal(typeof heliosWeb.RemoteStorageManager, 'function');
  assert.equal(typeof heliosWeb.HeliosUI, 'function');
  assert.equal(typeof heliosWeb.createFpsThrottle, 'function');
  assert.equal(typeof heliosWeb.LogSliderControls, 'function');
  assert.equal(typeof heliosWeb.TwoHandleRange, 'function');
  assert.equal(typeof heliosWeb.createTooltipManager, 'function');

  assert.equal('LayeredRenderer' in heliosWeb, false);
  assert.equal('Camera' in heliosWeb, false);
  assert.equal('WebGL2Renderer' in heliosWeb, false);
  assert.equal('WebGPURenderer' in heliosWeb, false);
  assert.equal('Store' in heliosWeb, false);
});

test('behavior id export matches the default registry surface', () => {
  const registry = heliosWeb.createDefaultBehaviorRegistry();
  assert.deepEqual(heliosWeb.BEHAVIOR_IDS, [
    'appearance',
    'exporter',
    'mappers',
    'filters',
    'interface',
    'layout',
    'legends',
    'labels',
    'hover',
    'selection',
  ]);
  for (const id of heliosWeb.BEHAVIOR_IDS) {
    assert.equal(registry.has(id), true);
  }
});

test('package metadata points at the public declaration entrypoint', () => {
  assert.equal(packageJson.types, './src/index.d.ts');
  assert.equal(packageJson.exports['.'].types, './src/index.d.ts');
});

test('named option values are immutable, and the existing shape lists retain their order', () => {
  const { EdgeArrowHead, NodeShape, EdgeDecoration, BehaviorId } = heliosWeb;
  assert.deepEqual(Object.values(EdgeArrowHead), heliosWeb.EDGE_ARROW_HEADS);
  assert.deepEqual(Object.values(NodeShape).filter(value => value !== NodeShape.ById), heliosWeb.NODE_SHAPES);
  assert.deepEqual(Object.values(EdgeDecoration).slice(0, 4), heliosWeb.EDGE_DECORATIONS);
  assert.deepEqual(Object.values(BehaviorId).sort(), [...heliosWeb.BEHAVIOR_IDS].sort());
  assert.throws(() => { EdgeArrowHead.Diamond = 'triangle'; }, TypeError);
});

test('every named option and its string appear in the public source documentation', async () => {
  const text = await readFile(new URL('../src/apiValues.js', import.meta.url), 'utf8');
  const source = ts.createSourceFile('apiValues.js', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const statements = source.statements.filter(ts.isVariableStatement);
  for (const [name, values] of Object.entries(optionSets)) {
    const statement = statements.find(s => s.declarationList.declarations[0].name.text === name);
    const doc = statement?.jsDoc?.at(-1);
    assert.ok(doc?.comment, name + ' needs a source summary');
    const notes = doc.tags.find(tag => tag.tagName.text === 'remarks')?.comment ?? '';
    for (const [member, value] of Object.entries(values)) {
      assert.ok(notes.includes("`" + name + "." + member + "` = `'" + value + "'`"), name + '.' + member);
    }
  }
});
