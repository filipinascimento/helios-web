/**
 * The Analyze view: runs a measure over the network, shows a summary of the
 * result, and writes the values to an attribute that the other views can
 * map, filter and select by.
 *
 * Specification: docs/ui/spec/11_views_project_and_data.md, section 5.
 *
 * The view keeps no view of the network's memory and no values of the
 * network: the methods write their values into the network, and return
 * summaries. The runs and their results belong to the workspace's registry
 * (`registry.analysis.book(network)`), so a run goes on while the panel is
 * closed, and the panel shows it when it is opened again.
 */
import { HeliosIconButton } from '../components/controls/HeliosIconButton.js';
import { HeliosButton } from '../components/controls/HeliosButton.js';
import { reportState, runAnalysis, weightNames, LAST_OUTPUT_ENTRY, LAST_OUTPUT_KEY, LAST_RUN_KEY } from '../components/data/analysis/runner.js';
import { DEFAULT_CATEGORY_PALETTE, applyDraft, connectDraft, draftFromConfig } from '../components/editors/channelDraft.js';
import { hasString } from '../core/strings.js';
import { analyzeViewStyles } from './HeliosAnalyzeView.styles.js';
import { HeliosView } from './HeliosView.js';

/** The state key of the metric list. */
const METRIC_KEY = 'analysis.metric';

/** The method shown first. */
const DEFAULT_METHOD = 'degree';

/** The tabs of the mockup that choose a method. */
const METHOD_TABS = Object.freeze(['dimension', 'community']);

/** How many colours of the default category palette "Map to node color" takes. */
const CATEGORY_COLORS = 18;

/** The prefix the mark of the group `result` covers: `metrics.lastOutput`, and any key under `metrics` (0.12 marked the prefix). */
const METRICS_PREFIX = 'metrics';

/**
 * The state the view keeps: the method shown, what the last run with an
 * output wrote, and the attributes it wrote as the 0.12 Metrics panel kept
 * them (`metrics.lastOutput`, saved with the network).
 */
const UI_STATE = Object.freeze({
  [METRIC_KEY]: Object.freeze({ type: 'string', default: DEFAULT_METHOD, scope: 'workspace', persist: true }),
  [LAST_RUN_KEY]: Object.freeze({ type: 'object', default: null, scope: 'session', persist: false }),
  [LAST_OUTPUT_KEY]: LAST_OUTPUT_ENTRY,
});

// The type of a parameter that is a number.
const NUMBER = 'number';

/**
 * The Analyze panel. One tab, `metrics` (Analysis): the metric list, one
 * row per parameter of the method (multiple advanced options share
 * "Calculation settings"), Calculate with its feedback and progress bar, the
 * result, and buttons for the other results and the running methods.
 *
 * The methods are the entries of the registry collection `analysis`; a
 * method registered or removed at run time is offered or taken away at once.
 * The tab is built once: another method replaces the parameter rows, a new
 * result replaces the result region, and every other change patches the
 * part it concerns.
 *
 * Group ids: `method`, `parameters`, `run`, `result`, `recent`. Each is drawn
 * by a method of its own, `render<Group>Group(ui, context)`. The group
 * `result` has the heading "Result" and a mark over `metrics.*`: it shows
 * when `metrics.lastOutput` differs from its default, and restores it.
 *
 * @public
 * @example
 * // The built-in panel, with a note under the result.
 * class LabAnalyzeView extends HeliosAnalyzeView {
 *   static tag = 'lab-analyze-view';
 *   renderResultGroup(ui, context) {
 *     const group = super.renderResultGroup(ui, context);
 *     group.append(ui.note('Values are written to the network.'));
 *     return group;
 *   }
 * }
 * ui.panels.set(LabAnalyzeView);
 */
export class HeliosAnalyzeView extends HeliosView {
  static tag = 'helios-analyze-view';

  static styles = [analyzeViewStyles];

  static id = 'analyze';
  static title = 'Analyze';
  static shortName = 'Analyze';
  static group = 'Data';
  static icon = 'analyze';
  static tabs = { metrics: 'Analysis' };
  static tabIcons = { metrics: 'analyze' };
  static openTab = 'metrics';
  static columns = { metrics: true };
  static width = 322;
  static requires = ['network'];
  static order = 25;
  // The parameters follow their keys, the result and the button are patched (`refresh`): another network, or what the
  // scope can do, draws the tab again.
  static refreshOn = ['network', 'capabilities'];
  /** The state keys the view shows: its own UI state, `analysis.*`. Read by the parity test. */
  static keys = ['analysis'];

