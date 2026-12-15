/**
 * The Inspect & select view: working with elements. Looking at one,
 * selecting many, hiding some, and how the canvas shows each state.
 *
 * Specification: docs/ui/spec/11_views_project_and_data.md, section 4.
 *
 * The view keeps no view of the network's memory: the inspector grid and the
 * rule builders read their values themselves, inside buffer sessions of
 * their own, and the selection, the filters and the interaction styles are
 * read from the engine's behaviors and state keys.
 */
import { readColor, writeColor } from '../components/controls/color.js';
import { listAttributes } from '../components/data/attributes.js';
import { HeliosInspectorGrid } from '../components/data/HeliosInspectorGrid.js';
import { HeliosRuleList } from '../components/data/HeliosRuleList.js';
import { ruleState } from '../components/data/rules.js';
import { frameThrottle } from '../core/timing.js';
import { inspectViewStyles } from './HeliosInspectView.styles.js';
import { HeliosView } from './HeliosView.js';

const SELECTION = 'behaviors.selection.';
const HOVER = 'behaviors.hover.';
const FILTERS = 'behaviors.filters.';
const RENDER_ORDER = 'behaviors.appearance.interactionRenderOrder';
const SAVED_KEY = `${SELECTION}savedSelectionAttribute`;
const HOVER_FROM_HIGHLIGHT = `${HOVER}hoverStyleFromHighlight`;
const LABEL_SOURCE = `${HOVER}hoverLabelSource`;
const FILTER_RULES = `${FILTERS}rules`;
const FILTER_ENABLED = `${FILTERS}enabled`;
const BACKGROUND = 'behaviors.appearance.background';
/** The engine's key of `helios.editing()`: the switch "Edit network". */
const EDITING_KEY = 'editing.enabled';
/** The id of the notice "Click a node or an edge on the graph." of "Pick on graph". */
const PICK_NOTICE = 'inspect.pick';

/** The value of the engine's saved-selection key that names no attribute: the selection as it is. */
const CURRENT_SELECTION = '__current_selection__';

/** The keys of the view's own state. */
const INSPECT_SCOPE = 'inspect.scope';
const EMPHASIS_STATE = 'inspect.emphasis.state';
const EMPHASIS_KIND = 'inspect.emphasis.kind';
const SELECTION_AUTO = 'selection.auto';
const SELECTION_NAME = 'selection.name';
const FILTER_SCOPE = 'filter.scope';

/** The prefix of the rule builder of "Select matching nodes". */
const SELECTION_RULE = 'selection.node.rule';
const filterRuleKey = (scope) => `filter.${scope}.rule`;

const SCOPES = Object.freeze(['node', 'edge']);

/** The tab ids of the 0.12 panel names, as this view's: the Selection panel and the Inspector panel. */
const TAB_ALIASES = Object.freeze({ selection: 'select', inspector: 'inspect' });

/**
 * The state of the interface the view keeps for the session. Registered by
 * the view, owned by its panel.
 */
const UI_STATE = Object.freeze({
  [INSPECT_SCOPE]: Object.freeze({ type: 'string', default: 'node' }),
  [SELECTION_AUTO]: Object.freeze({ type: 'boolean', default: false }),
  [SELECTION_NAME]: Object.freeze({ type: 'string', default: 'selection' }),
  [FILTER_SCOPE]: Object.freeze({ type: 'string', default: 'node' }),
  [EMPHASIS_STATE]: Object.freeze({ type: 'string', default: 'selected' }),
  [EMPHASIS_KIND]: Object.freeze({ type: 'string', default: 'node' }),
});

/** The states the Emphasis editor edits, in the order of its State select. */
const EMPHASIS_STATES = Object.freeze(['selected', 'hover', 'highlighted', 'otherSelected', 'otherHighlighted']);

/**
 * Where each state's style lives: a state key per kind of element, and for
 * the two "Other" states the key of the automatic tone.
 */
const STYLE_KEYS = Object.freeze({
  selected: Object.freeze({ node: `${SELECTION}selectedNodeStyle`, edge: `${SELECTION}selectedEdgeStyle` }),
  hover: Object.freeze({ node: `${HOVER}nodeStyle`, edge: `${HOVER}edgeStyle` }),
  highlighted: Object.freeze({ node: `${HOVER}highlightedNodeStyle`, edge: `${HOVER}highlightedEdgeStyle` }),
  otherSelected: Object.freeze({
    node: `${SELECTION}otherSelectedNodeStyle`,
    edge: `${SELECTION}otherSelectedEdgeStyle`,
    tone: Object.freeze({ node: `${SELECTION}otherSelectedNodeTone`, edge: `${SELECTION}otherSelectedEdgeTone` }),
  }),
  otherHighlighted: Object.freeze({
    node: `${HOVER}otherHighlightNodeStyle`,
    edge: `${HOVER}otherHighlightEdgeStyle`,
    tone: Object.freeze({ node: `${HOVER}otherHighlightNodeTone`, edge: `${HOVER}otherHighlightEdgeTone` }),
  }),
});

/** Every key the Emphasis editor reads. */
const EMPHASIS_KEYS = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ EMPHASIS_STATES.flatMap((state) => {
  const entry = STYLE_KEYS[state];
  return [entry.node, entry.edge, ...(entry.tone ? [entry.tone.node, entry.tone.edge] : [])];
}));

/** The neutral colours of a style that has none of its own: multiply by white, add nothing. */
const NEUTRAL_MUL = Object.freeze([1, 1, 1, 1]);
const NEUTRAL_ADD = Object.freeze([0, 0, 0, 0]);

const DIRECTIONS = Object.freeze(['both', 'incoming', 'outgoing']);
// Where the slider of "Minimum component size" ends. The field beside it takes any size.
const COMPONENT_SLIDER_MAX = 10;
// Whether two lists hold the same rules: each rule compared by what a card shows of it, in any order.
const ruleMark = (rule) => `${rule?.scope === 'edge' ? 'edge' : 'node'}:${JSON.stringify(ruleState(rule))}`;
const sameRuleSet = (a, b) => {
  if (a.length !== b.length) return false;
  const marks = new Set(a.map(ruleMark));
  return b.every((rule) => marks.has(ruleMark(rule)));
};
const TARGETS = Object.freeze([['render', 'view.inspect.target.render'], ['render+layout', 'view.inspect.target.renderLayout']]);

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const hundredths = (value) => Math.round(value * 100) / 100;
const sameValue = (a, b) => (isNumber(a) && isNumber(b) ? Math.abs(a - b) < 1e-9 : a === b);

