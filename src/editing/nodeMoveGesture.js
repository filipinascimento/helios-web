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

// The browser moves the badge with the pointer, even between layout frames.
// Keep the hotspot on the arrow tip and the pin clear of the grabbed node.
const pinIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">' +
  '<path d="M2 2v17l4.4-4.5 3.2 6.8 3.3-1.6-3.2-6.6 6.6-.5Z" fill="#20252a" stroke="white" stroke-linejoin="round"/>' +
  '<g transform="translate(23 22) rotate(35)" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M0 2v7" stroke="white" stroke-width="3"/><path d="M0 2v7" stroke="#20252a" stroke-width="1.4"/>' +
  '<path d="M-4-7h8v2L2.5-4v4L5 2v1H-5V2l2.5-2v-4L-4-5Z" fill="#20252a" stroke="white" stroke-width="1.4"/></g></svg>';
const pinCursor = 'url("data:image/svg+xml,' + encodeURIComponent(pinIcon) + '") 2 2, grabbing';

/** Mount an exclusive single-pointer gesture while the Move nodes tool is armed. */
export function mountNodeMoveGesture(helios) {
  const { viewport, htmlOverlay } = helios.layers;
  const doc = viewport.ownerDocument;
  const win = doc.defaultView;
  const surface = doc.createElement('div');
  surface.dataset.heliosMoveTool = '';
  Object.assign(surface.style, {
    position: 'absolute', inset: '0', pointerEvents: 'auto', touchAction: 'none',
    userSelect: 'none', cursor: 'grab',
  });
  viewport.insertBefore(surface, htmlOverlay);

  let active = null;
  function clear() {
    const drag = active;
    active = null;
    if (!drag) return;
    if (drag.frame != null) win.cancelAnimationFrame(drag.frame);
    surface.style.cursor = 'grab';
  }
  function cancel() {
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
    if (drag.lock && !drag.released) surface.style.cursor = pinCursor;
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
    if (drag.handle && !drag.released) surface.style.cursor = pressed ? pinCursor : 'grabbing';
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
      surface.style.cursor = 'grabbing';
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
    destroy() {
      input.destroy();
      win.removeEventListener('keydown', onModifier);
      win.removeEventListener('keyup', onModifier);
    },
  };
}
