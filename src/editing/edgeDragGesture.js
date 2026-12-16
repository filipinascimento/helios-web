import { HeliosLabelHost } from '../labels/HeliosLabelHost.js';
import { mountToolInput } from '../behaviors/toolNavigation.js';
import { NODE_POSITION_ATTRIBUTE } from '../pipeline/constants.js';

const svgNS = 'http://www.w3.org/2000/svg';

// A dark rim keeps both markers legible on light canvases. The broken ring
// distinguishes a valid drop target even when the two colors look similar.
function endpointRing(doc, role) {
  const group = doc.createElementNS(svgNS, 'g');
  group.setAttribute('data-edge-endpoint', role);
  group.setAttribute('pointer-events', 'none');
  group.setAttribute('fill', 'none');
  group.setAttribute('display', 'none');
  if (role === 'target') group.setAttribute('stroke-dasharray', '5 3');
  const rim = doc.createElementNS(svgNS, 'circle');
  rim.setAttribute('stroke', '#182734');
  rim.setAttribute('stroke-width', '4');
  const ink = rim.cloneNode();
  ink.setAttribute('stroke', role === 'source' ? '#86daff' : '#ffcc70');
  ink.setAttribute('stroke-width', '2');
  group.append(rim, ink);
  return {
    element: group,
    show(id, projected, gap) {
      if (!projected || projected.hardInvalid) {
        group.setAttribute('display', 'none');
        return;
      }
      group.setAttribute('data-node-id', id);
      group.setAttribute('transform', 'translate(' + projected.anchorX + ' ' + projected.anchorY + ')');
      const radius = Math.max(5, projected.screenRadiusPx) + gap;
      rim.setAttribute('r', radius);
      ink.setAttribute('r', radius);
      group.removeAttribute('display');
    },
  };
}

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
  const sourceRing = endpointRing(doc, 'source');
  const targetRing = endpointRing(doc, 'target');
  surface.append(halo, line, sourceRing.element, targetRing.element);
  let projector;

  let active = null;
  function clear() {
    const drag = active;
    active = null;
    if (!drag) return;
    h._interactionCursors?.set('gesture', null);
    win.cancelAnimationFrame(drag.frame);
    line.removeAttribute('d');
    halo.removeAttribute('d');
    sourceRing.show(null);
    targetRing.show(null);
  }
  function point(event, box) {
    return [(event.clientX - box.left) * h.size.width / box.width,
      (event.clientY - box.top) * h.size.height / box.height];
  }
  function draw(drag) {
    if (!drag.moved || drag.source == null || drag.released || !drag.anchor) return;
    h._interactionCursors?.set('gesture', editor.shift ? null : 'drawEdge');
    const path = 'M' + drag.anchor.join(' ') + 'L' + (drag.snap ?? drag.tip).join(' ');
    line.setAttribute('d', path);
    halo.setAttribute('d', path);
  }
  function fail(error, revision) {
    if (editor.revision !== revision) return;
    h.emit('editing:error', { error });
    console.error('Helios could not draw the new edge.', error);
  }
  // Sample at most the two endpoints. Both their projection and the drop
  // target can change under a stationary pointer while a layout runs.
  function schedule(drag) {
    drag.frame = win.requestAnimationFrame(time => track(drag, time).catch(error => {
      if (active === drag) { clear(); fail(error, drag.revision); }
    }));
  }
  async function track(drag, now) {
    if (now >= drag.nextSample) {
      drag.nextSample = now + 1000 / 30;
      const tip = drag.tip;
      let target = null;
      if (drag.moved && !editor.shift && drag.overGraph) {
        const hit = await h._sampleInspectorTarget(...tip, drag.previewPick);
        if (active !== drag) return;
        if (tip === drag.tip && hit?.kind === 'node') target = hit.index;
      }
      const ids = target == null || target === drag.source ? [drag.source] : [drag.source, target];
      const layout = h.layout();
      const runtime = h._interpolationRuntime;
      const rendered = runtime?.active && runtime.lastRenderedPositions;
      const version = layout?.positionDelegate?.version ?? h.network.getNodeAttributeVersion(NODE_POSITION_ATTRIBUTE);
      if (rendered) {
        drag.xyz = new Float32Array(ids.length * 3);
        ids.forEach((id, i) => drag.xyz.set(rendered.subarray(3 * id, 3 * id + 3), 3 * i));
        drag.version = null;
      } else if (!drag.xyz || drag.version !== version || drag.layout !== layout || drag.sampledTarget !== target) {
        drag.xyz = layout?.readNodePositions ? await layout.readNodePositions(ids)
          : (await h.snapshotNodePositions(ids)).positions;
        if (active !== drag) return;
        drag.version = version;
        drag.layout = layout;
      }
      drag.sampledTarget = target;
      const camera = h.renderer.camera;
      const frame = camera.getUniforms();
      projector ??= new HeliosLabelHost(h);
      const projected = projector.projectPositions(ids, drag.xyz, {
        viewProjection: frame.viewProjection, right: frame.right, viewport: h.size,
        mode: camera.mode, zoom: camera.zoom, style: h.renderer.graphLayer,
      });
      const source = projected.get(drag.source);
      sourceRing.show(drag.source, source, 3);
      drag.anchor = source && !source.hardInvalid ? [source.anchorX, source.anchorY] : null;
      const end = tip === drag.tip && !editor.shift ? projected.get(target) : null;
      targetRing.show(target, end, target === drag.source ? 8 : 3);
      drag.snap = end && !end.hardInvalid ? [end.anchorX, end.anchorY] : null;
      drag.targetRadius = end?.screenRadiusPx ?? 0;
      if (drag.anchor) draw(drag);
      else { line.removeAttribute('d'); halo.removeAttribute('d'); }
    }
    schedule(drag);
  }
  function update(drag, event, box) {
    drag.tip = point(event, box);
    drag.moved ||= Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= 4;
    drag.overGraph = surface.getRootNode().elementFromPoint(event.clientX, event.clientY) === surface;
    if (!drag.overGraph || editor.shift || (drag.snap && Math.hypot(drag.tip[0] - drag.snap[0], drag.tip[1] - drag.snap[1]) > drag.targetRadius)) {
      drag.snap = null;
      targetRing.show(null);
    }
    draw(drag);
  }
  function down(event, navigate) {
    clear();
    editor.setShift(event.shiftKey);
    const box = surface.getBoundingClientRect();
    const anchor = point(event, box);
    surface.setAttribute('viewBox', '0 0 ' + h.size.width + ' ' + h.size.height);
    const drag = active = {
      pointer: event.pointerId, revision: editor.revision, graph: h.network, previewPick: {}, nextSample: 0,
      startX: event.clientX, startY: event.clientY, tip: anchor, anchor, deleting: event.shiftKey, navigate,
    };
    if (drag.deleting) return;
    drag.pick = h._pickInspectorTarget(...anchor).then(hit => {
      if (hit?.kind !== 'node') { navigate(); return null; }
      if (active === drag && !drag.released) {
        drag.source = hit.index;
        draw(drag);
        schedule(drag);
      }
      return hit.index;
    });
    drag.pick.catch(error => { if (active === drag) { clear(); fail(error, drag.revision); } });
  }
  function move(event) {
    const drag = active;
    editor.setShift(event.shiftKey);
    if (drag?.pointer !== event.pointerId) return;
    update(drag, event, surface.getBoundingClientRect());
    if (drag.deleting && drag.moved) drag.navigate();
  }
  async function up(event) {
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
  }
  const input = mountToolInput(h, surface, { down, move, up, cancel: clear });
  return { surface, cancel: input.cancel, destroy: input.destroy };
}
