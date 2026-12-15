// What a screen reader is given while a user works: the helper of tests/ui-a11y-flows.spec.js.
//
// A `Listener` keeps a transcript of lines such as `button "Data", not pressed` or `status: "3 nodes selected"`:
//
// - Focus: after each step, the node with focus in Chromium's own accessibility tree (CDP `Accessibility`), with its
//   role, name, value, states and description, the way a screen reader reads them out. When focus enters a named
//   landmark, region, group, dialog, tab panel, toolbar, table or list, that container is said first, as screen
//   readers do (`enter region "Scene"`). A change of the focused node's value or state without a move is said too.
// - Live regions: a recorder in the page (a `MutationObserver`) notes every text a live region shows, in order:
//   an element with `aria-live` other than `off`, or with the role `status`, `alert`, `log` or `timer`, or an
//   `output` (implicitly `status`), rendered and outside `aria-hidden`. A region with `aria-atomic="false"` says
//   only the text nodes that changed. This part needs no CDP and runs in every engine.
//
// Each step also checks what the pass asks of every stop: a role and a name, focus not left on the page, and no two
// different controls in the focused node's named container with the same role and name. Those are collected in
// `problems`; a spec asserts that it is empty.
import { expect } from '@playwright/test';

/** Roles that a user operates. */
export const CONTROL_ROLES = new Set([
  'button', 'checkbox', 'combobox', 'link', 'listbox', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option',
  'radio', 'searchbox', 'slider', 'spinbutton', 'switch', 'tab', 'textbox', 'treeitem', 'PopUpButton', 'ToggleButton',
  'textField', 'gridcell', 'row', 'separator', 'scrollbar', 'MenuListPopup', 'MenuListOption', 'ColorWell',
]);

/** Containers a screen reader says when focus enters them (a name is needed for most of them to be said). */
const CONTAINER_ROLES = new Set([
  'region', 'complementary', 'navigation', 'main', 'banner', 'contentinfo', 'form', 'search', 'dialog', 'alertdialog',
  'group', 'radiogroup', 'tabpanel', 'toolbar', 'tablist', 'table', 'grid', 'treegrid', 'listbox', 'menu', 'menubar',
  'tree', 'list', 'application',
]);

/** Containers that are said even without a name. */
const SAID_UNNAMED = new Set(['dialog', 'alertdialog', 'table', 'grid', 'treegrid', 'menu', 'menubar', 'listbox', 'tablist', 'toolbar']);

/** Containers that bound the check "no two controls with one role and name". */
const SCOPE_ROLES = new Set(['region', 'complementary', 'navigation', 'dialog', 'alertdialog', 'group', 'radiogroup', 'tabpanel', 'toolbar', 'form', 'search', 'menu', 'listbox', 'tablist']);

/** Roles whose items are counted ("2 of 5"). */
const POSITIONED = new Map([['tab', 'tablist'], ['radio', 'radiogroup'], ['option', 'listbox'], ['menuitem', 'menu'], ['menuitemradio', 'menu'], ['menuitemcheckbox', 'menu'], ['treeitem', 'tree'], ['MenuListOption', 'MenuListPopup']]);

const SKIPPED_ROLES = new Set(['generic', 'none', 'presentation', 'StaticText', 'InlineTextBox', 'LineBreak', 'paragraph', 'LayoutTable', 'LayoutTableRow', 'LayoutTableCell']);

const property = (node, name) => node.properties?.find((item) => item.name === name)?.value?.value;
const quote = (text) => JSON.stringify(text ?? '');

/**
 * Says a node in one line: role, name, value, states, then the description.
 * @param {object} node - a CDP `Accessibility.AXNode`
 * @param {{ position?: string }} [extra]
 * @returns {string}
 */
