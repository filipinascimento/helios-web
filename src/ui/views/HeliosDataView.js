/**
 * The Network data view: what is in the network. A summary, the tables of
 * nodes and edges, and the attributes.
 *
 * Specification: docs/ui/spec/11_views_project_and_data.md, section 3.
 *
 * The view keeps no view of the network's memory: the counts are read from
 * the network's own properties, and the table and the attribute list read
 * their values themselves, inside buffer sessions of their own. The metrics
 * are the results the workspace's analysis book keeps for the network
 * (`registry.analysis.book(network)`): what each method's `summarize` made of
 * its own result, never values read from the network.
 */
import { selectionCount } from '../components/bars/canvasActions.js';
import { HeliosStatList } from '../components/charts/HeliosStatList.js';
import { HeliosButton } from '../components/controls/HeliosButton.js';
import { HeliosIconButton } from '../components/controls/HeliosIconButton.js';
import { reportState, runAnalysis } from '../components/data/analysis/runner.js';
import { describeAttribute, isMappable } from '../components/data/attributes.js';
import { HeliosAttributeList } from '../components/data/HeliosAttributeList.js';
import { HeliosDataTable } from '../components/data/HeliosDataTable.js';
import { dataTableStyles } from '../components/data/HeliosDataTable.styles.js';
import { DEFAULT_CATEGORY_PALETTE, applyDraft, connectDraft, draftFromConfig } from '../components/editors/channelDraft.js';
import { hasString } from '../core/strings.js';
import { dataViewStyles } from './HeliosDataView.styles.js';
import { HeliosView } from './HeliosView.js';

/** The state key of the "Editable network" switch. */
const EDITING_KEY = 'editing.enabled';

/** The keys of the Attributes tab. */
const FIELDS_SCOPE = 'data.fields.scope';
const FIELDS_ACTIVE = 'data.fields.active';
const FIELDS_HIDDEN = 'data.fields.hidden';

/** The scopes of the Scope select, in order. */
const FIELD_SCOPES = Object.freeze(['all', 'node', 'edge', 'network']);

/** The scope of the table of each tab. */
const TABLE_SCOPES = Object.freeze({ nodes: 'node', edges: 'edge' });

/** The panel the Metrics group opens to calculate a metric. */
const ANALYZE_PANEL = 'analyze';

/** The panel and tab that inspect an element. */
const INSPECT_PANEL = 'inspect';
const INSPECT_TAB = 'inspect';

/** How many colours of the default category palette a new colour mapping takes. */
const CATEGORY_COLORS = 18;

const queryKey = (scope) => `data.${scope}.query`;
const selectedOnlyKey = (scope) => `data.${scope}.selectedOnly`;

/**
 * The state of the interface the view keeps for the session: the search of
 * each table, and the scope, the chosen attribute and the internal visibility toggle of
 * the Attributes tab. Registered by the view, owned by its panel.
 */
const UI_STATE = Object.freeze({
  [queryKey('node')]: Object.freeze({ type: 'string', default: '' }),
  [selectedOnlyKey('node')]: Object.freeze({ type: 'boolean', default: false }),
  [queryKey('edge')]: Object.freeze({ type: 'string', default: '' }),
  [selectedOnlyKey('edge')]: Object.freeze({ type: 'boolean', default: false }),
  [FIELDS_SCOPE]: Object.freeze({ type: 'string', default: 'all' }),
  [FIELDS_ACTIVE]: Object.freeze({ type: 'string', default: '' }),
  [FIELDS_HIDDEN]: Object.freeze({ type: 'boolean', default: false }),
});

