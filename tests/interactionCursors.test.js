import test from 'node:test';
import assert from 'node:assert/strict';
import { InteractionCursors } from '../src/behaviors/InteractionCursors.js';

test('cursors follow active gestures across graph surfaces and restore each host style', () => {
  const cursors = new InteractionCursors({ pan: 'move', hoverEdge: false });
  const canvas = { style: { cursor: 'help' } };
  const overlay = { style: { cursor: 'auto' } };
  cursors.bind(canvas);
  cursors.set('hover', 'hoverNode');
  assert.equal(canvas.style.cursor, 'pointer');
  cursors.set('editor', 'moveNodes');
  const detach = cursors.bind(overlay);
  assert.equal(overlay.style.cursor, 'default');
  cursors.set('moveHover', true);
  assert.equal(overlay.style.cursor, 'grab');
  cursors.set('navigation', 'pan');
  assert.equal(overlay.style.cursor, 'move');
  cursors.configure(false);
  assert.equal(canvas.style.cursor, 'help');
  assert.equal(overlay.style.cursor, 'auto');
  canvas.style.cursor = 'text';
  cursors.configure(true);
  assert.equal(canvas.style.cursor, 'grabbing');
  detach();
  assert.equal(overlay.style.cursor, 'auto');
  cursors.set('navigation', null);
  cursors.set('editor', null);
  cursors.set('hover', 'hoverEdge');
  cursors.configure({ hoverEdge: false });
  assert.equal(canvas.style.cursor, 'text');
  assert.throws(() => cursors.configure({ dragging: 'move' }), RangeError);
  assert.throws(() => cursors.configure({ pan: true }), TypeError);
  cursors.set('gesture', 'pinNodes');
  cursors.destroy();
  assert.equal(canvas.style.cursor, 'text');
});

test('repeated hits or pointer moves with the same cursor do not write styles', () => {
  const cursors = new InteractionCursors();
  let writes = 0;
  const style = { set cursor(value) { writes++; }, get cursor() { return ''; } };
  cursors.bind({ style });
  cursors.set('hover', 'hoverNode');
  cursors.set('hover', 'hoverEdge');
  cursors.set('hover', 'hoverNode');
  assert.equal(writes, 1);
  cursors.set('navigation', 'pan');
  cursors.set('navigation', 'pan');
  assert.equal(writes, 2);
  cursors.destroy();
});

test('zoom feedback yields to an active drag and expires back to the current tool', async () => {
  const cursors = new InteractionCursors();
  const canvas = { style: { cursor: '' } };
  cursors.bind(canvas);
  cursors.set('area', 'rectangle');
  cursors.zoom(1.2);
  assert.equal(canvas.style.cursor, 'zoom-in');
  cursors.zoom(0.8);
  assert.equal(canvas.style.cursor, 'zoom-out');
  cursors.set('navigation', 'pan');
  assert.equal(canvas.style.cursor, 'grabbing');
  await new Promise(resolve => setTimeout(resolve, 175));
  cursors.set('navigation', null);
  assert.equal(canvas.style.cursor, 'crosshair');
  cursors.destroy();
});