  /**
   * Maps the mockup's tabs `dimension` and `community` to `metrics`, and
   * chooses that method.
   * @param {string} tab
   * @param {{ settings?: object | null }} [context]
   * @returns {string}
   */
  static resolveTab(tab, context) {
    if (!METHOD_TABS.includes(tab)) return tab;
    const settings = context?.settings ?? null;
    if (settings && !settings.entry?.(METRIC_KEY) && typeof settings.register === 'function') {
      settings.register(METRIC_KEY, { ...UI_STATE[METRIC_KEY] });
    }
    if (settings?.entry?.(METRIC_KEY)) settings.set(METRIC_KEY, tab, { source: 'ui' });
    return 'metrics';
  }

  // The parts of the tab that is shown, which are patched in place; `null` between draws.
  #shown = null;

  /**
   * Patches the parts that depend on the network: the result and the map
   * actions when nodes or edges were added or removed, the edge weights and
   * the name of the button when attributes were defined or removed. Another
   * network draws the tab again.
   * @param {string} [reason]
   * @param {unknown} [detail]
   */
  refresh(reason = '', detail = undefined) {
    if (this.#shown && (reason === 'topology' || reason === 'attributes')) {
      if (reason === 'attributes') this.#syncOptions();
      this.#syncRun();
      this.#syncMethodIcons();
      this.#syncResult();
    }
    super.refresh(reason, detail);
  }

  /** The analysis methods of the registry, in the order of the metric list. @returns {object[]} */
  get methods() {
    return this.registry?.analysis?.list?.() ?? [];
  }

  /** The selected method. @returns {object | null} */
  get method() {
    const methods = this.methods;
    const id = this.settings?.get?.(METRIC_KEY);
    return methods.find((entry) => entry.id === id) ?? methods[0] ?? null;
  }

  // --- the tab ---------------------------------------------------------------------