export function sayNode(node, { position = '', current = '', cell = '' } = {}) {
  const role = node.role?.value ?? 'unknown';
  const name = (node.name?.value ?? '').trim();
  const parts = [`${role} ${quote(name)}`];
  const value = node.value?.value;
  const valuetext = property(node, 'valuetext');
  if (valuetext != null && valuetext !== '') parts.push(`value ${quote(valuetext)}`);
  else if (value != null && value !== '' && !(role === 'button' && String(value) === name)) parts.push(`value ${quote(String(value))}`);
  const level = property(node, 'level');
  if (level != null && role === 'heading') parts.push(`level ${level}`);
  const checked = property(node, 'checked');
  if (checked != null) parts.push(checked === 'mixed' ? 'mixed' : checked === 'true' ? (role === 'switch' ? 'on' : 'checked') : (role === 'switch' ? 'off' : 'not checked'));
  const pressed = property(node, 'pressed');
  if (pressed != null) parts.push(pressed === 'mixed' ? 'mixed' : pressed === 'true' ? 'pressed' : 'not pressed');
  const expanded = property(node, 'expanded');
  if (expanded != null) parts.push(expanded ? 'expanded' : 'collapsed');
  const selected = property(node, 'selected');
  if (selected === true) parts.push('selected');
  const hasPopup = property(node, 'hasPopup');
  if (hasPopup && hasPopup !== 'false') parts.push(`has popup ${hasPopup}`);
  if (property(node, 'modal') === true) parts.push('modal');
  const invalid = property(node, 'invalid');
  if (invalid && invalid !== 'false') parts.push('invalid');
  if (property(node, 'required') === true) parts.push('required');
  if (property(node, 'disabled') === true) parts.push('dimmed');
  if (property(node, 'readonly') === true) parts.push('read-only');
  if (current && current !== 'false') parts.push(current === 'true' ? 'current' : `current ${current}`);
  if (position) parts.push(position);
  if (cell) parts.push(cell);
  const description = (node.description?.value ?? '').trim();
  if (description) parts.push(`description ${quote(description)}`);
  return parts.join(', ');
}

/** Records, in the page, every text a live region shows. Runs in the page. */
function installLiveRecorder() {
  if (window.__a11yLive) return;
  const said = [];
  const last = new WeakMap();
  const liveRoot = (start) => {
    for (let node = start?.nodeType === 1 ? start : start?.parentElement; node; node = node.parentElement ?? node.getRootNode()?.host ?? null) {
      const live = node.getAttribute('aria-live');
      if (live === 'off') return null;
      if (live === 'polite' || live === 'assertive') return node;
      const role = (node.getAttribute('role') ?? '').trim();
      if (['status', 'alert', 'log', 'timer'].includes(role)) return node;
      if (node.localName === 'output' && !role) return node;
    }
    return null;
  };
  const shown = (node) => {
    if (node.closest('[aria-hidden="true"], [inert]')) return false;
    return node.checkVisibility ? node.checkVisibility({ visibilityProperty: true }) : node.getClientRects().length > 0;
  };
  // The text a reader takes: text nodes of rendered elements; an element's aria-label stands for its content.
  const texts = (root) => {
    const out = [];
    const visit = (node) => {
      if (node.nodeType === 3) { const text = node.data.replace(/\s+/g, ' ').trim(); if (text) out.push(text); return; }
      if (node.nodeType !== 1) return;
      if (node.hidden || node.getAttribute('aria-hidden') === 'true' || ['script', 'style', 'template'].includes(node.localName)) return;
      if (node !== root && !shown(node) && node.localName !== 'slot') return;
      const label = node.getAttribute('aria-label');
      if (label && node !== root) { out.push(label.trim()); return; }
      for (const child of node.childNodes) visit(child);
    };
    visit(root);
    return out;
  };
  const roots = new Set();
  const added = new Set();   // the elements that entered the page since the last flush
  let queued = false;
  const flush = () => {
    queued = false;
    for (const root of roots) {
      // A region that has just entered the page with its text: browsers announce an alert then, and a status not
      // always. The line says "(new)".
      const fresh = [...added].some((node) => node.contains(root));
      const before = last.get(root) ?? [];
      const now = root.isConnected && shown(root) ? texts(root) : [];
      last.set(root, now);
      if (!now.length || now.join(' ') === before.join(' ')) continue;
      const role = (root.getAttribute('role') ?? '').trim() || (root.localName === 'output' ? 'status' : 'live');
      const politeness = root.getAttribute('aria-live') ?? (role === 'alert' ? 'assertive' : 'polite');
      const atomic = root.getAttribute('aria-atomic') === 'false' ? false : root.getAttribute('aria-atomic') === 'true' || ['status', 'alert'].includes(role);
      const text = atomic ? now.join(' ') : now.filter((item) => !before.includes(item)).join(' ');
      if (text) said.push({ role, politeness, text, fresh: fresh && role !== 'alert' });
    }
    roots.clear();
    added.clear();
  };
  const note = (node) => {
    const root = liveRoot(node);
    if (root) roots.add(root);
    // A live region that arrives with its content.
    if (node?.nodeType === 1) for (const inner of node.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="log"], output')) { const r = liveRoot(inner); if (r) roots.add(r); }
    if (!queued) { queued = true; queueMicrotask(flush); }
  };
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      note(record.target);
      for (const node of record.addedNodes) {
        if (node.nodeType === 1) added.add(node);
        note(node);
      }
    }
  });
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'role', 'aria-live', 'aria-hidden', 'style', 'class', 'aria-label', 'open'] });
  // What the regions already show is not said.
  for (const node of document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="log"], output')) {
    const root = liveRoot(node);
    if (root) last.set(root, root.isConnected && shown(root) ? texts(root) : []);
  }
  window.__a11yLive = { said, take: () => said.splice(0, said.length) };
}

