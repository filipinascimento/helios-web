import { createLabelMapping } from '../labels/labelMappings.js';
import { Behavior } from './Behavior.js';
import { HeliosLabelHost } from '../labels/HeliosLabelHost.js';
import { LabelSystem } from '../labels/LabelSystem.js';
import { MAX_LABEL_OFFSET_PX, normalizeLabelOffsetPx } from '../labels/labelTypes.js';
import { DEFAULT_HOVER_LABEL_STYLE, DEFAULT_SELECTED_LABEL_STYLE, DEFAULT_HIGHLIGHTED_LABEL_STYLE,
  normalizeLabelStyle, normalizeLabelFontWeight } from '../labels/labelStyles.js';

const DEFAULT_LABEL_CONFIG = Object.freeze({
  mode: 'selected-only',
  source: null,
  sourceVersion: 0,
  maxVisible: 120,
  minScreenRadiusPx: 0,
  stability: 'balanced',
  responsiveness: 'balanced',
  fallbackSources: Object.freeze(['Label', 'Name', '$id']),
  fontFamily: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif',
  fontSizeScale: 1,
  fontWeight: 'normal',
  hoverStyle: DEFAULT_HOVER_LABEL_STYLE,
  selectedStyle: DEFAULT_SELECTED_LABEL_STYLE,
  highlightedStyle: DEFAULT_HIGHLIGHTED_LABEL_STYLE,
  fill: '#f4f7ff',
  outlineColor: '#001426cc',
  outlineWidth: 2,
  offsetPx: 4,
  maxChars: 45,
  maxRows: 2,
});

function normalizeMode(value, fallback = DEFAULT_LABEL_CONFIG.mode) {
  const raw = String(value ?? fallback).trim().toLowerCase();
  if (raw === 'off' || raw === 'auto' || raw === 'selected-only') return raw;
  const fallbackMode = String(fallback ?? DEFAULT_LABEL_CONFIG.mode).trim().toLowerCase();
  return fallbackMode === 'off' || fallbackMode === 'selected-only' ? fallbackMode : 'auto';
}

function normalizePreset(value, fallback = 'balanced') {
  const raw = String(value ?? fallback).trim().toLowerCase();
  return raw === 'stable' || raw === 'responsive' ? raw : 'balanced';
}

function finite(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function nextVersion(value) {
  const current = Number.isFinite(value) ? Number(value) : 0;
  return current >= Number.MAX_SAFE_INTEGER - 1 ? 1 : current + 1;
}

function normalizeConfigPatch(options = {}, previous = DEFAULT_LABEL_CONFIG) {
  if (!options || typeof options !== 'object') return {};
  const next = {};
  for (const key of ['hoverStyle', 'selectedStyle', 'highlightedStyle']) {
    if (Object.prototype.hasOwnProperty.call(options, key)) next[key] = normalizeLabelStyle(options[key], previous[key]);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'fontWeight')) next.fontWeight = normalizeLabelFontWeight(options.fontWeight);
  if (Object.prototype.hasOwnProperty.call(options, 'mode')) {
    next.mode = normalizeMode(options.mode);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'source')) {
    const source = options.source;
    next.source = typeof source === 'function'
      ? source
      : (source == null || String(source).trim() === '' ? null : String(source).trim());
  }
  if (Object.prototype.hasOwnProperty.call(options, 'sourceVersion')) {
    next.sourceVersion = Math.max(0, Math.floor(finite(options.sourceVersion, 0)));
  }
  if (Object.prototype.hasOwnProperty.call(options, 'maxVisible')) {
    next.maxVisible = Math.max(0, Math.min(2048, Math.floor(finite(options.maxVisible, 120))));
  }
  if (Object.prototype.hasOwnProperty.call(options, 'minScreenRadiusPx')) {
    next.minScreenRadiusPx = Math.max(0, finite(options.minScreenRadiusPx, 0));
  }
  if (Object.prototype.hasOwnProperty.call(options, 'stability')) {
    next.stability = normalizePreset(options.stability);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'responsiveness')) {
    next.responsiveness = normalizePreset(options.responsiveness);
  }
  if (Array.isArray(options.fallbackSources)) {
    next.fallbackSources = options.fallbackSources.map((entry) => String(entry ?? '').trim()).filter(Boolean);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'fontFamily')) {
    next.fontFamily = String(options.fontFamily ?? '').trim() || DEFAULT_LABEL_CONFIG.fontFamily;
  }
  if (Object.prototype.hasOwnProperty.call(options, 'fontSizeScale')) {
    next.fontSizeScale = Math.max(0.25, Math.min(8, finite(options.fontSizeScale, 1)));
  }
  if (Object.prototype.hasOwnProperty.call(options, 'fill')) {
    next.fill = typeof options.fill === 'string' && options.fill.trim()
      ? options.fill.trim()
      : DEFAULT_LABEL_CONFIG.fill;
  }
  if (Object.prototype.hasOwnProperty.call(options, 'outlineColor')) {
    next.outlineColor = typeof options.outlineColor === 'string' && options.outlineColor.trim()
      ? options.outlineColor.trim()
      : DEFAULT_LABEL_CONFIG.outlineColor;
  }
  if (Object.prototype.hasOwnProperty.call(options, 'outlineWidth')) {
    next.outlineWidth = Math.max(0, finite(options.outlineWidth, 2));
  }
  if (Object.prototype.hasOwnProperty.call(options, 'offsetPx')) {
    next.offsetPx = normalizeLabelOffsetPx(options.offsetPx);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'maxChars')) {
    next.maxChars = Math.max(0, Math.min(512, Math.floor(finite(options.maxChars, 45))));
  }
  if (Object.prototype.hasOwnProperty.call(options, 'maxRows')) {
    next.maxRows = Math.max(1, Math.min(8, Math.floor(finite(options.maxRows, 2))));
  }
  return next;
}

