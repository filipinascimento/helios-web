/**
 * A copy of a mapper channel configuration that can be changed without changing the one the mapper holds: the
 * object itself and its `meta`, `clamp`, `domain`, `range` and `rules` are copied, their members are not.
 * `attributes` is filled from `from` when the configuration uses that older name.
 *
 * @param {object | null | undefined} config - A channel configuration, as `Mapper#getChannel` returns it.
 * @returns {object | null} The copy, or `null` when there is no configuration.
 */
export function shallowCloneChannelConfig(config) {
  if (!config) return null;
  return {
    ...config,
    ...(config.type === 'edgeEndpoints' ? {
      value: Object.fromEntries(Object.entries(config.value).map(([end, part]) => [end, shallowCloneChannelConfig(part)])),
    } : {}),
    meta: config.meta && typeof config.meta === 'object' ? { ...config.meta } : config.meta,
    attributes: config.attributes ?? config.from,
    clamp: config.clamp && typeof config.clamp === 'object' ? { ...config.clamp } : config.clamp,
    domain: Array.isArray(config.domain) ? [...config.domain] : config.domain,
    range: Array.isArray(config.range) ? [...config.range] : config.range,
    rules: Array.isArray(config.rules) ? config.rules.map((r) => ({ ...r })) : [],
  };
}