/**
 * The Inspect & select panel. Tabs: `inspect` (the attributes of the
 * selected elements, with editing), `select` (the selection, a rule that
 * selects matching nodes, and saved selections), `filter` (the filter rules
 * of nodes and edges) and `states` (how picking, hovering, highlighting and
 * selecting look). The group `filters` opens as a panel of its own.
 *
 * Built once and patched in place: a change of the selection patches the
 * count, the buttons and the inspector's scope; a change of the filter
 * patches the list of rules and the status that says what the filter leaves;
 * the Emphasis editor shows another style without being drawn again. The
 * settings are rows bound to the engine's state keys.
 *
 * The mockup's panel id `explore` opens this panel: it is an alias of the
 * arrangement (`PANEL_ID_ALIASES`), as are the 0.12 names `selection` and
 * `inspector`, which open the tabs `select` and `inspect` (`resolveTab` maps
 * those two names as tab ids too).
 *
 * Options: `editable` says whether the Inspector grid edits values. It is a
 * property of the view (`ui.panel('inspect').viewInstance.editable = false`)
 * and is also taken from the `params` of `ui.open('inspect', { params: {
 * editable: false } })`; a change patches the grid. While it is `null` (the
 * grid follows the engine) the Inspector tab shows the switch "Edit
 * network", bound to `editing.enabled`.
 *
 * Inspector picking: while the Inspector tab can be seen (its panel open,
 * not collapsed, in view, and the interface shown), the view keeps the
 * engine's inspector picking on (`helios.retainInspectorPicking()`), so that
 * a click on a node or an edge shows it in the grid whatever the picking
 * scopes are, without selecting it. A pick shows the picked element until
 * the selection changes to something not empty; while more than one node is
 * selected, a click on a node or on nothing shows the selection. "Select"
 * selects the picked element. When the picked element leaves the network the
 * grid says so. In the phone layout "Pick on graph" lowers the sheet and asks
 * for a click on the graph (Escape or "Cancel" end it); the sheet comes back
 * with the picked element.
 *
 * Group ids: `scope`, `grid` (Inspector); `current`, `match`,
 * `saved` (Selection); `filters` (Filters); `picking`, `emphasis`,
 * `connected`, `hover` (Interaction styles). Each is drawn by a method of its
 * own, `render<Group>Group(ui, context)`, which a subclass replaces to change
 * one group.
 *
 * @public
 * @fires helios-section-detach - From the Filters group, when "Open Filters as a separate panel" is pressed.
 * @example
 * // The Inspector of the built-in panel, read-only.
 * ui.open('inspect', { tab: 'inspect', params: { editable: false } });
 * @example
 * // The built-in panel, with one more row among the picking switches.
 * class LabInspectView extends HeliosInspectView {
 *   static tag = 'lab-inspect-view';
 *   renderPickingGroup(ui, context) {
 *     const group = super.renderPickingGroup(ui, context);
 *     group.append(ui.setting('lab.picking.lasso'));
 *     return group;
 *   }
 * }
 * ui.panels.set(LabInspectView);
 */
export class HeliosInspectView extends HeliosView {
  static tag = 'helios-inspect-view';

  static styles = [inspectViewStyles];

  static id = 'inspect';
  static title = 'Inspect & select';
  static shortName = 'Inspector';
  static group = 'Data';
  static icon = 'inspect';
  static tabs = { inspect: 'Inspector', select: 'Selection', filter: 'Filters', states: 'Interaction styles' };
  static tabIcons = { inspect: 'inspector', select: 'selection', filter: 'filters', states: 'interaction' };
  static openTab = 'inspect';
  static sections = { filters: { name: 'Filters', tab: 'filter' } };
  static columns = { filter: true };
  static width = 322;
  static requires = ['network'];
  /** What the Selection tab needs besides what the panel needs. */
  static tabRequires = { select: ['selection'] };
  static order = 22;
  // The grid, the rule builders and the bound rows follow the engine themselves, and the rest is patched
  // (`refresh`): only what the scope can do draws a tab again.
  static refreshOn = ['capabilities'];
  /**
   * The state keys the view shows: its own UI state, the rule builders'
   * state, and the keys of the selection, hover and filter behaviors and the
   * draw order of active items. `behaviors.selection.selectors.node.rules` is
   * covered and not shown (open question 2). Read by the parity test.
   */
  static keys = ['inspect', 'selection', 'filter', 'behaviors.selection', 'behaviors.hover', 'behaviors.filters', RENDER_ORDER, EDITING_KEY];

  static properties = {
    /**
     * Whether the Inspector grid edits values: `true`, `false`, or `null`
     * (the default) to follow `helios.editing()`, as the grid does by
     * itself. Also taken from `params.editable` of `ui.open`.
     */
    editable: { type: Boolean, attribute: false, default: null },
  };

  /**
   * Maps the tab ids of the 0.12 panel names to this view's: `selection`
   * gives `select` and `inspector` gives `inspect`. Other ids are kept.
   * @param {string} tab
   * @returns {string}
   */
  static resolveTab(tab) {
    return Object.hasOwn(TAB_ALIASES, tab) ? TAB_ALIASES[tab] : tab;
  }

  // What is patched for a reason: reason to the set of functions of the parts that are shown.
  #patches = new Map();
  // The inspector grids that are shown: `editable` is patched on them.
  #grids = new Set();
  // The "Edit network" switches that are shown: shown while `editable` is null.
  #editSwitches = new Set();
  // What follows the visibility of each Inspector tab that is drawn: called when the view enters or leaves the page.
  #pickers = new Set();
  // The element the last inspector pick showed, `{ scope, id }`, or null: kept when the tab is drawn again.
  #pick = null;
  // The params whose options were taken: options are read from one params object once, not at every draw.
  #optionsFrom = null;

  /**
   * Draws a tab. `params.editable` (`true`, `false` or `null`), when given,
   * sets the property `editable`. The tab ids `selection` and `inspector`
   * are mapped as by `resolveTab`.
   * @param {object} [options] - As for `HeliosView.activate`.
   * @returns {void | Promise<void>}
   */
  activate(options = {}) {
    const params = options?.params ?? null;
    if (params && params !== this.#optionsFrom) {
      this.#optionsFrom = params;
      if (Object.hasOwn(params, 'editable') && (params.editable === null || typeof params.editable === 'boolean')) this.editable = params.editable;
    }
    const tab = options?.tab ?? null;
    if (tab && Object.hasOwn(TAB_ALIASES, tab)) return super.activate({ ...options, tab: TAB_ALIASES[tab] });
    return super.activate(options);
  }

