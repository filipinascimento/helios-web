import { mountEdgeDragGesture } from './edgeDragGesture.js';
import { mountNodeMoveGesture } from './nodeMoveGesture.js';

// Put the new node on the plane through the camera's focus, including in a
// rotated 3D view and when a docked panel has inset the viewport.
export function positionOnFocusPlane(camera, rect, x, y) {
  if (!camera || !rect.width || !rect.height) throw new Error('The graph camera is not ready.');
  camera.updateMatrices();
  const clipX = 2 * x / rect.width - 1;
  const clipY = 1 - 2 * y / rect.height;
  if (camera.mode === '2d') {
    return [
      (clipX * camera.viewport.width / 2 - camera.pan2D[0]) / camera.zoom,
      (clipY * camera.viewport.height / 2 - camera.pan2D[1]) / camera.zoom,
      0,
    ];
  }
  const w = camera.projection === 'perspective' ? camera.distance : 1;
  const right = clipX * w / camera.projectionMatrix[0];
  const up = clipY * w / camera.projectionMatrix[5];
  return [0, 1, 2].map(i => camera.target[i] + camera.pan3D[i] + right * camera.right[i] + up * camera.up[i]);
}

const minusIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g stroke-linejoin="round"><path d="M2 2v16l4-4 3 6 3-1.5-3-6 6-.5Z" fill="#222" stroke="white"/><circle cx="17" cy="17" r="6" fill="#222" stroke="white"/><path d="M14 17h6" stroke="white" stroke-width="2"/></g></svg>';
const deleteCursor = 'url("data:image/svg+xml,' + encodeURIComponent(minusIcon) + '") 2 2, crosshair';

function requiresEditing(tool) {
  return tool === 'add-node' || tool === 'add-edge';
}

/** Owns canvas clicks while a graph editing or movement tool is armed. */
export class ToolbarEditor {
  constructor(helios, onChange) {
    this.helios = helios;
    this.onChange = onChange;
    this.tool = 'pointer';
    this.shift = false;
    this.revision = 0;
    this.queue = null;
    this.graphOff = [];
    this.onKey = event => {
      if (event.key === 'Escape') this.setTool('pointer');
      else this.setShift(event.shiftKey === true);
    };
    this.onBlur = () => { this.invalidatePicks(); this.setShift(false); };
    this.onPointer = event => this.setShift(event.shiftKey === true);
    this.onEditing = () => {
      if (!helios.editing() && requiresEditing(this.tool)) this.setTool('pointer');
    };
    this.onReplacement = () => this.bindGraph();
    helios.addEventListener('editing:changed', this.onEditing);
    helios.addEventListener('network:replaced', this.onReplacement);
  }

  setTool(tool) {
    if (!['pointer', 'add-node', 'add-edge', 'move-nodes'].includes(tool)) throw new RangeError('Unknown network editing tool');
    if (requiresEditing(tool) && !this.helios.editing()) throw new Error('Network editing is disabled');
    if (tool === this.tool) return;
    const previous = this.tool;
    this.invalidatePicks();
    this.edgeGesture?.destroy();
    this.edgeGesture = null;
    this.moveGesture?.destroy();
    this.moveGesture = null;
    this.tool = tool;
    if (previous === 'pointer') {
      this.canvas = this.helios._getInteractionCanvas();
      this.window = this.canvas.ownerDocument.defaultView;
      this.previousCursor = this.canvas.style.cursor;
      this.window.addEventListener('keydown', this.onKey);
      this.window.addEventListener('keyup', this.onKey);
      this.window.addEventListener('blur', this.onBlur);
      this.canvas.addEventListener('pointermove', this.onPointer, { passive: true });
      this.canvas.addEventListener('pointerenter', this.onPointer, { passive: true });
      // Uses click-only picking, including when selection and hover are disabled.
      this.releasePicking = this.helios._retainInspectorPicking();
      this.bindGraph();
    } else if (tool === 'pointer') {
      this.clearGraph();
      this.releasePicking();
      this.window.removeEventListener('keydown', this.onKey);
      this.window.removeEventListener('keyup', this.onKey);
      this.window.removeEventListener('blur', this.onBlur);
      this.canvas.removeEventListener('pointermove', this.onPointer);
      this.canvas.removeEventListener('pointerenter', this.onPointer);
      this.canvas.style.cursor = this.previousCursor;
      this.canvas = null;
      this.window = null;
      this.shift = false;
    }
    if (tool === 'add-edge') this.edgeGesture = mountEdgeDragGesture(this);
    if (tool === 'move-nodes') this.moveGesture = mountNodeMoveGesture(this.helios);
    this.changed();
  }