function detailTargetsPath(detail = {}, path = '') {
  const keys = [];
  if (typeof detail.storageKey === 'string') keys.push(detail.storageKey);
  if (typeof detail.stateKey === 'string') keys.push(detail.stateKey);
  if (Array.isArray(detail.storageKeys)) keys.push(...detail.storageKeys.filter((key) => typeof key === 'string'));
  if (Array.isArray(detail.stateKeys)) keys.push(...detail.stateKeys.filter((key) => typeof key === 'string'));
  return keys.some((key) => key === path || key.startsWith(`${path}.`) || path.startsWith(`${key}.`));
}

function createEntrySubscribe(behavior, path) {
  return (notify) => {
    if (typeof notify !== 'function') return () => {};
    return behavior.on('change', (event) => {
      const detail = event?.detail ?? event ?? {};
      if (detailTargetsPath(detail, path)) notify(undefined, detail);
    });
  };
}

function serializableConfig(state) {
  return {
    ...state,
    source: typeof state.source === 'string' ? state.source : null,
    fallbackSources: [...(state.fallbackSources ?? [])],
  };
}

function developmentInstrumentation() {
  if (typeof window === 'undefined') return null;
  const experiments = window.__HELIOS_LABEL_EXPERIMENTS__;
  const detailedTimings = window.__HELIOS_LABEL_DETAILED_TIMINGS__ === true;
  if (!experiments && !detailedTimings) return null;
  return {
    experiments: experiments && typeof experiments === 'object' ? experiments : null,
    detailedTimings,
    workClock: detailedTimings && typeof performance?.now === 'function'
      ? () => performance.now()
      : null,
  };
}

/**
 * Public state and runtime owner for the modular label system.
 *
 * Helios retains only a small facade; this behavior constructs and destroys
 * HeliosLabelHost + LabelSystem and owns every subscription.
 */
export class LabelsBehavior extends Behavior {
  static id = 'labels';

  constructor(options = {}) {
    super(options);
    this._instrumentation = options?.__instrumentation ?? null;
    this.state = {
      ...DEFAULT_LABEL_CONFIG,
      ...normalizeConfigPatch(options),
    };
    this._hoverPolicy = { enabled: false, source: null };
    this._host = null;
    this._system = null;
  }

