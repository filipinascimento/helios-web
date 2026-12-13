/**
 * Tools: the entries of the registry collection `tools`. A toolbar turns
 * each entry into one button.
 *
 * Specification: docs/ui/spec/08_bars_and_tools.md, section 3.
 */

/**
 * What the functions of a tool get beside the Helios instance.
 * @typedef {object} ToolContext
 * @property {(key: string, params?: Record<string, unknown>) => string} t - The text of a string key, in the language of the toolbar.
 * @property {object | null} settings - The settings store of the toolbar's scope.
 * @property {Readonly<Record<string, unknown>>} options - The `options` of the toolbar: values its tools read, such as `zoomFactor`.
 * @property {Record<string, unknown>} state - An object the toolbar keeps for this tool as long as its button lives: what a tool remembers between two reads.
 * @property {() => void} refresh - Reads this tool again at the next frame: call it after `state` changed.
 * @property {HTMLElement} toolbar - The toolbar.
 */

/**
 * A value, or a function of the Helios instance that gives it. A function
 * that declares a parameter is not asked while there is no instance.
 * @template T
 * @typedef {T | ((helios: object | undefined, context: ToolContext) => T)} Dynamic
 */

/**
 * @typedef {object} ToolSpec
 * @property {string} id - `'view.fit'`. A host's ids start with its own prefix: `'lab.snapshot'`.
 * @property {string} group - `'edit'`, `'select'`, `'view'`, or a host's group. A toolbar shows groups.
 * @property {Dynamic<string>} label - The name of the button, and its tooltip. A string key \`tool.<id>.label\` of the catalogue replaces it.
 * @property {Dynamic<string>} [icon] - An icon name.
 * @property {Dynamic<string>} [text] - A short text shown in place of an icon: `'2D'`.
 * @property {Dynamic<string>} [hint] - The text of the tooltip when it says more than the name: `'Add node (hold Shift to remove)'`.
 * @property {number} [order] - The place within the group. Default: after the tools that have one, in the order of registration.
 * @property {string[]} [requires] - Capabilities. The tool has no button while one is missing.
 * @property {(helios: object | undefined, context: ToolContext) => boolean} [visible] - Default: shown.
 * @property {(helios: object | undefined, context: ToolContext) => boolean} [enabled] - Default: enabled.
 * @property {(helios: object | undefined, context: ToolContext) => boolean} [pressed] - Makes the button a toggle. In a set (`exclusive`) it says which tool is the pressed one; without it the one pressed last is.
 * @property {string} [exclusive] - Tools with one name are a set of which one is pressed.
 * @property {(helios: object | undefined, context: ToolContext) => boolean} [busy] - Sets `aria-busy`.
 * @property {(helios: object | undefined, event: Event, context: ToolContext) => (unknown | Promise<unknown>)} [run] - What a press does. While a promise it returns is pending the button is busy and a press does nothing.
 * @property {string} [command] - A command id: the tool runs the command and is enabled as the command is, and its tooltip shows the command's shortcut. With `run` too, `run` is what the tool does where the command is not registered: in a toolbar outside a workspace.
 * @property {(helios: object | undefined, context: ToolContext) => object[]} [menu] - The items of a menu the button opens in place of running. The button is busy while what an item runs is pending.
 * @property {'vertical' | 'horizontal'} [menuOrientation] - Default: `'vertical'`.
 * @property {string[]} [watch] - What changes a dynamic value: an entry with a colon is a Helios event (`'camera:change'`), any other a settings key.
 * @property {(context: { helios: object | undefined, tool: ToolSpec, toolbar: HTMLElement }) => HTMLElement} [render] - A custom item, for what a button cannot show. The element can take focus and has `data-bar-item`.
 */

const FUNCTIONS = Object.freeze(['visible', 'enabled', 'pressed', 'busy', 'run', 'menu', 'render']);
const DYNAMIC = Object.freeze(['label', 'icon', 'text', 'hint']);
const LISTS = Object.freeze(['requires', 'watch']);

