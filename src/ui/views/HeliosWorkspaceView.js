/**
 * The Workspace view: the document as a whole. Its names, its size, how to
 * bring data in, and its saved revisions.
 *
 * Specification: docs/ui/spec/11_views_project_and_data.md, section 2.
 * Mockup: `workspaceView`, concepts/workspace/studio/studio.js lines 699 to
 * 757; workspace-overview.js; the diagnostics, view-views.js lines 371 to 383.
 *
 * The view only shows the document model (`DocumentController`, the context
 * `documents`): it renames, reverts and restores through it, and follows its
 * events `helios-document-change` and `helios-save-state` to patch what it
 * shows. Without a document model it shows the engine's session instead
 * (the group `session`). Everything that opens or creates runs a command of
 * the workspace.
 * The counts are read from the network's own properties; the view keeps no
 * view of the network's memory.
 */
import { HeliosStatList } from '../components/charts/HeliosStatList.js';
import { HeliosButton } from '../components/controls/HeliosButton.js';
import { readNetworkName, writeNetworkName } from '../components/data/attributes.js';
import { frameThrottle } from '../core/timing.js';
import { workspaceViewStyles } from './HeliosWorkspaceView.styles.js';
import { HeliosView } from './HeliosView.js';

/** The tab ids other names open: the mockup's `documents`, and the 0.12 Debug panel's `debug`. */
const TAB_ALIASES = Object.freeze({ documents: 'contents', debug: 'history' });

/**
 * A key of the view's own session state: set by `resolveTab('debug')`, read
 * and cleared when the History tab is drawn, which then opens the
 * Diagnostics fold.
 */
const DIAGNOSTICS_KEY = 'workspace.diagnostics.open';
const DIAGNOSTICS_ENTRY = Object.freeze({ type: 'boolean', default: false, scope: 'session', persist: false });

// Registers the key of the Diagnostics wish in a store that does not have it yet.
function ensureDiagnosticsKey(settings) {
  if (settings && !settings.entry?.(DIAGNOSTICS_KEY) && typeof settings.register === 'function') {
    settings.register(DIAGNOSTICS_KEY, { ...DIAGNOSTICS_ENTRY });
  }
}

// Whether a panel of the view can show the History tab: the panel lists it (a host may hide it) and the scope
// has what it requires (`documents`). Without a panel and without capabilities, it can.
function historyAvailable(View, panel, capabilities) {
  const spec = panel?.spec ?? null;
  if (spec && !Object.hasOwn(spec.tabs ?? {}, 'history')) return false;
  const needs = (spec?.tabRequires ?? View.tabRequires)?.history ?? [];
  return typeof capabilities?.allows !== 'function' || capabilities.allows(needs);
}

/** What `helios.storage.debugStats` is asked for: the last five minutes, counts only. */
const DEBUG_STATS_OPTIONS = Object.freeze({ windowMs: 300000, includeRecent: false, includeKeys: false, includeNetworkData: false });

/** The rows of Diagnostics: the string key of the label, and the field of the stats. */
const DIAGNOSTIC_ROWS = Object.freeze([
  Object.freeze(['view.workspace.diagnostics.tracked', 'trackedStateCount', 0]),
  Object.freeze(['view.workspace.diagnostics.stateChanges', 'stateChangeCount', 0]),
  Object.freeze(['view.workspace.diagnostics.uiChanges', 'uiChangeCount', 0]),
  Object.freeze(['view.workspace.diagnostics.persistenceChanges', 'persistenceChangeCount', 0]),
  Object.freeze(['view.workspace.diagnostics.networkStatus', 'networkStatus', null]),
  Object.freeze(['view.workspace.diagnostics.session', 'sessionId', null]),
]);

/** The commands of the Import tab, in order: the group, the command, the string key of the button. */
const IMPORT_COMMANDS = Object.freeze({
  network: Object.freeze([['network.open', 'view.workspace.import.openNetwork']]),
  workspace: Object.freeze([['workspace.open', 'view.workspace.import.openWorkspace']]),
  create: Object.freeze([
    ['network.import-tables', 'view.workspace.import.tables'],
    ['network.generate', 'view.workspace.import.generate'],
    ['workspace.new', 'view.workspace.import.new'],
  ]),
});

/** The names of the formats the engine reads today; another is shown by its id in capitals. */
const FORMAT_NAMES = Object.freeze({
  xnet: 'view.workspace.format.xnet',
  bxnet: 'view.workspace.format.bxnet',
  zxnet: 'view.workspace.format.zxnet',
  gml: 'view.workspace.format.gml',
  gt: 'view.workspace.format.gt',
});

/** The engine key the "Auto sync" switch of the group `session` is bound to. */
const AUTOSYNC_KEY = 'network.persistence.autosave';

/** The ending of the workspace files of the design preview: a dropped one opens as a workspace. */
const STUDIO_WORKSPACE_ENDING = '.helios-workspace';