  update(changed) {
    super.update(changed);
    if (changed.has('editable')) {
      for (const grid of this.#grids) if (grid.editable !== this.editable) grid.editable = this.editable;
      for (const row of this.#editSwitches) if (row.hidden !== (this.editable !== null)) row.hidden = this.editable !== null;
    }
  }

  connected() {
    super.connected();
    for (const sync of this.#pickers) sync();
  }

  disconnected() {
    super.disconnected();
    // A view out of the page keeps nothing on: a move into the page again takes it back.
    for (const sync of this.#pickers) sync();
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'layout') for (const sync of this.#pickers) sync();
  }

  /**
   * Patches what the shown parts say about the selection (the count, the
   * buttons, the inspector's scope), the saved selections and the label
   * sources when attributes changed, and all of it when another network is
   * shown. Every other reason is left to `HeliosView`.
   * @param {string} [reason]
   * @param {unknown} [detail]
   */
  refresh(reason = '', detail = undefined) {
    for (const patch of [...(this.#patches.get(reason) ?? [])]) patch(detail);
    super.refresh(reason, detail);
  }

  // --- Inspector -------------------------------------------------------------

  /**
   * The tab `inspect`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context - What a draw is given: `{ signal, tab, params, view, panel, helios, settings }`.
   * @returns {HTMLElement[]}
   */
  renderInspectTab(ui, context) {
    this.#ensureState(ui);
    return [this.renderScopeGroup(ui, context), this.renderGridGroup(ui, context)];
  }

  /**
   * The group `scope`: Nodes or Edges, shown while both nodes and edges are
   * selected. Kept under `inspect.scope`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderScopeGroup(ui, context) {
    this.#ensureState(ui);
    const choice = ui.segment(INSPECT_SCOPE, SCOPES.map((scope) => [scope, this.t(`view.inspect.scope.${scope}`)]), 'node');
    // The switch that took the place of the 0.12 inspector's Nodes/Edges buttons: its pressed option reads the 0.12 tokens.
    choice.classList.add('helios-inspect-view__scope-switch');
    const group = ui.group({ id: 'scope', title: '' }, ui.row(this.t('view.inspect.scope'), choice));
    group.classList.add('helios-inspect-view__scope');
    const sync = () => {
      const { nodes, edges } = this.#count();
      const hidden = !(nodes && edges);
      if (group.hidden !== hidden) group.hidden = hidden;
    };
    this.#patch(['selection', 'network'], sync, context.signal);
    sync();
    return group;
  }

  /**
   * The group `grid`: "Edit network" (while `editable` is null and the grid
   * shows an element), "Pick on graph" (in the phone layout), the inspector
   * grid, which follows the selection and the editing state itself (or the
   * view's `editable`) and shows a picked element, and "Select" and
   * "Deselect" beside its heading. With nothing to inspect the group is
   * one line, the grid's "No nodes selected.".
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderGridGroup(ui, context) {
    const { signal } = context;
    const grid = this.el(HeliosInspectorGrid, { class: 'helios-inspect-view__grid', editable: this.editable });
    this.#grids.add(grid);
    signal.addEventListener('abort', () => this.#grids.delete(grid), { once: true });
    // The row shows and hides itself by its own rules: it stands in a part the view hides.
    const editing = this.el('div', { class: 'helios-inspect-view__part' }, ui.setting(EDITING_KEY, { label: this.t('view.inspect.editNetwork'), layout: 'spread' }));
    editing.hidden = this.editable !== null;
    this.#editSwitches.add(editing);
    signal.addEventListener('abort', () => this.#editSwitches.delete(editing), { once: true });
    // The switch stands beside what it makes editable: its place is hidden while the grid shows nothing.
    const editingPlace = this.el('div', { class: 'helios-inspect-view__part' }, editing);
    const pickOnGraph = ui.action(this.t('view.inspect.pickOnGraph'), () => { if (!pickOnGraph.blocked) picking.start(); });
    const top = this.el('div', { class: 'helios-view__actions' }, pickOnGraph);
    const select = ui.action(this.t('view.inspect.select'), () => { if (!select.blocked) picking.select(); });
    const deselect = ui.action(this.t('view.inspect.deselect'), () => {
      if (!deselect.blocked) this.#selection()?.clearSelection();
    });
    const actions = this.el('div', { class: 'helios-view__actions', attrs: { slot: 'actions' } }, select, deselect);
    grid.append(actions);
    // An attribute's name opens it in the Attributes tab of Network data.
    this.listen(grid, 'helios-attribute-activate', (event) => {
      const { scope, name } = event.detail ?? {};
      if (typeof name === 'string' && name) this.#run('panel.open', { id: 'data', tab: 'fields', keep: true, params: { attribute: { scope, name } } });
    }, { signal });
    const group = ui.group({ id: 'grid', title: '' }, editingPlace, top, grid);
    const picking = this.#followPicks({ grid, group, top, select, deselect, actions, editingPlace }, context);
    this.watch([INSPECT_SCOPE], () => picking.apply(), signal);
    this.#patch(['selection'], () => picking.selectionChanged(), signal);
    this.#patch(['network'], () => picking.reset(), signal);
    this.#patch(['topology'], () => picking.topologyChanged(), signal);
    return group;
  }

  // --- Selection -------------------------------------------------------------

  /**
   * The tab `select`. Without the capability `selection` it says that the
   * selection is not available.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderSelectTab(ui, context) {
    this.#ensureState(ui);
    const capabilities = this.context('capabilities') ?? null;
    const needs = this.constructor.tabRequires?.select ?? [];
    if (capabilities && needs.length && !capabilities.allows(needs)) {
      return [this.el('p', { class: 'helios-view__note', text: this.t('view.unavailable', { name: this.t('view.inspect.selectionTab') }) })];
    }
    return [this.renderCurrentGroup(ui, context), this.renderMatchGroup(ui, context), this.renderSavedGroup(ui, context)];
  }

  /**
   * The group `current`: the count of the selection, and Center, Expand
   * neighbors and Clear. The count and the buttons follow the selection in
   * place.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderCurrentGroup(ui, context) {
    const count = this.el('strong', { class: 'helios-inspect-view__count', attrs: { role: 'status' } });
    const press = (button, run) => () => {
      if (!button.blocked) run(this.#selection());
    };
    const center = ui.action(this.t('view.inspect.center'), () => press(center, (selection) => selection?.centerSelectedNodesOrNetwork())());
    const expand = ui.action(this.t('view.inspect.expand'), () => press(expand, (selection) => selection?.expandSelectionToNeighbors())());
    const clear = ui.action(this.t('view.inspect.clear'), () => press(clear, (selection) => selection?.clearSelection())());
    const sync = () => {
      const { nodes, edges } = this.#count();
      const text = this.t('view.inspect.count', {
        nodes: this.t('selection.nodes', { count: nodes }),
        edges: this.t('selection.edges', { count: edges }),
      });
      if (count.textContent !== text) count.textContent = text;
      const none = !this.#selection();
      const empty = nodes + edges === 0;
      if (center.disabled !== none) center.disabled = none;
      if (expand.disabled !== (none || nodes === 0)) expand.disabled = none || nodes === 0;
      if (clear.disabled !== (none || empty)) clear.disabled = none || empty;
    };
    this.#patch(['selection', 'network'], sync, context.signal);
    sync();
    return ui.group({ id: 'current', title: this.t('view.inspect.current') },
      count,
      this.el('div', { class: 'helios-view__actions' }, center, expand, clear));
  }

  /**
   * The group `match`: the rules over the node attributes, one card per rule
   * (it starts with "No rules." and a list "Add rule…"), "Replace" and "Add
   * matches", which select the nodes that match every rule, and the fold
   * "Selection updates" with "Replace on change". The cards and their state
   * are kept under `selection.node.rule`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderMatchGroup(ui, context) {
    const { signal } = context;
    this.#ensureState(ui);
    const list = this.el(HeliosRuleList, {
      class: 'helios-inspect-view__rule-list',
      scope: 'node',
      keyPrefix: SELECTION_RULE,
      addLabel: this.t('view.inspect.addRule'),
      emptyText: this.t('view.inspect.noRules'),
    });
    const apply = (mode) => {
      const rules = list.read();
      const selection = this.#selection();
      if (!rules.length || !selection) return;
      selection.applyNodeSelectionQuery(rules, mode);
    };
    const replace = ui.action(this.t('view.inspect.replace'), () => { if (!replace.blocked) apply('replace'); });
    const add = ui.action(this.t('view.inspect.addMatches'), () => { if (!add.blocked) apply('add'); });
    const sync = (rules) => {
      const incomplete = !rules.length || !this.#selection();
      if (replace.disabled !== incomplete) replace.disabled = incomplete;
      if (add.disabled !== incomplete) add.disabled = incomplete;
    };
    this.listen(list, 'helios-rules-change', (event) => {
      const rules = event.detail?.rules ?? [];
      sync(rules);
      // Replace on change: a change inside a card applies the rules as a replacement.
      if (rules.length && this.settings?.get?.(SELECTION_AUTO) === true) apply('replace');
    }, { signal });
    sync(list.rules);
    return ui.group({ id: 'match', title: this.t('view.inspect.match') },
      list,
      this.el('div', { class: 'helios-view__actions' }, replace, add),
      ui.more({ name: 'inspect.selection.updates', title: this.t('view.inspect.updates') },
        ui.row(this.t('view.inspect.auto'), ui.toggle(SELECTION_AUTO, false))));
  }

  /**
   * The group `saved`, a fold: Recall (the selection as it is, then the
   * saved selections; bound to `behaviors.selection.savedSelectionAttribute`,
   * and a saved name chosen is restored with `restoreSelectionFromAttribute`),
   * the name to save under, and "Save selection". A saved selection is a
   * Boolean node and edge attribute.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderSavedGroup(ui, context) {
    const { signal } = context;
    this.#ensureState(ui);
    // Bound to the engine's key: a choice writes it (the binding), and a saved name is then restored.
    const recall = ui.select(SAVED_KEY, this.#savedOptions(), CURRENT_SELECTION);
    this.listen(recall, 'change', (event) => {
      if (event.target !== recall) return;
      const value = event.detail?.value ?? recall.value;
      if (value && value !== CURRENT_SELECTION) this.#selection()?.restoreSelectionFromAttribute(value);
    }, { signal });
    const fill = () => {
      const options = this.#savedOptions();
      if (JSON.stringify(recall.options) !== JSON.stringify(options)) recall.options = options;
      const value = this.#savedValue(options);
      if (recall.value !== value) recall.value = value;
    };
    // The engine sets the binding back to the selection as it is when the selection is changed by hand.
    this.watch([SAVED_KEY], fill, signal);
    this.#patch(['attributes', 'network', 'selection'], fill, signal);
    const save = ui.action(this.t('view.inspect.save'), () => { if (!save.blocked) this.saveSelection(); });
    const name = ui.text(SELECTION_NAME, 'selection');
    return ui.group({ id: 'saved', title: '' },
      ui.more({ name: 'inspect.selection.saved', title: this.t('view.inspect.saved') },
        ui.row(this.t('view.inspect.recall'), recall),
        ui.row(this.t('view.inspect.saveName'), name),
        this.el('div', { class: 'helios-view__submit' }, save)));
  }

  /**
   * Saves the selection to the Boolean attribute named in "Attribute name".
   * An attribute of that name that exists already is replaced only after the
   * user agreed. A name the engine refuses (empty, or an attribute that is not
   * a Boolean) is said in a notice.
   * @returns {Promise<string | null>} The attribute's name, or `null` when nothing was saved.
   */
  async saveSelection() {
    const selection = this.#selection();
    const network = this.helios?.network ?? null;
    if (!selection || !network) return null;
    const name = String(this.settings?.get?.(SELECTION_NAME) ?? '').trim();
    const exists = name && SCOPES.some((scope) => listAttributes(network, scope, { internal: true }).some((attribute) => attribute.name === name));
    if (exists) {
      const dialogs = this.context('dialogs') ?? null;
      const agreed = typeof dialogs?.confirm === 'function'
        ? await dialogs.confirm(this, {
          heading: this.t('view.inspect.replaceSaved.heading'),
          message: this.t('view.inspect.replaceSaved.message', { name }),
          confirmLabel: this.t('view.inspect.replaceSaved.confirm'),
        })
        : false;
      if (!agreed || !this.isConnected) return null;
    }
    try {
      return selection.saveSelectionToAttribute(name);
    } catch (error) {
      this.context('notices')?.show(this.t('view.inspect.saveFailed', { message: error?.message ?? String(error) }), { kind: 'warning', id: 'inspect.save' });
      return null;
    }
  }

  // --- Filters ---------------------------------------------------------------

  /**
   * The tab `filter`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderFilterTab(ui, context) {
    return [this.renderFiltersGroup(ui, context)];
  }

  /**
   * The group `filters`, which is also the section that opens as a panel.
   * At the top Nodes or Edges and, at the end of the row, the list "Add
   * filter…". Under it the filters of that scope, one card each, as wide as
   * the panel (`HeliosRuleList`); "No filters." while there is none. A
   * filter is applied as its card changes and removed with its card. At the
   * bottom: "Apply to" (drawing only, or drawing and layout), "Minimum
   * component size" (a slider and a field), what the filter leaves ("Filter
   * on: 6 of 12 nodes and 3 of 12 edges shown", a polite status) and "Clear
   * filters".
   *
   * Each scope keeps its cards and their state under `filter.<scope>.rule`.
   * The cards follow the filter behavior: a filter set from code or loaded
   * with a session gets its cards.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderFiltersGroup(ui, context) {
    const { signal } = context;
    this.#ensureState(ui);
    const settings = this.settings;
    const scopeOf = () => this.#scope(settings?.get?.(FILTER_SCOPE));
    const choice = ui.segment(FILTER_SCOPE, SCOPES.map((scope) => [scope, this.t(`view.inspect.scope.${scope}`)]), 'node');
    // One list of cards per scope; the one of the other scope is hidden and keeps its filters.
    const lists = Object.fromEntries(SCOPES.map((scope) => [scope, this.el(HeliosRuleList, {
      class: 'helios-inspect-view__rule-list',
      scope,
      keyPrefix: filterRuleKey(scope),
      addLabel: this.t('view.inspect.addFilter'),
      emptyText: this.t('view.inspect.noFilters'),
    })]));
    const adders = SCOPES.map((scope) => lists[scope].addElement);
    const top = this.el('div', { class: 'helios-inspect-view__filter-top' }, ui.row(this.t('view.inspect.filterScope'), choice, { layout: 'bare' }), ...adders);
    const showScope = () => {
      const shown = scopeOf();
      for (const scope of SCOPES) {
        const hidden = scope !== shown;
        if (lists[scope].hidden !== hidden) lists[scope].hidden = hidden;
        if (lists[scope].addElement.hidden !== hidden) lists[scope].addElement.hidden = hidden;
      }
    };
    showScope();
    this.watch([FILTER_SCOPE], showScope, signal);

    // The cards and the filter behavior. A change a person makes in a card is applied; until then the cards
    // show the filter the engine has (set from code, or loaded with a session), and a card left over from
    // before is not applied by being drawn.
    let touched = false;
    const touch = () => { touched = true; };
    for (const scope of SCOPES) {
      for (const type of ['pointerdown', 'keydown', 'change']) {
        this.listen(lists[scope], type, touch, { signal, capture: true });
        this.listen(lists[scope].addElement, type, touch, { signal, capture: true });
      }
    }
    const held = () => Object.fromEntries(SCOPES.map((scope) => [scope, this.#filterRules().filter((rule) => this.#scope(rule?.scope) === scope)]));
    const adopt = () => {
      const rules = held();
      for (const scope of SCOPES) lists[scope].setRules(rules[scope]);
    };
    const settle = frameThrottle(() => {
      if (signal.aborted || !this.#filters()) return;
      const rules = held();
      const wanted = SCOPES.flatMap((scope) => lists[scope].rules);
      if (sameRuleSet(wanted, [...rules.node, ...rules.edge])) return;
      if (touched) this.#replaceFilterRules(wanted);
      else adopt();
    });
    signal.addEventListener('abort', () => settle.cancel(), { once: true });
    for (const scope of SCOPES) this.listen(lists[scope], 'helios-rules-change', settle, { signal });
    // A change of the filter that did not come from the cards: the cards follow.
    this.watch([FILTER_RULES], () => {
      const rules = held();
      if (!sameRuleSet(SCOPES.flatMap((scope) => lists[scope].rules), [...rules.node, ...rules.edge])) adopt();
    }, signal);
    Promise.all(SCOPES.map((scope) => lists[scope].updateComplete)).then(() => { if (!signal.aborted) adopt(); });

    const target = ui.setting(`${FILTERS}scope`, {
      label: this.t('view.inspect.applyTo'),
      control: 'segmented',
      layout: 'stacked',
      props: { options: TARGETS.map(([value, label]) => ({ value, label: this.t(label) })) },
    });
    // A slider over the sizes most used, and a field that takes any size.
    const minimum = ui.setting(`${FILTERS}minComponentSize`, {
      label: this.t('view.inspect.minComponent'),
      control: 'value',
      layout: 'stacked',
      props: { min: 1, softMin: 1, softMax: COMPONENT_SLIDER_MAX, step: 1, integer: true },
    });

    // What the filter leaves. A status: a screen reader hears the result of a rule, not only the new state of
    // the control that was moved.
    const result = this.el('p', { class: 'helios-inspect-view__filter-result', attrs: { role: 'status' } });
    const clear = ui.action(this.t('view.inspect.clearFilters'), () => {
      if (clear.blocked) return;
      for (const scope of SCOPES) lists[scope].clearRules();
      this.#filters()?.clear?.();
    });
    const syncResult = () => {
      const text = this.#filterResult();
      if (result.textContent !== text) result.textContent = text;
      if (result.hidden !== (text === '')) result.hidden = text === '';
      const nothing = !this.#filters() || (settings?.get?.(FILTER_ENABLED) !== true && SCOPES.every((scope) => lists[scope].cardNames.length === 0));
      if (clear.disabled !== nothing) clear.disabled = nothing;
    };
    // The changes of one frame end in one text: a result is said once, when it has settled. It follows every
    // change of the filter behavior (its rules, its scope, a filter set from code), the cards and the network.
    const resultSoon = frameThrottle(syncResult);
    signal.addEventListener('abort', () => resultSoon.cancel(), { once: true });
    const stopResult = this.#filters()?.on?.('change', resultSoon);
    if (typeof stopResult === 'function') signal.addEventListener('abort', stopResult, { once: true });
    this.watch([FILTER_ENABLED, ...SCOPES.map((scope) => `${filterRuleKey(scope)}.cards`)], resultSoon, signal);
    this.#patch(['network', 'topology'], resultSoon, signal);
    syncResult();

    return ui.part('filters', this.t('view.inspect.filters'),
      top,
      ...SCOPES.map((scope) => lists[scope]),
      this.el('div', { class: 'helios-inspect-view__filter-options' }, target, minimum),
      this.el('div', { class: 'helios-inspect-view__filter-foot' }, result, clear));
  }

  // --- Interaction styles ------------------------------------------------------

  /**
   * The tab `states`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderStatesTab(ui, context) {
    this.#ensureState(ui);
    return [
      this.renderPickingGroup(ui, context),
      this.renderEmphasisGroup(ui, context),
      this.renderConnectedGroup(ui, context),
      this.renderHoverGroup(ui, context),
    ];
  }

  /**
   * The group `picking`: what a click selects and what the pointer hovers.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderPickingGroup(ui, context) {
    const row = (key, label) => ui.setting(key, { label: this.t(label) });
    return ui.group({ id: 'picking', title: this.t('view.inspect.picking') },
      row(`${SELECTION}nodeClick`, 'view.inspect.nodeClick'),
      row(`${SELECTION}edgeClick`, 'view.inspect.edgeClick'),
      row(`${HOVER}nodeHover`, 'view.inspect.nodeHover'),
      row(`${HOVER}edgeHover`, 'view.inspect.edgeHover'));
  }

  /**
   * The group `emphasis`: one editor for the ten interaction styles. "State"
   * and "Apply to" choose the style, and are UI state; the rows below edit one
   * field of that style each, and write the whole style back, at most once
   * per frame while a slider moves.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderEmphasisGroup(ui, context) {
    const { signal } = context;
    this.#ensureState(ui);
    const settings = this.settings;
    const state = ui.select(EMPHASIS_STATE, EMPHASIS_STATES.map((value) => [value, this.t(`view.inspect.state.${value}`)]), 'selected');
    const kind = ui.segment(EMPHASIS_KIND, SCOPES.map((value) => [value, this.t(`view.inspect.kind.${value}`)]), 'node');
    // The row of a key shows and hides itself by its own rules: it stands in a part the editor hides.
    const copy = this.el('div', { class: 'helios-inspect-view__part' }, ui.setting(HOVER_FROM_HIGHLIGHT, { label: this.t('view.inspect.useHighlight') }));
    const note = ui.note(this.t('view.inspect.useHighlightNote'));
    const magnitude = (max) => ui.number(null, 1, { min: 0, sliderMin: 0, sliderMax: max, step: max > 1 ? 0.05 : 0.01 });
    const swatch = () => {
      const control = ui.color(null, '#ffffff');
      control.hideAlpha = true;
      return control;
    };
    const controls = {
      size: magnitude(3),
      opacity: magnitude(3),
      outline: magnitude(3),
      boost: ui.toggle(null, false),
      discard: ui.toggle(null, false),
      tint: swatch(),
      tintAlpha: magnitude(1),
      blend: swatch(),
      blendAlpha: magnitude(1),
      autoColor: ui.toggle(null, true),
      autoMix: magnitude(1),
    };
    const labels = {
      opacity: 'view.inspect.opacity', outline: 'view.inspect.outline', boost: 'view.inspect.boost', discard: 'view.inspect.discard',
      tint: 'view.inspect.tint', tintAlpha: 'view.inspect.tintAlpha', blend: 'view.inspect.blend', blendAlpha: 'view.inspect.blendAlpha',
      autoColor: 'view.inspect.autoColor', autoMix: 'view.inspect.autoMix',
    };
    const rows = {};
    for (const [name, control] of Object.entries(controls)) {
      rows[name] = ui.row(name === 'size' ? this.t('view.inspect.size') : this.t(labels[name]), control);
      rows[name].dataset.field = name;
    }

    // What is edited now: the state and the kind, the key of the style, and the key it is read from.
    const target = () => {
      const chosen = EMPHASIS_STATES.includes(settings?.get?.(EMPHASIS_STATE)) ? settings.get(EMPHASIS_STATE) : 'selected';
      const element = this.#scope(settings?.get?.(EMPHASIS_KIND));
      const entry = STYLE_KEYS[chosen];
      const copying = chosen === 'hover' && settings?.get?.(HOVER_FROM_HIGHLIGHT) === true;
      return {
        state: chosen,
        kind: element,
        key: entry[element],
        source: copying ? STYLE_KEYS.highlighted[element] : entry[element],
        tone: entry.tone?.[element] ?? null,
        other: Boolean(entry.tone),
        copying,
      };
    };
    const read = (key) => {
      const value = key ? settings?.get?.(key) : null;
      return value && typeof value === 'object' ? value : {};
    };

    // A field of the style, as the rows show it.
    const fieldsOf = (now) => {
      const style = read(now.source);
      const tone = read(now.tone);
      // A style that takes its colour from the background shows the colours the engine draws with now.
      const drawn = this.#drawnColors(now.copying ? 'highlighted' : now.state, now.kind, style);
      const mul = Array.isArray(style.colorMul) ? style.colorMul : drawn?.colorMul ?? NEUTRAL_MUL;
      const add = Array.isArray(style.colorAdd) ? style.colorAdd : drawn?.colorAdd ?? NEUTRAL_ADD;
      const rgb = (parts) => writeColor({ r: Number(parts[0]) || 0, g: Number(parts[1]) || 0, b: Number(parts[2]) || 0 }, 'hex');
      return {
        size: Number(style[now.kind === 'edge' ? 'widthMul' : 'sizeMul'] ?? 1),
        opacity: Number(style.opacityMul ?? 1),
        outline: Number(style.outlineMul ?? 1),
        boost: style.forceMaxAlpha === true,
        discard: style.discard === true,
        tint: rgb(mul),
        tintAlpha: hundredths(Number(mul[3] ?? 1)),
        blend: rgb(add),
        blendAlpha: hundredths(Number(add[3] ?? 0)),
        autoColor: tone.enabled !== false,
        autoMix: hundredths(Number(tone.amount ?? 0.5)),
      };
    };

    const sync = () => {
      const now = target();
      const fields = fieldsOf(now);
      for (const [name, control] of Object.entries(controls)) {
        const value = fields[name];
        if (!sameValue(control.value, value)) control.value = value;
        if (control.readOnly !== now.copying) control.readOnly = now.copying;
      }
      const sizeLabel = this.t(now.kind === 'edge' ? 'view.inspect.width' : 'view.inspect.size');
      if (rows.size.label !== sizeLabel) rows.size.label = sizeLabel;
      const shown = {
        outline: now.kind === 'node',
        boost: !now.other,
        autoColor: now.other,
        autoMix: now.other,
      };
      for (const [name, row] of Object.entries(rows)) {
        const hidden = shown[name] === false;
        if (row.hidden !== hidden) row.hidden = hidden;
      }
      const hover = now.state === 'hover';
      if (copy.hidden !== !hover) copy.hidden = !hover;
      const noted = !(hover && now.copying);
      if (note.hidden !== noted) note.hidden = noted;
    };

    // The edits of the rows: one field each, gathered and written once per frame.
    let pending = null;
    const flush = frameThrottle(() => {
      const edit = pending;
      pending = null;
      if (!edit) return;
      this.#writeStyle(edit);
    });
    signal.addEventListener('abort', () => flush.cancel(), { once: true });
    const edit = (name, value, commit) => {
      const now = target();
      if (now.copying) return;
      if (!pending || pending.key !== now.key) {
        if (pending) flush.flush();
        pending = { key: now.key, tone: now.tone, kind: now.kind, fields: {} };
      }
      pending.fields[name] = value;
      flush();
      if (commit) flush.flush();
    };
    for (const [name, control] of Object.entries(controls)) {
      const on = (event) => {
        if (event.target !== control || !event.detail) return;
        edit(name, event.detail.value, event.type === 'change');
      };
      this.listen(control, 'input', on, { signal });
      this.listen(control, 'change', on, { signal });
    }
    this.watch([EMPHASIS_STATE, EMPHASIS_KIND, HOVER_FROM_HIGHLIGHT, ...EMPHASIS_KEYS], sync, signal);
    // The colours of a style that follows the background change with it: read once the engine has applied it.
    const afterBackground = frameThrottle(sync);
    signal.addEventListener('abort', () => afterBackground.cancel(), { once: true });
    this.watch([BACKGROUND], afterBackground, signal);

    return ui.group({ id: 'emphasis', title: this.t('view.inspect.emphasis') },
      ui.row(this.t('view.inspect.state'), state),
      ui.row(this.t('view.inspect.kind'), kind),
      copy,
      note,
      rows.size,
      rows.opacity,
      rows.outline,
      ui.more({ name: 'inspect.emphasis.color', title: this.t('view.inspect.colorFold') },
        rows.boost, rows.discard, rows.tint, rows.tintAlpha, rows.blend, rows.blendAlpha, rows.autoColor, rows.autoMix));
  }

  /**
   * The group `connected`, a fold: which edges stand out with their nodes, on
   * hover, on highlight and on selection, and in which direction.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderConnectedGroup(ui, context) {
    const row = (key, label, options = {}) => ui.setting(key, { label: this.t(label), ...options });
    return ui.group({ id: 'connected', title: '' },
      ui.more({ name: 'inspect.connected', title: this.t('view.inspect.connected') },
        row(`${HOVER}hoverConnectedEdges`, 'view.inspect.onHover'),
        row(`${HOVER}highlightConnectedEdges`, 'view.inspect.onHighlight'),
        row(`${SELECTION}selectedConnectedEdges`, 'view.inspect.onSelection'),
        // The direction is that of the edges drawn for a selection: with "On selection" off the row is hidden and
        // keeps its value.
        row(`${SELECTION}selectedEdgeDirection`, 'view.inspect.direction', {
          when: `${SELECTION}selectedConnectedEdges`,
          control: 'select',
          props: { options: DIRECTIONS.map((value) => ({ value, label: this.t(`view.inspect.direction.${value}`) })) },
        })));
  }

  /**
   * The group `hover`, a fold: dimming the others on hover, the hover label
   * and its source, and whether active items are drawn on top.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderHoverGroup(ui, context) {
    const row = (key, label, options = {}) => ui.setting(key, { label: this.t(label), ...options });
    const source = row(LABEL_SOURCE, 'view.inspect.labelSource', { control: 'select', props: { options: this.#labelSources() } });
    this.#patch(['attributes', 'network'], () => {
      const options = this.#labelSources();
      if (JSON.stringify(source.props?.options) !== JSON.stringify(options)) source.props = { options };
    }, context.signal);
    return ui.group({ id: 'hover', title: '' },
      ui.more({ name: 'inspect.hover', title: this.t('view.inspect.hoverFold') },
        row(`${HOVER}hoverAffectsOtherElements`, 'view.inspect.dimOthers'),
        row(`${HOVER}hoverLabel`, 'view.inspect.hoverLabel'),
        source,
        row(RENDER_ORDER, 'view.inspect.onTop')));
  }

  // --- inside ------------------------------------------------------------------

  // What the Inspector tab does with inspector picking, for one draw: keeps the engine's picking on while the tab
  // can be seen (or while "Pick on graph" waits for a click), shows a picked element in the grid without selecting
  // it, and ends with the draw. The grid is given `scope` and `ids` and patches its rows itself.
  #followPicks(parts, context) {
    const { grid, group, top, select, deselect, actions, editingPlace } = parts;
    const { signal } = context;
    const helios = this.helios ?? null;
    const panel = context.panel ?? null;
    const state = { release: null, seen: false, waiting: null, ended: false, selectionQueued: false };
    const view = this.ownerDocument.defaultView;

    const interfaceShown = () => helios?.behavior?.interface?.interfaceVisible?.() !== false;
    const phone = () => this.context('layout')?.mode === 'phone';
    const has = (scope, id) => {
      const network = helios?.network ?? null;
      return (scope === 'edge' ? network?.hasEdgeIndex?.(id) : network?.hasNodeIndex?.(id)) === true;
    };

    // Section 1 of the picking: on while the tab can be seen, or while a click on the graph is awaited.
    const sync = () => {
      const seen = !state.ended && this.isConnected && state.seen && !(panel?.collapsed) && panel?.opened !== false;
      const active = !state.ended && this.isConnected && interfaceShown() && (Boolean(state.waiting) || seen);
      if (active && !state.release && typeof helios?.retainInspectorPicking === 'function') state.release = helios.retainInspectorPicking();
      if (!active && state.release) {
        state.release();
        state.release = null;
      }
      const hidden = !phone();
      if (top.hidden !== hidden) top.hidden = hidden;
    };

    // What the grid shows: the picked element, else the selection.
    const apply = () => {
      const { nodes, edges } = this.#count();
      const pick = this.#pick;
      if (pick) {
        if (grid.scope !== pick.scope) grid.scope = pick.scope;
        const ids = grid.ids;
        if (!(ids?.length === 1 && ids[0] === pick.id)) grid.ids = [pick.id];
      } else {
        if (grid.ids !== null) grid.ids = null;
        const scope = nodes && edges ? this.#scope(this.settings?.get?.(INSPECT_SCOPE)) : '';
        if (grid.scope !== scope) grid.scope = scope;
      }
      const selection = this.#selection();
      const selected = pick && (pick.scope === 'node' ? selection?.state?.selectedNodes : selection?.state?.selectedEdges)?.has(pick.id);
      const offer = !(pick && selection && !selected);
      if (select.hidden !== offer) select.hidden = offer;
      if (deselect.hidden !== (nodes + edges === 0)) deselect.hidden = nodes + edges === 0;
      const none = select.hidden && deselect.hidden;
      if (actions.hidden !== none) actions.hidden = none;
      // Nothing picked and nothing selected: the tab is the grid's one line.
      const nothing = !pick && nodes + edges === 0;
      if (editingPlace.hidden !== nothing) editingPlace.hidden = nothing;
    };

    // "Pick on graph": the sheet is lowered and a notice asks for a click; the sheet comes back after it.
    const finish = () => {
      const waiting = state.waiting;
      if (!waiting) return;
      state.waiting = null;
      waiting.stopKeys.abort();
      if (waiting.sheet?.isConnected && waiting.sheet.size === 'peek') waiting.sheet.setSize(waiting.size, waiting.height);
      if (waiting.notice?.isConnected) waiting.notice.close('api');
      sync();
    };
    const start = () => {
      if (state.waiting || state.ended || !helios) return;
      if (typeof helios.editingTool === 'function' && helios.editingTool() !== 'pointer') helios.editingTool('pointer');
      this.#selection()?.areaTool?.('off');
      const sheet = this.closest('.helios-sheet');
      const waiting = { sheet, size: sheet?.size ?? null, height: sheet?.height ?? null, notice: null, stopKeys: new AbortController() };
      state.waiting = waiting;
      this.listen(this.ownerDocument, 'keydown', (event) => { if (event.key === 'Escape') finish(); }, { signal: waiting.stopKeys.signal });
      sheet?.setSize('peek');
      const notices = this.context('notices') ?? null;
      waiting.notice = notices?.show?.(this.t('view.inspect.pickPrompt'), {
        id: PICK_NOTICE,
        duration: 0,
        action: { label: this.t('view.inspect.pickCancel'), run: () => {} },
      }) ?? null;
      waiting.notice?.addEventListener('helios-close', () => { if (state.waiting === waiting) finish(); }, { once: true });
      sync();
    };

    const onPick = (event) => {
      const detail = event?.detail ?? event ?? {};
      const kind = detail.kind === 'node' || detail.kind === 'edge' ? detail.kind : null;
      const index = Number.isInteger(detail.index) ? detail.index : -1;
      finish();
      // More than one node selected: a click on a node or on nothing shows the selection (0.12).
      this.#pick = kind && index >= 0 && !(kind === 'node' && this.#count().nodes > 1) ? { scope: kind, id: index } : null;
      apply();
    };

    const end = () => {
      state.ended = true;
      finish();
      sync();
      observer?.disconnect();
      this.#pickers.delete(sync);
    };

    const observer = typeof view?.IntersectionObserver === 'function'
      ? new view.IntersectionObserver((entries) => {
        state.seen = entries[entries.length - 1].isIntersecting;
        sync();
      })
      : null;
    if (!signal.aborted) {
      observer?.observe(group);
      this.#pickers.add(sync);
      const stopPick = helios?.on?.('inspector:pick', onPick);
      const behavior = helios?.behavior?.interface ?? null;
      const stopInterface = behavior?.on?.('change', sync);
      if (panel && typeof panel.addEventListener === 'function') this.listen(panel, 'helios-collapse-change', sync, { signal });
      signal.addEventListener('abort', () => {
        if (typeof stopPick === 'function') stopPick();
        if (typeof stopInterface === 'function') stopInterface();
        end();
      }, { once: true });
    }
    apply();
    sync();

    return {
      apply,
      start,
      // "Select": the picked element joins the selection, through the selection behavior.
      select: () => {
        const pick = this.#pick;
        const selection = this.#selection();
        if (!pick || !selection) return;
        if (pick.scope === 'node') selection.setNodeSelected(pick.id, true);
        else selection.setEdgeSelected(pick.id, true);
      },
      // A selection that is not empty is shown in place of the picked element; one emptied leaves it (0.12). The
      // selection is read once its change has ended: a change can tell its steps one by one.
      selectionChanged: () => {
        if (state.selectionQueued) return;
        state.selectionQueued = true;
        queueMicrotask(() => {
          state.selectionQueued = false;
          if (state.ended) return;
          const { nodes, edges } = this.#count();
          if (nodes + edges > 0) this.#pick = null;
          apply();
        });
      },
      // The picked element left the network: the grid says so, and shows the selection.
      topologyChanged: () => {
        if (this.#pick && !has(this.#pick.scope, this.#pick.id)) this.#pick = null;
        apply();
      },
      reset: () => {
        this.#pick = null;
        finish();
        apply();
      },
    };
  }

  // Runs `patch` for each of `reasons` until `signal` aborts.
  #patch(reasons, patch, signal) {
    if (signal?.aborted) return;
    for (const reason of reasons) {
      if (!this.#patches.has(reason)) this.#patches.set(reason, new Set());
      this.#patches.get(reason).add(patch);
    }
    signal?.addEventListener('abort', () => {
      for (const reason of reasons) this.#patches.get(reason)?.delete(patch);
    }, { once: true });
  }

  // The keys of the view's state, registered once, for as long as its panel is registered.
  #ensureState(ui) {
    const settings = this.settings;
    if (!settings || typeof settings.register !== 'function') return;
    const implicit = ui?.implicit ?? null;
    for (const [key, entry] of Object.entries(UI_STATE)) {
      if (settings.entry(key)) continue;
      const remove = settings.register(key, { ...entry, scope: 'session', persist: false }, implicit ? { owner: implicit.owner } : {});
      implicit?.add?.(key, entry.default, remove);
    }
  }

  #scope(value) {
    return value === 'edge' ? 'edge' : 'node';
  }

  #selection() {
    return this.helios?.behavior?.selection ?? null;
  }

  #filters() {
    return this.helios?.behavior?.filters ?? null;
  }

  #count() {
    const state = this.#selection()?.state ?? null;
    return { nodes: state?.selectedNodes?.size ?? 0, edges: state?.selectedEdges?.size ?? 0 };
  }

  // What the filter leaves, in words. On or off is what the Enabled switch shows; the sizes are the ones the
  // engine keeps with its filter (the graph it draws, and the whole network), so nothing is counted here. A
  // filter that is on without a rule leaves everything, and the sizes say so. Empty without an engine that filters.
  #filterResult() {
    const state = this.helios?.getGraphFilter?.() ?? null;
    if (!state || !this.#filters()) return '';
    if (this.settings?.get?.(FILTER_ENABLED) !== true) return this.t('view.inspect.filterResult.off');
    const part = (key, shown, total) => this.t(key, { count: total, shown: shown.toLocaleString(), number: total.toLocaleString() });
    return this.t('view.inspect.filterResult.on', {
      nodes: part('view.inspect.filterResult.nodes', state.nodeCount, state.baseNodeCount),
      edges: part('view.inspect.filterResult.edges', state.edgeCount, state.baseEdgeCount),
    });
  }

  // The rules of the filter behavior, as its state key holds them.
  #filterRules() {
    const rules = this.settings?.get?.(FILTER_RULES);
    return Array.isArray(rules) ? rules : [];
  }

  #replaceFilterRules(rules) {
    const filters = this.#filters();
    if (!filters) return;
    const current = filters.serialize?.()?.filter ?? {};
    filters.replaceRules({
      nodeRules: rules.filter((rule) => rule?.scope !== 'edge'),
      edgeRules: rules.filter((rule) => rule?.scope === 'edge'),
      scope: current.scope,
      minComponentSize: current.minComponentSize,
    });
  }

  // "Current selection", then the saved selections the engine finds: the Boolean attributes of nodes or edges.
  #savedOptions() {
    const names = (this.#selection()?.collectSavedSelectionAttributes?.() ?? []).map((entry) => entry.name).filter((name) => typeof name === 'string' && name);
    return [{ value: CURRENT_SELECTION, label: this.t('view.inspect.currentSelection') }, ...names.map((name) => ({ value: name, label: name }))];
  }

  // The saved selection the engine is bound to. Read from the behavior: saving names no state key when it binds.
  #savedValue(options) {
    const value = this.#selection()?.state?.savedSelectionAttribute ?? this.settings?.get?.(SAVED_KEY);
    return typeof value === 'string' && options.some((option) => option.value === value) ? value : CURRENT_SELECTION;
  }

  // "Auto", then the String attributes of the nodes. A source set in code that is none of them is kept.
  #labelSources() {
    const options = [{ value: 'auto', label: this.t('view.inspect.labelSource.auto') }];
    for (const attribute of listAttributes(this.helios?.network ?? null, 'node')) {
      if (attribute.type === 'String' && attribute.dimension === 1) options.push({ value: attribute.name, label: attribute.name });
    }
    const current = this.settings?.get?.(LABEL_SOURCE);
    if (typeof current === 'string' && current && !options.some((option) => option.value === current)) options.push({ value: current, label: current });
    return options;
  }

  // Writes the fields edited in a frame into the style they belong to, as one object.
  #writeStyle({ key, tone, kind, fields }) {
    const settings = this.settings;
    if (!settings?.entry?.(key)) return;
    const style = { ...(settings.get(key) ?? {}) };
    const toneFields = {};
    let changed = false;
    const put = (field, value) => {
      if (!sameValue(style[field], value)) {
        style[field] = value;
        changed = true;
      }
    };
    // A colour edited on a style that takes its colour from the background fixes both colours of the style.
    const colors = () => {
      if (!Array.isArray(style.colorMul) || !Array.isArray(style.colorAdd)) {
        style.colorMul = Array.isArray(style.colorMul) ? [...style.colorMul] : [...NEUTRAL_MUL];
        style.colorAdd = Array.isArray(style.colorAdd) ? [...style.colorAdd] : [...NEUTRAL_ADD];
        delete style.autoContrast;
        changed = true;
      } else {
        style.colorMul = [...style.colorMul];
        style.colorAdd = [...style.colorAdd];
      }
    };
    const setPart = (field, index, value) => {
      if (!sameValue(style[field][index], value)) {
        style[field][index] = value;
        changed = true;
      }
    };
    for (const [name, value] of Object.entries(fields)) {
      if (name === 'size') put(kind === 'edge' ? 'widthMul' : 'sizeMul', Number(value));
      else if (name === 'opacity') put('opacityMul', Number(value));
      else if (name === 'outline') put('outlineMul', Number(value));
      else if (name === 'boost') put('forceMaxAlpha', value === true);
      else if (name === 'discard') put('discard', value === true);
      else if (name === 'tint' || name === 'blend') {
        const color = readColor(value, 'hex');
        if (!color) continue;
        colors();
        const field = name === 'tint' ? 'colorMul' : 'colorAdd';
        setPart(field, 0, color.r);
        setPart(field, 1, color.g);
        setPart(field, 2, color.b);
      } else if (name === 'tintAlpha' || name === 'blendAlpha') {
        colors();
        setPart(name === 'tintAlpha' ? 'colorMul' : 'colorAdd', 3, Number(value));
      } else if (name === 'autoColor') toneFields.enabled = value === true;
      else if (name === 'autoMix') toneFields.amount = Number(value);
    }
    if (changed) settings.set(key, style, { source: 'ui' });
    if (tone && Object.keys(toneFields).length && settings.entry(tone)) {
      const current = settings.get(tone) ?? {};
      const next = { ...current, ...toneFields };
      if (Object.keys(toneFields).some((field) => !sameValue(current[field], next[field]))) settings.set(tone, next, { source: 'ui' });
    }
  }

  // The colours the engine draws a state with, for a style that has none of its own (it follows the background):
  // `{ colorMul, colorAdd }` from the engine's accessor of that state, or `null` (a style with colours, or the two
  // "Other" states, whose colour is their tone).
  #drawnColors(state, kind, style) {
    if (Array.isArray(style?.colorMul) || Array.isArray(style?.colorAdd)) return null;
    const helios = this.helios;
    let drawn = null;
    if (state === 'selected' || state === 'highlighted') {
      const slot = state === 'selected' ? 'SELECTED' : 'HIGHLIGHTED';
      drawn = kind === 'edge' ? helios?.edgeStateStyle?.(slot) : helios?.nodeStateStyle?.(slot);
    } else if (state === 'hover') {
      drawn = kind === 'edge' ? helios?.edgeHoverStyle?.() : helios?.nodeHoverStyle?.();
    }
    if (!(drawn?.colorMul?.length >= 4) || !(drawn?.colorAdd?.length >= 4)) return null;
    return { colorMul: Array.from(drawn.colorMul).slice(0, 4), colorAdd: Array.from(drawn.colorAdd).slice(0, 4) };
  }

  // Runs a command of the workspace. A command that fails tells the listeners of the commands, which log it.
  #run(id, argument) {
    const commands = this.context('commands') ?? null;
    if (typeof commands?.run !== 'function') return;
    commands.run(id, argument).catch(() => {});
  }
}
