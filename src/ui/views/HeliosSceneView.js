/**
 * The Scene & effects view: the canvas as a whole. Dimension, background,
 * blending, lighting, occlusion, the camera and the renderer's options.
 *
 * Specification: docs/ui/spec/12_views_appearance_and_output.md, section 4.
 */
import { DIMENSIONS, DIMENSION_KEY, fitActive, switchDimension } from '../components/bars/canvasActions.js';
import { readColor, writeColor } from '../components/controls/color.js';
import { activeElementOf } from '../core/focus.js';
import { frameThrottle } from '../core/timing.js';
import { HeliosView } from './HeliosView.js';

const APPEARANCE = 'behaviors.appearance.';
const CONTROLS = 'camera.controls.';
const BACKGROUND = `${APPEARANCE}background`;
const BLENDING = `${APPEARANCE}edgeTransparencyMode`;
const OCCLUSION_MODE = `${APPEARANCE}ambientOcclusionMode`;
const ADAPTIVE = `${APPEARANCE}edgeAdaptiveQualityEnabled`;
const THEME_KEY = 'ui.theme';
const POSE_KEY = 'camera.pose';
const ORBIT_AXIS = `${CONTROLS}orbitAxis`;

/** The fold of the Camera tab that has an address: `ui.open('scene', { tab: 'camera', params: { focus: 'orbit-axis' } })`. */
export const ORBIT_FOLD = 'orbit-axis';

// The pose row follows the camera at most this often.
const POSE_INTERVAL = 100;

// The range of the slider of each pose field, and the least value the field takes.
const POSE_RANGES = Object.freeze({
  zoom: Object.freeze({ min: 0.001, sliderMin: 0.05, sliderMax: 15, step: 0.01, scale: 'log' }),
  distance: Object.freeze({ min: 0.001, sliderMin: 1, sliderMax: 10000, step: 0.01, scale: 'log' }),
});

// Value of an option to the string key of its name.
const BLENDING_NAMES = Object.freeze({
  alpha: 'scene.blending.alpha',
  weighted: 'scene.blending.weighted',
  additive: 'scene.blending.additive',
  screen: 'scene.blending.screen',
  max: 'scene.blending.max',
  'additive-normalized': 'scene.blending.additiveNormalized',
  'additive-tonemapped': 'scene.blending.additiveTonemapped',
  'additive-normalized-bright': 'scene.blending.additiveNormalizedBright',
});
const THEME_NAMES = Object.freeze({ auto: 'scene.theme.auto', light: 'scene.theme.light', dark: 'scene.theme.dark' });
const OCCLUSION_MODE_NAMES = Object.freeze({ fast: 'scene.occlusion.mode.fast', smooth: 'scene.occlusion.mode.smooth' });
const QUALITY_NAMES = Object.freeze({
  low: 'scene.occlusion.quality.low',
  medium: 'scene.occlusion.quality.medium',
  high: 'scene.occlusion.quality.high',
  ultra: 'scene.occlusion.quality.ultra',
});
const SUPERSAMPLING_NAMES = Object.freeze({ off: 'scene.supersampling.off', auto: 'scene.supersampling.auto', '2x': 'scene.supersampling.on' });

const unit = (vector, fallback) => {
  const [x, y, z] = [Number(vector?.[0]), Number(vector?.[1]), Number(vector?.[2])];
  const length = Math.hypot(x, y, z);
  return Number.isFinite(length) && length > 1e-9 ? [x / length, y / length, z / length] : [...fallback];
};

// "high-contrast" to "High contrast": the name of a theme a host registered.
const humanize = (name) => {
  const text = String(name).replace(/[-_.]+/g, ' ').trim();
  return text ? text[0].toUpperCase() + text.slice(1) : '';
};

/**
 * The Scene & effects panel. Three tabs: `canvas` (dimension, background,
 * blending, shading, ambient occlusion), `camera` and `advanced` (renderer
 * options). The groups `shading`, `occlusion` and `camera` open as panels of
 * their own.
 *
 * Every row is bound to a state key, so the rows follow the engine and are
 * never drawn again; what depends on another setting (the rows of the Fast
 * occlusion mode, the orbit of a 3D view) is shown and hidden in place.
 *
 * Group ids: `canvas`, `shading`, `occlusion`; `camera`; `rendering`,
 * `edges`. Each is drawn by a method of its own, `render<Group>Group(ui,
 * context)`, which a subclass replaces to change one group.
 *
 * @public
 * @example
 * // The built-in panel, with one more row in the Canvas group.
 * class LabSceneView extends HeliosSceneView {
 *   static tag = 'lab-scene-view';
 *   renderCanvasGroup(ui, context) {
 *     const group = super.renderCanvasGroup(ui, context);
 *     group.append(ui.setting('lab.grid.enabled'));
 *     return group;
 *   }
 * }
 * ui.panels.set(LabSceneView);
 */