  /**
   * The tab `metrics`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context - What a draw is given: `{ signal, tab, params, view, panel, helios, settings }`.
   * @returns {HTMLElement[]}
   */
  renderMetricsTab(ui, context) {
    const { signal } = context;
    this.#ensureState(ui);
    const helios = this.helios;
    const network = helios?.network ?? null;
    const shown = {
      ui,
      signal,
      network,
      book: this.registry?.analysis?.book?.(network) ?? null,
      method: null,
      editor: null,
      fields: new Map(),
      list: null,
      rows: new Map(),
      controls: null,
      parameters: null,
      advanced: null,
      button: null,
      hint: '',
      feedback: null,
      progress: null,
      result: null,
      resultGroup: null,
      lastOutput: null,
      report: null,
      note: null,
      maps: [],
      recent: null,
      recentGroup: null,
      entries: new Map(),
    };
    this.#shown = shown;
    signal.addEventListener('abort', () => {
      shown.editor?.abort();
      if (this.#shown === shown) this.#shown = null;
    }, { once: true });
    const methods = this.renderMethodGroup(ui, context);
    shown.controls = this.el('div', { class: 'helios-analyze-view__controls' },
      this.renderParametersGroup(ui, context), this.renderRunGroup(ui, context));
    this.#buildMethods();
    const groups = [methods, this.renderResultGroup(ui, context), this.renderRecentGroup(ui, context)];
    // The runs of this network tell when they start, move on and end; the methods when one comes or goes.
    const stopBook = shown.book?.subscribe(() => this.#sync());
    const stopMethods = this.registry?.analysis?.subscribe?.(() => this.#methodsChanged());
    signal.addEventListener('abort', () => { stopBook?.(); stopMethods?.(); }, { once: true });
    // Even a collapsed row can depend on a changed weight or output.
    network?.addEventListener?.('attribute:changed', (event) => {
      const { scope, name } = event?.detail ?? {};
      for (const run of shown.book?.runs.values() ?? []) {
        for (const { params } of run.reports.values()) {
          const profile = params.saveLevels && name === (params.levels || 'dimension_levels');
          if ((scope === 'edge' && name === params.weight) || (scope === 'node' && (name === params.output || profile))) {
            this.#syncMethodIcons();
            this.#syncResult();
            return;
          }
        }
      }
    }, { signal });
    this.watch([METRIC_KEY], () => this.#showMethod(), signal);
    this.watch([METRICS_PREFIX], () => this.#syncLastOutput(), signal);
    return groups;
  }

  /**
   * The group `method`: a disclosure per metric and its quick action.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderMethodGroup(ui, context) {
    const list = this.el('div', { class: 'helios-analyze-view__list', role: 'group', 'aria-label': this.t('view.analyze.method') });
    if (this.#shown) this.#shown.list = list;
    return ui.group({ id: 'method', title: '' }, list);
  }

  /**
   * The group `parameters`: one row per parameter of the method shown, the
   * advanced ones grouped in "Calculation settings" when several are visible.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderParametersGroup(ui, context) {
    const group = ui.group({ id: 'parameters', title: '' });
    if (this.#shown) this.#shown.parameters = group;
    return group;
  }

  /**
   * The group `run`: Calculate (Replace, Cancel), a polite live feedback and
   * the progress bar.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderRunGroup(ui, context) {
    const { signal } = context;
    const button = this.el(HeliosButton, { class: 'helios-analyze-view__calculate', label: this.t('view.analyze.calculate'), variant: 'primary' });
    const feedback = this.el('output', { class: 'helios-analyze-view__feedback', 'aria-live': 'polite' });
    const progress = this.el('progress', { class: 'helios-analyze-view__progress', max: 1, hidden: true, 'aria-label': this.t('view.analyze.progress') });
    this.listen(button, 'click', () => {
      if (!button.blocked) this.calculate();
    }, { signal });
    const release = this.context('tooltips')?.attach?.(button, { text: () => this.#shown?.hint ?? '', kind: 'hint' });
    if (typeof release === 'function') signal.addEventListener('abort', release, { once: true });
    if (this.#shown) Object.assign(this.#shown, { button, feedback, progress });
    return ui.group({ id: 'run', title: '' }, this.el('div', { class: 'helios-view__submit' }, button), feedback, progress);
  }

  /**
   * The group `result`, headed "Result": a region named "Analysis result"
   * with the label of the method, what its `renderResult` returns, a note,
   * and the map actions. Its mark covers `metrics.*`, the attributes the
   * last run wrote (`metrics.lastOutput`); pressing it restores that key to
   * its default, `null`, and leaves the attributes in the network. With no
   * result shown, the group shows the attributes `metrics.lastOutput`
   * names, and is hidden while that key is at its default.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderResultGroup(ui, context) {
    const result = this.el('section', { class: 'helios-analyze-view__result', 'aria-label': this.t('view.analyze.result') });
    const lastOutput = this.el('p', { class: 'helios-analyze-view__note', hidden: true });
    const group = ui.group({ id: 'result', title: this.t('view.analyze.resultHeading') }, result, lastOutput);
    group.keys = [METRICS_PREFIX];
    group.hidden = true;
    if (this.#shown) Object.assign(this.#shown, { result, resultGroup: group, lastOutput });
    return group;
  }

  /**
   * The group `recent`: a button for each result that is not shown, and for
   * each method that runs while another is shown.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderRecentGroup(ui, context) {
    const recent = this.el('div', { class: 'helios-analyze-view__recent', role: 'group', 'aria-label': this.t('view.analyze.recent') });
    const group = ui.group({ id: 'recent', title: '' }, recent);
    group.hidden = true;
    if (this.#shown) Object.assign(this.#shown, { recent, recentGroup: group });
    return group;
  }

  // --- actions ----------------------------------------------------------------------

  /**
   * What Calculate does: cancels the method shown while it runs, and
   * otherwise checks the parameters and runs it on the network.
   * @returns {Promise<object | null>} The result, or `null` when nothing was recorded.
   */
  async calculate() {
    return this.#calculate(this.#shown?.method);
  }

  async #calculate(method) {
    const shown = this.#shown;
    const helios = this.helios;
    if (!shown?.book || !method || helios?.network !== shown.network) return null;
    const run = shown.book.run(method.id);
    if (run.controller) {
      run.controller.abort();
      return null;
    }
    // Quick runs use the same settings and validation without mounting
    // the editor or changing the selected method.
    const params = this.#values(method);
    for (const param of method.parameters) {
      if (param.type !== NUMBER || (typeof param.when === 'function' && !param.when(params))) continue;
      if (Number.isFinite(params[param.key])) continue;
      run.message = this.t('view.analyze.invalidNumber', { label: this.#text(param.labelKey, param.label) });
      shown.book.notify();
      if (method === shown.method) shown.fields.get(param.key)?.control.focus?.();
      return null;
    }
    return runAnalysis({
      helios,
      book: shown.book,
      method,
      params,
      t: (key, values) => this.t(key, values),
      capabilities: this.context('capabilities') ?? null,
      settings: this.settings,
    });
  }

  /**
   * Connects the output attribute of the result shown to a node channel
   * through the channel model, and opens Mapping & style at Nodes with that
   * channel. Nothing happens while the result is not current.
   * @param {'color' | 'size'} channel
   * @returns {Promise<boolean>} Whether the engine took the mapping.
   */
  async mapResult(channel) {
    const shown = this.#shown;
    const helios = this.helios;
    const report = shown?.book?.shown ?? null;
    const name = report?.params?.output;
    if (!helios || !name || reportState(helios, report) !== 'current') {
      this.#syncResult();
      return false;
    }
    const mappers = helios.behavior?.mappers ?? null;
    const current = mappers?.getChannelConfig?.('node', channel) ?? null;
    const from = draftFromConfig(helios, 'node', channel, current) ?? undefined;
    const palette = channel === 'color' ? this.registry?.palettes?.get?.(DEFAULT_CATEGORY_PALETTE) ?? null : null;
    const colors = typeof palette?.values === 'function' ? palette.values(CATEGORY_COLORS) : undefined;
    const draft = await connectDraft(helios, 'node', channel, `attribute:${name}`, { signal: shown.signal, from, colors });
    if (!draft || shown.signal.aborted) return false;
    const { applied } = applyDraft(helios, draft);
    if (!applied) return false;
    this.#run('panel.open', { id: 'mapping', tab: 'nodes', keep: true, params: { channel } });
    return true;
  }

  // --- inside -------------------------------------------------------------------------

  // The keys of the view's state, registered once, for as long as its panel is registered.
  #ensureState(ui) {
    const settings = this.settings;
    if (!settings || typeof settings.register !== 'function') return;
    const implicit = ui?.implicit ?? null;
    for (const [key, entry] of Object.entries(UI_STATE)) {
      // A key a program wrote before the view registered it has a stand-in entry: the real one replaces it, and the value stays.
      if (settings.entry(key) && settings.entry(key).inferred !== true) continue;
      const remove = settings.register(key, { ...entry }, implicit ? { owner: implicit.owner } : {});
      implicit?.add?.(key, entry.default, remove);
    }
  }

  // The text of a string key of the scope, or the text a method gave.
  #text(key, fallback) {
    return key && hasString(this.context('strings'), key) ? this.t(key) : String(fallback ?? '');
  }

  #methodLabel(method) {
    return this.#text(method?.labelKey, method?.label);
  }

  #buildMethods() {
    const shown = this.#shown;
    if (!shown?.list) return;
    const groups = new Map();
    shown.rows.clear();
    for (const method of this.methods) {
      const { id, group } = method;
      if (!groups.has(group)) {
        const label = this.#text(`analysis.group.${String(group).toLowerCase()}`, group);
        groups.set(group, this.el('div', { role: 'group', 'aria-label': label }));
      }
      const label = this.#methodLabel(method);
      const fold = shown.ui.more(label);
      fold.classList.add('helios-analyze-view__method');
      const action = this.el(HeliosIconButton, {
        class: 'helios-analyze-view__quick', icon: 'play', label: this.t('view.analyze.idle', { method: label }),
      });
      fold.lineElement.append(action);
      action.addEventListener('click', (event) => event.stopPropagation());
      action.addEventListener('helios-press', () => {
        if (shown.signal.aborted) return;
        this.#calculate(method);
      });
      // Switch editors during the press. The native toggle arrives later and
      // also covers a disclosure opened by find-in-page.
      const show = () => {
        if (!shown.signal.aborted && fold.isOpen && shown.method?.id !== id) this.#selectMethod(id);
      };
      fold.addEventListener('click', show);
      fold.addEventListener('helios-toggle', show);
      const message = this.el('output', { class: 'helios-analyze-view__message', 'aria-live': 'polite' });
      fold.lineElement.after(message);
      shown.rows.set(id, { fold, action, method, message });
      groups.get(group).append(fold);
    }
    shown.list.replaceChildren(...groups.values());
  }

  #selectMethod(id) {
    if (this.settings?.get?.(METRIC_KEY) !== id) this.settings.set(METRIC_KEY, id, { source: 'ui' });
    this.#showMethod();
  }

  #syncMethodIcons() {
    const shown = this.#shown;
    if (!shown) return;
    const icons = { idle: 'play', current: 'check', stale: 'refresh', running: 'close' };
    for (const [id, { action, method, message }] of shown.rows) {
      const run = shown.book?.runs.get(id);
      let state = 'idle';
      if (run?.controller) state = 'running';
      else if (run?.reports.size) {
        const params = this.#values(method);
        const report = run.reports.get(params.output ?? '');
        const matches = report?.method === method && method.parameters.every(({ key, when }) =>
          (typeof when === 'function' && !when(params)) || Object.is(report.params[key], params[key]));
        state = matches && reportState(this.helios, report) === 'current' ? 'current' : 'stale';
      }
      const feedback = run?.message ?? '';
      const error = feedback && !run.controller && ![...run.reports.values()].some((r) => r.message === feedback) ? feedback : '';
      if (message.textContent !== error) message.textContent = error;
      if (action.dataset.state === state) continue;
      action.dataset.state = state;
      action.icon = icons[state];
      action.label = this.t(`view.analyze.${state === 'running' ? 'stop' : state}`, { method: this.#methodLabel(method) });
    }
  }

  // The choices of a select parameter, with their texts in the language of the scope.
  #optionsOf(param) {
    const network = this.#shown?.network ?? null;
    const raw = typeof param.options === 'function' ? param.options({ weights: weightNames(network), network }) : param.options;
    return (Array.isArray(raw) ? raw : []).map((entry) => (Array.isArray(entry)
      ? { value: entry[0], label: this.#text(entry[2], entry[1] ?? String(entry[0])) }
      : entry));
  }

  // The parameters as `run` receives them, including those of collapsed methods.
  #values(method = this.#shown?.method) {
    const values = {};
    for (const param of method?.parameters ?? []) {
      const key = param.key;
      const name = `analysis.${method.id}.${key}`;
      const value = this.settings?.entry?.(name) ? this.settings.get(name) : param.initial;
      if (param.type === NUMBER) values[key] = value === '' || value == null ? Number.NaN : Number(value);
      else if (param.type === 'toggle') values[key] = value === true;
      else if (param.type === 'text') values[key] = String(value ?? '').trim();
      else values[key] = value;
    }
    return values;
  }

  // Only the selected method mounts its editor. Collapsing it keeps its values.
  #showMethod() {
    const shown = this.#shown;
    if (!shown) return;
    const method = this.method;
    const settings = this.settings;
    if (method && settings?.get?.(METRIC_KEY) !== method.id && settings?.entry?.(METRIC_KEY)) {
      // A method that is gone: show the first one, and the store says so.
      settings.set(METRIC_KEY, method.id, { source: 'ui' });
      return;
    }
    for (const [id, { fold }] of shown.rows) {
      const open = id === method?.id;
      if (fold.open !== open) fold.open = open;
      if (open && shown.controls.parentNode !== fold.contentRoot) fold.contentRoot.append(shown.controls);
    }
    if (method === shown.method) {
      this.#sync();
      return;
    }
    shown.editor?.abort();
    shown.method = method;
    shown.fields = new Map();
    const editor = new AbortController();
    shown.editor = editor;
    shown.signal.addEventListener('abort', () => editor.abort(), { once: true });
    const rows = method ? this.#buildRows(method) : { primary: [], advanced: [] };
    const children = [...rows.primary];
    shown.advanced = null;
    if (rows.advanced.length > 1) {
      const fold = shown.ui.more({ name: 'analysis.calculation', title: this.t('view.analyze.calculationSettings') }, ...rows.advanced);
      shown.advanced = { fold, rows: rows.advanced };
      children.push(fold);
    } else {
      children.push(...rows.advanced);
    }
    if (shown.parameters) {
      shown.parameters.contentRoot.replaceChildren(...children);
      shown.parameters.hidden = !children.length;
    }
    // Each change of a parameter hides the rows whose `when` is false, and lowers a number above its `limit`.
    const keys = [...shown.fields.values()].map((field) => field.name);
    if (keys.length) this.watch(keys, () => this.#reconcile(), editor.signal);
    else this.#reconcile();
  }

  // One row per parameter, bound to `analysis.<method>.<key>`.
  #buildRows(method) {
    const shown = this.#shown;
    const { ui } = shown;
    const primary = [];
    const advanced = [];
    for (const param of method.parameters) {
      const name = `analysis.${method.id}.${param.key}`;
      const control = this.#buildControl(ui, param, name);
      const row = ui.row(this.#text(param.labelKey, param.label), control);
      shown.fields.set(param.key, { param, name, control, row });
      (param.advanced ? advanced : primary).push(row);
    }
    return { primary, advanced };
  }

  #buildControl(ui, param, name) {
    switch (param.type) {
      case 'select':
        return ui.select(name, this.#optionsOf(param), param.initial);
      case NUMBER: {
        const slider = Number.isFinite(param.sliderMax);
        const control = ui.number(name, param.initial, {
          min: param.min,
          max: slider ? param.max : undefined,
          step: param.step,
          sliderMin: slider ? param.min ?? 0 : undefined,
          sliderMax: slider ? param.sliderMax : undefined,
        });
        // Without a slider the greatest value bounds the field only.
        if (!slider && Number.isFinite(param.max)) control.max = param.max;
        return control;
      }
      case 'text': {
        const control = ui.text(name, param.initial);
        // The name of the button follows the output attribute as it is typed.
        control.commitOn = 'input';
        return control;
      }
      case 'toggle':
        return ui.toggle(name, param.initial);
      default:
        throw new Error(this.t('view.analyze.unknownType', { type: String(param.type) }));
    }
  }

  #reconcile() {
    const shown = this.#shown;
    if (!shown) return;
    const params = this.#values();
    for (const { param, control, row, name } of shown.fields.values()) {
      const hidden = typeof param.when === 'function' && !param.when(params);
      if (row.hidden !== hidden) row.hidden = hidden;
      if (typeof param.limit !== 'function') continue;
      const limit = Number(param.limit(params));
      if (!Number.isFinite(limit)) continue;
      if (control.max !== limit) control.max = limit;
      if (params[param.key] > limit) this.settings?.set?.(name, limit, { source: 'ui' });
    }
    // A method's conditions may leave just one advanced option. Move the
    // existing rows without changing the remembered state of the disclosure.
    if (shown.advanced) {
      const { fold, rows } = shown.advanced;
      const inline = rows.filter((row) => !row.hidden).length < 2;
      if (fold.hidden !== inline) {
        fold.hidden = inline;
        if (inline) fold.before(...rows);
        else fold.contentRoot.append(...rows);
      }
    }
    this.#sync();
  }