function fail(message) {
  throw new TypeError(`Helios UI: ${message}`);
}

/**
 * Checks a tool before a registry stores it, and returns the copy that is stored.
 * @public
 * @param {ToolSpec} value
 * @returns {Readonly<ToolSpec>} A frozen copy.
 * @throws {TypeError} For a tool without an id, a group or a label; for one that does nothing (no `run`, `command`, `menu` or `render`); and for a member of the wrong type.
 * @example
 * normalizeToolSpec({ id: 'lab.reset', group: 'view', icon: 'history', label: 'Reset view', run: (helios) => helios.requestFrameNetwork() });
 */
export function normalizeToolSpec(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('a tool is an object: { id, group, label, run }.');
  const { id } = value;
  if (typeof id !== 'string' || !id) fail('a tool has an id.');
  const spec = { id };
  if (typeof value.group !== 'string' || !value.group) fail(`the tool "${id}" has a group: 'edit', 'select', 'view', or one of your own.`);
  spec.group = value.group;
  for (const name of DYNAMIC) {
    const member = value[name];
    if (member === undefined || member === null) continue;
    if (typeof member !== 'string' && typeof member !== 'function') fail(`${name} of the tool "${id}" is a string, or a function that returns one.`);
    spec[name] = member;
  }
  if (spec.label === undefined || spec.label === '') fail(`the tool "${id}" has a label: it is the name of its button.`);
  if (value.order !== undefined && value.order !== null) {
    if (!Number.isFinite(value.order)) fail(`the order of the tool "${id}" is a number.`);
    spec.order = value.order;
  }
  for (const name of LISTS) {
    const member = value[name];
    if (member === undefined || member === null) continue;
    if (!Array.isArray(member) || member.some((entry) => typeof entry !== 'string' || !entry)) fail(`${name} of the tool "${id}" is a list of names.`);
    spec[name] = Object.freeze([...member]);
  }
  for (const name of FUNCTIONS) {
    const member = value[name];
    if (member === undefined || member === null) continue;
    if (typeof member !== 'function') fail(`${name} of the tool "${id}" is a function.`);
    spec[name] = member;
  }
  for (const name of ['exclusive', 'command']) {
    const member = value[name];
    if (member === undefined || member === null || member === '') continue;
    if (typeof member !== 'string') fail(`${name} of the tool "${id}" is a name.`);
    spec[name] = member;
  }
  if (value.menuOrientation !== undefined && value.menuOrientation !== null) {
    if (value.menuOrientation !== 'vertical' && value.menuOrientation !== 'horizontal') fail(`menuOrientation of the tool "${id}" is 'vertical' or 'horizontal'.`);
    spec.menuOrientation = value.menuOrientation;
  }
  if (!spec.run && !spec.command && !spec.menu && !spec.render) fail(`the tool "${id}" does nothing: give it run, command, menu or render.`);
  return Object.freeze(spec);
}

/**
 * The tools of a collection that a toolbar shows, in order: by the groups
 * asked for, then by `order`, then by registration.
 * @public
 * @param {Array<[string, ToolSpec]>} entries - The entries of a collection, in the order of registration.
 * @param {{ groups?: string[] | null, ids?: string[] | null }} [options] - `ids`: exactly these tools, in this order. `groups`: the tools of these groups, group by group. Neither: every tool, the groups in the order they first appear.
 * @returns {ToolSpec[]}
 */
export function orderTools(entries, { groups = null, ids = null } = {}) {
  const specs = entries.map(([, spec]) => spec);
  if (ids) {
    const byId = new Map(specs.map((spec) => [spec.id, spec]));
    return ids.map((id) => byId.get(id)).filter(Boolean);
  }
  const wanted = groups ?? [...new Set(specs.map((spec) => spec.group))];
  const out = [];
  for (const group of wanted) {
    const members = specs.filter((spec) => spec.group === group);
    // A stable sort: tools without an order come after the ones that have one, as they were registered.
    members.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
    out.push(...members);
  }
  return out;
}