  attach(context) {
    super.attach(context);
    this._adoptHoverPolicyFromContext();
    this._host = new HeliosLabelHost(context?.helios);
    // Deliberately private, non-persisted test/demo injection. Production has
    // no harness object and therefore stays on the frozen baseline with timing
    // disabled. This is not part of helios.labels() or behavior state.
    const instrumentation = this._instrumentation
      ?? context?.helios?.__labelExperimentHarness
      ?? developmentInstrumentation()
      ?? {};
    this._system = new LabelSystem(this._host, this.state, instrumentation);
    this._system.setHoverPolicy(this._hoverPolicy);
    this._restoreCurrentHoverTarget();

    const helios = context?.helios;
    this.addCleanup(context.subscribe(helios, 'render:after', (event) => {
      this._system?.onAfterRender(event?.detail ?? {});
    }));
    this.addCleanup(context.subscribe(helios, 'renderer:will-change', (event) => {
      this._system?.onRendererWillChange(event?.detail ?? {});
    }));
    this.addCleanup(context.subscribe(helios, 'renderer:changed', (event) => {
      this._system?.onRendererChanged(event?.detail ?? {});
    }));
    let unbindSources = () => {};
    const syncMapping = () => {
      unbindSources();
      unbindSources = () => {};
      const mapping = createLabelMapping(helios);
      this._host.labelMapping = mapping;
      if (!mapping?.sources.size) return;
      const changed = event => {
        const { scope, name } = event.detail ?? event;
        if (scope === 'node' && mapping.sources.has(name)) this._system?.invalidateLabelMapping();
      };
      const subscriptions = ['attribute:defined', 'attribute:removed', 'attribute:changed', 'category:changed']
        .map(type => context.subscribe(helios.network, type, changed));
      unbindSources = () => subscriptions.forEach(unsubscribe => unsubscribe());
    };
    syncMapping();
    this.addCleanup(() => unbindSources());
    this.addCleanup(context.subscribe(helios, 'mappers:changed', event => {
      const { mode, channel } = event.detail ?? {};
      if (mode === 'label') {
        syncMapping();
        this._system?.invalidateLabelMapping();
      } else if (this._host.labelMapping?.usesNodeColor && (!mode || mode === 'node') && (!channel || channel === 'color')) {
        // Uniform color changes do not emit an attribute change.
        this._system?.invalidateLabelMapping();
      } else {
        this._system?.markSceneDirty();
      }
    }));
    this.addCleanup(context.subscribe(helios, 'network:replaced', () => {
      syncMapping();
      this._system?.onNetworkReplaced();
      this.emitChange('network-replaced', { trackOverride: false });
    }));
    for (const eventName of ['graph:filter-changed', 'resize', 'mode:changed']) {
      this.addCleanup(context.subscribe(helios, eventName, () => this._system?.markSceneDirty()));
    }
    this.addCleanup(context.subscribe(helios, 'node:hover', (event) => {
      this.handleNodeHover(event?.detail ?? {});
    }));
    this.applyConfig();
    return this;
  }

  detach() {
    this._system?.destroy();
    this._system = null;
    this._host?.destroy();
    this._host = null;
    return super.detach();
  }

  update(options = {}, changeOptions = {}) {
    const previous = changeOptions.replaceStyles === true
      ? { ...this.state, hoverStyle: null, selectedStyle: null, highlightedStyle: null } : this.state;
    const patch = normalizeConfigPatch(options, previous);
    if (Object.keys(patch).length === 0) return this;
    if (Object.prototype.hasOwnProperty.call(options, 'source')
      && !Object.prototype.hasOwnProperty.call(options, 'sourceVersion')) {
      patch.sourceVersion = nextVersion(this.state.sourceVersion);
    }
    this.state = { ...this.state, ...patch };
    super.update(serializableConfig(patch));
    this.applyConfig();
    const storageKeys = Object.keys(patch)
      .filter((key) => key !== 'sourceVersion')
      .map((key) => `labels.${key}`);
    this.emitChange('options', {
      trackOverride: changeOptions.trackOverride !== false,
      storageKeys,
    });
    return this;
  }

  serialize() {
    return { options: serializableConfig(this.state) };
  }

  restore(snapshot = {}) {
    const options = snapshot?.options && typeof snapshot.options === 'object' ? snapshot.options : {};
    this.update(options, { trackOverride: false, replaceStyles: true });
    this.emitChange('restore', { trackOverride: false });
    return this;
  }