const messageOf = (error) => (error?.message ? String(error.message) : String(error));

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * The Workspace panel, first in the rail as "Overview". Three tabs:
 * `contents` (the workspace and network names, the measures of the network,
 * the recovery draft switch and "Arrange panels…"), `import` (opening a
 * network or a workspace file, and creating a network; a file can be
 * dropped on it) and `history` (the saved revisions, and the Diagnostics
 * fold). `resolveTab` maps `documents` to `contents` and `debug` to
 * `history` with Diagnostics open.
 *
 * Diagnostics is shown where the scope has documents, as the end of the
 * History tab, or where the capability `debug` holds (the engine option
 * `debug`, the Debug panel of 0.12). Where the History tab cannot be shown
 * (no capability `documents`), Diagnostics stands at the end of the Overview
 * tab, and `debug` gives `contents` with Diagnostics open.
 *
 * Built once and patched in place: a rename, a save, a draft or a revert
 * patches the names and the revisions; nodes or edges added patch the
 * measures. A tab is drawn again only when what the scope can do changes.
 *
 * The Import tab needs the capability `files` and the History tab
 * `documents` (a scope with a `DocumentController`); a panel does not list a
 * tab whose capabilities the scope lacks. The Workspace name row is drawn
 * when the scope has documents.
 *
 * Without a document model (the interface was made with `documents: false`,
 * or the storage gives none) and with an engine storage that keeps sessions,
 * the Overview tab ends with the group `session`: the switch "Auto sync"
 * (the engine key `network.persistence.autosave`), the sync status of the
 * session and "Sync now", as the Data panel of 0.12 had them. With a
 * document model the group is not drawn: the save state of the status bar,
 * "Save workspace" and the drafts switch are its counterpart.
 *
 * Group ids: `names`, `measures`, `actions`, `session` (Overview, and
 * `diagnostics` where History is not available); `network-file`,
 * `workspace-file`, `create` (Import); `revisions`, `diagnostics` (History).
 * Each is drawn by a method of its own, `render<Group>Group(ui, context)`,
 * which a subclass replaces to change one group.
 *
 * @public
 * @fires helios-tab-change - From the panel that holds the view, as for every view.
 * @example
 * // The built-in panel at its History tab, with Diagnostics open.
 * ui.open('workspace', { tab: 'debug' });
 * @example
 * // A variation: one more button in the Create group.
 * class LabWorkspaceView extends HeliosWorkspaceView {
 *   static tag = 'lab-workspace-view';
 *   renderCreateGroup(ui, context) {
 *     const group = super.renderCreateGroup(ui, context);
 *     group.append(ui.action('Load the lab sample', () => loadSample()));
 *     return group;
 *   }
 * }
 * ui.panels.set(LabWorkspaceView);
 */
export class HeliosWorkspaceView extends HeliosView {
  static tag = 'helios-workspace-view';

  static styles = [workspaceViewStyles];

  static id = 'workspace';
  static title = 'Workspace';
  static shortName = 'Overview';
  static group = 'Project';
  static icon = 'workspace';
  static tabs = { contents: 'Overview', import: 'Import', history: 'History' };
  static tabIcons = { contents: 'overview', import: 'import', history: 'history' };
  static openTab = 'contents';
  static columns = { import: true };
  static width = 322;
  static order = 10;
  /**
   * What each tab needs: `import` the capability `files`, `history`
   * `documents`. The panel itself needs nothing.
   * @type {Readonly<Record<string, readonly string[]>>}
   */
  static tabRequires = Object.freeze({ import: Object.freeze(['files']), history: Object.freeze(['documents']) });
  // The names, the measures and the revisions are patched (`refresh` and the document's events): only what the
  // scope can do draws a tab again.
  static refreshOn = ['capabilities'];
  /** The state keys the view shows: the recovery draft switch and its own UI state, `workspace.*`, and the engine's auto sync switch. Read by the parity test. */
  static keys = ['workspace', AUTOSYNC_KEY];

  /**
   * Maps the tab ids of other names to this view's: `documents` gives
   * `contents`; `debug` opens the Diagnostics fold and gives `history`, or
   * `contents` where the panel cannot show the History tab (the scope has no
   * capability `documents`, or the host hid the tab).
   * @param {string} tab
   * @param {{ settings?: object | null, panel?: object | null }} [context] - What the panel gives: its settings store, and the panel, whose capabilities decide about History.
   * @returns {string}
   */
  static resolveTab(tab, context) {
    const target = TAB_ALIASES[tab];
    if (!target) return tab;
    if (tab === 'debug') {
      const settings = context?.settings ?? null;
      ensureDiagnosticsKey(settings);
      if (settings?.entry?.(DIAGNOSTICS_KEY)) settings.set(DIAGNOSTICS_KEY, true, { source: 'ui' });
      const panel = context?.panel ?? null;
      const capabilities = typeof panel?.context === 'function' ? panel.context('capabilities') ?? null : null;
      return historyAvailable(this, panel, capabilities) ? 'history' : 'contents';
    }
    return target;
  }

