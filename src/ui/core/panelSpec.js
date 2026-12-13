/**
 * The entries of the `panels` collection: validation, defaults, and the
 * lookup of a panel or of a section that opens as a panel.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 8.2, and
 * docs/ui/spec/05_panels.md, sections 7 and 8.
 */

const ID = /^[a-z][a-z0-9._-]*$/;

/** The id of the one tab of a panel that declares none. */
export const MAIN_TAB = 'main';

/**
 * @typedef {object} PanelSpec
 * @property {string} id - `'scene'`, `'lab.counts'`.
 * @property {string} name - The title in the header.
 * @property {string} [shortName] - The label in the navigation rail. Default: `name`.
 * @property {string} [group] - `'Project'`, `'Data'`, `'View'`, `'Output'` or a group of the host's. Default: `'View'`.
 * @property {string} [icon] - An icon name.
 * @property {string} [iconPath] - Path data for a 24 by 24 view box, in place of a named icon.
 * @property {Record<string, string>} [tabs] - Tab id to label. Without it the panel has one tab, `main`, and shows no tab bar.
 * @property {Record<string, string>} [tabIcons] - Tab id to icon name.
 * @property {Record<string, { name: string, tab: string }>} [sections] - Groups that can open as panels of their own. Each id is also a panel id.
 * @property {boolean | Record<string, boolean>} [columns] - Whether the groups flow into columns in a top or bottom dock: for every tab, or per tab.
 * @property {number} [width] - The preferred width in pixels.
 * @property {string} [openTab] - The tab shown first. Default: the first.
 * @property {(tab: string, context: object) => string | void} [resolveTab] - Maps an old or virtual tab id to a real one.
 * @property {string[]} [requires] - Capabilities the panel needs.
 * @property {Record<string, string[]>} [tabRequires] - Tab id to the capabilities that tab needs. A tab the scope cannot use is not listed in the tab bar; a panel keeps a tab, so when none can be used the first stays.
 * @property {number} [order] - The place in the navigation rail.
 * @property {string[]} [keys] - The prefixes of the settings keys the panel owns, when they are not its id.
 * @property {readonly string[]} [hiddenGroups] - Ids of groups that are not drawn. Set by `panels.configure`.
 * @property {Function} [view] - A view class.
 * @property {(context: object) => void | (() => void) | Promise<void | (() => void)>} [render] - Fills `context.body`. May return a cleanup function.
 * @property {object} [schema] - A settings schema, drawn by `HeliosSettingsView`.
 */

