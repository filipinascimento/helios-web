/**
 * Named arrangements: the built-in ones, and what resolves the name or the
 * object that `ui.arrange()` is given.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 9.
 */
import { defaultRegistry } from '../../core/registry.js';

/**
 * The arrangements every registry starts with. A host replaces one with
 * `ui.arrangements.set({ id, name, caption, panels })` (for another language,
 * or other panels), and adds its own with `ui.arrangements.register(spec)`.
 * @public
 */
export const BUILTIN_ARRANGEMENTS = Object.freeze([
  Object.freeze({
    id: 'explore',
    name: 'Explore',
    caption: 'Workspace contents',
    panels: Object.freeze([Object.freeze({ key: 'workspace', tab: 'contents', dock: 'right' })]),
  }),
  Object.freeze({
    id: 'inspect-data',
    name: 'Inspect data',
    caption: 'Table and inspector',
    panels: Object.freeze([
      Object.freeze({ key: 'data', tab: 'nodes', dock: 'bottom', width: 560 }),
      Object.freeze({ key: 'inspect', tab: 'inspect', dock: 'right' }),
    ]),
  }),
  Object.freeze({
    id: 'design-figure',
    name: 'Design a figure',
    caption: 'Mapping and figure preview',
    panels: Object.freeze([
      Object.freeze({ key: 'mapping', tab: 'nodes', dock: 'left', width: 390 }),
      Object.freeze({ key: 'export', tab: 'figure', dock: 'right' }),
    ]),
  }),
  // The standard set of 0.12 (docs/ui/spec/14_compatibility.md, section 2): the panels of `ui: true`, in the side
  // docks 0.12 put them in. `legends`, `camera` and `filters` are sections that open as panels of their own.
  Object.freeze({
    id: 'classic',
    name: 'Classic',
    caption: 'Every setting in two side docks',
    panels: Object.freeze([
      Object.freeze({ key: 'scene', dock: 'left' }),
      Object.freeze({ key: 'data', dock: 'left' }),
      Object.freeze({ key: 'analyze', dock: 'left' }),
      Object.freeze({ key: 'mapping', dock: 'left' }),
      Object.freeze({ key: 'filters', dock: 'left' }),
      Object.freeze({ key: 'layout', dock: 'right' }),
      Object.freeze({ key: 'legends', dock: 'right' }),
      Object.freeze({ key: 'camera', dock: 'right' }),
      Object.freeze({ key: 'inspect', tab: 'select', dock: 'right' }),
    ]),
  }),
]);

/**
 * Registers the built-in arrangements in a registry. Entries that are already
 * there are kept. `defineHeliosUI()` does this for the default registry.
 * @public
 * @param {import('../../core/registry.js').UIRegistry} [registry] - Default: the default registry.
 * @returns {import('../../core/registry.js').UIRegistry}
 */
export function registerBuiltinArrangements(registry = defaultRegistry) {
  for (const spec of BUILTIN_ARRANGEMENTS) {
    if (!registry.arrangements.has(spec.id)) registry.arrangements.register(spec);
  }
  return registry;
}

/**
 * What a name or an object given to `ui.arrange()` stands for.
 * @public
 * @param {import('../../core/registry.js').UIRegistry | null | undefined} registry
 * @param {string | import('./ArrangementModel.js').ArrangementSpec | import('./ArrangementModel.js').Arrangement} arrangement - The id of a registered arrangement, an arrangement (`{ panels }`), or a snapshot of a model.
 * @returns {import('./ArrangementModel.js').ArrangementSpec | import('./ArrangementModel.js').Arrangement}
 * @throws {RangeError} For an id that is not registered.
 * @throws {TypeError} For anything that is neither an id nor an object.
 * @example
 * model.apply(resolveArrangement(ui.registry, 'inspect-data'));
 */
export function resolveArrangement(registry, arrangement) {
  if (typeof arrangement === 'string') {
    const spec = registry?.arrangements?.get(arrangement);
    if (!spec) {
      const known = registry?.arrangements?.ids() ?? [];
      throw new RangeError(`Helios UI: no arrangement is registered as "${arrangement}". Registered: ${known.length ? known.join(', ') : 'none'}.`);
    }
    return spec;
  }
  if (arrangement === null || typeof arrangement !== 'object' || Array.isArray(arrangement)) {
    throw new TypeError('Helios UI: arrange takes the id of a registered arrangement, or an arrangement: { panels: [{ key, dock }] }.');
  }
  return arrangement;
}
