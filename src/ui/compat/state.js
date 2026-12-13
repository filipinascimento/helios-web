/**
 * The state helpers of 0.12 and the saved state of the interface.
 *
 * `registerStateControl`, `writeStateControl`, `createStateIndicator`,
 * `bindHeliosAccessor` and `bindBehaviorAccessor` talk to the state manager of
 * the Helios instance (`helios.states`), as they did in 0.12; the settings
 * store of the interface is a view over the same manager. They keep what they
 * track in the plain fields the 0.12 class used (`_boundAttributesById`,
 * `_controlCleanups`, `_heliosBindingUnsubscribe`, `_stateAccessorBindings`),
 * so they also work on an object made with `Object.create(HeliosUI.prototype)`.
 *
 * Specification: docs/ui/spec/14_compatibility.md, sections 5, 8 and 11, and
 * docs/ui/spec/07_docks_and_arrangement.md, section 13.
 */
import { createElement } from '../core/HeliosElement.js';
import { humanizeControlLabel } from '../components/settings/schema.js';
import { HeliosSettingMark } from '../components/settings/HeliosSettingMark.js';
import { UIAttribute } from './UIAttribute.js';
import { legacyPanelName } from './names.js';

/** The accessors of the engine that 0.12 bound to a state path, and that path. */
export const STATE_ACCESSOR_PATHS = Object.freeze({
  background: 'appearance.background',
  clearColor: 'appearance.background',
  edgeTransparencyMode: 'appearance.edgeTransparencyMode',
  supersampling: 'appearance.supersampling',
  edgeArrowHead: 'appearance.edgeStyle.arrowHead',
  edgeRouting: 'appearance.edgeStyle.routing',
  edgeSelfLoops: 'appearance.edgeStyle.selfLoops',
  edgeArrowScale: 'appearance.edgeStyle.arrowScale',
  nodeSizeScale: 'appearance.nodeStyle.sizeScale',
  nodeSizeBase: 'appearance.nodeStyle.sizeBase',
  nodeOpacityScale: 'appearance.nodeStyle.opacityScale',
  nodeOpacityBase: 'appearance.nodeStyle.opacityBase',
  nodeOutlineWidthScale: 'appearance.nodeStyle.outlineWidthScale',
  nodeOutlineWidthBase: 'appearance.nodeStyle.outlineWidthBase',
  semanticZoomExponent: 'appearance.nodeStyle.semanticZoomExponent',
  nodeBlendWithEdges: 'appearance.nodeStyle.blendWithEdges',
  edgeWidthScale: 'appearance.edgeStyle.widthScale',
  edgeWidthBase: 'appearance.edgeStyle.widthBase',
  edgeOpacityScale: 'appearance.edgeStyle.opacityScale',
  edgeOpacityBase: 'appearance.edgeStyle.opacityBase',
  edgeEndpointTrim: 'appearance.edgeStyle.endpointTrim',
  edgeDepthWrite: 'appearance.edgeStyle.depthWrite',
  edgeFastRendering: 'appearance.edgeStyle.fastRendering',
  edgeWidthClampToNodeDiameter: 'appearance.edgeStyle.clampToNodeDiameter',
  edgeAdaptiveQualityEnabled: 'appearance.edgeStyle.adaptiveQuality.enabled',
  edgeAdaptiveQualitySlowFrameThresholdMs: 'appearance.edgeStyle.adaptiveQuality.slowFrameThresholdMs',
  edgeAdaptiveQualitySlowFrameConsecutiveFrames: 'appearance.edgeStyle.adaptiveQuality.slowFrameConsecutiveFrames',
  edgeAdaptiveQualityProbeIntervalMs: 'appearance.edgeStyle.adaptiveQuality.probeIntervalMs',
  edgeAdaptiveQualityInteractionHoldMs: 'appearance.edgeStyle.adaptiveQuality.interactionHoldMs',
  edgeAdaptiveQualityFastDuringCamera: 'appearance.edgeStyle.adaptiveQuality.fastDuringCamera',
  edgeAdaptiveQualityFastDuringLayout: 'appearance.edgeStyle.adaptiveQuality.fastDuringLayout',
  shadedEnabled: 'appearance.shaded.enabled',
  shadedNodes: 'appearance.shaded.nodes',
  shadedEdges: 'appearance.shaded.edges',
  shadedLightDirection: 'appearance.shaded.lightDirection',
  shadedLightDirectionX: 'appearance.shaded.lightDirection.0',
  shadedLightDirectionY: 'appearance.shaded.lightDirection.1',
  shadedLightDirectionZ: 'appearance.shaded.lightDirection.2',
  shadedLightColor: 'appearance.shaded.lightColor',
  shadedAmbientTopColor: 'appearance.shaded.ambientTopColor',
  shadedAmbientBottomColor: 'appearance.shaded.ambientBottomColor',
  shadedDiffuseStrength: 'appearance.shaded.diffuseStrength',
  shadedAmbientStrength: 'appearance.shaded.ambientStrength',
  shadedSpecularColor: 'appearance.shaded.specularColor',
  shadedSpecularStrength: 'appearance.shaded.specularStrength',
  shadedShininess: 'appearance.shaded.shininess',
  ambientOcclusionEnabled: 'appearance.ambientOcclusion.enabled',
  ambientOcclusionNodes: 'appearance.ambientOcclusion.nodes',
  ambientOcclusionEdges: 'appearance.ambientOcclusion.edges',
  ambientOcclusionStrength: 'appearance.ambientOcclusion.strength',
  ambientOcclusionRadius: 'appearance.ambientOcclusion.radius',
  ambientOcclusionBias: 'appearance.ambientOcclusion.bias',
  ambientOcclusionMode: 'appearance.ambientOcclusion.mode',
  ambientOcclusionIntensityScale: 'appearance.ambientOcclusion.intensityScale',
  ambientOcclusionIntensityShift: 'appearance.ambientOcclusion.intensityShift',
  ambientOcclusionQuality: 'appearance.ambientOcclusion.quality',
  legendsEnabled: 'legends.enabled',
});

