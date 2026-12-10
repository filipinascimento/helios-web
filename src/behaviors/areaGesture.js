const svgNS = 'http://www.w3.org/2000/svg';

// Mounted only while a tool is armed. The sibling overlay owns capture, so
// clicks and drags never reach the canvas camera or the ordinary pick handlers.
export function mountAreaGesture(selection, tool) {
  const helios = selection.context.helios;
  const { viewport, htmlOverlay } = helios.layers;
  const doc = viewport.ownerDocument;
  const surface = doc.createElementNS(svgNS, 'svg');
  surface.setAttribute('data-helios-area-tool', tool);
  surface.setAttribute('aria-label', tool === 'lasso' ? 'Lasso selection' : 'Rectangle selection');
  Object.assign(surface.style, {
    position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none',
    cursor: 'crosshair', userSelect: 'none', pointerEvents: 'all',
  });
  const shape = doc.createElementNS(svgNS, 'path');
  shape.setAttribute('fill', 'rgba(0, 140, 240, 0.2)');
  shape.setAttribute('fill-rule', 'evenodd');
  shape.setAttribute('stroke', '#258ce3');
  shape.setAttribute('stroke-width', '2');
  surface.appendChild(shape);
  viewport.insertBefore(surface, htmlOverlay);
  let pointerId = null;
  let dragged = false;
  // Allow a few CSS pixels of finger or mouse jitter to count as a tap.
  const tapSlop = 4;
  const movedFromStart = point => Math.hypot(point[0] - points[0][0], point[1] - points[0][1]) >= tapSlop;
  let points = [];
  let frame = null;
  const win = doc.defaultView;
  const position = event => {
    const box = surface.getBoundingClientRect();
    return [(event.clientX - box.left) * helios.size.width / box.width,
      (event.clientY - box.top) * helios.size.height / box.height];
  };
  const reset = () => {
    const captured = pointerId;
    pointerId = null;
    points = [];
    if (frame !== null) win.cancelAnimationFrame(frame);
    frame = null;
    shape.removeAttribute('d');
    if (captured !== null && surface.hasPointerCapture(captured)) surface.releasePointerCapture(captured);
  };
  const draw = () => {
    frame = null;
    const [x, y] = points[0];
    if (tool === 'rectangle') {
      const [x1, y1] = points[points.length - 1];
      shape.setAttribute('d', `M${x},${y}H${x1}V${y1}H${x}Z`);
    } else {
      shape.setAttribute('d', 'M' + points.map(p => p.join(',')).join('L') + 'Z');
    }
  };
  const keyDown = event => {
    if (event.key === 'Escape') selection.areaTool('off');
  };
  doc.addEventListener('keydown', keyDown);
  surface.addEventListener('pointerdown', event => {
    if (pointerId !== null) { reset(); return; }
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    pointerId = event.pointerId;
    points = [position(event)];
    dragged = false;
    surface.setPointerCapture(pointerId);
  });
  surface.addEventListener('pointermove', event => {
    if (event.pointerId !== pointerId) return;
    const point = position(event);
    dragged ||= movedFromStart(point);
    if (tool === 'rectangle') points[1] = point;
    else {
      const last = points[points.length - 1];
      if (Math.hypot(point[0] - last[0], point[1] - last[1]) < 2) return;
      points.push(point);
    }
    if (frame === null) frame = win.requestAnimationFrame(draw);
  });
  surface.addEventListener('pointerup', event => {
    if (event.pointerId !== pointerId) return;
    const start = points[0];
    const end = position(event);
    if (!dragged && !movedFromStart(end)) {
      reset();
      if (!event.shiftKey) selection.selectNodes([], { mode: 'replace' });
      return;
    }
    const rectangle = tool === 'rectangle';
    const area = rectangle ? { rectangle: [...start, ...end] } : { polygon: [...points, end] };
    const valid = rectangle ? Math.abs(start[0] - end[0]) >= 2 && Math.abs(start[1] - end[1]) >= 2
      : points.length >= 3;
    reset();
    if (!valid) return;
    const mode = event.altKey ? 'remove' : event.shiftKey ? 'add' : 'replace';
    selection.selectArea(area, { mode }).catch(error => {
      if (error.name === 'AbortError') return;
      helios.emit('selection:area-error', { error });
      console.error('Helios could not select the drawn area.', error);
    });
  });
  surface.addEventListener('pointercancel', event => { if (pointerId === event.pointerId) reset(); });
  surface.addEventListener('lostpointercapture', event => { if (pointerId === event.pointerId) reset(); });
  return () => {
    reset();
    doc.removeEventListener('keydown', keyDown);
    surface.remove();
  };
}