  stateEntries() {
    const subscribe = (key) => createEntrySubscribe(this, `labels.${key}`);
    return {
      ...Object.fromEntries(['hoverStyle', 'selectedStyle', 'highlightedStyle', 'fontWeight'].map(key => [key, {
        description: key === 'fontWeight' ? 'Original label font weight.' : 'Label style overrides; null inherits the original style.',
        default: this.state[key],
        type: key === 'fontWeight' ? 'string' : 'object',
        scope: 'workspace',
        aliases: [`labels.${key}`],
        getter: () => this.state[key],
        setter: value => this.update({ [key]: value }, { replaceStyles: true }),
        subscribe: subscribe(key),
      }])),
      state: {
        description: 'Serializable product-level label configuration.',
        default: this.serialize(),
        type: 'object',
        scope: 'workspace',
        aliases: ['labels.state'],
        getter: () => this.serialize(),
        setter: (value) => this.restore(value),
        subscribe: () => () => {},
      },
      mode: {
        description: 'Label selection mode.',
        default: this.mode(),
        type: 'string',
        scope: 'workspace',
        aliases: ['labels.mode'],
        ui: { label: 'Mode', controller: 'select', options: ['off', 'auto', 'selected-only'] },
        getter: () => this.mode(),
        setter: (value) => this.mode(value, { trackOverride: false }),
        subscribe: subscribe('mode'),
      },
      source: {
        description: 'Registered node label source or attribute name.',
        default: typeof this.state.source === 'string' ? this.state.source : null,
        type: 'string',
        scope: 'workspace',
        aliases: ['labels.source'],
        ui: { label: 'Source', controller: 'text' },
        getter: () => (typeof this.state.source === 'string' ? this.state.source : null),
        setter: (value) => this.source(value),
        subscribe: subscribe('source'),
      },
      maxVisible: {
        description: 'Maximum base-label budget.',
        default: this.state.maxVisible,
        type: 'number',
        scope: 'workspace',
        aliases: ['labels.maxVisible'],
        ui: { label: 'Max Visible', controller: 'slider', min: 0, max: 2048, step: 1, sliderMin: 0, sliderMax: 500 },
        getter: () => this.state.maxVisible,
        setter: (value) => this.maxVisible(value),
        subscribe: subscribe('maxVisible'),
      },
      minScreenRadiusPx: {
        description: 'Minimum rendered screen radius for admission.',
        default: this.state.minScreenRadiusPx,
        type: 'number',
        scope: 'workspace',
        aliases: ['labels.minScreenRadius'],
        ui: { label: 'Min Screen Radius', controller: 'slider', min: 0, step: 0.1, sliderMin: 0, sliderMax: 100 },
        getter: () => this.state.minScreenRadiusPx,
        setter: (value) => this.minScreenRadius(value),
        subscribe: subscribe('minScreenRadiusPx'),
      },
      stability: {
        description: 'Product-level label continuity preset.',
        default: this.state.stability,
        type: 'string',
        scope: 'workspace',
        aliases: ['labels.stability'],
        ui: { label: 'Stability', controller: 'select', options: ['stable', 'balanced', 'responsive'] },
        getter: () => this.state.stability,
        setter: (value) => this.stability(value),
        subscribe: subscribe('stability'),
      },
      responsiveness: {
        description: 'Product-level convergence preset.',
        default: this.state.responsiveness,
        type: 'string',
        scope: 'workspace',
        aliases: ['labels.responsiveness'],
        ui: { label: 'Responsiveness', controller: 'select', options: ['stable', 'balanced', 'responsive'] },
        getter: () => this.state.responsiveness,
        setter: (value) => this.responsiveness(value),
        subscribe: subscribe('responsiveness'),
      },
      fallbackSources: {
        description: 'Ordered fallback node-label attribute names.',
        default: [...this.state.fallbackSources],
        type: 'array',
        scope: 'workspace',
        aliases: ['labels.fallbackSources'],
        getter: () => [...this.state.fallbackSources],
        setter: (value) => this.update({ fallbackSources: value }),
        subscribe: subscribe('fallbackSources'),
      },
      fontFamily: {
        description: 'CSS font family used by SVG labels.',
        default: this.state.fontFamily,
        type: 'string',
        scope: 'workspace',
        aliases: ['labels.fontFamily'],
        ui: { label: 'Font Family', controller: 'text' },
        getter: () => this.state.fontFamily,
        setter: (value) => this.fontFamily(value),
        subscribe: subscribe('fontFamily'),
      },
      fontSizeScale: {
        description: 'Label font-size multiplier.',
        default: this.state.fontSizeScale,
        type: 'number',
        scope: 'workspace',
        aliases: ['labels.fontSizeScale'],
        ui: { label: 'Font Size', controller: 'slider', min: 0.25, max: 8, step: 0.05, sliderMin: 0.25, sliderMax: 4 },
        getter: () => this.state.fontSizeScale,
        setter: (value) => this.fontSizeScale(value),
        subscribe: subscribe('fontSizeScale'),
      },
      fill: {
        description: 'Label text fill color.',
        default: this.state.fill,
        type: 'string',
        scope: 'workspace',
        aliases: ['labels.fill'],
        ui: { label: 'Fill', controller: 'color' },
        getter: () => this.state.fill,
        setter: (value) => this.fill(value),
        subscribe: subscribe('fill'),
      },
      outlineColor: {
        description: 'Label outline color.',
        default: this.state.outlineColor,
        type: 'string',
        scope: 'workspace',
        aliases: ['labels.outlineColor'],
        ui: { label: 'Outline Color', controller: 'color' },
        getter: () => this.state.outlineColor,
        setter: (value) => this.outlineColor(value),
        subscribe: subscribe('outlineColor'),
      },
      outlineWidth: {
        description: 'Label outline width in CSS pixels.',
        default: this.state.outlineWidth,
        type: 'number',
        scope: 'workspace',
        aliases: ['labels.outlineWidth'],
        ui: { label: 'Outline Width', controller: 'slider', min: 0, step: 0.05, sliderMin: 0, sliderMax: 5 },
        getter: () => this.state.outlineWidth,
        setter: (value) => this.outlineWidth(value),
        subscribe: subscribe('outlineWidth'),
      },
      offsetPx: {
        description: 'Preferred label-to-node gap in CSS pixels.',
        default: this.state.offsetPx,
        type: 'number',
        scope: 'workspace',
        aliases: ['labels.offsetPx'],
        ui: { label: 'Offset', controller: 'slider', min: 0, max: MAX_LABEL_OFFSET_PX, step: 0.1, sliderMin: 0, sliderMax: 25 },
        getter: () => this.state.offsetPx,
        setter: (value) => this.offsetPx(value),
        subscribe: subscribe('offsetPx'),
      },
      maxChars: {
        description: 'Maximum characters per label row. Zero disables automatic wrapping; explicit newlines still apply.',
        default: this.state.maxChars,
        type: 'number',
        scope: 'workspace',
        aliases: ['labels.maxChars'],
        ui: { label: 'Max Characters', controller: 'slider', min: 0, max: 512, step: 1, sliderMin: 1, sliderMax: 120 },
        getter: () => this.state.maxChars,
        setter: (value) => this.maxChars(value),
        subscribe: subscribe('maxChars'),
      },
      maxRows: {
        description: 'Maximum rendered text rows per label.',
        default: this.state.maxRows,
        type: 'number',
        scope: 'workspace',
        aliases: ['labels.maxRows'],
        ui: { label: 'Max Rows', controller: 'slider', min: 1, max: 8, step: 1, sliderMin: 1, sliderMax: 8 },
        getter: () => this.state.maxRows,
        setter: (value) => this.maxRows(value),
        subscribe: subscribe('maxRows'),
      },
    };
  }