/**
 * Starts listening on a page. Call it once the interface is built.
 * @param {import('@playwright/test').Page} page
 * @param {{ cdp?: boolean }} [options] - `cdp`: read focus from Chromium's tree (Chromium only).
 */
export async function listen(page, { cdp = true } = {}) {
  const listener = new Listener(page);
  if (cdp) {
    listener.session = await page.context().newCDPSession(page);
    await listener.session.send('Accessibility.enable');
  }
  await page.evaluate(installLiveRecorder);
  await listener.read();
  return listener;
}

export class Listener {
  constructor(page) {
    this.page = page;
    this.session = null;
    /** @type {string[]} */
    this.lines = [];
    /** @type {string[]} */
    this.problems = [];
    this.tree = null;
    this.focusLine = '';
    this.focusId = '';
    this.chain = [];
    this.current = '';
  }

  /** Reads the full tree. Returns `{ nodes, byId, parent, focused }`. */
  async tree_() {
    const { nodes } = await this.session.send('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const parent = new Map();
    for (const node of nodes) for (const child of node.childIds ?? []) parent.set(child, node.nodeId);
    const focused = nodes.filter((node) => !node.ignored && property(node, 'focused') === true);
    // The innermost focused node (a document is focused around its active element).
    const inner = focused.filter((node) => !focused.some((other) => other !== node && this.#isAncestor(parent, node.nodeId, other.nodeId))).at(-1) ?? null;
    return { nodes, byId, parent, focused: inner };
  }

  #isAncestor(parent, ancestor, id) {
    for (let at = parent.get(id); at; at = parent.get(at)) if (at === ancestor) return true;
    return false;
  }

  #ancestors(tree, id) {
    const out = [];
    for (let at = tree.parent.get(id); at; at = tree.parent.get(at)) out.push(tree.byId.get(at));
    return out;
  }

  // The nodes below `id` that a reader sees, through ignored and generic wrappers.
  #children(tree, id) {
    const out = [];
    for (const child of tree.byId.get(id)?.childIds ?? []) {
      const node = tree.byId.get(child);
      if (!node) continue;
      if (node.ignored || (node.role?.value === 'generic' && !(node.name?.value))) out.push(...this.#children(tree, child));
      else out.push(node);
    }
    return out;
  }

  #descendants(tree, id, out = []) {
    for (const child of tree.byId.get(id)?.childIds ?? []) {
      const node = tree.byId.get(child);
      if (!node) continue;
      if (!node.ignored) out.push(node);
      this.#descendants(tree, child, out);
    }
    return out;
  }

