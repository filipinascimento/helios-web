import { NODE_POSITION_ATTRIBUTE } from '../pipeline/constants.js';

/** @typedef {import('helios-network').default} HeliosNetwork */

export function withLogScaleBinding(binding) {
  return {
    type: 'number',
    scale: 'log',
    notation: 'scientific',
    inputStep: 'any',
    sliderStep: 0.01,
    ...binding,
  };
}

export function withVelocityRetentionBinding(binding) {
  return {
    label: 'Velocity retention',
    hint: 'Higher values keep more momentum; lower values damp faster.',
    ...binding,
  };
}

/**
 * Base class for layout algorithms.
 *
 * @public
 * @param {HeliosNetwork} network - Source graph.
 * @param {import('../pipeline/VisualAttributes.js').VisualAttributes} visuals
 * Visual attribute owner used by renderers.
 * @remarks Concrete implementations override lifecycle hooks to move nodes by
 * writing into `_helios_visuals_position`.
 */
export class Layout {
  constructor(network, visuals) {
    this.network = network;
    this.visuals = visuals;
    this.helios = null;
    this._updateRequested = true;
    this._updateListener = null;
    this._positionHandoffPending = false;
  }

  async initialize() {}

  shouldRun() {
    return !this._positionHandoffPending && this._updateRequested;
  }

  requestUpdate() {
    this._updateRequested = true;
  }

  step() {
    this._updateRequested = false;
    return false;
  }

  resize() {}

  setUpdateListener(listener) {
    this._updateListener = listener;
  }

  emitUpdate(payload) {
    if (typeof this._updateListener === 'function') {
      this._updateListener(payload);
    }
  }

  /**
   * The parameters of the layout, for an interface that shows and changes
   * them. A layout of a host overrides it.
   *
   * @public
   * @returns {{ key: string, label: string, dynamic: boolean, bindings: object[] }}
   * `key` names the algorithm and `dynamic` says whether it runs by itself.
   * Each binding describes one parameter: `{ key, label, type, get, set,
   * hint, min, max, step, scale, inputMin, inputMax, sliderMin, sliderMax,
   * options, format, history, group }`. `type` is `'number'`, `'boolean'`,
   * `'select'` or `'display'` (a value that is shown and not set). `min` and
   * `max` are the range of the slider and, without `inputMin` and
   * `inputMax`, the limits of the value. `group` is optional and says where
   * a panel shows the parameter: `'forces'`, `'temperature'`, `'solver'` or
   * `'components'`. A binding without one is placed by its label.
   */
  getParameterBindings() {
    return {
      key: 'static',
      label: this.constructor?.name ?? 'Layout',
      dynamic: false,
      bindings: [],
    };
  }

  reheat(reason = 'layout') {
    this.requestUpdate();
    this.helios?._wakeLayoutIfIdle?.(reason);
    return this;
  }

  isPositionHandoffPending() {
    return this._positionHandoffPending === true;
  }

  beginPositionHandoff() {
    this._positionHandoffPending = true;
    this._updateRequested = false;
    return this;
  }

  completePositionHandoff(snapshot = null, options = {}) {
    const wrote = this.seedFromPositionSnapshot(snapshot, options);
    this._positionHandoffPending = false;
    if (options.requestUpdate !== false) {
      this.requestUpdate();
    }
    return wrote;
  }

  seedFromPositionSnapshot(snapshot, options = {}) {
    if (!(snapshot instanceof Float32Array) || snapshot.length <= 0) return false;

    let wrote = false;
    let writtenView = null;
    const writeSnapshot = (view) => {
      if (!view || !Number.isFinite(view.length) || view.length <= 0) return false;
      const count = Math.min(view.length, snapshot.length);
      if (count <= 0) return false;
      view.set(snapshot.subarray(0, count), 0);
      writtenView ??= view;
      return true;
    };
    const apply = () => {
      const visualView = this.visuals?.nodePositions ?? null;
      const networkView = this.network?.getNodeAttributeBuffer?.(NODE_POSITION_ATTRIBUTE)?.view ?? null;
      const wroteVisual = writeSnapshot(visualView);
      const wroteNetwork = networkView && networkView !== visualView
        ? writeSnapshot(networkView)
        : false;
      wrote = wroteVisual || wroteNetwork;
    };

    const withVisualAccess = typeof this.visuals?.withBufferAccess === 'function'
      ? (fn) => this.visuals.withBufferAccess(fn)
      : (fn) => fn();
    const withNetworkAccess = typeof this.network?.withBufferAccess === 'function'
      ? (fn) => this.network.withBufferAccess(fn)
      : (fn) => fn();
    withNetworkAccess(() => withVisualAccess(apply));

    if (!wrote) return false;
    this.visuals?.markPositionsDirty?.();
    if (options.emitUpdate !== false) {
      this.emitUpdate({
        positions: writtenView ?? snapshot,
        timestamp: performance.now(),
        layoutElapsedMs: 0,
      });
    }
    return true;
  }

