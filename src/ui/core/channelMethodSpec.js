/**
 * What a channel method is, checked before a registry stores one: the way an
 * attribute drives a visual channel ("Scale", "Categories", or one a host
 * adds). The methods themselves are in
 * `components/editors/channelMethodRegistry.js`.
 *
 * Specification: docs/ui/spec/10_editors.md, section 6.
 */

/** The engine types a method may write (`MapperType`). */
export const CHANNEL_ENGINE_TYPES = Object.freeze(['linear', 'colormap', 'categorical', 'threshold', 'passthrough']);

/** Marks the methods the library brings: only they are stored with `builtin: true`. Not exported from the package. */
export const BUILTIN_CHANNEL_METHOD = Symbol('helios.ui.builtinChannelMethod');

/**
 * Checks a method before it is stored, and fills its defaults.
 *
 * @public
 * @param {object} spec - `{ id, label, engineType, applies, toConfig, fromConfig, rows?, create? }` (see `ChannelMethod` in `channelMethodRegistry.js`).
 * @returns {object} A frozen copy, with `builtin: false` unless the method is one the library brings.
 * @throws {TypeError} For a method without an id, an engine type outside `CHANNEL_ENGINE_TYPES`, or without the functions `applies`, `toConfig` and `fromConfig`.
 */
export function normalizeChannelMethod(spec) {
  if (!spec || typeof spec !== 'object') throw new TypeError('Helios UI: a channel method is an object: { id, label, engineType, applies, toConfig, fromConfig }.');
  const { id, label = '', labelKey, engineType, applies, rows, toConfig, fromConfig, create } = spec;
  if (typeof id !== 'string' || !id) throw new TypeError('Helios UI: a channel method needs an id.');
  if (!CHANNEL_ENGINE_TYPES.includes(engineType)) {
    throw new TypeError(`Helios UI: the channel method "${id}" writes "${engineType}", which is not an engine type (${CHANNEL_ENGINE_TYPES.join(', ')}).`);
  }
  for (const [name, value] of [['applies', applies], ['toConfig', toConfig], ['fromConfig', fromConfig]]) {
    if (typeof value !== 'function') throw new TypeError(`Helios UI: the channel method "${id}" needs a function ${name}.`);
  }
  if (rows != null && typeof rows !== 'function') throw new TypeError(`Helios UI: rows of the channel method "${id}" is a function.`);
  if (create != null && typeof create !== 'function') throw new TypeError(`Helios UI: create of the channel method "${id}" is a function.`);
  const builtin = spec[BUILTIN_CHANNEL_METHOD] === true;
  return Object.freeze({
    id,
    label: String(label || id),
    ...(typeof labelKey === 'string' && labelKey ? { labelKey } : {}),
    engineType,
    builtin,
    ...(builtin ? { [BUILTIN_CHANNEL_METHOD]: true } : {}),
    applies,
    ...(rows ? { rows } : {}),
    toConfig,
    fromConfig,
    create: create ?? (({ scope, channel, source, from } = {}) => ({
      scope, channel, source, method: id, ...(from?.fixed ? { fixed: structuredClone(from.fixed) } : {}),
    })),
  });
}
