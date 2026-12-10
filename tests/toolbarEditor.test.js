import test from 'node:test';
import assert from 'node:assert/strict';
import HeliosNetwork from 'helios-network';
import { Helios } from '../src/Helios.js';
import { InteractionCursors } from '../src/behaviors/InteractionCursors.js';
import { Camera } from '../src/rendering/Camera.js';
import { ToolbarEditor } from '../src/editing/toolbarEditor.js';

async function fixture(t) {
  const network = await HeliosNetwork.create({ directed: true });
  network.addNodes(4);
  const canvas = Object.assign(new EventTarget(), {
    style: { cursor: 'grab' }, ownerDocument: { defaultView: new EventTarget() },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }),
  });
  const doc = canvas.ownerDocument;
  doc.createElementNS = () => Object.assign(new EventTarget(), {
    setAttribute() {}, append() {}, remove() {}, style: {}, cloneNode() { return doc.createElementNS(); },
  });
  const changed = [];
  const h = Object.assign(new EventTarget(), {
    network, permission: true, layers: { viewport: { ownerDocument: doc, insertBefore() {} } },
    renderer: { camera: new Camera(null, { mode: '2d', disableControls: true, viewport: { width: 400, height: 300 } }) },
    editing() { return this.permission; },
    _getInteractionCanvas: () => canvas,
    _schedulerNow: () => 1000,
    _picking: { options: {}, gesture: {} },
    _retainInspectorPicking() { this._inspectorPickingUsers = 1; return () => { this._inspectorPickingUsers = 0; }; },
    _pickInspectorTarget: async id => ({ kind: 'node', index: id }),
    addNode() { return this.network.addNodes(1)[0]; },
    addEdge(source, target) { return this.network.addEdges([[source, target]])[0]; },
  });
  h._interactionCursors = new InteractionCursors();
  h._interactionCursors.bind(canvas);
  const editor = new ToolbarEditor(h, (tool, shift) => changed.push([tool, shift]));
  h._toolbarEditor = editor;
  const click = (id, shift = false, dbl = false) => Helios.prototype._handlePointerClick.call(h, {
    button: 0, detail: dbl ? 2 : 1, clientX: id, clientY: 10, shiftKey: shift,
  }, dbl);
  t.after(() => { editor.destroy(); network.dispose(); });
  return { h, network, canvas, editor, click, changed };
}

test('persistent canvas tools consume graph clicks and only a drag can create an edge', async t => {
  const { editor, network, h, click, canvas } = await fixture(t);
  editor.setTool('add-node');
  await click(20);
  await click(30);
  await click(30, false, true);
  assert.equal(network.nodeCount, 6);
  assert.equal(editor.tool, 'add-node');
  editor.setTool('add-edge');
  await Promise.all([click(0), click(1), click(1), click(2)]);
  assert.equal(network.edgeCount, 0);
  network.addEdges([[0, 1], [1, 2]]);

  // Shift on the edge tool ignores a node. A matching edge is the only deletion.
  await click(0, true);
  assert.equal(network.nodeCount, 6);
  assert.equal(network.edgeCount, 2);
  assert.match(canvas.style.cursor, /url\(/);
  h._pickInspectorTarget = async () => ({ kind: 'edge', index: 1 });
  await click(5, true);
  assert.equal(network.edgeCount, 1);
  editor.setTool('add-node');
  await click(1, true);
  assert.equal(network.nodeCount, 6);
  h._pickInspectorTarget = async () => ({ kind: 'node', index: 0 });
  await click(0, true);
  assert.equal(network.edgeCount, 0);
  assert.equal(network.nodeCount, 5);
  editor.setTool('pointer');
  assert.equal(h._inspectorPickingUsers, 0);
  assert.equal(canvas.style.cursor, 'grab');
});

test('escape, blur and revoking editing reset modifier, endpoint and cursor state', async t => {
  const { h, editor, canvas, click } = await fixture(t);
  const win = canvas.ownerDocument.defaultView;
  const key = (type, key, shiftKey) => win.dispatchEvent(Object.assign(new Event(type), { key, shiftKey }));
  editor.setTool('add-edge');
  await click(1);
  key('keydown', 'Shift', true);
  assert.equal(editor.shift, true);
  win.dispatchEvent(new Event('blur'));
  assert.equal(editor.shift, false);
  key('keydown', 'Escape', false);
  assert.equal(editor.tool, 'pointer');
  editor.setTool('add-node');
  h.permission = false;
  h.dispatchEvent(new Event('editing:changed'));
  assert.equal(editor.tool, 'pointer');
  assert.equal(canvas.style.cursor, 'grab');
  assert.throws(() => editor.setTool('add-edge'), /disabled/);
});

test('pending edge removals cannot cross a tool or graph switch', async t => {
  const { network, editor, click, h } = await fixture(t);
  network.addEdges([[1, 2]]);
  editor.setTool('add-edge');
  let resolve;
  h._pickInspectorTarget = () => new Promise(done => { resolve = done; });
  const switched = click(0, true);
  await Promise.resolve();
  editor.setTool('add-node');
  resolve({ kind: 'edge', index: 0 });
  await switched;
  assert.equal(network.edgeCount, 1);

  editor.setTool('add-edge');
  const replaced = click(0, true);
  await Promise.resolve();
  const next = await HeliosNetwork.create({ directed: true });
  t.after(() => next.dispose());
  next.addNodes(4);
  next.addEdges([[2, 3]]);
  h.network = next;
  h.dispatchEvent(new Event('network:replaced'));
  resolve({ kind: 'edge', index: 0 });
  await replaced;
  assert.equal(next.edgeCount, 1);
});

test('rapid Shift-clicks remove distinct nodes or edges in order', async t => {
  const { network, editor, click, h } = await fixture(t);
  network.addEdges([[0, 3], [1, 3], [2, 3]]);
  h._pickInspectorTarget = async index => ({ kind: 'edge', index });
  editor.setTool('add-edge');
  await Promise.all([click(0, true), click(1, true)]);
  assert.equal(network.edgeCount, 1);
  assert.ok(network.hasEdgeIndex(2));
  h._pickInspectorTarget = async index => ({ kind: 'node', index });
  editor.setTool('add-node');
  await Promise.all([click(0, true), click(1, true), click(2, true)]);
  assert.equal(network.nodeCount, 1);
  assert.ok(network.hasNodeIndex(3));
});

test('a replacement inserted inside deletion cannot be consumed by an earlier click', async t => {
  const { network, editor, click } = await fixture(t);
  let removals = 0;
  let inserted;
  const off = network.on('nodes:removed', () => {
    removals++;
    inserted = network.addNodes(1)[0];
  });
  t.after(off);
  editor.setTool('add-node');
  await Promise.all([click(0, true), click(0, true)]);
  assert.equal(removals, 1);
  assert.equal(inserted, 0);
  assert.ok(network.hasNodeIndex(0));
  assert.equal(network.nodeCount, 4);
});