const STATE_ACCESSOR_DEBOUNCE_MS = 180;

/**
 * The scope 0.12 gave a state path: `user` for the interface, `workspace`
 * for the network and its positions, `network` for the rest.
 * @public
 * @param {string} path
 * @returns {'user' | 'workspace' | 'network'}
 */
export function stateScopeForPath(path) {
  const root = String(path ?? '').split('.')[0];
  if (root === 'ui' || root === 'interface') return 'user';
  if (root === 'network' || root === 'positions') return 'workspace';
  return 'network';
}

/**
 * How long 0.12 waited before it stored a value of a state path, in milliseconds.
 * @public
 * @param {string} path
 * @returns {number}
 */
export function stateDebounceForPath(path) {
  const text = String(path ?? '');
  if (text.startsWith('camera.')) return 500;
  if (text.startsWith('layout.')) return 220;
  if (text.startsWith('mappers.') || text.startsWith('filters.')) return 300;
  return STATE_ACCESSOR_DEBOUNCE_MS;
}

function clonePersistenceValue(value) {
  if (value == null || typeof value !== 'object') return value;
  try {
    if (typeof structuredClone === 'function') return structuredClone(value);
  } catch {
    // A value structuredClone refuses is copied as JSON.
  }
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return value;
  }
}

function stateValueSignature(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// The cleanups of what the helpers started, run by `destroy()` of the interface.
function cleanups(ui) {
  if (!(ui._controlCleanups instanceof Set)) ui._controlCleanups = new Set();
  return ui._controlCleanups;
}

function boundAttributes(ui) {
  if (!(ui._boundAttributesById instanceof Map)) ui._boundAttributesById = new Map();
  return ui._boundAttributesById;
}

/**
 * Registers a value of the interface with the state manager of the instance:
 * `helios.states.register`, with the scope and the delay 0.12 gave the path.
 * A value that a restored state overrides keeps it as its default.
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @param {string} path - A state path.
 * @param {object} [options] - `defaultValue`, `scope`, `type`, `label`, `controller`, `debounceMs`.
 * @returns {(() => void) | null} What undoes the registration, or `null` without a state manager.
 */
export function registerStateControl(ui, path, options = {}) {
  const stateManager = ui.helios?.states ?? null;
  if (!path || typeof stateManager?.register !== 'function') return null;
  const existingEntry = typeof stateManager?.entry === 'function' ? stateManager.entry(path) : null;
  const targetPath = existingEntry?.key ?? path;
  const hasDefaultValue = Object.hasOwn(options, 'defaultValue');
  const hasOverride = stateManager?.status?.(targetPath)?.hasOverride === true;
  const defaultValue = hasDefaultValue ? options.defaultValue : existingEntry?.default ?? null;
  try {
    return stateManager.register(ui, '', {
      [targetPath]: {
        ...(existingEntry ?? {}),
        default: clonePersistenceValue(hasOverride ? stateManager.get(targetPath) : defaultValue),
        scope: options.scope ?? stateScopeForPath(path),
        type: options.type ?? existingEntry?.type ?? 'object',
        ui: {
          ...(existingEntry?.ui ?? {}),
          label: options.label ?? existingEntry?.ui?.label,
          controller: options.controller ?? existingEntry?.ui?.controller,
          debounceMs: options.debounceMs ?? stateDebounceForPath(path),
        },
      },
    });
  } catch (error) {
    console.warn(`[helios-web] The state control "${path}" could not be registered.`, error);
    return null;
  }
}

/**
 * Writes a value through the state manager of the instance, with the options
 * 0.12 wrote it with.
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @param {string} path - A state path.
 * @param {*} value
 * @param {object} [options] - `scope`, `source`, `reason`, `autosave`, `applyBinding`, `debounceMs`, `journal`, `trackOverride`.
 * @returns {*} What the state manager returned, or `null` without one.
 */
export function writeStateControl(ui, path, value, options = {}) {
  const stateStore = ui.helios?.states ?? null;
  if (!path || typeof stateStore?.set !== 'function') return null;
  try {
    const writeOptions = {
      scope: options.scope ?? stateScopeForPath(path),
      source: options.source ?? 'ui',
      reason: options.reason ?? 'control',
      autosave: options.autosave,
      applyBinding: options.applyBinding,
      debounceMs: options.debounceMs,
      journal: options.journal ?? false,
    };
    const trackOverride = options.trackOverride ?? ui.helios?.storage?.overrideTrackingReady !== false;
    if (trackOverride === false || Object.hasOwn(options, 'trackOverride')) writeOptions.trackOverride = trackOverride;
    return stateStore.set(path, value, writeOptions);
  } catch (error) {
    console.warn(`[helios-web] The state control "${path}" could not be written.`, error);
    return null;
  }
}

/**
 * A setting mark for a state path, or for every path under a prefix.
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @param {string} [path=''] - The state path, or the prefix.
 * @param {string | null} [scope=null] - The prefix the mark covers, when it is not `path`.
 * @param {object} [options] - `mode: 'scope'` covers every key under the prefix; `register: false` does not register the path; `defaultValue`, `persistenceScope`, `debounceMs`.
 * @param {boolean} [marks=true] - Whether the interface draws setting marks.
 * @returns {HTMLElement | null} The `helios-setting-mark`, or `null` when the interface draws no marks.
 */
export function createStateIndicator(ui, path = '', scope = null, options = {}, marks = true) {
  if (!marks) return null;
  const target = String(path ?? '').trim();
  if (target && options.register !== false) {
    registerStateControl(ui, target, {
      scope: options.persistenceScope ?? stateScopeForPath(target),
      debounceMs: options.debounceMs ?? stateDebounceForPath(target),
      ...(Object.hasOwn(options, 'defaultValue') ? { defaultValue: options.defaultValue } : {}),
    });
  }
  const covers = String(scope ?? options.indicatorScope ?? target).trim();
  const doc = ui.element?.ownerDocument ?? globalThis.document;
  const prefix = options.mode === 'scope';
  return createElement(doc, HeliosSettingMark, { key: prefix ? covers : target, scope: prefix });
}

// Tells the attribute bound to an engine accessor when the engine says its value changed.
function ensureBindingListener(ui) {
  if (ui._heliosBindingUnsubscribe || !ui.helios) return;
  const helios = ui.helios;
  const handler = (event) => {
    const id = event?.detail?.id;
    if (id) boundAttributes(ui).get(id)?.notify();
  };
  if (typeof helios.on === 'function') {
    ui._heliosBindingUnsubscribe = helios.on('ui:binding-change', handler);
  } else if (typeof helios.addEventListener === 'function') {
    helios.addEventListener('ui:binding-change', handler);
    ui._heliosBindingUnsubscribe = () => helios.removeEventListener('ui:binding-change', handler);
  }
  if (ui._heliosBindingUnsubscribe) cleanups(ui).add(ui._heliosBindingUnsubscribe);
}

// Stores the values of an attribute that is bound directly under its state path.
function trackAttributeState(ui, attribute, path, options = {}) {
  if (!(ui._stateAccessorBindings instanceof WeakSet)) ui._stateAccessorBindings = new WeakSet();
  if (!attribute || !path || ui._stateAccessorBindings.has(attribute)) return;
  ui._stateAccessorBindings.add(attribute);
  const debounceMs = options.debounceMs ?? stateDebounceForPath(path);
  const scope = options.scope ?? stateScopeForPath(path);
  const initialValue = typeof attribute.value === 'function' ? attribute.value() : options.defaultValue;
  registerStateControl(ui, path, { scope, debounceMs, defaultValue: options.defaultValue ?? initialValue });
  let previousSignature = stateValueSignature(initialValue);
  const unsubscribe = attribute.subscribe((value) => {
    const nextSignature = stateValueSignature(value);
    if (nextSignature === previousSignature) return;
    previousSignature = nextSignature;
    writeStateControl(ui, path, value, { scope, source: 'ui', reason: options.reason ?? 'control', debounceMs, applyBinding: false });
  }, { immediate: false });
  cleanups(ui).add(() => unsubscribe());
}

// An attribute whose value is the entry of the state manager at `path`, when the manager has that entry.
function stateBackedAttribute(ui, path, options = {}) {
  const stateManager = ui.helios?.states ?? null;
  const target = String(path ?? '').trim();
  if (!target || typeof stateManager?.entry !== 'function' || typeof stateManager?.set !== 'function') return null;
  const entry = stateManager.entry(target);
  if (!entry) return null;
  const hints = entry.ui ?? {};
  const type = entry.type === 'boolean' ? 'boolean' : (entry.type === 'string' || entry.type === 'enum' ? 'string' : 'number');
  const defaultValue = Object.hasOwn(options, 'defaultValue') ? options.defaultValue : entry.default;
  const meta = { storageKey: target, ...(options.meta ?? {}) };
  if (hints.inputMin != null) meta.inputMin = hints.inputMin;
  if (hints.inputMax != null) meta.inputMax = hints.inputMax;
  const softMin = Number(hints.sliderMin);
  const softMax = Number(hints.sliderMax);
  const attribute = new UIAttribute({
    id: options.id ?? entry.key ?? target,
    type,
    label: hints.label ?? options.label ?? humanizeControlLabel(entry.key ?? target),
    readOnly: Boolean(options.readOnly ?? false),
    min: options.min ?? hints.min ?? hints.sliderMin ?? null,
    max: options.max ?? hints.max ?? hints.sliderMax ?? null,
    step: options.step ?? hints.step ?? null,
    domain: options.domain ?? null,
    recommendedRange: options.recommendedRange ?? (Number.isFinite(softMin) && Number.isFinite(softMax) && hints.sliderMin != null && hints.sliderMax != null ? { min: softMin, max: softMax } : null),
    meta,
    get: () => {
      const value = stateManager.get(target, defaultValue);
      return value == null ? defaultValue : value;
    },
    set: (value) => {
      stateManager.set(target, value, {
        source: 'ui',
        reason: options.reason ?? 'control',
        autosave: options.autosave,
        debounceMs: type === 'boolean' ? 0 : options.persistenceDebounceMs,
        journal: false,
      });
    },
  });
  boundAttributes(ui).set(attribute.id, attribute);
  if (typeof stateManager.subscribe === 'function') {
    const unsubscribe = stateManager.subscribe(target, (_value, detail = {}) => {
      if (detail?.source === 'ui') return;
      attribute.notify();
    }, { immediate: false });
    cleanups(ui).add(() => unsubscribe?.());
  }
  return attribute;
}

// An attribute bound to an accessor method directly.
function directAttribute({ id, label, merged, meta, read, write }) {
  const defaultValue = merged.defaultValue ?? null;
  const type = merged.type === 'boolean' || merged.type === 'string' ? merged.type : 'number';
  return new UIAttribute({
    id,
    type,
    label,
    readOnly: Boolean(merged.readOnly ?? false),
    min: merged.min ?? null,
    max: merged.max ?? null,
    step: merged.step ?? null,
    domain: merged.domain ?? null,
    recommendedRange: merged.recommendedRange ?? null,
    meta,
    get: () => {
      const value = read();
      return value == null ? defaultValue : value;
    },
    set: (value) => write(value),
  });
}

/**
 * A `UIAttribute` over an accessor of the engine (`helios.nodeSizeScale()`):
 * its value is the setting the accessor is registered under, so the mark,
 * reset and saving behave as for a bound control. An accessor with no setting
 * is bound directly and its values are stored under the state path 0.12 used.
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @param {string} accessorName - The name of the accessor method.
 * @param {object} [options] - `id`, `label`, `type`, `defaultValue`, `readOnly`, `min`, `max`, `step`, `domain`, `recommendedRange`, `meta`, `eventName`, `persistenceScope`, `persistenceDebounceMs`.
 * @returns {UIAttribute}
 * @throws {Error} Without an instance, or for a name that is not an accessor of it.
 */
export function bindHeliosAccessor(ui, accessorName, options = {}) {
  const helios = ui.helios;
  if (!helios) throw new Error('HeliosUI.bindHeliosAccessor requires a Helios instance');
  const accessor = helios[accessorName];
  if (typeof accessor !== 'function') throw new Error(`Helios instance has no accessor method "${accessorName}()"`);
  const info = typeof helios.uiBindingInfo === 'function' ? (helios.uiBindingInfo(accessorName) ?? null) : null;
  const merged = info ? { ...info, ...options } : options;
  const eventName = merged.eventName ?? (accessorName === 'background' ? 'clearColor' : accessorName);
  const persistencePath = STATE_ACCESSOR_PATHS[accessorName] ?? STATE_ACCESSOR_PATHS[eventName] ?? null;
  const id = merged.id ?? `helios.${eventName}`;
  const label = merged.label ?? humanizeControlLabel(accessorName);
  const meta = { source: 'helios', accessor: accessorName, eventName, ...merged.meta };
  const stored = stateBackedAttribute(ui, persistencePath, { ...merged, id, label, meta });
  if (stored) return stored;
  const attribute = directAttribute({
    id, label, merged, meta,
    read: () => accessor.call(helios),
    write: (value) => accessor.call(helios, value),
  });
  boundAttributes(ui).set(id, attribute);
  if (persistencePath) {
    trackAttributeState(ui, attribute, persistencePath, {
      scope: merged.persistenceScope ?? stateScopeForPath(persistencePath),
      debounceMs: merged.persistenceDebounceMs ?? stateDebounceForPath(persistencePath),
      defaultValue: merged.defaultValue ?? null,
    });
  }
  ensureBindingListener(ui);
  return attribute;
}

/**
 * A `UIAttribute` over an accessor of a behavior: its value is the setting
 * `behaviors.<id>.<name>` (or the path 0.12 mapped the name to), or the
 * accessor itself when no such setting is registered.
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @param {object} behavior - A behavior of the instance.
 * @param {string} accessorName - The name of the accessor method of the behavior.
 * @param {object} [options] - As for `bindHeliosAccessor`, and `persistencePath`.
 * @returns {UIAttribute}
 * @throws {Error} For a name that is not an accessor of the behavior.
 */
export function bindBehaviorAccessor(ui, behavior, accessorName, options = {}) {
  if (!behavior || typeof behavior?.[accessorName] !== 'function') throw new Error(`Behavior has no accessor method "${accessorName}()"`);
  const info = typeof ui.helios?.uiBindingInfo === 'function' ? (ui.helios.uiBindingInfo(accessorName) ?? null) : null;
  const merged = info ? { ...info, ...options } : options;
  const behaviorId = String(behavior.id ?? 'behavior');
  const id = merged.id ?? `helios.behavior.${behaviorId}.${accessorName}`;
  const label = merged.label ?? humanizeControlLabel(accessorName);
  const persistencePath = merged.persistencePath ?? STATE_ACCESSOR_PATHS[accessorName] ?? `behaviors.${behaviorId}.${accessorName}`;
  const meta = { source: 'behavior', behavior: behavior.id ?? null, accessor: accessorName, ...merged.meta };
  const stored = stateBackedAttribute(ui, persistencePath, { ...merged, id, label, meta });
  if (stored) return stored;
  const attribute = directAttribute({
    id, label, merged, meta,
    read: () => behavior[accessorName](),
    write: (value) => behavior[accessorName](value),
  });
  trackAttributeState(ui, attribute, persistencePath, {
    scope: merged.persistenceScope ?? (behaviorId === 'interface' || behaviorId === 'exporter' ? 'user' : 'network'),
    debounceMs: merged.persistenceDebounceMs ?? STATE_ACCESSOR_DEBOUNCE_MS,
    defaultValue: merged.defaultValue ?? null,
  });
  const unsubscribe = behavior.on?.('change', () => attribute.notify()) ?? (() => {});
  cleanups(ui).add(() => unsubscribe());
  return attribute;
}

/**
 * Ends what the helpers started for an interface: subscriptions and
 * listeners. Called by `destroy()` of the interface.
 * @public
 * @param {object} ui - The `HeliosUI`.
 */
export function releaseStateHelpers(ui) {
  const list = ui._controlCleanups;
  if (list instanceof Set) {
    for (const cleanup of [...list]) cleanup();
    list.clear();
  }
  ui._boundAttributesById?.clear?.();
  ui._heliosBindingUnsubscribe = null;
}

// --- the saved state --------------------------------------------------------------

/**
 * One panel of the arrangement in the shape 0.12 saved: the shape
 * `Panel.serializeState()` returned.
 * @param {object} saved - What the arrangement keeps for the panel.
 * @param {string} place - Where it is.
 * @param {string} id - The id written for it.
 * @returns {{ id: string, dock: string, position: { x: number, y: number }, lastFreePosition: { x: number, y: number }, width: number | null, collapsed: boolean }}
 */
function legacyPanelState(saved, place, id) {
  const at = { x: Number.isFinite(saved?.x) ? saved.x : 0, y: Number.isFinite(saved?.y) ? saved.y : 0 };
  return {
    id,
    dock: place === 'float' ? 'free' : place,
    position: { ...at },
    lastFreePosition: { ...at },
    width: Number.isFinite(saved?.width) ? saved.width : null,
    collapsed: saved?.collapsed === true,
  };
}

/**
 * The state of the interface: the theme, the arrangement and the state of
 * the interface behavior, and the panels and the order of the side docks in
 * the shape 0.12 wrote, so that a 0.12 reader restores it. In that part a
 * panel that a 0.12 factory made is named by its 0.12 id.
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @param {object} [options]
 * @param {(key: string) => string} [options.legacyIdOf] - The id the 0.12 part names a panel by. Default: its id.
 * @param {object | null} [options.behavior] - The interface behavior the interface is bound to, or `null`.
 * @returns {{ theme: string, arrangement: object, interface: object, panels: Record<string, object>, dockOrder: { left: string[], right: string[] } }}
 */
export function serializeState(ui, { legacyIdOf = (key) => key, behavior = null } = {}) {
  const arrangement = ui.arrangement.snapshot();
  const panels = {};
  const dockOrder = { left: [], right: [] };
  for (const place of ['left', 'right', 'top', 'bottom', 'float']) {
    for (const key of arrangement.docks?.[place] ?? []) {
      const id = legacyIdOf(key);
      if (Object.hasOwn(panels, id)) continue;
      panels[id] = legacyPanelState(arrangement.panels?.[key], place, id);
      if (place === 'left' || place === 'right') dockOrder[place].push(id);
    }
  }
  return {
    theme: ui.theme,
    arrangement,
    interface: behavior?.serializeInterfaceState?.() ?? {},
    panels,
    dockOrder,
  };
}

/**
 * Applies a state written by `serializeState()`, of this version or of 0.12:
 * `{ theme, arrangement, interface }`, or `{ theme, panels, dockOrder, interface }`.
 * The panels of the 0.12 shape are read under their 0.12 ids, their names, or
 * the ids of this version.
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @param {object} state
 * @param {object} [options]
 * @param {(id: string) => string | null} [options.keyOf] - The key a 0.12 id stands for, for ids the interface gave panels itself. Default: none.
 * @param {object | null} [options.behavior] - The interface behavior the interface is bound to, or `null`.
 * @returns {boolean} Whether `state` was an object.
 */
export function restoreState(ui, state, { keyOf = () => null, behavior = null } = {}) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
  // Also when it is the theme shown: a restored theme is a choice, which the theme of the page does not replace.
  if (typeof state.theme === 'string' && state.theme) ui.setTheme(state.theme, { source: 'restore' });
  if (state.arrangement && typeof state.arrangement === 'object') {
    ui.arrangement.restore(state.arrangement);
  } else if (state.panels && typeof state.panels === 'object' && !Array.isArray(state.panels)) {
    const rename = (id) => {
      const own = keyOf(id);
      if (own) return own;
      const entry = legacyPanelName(id);
      return entry ? (entry.section ?? entry.id) : id;
    };
    const panels = {};
    for (const [id, saved] of Object.entries(state.panels)) {
      const key = rename(id);
      if (Object.hasOwn(panels, key)) continue;
      const entry = legacyPanelName(id);
      panels[key] = saved && typeof saved === 'object' && entry?.tab && !entry.section ? { ...saved, tab: entry.tab } : saved;
    }
    const order = (list) => (Array.isArray(list) ? list.map((id) => (typeof id === 'string' ? rename(id) : id)) : []);
    ui.arrangement.restore({ panels, dockOrder: { left: order(state.dockOrder?.left), right: order(state.dockOrder?.right) } });
  }
  if (state.interface && typeof state.interface === 'object') behavior?.restoreInterfaceState?.(state.interface);
  return true;
}