  // The attributes of the element of a node (CDP `DOM.describeNode`).
  async #attributes(node) {
    if (!node?.backendDOMNodeId) return {};
    const result = await this.session.send('DOM.describeNode', { backendNodeId: node.backendDOMNodeId }).catch(() => null);
    const list = result?.node?.attributes ?? [];
    const out = {};
    for (let index = 0; index < list.length; index += 2) out[list[index]] = list[index + 1];
    return out;
  }

  // Where a node in a table is: "row 3 of 13, column "ID"", from aria-rowindex and aria-rowcount (what a reader
  // passes on) and the header of the cell's column. A row that has the focus itself says "row 3 of 13".
  async #cell(tree, node) {
    const ancestors = this.#ancestors(tree, node.nodeId).filter((item) => !item.ignored);
    const own = node.role?.value === 'row';
    const cell = own ? null : [node, ...ancestors].find((item) => ['cell', 'gridcell', 'columnheader', 'rowheader'].includes(item.role?.value));
    const row = own ? node : ancestors.find((item) => item.role?.value === 'row');
    const table = ancestors.find((item) => ['table', 'grid', 'treegrid'].includes(item.role?.value));
    if ((!cell && !own) || !row || !table) return '';
    const [rowAttributes, tableAttributes] = await Promise.all([this.#attributes(row), this.#attributes(table)]);
    const rows = this.#descendants(tree, table.nodeId).filter((item) => item.role?.value === 'row');
    const index = rowAttributes['aria-rowindex'] ?? String(rows.findIndex((item) => item.nodeId === row.nodeId) + 1);
    const count = tableAttributes['aria-rowcount'] ?? String(rows.length);
    if (own) return `row ${index} of ${count}`;
    const cells = this.#children(tree, row.nodeId);
    const column = cells.findIndex((item) => item.nodeId === cell.nodeId);
    const head = rows.map((item) => this.#children(tree, item.nodeId)).find((items) => items.some((item) => item.role?.value === 'columnheader'));
    const header = head?.[column];
    const headerName = header ? (header.name?.value ?? '').trim() : '';
    return `row ${index} of ${count}${headerName && header.nodeId !== cell.nodeId ? `, column ${quote(headerName)}` : ''}`;
  }

  #position(tree, node) {
    const role = node.role?.value;
    const container = POSITIONED.get(role);
    if (!container) return '';
    const owner = this.#ancestors(tree, node.nodeId).find((item) => !item.ignored && (item.role?.value === container || (container === 'menu' && item.role?.value === 'menubar')));
    if (!owner) return '';
    const items = this.#descendants(tree, owner.nodeId).filter((item) => item.role?.value === role);
    const index = items.findIndex((item) => item.nodeId === node.nodeId);
    return index < 0 ? '' : `${index + 1} of ${items.length}`;
  }

  async #sayContainer(tree, node) {
    const role = node.role?.value;
    const name = (node.name?.value ?? '').trim();
    const extra = [];
    if (role === 'table' || role === 'grid' || role === 'treegrid') {
      const attributes = await this.#attributes(node);
      const rows = this.#descendants(tree, node.nodeId).filter((item) => item.role?.value === 'row');
      const columns = rows.length ? this.#children(tree, rows[0].nodeId).length : 0;
      extra.push(`${attributes['aria-rowcount'] ?? rows.length} rows`, `${attributes['aria-colcount'] ?? columns} columns`);
    }
    if (property(node, 'modal') === true) extra.push('modal');
    const description = (node.description?.value ?? '').trim();
    if (description) extra.push(`description ${quote(description)}`);
    return `enter ${role}${name ? ` ${quote(name)}` : ''}${extra.length ? `, ${extra.join(', ')}` : ''}`;
  }

  /**
   * Reads focus and the live regions, and appends what changed since the last read.
   * @returns {Promise<string[]>} the lines added
   */
  async read() {
    const added = [];
    if (this.session) {
      const tree = await this.tree_();
      this.tree = tree;
      const node = tree.focused;
      const ancestors = node ? this.#ancestors(tree, node.nodeId).filter((item) => !item.ignored) : [];
      const chain = ancestors.filter((item) => CONTAINER_ROLES.has(item.role?.value) && ((item.name?.value ?? '').trim() || SAID_UNNAMED.has(item.role?.value)));
      const ids = chain.map((item) => item.backendDOMNodeId ?? item.nodeId);
      const role = node?.role?.value;
      const where = node ? (node.backendDOMNodeId ?? node.nodeId) : '';
      if (!node || role === 'RootWebArea' || role === 'WebArea') {
        if (this.focusId !== 'page') {
          added.push('focus: the page (nothing focused)');
          // Tab past the last control leaves the page for the browser's own controls; any other step must not.
          if (this.current && !/^(Shift\+)?Tab$/.test(this.current)) this.problems.push(`${this.current}: focus left on the page`);
          this.focusId = 'page';
          this.focusLine = '';
          this.chain = [];
        }
      } else {
        const attributes = await this.#attributes(node);
        const line = sayNode(node, { position: this.#position(tree, node), current: attributes['aria-current'] ?? '', cell: await this.#cell(tree, node) });
        if (where !== this.focusId) {
          const previous = new Set(this.chain);
          for (const item of [...chain].reverse()) if (!previous.has(item.backendDOMNodeId ?? item.nodeId)) added.push(await this.#sayContainer(tree, item));
          added.push(line);
          this.#check(tree, node, chain);
        } else if (line !== this.focusLine) {
          added.push(`now: ${line}`);
        }
        this.focusId = where;
        this.focusLine = line;
        this.chain = ids;
      }
    }
    const said = await this.page.evaluate(() => window.__a11yLive?.take() ?? []);
    for (const item of said) added.push(`${item.role}${item.fresh ? ' (new)' : ''}: ${quote(item.text)}`);
    this.lines.push(...added);
    return added;
  }

  // The checks of a stop: a role and a name; no two different controls in the nearest named container with one role and name.
  #check(tree, node, chain) {
    const role = node.role?.value;
    const name = (node.name?.value ?? '').trim();
    if (!name && CONTROL_ROLES.has(role) && role !== 'row') this.problems.push(`${this.current}: ${role} with no name`);
    const scope = chain.find((item) => SCOPE_ROLES.has(item.role?.value) && (item.name?.value ?? '').trim());
    if (!scope) return;
    const seen = new Map();
    for (const item of this.#descendants(tree, scope.nodeId)) {
      const itemRole = item.role?.value;
      if (!CONTROL_ROLES.has(itemRole) || itemRole === 'row' || itemRole === 'gridcell') continue;
      if (property(item, 'hidden') === true) continue;
      const itemName = (item.name?.value ?? '').trim();
      if (!itemName) continue;
      // The options of a list are compared within their list.
      const list = ['option', 'MenuListOption'].includes(itemRole)
        ? this.#ancestors(tree, item.nodeId).find((owner) => ['listbox', 'MenuListPopup', 'combobox'].includes(owner.role?.value))?.nodeId ?? ''
        : '';
      const key = `${itemRole} ${quote(itemName)}${list ? ` in list ${list}` : ''}`;
      if (seen.has(key) && seen.get(key) !== item.backendDOMNodeId) {
        const problem = `${scope.role.value} ${quote(scope.name.value)}: two controls ${key.replace(/ in list .*$/, ' in one list')}`;
        if (!this.problems.includes(problem)) this.problems.push(problem);
      }
      seen.set(key, item.backendDOMNodeId);
    }
  }

  /**
   * Runs one step and appends what it made the page say, under a heading line `> label`.
   * @param {string} label - the keys or the action, as a user would name it
   * @param {() => Promise<unknown>} action
   * @param {{ until?: RegExp | string, timeout?: number }} [options] - `until`: wait until a line said since the step
   *   began matches (a live region that is coalesced, a result that takes time)
   * @returns {Promise<string[]>} the lines of the step
   */
  async step(label, action, { until, timeout = 10_000 } = {}) {
    // What arrived since the last step belongs to it.
    const late = await this.read();
    if (late.length) this.lines.splice(this.lines.length - late.length, 0, '  (later)');
    this.current = label;
    this.lines.push(`> ${label}`);
    const start = this.lines.length;
    await action();
    await this.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await this.read();
    if (until) {
      const test = typeof until === 'string' ? (line) => line.includes(until) : (line) => until.test(line);
      await expect.poll(async () => { await this.read(); return this.lines.slice(start).some(test); }, { timeout, message: `"${label}" said ${until}` }).toBe(true);
    }
    return this.lines.slice(start);
  }

  /** Presses keys (space separated, as Playwright names them) as one step. */
  press(keys, options) {
    return this.step(keys, async () => { for (const key of keys.split(' ')) await this.page.keyboard.press(key); }, options);
  }

  /** The focused node now (reads the tree). */
  async focused() {
    const tree = await this.tree_();
    return tree.focused;
  }

  /** The line of the focused node now. */
  async focusedLine() {
    const tree = await this.tree_();
    return tree.focused ? sayNode(tree.focused, { position: this.#position(tree, tree.focused) }) : '';
  }

  /** Finds non-ignored nodes by role (and name, a string or a RegExp) in the current tree. */
  async find(role, name) {
    const tree = await this.tree_();
    const match = (value) => (name == null ? true : typeof name === 'string' ? value === name : name.test(value));
    return tree.nodes.filter((node) => !node.ignored && node.role?.value === role && match((node.name?.value ?? '').trim()));
  }

  /** The one-line form of nodes found by role and name. */
  async say(role, name) {
    const tree = await this.tree_();
    const match = (value) => (name == null ? true : typeof name === 'string' ? value === name : name.test(value));
    return tree.nodes.filter((node) => !node.ignored && node.role?.value === role && match((node.name?.value ?? '').trim()))
      .map((node) => sayNode(node, { position: this.#position(tree, node) }));
  }

  /**
   * The children (through wrappers) of the first node found by role and name, said; with `deep`, every node under
   * it that is not text or a wrapper.
   */
  async sayChildren(role, name, { deep = false } = {}) {
    const tree = await this.tree_();
    const node = tree.nodes.find((item) => !item.ignored && item.role?.value === role && (name == null || (item.name?.value ?? '').trim() === name));
    if (!node) return null;
    const list = deep ? this.#descendants(tree, node.nodeId) : this.#children(tree, node.nodeId);
    return list.filter((item) => !SKIPPED_ROLES.has(item.role?.value) && !(deep && item.role?.value === 'generic')).map((item) => sayNode(item));
  }

  /** Landmarks and headings, as a rotor lists them. */
  async outline() {
    const tree = await this.tree_();
    return tree.nodes.filter((node) => !node.ignored && (['region', 'complementary', 'navigation', 'main', 'banner', 'contentinfo', 'form', 'search', 'dialog', 'alertdialog', 'toolbar'].includes(node.role?.value) || node.role?.value === 'heading'))
      .map((node) => (node.role?.value === 'heading' ? `heading ${property(node, 'level')} ${quote(node.name?.value)}` : `${node.role.value} ${quote(node.name?.value ?? '')}`));
  }

  /** The transcript as text. */
  toString() {
    return this.lines.join('\n');
  }
}
