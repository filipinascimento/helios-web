import { listenForCameraZoom } from '../rendering/Camera.js';

// Tool surfaces sit above the canvas. Keep pointer capture on that surface
// while handing navigation to the same camera used by the ordinary pointer.
export function mountToolInput(helios, surface, tool) {
  const unbindCursor = helios._interactionCursors?.bind(surface);
  const contacts = new Map();
  let revision = 0;
  const win = helios.layers.viewport.ownerDocument.defaultView;

  function beginCamera(contact, from) {
    contact.navigating = true;
    const camera = helios.renderer?.camera;
    if (camera?._inputAttached && camera._beginPointer(from)) contact.camera = camera;
  }
  function cancel() {
    revision++;
    tool.cancel();
    for (const contact of contacts.values()) {
      contact.camera?._endPointer(contact.start);
      if (surface.hasPointerCapture(contact.start.pointerId)) surface.releasePointerCapture(contact.start.pointerId);
    }
    contacts.clear();
  }
  const offZoom = listenForCameraZoom(surface, event => {
    const camera = helios.renderer?.camera;
    if (!camera?._inputAttached) return;
    camera._handleZoomInput(event);
    tool.zoom?.();
  });
  surface.addEventListener('pointerdown', event => {
    if (event.button !== 0 || (event.pointerType !== 'touch' && !event.isPrimary)) return;
    event.preventDefault();
    const token = ++revision;
    const contact = { start: event, latest: event, navigating: false, released: false };
    contacts.set(event.pointerId, contact);
    surface.setPointerCapture(event.pointerId);
    if (contacts.size > 1) {
      tool.cancel();
      for (const c of contacts.values()) if (!c.navigating) beginCamera(c, c.latest);
      return;
    }
    // A GPU hit can arrive after motion or even release. Replay the distance
    // from the real press, unless a newer gesture or cancellation superseded it.
    tool.down(event, () => {
      if (revision !== token || contact.navigating) return;
      tool.cancel();
      beginCamera(contact, contact.start);
      if (contact.latest !== contact.start) contact.camera?.handlePointerMove(contact.latest);
      if (contact.released) contact.camera?._endPointer(contact.start);
    });
  });
  surface.addEventListener('pointermove', event => {
    const contact = contacts.get(event.pointerId);
    if (contact) contact.latest = event;
    if (contact?.navigating) {
      contact.camera?.handlePointerMove(event);
    } else tool.move(event);
  });
  surface.addEventListener('pointerup', event => {
    const contact = contacts.get(event.pointerId);
    if (!contact) return;
    contacts.delete(event.pointerId);
    contact.released = true;
    contact.latest = event;
    if (contact.navigating) contact.camera?._endPointer(event);
    else tool.up(event);
    if (surface.hasPointerCapture(event.pointerId)) surface.releasePointerCapture(event.pointerId);
  });
  const lost = event => { if (contacts.has(event.pointerId)) cancel(); };
  surface.addEventListener('lostpointercapture', lost);
  surface.addEventListener('pointercancel', lost);
  win.addEventListener('blur', cancel);
  return {
    cancel,
    destroy() {
      cancel();
      win.removeEventListener('blur', cancel);
      offZoom();
      unbindCursor?.();
      surface.remove();
    },
  };
}