  getPublicState() {
    return {
      ...this.state,
      fallbackSources: [...(this.state.fallbackSources ?? [])],
    };
  }

  emitChange(reason, detail = {}) {
    this.emit('change', { reason, state: this.getPublicState(), ...detail });
  }

  labels(options) {
    if (arguments.length === 0) return this.getPublicState();
    if (options == null) return this.mode('off');
    return this.update(options);
  }

  mode(value, options = {}) {
    if (arguments.length === 0) return this.state.mode;
    return this.update({ mode: normalizeMode(value, this.state.mode) }, options);
  }

  source(value) {
    if (arguments.length === 0) return this.state.source;
    return this.update({ source: value });
  }

  invalidateSource() {
    return this.update({ sourceVersion: nextVersion(this.state.sourceVersion) });
  }

  maxVisible(value) {
    if (arguments.length === 0) return this.state.maxVisible;
    return this.update({ maxVisible: value });
  }

  minScreenRadius(value) {
    if (arguments.length === 0) return this.state.minScreenRadiusPx;
    return this.update({ minScreenRadiusPx: value });
  }

  stability(value) {
    if (arguments.length === 0) return this.state.stability;
    return this.update({ stability: value });
  }

  responsiveness(value) {
    if (arguments.length === 0) return this.state.responsiveness;
    return this.update({ responsiveness: value });
  }