/**
 * The Network data panel. Tabs: `network` (the type, the counts and the
 * "Editable network" switch on one line, then the metrics: the mean degree
 * and every metric calculated on the network), `nodes` and `edges` (a data
 * table each, which fills the panel), and `fields` (the attributes, with
 * inline descriptions and "Map to node color").
 *
 * The counts and the metrics follow the network and its analysis book in
 * place: a metric whose result no longer matches the network says so and
 * has a button that calculates it again with its own parameters. The tables
 * and the attribute list follow the network themselves. The search of each
 * table and the state of the Attributes tab are kept for the session under
 * `data.<scope>.query`, `data.<scope>.selectedOnly` and `data.fields.*`.
 *
 * Opened with `params: { attribute: { scope, name } }` at the tab `fields`
 * (what `HeliosUI.inspectField(scope, name)` does), the view chooses that
 * attribute and shows every scope.
 *
 * Group ids: `summary`, `metrics` (Network), `attributes` (Attributes). Each is
 * drawn by a method of its own, `render<Group>Group(ui, context)`; the
 * tables by `renderTable(ui, scope, context)`.
 *
 * @public
 * @example
 * // The built-in panel, with one more row under the metrics.
 * class LabDataView extends HeliosDataView {
 *   static tag = 'lab-data-view';
 *   renderMetricsGroup(ui, context) {
 *     const group = super.renderMetricsGroup(ui, context);
 *     group.append(ui.setting('lab.data.showDensity'));
 *     return group;
 *   }
 * }
 * ui.panels.set(LabDataView);
 */
export class HeliosDataView extends HeliosView {
  static tag = 'helios-data-view';

  // The table's own sheet comes first, so that the view's rules about the table's height follow it.
  static styles = [dataTableStyles, dataViewStyles];

  static id = 'data';
  static title = 'Network data';
  static shortName = 'Data';
  static group = 'Data';
  static icon = 'data';
  static tabs = { network: 'Network', nodes: 'Nodes', edges: 'Edges', fields: 'Attributes' };
  static tabIcons = { network: 'network', nodes: 'nodes', edges: 'edges', fields: 'attributes' };
  static openTab = 'network';
  static columns = { fields: false };
  static width = 390;
  static requires = ['network'];
  static order = 20;
  // The counts are patched (`refresh`), and the tables and the attribute list follow the network themselves:
  // only what the scope can do draws a tab again.
  static refreshOn = ['capabilities'];
  /** The state keys the view shows: its own UI state, and the switch of editing. Read by the parity test. */
  static keys = ['data', EDITING_KEY];

  // What the tab that is shown patches in place, and ends with its draw.
  #shown = { summary: null, mean: null, metrics: null, inspect: [], list: null, map: null };
  // The params whose attribute was chosen: an address is followed once, not at every draw.
  #addressed = null;
  #wanted = null;

  /**
   * Draws a tab. Given `params.attribute` (`{ scope, name }`), the
   * Attributes tab chooses that attribute and shows every scope.
   * @param {object} [options] - As for `HeliosView.activate`.
   * @returns {void | Promise<void>}
   */
  activate(options = {}) {
    const params = options?.params ?? null;
    const attribute = params?.attribute;
    if (attribute && typeof attribute.name === 'string' && params !== this.#addressed) {
      this.#addressed = params;
      this.#wanted = { scope: String(attribute.scope ?? ''), name: attribute.name };
    }
    return super.activate(options);
  }

  /**
   * Patches the counts and the mean degree when nodes or edges were added or
   * removed or another network is shown, the metrics when nodes, edges or
   * attributes changed (another network shows the metrics of its own book),
   * the "Inspect selection" buttons when the selection changed, and the "Map
   * to … color" button when attributes changed. Every other reason is left to
   * `HeliosView`.
   * @param {string} [reason]
   * @param {unknown} [detail]
   */
  refresh(reason = '', detail = undefined) {
    if (reason === 'topology' || reason === 'network') this.#readSummary();
    if (reason === 'network') this.#bindMetrics();
    else if (reason === 'topology' || reason === 'attributes') this.#syncMetrics();
    if (reason === 'selection' || reason === 'network') this.#syncInspect();
    if ((reason === 'attributes' || reason === 'network') && this.#shown.list?.isConnected) {
      this.#shown.list.refresh();
      this.#syncMap();
    }
    super.refresh(reason, detail);
  }

