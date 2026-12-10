import { NODE_POSITION_ATTRIBUTE } from '../pipeline/constants.js';
import { StaticLayout } from '../layouts/Layout.js';
import { bumpAttributeRange } from '../rendering/resources/AttributeUploadRanges.js';

/** A view's persistent pins and at most one drag, all keyed by stable network IDs. */
export class NodeMoveController {
  constructor(helios) {
    this.helios = helios;
    this.network = helios.network;
    this.pins = new Map();
    this.drag = null;
  }

  async begin(nodeIds) {
    const h = this.helios;
    this.cancel();
    if (!h.editing() || h._pendingLayoutHandoff) return null;
    const ids = Uint32Array.from(nodeIds);
    if (!ids.length || ids.some(id => !this.network.hasNodeIndex(id))) return null;
    const layout = h._layout;
    if (layout && !(layout instanceof StaticLayout) && !layout.setNodeConstraints) {
      throw new Error('This layout must implement setNodeConstraints() to move nodes.');
    }
    const drag = { ids, layout, positions: null, held: null };
    this.drag = drag;
    try {
      // GPU layout state lives on the device. Sample just the grabbed IDs once.
      const positions = layout?.readNodePositions ? await layout.readNodePositions(ids) : this.readDisplayed(ids);
      if (this.drag !== drag) return null;
      if (positions?.length !== ids.length * 3 || !positions.every(Number.isFinite)) {
        throw new Error('Could not read the current positions of the dragged nodes.');
      }
      drag.positions = positions;
      drag.held = new Map(this.pins);
      for (let i = 0; i < ids.length; i++) {
        const k = i * 3;
        drag.held.set(ids[i], [positions[k], positions[k + 1], positions[k + 2]]);
      }
      h._stopCameraControlPoseInterpolation?.();
      h._resetInterpolationRuntime?.();
      this.apply(drag.held, ids, true);
      return {
        positions,
        move: delta => this.move(drag, delta),
        finish: lock => this.finish(drag, lock),
        cancel: () => { if (this.drag === drag) this.cancel(); },
      };
    } catch (error) {
      if (this.drag !== drag) return null;
      this.cancel();
      throw error;
    }
  }

  readDisplayed(ids) {
    const positions = new Float32Array(ids.length * 3);
    const runtime = this.helios._interpolationRuntime;
    this.network.withBufferAccess(() => {
      const view = this.network.getNodeAttributeBuffer(NODE_POSITION_ATTRIBUTE).view;
      const displayed = runtime?.active && runtime.lastRenderedPositions;
      for (let i = 0; i < ids.length; i++) {
        const offset = ids[i] * 3;
        const source = displayed && displayed.length >= offset + 3 ? displayed : view;
        positions.set(source.subarray(offset, offset + 3), i * 3);
      }
    });
    return positions;
  }

  move(drag, delta) {
    if (this.drag !== drag || delta.length !== 3 || !delta.every(Number.isFinite)) return;
    const { ids, positions, held } = drag;
    for (let i = 0; i < ids.length; i++) {
      const k = i * 3;
      const xyz = held.get(ids[i]);
      xyz[0] = positions[k] + delta[0];
      xyz[1] = positions[k + 1] + delta[1];
      xyz[2] = positions[k + 2] + delta[2];
    }
    this.apply(held, ids, !drag.layout?.readNodePositions);
  }

  writePositions(held, ids) {
    if (!ids.length) return;
    let min = Infinity;
    let max = -1;
    this.network.withBufferAccess(() => {
      const view = this.network.getNodeAttributeBuffer(NODE_POSITION_ATTRIBUTE).view;
      for (const id of ids) {
        view.set(held.get(id), id * 3);
        min = Math.min(min, id);
        max = Math.max(max, id);
      }
    });
    bumpAttributeRange(this.network, 'node', NODE_POSITION_ATTRIBUTE, min, max + 1, ids);
  }

  apply(held, ids, write) {
    if (write) this.writePositions(held, ids);
    this.helios._layout?.setNodeConstraints?.(held, ids);
    this.helios.scheduler?.requestGeometry?.();
    this.helios.scheduler?.requestRender?.();
  }

  finish(drag, lock) {
    if (this.drag !== drag) return;
    const { held, ids } = drag;
    this.writePositions(held, ids);
    this.drag = null;
    if (lock) {
      this.pins = held;
    } else {
      for (const id of ids) this.pins.delete(id);
      this.apply(this.pins, ids, false);
    }
    const h = this.helios;
    if (h.scheduler?.getLayoutState?.() !== 'stopped' && !(h._layout instanceof StaticLayout)) {
      h._requestLayoutReheat('node-move');
      h._wakeLayoutIfIdle('node-move');
    }
    h.storage?.markNetworkDirty?.('node-move');
  }

  cancel() {
    const drag = this.drag;
    this.drag = null;
    if (!drag?.held) return;
    // A node can be removed while a readback or pointer gesture is pending.
    // Restore only surviving rows, then release exactly the temporary holds.
    const remaining = drag.ids.filter(id => this.network.hasNodeIndex(id));
    const restored = new Map(this.pins);
    let offset = 0;
    for (const id of drag.ids) {
      if (this.network.hasNodeIndex(id)) {
        restored.set(id, this.pins.get(id) ?? drag.positions.subarray(offset, offset + 3));
      }
      offset += 3;
    }
    this.apply(restored, remaining, true);
    this.apply(this.pins, drag.ids, false);
  }

  removed(ids) {
    let changed = false;
    for (const id of ids) {
      if (this.pins.delete(id)) changed = true;
      this.drag?.held?.delete(id);
    }
    if (this.drag && this.drag.ids.some(id => !this.network.hasNodeIndex(id))) this.cancel();
    else if (changed) this.apply(this.drag?.held ?? this.pins, ids, false);
  }

  restorePins() {
    if (!this.pins.size) return;
    this.apply(this.pins, Uint32Array.from(this.pins.keys()), true);
  }
}