  // What is patched for a reason: reason to the set of functions of the parts that are shown.
  #patches = new Map();
  // The documents followed, and what ends the following.
  #documentsOf = null;
  #stopDocuments = null;
  // The Import tab while it is shown: its groups, which show the outline of a drag, and how many drag enters are open.
  #drop = null;
  // `activate({ tab: 'debug' })` of a view on its own: the next Diagnostics group that is drawn opens its fold.
  #openDiagnostics = false;

  connected() {
    super.connected();
    this.#followDocuments();
    // A file dragged over the window outlines the Import tab while it is shown.
    const view = this.ownerDocument.defaultView;
    const files = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
    this.listen(view, 'dragenter', (event) => {
      if (!this.#drop || !files(event)) return;
      this.#drop.depth += 1;
      this.#outline(true);
    });
    this.listen(view, 'dragleave', (event) => {
      if (!this.#drop || !files(event)) return;
      this.#drop.depth = Math.max(0, this.#drop.depth - 1);
      if (!this.#drop.depth) this.#outline(false);
    });
    for (const type of ['drop', 'dragend']) {
      this.listen(view, type, () => {
        if (!this.#drop) return;
        this.#drop.depth = 0;
        this.#outline(false);
      });
    }
  }

  disconnected() {
    super.disconnected();
    this.#stopDocuments?.();
    this.#stopDocuments = null;
    this.#documentsOf = null;
    this.#patches.clear();
    this.#drop = null;
  }

  /**
   * @param {string} key - The context key that changed.
   * @param {unknown} [value] - Its new value.
   * @param {unknown} [previous] - Its previous value.
   */
  contextChanged(key, value, previous) {
    super.contextChanged(key, value, previous);
    if (key === 'documents') {
      this.#followDocuments();
      this.redraw();
    }
    if (key === 'commands') this.redraw();
  }

  /**
   * Draws a tab. `tab: 'documents'` and `tab: 'debug'` are mapped as by
   * `resolveTab`; `debug` opens the Diagnostics fold, in the History tab or,
   * where that tab is not available, in the Overview tab.
   * @param {object} [options] - As for `HeliosView.activate`.
   * @returns {void | Promise<void>}
   */
  activate(options = {}) {
    const tab = options?.tab ?? null;
    if (tab && TAB_ALIASES[tab]) {
      if (tab === 'debug') {
        this.#openDiagnostics = true;
        const target = this.#historyAvailable() ? 'history' : 'contents';
        return super.activate({ ...options, tab: target });
      }
      return super.activate({ ...options, tab: TAB_ALIASES[tab] });
    }
    return super.activate(options);
  }

  /**
   * Patches what follows the network: the network name and the measures
   * when another network is shown or nodes or edges were added or removed,
   * the network name when attributes were defined or removed, and
   * Diagnostics when another network is shown. Every other reason is left
   * to `HeliosView`.
   * @param {string} [reason]
   * @param {unknown} [detail]
   */
  refresh(reason = '', detail = undefined) {
    this.#runPatches(reason, detail);
    super.refresh(reason, detail);
  }

  // --- Overview --------------------------------------------------------------

  /**
   * The tab `contents`. Where the History tab is not available, the group
   * `diagnostics` stands at its end.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context - What a draw is given: `{ signal, tab, params, view, panel, helios, settings }`.
   * @returns {Array<HTMLElement | null>}
   */
  renderContentsTab(ui, context) {
    const groups = [
      this.renderNamesGroup(ui, context), this.renderMeasuresGroup(ui, context), this.renderActionsGroup(ui, context),
      this.renderSessionGroup(ui, context),
    ];
    if (!this.#historyAvailable()) groups.push(this.renderDiagnosticsGroup(ui, context));
    return groups;
  }

  /**
   * The group `names`: the Workspace name (when the scope has documents)
   * and the Network name (while a network is shown). Each commits on Enter
   * or on leaving it; an empty name restores the previous one, and Escape
   * restores it and leaves the field.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderNamesGroup(ui, context) {
    const { signal } = context;
    const documents = this.#documents();
    let workspace = null;
    if (documents) {
      const field = ui.text(null, documents.current()?.name ?? '');
      field.classList.add('helios-workspace-view__workspace-name');
      const holder = this.#nameField(field, (name) => documents.rename(name), signal);
      workspace = ui.row(this.t('view.workspace.name'), field);
      this.#patch(['document'], () => {
        const name = this.#documents()?.current()?.name ?? '';
        holder.show(name);
      }, signal);
    }
    const field = ui.text(null, '');
    field.classList.add('helios-workspace-view__network-name');
    const holder = this.#nameField(field, (name) => {
      const network = this.#network();
      if (!network) return;
      if (writeNetworkName(network, name) === null) throw new Error(this.t('view.workspace.networkNameUnavailable'));
      this.#documents()?.markChanged?.('attribute');
    }, signal);
    const network = ui.row(this.t('view.workspace.networkName'), field);
    const group = ui.group({ id: 'names', title: '' }, workspace, network);
    group.setAttribute('aria-label', this.t('view.workspace.names'));
    const sync = () => {
      const shown = this.#network();
      const hidden = !shown;
      if (network.hidden !== hidden) network.hidden = hidden;
      holder.show(shown ? readNetworkName(shown) : '');
      const empty = hidden && !workspace;
      if (group.hidden !== empty) group.hidden = empty;
    };
    this.#patch(['network', 'attributes', 'document'], sync, signal);
    sync();
    return group;
  }

  /**
   * The group `measures`: Nodes, Edges, Network type and Mean degree ("Mean
   * out-degree" for a directed network), patched in place when nodes or
   * edges are added or removed. Without a network: "No network loaded." and
   * the actions of the Import tab.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderMeasuresGroup(ui, context) {
    const { signal } = context;
    const stats = this.el(HeliosStatList, { class: 'helios-workspace-view__measures' });
    const actions = this.el('div', { class: 'helios-workspace-view__actions' },
      ...[...IMPORT_COMMANDS.network, ...IMPORT_COMMANDS.workspace, ...IMPORT_COMMANDS.create]
        .map(([id, label]) => this.#commandButton(id, label, signal)));
    const empty = this.el('div', { class: 'helios-workspace-view__empty' },
      this.el('p', { class: 'helios-workspace-view__note', text: this.t('view.workspace.noNetwork') }),
      actions);
    const group = ui.group({ id: 'measures', title: '' }, stats, empty);
    group.setAttribute('aria-label', this.t('view.workspace.measures'));
    const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
    const sync = () => {
      const network = this.#network();
      if (stats.hidden !== !network) stats.hidden = !network;
      if (empty.hidden !== Boolean(network)) empty.hidden = Boolean(network);
      if (!network) return;
      const nodes = Number(network.nodeCount ?? 0) || 0;
      const edges = Number(network.edgeCount ?? 0) || 0;
      const directed = network.directed === true;
      const mean = nodes ? (directed ? edges : 2 * edges) / nodes : 0;
      stats.items = [
        { name: this.t('view.workspace.nodes'), value: number.format(nodes) },
        { name: this.t('view.workspace.edges'), value: number.format(edges) },
        { name: this.t('view.workspace.type'), value: this.t(directed ? 'view.workspace.directed' : 'view.workspace.undirected') },
        { name: this.t(directed ? 'view.workspace.meanOutDegree' : 'view.workspace.meanDegree'), value: number.format(mean) },
      ];
    };
    this.#patch(['network', 'topology', 'document'], sync, signal);
    sync();
    return group;
  }

  /**
   * The group `actions`: "Keep a local recovery draft" (when the store has
   * the key `workspace.drafts`) and "Arrange panels…".
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderActionsGroup(ui, context) {
    // The documents name the key of their switch; the row is drawn while the store has it.
    const key = this.#documents()?.draftsKey ?? '';
    const drafts = key && this.settings?.entry?.(key) ? ui.setting(key, { label: this.t('documents.keepDraft') }) : null;
    const arrange = this.#commandButton('arrange.open', 'view.workspace.arrange', context.signal);
    const group = ui.group({ id: 'actions', title: '' }, drafts, this.el('div', { class: 'helios-workspace-view__actions' }, arrange));
    group.setAttribute('aria-label', this.t('view.workspace.actions'));
    return group;
  }

  /**
   * The group `session`, drawn only without a document model and with an
   * engine storage that keeps sessions: the switch "Auto sync" bound to
   * `network.persistence.autosave` (disabled, with the reason as its title,
   * while the engine turned auto sync off for size), a status line
   * (`role="status"`: "Syncing…", "Sync failed", "Unsynced positions", "Not
   * synced yet." or "Last synced {time}.", and below it the reason auto sync
   * is off) and "Sync now", which syncs what is pending
   * (`helios.storage.sync`) and is busy while it runs. The status follows the
   * storage's `change` events and is patched in place, at most once a frame.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement | null} `null` with a document model, or without a storage that keeps sessions.
   */
  renderSessionGroup(ui, context) {
    const { signal } = context;
    const storage = this.helios?.storage ?? null;
    if (this.#documents() || storage?.capabilities?.sessions !== true || typeof storage.persistenceStatus !== 'function') return null;
    const autosync = this.settings?.entry?.(AUTOSYNC_KEY) ? ui.setting(AUTOSYNC_KEY, { label: this.t('view.workspace.session.autoSync') }) : null;
    const status = this.el('p', { class: 'helios-workspace-view__note helios-workspace-view__sync-status', role: 'status' });
    const reason = this.el('p', { class: 'helios-workspace-view__note helios-workspace-view__sync-reason', hidden: true });
    const syncNow = this.el(HeliosButton, { label: this.t('view.workspace.session.syncNow') });
    syncNow.dataset.action = 'sync-now';
    const shown = { disabled: null, title: null };
    const sync = () => {
      const next = this.#sessionStatus(storage.persistenceStatus());
      if (status.textContent !== next.text) status.textContent = next.text;
      if (reason.textContent !== next.reason) reason.textContent = next.reason;
      if (reason.hidden !== !next.reason) reason.hidden = !next.reason;
      if (autosync && (shown.disabled !== next.locked || shown.title !== next.reason)) {
        shown.disabled = next.locked;
        shown.title = next.reason;
        autosync.props = { disabled: next.locked, title: next.reason };
      }
    };
    const throttled = frameThrottle(sync);
    storage.addEventListener('change', throttled, { signal });
    signal.addEventListener('abort', () => throttled.cancel(), { once: true });
    syncNow.addEventListener('helios-press', async () => {
      if (syncNow.busy) return;
      syncNow.busy = true;
      try {
        await this.syncSession();
      } finally {
        syncNow.busy = false;
        sync();
      }
    }, { signal });
    sync();
    return ui.group({ id: 'session', title: this.t('view.workspace.session') },
      autosync, status, reason, this.el('div', { class: 'helios-workspace-view__actions' }, syncNow));
  }

  /**
   * Syncs the engine's current session now, as "Sync now" does: the network
   * when it changed or was never stored, the positions when they changed, and
   * a thumbnail with the network (`helios.storage.sync`). A notice says why
   * it failed.
   * @returns {Promise<boolean>} Whether the sync ran and succeeded.
   */
  async syncSession() {
    const storage = this.helios?.storage ?? null;
    if (typeof storage?.sync !== 'function') return false;
    const networkData = storage.persistenceStatus?.()?.networkData ?? {};
    const includeNetwork = networkData.networkDirty === true || networkData.savedAt == null;
    try {
      await storage.sync({
        includeNetwork,
        includePositions: networkData.positionsDirty === true,
        captureThumbnail: includeNetwork ? 'auto' : false,
        retention: { enabled: false },
      });
      return true;
    } catch (error) {
      this.context('notices')?.show(this.t('view.workspace.session.syncFailed', { message: messageOf(error) }), { kind: 'error', id: 'workspace.sync' });
      return false;
    }
  }

  // --- Import ----------------------------------------------------------------

  /**
   * The tab `import`: three groups in columns in a row dock. A file dropped
   * on the tab is opened as by "Open a network…" (as by "Open a
   * workspace…" for a `.helios-workspace` file); the groups show a dashed
   * outline while a file is dragged over the window.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderImportTab(ui, context) {
    const groups = [this.renderNetworkFileGroup(ui, context), this.renderWorkspaceFileGroup(ui, context), this.renderCreateGroup(ui, context)];
    for (const group of groups) group.classList.add('helios-workspace-view__drop');
    this.#beginDrop(groups, context);
    return groups;
  }

  /**
   * The group `network-file`: "Open a network…" and the formats the engine reads.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderNetworkFileGroup(ui, context) {
    const buttons = IMPORT_COMMANDS.network.map(([id, label]) => this.#commandButton(id, label, context.signal));
    const formats = this.#formatsText();
    return ui.group({ id: 'network-file', title: this.t('view.workspace.import.networkFile') },
      this.el('div', { class: 'helios-workspace-view__actions' }, ...buttons),
      formats ? this.el('p', { class: 'helios-workspace-view__note', text: formats }) : null);
  }

  /**
   * The group `workspace-file`: "Open a workspace…".
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderWorkspaceFileGroup(ui, context) {
    const buttons = IMPORT_COMMANDS.workspace.map(([id, label]) => this.#commandButton(id, label, context.signal));
    return ui.group({ id: 'workspace-file', title: this.t('view.workspace.import.workspaceFile') },
      this.el('div', { class: 'helios-workspace-view__actions' }, ...buttons));
  }

  /**
   * The group `create`: "Import node & edge tables…", "Generate network…"
   * and "New network…".
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderCreateGroup(ui, context) {
    const buttons = IMPORT_COMMANDS.create.map(([id, label]) => this.#commandButton(id, label, context.signal));
    return ui.group({ id: 'create', title: this.t('view.workspace.import.create') },
      this.el('div', { class: 'helios-workspace-view__actions helios-workspace-view__actions--stacked' }, ...buttons));
  }

  /**
   * Opens a file through the commands of the workspace: `workspace.open`
   * for a `.helios-workspace` file, `network.open` for any other (which
   * says in a notice when the file is not a network file).
   * @param {File | Blob} file
   * @returns {Promise<boolean>} Whether a command ran and opened something.
   */
  async openFile(file) {
    const commands = this.context('commands') ?? null;
    if (!file || typeof commands?.run !== 'function') return false;
    const name = typeof file.name === 'string' ? file.name.toLowerCase() : '';
    const id = name.endsWith(STUDIO_WORKSPACE_ENDING) ? 'workspace.open' : 'network.open';
    if (commands.has?.(id) !== true) return false;
    try {
      return (await commands.run(id, { file })) !== false;
    } catch {
      // A command that fails tells the listeners of the commands, which log it.
      return false;
    }
  }

  // --- History ---------------------------------------------------------------

  /**
   * The tab `history`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderHistoryTab(ui, context) {
    return [this.renderRevisionsGroup(ui, context), this.renderDiagnosticsGroup(ui, context)];
  }

  /**
   * The group `revisions`, "Saved revisions": "Last explicit save" and
   * "Previous save" (when there is one) as buttons that restore them, and
   * "Current draft · {time}" while a recovery draft exists.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderRevisionsGroup(ui, context) {
    const { signal } = context;
    const saved = this.#revisionButton('saved', signal);
    const previous = this.#revisionButton('previous', signal);
    const draft = this.el('p', { class: 'helios-workspace-view__note helios-workspace-view__draft' });
    const sync = () => {
      const documents = this.#documents();
      const current = documents?.current?.() ?? null;
      saved.show(current?.saved?.modified ?? null);
      const hasPrevious = documents?.capabilities?.previous !== false && Boolean(current?.previous);
      previous.show(hasPrevious ? current.previous.modified : null);
      if (previous.button.hidden !== !hasPrevious) previous.button.hidden = !hasPrevious;
      const time = current?.draft ? this.#time(current.draft.modified) : null;
      if (draft.hidden !== !time) draft.hidden = !time;
      const text = time ? this.t('view.workspace.history.draft', { time: time.short }) : '';
      if (draft.textContent !== text) draft.textContent = text;
      if (time) draft.title = this.t('view.workspace.history.fullDate', { date: time.full });
      else draft.removeAttribute('title');
    };
    this.#patch(['document'], sync, signal);
    sync();
    return ui.group({ id: 'revisions', title: this.t('view.workspace.history.revisions') },
      this.el('div', { class: 'helios-workspace-view__revisions' }, saved.button, previous.button), draft);
  }

  /**
   * The group `diagnostics`: a fold "Diagnostics" with the counts of the
   * last five minutes from `helios.storage.debugStats`, and "Refresh counts".
   * Not drawn when the instance has no storage (the capability `storage`),
   * nor when the scope has neither documents nor the capability `debug`;
   * hidden while no network is shown. The fold opens when the tab `debug`
   * is asked for, also while the group is shown.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement | null}
   */
  renderDiagnosticsGroup(ui, context) {
    const { signal } = context;
    const storage = this.helios?.storage ?? null;
    const capabilities = this.context('capabilities') ?? null;
    if (typeof storage?.debugStats !== 'function' || (capabilities && !capabilities.has('storage'))) return null;
    if (capabilities && !capabilities.has('debug') && !capabilities.has('documents')) return null;
    const outputs = DIAGNOSTIC_ROWS.map(() => this.el('output', { class: 'helios-workspace-view__value' }));
    const read = () => {
      const stats = this.helios?.storage?.debugStats?.({ ...DEBUG_STATS_OPTIONS }) ?? {};
      DIAGNOSTIC_ROWS.forEach(([, field, fallback], index) => {
        const value = stats[field] ?? fallback;
        const text = value === null || value === undefined || value === '' ? this.t('value.missing') : String(value);
        if (outputs[index].textContent !== text) outputs[index].textContent = text;
      });
    };
    const fold = ui.more({ title: this.t('view.workspace.diagnostics') },
      this.el('p', { class: 'helios-workspace-view__heading', text: this.t('view.workspace.diagnostics.window') }),
      ...DIAGNOSTIC_ROWS.map(([label], index) => ui.row(this.t(label), outputs[index])),
      this.el('div', { class: 'helios-workspace-view__actions' }, ui.action(this.t('view.workspace.diagnostics.refresh'), read)));
    if (this.#openDiagnostics) {
      fold.open = true;
      // A view on its own draws its tab again in the update that follows `activate`: the wish lasts until then.
      this.updateComplete.then(() => { this.#openDiagnostics = false; });
    }
    // Asked for by `resolveTab('debug')`: now, or later while the group is shown.
    const settings = this.settings;
    ensureDiagnosticsKey(settings);
    if (settings?.entry?.(DIAGNOSTICS_KEY)) {
      this.watch([DIAGNOSTICS_KEY], (get) => {
        if (get(DIAGNOSTICS_KEY) !== true) return;
        fold.open = true;
        settings.set(DIAGNOSTICS_KEY, false, { source: 'ui' });
      }, signal);
    }
    const group = ui.group({ id: 'diagnostics', title: '' }, fold);
    const sync = () => {
      const hidden = !this.#network();
      if (group.hidden !== hidden) group.hidden = hidden;
      if (!hidden) read();
    };
    this.#patch(['network', 'document'], sync, signal);
    sync();
    return group;
  }

  /**
   * Restores a saved revision of the current document: the last explicit
   * save (`documents.revert()`) or the one before it
   * (`documents.previous()`). With unsaved changes it asks first ("Discard
   * changes since the last save?"). A notice says what was restored, or why
   * it could not be.
   * @param {'saved' | 'previous'} which
   * @returns {Promise<boolean>} Whether the revision was restored.
   */
  async restoreRevision(which) {
    const documents = this.#documents();
    if (!documents || (which !== 'saved' && which !== 'previous')) return false;
    const notices = this.context('notices') ?? null;
    if (documents.changed) {
      const dialogs = this.context('dialogs') ?? null;
      const agreed = typeof dialogs?.confirm === 'function'
        ? await dialogs.confirm(this.#dialogScope(), {
          heading: this.t(which === 'saved' ? 'view.workspace.history.lastSave' : 'view.workspace.history.previousSave'),
          message: this.t('view.workspace.history.discard'),
          confirmLabel: this.t('view.workspace.history.discard.confirm'),
          cancelLabel: this.t('action.cancel'),
        })
        : false;
      if (!agreed) return false;
    }
    try {
      if (which === 'saved') await documents.revert();
      else if (!(await documents.previous())) return false;
    } catch (error) {
      notices?.show(this.t('view.workspace.history.failed', { message: messageOf(error) }), { kind: 'error', id: 'workspace.restore' });
      return false;
    }
    notices?.show(this.t(which === 'saved' ? 'view.workspace.history.restoredLast' : 'view.workspace.history.restoredPrevious'),
      { kind: 'success', id: 'workspace.restore' });
    return true;
  }

  // --- inside ------------------------------------------------------------------

  #documents() {
    const documents = this.context('documents') ?? null;
    return documents && typeof documents.current === 'function' ? documents : null;
  }

  // The network that is shown: none in an empty document.
  #network() {
    const network = this.helios?.network ?? null;
    if (!network) return null;
    return this.#documents()?.empty?.() === true ? null : network;
  }

  // The document's events patch the names, the measures and the revisions.
  #followDocuments() {
    const documents = this.#documents();
    if (documents === this.#documentsOf) return;
    this.#stopDocuments?.();
    this.#stopDocuments = null;
    this.#documentsOf = documents;
    if (!documents || typeof documents.addEventListener !== 'function') return;
    const controller = new AbortController();
    const patch = (event) => this.#runPatches('document', event?.detail);
    for (const type of ['helios-document-change', 'helios-save-state']) {
      documents.addEventListener(type, patch, { signal: controller.signal });
    }
    this.#stopDocuments = () => controller.abort();
  }

  #patch(reasons, run, signal) {
    if (signal.aborted) return;
    for (const reason of reasons) {
      if (!this.#patches.has(reason)) this.#patches.set(reason, new Set());
      this.#patches.get(reason).add(run);
    }
    signal.addEventListener('abort', () => {
      for (const reason of reasons) this.#patches.get(reason)?.delete(run);
    }, { once: true });
  }

  #runPatches(reason, detail) {
    for (const run of [...(this.#patches.get(reason) ?? [])]) run(detail);
  }

  // A name field: commits on Enter or on leaving it, restores an empty name and a refused one, and leaves on
  // Escape. Gives `show(name)`, which shows a name that changed elsewhere unless the user is typing.
  #nameField(field, commit, signal) {
    const state = { value: String(field.value ?? '') };
    const restore = () => {
      if (field.value !== state.value) field.value = state.value;
    };
    field.addEventListener('change', async (event) => {
      const next = String(event.detail?.value ?? '').trim();
      if (!next || next === state.value) {
        restore();
        return;
      }
      const before = state.value;
      try {
        await commit(next);
        state.value = next;
        if (field.value !== next) field.value = next;
      } catch (error) {
        state.value = before;
        restore();
        this.context('notices')?.show(messageOf(error), { kind: 'warning', id: 'workspace.rename' });
      }
    }, { signal });
    // Escape restores the name and leaves the field; the surface around it stays open.
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const input = field.inputElement;
      if (!input || event.target !== input) return;
      event.stopPropagation();
      input.value = state.value;
      input.blur();
    }, { signal, capture: true });
    field.updateComplete?.then?.(() => {
      if (field.inputElement) field.inputElement.required = true;
    });
    return {
      show(name) {
        const text = String(name ?? '');
        if (state.value === text && field.value === text) return;
        if (field.editing) return;
        state.value = text;
        field.value = text;
      },
    };
  }

  // A button that runs a command: disabled while the command is, and absent while the workspace has no such command.
  #commandButton(id, label, signal) {
    const button = this.el(HeliosButton, { label: this.t(label), command: id });
    button.dataset.command = id;
    const commands = this.context('commands') ?? null;
    const sync = () => {
      const hidden = commands?.has?.(id) !== true;
      if (button.hidden !== hidden) button.hidden = hidden;
    };
    sync();
    const stop = commands?.subscribe?.(sync);
    if (typeof stop === 'function') signal.addEventListener('abort', stop, { once: true });
    return button;
  }

  // "XNet, BXNet, ZXNet, GML or GT.": the formats the engine reads, as it lists them.
  #formatsText() {
    const formats = this.helios?.networkFileFormats?.();
    if (!Array.isArray(formats) || !formats.length) return '';
    const names = formats.map((format) => {
      const id = String(format?.id ?? '');
      const key = FORMAT_NAMES[id];
      return key ? this.t(key) : id.toUpperCase();
    }).filter(Boolean);
    const list = new Intl.ListFormat(this.ownerDocument.documentElement?.lang || undefined, { type: 'disjunction' }).format(names);
    return this.t('view.workspace.import.formats', { list });
  }

  // A revision as a button: its label, the time below it, and a name that says what pressing it does.
  #revisionButton(which, signal) {
    const labelKey = which === 'saved' ? 'view.workspace.history.lastSave' : 'view.workspace.history.previousSave';
    const nameKey = which === 'saved' ? 'view.workspace.history.restoreLast' : 'view.workspace.history.restorePrevious';
    const time = this.el('span', { class: 'helios-workspace-view__time' });
    const name = this.el('span', { class: 'helios-workspace-view__name', hidden: true, id: this.uid(`revision-${which}`) });
    const button = this.el(HeliosButton, { class: 'helios-workspace-view__revision', variant: 'row' },
      this.el('span', { class: 'helios-workspace-view__label', text: this.t(labelKey) }),
      time,
      name);
    button.dataset.revision = which;
    button.setAttribute('aria-labelledby', name.id);
    button.addEventListener('helios-press', async () => {
      if (button.busy) return;
      button.busy = true;
      try {
        await this.restoreRevision(which);
      } finally {
        button.busy = false;
      }
    }, { signal });
    return {
      button,
      show: (modified) => {
        const shown = this.#time(modified);
        const short = shown?.short ?? this.t('value.missing');
        if (time.textContent !== short) time.textContent = short;
        const label = this.t(nameKey, { time: short });
        if (name.textContent !== label) name.textContent = label;
        if (shown) button.title = this.t('view.workspace.history.fullDate', { date: shown.full });
        else button.removeAttribute('title');
        const disabled = !shown;
        if (button.disabled !== disabled) button.disabled = disabled;
      },
    };
  }

  // A time as the History tab shows it: the time of day for today, else the date and time; and the full date.
  #time(modified) {
    if (!Number.isFinite(modified)) return null;
    const date = new Date(modified);
    const today = sameDay(date, new Date());
    return {
      short: today ? date.toLocaleTimeString() : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
      full: date.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'medium' }),
    };
  }

  // What the group `session` shows for a persistence status: the status text, the reason auto sync is off, and
  // whether the switch is locked (the engine turned auto sync off, or network persistence is off).
  #sessionStatus(status) {
    const networkData = status?.networkData ?? {};
    const savedAt = Number(networkData.savedAt);
    const saved = Number.isFinite(savedAt) && savedAt > 0 ? this.#time(savedAt) : null;
    let text;
    if (status?.syncing === true || networkData.status === 'syncing') text = this.t('view.workspace.session.syncing');
    else if (status?.sessionSync?.status === 'error' || status?.lastError || networkData.remoteWarning) text = this.t('view.workspace.session.failed');
    else if (networkData.positionsDirty === true) text = this.t('view.workspace.session.unsyncedPositions');
    else if (!saved) text = this.t('view.workspace.session.notSynced');
    else text = this.t('view.workspace.session.lastSynced', { time: saved.short });
    const off = networkData.autosyncDisabled === true;
    const reason = off ? String(networkData.autosyncDisabledReason?.message || this.t('view.workspace.session.autosyncOff')) : '';
    return { text, reason, locked: off || networkData.enabled === false };
  }

  // Whether the History tab can be shown here: the panel's tabs and the scope's capabilities say.
  #historyAvailable() {
    return historyAvailable(this.constructor, this.panel?.spec ? this.panel : null, this.context('capabilities') ?? null);
  }

  // A dialog belongs to the scope: the panel that holds the view, or the view itself.
  #dialogScope() {
    return this.panel?.nodeType === 1 ? this.panel : this;
  }

  // The Import tab is shown: a file dropped on it is opened; the drag outline belongs to its groups.
  #beginDrop(groups, { signal, panel }) {
    const drop = { groups, depth: 0 };
    this.#drop = drop;
    signal.addEventListener('abort', () => {
      if (this.#drop === drop) this.#drop = null;
    }, { once: true });
    const target = panel?.bodyElement ?? this;
    const files = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
    target.addEventListener('dragover', (event) => {
      if (!files(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    }, { signal });
    target.addEventListener('drop', (event) => {
      const file = event.dataTransfer?.files?.[0] ?? null;
      if (!file) return;
      // The file is the tab's: the canvas and the workspace around it do not open it too.
      event.preventDefault();
      event.stopPropagation();
      drop.depth = 0;
      this.#outline(false);
      this.openFile(file);
    }, { signal });
  }

  #outline(on) {
    for (const group of this.#drop?.groups ?? []) {
      if (group.hasAttribute('data-file-drag') !== on) group.toggleAttribute('data-file-drag', on);
    }
  }
}
