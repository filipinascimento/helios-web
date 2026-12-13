import { Behavior } from './Behavior.js';
import {
  buildFigureExportPresetList,
  normalizeFigureExportFormat,
  normalizeFigureSvgMode,
  resolveFigureExportAlphaMode,
  resolveFigureExportOptions,
  resolveFigureExportSupersampling,
  resolveFigureLegendScale,
  resolveFigureTransparentBackground,
  sanitizeFigureExportBaseName,
} from '../export/figureExport.js';

const STABLE_CONFIG_KEYS = Object.freeze([
  'baseName',
  'format',
  'svgMode',
  'preset',
  'width',
  'height',
  'supersampling',
  'includeLabels',
  'includeLegends',
  'includeInterface',
  'legendScale',
  'transparentBackground',
  'alphaMode',
]);

function clampPositiveInt(value, fallback = null) {
  if (value == null || value === '') return fallback;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.max(1, Math.round(numeric));
}

function cloneSerializable(value) {
  if (Array.isArray(value)) return value.map((entry) => cloneSerializable(entry));
  if (ArrayBuffer.isView(value)) return Array.from(value, (entry) => cloneSerializable(entry));
  if (!value || typeof value !== 'object') return value;
  const next = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'function') continue;
    next[key] = cloneSerializable(entry);
  }
  return next;
}

function normalizePreset(value, fallback = null) {
  if (value == null || value === '') return fallback;
  return String(value).trim().toLowerCase() || fallback;
}

function normalizeConfigPatch(options = {}) {
  const next = {};
  if (!options || typeof options !== 'object') return next;

  if (Object.prototype.hasOwnProperty.call(options, 'baseName')) {
    next.baseName = sanitizeFigureExportBaseName(options.baseName, 'figure');
  } else if (Object.prototype.hasOwnProperty.call(options, 'name')) {
    next.baseName = sanitizeFigureExportBaseName(options.name, 'figure');
  } else if (Object.prototype.hasOwnProperty.call(options, 'filename')) {
    next.baseName = sanitizeFigureExportBaseName(String(options.filename).replace(/\.[^.]+$/u, ''), 'figure');
  }

  if (Object.prototype.hasOwnProperty.call(options, 'format')) {
    next.format = normalizeFigureExportFormat(options.format, 'png');
  }
  if (Object.prototype.hasOwnProperty.call(options, 'svgMode')) {
    next.svgMode = normalizeFigureSvgMode(options.svgMode);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'preset')) {
    next.preset = normalizePreset(options.preset, null);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'width')) {
    next.width = clampPositiveInt(options.width, null);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'height')) {
    next.height = clampPositiveInt(options.height, null);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'customSize') && options.customSize && typeof options.customSize === 'object') {
    if (Object.prototype.hasOwnProperty.call(options.customSize, 'width')) {
      next.width = clampPositiveInt(options.customSize.width, null);
    }
    if (Object.prototype.hasOwnProperty.call(options.customSize, 'height')) {
      next.height = clampPositiveInt(options.customSize.height, null);
    }
  }
  if (Object.prototype.hasOwnProperty.call(options, 'supersampling')) {
    next.supersampling = resolveFigureExportSupersampling(options.supersampling, 1);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'includeLabels')) {
    next.includeLabels = options.includeLabels === true;
  }
  if (Object.prototype.hasOwnProperty.call(options, 'includeLegends')) {
    next.includeLegends = options.includeLegends !== false;
  }
  if (Object.prototype.hasOwnProperty.call(options, 'includeInterface')) {
    next.includeInterface = options.includeInterface === true;
  }
  if (Object.prototype.hasOwnProperty.call(options, 'legendScale')) {
    next.legendScale = resolveFigureLegendScale(options.legendScale, 1);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'transparentBackground')) {
    next.transparentBackground = resolveFigureTransparentBackground(options.transparentBackground, false);
  }
  if (Object.prototype.hasOwnProperty.call(options, 'alphaMode')) {
    next.alphaMode = resolveFigureExportAlphaMode(options.alphaMode, 'straight');
  }
  if (Object.prototype.hasOwnProperty.call(options, 'showFrame')) {
    next.showFrame = options.showFrame === true;
  }

  return next;
}

function pickStableConfig(config = {}) {
  const next = {};
  for (const key of STABLE_CONFIG_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(config, key)) continue;
    next[key] = cloneSerializable(config[key]);
  }
  return next;
}

function summarizeBehaviorState(behavior, fallbackEnabled = null) {
  const state = behavior?.getPublicState?.() ?? behavior?.state ?? null;
  if (!state || typeof state !== 'object') return { attached: false, enabled: fallbackEnabled };
  const enabled = Object.prototype.hasOwnProperty.call(state, 'enabled')
    ? state.enabled === true
    : fallbackEnabled;
  return { attached: true, enabled };
}