  dispose() {}
}

/**
 * Keeps nodes at their current positions. Useful as a default fallback when no
 * dynamic layout is configured yet.
 */
/**
 * Layout that keeps existing node positions fixed.
 *
 * @public
 * @param {HeliosNetwork} network - Source graph.
 * @param {import('../pipeline/VisualAttributes.js').VisualAttributes} visuals
 * Visual attribute owner.
 * @param {object} [options] - Static bounds and sizing options.
 */
export class StaticLayout extends Layout {
  constructor(network, visuals, options = {}) {
    super(network, visuals);
    this.bounds = options.bounds ?? [0, 0, 1, 1];
  }

  initialize() {
    const apply = () => {
      const activeNodes = this.network?.nodeIndices || [];
      const positions = this.visuals.nodePositions;
      const [minX, minY, maxX, maxY] = this.bounds;
      const width = Math.max(1, maxX - minX);
      const height = Math.max(1, maxY - minY);

      for (let n = 0; n < activeNodes.length; n += 1) {
        const node = activeNodes[n];
        const offset = node * 3;
        const x = positions[offset];
        const y = positions[offset + 1];
        if (Number.isFinite(x) && Number.isFinite(y)) {
          continue;
        }
        positions[offset] = minX + (width * Math.random());
        positions[offset + 1] = minY + (height * Math.random());
        positions[offset + 2] = 0;
      }
      this._updateRequested = false;
      this.emitUpdate({ positions });
    };
    if (typeof this.visuals?.withBufferAccess === 'function') {
      this.visuals.withBufferAccess(apply);
    } else {
      apply();
    }
  }

  getParameterBindings() {
    return {
      key: 'static',
      label: 'Static',
      dynamic: false,
      bindings: [],
    };
  }
}

/** Shared handoff between the WASM position column and a worker tick. @internal */
export class WorkerPositionLayout extends Layout {
  _trackWorkerNetwork() {
    const base = this.network?.__heliosBaseNetwork ?? this.network;
    if (this._observedNetwork === base) return;
    this._unsubscribeRemoved?.();
    this._observedNetwork = base;
    this._unsubscribeRemoved = base?.on?.('nodes:removed', ({ detail }) => {
      // A removed slot could be added back before the next tick, even if the
      // active count is unchanged. Add-only edits need no separate transfer.
      if (this.worker && this._lastTickBase === base && detail.indices?.length) {
        const ids = Uint32Array.from(detail.indices);
        this.worker.postMessage({ type: 'removed', ids }, [ids.buffer]);
      }
      if (!this._pins?.size) return;
      const removed = Array.from(this._pins.keys()).filter(id => !base.hasNodeIndex(id));
      if (removed.length) this.setNodeConstraints(new Map(), removed);
    });
  }

  /** Replace fixed world positions. An optional list limits reconciliation to the edited IDs.
   * @param {Map<number, ArrayLike<number>>} pins
   * @param {Iterable<number>} [changedIds]
   */
  setNodeConstraints(pins, changedIds) {
    if (!pins.size && !this._pins?.size) return;
    this._trackWorkerNetwork();
    this._pins ??= new Map();
    const ids = changedIds ?? new Set([...this._pins.keys(), ...pins.keys()]);
    const changes = [];
    for (const id of ids) {
      const old = this._pins.get(id);
      const next = pins.get(id);
      if (!next && !old) continue;
      if (old && next && old.every((value, axis) => value === next[axis])) continue;
      const position = next ? [next[0], next[1], next[2]] : null;
      if (position) this._pins.set(id, position);
      else this._pins.delete(id);
      changes.push([id, position]);
      if (this.pending) (this._editedDuringTick ??= new Set()).add(id);
    }
    if (!changes.length) return;
    if (!this._pins.size) this._pins = null;
    this.worker?.postMessage({ type: 'constraints', changes });
    // Direct layout callers can pin while the Scheduler is paused. The editor
    // normally writes the coordinate before calling us, avoiding a second upload.
    let wrote = false;
    const apply = () => {
      const view = this.visuals?.nodePositions;
      for (const [id, xyz] of changes) {
        const start = id * 3;
        if (!xyz || !view || start + 2 >= view.length) continue;
        if (xyz.every((v, i) => view[start + i] === Math.fround(v))) continue;
        view.set(xyz, start);
        wrote = true;
      }
    };
    if (this.visuals?.withBufferAccess) this.visuals.withBufferAccess(apply);
    else apply();
    if (wrote) {
      this.visuals?.markPositionsDirty?.();
      this.helios?.scheduler?.requestRender?.();
    }
  }

