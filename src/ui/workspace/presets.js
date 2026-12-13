/**
 * Presets: which parts a workspace is made of.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 3.
 */
import { defaultRegistry } from '../core/registry.js';

/**
 * Which parts an interface creates. Every part is a starting point: the
 * option of the same name given to `HeliosUI` wins over the preset.
 *
 * @typedef {object} PresetSpec
 * @property {string} id
 * @property {boolean} [frame=true] - `false`: no docks, rows, sheet or canvas area. Panels are placed by the host with `ui.mount`; one that is opened floats in a window.
 * @property {boolean | object} [rail=false] - The navigation rail: `true`, or the options of the rail.
 * @property {boolean} [docks=true] - `false` says the interface is used without docked panels, as the `viewer` is: with `panels: false` nothing opens. The docks are part of the frame all the same, and an empty dock takes no room.
 * @property {boolean | object} [toolbar=true] - The canvas toolbar: `false`, or its options.
 * @property {boolean} [status=false] - The counts and the save state, in the rail.
 * @property {boolean} [documents=false] - The document model, when the instance can keep sessions.
 * @property {string | object | null} [arrangement=null] - The arrangement of an interface that has none yet: the id of a registered arrangement, or an arrangement.
 * @property {boolean | string[]} [panels=true] - Which panels may open: all, none, or the ids listed.
 * @property {'workspace' | 'document' | false} [shortcuts='workspace'] - Where the shortcuts of commands are heard: inside the workspace and its canvas, anywhere in the page, or nowhere.
 */

const PRESET_DEFAULTS = Object.freeze({
  frame: true,
  rail: false,
  docks: true,
  toolbar: true,
  status: false,
  documents: false,
  arrangement: null,
  panels: true,
  shortcuts: 'workspace',
});

/** The name of the preset an interface has when it is given none. */
export const DEFAULT_PRESET = 'studio';

/**
 * The presets every registry starts with. A host adds its own with
 * `defaultRegistry.presets.register(spec)`, or replaces one with `set`,
 * before it constructs `HeliosUI`.
 * @public
 */
export const BUILTIN_PRESETS = Object.freeze([
  // The whole application: rail, docks, toolbar, status and documents.
  Object.freeze({ id: 'studio', rail: true, status: true, documents: true, arrangement: 'explore', shortcuts: 'document' }),
  // Panels over the canvas, opened by code: what an embed of 0.12 looks like.
  Object.freeze({ id: 'panels' }),
  // A canvas with its toolbar: a figure in an article.
  Object.freeze({ id: 'viewer', docks: false, panels: false }),
  // Nothing of its own: the host places the parts.
  Object.freeze({ id: 'none', frame: false, docks: false, toolbar: false, shortcuts: false }),
]);

/**
 * Registers the built-in presets in a registry. Entries that are already
 * there are kept. `defineHeliosUI()` does this for the default registry.
 * @public
 * @param {import('../core/registry.js').UIRegistry} [registry] - Default: the default registry.
 * @returns {import('../core/registry.js').UIRegistry}
 */
export function registerBuiltinPresets(registry = defaultRegistry) {
  for (const spec of BUILTIN_PRESETS) {
    if (!registry.presets.has(spec.id)) registry.presets.register(spec);
  }
  return registry;
}

/**
 * The parts of a preset, with every part filled in.
 * @public
 * @param {import('../core/registry.js').UIRegistry | null | undefined} registry
 * @param {string | PresetSpec | null | undefined} preset - The id of a registered preset, or a preset. Nothing: the `studio` preset.
 * @returns {Required<PresetSpec>} A new object.
 * @throws {RangeError} For an id that is not registered.
 * @throws {TypeError} For anything that is neither an id nor an object.
 * @example
 * resolvePreset(ui.registry, 'viewer').docks;    // false
 */
export function resolvePreset(registry, preset) {
  let spec = preset;
  if (spec === null || spec === undefined || spec === '') spec = DEFAULT_PRESET;
  if (typeof spec === 'string') {
    // Without a registry: the presets the library ships.
    const found = registry?.presets ? registry.presets.get(spec) : BUILTIN_PRESETS.find((entry) => entry.id === spec);
    if (!found) {
      const known = registry?.presets?.ids() ?? BUILTIN_PRESETS.map((entry) => entry.id);
      throw new RangeError(`Helios UI: no preset is registered as "${spec}". Registered: ${known.length ? known.join(', ') : 'none'}.`);
    }
    spec = found;
  } else if (typeof spec !== 'object' || Array.isArray(spec)) {
    throw new TypeError('Helios UI: a preset is the id of a registered preset, or a preset: { id, rail, docks, toolbar, ... }.');
  }
  const resolved = { ...PRESET_DEFAULTS };
  for (const name of Object.keys(PRESET_DEFAULTS)) {
    if (spec[name] !== undefined) resolved[name] = spec[name];
  }
  resolved.id = typeof spec.id === 'string' ? spec.id : '';
  // Without a frame there is nothing a dock, a rail or a toolbar could stand in.
  if (!resolved.frame) {
    resolved.docks = false;
    resolved.rail = false;
    resolved.toolbar = false;
  }
  return resolved;
}