function summarizeViewState(helios) {
  const camera = helios?.renderer?.camera ?? null;
  return {
    width: Number(helios?.layers?.size?.width ?? helios?.size?.width ?? 1),
    height: Number(helios?.layers?.size?.height ?? helios?.size?.height ?? 1),
    mode: camera?.mode ?? null,
    projection: camera?.projection ?? null,
  };
}

/**
 * Built-in behavior for figure export settings and preview capture.
 *
 * @public
 * @param {object} [options] - Figure filename, format, preset, custom
 * dimensions, supersampling, label/legend/interface inclusion, transparency,
 * and frame-preview options.
 * @returns {ExporterBehavior} Behavior that stores export settings and calls
 * `helios.exportFigureBlob`, `helios.exportFigurePreviewBlob`, or
 * `helios.exportFigure`.
 * @remarks The actual capture capability depends on the active renderer and
 * should be checked through `capabilities()` after the renderer is ready.
 */
export class ExporterBehavior extends Behavior {
  static id = 'exporter';

  constructor(options = {}) {
    super(options);
    this.config = {
      baseName: 'figure',
      format: 'png',
      svgMode: 'auto',
      preset: null,
      width: null,
      height: null,
      supersampling: 1,
      includeLabels: false,
      includeLegends: true,
      includeInterface: false,
      legendScale: 1,
      transparentBackground: false,
      alphaMode: 'straight',
      showFrame: false,
      ...normalizeConfigPatch(options),
    };
    this.state = this._computeState();
  }

  attach(context) {
    super.attach(context);
    for (const id of ['appearance', 'labels', 'legends', 'filters', 'layout']) {
      const dependency = this.context?.getBehavior(id);
      if (!dependency?.on) continue;
      this.addCleanup(dependency.on('change', () => {
        this.emitChange(`${id}-behavior`);
      }));
    }
    this.addCleanup(this.context.subscribe(this.context?.helios, 'network:replaced', () => {
      this.emitChange('network-replaced');
    }));
    this.addCleanup(this.context.subscribe(this.context?.helios, 'renderer:changed', () => {
      this.emitChange('renderer-changed');
    }));
    this.state = this._computeState();
    this.emitChange('attach');
    return this;
  }

  update(options = {}) {
    super.update(options);
    const patch = normalizeConfigPatch(options);
    if (Object.keys(patch).length === 0) return this;
    this.config = {
      ...this.config,
      ...patch,
    };
    this.state = this._computeState();
    // The state keys `behaviors.exporter.<option>` follow: the event names the options of this update.
    this.emitChange('options', { stateKeys: Object.keys(patch).map((key) => `exporter.${key}`) });
    return this;
  }