  _startWorkerTick() {
    this._trackWorkerNetwork();
    const versions = this.network.getTopologyVersions?.();
    const changedView = this._lastTickNetwork !== this.network;
    let topology;
    if (changedView || this._lastNodeRevision !== versions?.node || this._lastEdgeRevision !== versions?.edge) {
      topology = {
        nodesChanged: changedView || this._lastNodeRevision !== versions?.node,
        edgesChanged: changedView || this._lastEdgeRevision !== versions?.edge,
        newNetwork: this._lastTickBase !== this._observedNetwork,
      };
    }
    this._lastTickBase = this._observedNetwork;
    this._lastTickNetwork = this.network;
    this._lastNodeRevision = versions?.node;
    this._lastEdgeRevision = versions?.edge;
    this.pending = true;
    return topology;
  }

  _acceptWorkerPositions(positions) {
    this.pending = false;
    const edits = this._editedDuringTick;
    this._editedDuringTick = null;
    // Removing and re-adding a node can reuse its slot before a reply arrives.
    if (this._lastTickNetwork && (this._lastTickNetwork !== this.network
      || this._lastNodeRevision !== this.network.getTopologyVersions?.()?.node)) return null;
    let view;
    const apply = () => {
      view = this.visuals.nodePositions;
      if (edits) {
        for (const id of edits) {
          const start = id * 3;
          if (start + 3 <= Math.min(view.length, positions.length)) {
            positions.set(view.subarray(start, start + 3), start);
          }
        }
      }
      view.set(positions.length <= view.length ? positions : positions.subarray(0, view.length));
    };
    if (this.visuals?.withBufferAccess) this.visuals.withBufferAccess(apply);
    else apply();
    return view;
  }

  _initializeWorker(worker) {
    this.worker = worker;
    this._trackWorkerNetwork();
    worker.onmessage = ({ data }) => {
      if (worker === this.worker) this.handleMessage(data);
    };
    if (this._pins?.size) worker.postMessage({ type: 'constraints', changes: Array.from(this._pins) });
  }

  dispose() {
    this._unsubscribeRemoved?.();
    this._observedNetwork = null;
    this._lastTickNetwork = null;
    this._lastTickBase = null;
    this._editedDuringTick = null;
    this._pins = null;
    this.pending = false;
    this.worker?.terminate();
    this.worker = null;
  }
}

/**
 * Worker-backed force or jitter layout.
 *
 * @public
 * @param {HeliosNetwork} network - Source graph.
 * @param {import('../pipeline/VisualAttributes.js').VisualAttributes} visuals
 * Visual attribute owner.
 * @param {object} [options] - Worker layout options such as layout kind, mode,
 * force constants, and sampling settings.
 */
export class WorkerLayout extends WorkerPositionLayout {
  constructor(network, visuals, options = {}) {
    super(network, visuals);
    this.worker = null;
    this.options = { center: [0, 0, 0], ...options };
    this.pending = false;
    this.lastUpdate = 0;
  }

  async initialize() {
    this._initializeWorker(new Worker(new URL('../workers/layoutWorker.js', import.meta.url), {
      type: 'module',
    }));
    this.worker.postMessage({
      type: 'init',
      nodeCount: this.network.nodeCapacity,
      options: this.options,
    });
  }

  shouldRun() {
    return !this.isPositionHandoffPending() && !this.pending;
  }