  /**
   * Shows one attribute in the Attributes tab: through the workspace's
   * `panel.open` command when there is one, else in this view.
   * @param {'node' | 'edge' | 'network'} scope - The attribute's scope.
   * @param {string} name - The attribute's name.
   */
  inspectField(scope, name) {
    const params = { attribute: { scope, name } };
    const commands = this.context('commands') ?? null;
    if (commands?.has?.('panel.open') === true) {
      this.#run('panel.open', { id: this.constructor.id, tab: 'fields', keep: true, params });
      return;
    }
    this.#addressed = params;
    this.#wanted = { scope, name };
    if (this.tab === 'fields') this.redraw();
    else this.activate({ tab: 'fields' });
  }

  // --- Network ---------------------------------------------------------------

  /**
   * The tab `network`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context - What a draw is given: `{ signal, tab, params, view, panel, helios, settings }`.
   * @returns {HTMLElement[]}
   */
  renderNetworkTab(ui, context) {
    this.#begin(context);
    return [this.renderSummaryGroup(ui, context), this.renderMetricsGroup(ui, context)];
  }

  /**
   * The group `summary`: the type of the network and its two counts, on one
   * line, then the switch "Editable network" at the end of that line, or at
   * the right end of the next one when the line is too narrow for it. A
   * count is a button that shows its table.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderSummaryGroup(ui, context) {
    const summary = this.el(HeliosStatList, { class: 'helios-data-view__summary' });
    this.#shown.summary = summary;
    this.#readSummary();
    context.signal.addEventListener('abort', () => {
      if (this.#shown.summary === summary) this.#shown.summary = null;
    }, { once: true });
    // The switch turns the engine's editing on and off: a setting of the store, with its mark.
    const editing = ui.setting(EDITING_KEY, { label: this.t('view.data.editable'), layout: 'spread' });
    editing.classList.add('helios-data-view__editing');
    const group = ui.group({ id: 'summary', title: '' }, summary, editing);
    group.classList.add('helios-data-view__summary-group');
    group.setAttribute('aria-label', this.t('view.data.summary'));
    return group;
  }

  /**
   * The group `metrics`, headed "Metrics": the mean degree, then one row per
   * result the network's analysis book keeps (one per method and output
   * attribute). A row shows the method, its output attribute (a button that
   * shows it in the Attributes tab) and what the method's `summarize` makes
   * of the result. A result that no longer matches the network says so and
   * has a button that calculates it again with its own parameters; while
   * its method runs the row says how far it is and the button cancels.
   * With no result the group offers to open the Analyze panel. The rows are
   * patched in place when the book or the network changes.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderMetricsGroup(ui, context) {
    const { signal } = context;
    const mean = this.el('span', { class: 'helios-data-view__value helios-data-view__metric-value' });
    const meanRow = this.el('div', { class: 'helios-data-view__metric', role: 'listitem', dataset: { metric: 'mean-degree' } },
      this.el('span', { class: 'helios-data-view__metric-main' },
        this.el('span', { class: 'helios-data-view__metric-name' },
          this.el('span', { class: 'helios-data-view__metric-label', text: this.t('view.data.meanDegree') })),
        mean));
    const list = this.el('div', { class: 'helios-data-view__metrics', role: 'list' }, meanRow);
    const open = this.el(HeliosButton, { class: 'helios-data-view__open-analyze', label: this.t('view.data.metrics.open'), variant: 'quiet', hidden: true });
    this.listen(open, 'click', () => {
      if (!open.blocked) this.#run('panel.open', { id: ANALYZE_PANEL, keep: true });
    }, { signal });
    const metrics = { list, open, signal, rows: new Map(), book: null, network: null, binding: null };
    this.#shown.mean = mean;
    this.#shown.metrics = metrics;
    this.#readSummary();
    signal.addEventListener('abort', () => {
      metrics.binding?.abort();
      if (this.#shown.mean === mean) this.#shown.mean = null;
      if (this.#shown.metrics === metrics) this.#shown.metrics = null;
    }, { once: true });
    this.#bindMetrics();
    return ui.group({ id: 'metrics', title: this.t('view.data.metrics') }, list, open);
  }

  // --- Nodes and Edges ---------------------------------------------------------

  /**
   * The tab `nodes`: the table of the nodes.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderNodesTab(ui, context) {
    this.#begin(context);
    return this.renderTable(ui, TABLE_SCOPES.nodes, context);
  }

  /**
   * The tab `edges`: the table of the edges.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderEdgesTab(ui, context) {
    this.#begin(context);
    return this.renderTable(ui, TABLE_SCOPES.edges, context);
  }

  /**
   * The table of one scope, which fills the panel. Its search and "Selected
   * rows" are kept under `data.<scope>.query` and `data.<scope>.selectedOnly`;
   * a heading shows its attribute in the Attributes tab; a double click or
   * Enter on a row selects the element and inspects it; "Inspect selection"
   * in its foot inspects the selection.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {'node' | 'edge'} scope
   * @param {object} context
   * @returns {HeliosDataTable}
   */
  renderTable(ui, scope, context) {
    const { signal } = context;
    this.#ensureState(ui);
    const settings = this.settings;
    const inspect = this.el(HeliosButton, { label: this.t('view.data.inspectSelection'), attrs: { slot: 'actions' } });
    const table = this.el(HeliosDataTable, {
      class: 'helios-data-view__table',
      scope,
      fill: true,
      query: String(settings?.get?.(queryKey(scope)) ?? ''),
      selectedOnly: settings?.get?.(selectedOnlyKey(scope)) === true,
    }, inspect);
    // The search is kept for the session, and follows the store: a reset clears it.
    this.listen(table, 'helios-query-change', (event) => {
      const { text, selectedOnly } = event.detail ?? {};
      this.#write(queryKey(scope), String(text ?? ''));
      this.#write(selectedOnlyKey(scope), selectedOnly === true);
    }, { signal });
    this.watch([queryKey(scope), selectedOnlyKey(scope)], (get) => {
      const query = String(get(queryKey(scope)) ?? '');
      const only = get(selectedOnlyKey(scope)) === true;
      if (table.query !== query) table.query = query;
      if (table.selectedOnly !== only) table.selectedOnly = only;
    }, signal);
    this.listen(table, 'helios-column-activate', (event) => {
      const name = event.detail?.attribute;
      if (typeof name === 'string' && name) this.inspectField(scope, name);
    }, { signal });
    this.listen(table, 'helios-row-activate', (event) => this.#inspectElement(scope, event.detail?.id), { signal });
    this.listen(inspect, 'click', () => {
      if (!inspect.blocked) this.#openInspector();
    }, { signal });
    this.#shown.inspect.push(inspect);
    this.#syncInspect();
    return table;
  }

  // --- Attributes ----------------------------------------------------------------

  /**
   * The tab `fields`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderFieldsTab(ui, context) {
    this.#begin(context);
    this.#ensureState(ui);
    // An attribute asked for by `inspectField`: chosen, with every scope listed.
    const wanted = this.#wanted;
    if (wanted) {
      this.#wanted = null;
      this.#write(FIELDS_SCOPE, 'all');
      this.#write(FIELDS_ACTIVE, `${wanted.scope}.${wanted.name}`);
    }
    return [this.renderAttributesGroup(ui, context)];
  }

  /**
   * The group `attributes`: Scope, the visibility button and the list with
   * the description and mapping action beneath the selected row.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderAttributesGroup(ui, context) {
    const { signal } = context;
    const settings = this.settings;
    const scope = ui.setting(FIELDS_SCOPE, {
      label: this.t('view.data.scope'),
      control: 'select',
      props: { options: FIELD_SCOPES.map((value) => ({ value, label: this.t(`view.data.scope.${value}`) })) },
    });
    const map = this.el(HeliosButton, { class: 'helios-data-view__map', label: this.t('view.data.mapNode'), attrs: { slot: 'actions' } });
    const list = this.el(HeliosAttributeList, {
      key: FIELDS_ACTIVE,
      inlineDescriptions: true,
      scope: this.#fieldScope(settings?.get?.(FIELDS_SCOPE)),
      internal: settings?.get?.(FIELDS_HIDDEN) === true,
    }, map);
    this.#shown.list = list;
    this.#shown.map = map;
    signal.addEventListener('abort', () => {
      if (this.#shown.list === list) {
        this.#shown.list = null;
        this.#shown.map = null;
      }
    }, { once: true });
    // The reason a button cannot map is its tooltip.
    const release = this.context('tooltips')?.attach?.(map, { text: () => map.getAttribute('aria-description') ?? '', kind: 'hint', attributes: ['aria-description'] });
    if (typeof release === 'function') signal.addEventListener('abort', release, { once: true });
    this.watch([FIELDS_SCOPE, FIELDS_HIDDEN, FIELDS_ACTIVE], (get) => {
      const shown = this.#fieldScope(get(FIELDS_SCOPE));
      const internal = get(FIELDS_HIDDEN) === true;
      if (list.scope !== shown) list.scope = shown;
      if (list.internal !== internal) list.internal = internal;
      this.#syncMap();
    }, signal);
    this.listen(map, 'click', () => {
      const attribute = list.activeAttribute;
      if (!map.blocked && attribute) this.mapToColor(attribute);
    }, { signal });
    const tools = this.el('div', { class: 'helios-data-view__field-tools' }, scope, this.renderInternalGroup(ui, context));
    return ui.group({ id: 'attributes', title: '' }, tools, list);
  }

  /**
   * The group `internal` sits beside Scope. Its eye button includes or
   * hides internal attributes for all scopes in this tab.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderInternalGroup(ui, context) {
    const { signal } = context;
    const visibility = this.el(HeliosIconButton, {
      icon: 'eye', size: 'control', label: this.t('view.data.internal'),
      pressed: this.settings?.get?.(FIELDS_HIDDEN) === true,
    });
    this.listen(visibility, 'helios-press', ({ detail }) => this.#write(FIELDS_HIDDEN, detail.pressed), { signal });
    this.watch([FIELDS_HIDDEN], (get) => { visibility.pressed = get(FIELDS_HIDDEN) === true; }, signal);
    return ui.group({ id: 'internal', title: '' }, visibility);
  }

  /**
   * Connects an attribute to the colour channel of its scope through the
   * channel model, and opens Mapping & style at that scope's tab with the
   * colour channel selected.
   * @param {{ scope: 'node' | 'edge', name: string }} attribute - A node or edge attribute.
   * @returns {Promise<boolean>} Whether the engine took the mapping.
   */
  async mapToColor(attribute) {
    const helios = this.helios;
    const scope = attribute?.scope;
    if (!helios || (scope !== 'node' && scope !== 'edge') || typeof attribute.name !== 'string') return false;
    const mappers = helios.behavior?.mappers ?? null;
    const current = mappers?.getChannelConfig?.(scope, 'color') ?? null;
    const from = draftFromConfig(helios, scope, 'color', current) ?? undefined;
    const palette = this.registry?.palettes?.get?.(DEFAULT_CATEGORY_PALETTE) ?? null;
    // The colours as the engine reads them in a configuration: numbers, not CSS text.
    const colors = typeof palette?.values === 'function' ? palette.values(CATEGORY_COLORS) : undefined;
    const draft = await connectDraft(helios, scope, 'color', `attribute:${attribute.name}`, { from, colors });
    if (!draft || !this.isConnected) return false;
    const { applied, error } = applyDraft(helios, draft);
    if (!applied) {
      // The engine did not take the mapping: the reason is said, not kept silent (a text attribute of nodes or
      // edges has to be made into categories first).
      const reason = error ? this.t(`channel.error.${error}`) : '';
      if (reason) this.context('notices')?.show(reason, { kind: 'warning', id: 'data.map' });
      return false;
    }
    this.#run('panel.open', { id: 'mapping', tab: scope === 'node' ? 'nodes' : 'edges', keep: true, params: { channel: 'color' } });
    return true;
  }

  // --- inside ------------------------------------------------------------------

  // A draw starts: what the tab before patched is forgotten.
  #begin({ signal }) {
    const shown = { summary: null, mean: null, metrics: null, inspect: [], list: null, map: null };
    this.#shown = shown;
    signal.addEventListener('abort', () => {
      shown.inspect = [];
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

  #write(key, value) {
    const settings = this.settings;
    if (!settings?.entry?.(key) || settings.get(key) === value) return;
    settings.set(key, value, { source: 'ui' });
  }

  #fieldScope(value) {
    return FIELD_SCOPES.includes(value) ? value : 'all';
  }

  // The type and the counts of the network, and its mean degree, written into the parts that are shown.
  #readSummary() {
    const { summary, mean } = this.#shown;
    if (!summary && !mean) return;
    const network = this.helios?.network ?? null;
    const nodes = Number(network?.nodeCount ?? 0) || 0;
    const edges = Number(network?.edgeCount ?? 0) || 0;
    const directed = network?.directed === true;
    if (summary) {
      const nodeText = nodes.toLocaleString();
      const edgeText = edges.toLocaleString();
      summary.items = [
        { name: this.t('view.data.type'), value: this.t(directed ? 'view.data.directed' : 'view.data.undirected') },
        { name: this.t('view.data.nodes'), value: nodeText, label: this.t('view.data.browseNodes', { count: nodes, value: nodeText }), action: () => this.activate({ tab: 'nodes' }) },
        { name: this.t('view.data.edges'), value: edgeText, label: this.t('view.data.browseEdges', { count: edges, value: edgeText }), action: () => this.activate({ tab: 'edges' }) },
      ];
    }
    if (mean) {
      const value = nodes ? (edges * (directed ? 1 : 2)) / nodes : 0;
      const text = value.toFixed(2);
      if (mean.textContent !== text) mean.textContent = text;
    }
  }