  fontSizeScale(value) {
    if (arguments.length === 0) return this.state.fontSizeScale;
    return this.update({ fontSizeScale: value });
  }

  outlineWidth(value) {
    if (arguments.length === 0) return this.state.outlineWidth;
    return this.update({ outlineWidth: value });
  }

  offsetPx(value) {
    if (arguments.length === 0) return this.state.offsetPx;
    return this.update({ offsetPx: value });
  }

  maxChars(value) {
    if (arguments.length === 0) return this.state.maxChars;
    return this.update({ maxChars: value });
  }

  maxRows(value) {
    if (arguments.length === 0) return this.state.maxRows;
    return this.update({ maxRows: value });
  }

  fill(value) {
    if (arguments.length === 0) return this.state.fill;
    return this.update({ fill: value });
  }

  outlineColor(value) {
    if (arguments.length === 0) return this.state.outlineColor;
    return this.update({ outlineColor: value });
  }

  fontFamily(value) {
    if (arguments.length === 0) return this.state.fontFamily;
    return this.update({ fontFamily: value });
  }

  setHoverPolicy({ enabled = false, source = null } = {}) {
    this._hoverPolicy = { enabled: enabled === true, source: enabled === true ? source : null };
    this._system?.setHoverPolicy(this._hoverPolicy);
    this._restoreCurrentHoverTarget();
    this.emitChange('hover-policy', { trackOverride: false });
    return this;
  }

  clearHoverPolicy(options = {}) {
    this._hoverPolicy = { enabled: false, source: null };
    this._system?.setHoverPolicy(this._hoverPolicy);
    if (options.silent !== true) this.emitChange('hover-policy-clear', { trackOverride: false });
    return this;
  }

  /**
   * Forward transient node-hover state to the forced label overlay.
   *
   * HoverBehavior also uses this path for programmatic clears, which do not
   * emit a public `node:hover` event when requested with `{ silent: true }`.
   */
  handleNodeHover(detail = {}) {
    this._system?.onNodeHover(detail);
    return this;
  }

  clearHoverTarget(index) {
    const id = Number(index);
    if (Number.isInteger(id) && id >= 0) {
      this.handleNodeHover({ state: 'out', index: id });
    }
    return this;
  }

  _adoptHoverPolicyFromContext() {
    const hover = this.context?.getBehavior?.('hover') ?? null;
    if (!hover?.state) return;
    const enabled = hover.state.hoverLabel === true;
    this._hoverPolicy = {
      enabled,
      source: enabled && typeof hover.resolveHoverLabelValue === 'function'
        ? ((id, network) => hover.resolveHoverLabelValue(id, network))
        : null,
    };
  }

  _restoreCurrentHoverTarget() {
    if (!this._hoverPolicy.enabled || !this._system) return;
    const hover = this.context?.getBehavior?.('hover') ?? null;
    const id = Number(hover?.state?.hoveredNode);
    if (!Number.isInteger(id) || id < 0) return;
    const point = this._host?.getPointerScreenPoint?.() ?? null;
    this.handleNodeHover({
      state: 'in',
      index: id,
      x: point?.x,
      y: point?.y,
    });
  }

  applyConfig() {
    this._system?.setConfig(this.state);
    return this;
  }

  getDiagnostics(options = {}) {
    return this._system?.getDiagnostics?.(options) ?? null;
  }

  async createSnapshot(options = {}) {
    return this._system?.createSnapshot?.(options) ?? null;
  }
}

export default LabelsBehavior;
