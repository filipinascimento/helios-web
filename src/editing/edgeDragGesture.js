import { NODE_POSITION_ATTRIBUTE } from '../pipeline/constants.js';

const svgNS = 'http://www.w3.org/2000/svg';

/** Own the pointer while Add edge is armed so drawing a connection never pans the graph. */
export function mountEdgeDragGesture(editor) {
  const h = editor.helios;
  const { viewport, htmlOverlay } = h.layers;
  const doc = viewport.ownerDocument;
  const win = doc.defaultView;
  const surface = doc.createElementNS(svgNS, 'svg');
  surface.setAttribute('aria-hidden', 'true');
  surface.setAttribute('data-helios-edge-tool', '');
  Object.assign(surface.style, {
    position: 'absolute', inset: '0', width: '100%', height: '100%',
    pointerEvents: 'all', touchAction: 'none', userSelect: 'none',
  });
  viewport.insertBefore(surface, htmlOverlay);
  const line = doc.createElementNS(svgNS, 'path');
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke-linecap', 'round');
  line.setAttribute('pointer-events', 'none');
  const halo = line.cloneNode();
  halo.setAttribute('stroke', '#182734');
  halo.setAttribute('stroke-width', '4');
  line.setAttribute('stroke', '#86daff');
  line.setAttribute('stroke-width', '2');
  surface.append(halo, line);

  let active = null;
  function clear() {
    const drag = active;
    active = null;
    if (!drag) return;
    win.cancelAnimationFrame(drag.frame);
    line.removeAttribute('d');
    halo.removeAttribute('d');
    if (surface.hasPointerCapture(drag.pointer)) surface.releasePointerCapture(drag.pointer);
  }
  function point(event, box) {
    return [(event.clientX - box.left) * h.size.width / box.width,
      (event.clientY - box.top) * h.size.height / box.height];
  }
  function draw(drag) {
    if (!drag.moved || drag.source == null || drag.released || !drag.anchor) return;
    const path = 'M' + drag.anchor.join(' ') + 'L' + drag.tip.join(' ');
    line.setAttribute('d', path);
    halo.setAttribute('d', path);
  }
  function fail(error, revision) {
    if (editor.revision !== revision) return;
    h.emit('editing:error', { error });
    console.error('Helios could not draw the new edge.', error);
  }
  // Sample only the source, with at most one read in flight. A moving layout
  // can advance under a stationary pointer; the free endpoint stays at the pointer.
  async function trackSource(drag) {
    const layout = h.layout();
    const interpolation = h._interpolationRuntime;
    const rendered = interpolation?.active && interpolation.lastRenderedPositions;
    const offset = drag.source * 3;
    const version = layout?.positionDelegate?.version ?? h.network.getNodeAttributeVersion(NODE_POSITION_ATTRIBUTE);
    if (rendered) {
      drag.xyz = rendered.subarray(offset, offset + 3);
      drag.version = null;
    } else if (!drag.xyz || drag.version !== version || drag.layout !== layout) {
      drag.xyz = layout?.readNodePositions ? await layout.readNodePositions([drag.source])
        : (await h.snapshotNodePosition(drag.source)).position;
      drag.version = version;
      drag.layout = layout;
    }
    if (active !== drag || drag.released) return;
    const xyz = drag.xyz;
    const m = h.renderer.camera.getUniforms().viewProjection;
    const clip = i => m[i] * xyz[0] + m[i + 4] * xyz[1] + m[i + 8] * xyz[2] + m[i + 12];
    const w = clip(3);
    if (w > 0) {
      drag.anchor = h.renderer.unprojectFromClip([clip(0) / w, clip(1) / w]);
      draw(drag);
    } else {
      drag.anchor = null;
      line.removeAttribute('d');
      halo.removeAttribute('d');
    }
    drag.frame = win.requestAnimationFrame(() => track(drag));
  }
  function track(drag) {
    trackSource(drag).catch(error => {
      if (active === drag) { clear(); fail(error, drag.revision); }
    });
  }
  function startPreview(drag) {
    if (!drag.moved || drag.source == null || drag.tracking) return;
    drag.tracking = true;
    track(drag);
  }
  function update(drag, event, box) {
    drag.tip = point(event, box);
    drag.moved ||= Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= 4;
    draw(drag);
    startPreview(drag);
  }
  surface.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    clear();
    editor.setShift(event.shiftKey);
    const box = surface.getBoundingClientRect();
    const anchor = point(event, box);
    surface.setAttribute('viewBox', '0 0 ' + h.size.width + ' ' + h.size.height);
    const drag = active = {
      pointer: event.pointerId, revision: editor.revision, graph: h.network,
      startX: event.clientX, startY: event.clientY, tip: anchor, anchor, deleting: event.shiftKey,
    };
    surface.setPointerCapture(drag.pointer);
    if (drag.deleting) return;
    drag.pick = h._pickInspectorTarget(...anchor).then(hit => {
      if (hit?.kind !== 'node') return null;
      if (active === drag && !drag.released) {
        drag.source = hit.index;
        draw(drag);
        startPreview(drag);
      }
      return hit.index;
    });
    drag.pick.catch(error => { if (active === drag) { clear(); fail(error, drag.revision); } });
  });
  surface.addEventListener('pointermove', event => {
    const drag = active;
    editor.setShift(event.shiftKey);
    if (drag?.pointer === event.pointerId) update(drag, event, surface.getBoundingClientRect());
  });
  surface.addEventListener('pointerup', async event => {
    const drag = active;
    if (drag?.pointer !== event.pointerId) return;
    const box = surface.getBoundingClientRect();
    update(drag, event, box);
    drag.released = true;
    clear();
    if (surface.getRootNode().elementFromPoint(event.clientX, event.clientY) !== surface) return;
    const valid = () => drag.revision === editor.revision && h.network === drag.graph && h.editing();
    try {
      if (drag.deleting) {
        if (!drag.moved && event.shiftKey) await editor.click(...drag.tip, box, true);
        return;
      }
      if (!drag.moved || event.shiftKey) return;
      const source = await drag.pick;
      if (source == null || !valid()) return;
      const hit = await h._pickInspectorTarget(...drag.tip);
      if (valid() && hit?.kind === 'node' && drag.graph.hasNodeIndex(source) && drag.graph.hasNodeIndex(hit.index)) {
        h.addEdge(source, hit.index);
      }
    } catch (error) { fail(error, drag.revision); }
  });
  const cancelPointer = event => { if (active?.pointer === event.pointerId) clear(); };
  surface.addEventListener('pointercancel', cancelPointer);
  surface.addEventListener('lostpointercapture', cancelPointer);
  return { surface, cancel: clear, destroy() { clear(); surface.remove(); } };
}