  // The metrics follow the book of the network that is shown: another network is another book.
  #bindMetrics() {
    const metrics = this.#shown.metrics;
    if (!metrics) return;
    const network = this.helios?.network ?? null;
    const book = this.registry?.analysis?.book?.(network) ?? null;
    if (metrics.binding && book === metrics.book && network === metrics.network) {
      this.#syncMetrics();
      return;
    }
    metrics.binding?.abort();
    const binding = new AbortController();
    Object.assign(metrics, { binding, book, network });
    // A run starts, moves on or ends: the rows of its method follow.
    const stop = book?.subscribe(() => this.#syncMetrics());
    if (stop) binding.signal.addEventListener('abort', stop, { once: true });
    // A result depends on its output attribute and on the edge weight it read: every other attribute event is dropped.
    network?.addEventListener?.('attribute:changed', (event) => {
      const { scope, name } = event?.detail ?? {};
      for (const row of metrics.rows.values()) {
        const params = row.report?.params ?? {};
        if ((scope === 'node' && name === params.output) || (scope === 'edge' && name === params.weight)) {
          this.#syncMetrics();
          return;
        }
      }
    }, { signal: binding.signal });
    this.#syncMetrics();
  }

  // One row per result of the book, patched in place: a new result adds a row at the end, a result that is gone takes
  // its row away, and every other row keeps its element.
  #syncMetrics() {
    const metrics = this.#shown.metrics;
    if (!metrics) return;
    const { book, rows, list, open } = metrics;
    const active = new Set();
    for (const [id, run] of book?.runs ?? []) {
      for (const [output, report] of run.reports) {
        const key = `${id}\u0000${output}`;
        active.add(key);
        let row = rows.get(key);
        const added = !row;
        if (added) {
          row = this.#metricRow(metrics, key);
          rows.set(key, row);
        }
        this.#fillMetricRow(row, id, output, run, report);
        if (added) list.append(row.element);
      }
    }
    for (const [key, row] of rows) {
      if (active.has(key)) continue;
      row.element.remove();
      rows.delete(key);
    }
    // Nothing calculated yet: one way to the Analyze panel, when the scope has one.
    const commands = this.context('commands') ?? null;
    const available = commands?.has?.('panel.open') === true && this.registry?.panels?.has?.(ANALYZE_PANEL) === true;
    const hidden = rows.size > 0 || !available;
    if (open.hidden !== hidden) open.hidden = hidden;
  }

  // The parts of a metric's row: the method and its attribute, the value, a note, and the button that recalculates.
  #metricRow(metrics, key) {
    const { signal } = metrics;
    const label = this.el('span', { class: 'helios-data-view__metric-label' });
    const attribute = this.el('button', { class: 'helios-data-view__metric-attribute', type: 'button' });
    const value = this.el('span', { class: 'helios-data-view__metric-value' });
    const note = this.el('span', { class: 'helios-data-view__metric-note', hidden: true });
    const action = this.el(HeliosIconButton, { class: 'helios-data-view__metric-action', icon: 'refresh', hidden: true });
    const element = this.el('div', { class: 'helios-data-view__metric', role: 'listitem' },
      this.el('span', { class: 'helios-data-view__metric-main' },
        this.el('span', { class: 'helios-data-view__metric-name' }, label, attribute), value),
      note, action);
    const row = { key, element, label, attribute, value, note, action, report: null, run: null, summary: '', failure: '' };
    this.listen(attribute, 'click', () => {
      const name = row.report?.params?.output;
      if (name && attribute.getAttribute('aria-disabled') !== 'true') this.inspectField('node', name);
    }, { signal });
    this.listen(action, 'click', () => {
      if (action.blocked) return;
      if (row.run?.controller) row.run.controller.abort();
      else this.#recalculate(row);
    }, { signal });
    return row;
  }

  #fillMetricRow(row, id, output, run, report) {
    const helios = this.helios;
    const method = report.method;
    const label = this.#text(method?.labelKey, method?.label ?? id);
    const name = output && output !== id ? this.t('view.analyze.recentLabel', { method: label, attribute: output }) : label;
    if (row.report !== report) {
      // Another result: its summary is made once, from what its method returned.
      row.report = report;
      row.failure = '';
      let summary = '';
      if (typeof method?.summarize === 'function') {
        try {
          summary = String(method.summarize(report.result, { t: (key, values) => this.t(key, values) }) ?? '');
        } catch (error) {
          summary = String(error?.message ?? error);
        }
      }
      row.summary = summary;
    }
    row.run = run;
    const running = Boolean(run.controller);
    const state = reportState(helios, report);
    const { element, attribute, value, note, action } = row;
    element.dataset.method = id;
    element.dataset.output = output;
    const status = running ? 'running' : state;
    if (element.dataset.state !== status) element.dataset.state = status;
    if (row.label.textContent !== label) row.label.textContent = label;
    // The attribute the method wrote: a button that shows it, while the network has it.
    if (attribute.hidden === Boolean(output)) attribute.hidden = !output;
    if (attribute.textContent !== output) attribute.textContent = output;
    const present = Boolean(output) && helios?.network === report.network && report.network.hasNodeAttribute(output);
    attribute.setAttribute('aria-disabled', String(!present));
    attribute.setAttribute('aria-label', this.t('view.data.metrics.showAttribute', { attribute: output }));
    if (value.textContent !== row.summary) value.textContent = row.summary;
    // What the row says besides its value: how far its method is, why it failed, or that it is out of date.
    const text = running ? (run.message || this.t('view.analyze.calculating'))
      : row.failure ? row.failure
        : state === 'network' ? this.t('view.analyze.networkChanged')
          : state === 'attribute' ? this.t('view.analyze.attributeChanged') : '';
    if (note.textContent !== text) note.textContent = text;
    if (note.hidden === Boolean(text)) note.hidden = !text;
    // The button recalculates a result that is out of date, and cancels its method while it runs.
    const shown = running || state !== 'current';
    if (!shown && action.hidden === false && action.matches(':focus-within')) {
      // The button goes away under the focus: the focus stays in the row.
      if (!attribute.hidden) attribute.focus();
    }
    if (action.hidden === shown) action.hidden = !shown;
    const actionLabel = this.t(running ? 'view.data.metrics.cancel' : 'view.data.metrics.recalculate', { label: name });
    if (action.label !== actionLabel) action.label = actionLabel;
    const icon = running ? 'close' : 'refresh';
    if (action.icon !== icon) action.icon = icon;
  }

  // Calculates a result again, with the parameters it was made with. A run that records nothing says why in its row.
  async #recalculate(row) {
    const metrics = this.#shown.metrics;
    const report = row.report;
    if (!metrics?.book || !report || this.helios?.network !== report.network) return;
    row.failure = '';
    const result = await runAnalysis({
      helios: this.helios,
      book: metrics.book,
      method: report.method,
      params: report.params,
      t: (key, values) => this.t(key, values),
      capabilities: this.context('capabilities') ?? null,
      settings: this.settings,
    });
    if (result || row.report !== report || this.#shown.metrics !== metrics) return;
    row.failure = metrics.book.runs.get(report.method.id)?.message ?? '';
    this.#syncMetrics();
  }

  // The text of a string key of the scope, or the text a method gave.
  #text(key, fallback) {
    return key && hasString(this.context('strings'), key) ? this.t(key) : String(fallback ?? '');
  }

  // "Inspect selection" is there to press while something is selected.
  #syncInspect() {
    const buttons = this.#shown.inspect;
    if (!buttons.length) return;
    const empty = selectionCount(this.helios).total === 0;
    for (const button of buttons) {
      if (button.disabled !== empty) button.disabled = empty;
    }
  }

  // "Map to node color" names the scope of the chosen attribute, and says why it cannot map one.
  #syncMap() {
    const { map } = this.#shown;
    if (!map) return;
    // A restored selection may precede the list's first connected render.
    // Read the bound key directly, splitting only the scope from the name.
    const key = this.settings?.get?.(FIELDS_ACTIVE) ?? '';
    const dot = key.indexOf('.');
    const attribute = dot < 0 ? null : describeAttribute(this.helios?.network, key.slice(0, dot), key.slice(dot + 1));
    map.label = this.t(attribute?.scope === 'edge' ? 'view.data.mapEdge' : 'view.data.mapNode');
    const reason = !attribute ? 'view.data.map.incompatible'
      : attribute.scope === 'network' ? 'view.data.map.network'
        : (isMappable(attribute) ? '' : 'view.data.map.incompatible');
    map.disabled = Boolean(reason);
    if (reason) map.setAttribute('aria-description', this.t(reason));
    else map.removeAttribute('aria-description');
  }

  // A row was activated: its element is the selection, and the Inspector shows it.
  #inspectElement(scope, id) {
    const selection = this.helios?.behavior?.selection ?? null;
    if (id === undefined || id === null || id === '' || !selection) return;
    if (scope === 'node') selection.selectNodes([id], { mode: 'replace' });
    else selection.selectEdges([id], { mode: 'replace' });
    this.#openInspector();
  }

  #openInspector() {
    this.#run('panel.open', { id: INSPECT_PANEL, tab: INSPECT_TAB, keep: true });
  }

  // Runs a command of the workspace. A command that fails tells the listeners of the commands, which log it.
  #run(id, argument) {
    const commands = this.context('commands') ?? null;
    if (typeof commands?.run !== 'function') return;
    commands.run(id, argument).catch(() => {});
  }
}