  /**
   * The figure options as state entries, `behaviors.exporter.<option>`: the thirteen options a session keeps
   * (`baseName`, `format`, `svgMode`, `preset`, `width`, `height`, `supersampling`, `includeLabels`,
   * `includeLegends`, `includeInterface`, `legendScale`, `transparentBackground`, `alphaMode`) and `showFrame`,
   * which belongs to the page and is not kept.
   *
   * A key holds what `update()` keeps of a value. `width` and `height` are `null` until a custom size is given:
   * the size then follows the preset. `preset` is the preset `getResolvedOptions()` uses, which is the one of the
   * display until one is chosen.
   * @returns {Record<string, object>}
   */
  stateEntries() {
    const subscribe = (key) => (notify) => {
      if (typeof notify !== 'function') return () => {};
      return this.on('change', (event) => {
        const detail = event?.detail ?? event ?? {};
        if (detail.reason === 'options' && detail.stateKeys?.includes(`exporter.${key}`)) notify(undefined, detail);
      });
    };
    const kept = (key, value) => normalizeConfigPatch({ [key]: value })[key];
    const entry = (key, type, description, ui, extra = {}) => ({
      description,
      default: cloneSerializable(this.config[key]),
      type,
      scope: 'workspace',
      ui,
      getter: () => this.config[key],
      setter: (value) => this.update({ [key]: value }),
      deserialize: (value) => kept(key, value),
      subscribe: subscribe(key),
      ...extra,
    });
    const flag = (key, label, description, extra) => entry(key, 'boolean', description, { label, controller: 'toggle' }, extra);
    const preset = () => this.config.preset ?? this.getResolvedOptions().preset;
    return {
      baseName: entry('baseName', 'string', 'Name of the exported file, without its extension.', { label: 'File name', controller: 'text' }),
      format: entry('format', 'enum', 'File type of the figure. The exporter also writes `jpeg` and `webp`.', {
        label: 'File type',
        controller: 'segmented',
        options: [{ value: 'png', label: 'PNG' }, { value: 'svg', label: 'SVG' }],
      }),
      svgMode: entry('svgMode', 'enum', 'What an SVG holds: shapes, or an image with shapes over it.', {
        label: 'SVG content',
        controller: 'select',
        options: [{ value: 'auto', label: 'Auto' }, { value: 'vector', label: 'Vector' }, { value: 'hybrid', label: 'Hybrid' }],
      }),
      preset: entry('preset', 'string', 'Size preset of the figure: one of `getCapabilities().presets`.', { label: 'Size', controller: 'custom' }, {
        default: preset(),
        getter: preset,
        deserialize: (value) => kept('preset', value) ?? this.getResolvedOptions({ preset: null }).preset,
      }),
      width: entry('width', 'number', 'Width of a custom size, in pixels. `null` follows the preset.', { label: 'Width (px)', controller: 'number', min: 1, step: 1 }),
      height: entry('height', 'number', 'Height of a custom size, in pixels. `null` follows the preset.', { label: 'Height (px)', controller: 'number', min: 1, step: 1 }),
      supersampling: entry('supersampling', 'number', 'How many samples are drawn per pixel along each axis.', {
        label: 'Supersampling',
        controller: 'select',
        options: [{ value: 1, label: '1×' }, { value: 2, label: '2×' }, { value: 4, label: '4×' }],
      }),
      includeLabels: flag('includeLabels', 'Labels', 'Whether the figure has the node labels.'),
      includeLegends: flag('includeLegends', 'Legends', 'Whether the figure has the legends.'),
      includeInterface: flag('includeInterface', 'Respect panel margins', 'Whether the figure is the area that docked panels leave free.'),
      // `min` and `max` are the limits the exporter applies; `sliderMin` and `sliderMax` the range of a slider.
      legendScale: entry('legendScale', 'number', 'Size of the legends in the figure, relative to their size on screen.', {
        label: 'Legend scale', controller: 'slider', min: 0.25, max: 8, sliderMin: 0.25, sliderMax: 4, step: 0.05,
      }),
      transparentBackground: flag('transparentBackground', 'Transparent background', 'Whether the figure has no background.'),
      alphaMode: entry('alphaMode', 'enum', 'How colour and alpha are stored in a figure with a transparent background.', {
        label: 'Alpha',
        controller: 'select',
        options: [{ value: 'straight', label: 'Straight' }, { value: 'premultiplied', label: 'Premultiplied' }],
      }),
      showFrame: flag('showFrame', 'Show crop on graph', 'Whether the frame of the figure is drawn over the graph.', { scope: 'session', persist: false }),
    };
  }

  serialize() {
    return {
      options: pickStableConfig(this.config),
    };
  }

  restore(snapshot = {}) {
    const options = snapshot?.options && typeof snapshot.options === 'object' ? snapshot.options : {};
    this.update(options);
    this.emitChange('restore');
    return this;
  }

  getPublicState() {
    this.state = this._computeState();
    return cloneSerializable(this.state);
  }

  emitChange(reason, detail = {}) {
    this.state = this._computeState();
    this.emit('change', { reason, state: cloneSerializable(this.state), ...detail });
  }

  exporter(options) {
    if (arguments.length === 0) return this.getPublicState();
    return this.update(options);
  }

  baseName(value) {
    if (arguments.length === 0) return this.config.baseName;
    return this.update({ baseName: value });
  }

  format(value) {
    if (arguments.length === 0) return this.config.format;
    return this.update({ format: value });
  }

  preset(value) {
    if (arguments.length === 0) return this.config.preset;
    return this.update({ preset: value });
  }

  customSize(value) {
    if (arguments.length === 0) {
      return {
        width: this.config.width,
        height: this.config.height,
      };
    }
    return this.update({ customSize: value });
  }

  supersampling(value) {
    if (arguments.length === 0) return this.config.supersampling;
    return this.update({ supersampling: value });
  }

  includeLabels(value) {
    if (arguments.length === 0) return this.config.includeLabels === true;
    return this.update({ includeLabels: value === true });
  }

  includeLegends(value) {
    if (arguments.length === 0) return this.config.includeLegends !== false;
    return this.update({ includeLegends: value !== false });
  }

  includeInterface(value) {
    if (arguments.length === 0) return this.config.includeInterface === true;
    return this.update({ includeInterface: value === true });
  }

  legendScale(value) {
    if (arguments.length === 0) return this.config.legendScale;
    return this.update({ legendScale: value });
  }

  transparentBackground(value) {
    if (arguments.length === 0) return this.config.transparentBackground === true;
    return this.update({ transparentBackground: value === true });
  }

  alphaMode(value) {
    if (arguments.length === 0) return this.config.alphaMode;
    return this.update({ alphaMode: value });
  }