  // The edge weights may have changed: the selects whose choices come from a function take them again.
  #syncOptions() {
    const shown = this.#shown;
    if (!shown) return;
    for (const { param, control } of shown.fields.values()) {
      if (param.type === 'select' && typeof param.options === 'function') control.options = this.#optionsOf(param);
    }
  }

  #methodsChanged() {
    const shown = this.#shown;
    if (!shown) return;
    this.#buildMethods();
    this.#showMethod();
  }

  #sync() {
    this.#syncMethodIcons();
    this.#syncRun();
    this.#syncResult();
    this.#syncRecent();
  }

  // The name of the button, the feedback and the progress bar of the method shown.
  #syncRun() {
    const shown = this.#shown;
    if (!shown?.button) return;
    const { button, feedback, progress, method, book, network } = shown;
    const run = method ? book?.runs.get(method.id) ?? null : null;
    const params = this.#values();
    const destinations = [params.output, ...(params.saveLevels ? [params.levels || 'dimension_levels'] : [])].filter(Boolean);
    const current = network && this.helios?.network === network;
    const existing = current ? destinations.filter((name) => network.hasNodeAttribute(name)) : [];
    const names = existing.join(', ');
    const label = run?.controller ? this.t('view.analyze.cancel')
      : existing.length ? this.t('view.analyze.replace', { attribute: names }) : this.t('view.analyze.calculate');
    if (button.label !== label) button.label = label;
    shown.hint = existing.length && !run?.controller ? this.t('view.analyze.replaceHint', { attribute: names }) : '';
    if (shown.hint) button.setAttribute('aria-description', shown.hint);
    else button.removeAttribute('aria-description');
    // A tooltip that is shown for the button follows its hint.
    this.context('tooltips')?.refresh?.(button);
    const message = run?.message ?? '';
    if (feedback.textContent !== message) feedback.textContent = message;
    const running = Boolean(run?.controller);
    if (progress.hidden === running) progress.hidden = !running;
    if (running && run.fraction != null) {
      if (progress.value !== run.fraction) progress.value = run.fraction;
    } else if (progress.hasAttribute('value')) {
      progress.removeAttribute('value');
    }
  }

  // The result region: drawn again for another result, patched when the result stops or starts being current.
  #syncResult() {
    const shown = this.#shown;
    if (!shown?.result) return;
    const helios = this.helios;
    const candidate = shown.book?.shown ?? null;
    const report = candidate && candidate.network === helios?.network ? candidate : null;
    if (report !== shown.report) {
      shown.report = report;
      shown.note = null;
      shown.details = null;
      shown.maps = [];
      if (!report) {
        shown.result.replaceChildren();
        delete shown.result.dataset.method;
        this.#syncLastOutput();
        return;
      }
      this.#drawResult(report);
      this.#syncLastOutput();
    }
    if (!report) return;
    const state = reportState(helios, report);
    const note = state === 'current' ? report.message
      : state === 'network' ? this.t('view.analyze.networkChanged') : this.t('view.analyze.attributeChanged');
    if (shown.note && shown.note.textContent !== note) shown.note.textContent = note;
    if (shown.note && shown.details) {
      const parent = state === 'current' ? shown.details.contentRoot : shown.result;
      if (shown.note.parentNode !== parent) parent.append(shown.note);
    }
    for (const map of shown.maps) {
      const disabled = state !== 'current';
      if (map.disabled !== disabled) map.disabled = disabled;
    }
  }

  // The group `result` is shown with a result, or while `metrics.lastOutput` differs from its default; without a
  // result it names the attributes that key holds.
  #syncLastOutput() {
    const shown = this.#shown;
    if (!shown?.resultGroup) return;
    const settings = this.settings;
    const changed = (settings?.status?.(METRICS_PREFIX)?.state ?? 'default') !== 'default';
    const value = settings?.get?.(LAST_OUTPUT_KEY);
    const names = Array.isArray(value?.attributes) ? value.attributes.filter((name) => typeof name === 'string' && name) : [];
    const text = !shown.report && names.length ? this.t('view.analyze.lastOutput', { attributes: names.join(', ') }) : '';
    if (shown.lastOutput.textContent !== text) shown.lastOutput.textContent = text;
    if (shown.lastOutput.hidden === Boolean(text)) shown.lastOutput.hidden = !text;
    const hidden = !shown.report && !changed;
    if (shown.resultGroup.hidden !== hidden) shown.resultGroup.hidden = hidden;
  }

  #drawResult(report) {
    const shown = this.#shown;
    const { method, params } = report;
    const region = shown.result;
    region.dataset.method = method.id;
    let content;
    try {
      content = method.renderResult(report.result, { t: (key, values) => this.t(key, values), document: this.ownerDocument });
    } catch (error) {
      content = [this.el('p', { class: 'helios-analyze-view__note', text: String(error?.message ?? error) })];
    }
    const nodes = (Array.isArray(content) ? content : [content])
      .filter((node) => node != null && node !== false)
      .map((node) => (typeof node === 'string' ? this.ownerDocument.createTextNode(node) : node));
    const note = this.el('small', { class: 'helios-analyze-view__note' });
    shown.note = note;
    // Keep the chart visible. The numbers and timing are available on
    // demand. Custom result renderers keep their own content intact.
    const stats = nodes.find((node) => node.localName === 'helios-stat-list');
    const label = this.#methodLabel(method);
    const details = stats ? shown.ui.more(label, stats, note) : null;
    shown.details = details;
    const header = details ?? this.el('div', { class: 'helios-analyze-view__result-title', text: label });
    if (details) details.summaryElement.setAttribute('aria-label', this.t('view.analyze.statistics', { method: label }));
    const parts = [header, ...nodes.filter((node) => node !== stats)];
    if (!details) parts.push(note);
    if (params.output) {
      const actions = this.el('div', { class: 'helios-analyze-view__maps' });
      actions.addEventListener('click', (event) => event.stopPropagation());
      for (const channel of method.channels ?? ['color', 'size']) {
        const key = channel === 'color' ? 'view.analyze.mapColor' : channel === 'size' ? 'view.analyze.mapSize' : '';
        if (!key) continue;
        const map = this.el(HeliosIconButton, { icon: `channel-${channel}`, label: this.t(key) });
        map.dataset.channel = channel;
        this.listen(map, 'click', () => {
          if (!map.blocked) this.mapResult(channel);
        }, { signal: shown.signal });
        shown.maps.push(map);
        actions.append(map);
      }
      (details?.lineElement ?? header).append(actions);
    }
    region.replaceChildren(...parts);
  }

  // The buttons of the results that are not shown and of the methods that run while another is shown, kept by key.
  #syncRecent() {
    const shown = this.#shown;
    if (!shown?.recent || !shown.book) return;
    const { book, entries } = shown;
    const methods = this.methods;
    const settings = this.settings;
    const active = new Set();
    const entry = (key, label, status, open) => {
      active.add(key);
      let item = entries.get(key);
      if (!item) {
        const name = this.el('span', { class: 'helios-analyze-view__recent-label' });
        const state = this.el('span', { class: 'helios-analyze-view__recent-status' });
        const button = this.el('button', { class: 'helios-analyze-view__recent-item', type: 'button' }, name, state);
        item = { button, name, state, open };
        this.listen(button, 'click', () => item.open(), { signal: shown.signal });
        entries.set(key, item);
      }
      item.open = open;
      if (item.name.textContent !== label) item.name.textContent = label;
      if (item.state.textContent !== status) item.state.textContent = status;
      item.state.hidden = status === this.t('view.analyze.resultStatus');
      const accessible = this.t('view.analyze.recentName', { label, status });
      if (item.button.getAttribute('aria-label') !== accessible) item.button.setAttribute('aria-label', accessible);
      // In the order they are listed now.
      shown.recent.append(item.button);
    };
    for (const [id, run] of book.runs) {
      const method = methods.find((candidate) => candidate.id === id);
      if (!method) continue;
      const label = this.#methodLabel(method);
      if (run.controller && id !== shown.method?.id) {
        const status = run.fraction == null ? this.t('view.analyze.running') : this.t('view.analyze.percent', { value: Math.round(run.fraction * 100) });
        entry(id, label, status, () => settings?.set?.(METRIC_KEY, id, { source: 'ui' }));
      }
      for (const [output, report] of run.reports) {
        if (report === book.shown) continue;
        const text = output && output !== id ? this.t('view.analyze.recentLabel', { method: label, attribute: output }) : label;
        entry(`${id}\u0000${output}`, text, this.t('view.analyze.resultStatus'), () => this.#recall(id, run, report));
      }
    }
    for (const [key, item] of entries) {
      if (active.has(key)) continue;
      item.button.remove();
      entries.delete(key);
    }
    if (shown.recentGroup) shown.recentGroup.hidden = entries.size === 0;
  }

  // Shows a result again and puts its parameters back into the fields, so the user sees what produced it.
  #recall(id, run, report) {
    const shown = this.#shown;
    const settings = this.settings;
    if (!shown?.book) return;
    shown.book.shown = report;
    if (!run.controller && settings) {
      for (const [key, value] of Object.entries(report.params)) {
        const name = `analysis.${id}.${key}`;
        if (settings.entry?.(name)) settings.set(name, value, { source: 'ui' });
      }
      run.message = '';
    }
    if (settings?.entry?.(METRIC_KEY)) this.#selectMethod(id);
    shown.book.notify();
  }

  // Runs a command of the workspace. A command that fails tells the listeners of the commands, which log it.
  #run(id, argument) {
    const commands = this.context('commands') ?? null;
    if (typeof commands?.run !== 'function') return;
    commands.run(id, argument)?.catch?.(() => {});
  }
}