  invalidatePicks() {
    this.edgeGesture?.cancel();
    this.moveGesture?.cancel();
    this.revision++;
    this.queue = { tail: Promise.resolve(), count: 0, nodesRemoved: false, edgesRemoved: false };
    if (this.helios._picking?.gesture) this.helios._picking.gesture.firstNodeClick = null;
  }

  clearGraph() {
    for (const off of this.graphOff) off();
    this.graphOff = [];
    this.graph = null;
  }

  bindGraph() {
    if (this.tool === 'pointer' || this.graph === this.helios.network) return;
    this.clearGraph();
    this.invalidatePicks();
    const graph = this.graph = this.helios.network;
    const removed = ({ type, detail }) => {
      const own = this.removing;
      if (!own || own.queue !== this.queue || type !== own.type
        || detail.indices.length !== 1 || detail.indices[0] !== own.id) this.invalidatePicks();
    };
    const added = ({ type }) => {
      // A user callback may insert a replacement even inside the remove event.
      // Discard gestures captured before its insertion in that case.
      const queue = this.queue;
      if (queue.count && (type === 'nodes:added' ? queue.nodesRemoved : queue.edgesRemoved)) this.invalidatePicks();
    };
    this.graphOff = [
      graph.on('nodes:removed', removed), graph.on('edges:removed', removed),
      graph.on('nodes:added', added), graph.on('edges:added', added),
    ];
  }

  setShift(shift) {
    if (this.tool === 'move-nodes' || this.tool === 'pointer' || this.shift === shift) return;
    this.shift = shift;
    this.changed();
  }

  changed() {
    if (this.canvas) this.canvas.style.cursor = this.tool === 'move-nodes' ? 'grab' : (this.shift ? deleteCursor : 'crosshair');
    if (this.edgeGesture) this.edgeGesture.surface.style.cursor = this.canvas.style.cursor;
    this.onChange?.(this.tool, this.shift);
  }

  removeHit(graph, scope, id, queue) {
    // The current pick already finished. Later queued clicks have not sampled
    // the GPU yet and may safely pick the updated scene unless IDs are reused.
    const node = scope === 'node';
    if (node) queue.nodesRemoved = true;
    queue.edgesRemoved = true;
    this.removing = { type: node ? 'nodes:removed' : 'edges:removed', id, queue };
    try {
      if (node) graph.removeNodes([id]);
      else graph.removeEdges([id]);
    } finally {
      this.removing = null;
    }
  }

  click(x, y, rect, shift) {
    if (this.tool === 'pointer' || this.tool === 'move-nodes' || !this.helios.editing()) return;
    this.bindGraph();
    this.setShift(shift);
    const graph = this.graph;
    const revision = this.revision;
    const tool = this.tool;
    if (tool === 'add-node' && !shift) {
      this.helios.addNode({ position: positionOnFocusPlane(this.helios.renderer.camera, rect, x, y) });
      return;
    }

    const current = () => this.revision === revision && this.helios.network === graph && this.helios.editing();
    if (!shift) return;
    // Serialize Shift-click deletions so later picks see the updated graph.
    const queue = this.queue;
    queue.count++;
    const action = queue.tail.then(async () => {
      if (!current()) return;
      let hit;
      try {
        hit = await this.helios._pickInspectorTarget(x, y);
      } catch (error) {
        if (current()) throw error;
        return;
      }
      if (!current() || !hit) return;
      const scope = tool === 'add-edge' ? 'edge' : 'node';
      if (hit.kind !== scope) return;
      const exists = scope === 'edge' ? graph.hasEdgeIndex(hit.index) : graph.hasNodeIndex(hit.index);
      if (exists) this.removeHit(graph, scope, hit.index, queue);
    });
    // Surface errors to this caller while allowing subsequent gestures.
    const finish = () => {
      if (--queue.count === 0) {
        queue.nodesRemoved = false;
        queue.edgesRemoved = false;
      }
    };
    queue.tail = action.then(finish, finish);
    return action;
  }

  destroy() {
    this.setTool('pointer');
    this.helios.removeEventListener('editing:changed', this.onEditing);
    this.helios.removeEventListener('network:replaced', this.onReplacement);
  }
}