  showFrame(value) {
    if (arguments.length === 0) return this.config.showFrame === true;
    return this.update({ showFrame: value === true });
  }

  getCapabilities(options = {}) {
    const helios = this.context?.helios ?? null;
    const supersampling = Object.prototype.hasOwnProperty.call(options, 'supersampling')
      ? resolveFigureExportSupersampling(options.supersampling, this.config.supersampling)
      : this.config.supersampling;
    return helios?.getFigureExportCapabilities?.({ supersampling }) ?? {
      supersampling,
      maxBitmapDimension: 8192,
      windowDevicePixelRatio: globalThis.window?.devicePixelRatio ?? 1,
      defaultPreset: 'window',
      presets: buildFigureExportPresetList(
        helios?.layers?.size ?? helios?.size ?? { width: 1, height: 1 },
        { maxBitmapDimension: 8192, windowDevicePixelRatio: globalThis.window?.devicePixelRatio ?? 1 },
        supersampling,
      ),
    };
  }

  /**
   * Resolve the export settings for the current graph and camera. For SVG,
   * `resolvedSvgMode` is the selected representation and `svgWarning` contains
   * the panel warning. `svgEffects` lists active GPU effects that require hybrid output.
   * @param {import('../types/public-api.js').ExporterBehaviorOptions} [overrides]
   */
  getResolvedOptions(overrides = {}) {
    const helios = this.context?.helios ?? null;
    const patch = normalizeConfigPatch(overrides);
    const nextConfig = {
      ...this.config,
      ...patch,
    };
    const request = {
      baseName: nextConfig.baseName,
      filename: nextConfig.baseName,
      format: nextConfig.format,
      svgMode: nextConfig.svgMode,
      preset: nextConfig.preset,
      width: nextConfig.width,
      height: nextConfig.height,
      supersampling: nextConfig.supersampling,
      includeLabels: nextConfig.includeLabels,
      includeLegends: nextConfig.includeLegends,
      includeInterface: nextConfig.includeInterface,
      legendScale: nextConfig.legendScale,
      transparentBackground: nextConfig.transparentBackground,
      alphaMode: nextConfig.alphaMode,
    };
    if (typeof helios?._resolveFigureExportOptions === 'function') {
      return helios._resolveFigureExportOptions(request);
    }
    return resolveFigureExportOptions(request, {
      renderer: helios?.renderer,
      capability: this.getCapabilities({ supersampling: request.supersampling }),
      windowSize: helios?.layers?.size ?? helios?.size ?? { width: 1, height: 1 },
      windowDevicePixelRatio: globalThis.window?.devicePixelRatio ?? 1,
    });
  }

  async exportBlob(options = {}) {
    const helios = this.context?.helios ?? null;
    if (typeof helios?.exportFigureBlob !== 'function') {
      throw new Error('ExporterBehavior requires helios.exportFigureBlob(...)');
    }
    const resolved = this.getResolvedOptions(options);
    return await helios.exportFigureBlob(resolved);
  }

  async exportPreviewBlob(options = {}, previewOptions = {}) {
    const helios = this.context?.helios ?? null;
    if (typeof helios?.exportFigurePreviewBlob !== 'function') {
      throw new Error('ExporterBehavior requires helios.exportFigurePreviewBlob(...)');
    }
    const resolved = this.getResolvedOptions(options);
    return await helios.exportFigurePreviewBlob(resolved, previewOptions);
  }

  async export(options = {}) {
    const helios = this.context?.helios ?? null;
    if (typeof helios?.exportFigure !== 'function') {
      throw new Error('ExporterBehavior requires helios.exportFigure(...)');
    }
    const resolved = this.getResolvedOptions(options);
    return await helios.exportFigure(resolved);
  }

  _computeState() {
    const helios = this.context?.helios ?? null;
    const capability = this.getCapabilities();
    const resolved = this.getResolvedOptions();
    const labels = summarizeBehaviorState(this.context?.getBehavior('labels'), false);
    const legends = summarizeBehaviorState(this.context?.getBehavior('legends'), true);
    const filters = summarizeBehaviorState(this.context?.getBehavior('filters'), false);
    const layoutBehavior = this.context?.getBehavior('layout');
    return {
      ...cloneSerializable(this.config),
      filename: resolved.filename,
      fitsCapability: resolved.fitsCapability === true,
      resolved: cloneSerializable(resolved),
      capability: cloneSerializable(capability),
      dependencies: {
        labels,
        legends,
        filters,
        layout: {
          attached: Boolean(layoutBehavior),
          running: layoutBehavior?.state?.running === true,
        },
      },
      view: summarizeViewState(helios),
    };
  }
}

export default ExporterBehavior;
