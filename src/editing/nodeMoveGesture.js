import { mountToolInput } from '../behaviors/toolNavigation.js';

// One CSS pixel in each screen direction, expressed in world coordinates at
// the grabbed node's depth. Using displacement keeps the original grab offset.
export function dragAxes(camera, rect, position) {
  camera.updateMatrices();
  if (camera.mode === '2d') {
    return [[camera.viewport.width / (rect.width * camera.zoom), 0, 0],
      [0, -camera.viewport.height / (rect.height * camera.zoom), 0]];
  }
  const m = camera.viewProjectionMatrix;
  const w = m[3] * position[0] + m[7] * position[1] + m[11] * position[2] + m[15];
  const sx = 2 * w / (rect.width * camera.projectionMatrix[0]);
  const sy = -2 * w / (rect.height * camera.projectionMatrix[5]);
  const v = camera.viewMatrix;
  return [[sx * v[0], sx * v[4], sx * v[8]], [sy * v[1], sy * v[5], sy * v[9]]];
}

function projectGrabPoint(camera, rect, position) {
  const m = camera.viewProjectionMatrix;
  const clip = i => m[i] * position[0] + m[i + 4] * position[1] + m[i + 8] * position[2] + m[i + 12];
  const w = clip(3);
  return [rect.left + (1 + clip(0) / w) * rect.width / 2, rect.top + (1 - clip(1) / w) * rect.height / 2];
}

// The move surface covers the ordinary hover listener. Sample with the same
// picker as a press, even when the host disabled selection or hover events.
function watchMoveTarget(helios, surface, win) {
  const cursors = helios._interactionCursors;
  const preview = {};
  let point = null;
  let frame = null;
  let reading = false;
  let pending = false;
  let nextSample = 0;
  function schedule() {
    if (!point || cursors.config === false) return;
    if (reading) pending = true;
    else if (frame == null) frame = win.requestAnimationFrame(sample);
  }
  async function sample(time) {
    frame = null;
    if (!point || cursors.config === false) return;
    if (time < nextSample) { schedule(); return; }
    nextSample = time + 1000 / 30;
    const at = point;
    const rect = helios._getInteractionCanvas().getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    reading = true;
    try {
      const hit = await helios._sampleInspectorTarget(
        (at.x - rect.left) * helios.size.width / rect.width,
        (at.y - rect.top) * helios.size.height / rect.height, preview,
      );
      if (at === point && cursors.config !== false) cursors.set('moveHover', hit?.kind === 'node');
    } catch (error) {
      if (at === point) {
        leave();
        if (error.name !== 'AbortError') helios.emit('editing:error', { error });
      }
    } finally {
      reading = false;
      if (pending) {
        pending = false;
        schedule();
      }
    }
  }
  function hover(event) {
    if (event.pointerType === 'touch' || event.buttons) return;
    point = { x: event.clientX, y: event.clientY };
    nextSample = 0;
    schedule();
  }
  function leave() {
    point = null;
    if (frame != null) win.cancelAnimationFrame(frame);
    frame = null;
    cursors.set('moveHover', false);
  }
  // A layout can move a node under a stationary pointer. Reuse unchanged
  // targets and keep at most one read in flight.
  const off = helios.on('render:after', schedule);
  surface.addEventListener('pointerenter', hover);
  surface.addEventListener('pointermove', hover);
  surface.addEventListener('pointerup', hover);
  surface.addEventListener('pointerleave', leave);
  return { leave, schedule, destroy() { off(); leave(); } };
}