function fail(message) {
  throw new TypeError(`Helios UI: ${message}`);
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// A view class describes its panel with static members.
function fromViewClass(View) {
  return {
    id: View.id,
    name: View.title ?? View.panelName,
    shortName: View.shortName,
    group: View.group,
    icon: View.icon,
    iconPath: View.iconPath,
    tabs: View.tabs,
    tabIcons: View.tabIcons,
    sections: View.sections,
    columns: View.columns,
    width: View.width,
    openTab: View.openTab,
    resolveTab: typeof View.resolveTab === 'function' ? View.resolveTab.bind(View) : undefined,
    requires: View.requires,
    tabRequires: View.tabRequires,
    order: View.order,
    keys: View.keys,
    view: View,
  };
}

/**
 * Checks a panel specification and fills its defaults. A view class is read
 * through its static members (`id`, `title`, `tabs`, ...).
 *
 * @public
 * @param {PanelSpec | Function} input
 * @returns {Readonly<PanelSpec>} A frozen copy with `shortName`, `group`, `tabs` and `sections` filled in.
 * @throws {TypeError} When the id, the name, a tab or a section is not valid, or the specification gives no content. The message names the id, the tab or the section.
 * @example
 * const spec = normalizePanelSpec({ id: 'lab.counts', name: 'Counts', render({ body }) { body.textContent = '42'; } });
 * spec.tabs;   // { main: 'Counts' }
 */
export function normalizePanelSpec(input) {
  const source = typeof input === 'function' ? fromViewClass(input) : input;
  if (!isRecord(source)) fail('a panel specification is an object or a view class.');
  const { id } = source;
  if (typeof id !== 'string' || !ID.test(id)) {
    fail(`the panel id ${JSON.stringify(id)} is not valid: it starts with a lowercase letter and holds lowercase letters, digits, ".", "_" and "-".`);
  }
  const name = typeof source.name === 'string' ? source.name.trim() : '';
  if (!name) fail(`the panel "${id}" needs a name.`);
  const contents = ['view', 'render', 'schema'].filter((field) => source[field] != null);
  if (!contents.length) fail(`the panel "${id}" needs a view, a render function or a schema.`);
  if (source.view != null && typeof source.view !== 'function') fail(`the view of the panel "${id}" is not a class.`);
  if (source.render != null && typeof source.render !== 'function') fail(`the render of the panel "${id}" is not a function.`);

  let tabs;
  if (source.tabs == null) {
    tabs = { [MAIN_TAB]: name };
  } else {
    if (!isRecord(source.tabs) || !Object.keys(source.tabs).length) fail(`the tabs of the panel "${id}" are an object of tab id to label, with at least one tab.`);
    tabs = {};
    for (const [tab, label] of Object.entries(source.tabs)) {
      if (!ID.test(tab)) fail(`the tab id ${JSON.stringify(tab)} of the panel "${id}" is not valid.`);
      if (typeof label !== 'string' || !label.trim()) fail(`the tab "${tab}" of the panel "${id}" needs a label.`);
      tabs[tab] = label;
    }
  }
  const sections = {};
  if (source.sections != null) {
    if (!isRecord(source.sections)) fail(`the sections of the panel "${id}" are an object of section id to { name, tab }.`);
    for (const [section, entry] of Object.entries(source.sections)) {
      if (!ID.test(section)) fail(`the section id ${JSON.stringify(section)} of the panel "${id}" is not valid.`);
      if (section === id) fail(`the section "${section}" has the id of its own panel.`);
      if (!isRecord(entry) || typeof entry.name !== 'string' || !entry.name.trim()) fail(`the section "${section}" of the panel "${id}" needs a name.`);
      if (!Object.hasOwn(tabs, entry.tab)) fail(`the section "${section}" of the panel "${id}" names the tab ${JSON.stringify(entry.tab)}, which the panel does not have.`);
      sections[section] = Object.freeze({ name: entry.name, tab: entry.tab });
    }
  }
  const tabRequires = {};
  if (source.tabRequires != null) {
    if (!isRecord(source.tabRequires)) fail(`the tab capabilities of the panel "${id}" are an object of tab id to capability names.`);
    for (const [tab, needs] of Object.entries(source.tabRequires)) {
      if (!Object.hasOwn(tabs, tab)) fail(`the panel "${id}" names capabilities for the tab ${JSON.stringify(tab)}, which it does not have.`);
      if (!Array.isArray(needs) || needs.some((name) => typeof name !== 'string' || !name)) fail(`the capabilities of the tab "${tab}" of the panel "${id}" are a list of capability names.`);
      tabRequires[tab] = Object.freeze([...needs]);
    }
  }
  if (source.openTab != null && !Object.hasOwn(tabs, source.openTab)) fail(`the panel "${id}" opens on the tab ${JSON.stringify(source.openTab)}, which it does not have.`);
  if (source.width != null && !(typeof source.width === 'number' && Number.isFinite(source.width) && source.width > 0)) fail(`the width of the panel "${id}" is a positive number of pixels.`);

  return Object.freeze({
    ...source,
    id,
    name,
    shortName: typeof source.shortName === 'string' && source.shortName.trim() ? source.shortName : name,
    group: typeof source.group === 'string' && source.group ? source.group : 'View',
    tabs: Object.freeze(tabs),
    tabIcons: Object.freeze({ ...(isRecord(source.tabIcons) ? source.tabIcons : {}) }),
    sections: Object.freeze(sections),
    requires: Object.freeze(Array.isArray(source.requires) ? [...source.requires] : []),
    tabRequires: Object.freeze(tabRequires),
  });
}

/**
 * The tabs of a panel in order, as a tab bar takes them.
 * @public
 * @param {PanelSpec} spec - A normalized specification.
 * @returns {Array<{ id: string, label: string, icon?: string }>}
 */
export function panelTabs(spec) {
  return Object.entries(spec.tabs ?? {}).map(([id, label]) => {
    const icon = spec.tabIcons?.[id];
    return icon ? { id, label, icon } : { id, label };
  });
}

/**
 * The tabs of a panel that a scope can use: those of `panelTabs` whose
 * capabilities (`spec.tabRequires`) the scope has. A panel keeps a tab: when
 * no tab can be used, the first stays.
 * @public
 * @param {PanelSpec} spec - A normalized specification.
 * @param {{ allows(names: string[]): boolean } | null} [capabilities] - The capabilities of the scope. Without them every tab is listed.
 * @returns {Array<{ id: string, label: string, icon?: string }>}
 * @example
 * usablePanelTabs(spec, workspace.capabilities).map((tab) => tab.id);   // ['figure', 'network']
 */
export function usablePanelTabs(spec, capabilities = null) {
  const tabs = panelTabs(spec);
  const needs = spec.tabRequires ?? {};
  if (typeof capabilities?.allows !== 'function') return tabs;
  const usable = tabs.filter((tab) => !needs[tab.id]?.length || capabilities.allows(needs[tab.id]));
  return usable.length ? usable : tabs.slice(0, 1);
}

/**
 * Whether the groups of a tab flow into columns in a top or bottom dock.
 * @public
 * @param {PanelSpec} spec
 * @param {string} tab
 * @returns {boolean}
 */
export function panelTabHasColumns(spec, tab) {
  const columns = spec?.columns;
  if (columns === true) return true;
  return isRecord(columns) && Boolean(columns[tab]);
}

/**
 * Finds what a panel id names: a panel, or a section of a panel that opens
 * as a panel of its own.
 * @public
 * @param {{ get(id: string): PanelSpec | undefined, entries(): Array<[string, PanelSpec]> } | null | undefined} panels - The `panels` collection of a registry.
 * @param {string} id
 * @returns {{ spec: PanelSpec, section: string | null } | null}
 * @example
 * resolvePanel(registry.panels, 'shading');   // { spec: <scene>, section: 'shading' }
 */
export function resolvePanel(panels, id) {
  if (!panels || typeof id !== 'string' || !id) return null;
  const spec = panels.get(id);
  if (spec) return { spec, section: null };
  for (const [, candidate] of panels.entries()) {
    if (candidate?.sections && Object.hasOwn(candidate.sections, id)) return { spec: candidate, section: id };
  }
  return null;
}

/**
 * The `prepare` hook of the `panels` collection: normalizes the entry and
 * checks its ids against the panels and sections that are registered.
 * @param {PanelSpec | Function} value
 * @param {{ entries(): Array<[string, PanelSpec]> }} collection
 * @returns {Readonly<PanelSpec>}
 */
export function preparePanelEntry(value, collection) {
  const spec = normalizePanelSpec(value);
  const own = Object.keys(spec.sections);
  for (const [otherId, other] of collection.entries()) {
    if (otherId === spec.id) continue;   // the entry being replaced, or shadowed
    const theirs = other?.sections ? Object.keys(other.sections) : [];
    if (theirs.includes(spec.id)) fail(`the panel id "${spec.id}" is already the id of a section of the panel "${otherId}".`);
    for (const section of own) {
      if (section === otherId) fail(`the section "${section}" of the panel "${spec.id}" has the id of the panel "${otherId}".`);
      if (theirs.includes(section)) fail(`the section "${section}" of the panel "${spec.id}" is already a section of the panel "${otherId}".`);
    }
  }
  return spec;
}

/** The narrowest and the widest a panel can be made, in pixels. */
export const PANEL_WIDTH_RANGE = Object.freeze({ min: 240, max: 650 });

/** The width of a panel whose specification names none, in pixels. */
export const PANEL_DEFAULT_WIDTH = 322;

/** Where a panel can be. */
export const PANEL_DOCKS = Object.freeze(['left', 'right', 'top', 'bottom', 'float', 'sheet', 'external']);

/**
 * Limits a panel width to 240 to 650 pixels.
 * @public
 * @param {number} width
 * @returns {number}
 */
export function clampPanelWidth(width) {
  return Math.min(PANEL_WIDTH_RANGE.max, Math.max(PANEL_WIDTH_RANGE.min, Math.round(width)));
}

/**
 * Reads the dock of a panel: one of the known docks, with the 0.12 value
 * `'free'` read as `'float'`.
 * @public
 * @param {unknown} dock
 * @returns {string | null} `null` for a value that is not a dock.
 */
export function normalizePanelDock(dock) {
  if (dock === 'free') return 'float';
  return PANEL_DOCKS.includes(dock) ? dock : null;
}

/**
 * @typedef {object} PanelState
 * @property {string} [key] - The panel's id.
 * @property {string | null} [tab]
 * @property {'left' | 'right' | 'top' | 'bottom' | 'float' | 'sheet' | 'external'} [dock]
 * @property {boolean} [pinned]
 * @property {number} [width] - 240 to 650.
 * @property {number} [x] - The window position as chosen, not as limited to the viewport.
 * @property {number} [y]
 * @property {number | null} [height] - A window height chosen by the user.
 * @property {boolean} [collapsed]
 */

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/**
 * Reads a saved panel state: the fields it knows, each checked, and nothing
 * else. The shape of 0.12 is read too: `position: { x, y }` (or
 * `lastFreePosition`) gives `x` and `y`, and `dock: 'free'` gives `'float'`.
 *
 * @public
 * @param {unknown} state
 * @returns {PanelState} Only the fields that were given and valid.
 * @example
 * normalizePanelState({ position: { x: 40, y: 80 }, dock: 'free', width: 900, collapsed: true });
 * // { dock: 'float', width: 650, x: 40, y: 80, collapsed: true }
 */
export function normalizePanelState(state) {
  const result = {};
  if (!isRecord(state)) return result;
  if (typeof state.key === 'string' && state.key) result.key = state.key;
  if (typeof state.tab === 'string' && state.tab) result.tab = state.tab;
  else if (state.tab === null) result.tab = null;
  const dock = normalizePanelDock(state.dock);
  if (dock) result.dock = dock;
  if (typeof state.pinned === 'boolean') result.pinned = state.pinned;
  if (finite(state.width) && state.width > 0) result.width = clampPanelWidth(state.width);
  const position = [state, state.position, state.lastFreePosition].find((source) => isRecord(source) && finite(source.x) && finite(source.y));
  if (position) {
    result.x = position.x;
    result.y = position.y;
  }
  if (finite(state.height) && state.height > 0) result.height = state.height;
  else if (state.height === null) result.height = null;
  if (typeof state.collapsed === 'boolean') result.collapsed = state.collapsed;
  return result;
}