  step() {
    if (!this.worker || this.pending) {
      return false;
    }
    const now = performance.now();
    const topology = this._startWorkerTick();
    let positionsCopy = null;
    const snapshot = () => {
      positionsCopy = new Float32Array(this.visuals.nodePositions);
    };
    if (typeof this.visuals?.withBufferAccess === 'function') {
      this.visuals.withBufferAccess(snapshot);
    } else {
      snapshot();
    }
    const { nodeIndices, edges } = this.buildGraphPayload();
    this.worker.postMessage(
      {
        type: 'tick',
        ...topology,
        timestamp: now,
        positions: positionsCopy,
        nodeIndices,
        edges,
      },
      [positionsCopy.buffer],
    );
    this.lastUpdate = now;
    return false;
  }

  handleMessage(message) {
    if (message?.type === 'positions' && message.positions instanceof Float32Array) {
      const view = this._acceptWorkerPositions(message.positions);
      if (!view) return false;
      this.pending = false;
      this._updateRequested = false;
      // Inform downstream consumers that position-dependent buffers changed.
      this.visuals?.markPositionsDirty?.();
      if (view) {
        const layoutTimestamp = performance.now();
        this.emitUpdate({ positions: view, timestamp: layoutTimestamp });
      }
      return true;
    }
    if (message?.type === 'ready') {
      this._updateRequested = true;
    }
    return false;
  }

  setSettings(next = {}, { reheat = false, reason = 'layout-settings' } = {}) {
    if (!next || typeof next !== 'object') return this;
    this.options = {
      ...this.options,
      ...next,
      center: Array.isArray(next.center) ? next.center.slice(0, 3) : this.options.center,
    };
    if (this.worker) {
      this.worker.postMessage({
        type: 'settings',
        options: this.options,
      });
    }
    if (reheat) {
      this.reheat(reason);
    } else {
      this.requestUpdate();
    }
    return this;
  }