export class HeliosSceneView extends HeliosView {
  static tag = 'helios-scene-view';

  static id = 'scene';
  static title = 'Scene & effects';
  static shortName = 'Scene';
  static group = 'View';
  static icon = 'scene';
  static tabs = { canvas: 'Scene', camera: 'Camera', advanced: 'Rendering' };
  static tabIcons = { canvas: 'scene-tab', camera: 'camera', advanced: 'rendering' };
  static openTab = 'canvas';
  static sections = {
    shading: { name: 'Shading', tab: 'canvas' },
    occlusion: { name: 'Ambient occlusion', tab: 'canvas' },
    camera: { name: 'Camera', tab: 'camera' },
  };
  static columns = { canvas: true, camera: true, advanced: true };
  static width = 322;
  static requires = ['helios'];
  static order = 50;
  /**
   * The state keys the view shows, and the ones it covers without a row of
   * their own (aggregates and components of rows above, and camera settings
   * that are changed from the canvas). Read by the parity test.
   */
  static keys = [
    DIMENSION_KEY,
    THEME_KEY,
    POSE_KEY,
    `${APPEARANCE}background`,
    `${APPEARANCE}clearColor`,
    `${APPEARANCE}edgeTransparencyMode`,
    `${APPEARANCE}shaded`,
    `${APPEARANCE}ambientOcclusion`,
    `${APPEARANCE}supersampling`,
    `${APPEARANCE}semanticZoomExponent`,
    `${APPEARANCE}nodeBlendWithEdges`,
    `${APPEARANCE}edgeDepthWrite`,
    `${APPEARANCE}edgeWidthClampToNodeDiameter`,
    `${APPEARANCE}edgeFastRendering`,
    `${APPEARANCE}edgeAdaptiveQuality`,
    CONTROLS,
  ];

  // The switch of the dimension that is going on: one runs at a time, and the last choice wins.
  #dimension = { wanted: null, switching: false };
  // The params whose address was shown: an address is followed once, not at every draw.
  #addressed = null;

  // --- Scene -----------------------------------------------------------------

  /**
   * The tab `canvas`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context - What a draw is given: `{ signal, tab, params, view, panel, helios, settings }`.
   * @returns {HTMLElement[]}
   */
  renderCanvasTab(ui, context) {
    return [this.renderCanvasGroup(ui, context), this.renderShadingGroup(ui, context), this.renderOcclusionGroup(ui, context)];
  }

