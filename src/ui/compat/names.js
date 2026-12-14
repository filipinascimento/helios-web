/**
 * The panel names of 0.12 and of the design mockup, as the ids of the new library.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 6.2.
 */

/**
 * What one earlier panel name stands for.
 * @typedef {object} LegacyPanelName
 * @property {string} name - The name as it was written.
 * @property {string} id - The id of the panel it opens.
 * @property {string | null} tab - The tab of that panel the name meant, or `null`.
 * @property {string | null} section - The section that opens as a panel of its own, or `null` for the whole panel.
 * @property {'0.12' | 'mockup'} kind - Where the name comes from.
 * @property {boolean} current - Whether the name is also an id or a section id of the new library (`scene`, `camera`): such a name is read without a notice.
 * @property {string[]} also - Ids of panels the name makes available besides its own: `data` brings `export` and `workspace`.
 * @property {string} instead - How code says the same in the new library: `ui.open('inspect', { tab: 'select' })`.
 */

// Builds a row and nothing else: said so that a bundle that never reads the table can drop it.
/* @__NO_SIDE_EFFECTS__ */
const row = (name, kind, id, { tab = null, section = null, current = false, also = [] } = {}) => Object.freeze({
  name, kind, id, tab, section, current, also: Object.freeze(also),
});

/**
 * The table of section 6.2: every panel name of 0.12, the ids 0.12 gave the
 * panels its factories made, and the names of the design mockup.
 * @public
 * @type {ReadonlyArray<Readonly<{ name: string, kind: '0.12' | 'mockup', id: string, tab: string | null, section: string | null, current: boolean, also: ReadonlyArray<string> }>>}
 */
export const LEGACY_PANEL_NAMES = Object.freeze([
  row('demo', '0.12', 'scene'),
  row('scene', '0.12', 'scene', { current: true }),
  row('data', '0.12', 'data', { current: true, also: ['export', 'workspace'] }),
  row('mappers', '0.12', 'mapping'),
  row('legends', '0.12', 'mapping', { tab: 'legends', section: 'legends', current: true }),
  row('layout', '0.12', 'layout', { current: true }),
  row('camera', '0.12', 'scene', { tab: 'camera', section: 'camera', current: true }),
  row('filter', '0.12', 'inspect', { tab: 'filter', section: 'filters' }),
  row('filters', '0.12', 'inspect', { tab: 'filter', section: 'filters', current: true }),
  row('selection', '0.12', 'inspect', { tab: 'select' }),
  row('inspector', '0.12', 'inspect', { tab: 'inspect' }),
  row('metrics', '0.12', 'analyze'),
  row('debug', '0.12', 'workspace', { tab: 'debug' }),
  // The ids the 0.12 factories gave their panels (`data-panel-id`, saved states).
  row('helios-ui-demo', '0.12', 'scene'),
  row('helios-ui-data', '0.12', 'data', { also: ['export', 'workspace'] }),
  row('helios-ui-mappers', '0.12', 'mapping'),
  row('helios-ui-legends', '0.12', 'mapping', { tab: 'legends', section: 'legends' }),
  row('helios-ui-layout', '0.12', 'layout'),
  row('helios-ui-camera', '0.12', 'scene', { tab: 'camera', section: 'camera' }),
  row('helios-ui-filter', '0.12', 'inspect', { tab: 'filter', section: 'filters' }),
  row('helios-ui-selection', '0.12', 'inspect', { tab: 'select' }),
  row('helios-ui-inspector', '0.12', 'inspect', { tab: 'inspect' }),
  row('helios-ui-metrics', '0.12', 'analyze'),
  row('helios-ui-debug', '0.12', 'workspace', { tab: 'debug' }),
  // The design mockup.
  row('explore', 'mockup', 'inspect'),
  row('style', 'mockup', 'mapping'),
  row('motion', 'mockup', 'layout'),
  row('output', 'mockup', 'export'),
  row('home', 'mockup', 'workspace'),
  row('documents', 'mockup', 'workspace'),
]);

/** The values of the option `panels` that mean every registered panel. */
export const ALL_PANELS = Object.freeze([true, 'default', 'all']);

// How the new library says what a row opens.
function insteadOf(entry) {
  if (entry.section) return `ui.open('${entry.section}')`;
  if (entry.tab) return `ui.open('${entry.id}', { tab: '${entry.tab}' })`;
  return `ui.open('${entry.id}')`;
}

/**
 * What an earlier panel name stands for.
 * @public
 * @param {string} name - A name of 0.12 (`'mappers'`, `'helios-ui-layout'`) or of the mockup (`'style'`).
 * @returns {LegacyPanelName | null} `null` for a name that is not in the table, as the ids of the new library and of a host are not.
 * @example
 * legacyPanelName('selection');   // { id: 'inspect', tab: 'select', section: null, kind: '0.12', ... }
 */
export function legacyPanelName(name) {
  if (typeof name !== 'string') return null;
  const entry = LEGACY_PANEL_NAMES.find((item) => item.name === name);
  if (!entry) return null;
  return { ...entry, also: [...entry.also], instead: insteadOf(entry) };
}

/**
 * The key a panel name opens under: the section for a name that means a
 * section, else the panel id. A name that is not in the table is its own key.
 * @public
 * @param {string} name
 * @returns {string}
 * @example
 * legacyPanelKey('camera');   // 'camera' (the section of the scene view)
 * legacyPanelKey('mappers');  // 'mapping'
 * legacyPanelKey('lab.notes'); // 'lab.notes'
 */
export function legacyPanelKey(name) {
  const entry = legacyPanelName(name);
  return entry ? (entry.section ?? entry.id) : name;
}

/**
 * Reads a value of the option `panels` of 0.12 and of the new library.
 * @public
 * @param {boolean | string | string[] | null | undefined} value - `true`, `'default'` or `'all'` (every panel), a name, or a list of names.
 * @returns {Array<{ name: string, key: string, entry: LegacyPanelName | null }> | null} `null` for every panel. Else one item per name, in order: `key` is the id or the section that may open, `entry` what the table says of an earlier name (`null` for an id of the new library or of a host).
 * @example
 * legacyPanelList(['camera', 'mappers']);   // [{ name: 'camera', key: 'camera', ... }, { name: 'mappers', key: 'mapping', ... }]
 * legacyPanelList('all');                   // null
 */
export function legacyPanelList(value) {
  if (value === undefined || value === null || ALL_PANELS.includes(value)) return null;
  const names = Array.isArray(value) ? value : [value];
  const list = [];
  for (const name of names) {
    if (typeof name !== 'string' || !name.trim()) continue;
    const trimmed = name.trim();
    const entry = legacyPanelName(trimmed);
    list.push({ name: trimmed, key: entry ? (entry.section ?? entry.id) : trimmed, entry });
  }
  return list;
}