/** Mount an exclusive single-pointer gesture while the Move nodes tool is armed. */
export function mountNodeMoveGesture(helios) {
  const { viewport, htmlOverlay } = helios.layers;
  const doc = viewport.ownerDocument;
  const win = doc.defaultView;
  const surface = doc.createElement('div');
  surface.dataset.heliosMoveTool = '';
  Object.assign(surface.style, {
    position: 'absolute', inset: '0', pointerEvents: 'auto', touchAction: 'none',
    userSelect: 'none',
  });
  viewport.insertBefore(surface, htmlOverlay);

  const target = helios._interactionCursors && watchMoveTarget(helios, surface, win);
  let active = null;
  function clear() {
    const drag = active;
    active = null;
    if (!drag) return;
    if (drag.frame != null) win.cancelAnimationFrame(drag.frame);
    helios._interactionCursors?.set('gesture', null);
  }
  function cancel() {
    target?.leave();
    const drag = active;
    clear();
    drag?.handle?.cancel();
  }
  function apply(drag) {
    if (active !== drag || !drag.handle) return;
    drag.frame = null;
    const dx = drag.x - drag.startX;
    const dy = drag.y - drag.startY;
    const [right, down] = drag.axes;
    try {
      drag.handle.move([
        right[0] * dx + down[0] * dy,
        right[1] * dx + down[1] * dy,
        right[2] * dx + down[2] * dy,
      ]);
      if (drag.released) {
        drag.handle.finish(drag.lock);
        clear();
      }
    } catch (error) {
      failed(drag, error);
    }
  }
  async function start(drag) {
    const hit = await drag.pick;
    if (active !== drag) return;
    if (hit?.kind !== 'node' || !helios.network.hasNodeIndex(hit.index)) {
      drag.navigate();
      return;
    }
    const selected = helios.behaviors?.get('selection')?.state.selectedNodes;
    const ids = [hit.index];
    if (selected?.has(hit.index)) {
      for (const id of selected) if (id !== hit.index) ids.push(id);
    }
    const handle = await helios._beginNodeMove(ids);
    if (active !== drag) {
      handle?.cancel();
      return;
    }
    if (!handle) { clear(); return; }
    drag.handle = handle;
    if (!drag.released) helios._interactionCursors?.set('gesture', drag.lock ? 'pinNodes' : 'dragNodes');
    const camera = helios.renderer.camera;
    drag.axes = dragAxes(camera, drag.rect, handle.positions);
    const [x, y] = projectGrabPoint(camera, drag.rect, handle.positions);
    drag.offset = [drag.startX - x, drag.startY - y];
    apply(drag);
  }
  function failed(drag, error) {
    if (active !== drag) return;
    cancel();
    if (error.name === 'AbortError') return;
    helios.emit('editing:error', { error });
    console.error('Helios could not move the nodes.', error);
  }
  function setPinModifier(drag, pressed) {
    if (drag.lock === pressed) return;
    drag.lock = pressed;
    if (drag.handle && !drag.released) helios._interactionCursors?.set('gesture', pressed ? 'pinNodes' : 'dragNodes');
  }
  function onModifier(event) {
    if (event.key === 'Alt' && active && !active.released) setPinModifier(active, event.altKey);
  }
  function update(event, released = false) {
    const drag = active;
    if (!drag || drag.id !== event.pointerId || drag.released) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.released = released;
    setPinModifier(drag, event.altKey === true);
    if (!drag.started) {
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 4) {
        if (released) clear();
        return;
      }
      drag.started = true;
      start(drag).catch(error => failed(drag, error));
    } else if (drag.handle) {
      if (released) {
        if (drag.frame != null) win.cancelAnimationFrame(drag.frame);
        apply(drag);
      } else if (drag.frame == null) {
        drag.frame = win.requestAnimationFrame(() => apply(drag));
      }
    }
  }
  function down(event, navigate) {
    cancel();
    const rect = helios._getInteractionCanvas().getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const drag = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      rect, navigate, x: event.clientX, y: event.clientY, released: false, started: false,
    };
    active = drag;
    drag.pick = helios._pickInspectorTarget(
      (event.clientX - rect.left) * helios.size.width / rect.width,
      (event.clientY - rect.top) * helios.size.height / rect.height,
    );
    // Handle pick failures even for a tap, which never starts a move.
    drag.pick.catch(error => failed(drag, error));
  }
  function zoom() {
    const drag = active;
    if (!drag?.handle || drag.released) return;
    // Reproject the initial grab after zooming so subsequent moves, including
    // perspective drags, still land under the pointer at the grabbed depth.
    const camera = helios.renderer.camera;
    drag.axes = dragAxes(camera, drag.rect, drag.handle.positions);
    const [x, y] = projectGrabPoint(camera, drag.rect, drag.handle.positions);
    drag.startX = x + drag.offset[0];
    drag.startY = y + drag.offset[1];
    if (drag.frame != null) win.cancelAnimationFrame(drag.frame);
    apply(drag);
  }
  const input = mountToolInput(helios, surface, {
    down, move: update, up: event => update(event, true), cancel, zoom,
  });
  win.addEventListener('keydown', onModifier);
  win.addEventListener('keyup', onModifier);
  return {
    cancel: input.cancel,
    refreshHover: target?.schedule,
    destroy() {
      target?.destroy();
      input.destroy();
      win.removeEventListener('keydown', onModifier);
      win.removeEventListener('keyup', onModifier);
    },
  };
}
