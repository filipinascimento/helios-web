// The public reading and choosing of the graph tool: Helios#editingTool, Helios#editingToolRemoves and the
// `editing:tool` event. The editor itself is covered by tests/toolbarEditor.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import HeliosNetwork from 'helios-network';
import { Helios } from '../src/Helios.js';
import { InteractionCursors } from '../src/behaviors/InteractionCursors.js';
import { Camera } from '../src/rendering/Camera.js';

// A view as the editor needs it, with the methods under test taken from the class.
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
  const h = Object.assign(new EventTarget(), {
    network, permission: true, layers: { viewport: { ownerDocument: doc, insertBefore() {} } },
    renderer: { camera: new Camera(null, { mode: '2d', disableControls: true, viewport: { width: 400, height: 300 } }) },
    editing() { return this.permission; },
    emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); },
    _getInteractionCanvas: () => canvas,
    _schedulerNow: () => 1000,
    _picking: { options: {}, gesture: {} },
    _retainInspectorPicking() { this._inspectorPickingUsers = 1; return () => { this._inspectorPickingUsers = 0; }; },
    _ensureToolbarEditor: Helios.prototype._ensureToolbarEditor,
    editingTool: Helios.prototype.editingTool,
    editingToolRemoves: Helios.prototype.editingToolRemoves,
  });
  h._interactionCursors = new InteractionCursors();
  h._interactionCursors.bind(canvas);
  t.after(() => { h._toolbarEditor?.destroy(); network.dispose(); });
  return { h, canvas, window: doc.defaultView };
}

const shift = (canvas, held) => canvas.dispatchEvent(Object.assign(new Event('pointermove'), { shiftKey: held }));

test('editingTool chooses the tool of the view and reports each change with what Shift makes of it', async t => {
  const { h, canvas, window } = await fixture(t);
  const seen = [];
  h.addEventListener('editing:tool', event => seen.push([event.detail.tool, event.detail.removes]));
  assert.equal(h.editingTool(), 'pointer');
  assert.equal(h.editingToolRemoves(), false);
  // Choosing the pointer where no tool was ever chosen creates no editor.
  assert.equal(h.editingTool('pointer'), h);
  assert.equal(h._toolbarEditor, undefined);
  assert.equal(h.editingTool('add-node'), h);
  assert.equal(h.editingTool(), 'add-node');
  // Picking is kept while a tool is chosen.
  assert.equal(h._inspectorPickingUsers, 1);
  const editor = h._toolbarEditor;
  // Shift over the canvas turns an add tool into a remove tool.
  shift(canvas, true);
  assert.equal(h.editingToolRemoves(), true);
  shift(canvas, false);
  assert.equal(h.editingToolRemoves(), false);
  h.editingTool('add-edge');
  // One editor for the view, whoever chooses the tool.
  assert.equal(h._toolbarEditor, editor);
  shift(canvas, true);
  assert.equal(h.editingToolRemoves(), true);
  // Escape returns to the pointer, and nothing is removed by a click any more.
  window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(h.editingTool(), 'pointer');
  assert.equal(h.editingToolRemoves(), false);
  assert.equal(h._inspectorPickingUsers, 0);
  assert.deepEqual(seen, [
    ['add-node', false], ['add-node', true], ['add-node', false], ['add-edge', false], ['add-edge', true], ['pointer', false],
  ]);
});

test('editingTool refuses a name that is no tool, and an add tool while editing is disabled', async t => {
  const { h } = await fixture(t);
  assert.throws(() => h.editingTool('brush'), RangeError);
  assert.equal(h.editingTool(), 'pointer');
  h.permission = false;
  assert.throws(() => h.editingTool('add-node'), /editing is disabled/);
  assert.throws(() => h.editingTool('add-edge'), /editing is disabled/);
  assert.equal(h.editingTool(), 'pointer');
  // Editing is turned off while an add tool is chosen: the view returns to the pointer and says so.
  h.permission = true;
  h.editingTool('add-node');
  const seen = [];
  h.addEventListener('editing:tool', event => seen.push(event.detail.tool));
  h.permission = false;
  h.dispatchEvent(new Event('editing:changed'));
  assert.equal(h.editingTool(), 'pointer');
  assert.deepEqual(seen, ['pointer']);
});