  getParameterBindings() {
    const layoutMode = String(this.options?.layout ?? 'force3d').toLowerCase();
    if (layoutMode === 'jitter') {
      return {
        key: 'worker:jitter',
        label: 'Jitter (worker)',
        dynamic: true,
        bindings: [
          {
            key: 'jitter',
            group: 'forces',
            label: 'Jitter',
            type: 'number',
            min: 0,
            max: 20,
            step: 0.1,
            get: () => Number(this.options.jitter ?? 3),
            set: (value) => this.setSettings({ jitter: value }, { reheat: true }),
          },
        ],
      };
    }

    return {
      key: 'worker:force3d',
      label: 'Force (worker)',
      dynamic: true,
      bindings: [
        {
          key: 'repulsionStrategy',
          group: 'forces',
          label: 'Repulsion',
          type: 'select',
          options: [
            { value: 'barnes-hut', label: 'Barnes-Hut' },
            { value: 'negative', label: 'Negative sampling' },
            { value: 'full', label: 'All pairs' },
          ],
          get: () => String(this.options.repulsionStrategy ?? 'barnes-hut'),
          set: (value) => this.setSettings({ repulsionStrategy: value }, { reheat: true }),
        },
        {
          key: 'negativeSampling',
          group: 'solver',
          label: 'Extra negatives',
          type: 'boolean',
          get: () => Boolean(this.options.negativeSampling),
          set: (value) => this.setSettings({ negativeSampling: value }, { reheat: true }),
        },
        {
          key: 'negativesPerNode',
          group: 'solver',
          label: 'Negatives / node',
          type: 'number',
          min: 1,
          max: 256,
          step: 1,
          get: () => Number(this.options.negativesPerNode ?? 48),
          set: (value) => this.setSettings({ negativesPerNode: value }, { reheat: true }),
        },
        {
          key: 'repulsionExponent',
          group: 'solver',
          label: 'Repulsion exp.',
          type: 'number',
          min: 0.1,
          max: 4,
          step: 0.05,
          get: () => Number(this.options.repulsionExponent ?? 2),
          set: (value) => this.setSettings({ repulsionExponent: value }, { reheat: true }),
        },
        {
          key: 'attractionExponent',
          group: 'solver',
          label: 'Attraction exp.',
          type: 'number',
          min: 0.1,
          max: 4,
          step: 0.05,
          get: () => Number(this.options.attractionExponent ?? 1),
          set: (value) => this.setSettings({ attractionExponent: value }, { reheat: true }),
        },
        {
          key: 'kRepulsion',
          group: 'forces',
          ...withLogScaleBinding({
            label: 'Repulsion',
            min: 0.06,
            max: 600,
          }),
          get: () => Number(this.options.kRepulsion ?? 6),
          set: (value) => this.setSettings({ kRepulsion: value }, { reheat: true }),
        },
        {
          key: 'kAttraction',
          group: 'forces',
          ...withLogScaleBinding({
            label: 'Attraction',
            min: 0.000035,
            max: 0.35,
          }),
          get: () => Number(this.options.kAttraction ?? 0.0035),
          set: (value) => this.setSettings({ kAttraction: value }, { reheat: true }),
        },
        {
          key: 'kGravity',
          group: 'forces',
          ...withLogScaleBinding({
            label: 'Gravity',
            min: 0.000005,
            max: 0.05,
            inputMin: 0,
          }),
          get: () => Number(this.options.kGravity ?? 0.0005),
          set: (value) => this.setSettings({ kGravity: value }, { reheat: true }),
        },
        {
          key: 'epsilon',
          group: 'solver',
          label: 'Softening',
          type: 'number',
          min: 0.001,
          max: 5,
          step: 0.01,
          get: () => Number(this.options.epsilon ?? 0.25),
          set: (value) => this.setSettings({ epsilon: value }, { reheat: true }),
        },
        {
          key: 'minDistance',
          group: 'solver',
          label: 'Min distance',
          type: 'number',
          min: 0.001,
          max: 10,
          step: 0.01,
          get: () => Number(this.options.minDistance ?? 0.25),
          set: (value) => this.setSettings({ minDistance: value }, { reheat: true }),
        },
        {
          key: 'maxForce',
          group: 'solver',
          label: 'Max force',
          type: 'number',
          min: 0.1,
          max: 100,
          step: 0.1,
          get: () => Number(this.options.maxForce ?? 50),
          set: (value) => this.setSettings({ maxForce: value }, { reheat: true }),
        },
        {
          key: 'maxStep',
          group: 'solver',
          label: 'Max step',
          type: 'number',
          min: 0.01,
          max: 10,
          step: 0.01,
          get: () => Number(this.options.maxStep ?? 3),
          set: (value) => this.setSettings({ maxStep: value }, { reheat: true }),
        },
        {
          key: 'eta',
          group: 'solver',
          label: 'Eta',
          type: 'number',
          min: 0.001,
          max: 1,
          step: 0.001,
          get: () => Number(this.options.eta ?? 0.04),
          set: (value) => this.setSettings({ eta: value }, { reheat: true }),
        },
        withVelocityRetentionBinding({
          key: 'damping',
          group: 'temperature',
          type: 'number',
          min: 0,
          max: 1,
          step: 0.001,
          get: () => Number(this.options.damping ?? 0.9),
          set: (value) => this.setSettings({ damping: value }, { reheat: true }),
        }),
        {
          key: 'theta',
          group: 'solver',
          label: 'Theta',
          type: 'number',
          min: 0.1,
          max: 1.5,
          step: 0.01,
          get: () => Number(this.options.theta ?? 0.6),
          set: (value) => this.setSettings({ theta: value }, { reheat: true }),
        },
        {
          key: 'leafSize',
          group: 'solver',
          label: 'Leaf size',
          type: 'number',
          min: 1,
          max: 128,
          step: 1,
          get: () => Number(this.options.leafSize ?? 16),
          set: (value) => this.setSettings({ leafSize: value }, { reheat: true }),
        },
        {
          key: 'recenter',
          group: 'solver',
          label: 'Recenter',
          type: 'boolean',
          get: () => this.options.recenter !== false,
          set: (value) => this.setSettings({ recenter: value }),
        },
      ],
    };
  }

  resize(size) {
    if (!this.worker || !size) return;
    const center =
      Array.isArray(this.options.center) && this.options.center.length >= 2
        ? this.options.center
        : [0, 0, 0];
    this.worker.postMessage({
      type: 'resize',
      center,
    });
  }

  buildGraphPayload() {
    return this.network.withBufferAccess(() => {
      const nodeIndices = this.network.nodeIndices.slice();
      const edgeIndices = this.network.edgeIndices;
      const edgesView = this.network.edgesView;
      const edges = new Uint32Array(edgeIndices.length * 2);
      for (let i = 0; i < edgeIndices.length; i += 1) {
        const id = edgeIndices[i];
        const base = id * 2;
        edges[i * 2] = edgesView[base];
        edges[i * 2 + 1] = edgesView[base + 1];
      }
      return { nodeIndices, edges };
    }, { nodeIndices: true, edgeIndices: true, edgesView: true });
  }
}