  /**
   * The group `canvas`: dimension, background, blending and the interface theme.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderCanvasGroup(ui, context) {
    return ui.group({ id: 'canvas', title: this.t('scene.canvas') },
      this.#dimensionRow(ui, context),
      // The colour and its opacity are one key: the field edits the colour, the row below it the opacity.
      ui.setting(BACKGROUND, { label: this.t('scene.background'), props: { hideAlpha: true } }),
      ui.setting(BLENDING, { label: this.t('scene.blending'), props: { options: this.#choices(BLENDING, BLENDING_NAMES) } }),
      ui.more({ name: 'scene.background', title: this.t('scene.backgroundFold') },
        this.#alphaRow(ui, context),
        this.#themeRow(ui)));
  }

  /**
   * The group `shading`, which is also a section: an effect with a switch.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderShadingGroup(ui, context) {
    const row = (name, label, options = {}) => ui.setting(`${APPEARANCE}${name}`, { label: this.t(label), ...options });
    // The colour of a light has four components and the renderer reads three: its field shows no opacity.
    const light = { props: { hideAlpha: true } };
    return ui.effect('shading', this.t('scene.shading'), `${APPEARANCE}shadedEnabled`,
      // The light is given in view space: it stays with the viewer when the camera turns.
      ui.setting(`${APPEARANCE}shadedLightDirection`, { label: this.t('scene.lightDirection'), layout: 'bare' }),
      row('shadedLightColor', 'scene.lightColor', light),
      row('shadedDiffuseStrength', 'scene.diffuse'),
      ui.more({ name: 'scene.material', title: this.t('scene.materialFold') },
        row('shadedNodes', 'scene.shadeNodes'),
        row('shadedEdges', 'scene.shadeEdges'),
        row('shadedAmbientTopColor', 'scene.ambientTop', light),
        row('shadedAmbientBottomColor', 'scene.ambientBottom', light),
        row('shadedAmbientStrength', 'scene.ambient'),
        row('shadedSpecularColor', 'scene.specularColor', light),
        row('shadedSpecularStrength', 'scene.specular'),
        row('shadedShininess', 'scene.shininess')));
  }

  /**
   * The group `occlusion`, which is also a section: an effect with a switch.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderOcclusionGroup(ui, context) {
    const key = (name) => `${APPEARANCE}ambientOcclusion${name}`;
    const row = (name, label, options = {}) => ui.setting(key(name), { label: this.t(label), ...options });
    // The two rows of the Fast mode are there in both modes and shown in one.
    const fast = (get) => get(OCCLUSION_MODE) === 'fast';
    return ui.effect('occlusion', this.t('scene.occlusion'), key('Enabled'),
      row('Strength', 'scene.occlusion.strength'),
      row('Radius', 'scene.occlusion.radius'),
      ui.more({ name: 'scene.sampling', title: this.t('scene.samplingFold') },
        row('Mode', 'scene.occlusion.mode', { props: { options: this.#choices(key('Mode'), OCCLUSION_MODE_NAMES) } }),
        row('Quality', 'scene.occlusion.quality', { props: { options: this.#choices(key('Quality'), QUALITY_NAMES) } }),
        row('Nodes', 'scene.occlusion.nodes'),
        row('Edges', 'scene.occlusion.edges'),
        row('Bias', 'scene.occlusion.bias'),
        row('IntensityScale', 'scene.occlusion.scale', { when: fast }),
        row('IntensityShift', 'scene.occlusion.shift', { when: fast })));
  }

  // --- Camera ----------------------------------------------------------------

  /**
   * The tab `camera`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderCameraTab(ui, context) {
    return [this.renderCameraGroup(ui, context)];
  }

  /**
   * The group `camera`, which is also a section. The rows that belong to one
   * dimension are built once and shown while the view has that dimension.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderCameraGroup(ui, context) {
    const { signal } = context;
    const row = (name, label, options = {}) => ui.setting(`${CONTROLS}${name}`, { label: this.t(label), ...options });
    const { orbit, actions } = this.#orbitControls(ui, context);
    const group = ui.part('camera', this.t('scene.camera'),
      ui.row(this.t('scene.frame'), ui.action(this.t('scene.fit'), () => this.helios?.requestFrameNetwork?.({ resetOrientation: false }))),
      this.#poseRow(ui, 'zoom', '2d', signal),
      this.#poseRow(ui, 'distance', '3d', signal),
      row('autoFit', 'scene.autoFit'),
      ui.more({ name: 'scene.framing', title: this.t('scene.framingFold') },
        row('autoFitIntervalMs', 'scene.autoFitInterval'),
        row('animation', 'scene.animation'),
        row('animationDurationMs', 'scene.animationDuration')),
      actions, orbit);
    this.#immersiveActions(ui, group, signal);
    // In 2D the orbit address points to the button that reveals the controls.
    if (context.params?.focus === ORBIT_FOLD && this.#addressed !== context.params) {
      this.#addressed = context.params;
      orbit.open = true;
      orbit.updateComplete.then(() => {
        const target = orbit.hidden ? actions : orbit;
        if (!signal.aborted && target.isConnected) target.scrollIntoView({ block: 'nearest' });
      });
    }
    return group;
  }

  #immersiveActions(ui, group, signal) {
    const xr = globalThis.navigator?.xr;
    if (!xr?.isSessionSupported || !this.helios?.enterXR) return;
    const modes = ['immersive-vr', 'immersive-ar'];
    const supported = (mode) => xr.isSessionSupported(mode).catch(() => false);
    Promise.all(modes.map(supported)).then((available) => {
      if (signal.aborted || !available.some(Boolean)) return;
      const note = ui.note(this.t('scene.xrHelp'));
      note.setAttribute('role', 'status');
      const enter = async (mode) => {
        for (const button of buttons) button.disabled = true;
        note.text = this.t('scene.xrHelp');
        try {
          await this.helios.enterXR(mode);
        } catch (error) {
          note.text = error.message;
        } finally {
          for (const button of buttons) button.disabled = false;
        }
      };
      const buttons = modes.filter((_, i) => available[i]).map((mode) =>
        ui.action(this.t(mode === 'immersive-vr' ? 'scene.enterVR' : 'scene.enterAR'), () => enter(mode)));
      group.append(this.el('div', { class: 'helios-view__actions' }, ...buttons), note);
    });
  }

  // --- Rendering -------------------------------------------------------------

  /**
   * The tab `advanced`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderAdvancedTab(ui, context) {
    return [this.renderRenderingGroup(ui, context), this.renderEdgesGroup(ui, context)];
  }

  /**
   * The group `rendering`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderRenderingGroup(ui, context) {
    const row = (name, label, options = {}) => ui.setting(`${APPEARANCE}${name}`, { label: this.t(label), ...options });
    return ui.group({ id: 'rendering', title: this.t('scene.rendering') },
      row('supersampling', 'scene.supersampling', { props: { options: this.#choices(`${APPEARANCE}supersampling`, SUPERSAMPLING_NAMES) } }),
      row('semanticZoomExponent', 'scene.semanticZoom'),
      row('nodeBlendWithEdges', 'scene.blendNodes'),
      row('edgeDepthWrite', 'scene.edgeDepth'),
      row('edgeWidthClampToNodeDiameter', 'scene.clampEdges'));
  }

  /**
   * The group `edges`: what trades the quality of edges for speed.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderEdgesGroup(ui, context) {
    const row = (name, label) => ui.setting(`${APPEARANCE}${name}`, { label: this.t(label) });
    const timing = ui.more({ name: 'scene.timing', title: this.t('scene.timingFold') },
      row('edgeAdaptiveQualitySlowFrameThresholdMs', 'scene.slowFrame'),
      row('edgeAdaptiveQualitySlowFrameConsecutiveFrames', 'scene.slowFrames'),
      row('edgeAdaptiveQualityProbeIntervalMs', 'scene.probe'),
      row('edgeAdaptiveQualityInteractionHoldMs', 'scene.hold'),
      row('edgeAdaptiveQualityFastDuringCamera', 'scene.fastCamera'),
      row('edgeAdaptiveQualityFastDuringLayout', 'scene.fastLayout'));
    // The fold is there while adaptive edges are on.
    this.watch([ADAPTIVE], (get) => { timing.hidden = get(ADAPTIVE) !== true; }, context.signal);
    return ui.group({ id: 'edges', title: this.t('scene.edges') },
      row('edgeFastRendering', 'scene.fastEdges'),
      row('edgeAdaptiveQualityEnabled', 'scene.adaptiveEdges'),
      timing);
  }

  // --- rows with code of their own --------------------------------------------

  // The options of a key as its entry lists them, with the names of this view.
  #choices(key, names) {
    const options = this.settings?.entry?.(key)?.ui?.options;
    if (!Array.isArray(options)) return [];
    return options.map((option) => {
      const value = option && typeof option === 'object' ? option.value : option;
      const name = names[value];
      return { value, label: name ? this.t(name) : (option?.label ?? humanize(value)) };
    });
  }

  // The dimension is switched as the canvas toolbar switches it: by the command of the workspace, so that one
  // switch runs at a time whoever asked. The row follows the key and is busy meanwhile.
  #dimensionRow(ui, { signal }) {
    const state = this.#dimension;
    const shown = () => state.wanted ?? this.helios?.mode?.() ?? this.settings?.get?.(DIMENSION_KEY) ?? '2d';
    // The switch waits for the change itself: it is busy meanwhile, and a choice made then is applied after it.
    const control = ui.modeSwitch(null, DIMENSIONS.map((mode) => [mode, mode.toUpperCase()]), shown(), (mode) => this.#chooseDimension(mode));
    control.label = this.t('scene.dimension');
    // The row shows the dimension the view has, whoever chose it: this switch, the toolbar, a shortcut, the host.
    const sync = () => {
      if (signal.aborted) return;
      const mode = shown();
      if (control.value !== mode) control.value = mode;
    };
    this.watch([DIMENSION_KEY], sync, signal);
    // The switch is not bound to the key, since a write of the key would not wait for the camera: the mark
    // of the row follows the key all the same, and restores the default the way a choice is made.
    const row = ui.row(this.t('scene.dimension'), control, { mark: DIMENSION_KEY });
    row.addEventListener('helios-before-reset', (event) => {
      if (event.detail?.key !== DIMENSION_KEY) return;
      const initial = this.settings?.entry?.(DIMENSION_KEY)?.default;
      // At the default already (a choice that was made and taken back): the reset of the store forgets the choice.
      if (!DIMENSIONS.includes(initial) || shown() === initial) return;
      event.preventDefault();
      if (event.target?.matches?.(':focus')) control.focus();
      // The switch reports a failure itself. Once the view has the default, the store forgets the choice. The tab
      // is drawn again when the dimension changes, so this row may be gone by then: the view is what has to be
      // there, since the choice to forget is the store's and not the row's.
      Promise.resolve(control.commit(initial)).then(() => {
        if (this.isConnected && this.helios?.mode?.() === initial) this.settings?.reset?.(DIMENSION_KEY);
      }, () => {});
    }, { signal });
    return row;
  }

  // Settles when the view has the dimension. In a workspace the command switches, as the toolbar and the
  // shortcut do; a view on its own switches the engine itself.
  async #chooseDimension(mode) {
    const helios = this.helios;
    if (!helios || !DIMENSIONS.includes(mode)) return;
    const commands = this.context('commands') ?? null;
    if (commands?.has?.('view.dimension') === true) await commands.run('view.dimension', mode);
    else await switchDimension(helios, mode, { state: this.#dimension, settings: this.settings });
  }

  // The opacity of the background is the fourth component of the colour: one key, two rows.
  #alphaRow(ui, { signal }) {
    const settings = this.settings;
    const format = (value) => (typeof value === 'string' ? 'hex' : 'rgb01');
    const read = () => {
      const value = settings?.get?.(BACKGROUND);
      return readColor(value, format(value))?.a ?? 1;
    };
    const control = ui.number(null, read(), { min: 0, max: 1, step: 0.05 }, (alpha) => {
      const value = settings.get(BACKGROUND);
      const color = readColor(value, format(value));
      if (!color || color.a === alpha) return;
      settings.set(BACKGROUND, writeColor({ ...color, a: alpha }, format(value), true), { source: 'ui' });
    });
    control.label = this.t('scene.backgroundAlpha');
    this.watch([BACKGROUND], () => {
      const alpha = read();
      if (control.value !== alpha) control.value = alpha;
    }, signal);
    return ui.row(this.t('scene.backgroundAlpha'), control);
  }

  // The theme of the interface: light, dark, and what else is registered.
  #themeRow(ui) {
    const known = (this.context('theme')?.list?.() ?? []).filter((name) => name !== 'auto');
    // The theme of the system first, then light and dark, as the two every interface has.
    const named = Object.keys(THEME_NAMES).filter((name) => name === 'auto' || known.includes(name));
    const names = [...named, ...known.filter((name) => !THEME_NAMES[name])];
    const options = names.map((name) => ({ value: name, label: THEME_NAMES[name] ? this.t(THEME_NAMES[name]) : humanize(name) }));
    // Two themes fit beside the label; more take the line below it, and many a list.
    return ui.setting(THEME_KEY, {
      label: this.t('scene.theme'),
      control: options.length > 4 ? 'select' : 'segmented',
      layout: options.length > 2 && options.length <= 4 ? 'stacked' : 'columns',
      props: { options },
    });
  }

  // Zoom in 2D, distance in 3D: a field of the pose, which the camera changes all the time. The row follows the
  // camera at most every 100 milliseconds, and never while its field has focus.
  #poseRow(ui, field, dimension, signal) {
    const helios = this.helios;
    const read = () => {
      const value = Number(helios?.cameraPose?.()?.[field]);
      return Number.isFinite(value) && value > 0 ? value : null;
    };
    const control = ui.number(null, read() ?? 1, POSE_RANGES[field], (value) => {
      if (!helios || !(value > 0)) return;
      // A view that is kept fitted would take the value back at once.
      if (fitActive(helios)) helios.cameraControls({ autoFit: false });
      helios.setCameraPose({ [field]: value }, { source: 'ui' });
    });
    const label = field === 'zoom' ? this.t('scene.zoom') : this.t('scene.distance');
    control.label = label;
    const row = ui.row(label, control);
    let last = 0;
    let timer = null;
    const follow = () => {
      timer = null;
      last = performance.now();
      if (signal.aborted || row.hidden || control.contains(activeElementOf(this))) return;
      const value = read();
      if (value !== null && control.value !== value) control.value = value;
    };
    const moved = () => {
      if (timer !== null || row.hidden) return;
      const wait = POSE_INTERVAL - (performance.now() - last);
      if (wait <= 0) follow();
      else timer = setTimeout(follow, wait);
    };
    const stop = helios?.on?.('camera:move', moved);
    signal.addEventListener('abort', () => {
      if (typeof stop === 'function') stop();
      if (timer !== null) clearTimeout(timer);
    }, { once: true });
    this.watch([DIMENSION_KEY], (get) => {
      row.hidden = (get(DIMENSION_KEY) ?? '2d') !== dimension;
      if (!row.hidden) follow();
    }, signal);
    return row;
  }

  #orbitControls(ui, context) {
    const { signal } = context;
    const row = (name, label, options = {}) => ui.setting(`${CONTROLS}${name}`, { label: this.t(label), ...options });
    // The axis is stored in world space and shown in view space: the globe is given how to convert.
    const basis = {
      toView: (vector) => this.#toView(vector),
      fromView: (vector) => this.#fromView(vector),
    };
    const axis = row('orbitAxis', 'scene.orbitAxis', { layout: 'bare', props: { mode: 'axis', basis } });
    // The button waits for the switch: it is off meanwhile, and hidden once the view is in 3D.
    const toThree = ui.action(this.t('scene.switchTo3d'), async () => {
      toThree.disabled = true;
      try {
        await this.#chooseDimension('3d');
        if (!signal.aborted) fold.open = true;
      } finally {
        toThree.disabled = false;
      }
    });
    const actions = this.el('div', { class: 'helios-view__actions' }, toThree);
    const fold = ui.more({ name: 'scene.orbit', title: this.t('scene.orbitFold') },
      row('orbit', 'scene.orbit'),
      row('orbitSpeed', 'scene.orbitSpeed'),
      row('orbitDirection', 'scene.orbitDirection', {
        props: { options: [{ value: 1, label: this.t('scene.orbit.clockwise') }, { value: -1, label: this.t('scene.orbit.counterclockwise') }] },
      }),
      axis);
    this.watch([DIMENSION_KEY], (get) => {
      const three = get(DIMENSION_KEY) === '3d';
      actions.hidden = three;
      fold.hidden = !three;
    }, signal);
    // The globe shows the axis as the viewer sees it: it is told when the camera turned, while the fold is open.
    const turned = frameThrottle(() => {
      if (signal.aborted || fold.hidden || !fold.isOpen || !axis.isConnected) return;
      axis.controlElement?.setDirection?.();
    });
    const stop = this.helios?.on?.('camera:move', turned);
    this.listen(fold, 'helios-toggle', turned, { signal });
    signal.addEventListener('abort', () => {
      if (typeof stop === 'function') stop();
      turned.cancel();
    }, { once: true });
    return { orbit: fold, actions };
  }

  // The camera's right, up and forward vectors, in world space.
  #basis() {
    const basis = this.helios?.cameraBasis?.() ?? null;
    return {
      right: unit(basis?.right, [1, 0, 0]),
      up: unit(basis?.up, [0, 1, 0]),
      forward: unit(basis?.forward, [0, 0, -1]),
    };
  }

  // A view direction has x to the right, y up and z toward the viewer.
  #fromView(vector) {
    const [x, y, z] = unit(vector, [0, 1, 0]);
    const { right, up, forward } = this.#basis();
    return unit([0, 1, 2].map((index) => (x * right[index]) + (y * up[index]) - (z * forward[index])), [0, 1, 0]);
  }

  #toView(vector) {
    const axis = unit(vector, [0, 1, 0]);
    const { right, up, forward } = this.#basis();
    const dot = (a, b) => (a[0] * b[0]) + (a[1] * b[1]) + (a[2] * b[2]);
    return unit([dot(axis, right), dot(axis, up), -dot(axis, forward)], [0, 1, 0]);
  }
}
