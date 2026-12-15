/**
 * `HeliosUI`: the object a host holds.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 1, and
 * docs/ui/spec/14_compatibility.md, sections 4, 5 and 7.
 */
import { createElement } from '../core/HeliosElement.js';
import { contextOf } from '../core/context.js';
import { warnOnce } from '../core/dev.js';
import { clampPanelWidth, PANEL_DEFAULT_WIDTH, PANEL_WIDTH_RANGE, resolvePanel } from '../core/panelSpec.js';
import { UIRegistry, defaultRegistry } from '../core/registry.js';
import { resolveString } from '../core/strings.js';
import { MemorySettings } from '../core/settings/MemorySettings.js';
import { createIsolationHost } from '../core/isolation.js';
import { HeliosPanel } from '../components/surfaces/HeliosPanel.js';
import { PanelFacade, legacyDockPlace, panelFacadeHost } from '../compat/PanelFacade.js';
import { PanelManagerFacade } from '../compat/PanelManagerFacade.js';
import { deprecate, deprecateOn, getDeprecations, setDeprecations } from '../compat/deprecate.js';
import { createLegacyPanel, createTabbedPanel } from '../compat/factories.js';
import { applyInterfaceBehaviorState, getViewportWidth, interfaceOptions, INTERFACE_LAYOUT_OPTIONS } from '../compat/interface.js';
import { legacyPanelList, legacyPanelName } from '../compat/names.js';
import {
  bindBehaviorAccessor, bindHeliosAccessor, createStateIndicator, registerStateControl, releaseStateHelpers,
  restoreState, serializeState, writeStateControl,
} from '../compat/state.js';
import { defineHeliosUI } from '../defineHeliosUI.js';
import { registerBuiltinViews } from '../views/builtinViews.js';
import { isDocumentCatalog } from './documents/DocumentCatalog.js';
import { DocumentController } from './documents/DocumentController.js';
import { SessionCatalog } from './documents/SessionCatalog.js';
import { registerNetworkConfirmations } from './networkConfirm.js';
import { HeliosWorkspace } from './HeliosWorkspace.js';
import { DEFAULT_PRESET, resolvePreset } from './presets.js';
import { deprecatedTokensSet } from '../theme/Theme.js';

/** The preset of an interface that named none and made its panels itself, as a 0.12 page does. */
const LEGACY_PRESET = 'panels';

/** Where a free panel is placed that was given no position: this far from the top left corner of the workspace, in pixels. */
const EDGE = 12;

// The options this version applies, and the 0.12 names that are read as one of them.
const APPLIED = ['helios', 'container', 'layerName', 'document', 'theme', 'layout', 'arrangeable', 'arrangement', 'registry', 'strings', 'preset', 'capabilities', 'shortcuts', 'toolbar', 'tools', 'rail', 'panels', 'documents', 'files', 'storageKey', 'examples', 'marks', 'styles', 'interface', 'behaviors', 'isolate'];
// The 0.12 options that are read as one of the options above (14, section 4).
const DEPRECATED_OPTIONS = ['allowDrag', 'labelColumn', 'persistenceIndicators'];
// The tool groups of the row and of the column of the canvas toolbar, by the name the `tools` option has for them.
const ROW_GROUPS = ['edit', 'select'];
const COLUMN_GROUPS = ['view'];
// The tools each part of the engine's `quickControls` option turns off (08, section 9.1).
// What the `documents` option says: the catalogue and the options of the controller, or `null` for none.
function documentOptions(given, helios) {
  if (!given) return null;
  if (isDocumentCatalog(given)) return { catalog: given, drafts: true, confirmLeave: true, draftDelay: undefined };
  const plain = given === true || (typeof given === 'object' && !Array.isArray(given) && given.catalog == null && Object.keys(given).every((name) => DOCUMENT_OPTIONS.includes(name)));
  if (!plain && !(typeof given === 'object' && isDocumentCatalog(given.catalog))) {
    throw new TypeError('Helios UI: the option "documents" is true, a DocumentCatalog, or { catalog, drafts, confirmLeave }.');
  }
  // Without a catalogue the sessions of the instance are the documents, where its storage keeps sessions.
  if (plain && helios.storage?.capabilities?.sessions !== true) return null;
  const options = given === true ? {} : given;
  return {
    catalog: plain ? new SessionCatalog({ helios }) : given.catalog,
    drafts: options.drafts !== false,
    confirmLeave: options.confirmLeave !== false,
    draftDelay: options.draftDelay,
  };
}
const DOCUMENT_OPTIONS = Object.freeze(['catalog', 'drafts', 'confirmLeave', 'draftDelay']);

// Whether the instance keeps a session: its storage can, and the host turned sessions on (the option `session` of
// the instance), so it has one for this visit. An instance whose storage only could keep sessions is not given
// documents it was not asked for.
function keepsSession(helios) {
  const storage = helios?.storage ?? null;
  return storage?.capabilities?.sessions === true && storage.sessionId != null && String(storage.sessionId) !== '';
}

const QUICK_CONTROL_TOOLS = { autoFit: ['view.fit'], layout: ['view.layout'], zoom: ['view.zoom-in', 'view.zoom-out'] };

// The value of the 0.12 option `labelColumn` as a CSS length, or `null` for one that is not a length.
function labelColumnOf(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return `${value}px`;
  if (typeof value === 'string' && value.trim()) return value.trim();
  return null;
}

// A host's panel id as an id the panel registry takes.
function registryId(id) {
  const slug = id.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return /^[a-z]/.test(slug) ? slug : `panel-${slug}`;
}

/**
 * The interface of one Helios instance, or of one element of a host.
 *
 * It owns a registry, a settings store and a workspace element, the root
 * every panel, window, menu and notice of the interface is shown in. The
 * workspace is mounted over the canvas of the Helios instance, or in the
 * `container` the host names.
 *
 * Panels stand in the docks of the workspace: one at each side of the graph,
 * a row above and one below, and windows that float. `open(id)` shows a
 * registered panel, `createPanel` shows content of the host's, and `mount`
 * places a panel in the host's own layout. Where the panels are is kept in
 * `arrangement`, and with a Helios instance in its session. Which parts the
 * interface has (the navigation rail, the docks, the canvas toolbar) is what
 * its `preset` says; the built-in panels are registered when the first
 * interface is made.
 *
 * @public
 * @example
 * import { HeliosUI } from 'helios-web/ui';
 *
 * const ui = new HeliosUI({ helios, theme: 'dark' });
 * const panel = ui.createPanel({ id: 'overview', title: 'Overview', content, dock: 'top-right', width: 312 });
 * panel.body.append(more);
 * // ... later
 * ui.destroy();
 */
export class HeliosUI extends EventTarget {
  /**
   * What a use of a deprecated 0.12 name does in this page: `'warn'`
   * (default) logs one notice per name and page, `'silent'` logs nothing,
   * `'throw'` throws. The deprecated controls and classes that stand alone
   * read the same setting.
   * @returns {'warn' | 'silent' | 'throw'}
   */
  static get deprecations() { return getDeprecations(); }

  /**
   * @param {'warn' | 'silent' | 'throw'} mode
   * @throws {RangeError} For another value.
   */
  static set deprecations(mode) { setDeprecations(mode); }

  #workspace;
  #registry;
  #settings = null;
  #document;
  #layerName;
  #layered = false;
  #arrangeable;
  #theme;
  #records = new Map();       // the 0.12 id of a panel to what the interface keeps for it
  #stopModel = null;
  #documents = null;
  #stopDocuments = null;
  #releaseConfirmations = null; // takes back the engine's host hooks: "Open Network" without documents, the dropped file with them
  #destroyed = false;
  #preset;
  #allowed = null;            // the ids the option `panels` lists; `null` for all
  #ready;
  #undecided = null;          // while no preset is chosen yet: what the choice needs
  #defaulted = false;         // whether the interface has the default preset because none was named
  #legacy = new Map();        // the id a 0.12 factory gave a panel (or the host's `id`) to what the interface keeps for it
  #made = new Map();          // the name of a 0.12 factory to the object it returned
  #legacyHost = null;
  #panelManager = null;
  #interfaceBehavior = null;
  #drivesLayout = false;      // whether the modes of the interface behavior set the layout mode
  #styles;
  #marks;
  #isolationHost = null;      // with `isolate: true`: the element whose shadow root holds the workspace

  /**
   * @param {object} [options]
   * @param {object} [options.helios] - The Helios instance to control. Without it the interface still shows panels, in `container`.
   * @param {HTMLElement} [options.container] - The element the workspace is mounted in. It must be positioned (`position: relative`, for example) and have a size. Default: a layer over the canvas of `helios`.
   * @param {string} [options.layerName='ui'] - The name of the engine layer the workspace is mounted in, when there is no `container`.
   * @param {Document} [options.document] - The document elements are created in. Default: the document of `container`, else the global one.
   * @param {string} [options.theme='auto'] - A theme name, or `'auto'`, which follows the system.
   * @param {'auto' | 'desktop' | 'phone'} [options.layout='auto'] - Forces a layout mode. `'auto'` follows the size of the workspace.
   * @param {boolean} [options.arrangeable=true] - `false`: the user cannot move or resize panels. The 0.12 name `allowDrag` is read too.
   * @param {string | import('../components/docks/ArrangementModel.js').ArrangementSpec} [options.arrangement] - The arrangement of an interface that has none yet, and what "Reset arrangement" returns to: the id of a registered arrangement (`'explore'`, `'inspect-data'`, `'design-figure'`, `'classic'`, or one of the host's), or `{ panels: [{ key, dock }] }`. Default: no panels.
   * @param {import('../core/registry.js').UIRegistry} [options.registry] - A registry to use. Default: a child of the default registry, which holds the built-ins.
   * @param {Record<string, string>} [options.strings] - Replacements for built-in strings.
   * @param {string | import('./presets.js').PresetSpec} [options.preset] - Which parts the interface has: the id of a registered preset, or a preset. `'studio'`: the navigation rail, the docks, the canvas toolbar, and shortcuts heard anywhere in the page. `'panels'`: docks and toolbar, panels opened by code. `'viewer'`: the canvas toolbar only. `'none'`: no docks, rows and sheet, for a host that places panels in its own layout with `mount`; a panel that is opened then floats in a window. Each of the options below wins over what the preset says. Without the option the preset is `'studio'`, unless `createPanel` is called in the task that constructs the interface, as a page written for 0.12 does: then it is `'panels'`. The parts that differ are made when that task ends.
   * @param {string[] | false} [options.panels] - Which panels are listed in the rail and may open: a list of panel ids, or `false` for none. Default: what the preset says, which is every registered panel but for `'viewer'`. A panel made with `createPanel` may always open.
   * @param {Record<string, boolean>} [options.capabilities] - Capabilities to set over what the instance says: `{ files: false }` hides what opens and saves network files.
   * @param {'workspace' | 'host' | 'element' | 'document' | false} [options.shortcuts] - Where the shortcuts of commands are heard: `'host'` (keys pressed inside the element the workspace is mounted in, which holds the canvas when the interface is a layer of the instance), `'element'` (inside the workspace), `'document'` (anywhere in the page), or `false` for none. Default: `'host'` for a layer of the instance, `'element'` in a `container`.
   * @param {object | false} [options.toolbar] - The canvas toolbar: `false` for none, or `{ corner, chip, zoomFactor, reserveLegendSpace, rowTools, columnTools, label }`. `corner` is `false` for no corner button, or `{ label, icon, items }` for the host's own menu. Default: what the `quickControls` option of `helios` asks for, which is a toolbar unless it is `false`; its `autoFit`, `layout` and `zoom` parts remove those tools from the registry the interface made. While the workspace shows its toolbar, the instance shows none of its own; with `false` the instance keeps the one it made (pass `quickControls: false` to the instance for no toolbar at all).
   * @param {{ edit?: boolean, select?: boolean, view?: boolean, links?: boolean }} [options.tools] - Which tool groups the canvas toolbar shows. `false` leaves a group out: `edit` (the tools that change the network), `select` (the pointer and the area tools), `view` (fit, layout, zoom, dimension), `links` (the corner button with its menu of links). Default: all. `rowTools`, `columnTools` and `corner` of `toolbar` say the same in the toolbar's own terms and come first.
   * @param {boolean | object} [options.rail] - The navigation rail: `true`, or `{ brand, panelFilter, actions, showStatus, label }`. `brand` is `{ icon, label }`, or `false` for no mark; `panelFilter` is a function of a panel spec that returns `false` for a panel the rail leaves out. Default: no rail. The rail is a column at the start edge, and a strip along the bottom on a phone.
   * @param {import('../core/files.js').FileHooks} [options.files] - The file hooks of a host that owns files: `{ open({ accept, purpose }), save(blob, name, { purpose }) }`. `open` gives a `File`, a `Blob` with a `name`, or `null`; `purpose` is `'network'`, `'workspace'`, `'table'` or `'figure'`. With `open` the interface never creates a file input; with `save` it never creates a download link. Default: the browser's file chooser and its downloads.
   * @param {boolean | import('./documents/DocumentCatalog.js').DocumentCatalog | { catalog?: import('./documents/DocumentCatalog.js').DocumentCatalog, drafts?: boolean, confirmLeave?: boolean, draftDelay?: number }} [options.documents] - The document model. `true`: the sessions of the instance's storage are the documents (`SessionCatalog`), when that storage keeps sessions; when it does not, the interface has no documents. A catalogue (`MemoryCatalog`, `SessionCatalog`, or a host's own) stores the documents itself. `{ catalog, drafts, confirmLeave }` adds options: `drafts: false` writes no recovery draft, `confirmLeave: false` asks nothing when the page is left with unsaved changes; without `catalog` it is as `true`. With documents the interface has `ui.documents`, the save state in the rail and the commands that save and open workspaces. `false`: the interface shows one network and keeps no documents. Without the option the preset decides: the `studio` has documents, as `true`, when the instance keeps a session of its own (its option `session`), and no other preset has.
   * @param {Array<{ id: string, name: string, icon?: string, nodes?: number, edges?: number, load(): Promise<{ network: object, configure?: (helios: object) => void }> }>} [options.examples] - Sample networks the document list offers until each is opened (`ui.documents.examples`). They are data of the app; the library ships none. Read only with `documents`.
   * @param {string} [options.storageKey='helios-ui'] - The prefix of what the interface keeps in the browser outside the documents.
   * @param {boolean} [options.marks=true] - `false`: no setting marks are drawn. The 0.12 name `persistenceIndicators` is read too.
   * @param {'default' | boolean | null} [options.styles='default'] - Read and kept (`ui.styles`). The elements of the library always adopt their style sheets: `false` and `null` are ignored, with a notice.
   * @param {number | string} [options.labelColumn] - Deprecated: the width of the label column of setting rows, a number of pixels or a CSS length. Sets `--helios-ui-label-col` on the workspace.
   * @param {object} [options.interface] - Options of the engine's `InterfaceBehavior`, which the interface binds to (the 0.12 form `behaviors.options.interface` is read too). With `compactBreakpoint` or `fullscreenBreakpoint`, and no `layout`, the mode of the behavior sets the layout mode: `fullscreen` is `phone`, `desktop` and `compact` are `desktop`.
   * @param {boolean} [options.isolate=false] - Puts the whole workspace in one open shadow root, on a host element (`ui.isolationHost`, a `<div class="helios-ui-isolate">`) that goes where the workspace would go: in `container`, or as the engine layer. The page's style sheets then do not reach the interface (a global `button { all: unset }` leaves its buttons alone), and the interface's sheets are adopted into the shadow root, so they do not reach the page; only the one-class sheet of the host's box is adopted into the document. What it costs: `document.querySelector` and the page's selectors no longer find the interface's elements (`ui.isolationHost.shadowRoot` reaches them); page style sheets do not style them (custom properties set on an ancestor of the host still inherit into the interface; the theme tokens a theme declares are set on the workspace as without the option, so change those with a theme); no `::part` is offered. The body element a deprecated `createPanel` is given moves into the shadow root with its panel: it still works, but a page style sheet written for that body no longer applies. Without `helios` and `container` the host places `ui.isolationHost`, not `ui.element`.
   * @throws {Error} When `helios` has a layer named `layerName` already: an instance has one interface.
   */
  constructor(options = {}) {
    super();
    const given = options ?? {};
    this.#readDeprecatedOptions(given);
    /** The Helios instance, or `null`. @type {object | null} */
    this.helios = given.helios ?? null;
    this.#document = given.document ?? given.container?.ownerDocument ?? globalThis.document;
    this.#layerName = given.layerName ?? 'ui';
    this.#arrangeable = (given.arrangeable ?? given.allowDrag) !== false;
    this.#styles = Object.hasOwn(given, 'styles') ? given.styles : 'default';
    this.#marks = (given.marks ?? given.persistenceIndicators) !== false;
    this.#theme = typeof given.theme === 'string' && given.theme ? given.theme : 'auto';
    this.#registry = given.registry ?? new UIRegistry({ parent: defaultRegistry });
    defineHeliosUI({ registry: this.#document.defaultView?.customElements ?? globalThis.customElements });
    registerBuiltinViews();
    // The engine's `quickControls` option says whether the canvas has a toolbar, and which view tools it shows.
    const quick = typeof this.helios?.quickControls === 'function' ? this.helios.quickControls() : null;
    if (quick && !given.registry) {
      for (const [part, ids] of Object.entries(QUICK_CONTROL_TOOLS)) {
        if (quick[part] === false) for (const id of ids) this.#registry.tools.unregister(id);
      }
    }
    // Without an instance the interface keeps the settings itself.
    if (!this.helios?.states) this.#settings = new MemorySettings();

    let preset = resolvePreset(this.#registry, given.preset);
    this.#preset = preset;
    // No preset was named: the default one, unless the host creates a panel in the task that constructs the
    // interface, as a page written for 0.12 does. Until the task ends the workspace has the parts of the
    // preset of such a page, and the parts the default one adds are made then (14, section 2).
    const named = given.preset !== undefined && given.preset !== null && given.preset !== '';
    if (!named && preset.id !== LEGACY_PRESET && preset.frame !== false && this.#registry.presets.has(LEGACY_PRESET)) {
      const legacy = resolvePreset(this.#registry, LEGACY_PRESET);
      if (legacy.frame !== false) {
        this.#undecided = { given, quick, preset, legacy };
        // Before the workspace is in the page: the choice is made before its first update.
        queueMicrotask(() => this.#settle(false));
        preset = legacy;
      }
    }

    this.#workspace = createElement(this.#document, HeliosWorkspace, {
      helios: this.helios,
      settings: this.#settings,
      registry: this.#registry,
      strings: given.strings ?? null,
      theme: this.#theme,
      layoutMode: given.layout ?? 'auto',
      arrangeable: this.#arrangeable,
      ...(this.#marks ? {} : { marks: false }),
      ...(labelColumnOf(given.labelColumn) ? { labelColumn: labelColumnOf(given.labelColumn) } : {}),
      // A panel that createPanel made keeps its element for as long as it lives.
      panelFactory: (id) => this.#recordOf(id)?.panel ?? null,
      ...this.#parts(preset, given, quick),
    });
    const built = new Promise((resolve) => {
      if (this.#workspace.ready) resolve();
      else this.#workspace.addEventListener('helios-ui-ready', () => resolve(), { once: true });
    });
    // With documents the interface is ready when the document to show is open. Without the option, the preset
    // says whether the sessions of the instance are documents; it is known when the workspace is built.
    const helios = this.helios;
    // An option that is none of its forms is an error of the constructor.
    const asked = helios && given.documents !== undefined ? documentOptions(given.documents, helios) : null;
    this.#ready = !helios ? built : built.then(() => {
      const documents = given.documents !== undefined ? asked
        : this.#preset.documents === true && keepsSession(helios) ? documentOptions(true, helios) : null;
      if (documents) return this.#startDocuments(documents, given);
      // Without documents a network replaces the engine's session: the engine asks first, through the host hooks.
      if (!this.#destroyed) this.#releaseConfirmations = registerNetworkConfirmations(this.#workspace);
      return undefined;
    });
    // A start-up that fails is told by the notice; a host that does not await `ready` is not left with an
    // unhandled rejection.
    this.#ready.catch(() => {});
    // The token names of 0.12 that the page still sets are named once, when the workspace has its styles (14, section 10).
    built.then(() => {
      if (this.#destroyed) return;
      for (const { name, instead } of deprecatedTokensSet(this.#workspace)) deprecateOn(this, `The token ${name}`, instead);
    });
    // The events of the workspace that a host hears in one place.
    this.#workspace.addEventListener('helios-ui-ready', (event) => {
      if (event.target === this.#workspace) this.dispatchEvent(new CustomEvent('helios-ui-ready', { detail: {} }));
    });
    for (const [name, value] of Object.entries(given.capabilities ?? {})) {
      if (typeof value === 'boolean') this.#workspace.capabilities.set(name, value);
    }
    this.#mount(given.container ?? null, given.isolate === true);
    // A created panel is told when it stands in another dock.
    const model = this.#workspace.arrangement;
    this.#stopModel = model.subscribe(() => {
      for (const record of [...this.#records.values(), ...this.#legacy.values()]) {
        const dock = model.dockOf(record.panelId ?? record.key) ?? null;
        if (dock === record.dock) continue;
        const before = record.dock;
        record.dock = dock;
        if (before !== null && dock !== null) record.onDockChange?.(record.facade);
      }
    });
    this.#bindInterfaceBehavior(given);
  }

  // --- what the interface is made of ------------------------------------------

  /** The workspace element: the root of the interface. @returns {HTMLElement} */
  get element() { return this.#workspace; }

  /**
   * The parts the interface was started with: the preset, with every part
   * filled in. A copy: changing it changes nothing. An interface that named
   * no preset has the default one, and `'panels'` from the moment
   * `createPanel` is called in the task that constructed it.
   * @returns {Required<import('./presets.js').PresetSpec>}
   */
  get preset() { return { ...this.#preset }; }

  /**
   * Settles when the interface has built its parts and shown its
   * arrangement. The event `helios-ui-ready` is dispatched then, on this
   * object and on the workspace element, which has `data-ready` from then on.
   * @returns {Promise<void>}
   * @example
   * const ui = new HeliosUI({ helios });
   * await ui.ready;
   * ui.open('scene');
   */
  get ready() { return this.#ready; }

  /**
   * The element the interface is mounted in, or `null` while it is not in the
   * page. With `isolate: true` it is the element the isolation host stands
   * in, not the host.
   * @returns {HTMLElement | null}
   */
  get container() { return (this.#isolationHost ?? this.#workspace).parentElement; }

  /**
   * The element whose open shadow root holds the workspace, with
   * `isolate: true`: a `<div class="helios-ui-isolate">` that fills the
   * container. `ui.isolationHost.shadowRoot` reaches the elements of the
   * interface, which `document.querySelector` does not find. `null` without
   * the option.
   * @returns {HTMLElement | null}
   * @example
   * const ui = new HeliosUI({ helios, isolate: true });
   * ui.isolationHost.shadowRoot.querySelector('helios-navigation-rail');
   */
  get isolationHost() { return this.#isolationHost; }

  /** The name of the engine layer the workspace is mounted in. @returns {string} */
  get layerName() { return this.#layerName; }

  /** The registry of this interface. @returns {import('../core/registry.js').UIRegistry} */
  get registry() { return this.#registry; }

  /** The registered panels. @returns {import('../core/registry.js').UIRegistry['panels']} */
  get panels() { return this.#registry.panels; }

  /**
   * The tools: `register({ id, group, label, icon, run })` adds a button to
   * every toolbar that shows the group.
   * @returns {import('../core/registry.js').UIRegistry['tools']}
   */
  get tools() { return this.#registry.tools; }

  /**
   * The commands: `register({ id, label, shortcut, run })`, `run(id)`,
   * `enabled(id)`. A tool, a button, a menu item and a shortcut run commands,
   * so one action has one implementation.
   * @returns {import('../core/commands.js').CommandCollection}
   * @example
   * ui.commands.register({ id: 'lab.snapshot', label: 'Save a snapshot', shortcut: 'Mod+Shift+S', run: () => saveSnapshot(helios) });
   * await ui.commands.run('lab.snapshot');
   */
  get commands() { return this.#workspace.commands; }

  /**
   * The shortcuts of the commands: `list()` gives every binding, for a help
   * view. `null` while the interface is not in the page.
   * @returns {import('../core/shortcuts.js').Shortcuts | null}
   */
  get shortcuts() { return this.#workspace.shortcuts; }

  /**
   * What the instance and the host make possible: `has('editing')`,
   * `set('files', false)`, `subscribe(({ changed }) => ...)`. A panel, a tool
   * or a command whose `requires` names a missing capability is not shown.
   * @returns {import('../core/capabilities.js').Capabilities}
   */
  get capabilities() { return this.#workspace.capabilities; }

  /**
   * How the interface opens and saves files: the hooks of the host, or the
   * browser's file chooser and downloads. `open({ accept, purpose })` gives a
   * file or `null`; `save(blob, name, { purpose })` hands one over. `null`
   * while the interface is not in the page.
   * @returns {import('../core/files.js').FileService | null}
   * @example
   * await ui.files.save(new Blob([csv], { type: 'text/csv' }), 'degrees.csv', { purpose: 'table' });
   */
  get files() { return contextOf(this.#workspace, 'files') ?? null; }

  /**
   * The documents of the interface: the controller that opens, saves and
   * switches them (`current()`, `state`, `save()`, `open(id)`, `list()`,
   * `newDocument(name)`, `exportFile()`, `importFile(file)`). `null` for an
   * interface without the `documents` option, and until `ready` has settled.
   * @returns {DocumentController | null}
   * @example
   * await ui.ready;
   * ui.documents.addEventListener('helios-save-state', (event) => console.log(event.detail.state));
   * await ui.documents.save();
   */
  get documents() { return this.#documents; }

  /** The control classes by the type of a setting, and by name. @returns {import('../core/registry.js').UIRegistry['controls']} */
  get controls() { return this.#registry.controls; }

  /** The component classes by role: `'dialog'`, `'window'`, `'notice'`, `'menu'`. Replace one to change what the interface creates. @returns {import('../core/registry.js').UIRegistry['components']} */
  get components() { return this.#registry.components; }

  /** The analysis methods. @returns {import('../core/registry.js').UIRegistry['analysis']} */
  get analysis() { return this.#registry.analysis; }

  /** The network generators. @returns {import('../core/registry.js').UIRegistry['generators']} */
  get generators() { return this.#registry.generators; }

  /** The themes by name. @returns {import('../core/registry.js').UIRegistry['themes']} */
  get themes() { return this.#registry.themes; }

  /** The texts of the interface by key: `set({ 'panel.close': 'Dismiss {name}' })` replaces some. @returns {import('../core/registry.js').UIRegistry['strings']} */
  get strings() { return this.#registry.strings; }

  /** The icons by name. @returns {import('../core/registry.js').UIRegistry['icons']} */
  get icons() { return this.#registry.icons; }

  /**
   * Shows a notice: one line of text that reports what just happened. The
   * notice that is shown is replaced.
   * @param {string} message
   * @param {object} [options] - `kind` (`'info'`, `'success'`, `'warning'`, `'error'`), `duration` in milliseconds, `action` (`{ label, run }`), `id` (a notice with the id of the one shown changes that one).
   * @returns {HTMLElement | null} The notice, or `null` while the interface is not in the page.
   * @example
   * ui.notify('Removed 12 nodes', { action: { label: 'Undo', run: () => helios.undo() } });
   */
  notify(message, options) {
    return this.#workspace.isConnected ? (this.#workspace.context('notices')?.show(message, options) ?? null) : null;
  }

  /**
   * Dialogs over the workspace: `confirm({ heading, message })` resolves to
   * `true` or `false`, `prompt({ heading, label, value })` to the text or
   * `null`, and `open({ heading, body, actions })` returns the dialog.
   * @returns {{ confirm(options?: object): Promise<boolean>, prompt(options?: object): Promise<string | null>, open(options?: object): HTMLElement }}
   * @example
   * if (await ui.dialogs.confirm({ heading: 'Remove 12 nodes?', danger: true })) removeSelection();
   */
  get dialogs() {
    const workspace = this.#workspace;
    const dialog = () => this.#registry.components.get('dialog');
    return {
      confirm: (options) => dialog().confirm(workspace, options),
      prompt: (options) => dialog().prompt(workspace, options),
      open: (options) => dialog().open(workspace, options),
    };
  }

  /**
   * Menus: `open(anchor, items, options)` opens a menu at an element of the
   * interface and returns it.
   * @returns {{ open(anchor: HTMLElement, items?: object[], options?: object): HTMLElement }}
   */
  get menus() {
    return { open: (anchor, items, options) => this.#registry.components.get('menu').open(anchor, items, options) };
  }

  /**
   * The named arrangements: `register({ id, name, caption?, panels })` adds
   * one to the "Arrange workspace" dialog, and `arrange(id)` applies it.
   * @returns {import('../core/registry.js').UIRegistry['arrangements']}
   */
  get arrangements() { return this.#registry.arrangements; }

  /**
   * The material of the surfaces over the canvas: `set('glass' | 'solid' | 'auto')`,
   * `configure({ blur, opacity })`, `resolved`.
   * @returns {import('../theme/surface.js').SurfaceManager}
   */
  get surface() { return this.#workspace.surface; }

  /** The settings store: over `helios.states`, or one the interface keeps when it has no instance. @returns {object | null} */
  get settings() { return this.#settings ?? this.#workspace.store; }

  /** Whether the user can move and resize panels. @returns {boolean} */
  get arrangeable() { return this.#arrangeable; }

  #assertAlive() {
    if (this.#destroyed) throw new Error('Helios UI: this interface was destroyed.');
  }

  // --- theme -------------------------------------------------------------------

  /**
   * The name of the theme in effect, as in 0.12: never `'auto'`.
   * @returns {string}
   */
  get theme() {
    return this.#workspace.themeManager?.resolved ?? this.#theme;
  }

  /**
   * Chooses a theme.
   * @param {string} name - A defined theme name, or `'auto'`.
   * @param {{ source?: string }} [options] - `source: 'default'`: the theme is shown and not kept as a choice. It is what the Helios instance passes for the theme it reads from the page, so that the settings key `ui.theme` stays at its default and a session does not carry it. Any other source, or none, is a choice.
   * @returns {this}
   * @throws {RangeError} For a name no theme has.
   */
  setTheme(name, options = {}) {
    const manager = this.#workspace.themeManager;
    const chosen = options?.source !== 'default';
    if (manager) manager.set(name, { source: options?.source ?? 'ui', persist: chosen });
    this.#theme = name;
    this.#workspace.theme = name;
    return this;
  }

  /**
   * Switches between the light and the dark theme.
   * @returns {string} The new theme name.
   */
  toggleTheme() {
    const manager = this.#workspace.themeManager;
    const next = manager ? manager.toggle() : (this.#theme === 'light' ? 'dark' : 'light');
    this.#theme = next;
    this.#workspace.theme = next;
    return next;
  }

  // --- panels --------------------------------------------------------------------

  /**
   * Which panels are open and where: the model the docks, the rows, the
   * windows and the sheet are drawn from. `snapshot()` gives the arrangement
   * as plain data, `restore(snapshot)` takes one, and `undo()` returns the
   * arrangement from before the last `apply`.
   * @returns {import('../components/docks/ArrangementModel.js').ArrangementModel}
   */
  get arrangement() {
    return this.#workspace.arrangement;
  }

  /**
   * Shows a set of panels in their places in one step: a named arrangement,
   * or one given as an object. `ui.arrangement.undo()` returns to what was
   * there before.
   * @param {string | import('../components/docks/ArrangementModel.js').ArrangementSpec} arrangement - The id of a registered arrangement, or `{ panels: [{ key, dock, tab?, width?, pinned? }] }`.
   * @returns {this}
   * @throws {RangeError} For an id that is not registered.
   * @example
   * ui.arrange('inspect-data');
   * ui.arrangements.register({ id: 'lab.compare', name: 'Compare', panels: [{ key: 'data', dock: 'bottom' }] });
   * ui.arrange('lab.compare');
   */
  arrange(arrangement) {
    this.#assertAlive();
    this.#workspace.arrange(this.#renamed(arrangement, 'ui.arrange()'));
    return this;
  }

  /**
   * Returns to the default arrangement of the interface, with the default
   * positions and widths. `ui.arrangement.undo()` returns to what was there.
   * @returns {this}
   */
  resetArrangement() {
    this.#assertAlive();
    this.#workspace.resetArrangement();
    return this;
  }

  /**
   * Opens the arrange dialog: of a panel, with its places, its size and its
   * order; or, without an id, of the workspace, with the named arrangements.
   * @param {string} [panelId] - The id of an open panel.
   * @returns {HTMLElement | null} The dialog. `null` for a panel that is not open.
   */
  openArrangeDialog(panelId) {
    this.#assertAlive();
    return this.#workspace.openArrangeDialog(panelId);
  }

  /**
   * Opens a registered panel, or shows another tab of an open one. A panel
   * that was not open closes the open panels that are not pinned, unless
   * `keep` is true. It opens where it was last, else in `place`, else in the
   * right dock. A panel that is open stays where it is and is brought into view.
   * @param {string} id - The id of a registered panel, or of a section that opens as a panel.
   * @param {{ tab?: string, pin?: boolean, place?: 'left' | 'right' | 'top' | 'bottom' | 'float', x?: number, y?: number, params?: object, keep?: boolean, highlight?: boolean }} [options] - `keep`: the open panels stay open. `highlight`: the panel is marked for a moment where it stands. `params` says what to show inside the tab and is handed to the view: `ui.open('scene', { tab: 'camera', params: { focus: 'orbit-axis' } })`.
   * @returns {HTMLElement | undefined} The panel element.
   * @throws {Error} For an id no panel is registered with.
   * @example
   * ui.panels.register({ id: 'lab.notes', name: 'Notes', render: ({ body }) => body.append(notes) });
   * ui.open('lab.notes', { place: 'left', pin: true });
   */
  open(id, options) {
    this.#assertAlive();
    const entry = this.#legacyName(id, 'ui.open()');
    if (!entry) return this.#workspace.open(id, options);
    const wanted = options && typeof options === 'object' ? options : {};
    return this.#workspace.open(entry.section ?? entry.id, entry.tab && !entry.section && wanted.tab === undefined ? { ...wanted, tab: entry.tab } : wanted);
  }

  /**
   * Closes a panel. Its place, its tab and its width are kept for the next time.
   * @param {string} id
   * @returns {boolean} Whether a panel was open.
   */
  close(id) {
    return this.#workspace.close(id);
  }

  /**
   * Opens a closed panel and closes an open one.
   * @param {string} id
   * @param {object} [options] - As for `open`.
   * @returns {boolean} Whether the panel is open now.
   */
  toggle(id, options) {
    this.#assertAlive();
    return this.#workspace.toggle(id, options);
  }

  /** Whether a panel is open. @param {string} id @returns {boolean} */
  isOpen(id) {
    return this.#workspace.isOpen(id);
  }

  /**
   * Shows one attribute in the Attributes tab of the Network data panel: the
   * panel opens (or shows that tab), the attribute is chosen, and the Scope
   * select reads "All". What a heading of a data table, the Inspector and
   * the mapping editor's "View attribute data" call.
   * @param {'node' | 'edge' | 'network'} scope - The attribute's scope.
   * @param {string} name - The attribute's name.
   * @returns {HTMLElement | undefined} The panel element.
   * @throws {Error} When no panel is registered with the id `data`.
   * @example
   * ui.inspectField('node', 'degree');
   */
  inspectField(scope, name) {
    this.#assertAlive();
    return this.open('data', { tab: 'fields', params: { attribute: { scope, name } } });
  }

  /**
   * Shows a registered panel in an element of the host's own layout, outside
   * the frame of the workspace. The panel stands in a `<helios-scope>` inside
   * `container`, which has no box of its own and gives the panel the settings
   * store, the registry, the strings and the theme of the interface. The
   * panel has no close, pin or arrange button unless `actions` asks for them.
   * Its tab and whether it is collapsed are kept with the arrangement; its
   * position and size are the host's. Mounting a panel that is mounted or
   * open elsewhere moves it.
   * @param {string} id
   * @param {Element} container
   * @param {object} [options]
   * @param {string} [options.tab] - The tab to show. Default: the tab the panel had, else its first.
   * @param {string} [options.section] - Mounts one section of the panel as a panel of its own: `'legends'` of `mapping`.
   * @param {Array<'close' | 'pin' | 'arrange'>} [options.actions] - The header buttons the panel keeps. Default: none.
   * @param {boolean} [options.collapsible=true] - Whether the header collapses the panel.
   * @param {boolean} [options.collapsed] - Whether a panel that has no state yet starts collapsed. A panel that was shown before is as it was left.
   * @param {string} [options.heading] - The text of the header. Default: the name of the panel.
   * @param {boolean | 'full' | 'tabs' | 'none'} [options.header=true] - `false` mounts the body alone, for a host that draws its own header and tabs; `'tabs'` leaves the tabs.
   * @param {number | string} [options.width='100%'] - The width of the panel: pixels, or a CSS length. By default the host's layout decides.
   * @param {'solid' | 'glass' | 'auto'} [options.material='solid'] - A panel outside the canvas has nothing behind it to blur.
   * @returns {HTMLElement} The panel element.
   * @throws {Error} When the panel requires a capability that is missing (`network` before a network is open); the message names it.
   * @throws {RangeError} For a section the panel does not have.
   * @example
   * const ui = new HeliosUI({ helios, preset: 'none' });
   * const sidebar = document.querySelector('#sidebar');
   * ui.mount('scene', sidebar, { tab: 'canvas' });
   * ui.mount('layout', sidebar, { collapsed: true });
   * ui.mount('mapping', sidebar, { section: 'legends', heading: 'Legend settings' });
   */
  mount(id, container, options) {
    this.#assertAlive();
    return this.#workspace.mount(id, container, options);
  }

  /**
   * Takes away a panel that was mounted. Its tab is kept for the next time.
   * @param {string} id
   * @returns {boolean} Whether the panel was mounted.
   */
  unmount(id) {
    return this.#workspace.unmount(id);
  }

  /**
   * Wraps the content of an element of the host's in a `<helios-scope>` that
   * is bound to this interface, for markup the host wrote itself: a
   * `<helios-setting key="...">`, a control with a `key` or a
   * `<helios-panel view="scene">` inside it reads and writes the same state
   * as the panels of the interface, with its registry, strings and theme.
   * The scope has no box of its own. `destroy()` puts the content back.
   * @param {Element} target
   * @returns {HTMLElement} The `<helios-scope>` element. The same one for an element that has one already.
   * @example
   * // <aside id="sidebar"><helios-setting key="behaviors.appearance.nodeSizeScale"></helios-setting></aside>
   * ui.scope(document.querySelector('#sidebar'));
   */
  scope(target) {
    this.#assertAlive();
    return this.#workspace.scope(target);
  }

  /**
   * Places a toolbar of the registered tools in an element of the host's own
   * layout, outside the frame of the workspace. Its tools act on the same
   * graph, and follow the same state, as those of the canvas toolbar. Remove
   * the toolbar element to take it away.
   * @param {Element} container
   * @param {object} [options] - `groups` (which groups of tools, in order; default: every group), `ids` (exact tool ids in place of groups), `orientation`, `label`, `overflow`, `size`, `material`, and `options` (values the tools read, such as `{ zoomFactor: 1.5 }`).
   * @returns {HTMLElement} The `<helios-toolbar>` element.
   * @example
   * const ui = new HeliosUI({ helios, preset: 'none' });
   * ui.mountTools(document.querySelector('#tools'), { orientation: 'horizontal', groups: ['view'] });
   */
  mountTools(container, options) {
    this.#assertAlive();
    return this.#workspace.mountTools(container, options);
  }

  /**
   * The canvas toolbar: the toolbar over the graph, with the edit and select
   * tools in its row and the view tools in its column.
   * @returns {HTMLElement | null} The `<helios-canvas-toolbar>` element; `null` with `toolbar: false` and with `preset: 'none'`.
   */
  get canvasToolbar() {
    return this.#workspace.canvasToolbar;
  }

  /**
   * The navigation rail: the launcher of panels at the start edge, with the
   * status and the save state at its foot.
   * @returns {HTMLElement | null} The `<helios-navigation-rail>` element; `null` without the option `rail`, and with `preset: 'none'`.
   */
  get navigationRail() {
    return this.#workspace.navigationRail;
  }

  /**
   * The room the interface covers at each edge of the canvas, in pixels, as
   * the engine was told last. The workspace dispatches `helios-insets-change`
   * (`{ insets }`) when it changes.
   * @returns {{ top: number, right: number, bottom: number, left: number }}
   */
  get insets() {
    return this.#workspace.insets;
  }

  /**
   * Adds room that elements of the host's own cover, to each edge of what the
   * interface measures itself. `null`, or no argument, takes it away.
   * @param {{ top?: number, right?: number, bottom?: number, left?: number } | null} [insets]
   * @returns {this}
   * @example
   * ui.setExtraInsets({ left: 200 });   // a sidebar of the page lies over the left of the canvas
   */
  setExtraInsets(insets = null) {
    this.#workspace.setExtraInsets(insets);
    return this;
  }

  /**
   * Shows content of the host's in a panel: registers the panel and opens it
   * in one call. The panel stands in the dock that `dock` names, pinned, so
   * that it stays when other panels open. `'free'`, or no `dock`, shows it in
   * a window at `position`. A panel that a restored session had open is where
   * the session had it.
   *
   * The panel has no close button. When something else closes it (an
   * arrangement that does not show it, or `ui.close(id)`) it stays registered
   * and `ui.open(id)` shows it again; `destroy()` of the returned object ends it.
   *
   * @param {object} options
   * @param {string} options.id - The id of the panel. The panel is registered under this id in lower case, with every run of other characters than letters, digits, `.`, `_` and `-` as one `-`.
   * @param {string} [options.title] - The heading. Default: the id.
   * @param {Node} [options.content] - What the panel shows. More can be appended to `panel.body` later.
   * @param {string} [options.dock='free'] - `'free'`, `'left'`, `'right'`, `'top'`, `'bottom'`, or a corner such as `'top-right'`: corners are read as their side.
   * @param {{ x: number, y: number }} [options.position] - Where a free panel is placed, from the top left corner of the workspace.
   * @param {number} [options.width] - The width, 240 to 650 pixels. Default: 322. In a side dock with other panels the panel takes the width of the dock.
   * @param {number} [options.minWidth] - The least width: a smaller `width` is raised to it.
   * @param {boolean} [options.collapsed=false] - Starts with only its header.
   * @param {string} [options.icon] - An icon name.
   * @param {boolean} [options.draggable=true] - `false`: the user cannot move this panel.
   * @param {() => void} [options.onDestroy] - Called once when the panel is destroyed.
   * @param {(panel: PanelFacade) => void} [options.onDockChange] - Called when the panel stands in another dock.
   * @returns {PanelFacade} The panel object: `element` is the `helios-panel`, `body` takes content.
   * @throws {TypeError} Without an id.
   * @throws {Error} When a panel with the id exists, or the interface is not in the page.
   */
  createPanel(options) {
    this.#assertAlive();
    this.#begin('createPanel');
    const id = options?.id;
    if (typeof id !== 'string' || !id.trim()) throw new TypeError('Helios UI: createPanel needs an id.');
    if (this.#records.has(id)) throw new Error(`Helios UI: a panel with the id "${id}" exists already.`);
    const panelId = registryId(id);
    if (this.#registry.panels.has(panelId)) {
      throw new Error(`Helios UI: the panel "${id}" would be registered as "${panelId}", and a panel with that id is registered already. Give it another id.`);
    }
    if (!this.#workspace.isConnected) {
      throw new Error('Helios UI: the interface is not in the page. Give HeliosUI a Helios instance or a container, or place ui.element, before a panel is created.');
    }
    for (const name of ['persistencePath', 'panelSchema']) {
      if (options[name] != null && options[name] !== false) {
        warnOnce(`ui-option:createPanel.${name}`, `Helios UI: the option "${name}" of createPanel is not applied in this version: the panel has no mark in its header.`);
      }
    }

    const doc = this.#document;
    const title = String(options.title ?? id);
    // What the host gives is kept in one element, which the panel shows again each time it is drawn.
    const body = createElement(doc, 'div', {}, options.content ? [options.content] : []);
    const least = Number.isFinite(options.minWidth) ? clampPanelWidth(options.minWidth) : PANEL_WIDTH_RANGE.min;
    const width = Math.max(least, clampPanelWidth(Number.isFinite(options.width) ? options.width : PANEL_DEFAULT_WIDTH));
    const spec = { id: panelId, name: title, width, render: (context) => { context.body.append(body); } };
    if (options.icon) spec.icon = String(options.icon);

    // The interface makes the element and keeps it: the object it returns holds one element for as long as the panel lives.
    const panel = createElement(doc, HeliosPanel, {
      view: panelId,
      panelId,
      heading: title,
      width,
      collapsible: true,
      closable: false,
      pinnable: false,
      arrangeable: options.draggable !== false,
      dataset: { panelId: id },
    });
    const record = {
      id,
      panelId,
      panel,
      facade: null,
      dock: null,
      minWidth: least,
      onDockChange: typeof options.onDockChange === 'function' ? options.onDockChange : null,
    };
    record.facade = new PanelFacade({
      id,
      panel,
      body,
      host: panelFacadeHost(this, { key: panelId, panel: () => panel, minWidth: least, destroy: () => this.#endPanel(record) }),
      onDestroy: options.onDestroy ?? null,
    });
    this.#records.set(id, record);

    // Registering the panel opens it where a restored session had it. Otherwise it opens where the call says.
    const model = this.#workspace.arrangement;
    this.#registry.panels.register(spec);
    if (model.isOpen(panelId)) {
      model.setPinned(panelId, true);
    } else {
      const mode = typeof options.dock === 'string' && options.dock.trim() ? options.dock.trim() : 'free';
      const place = legacyDockPlace(mode);
      const at = place === 'float'
        ? {
          x: Number.isFinite(options.position?.x) ? Number(options.position.x) : EDGE,
          y: Number.isFinite(options.position?.y) ? Number(options.position.y) : EDGE,
        }
        : {};
      model.open(panelId, { dock: place, pin: true, ...at });
      if (options.collapsed === true) model.setCollapsed(panelId, true);
    }
    record.dock = model.dockOf(panelId) ?? null;
    return record.facade;
  }

  /**
   * The element of an open panel.
   * @param {string} id - The id of a registered panel, or the id a panel was created with by `createPanel`.
   * @returns {HTMLElement | undefined} The `helios-panel` element.
   */
  panel(id) {
    const record = this.#records.get(id) ?? this.#recordOf(id);
    if (record) return this.#workspace.panel(record.panelId);
    const made = this.#legacy.get(id);
    if (made) return this.#workspace.panel(made.key);
    const entry = legacyPanelName(id);
    return this.#workspace.panel(entry ? (entry.section ?? entry.id) : id);
  }

  /**
   * Removes the interface: its panels, its workspace element and its engine
   * layer. `onDestroy` of each panel is called.
   */
  destroy() {
    if (this.#destroyed) return;
    for (const record of [...this.#records.values(), ...this.#legacy.values()]) record.facade.destroy();
    releaseStateHelpers(this);
    if (this.helios?.behaviors?.ui === this) this.helios.behaviors.setUI?.(null);
    this.#interfaceBehavior?.bindUI?.(null);
    this.#interfaceBehavior = null;
    this.#destroyed = true;
    this.#stopDocuments?.();
    this.#stopDocuments = null;
    this.#releaseConfirmations?.();
    this.#releaseConfirmations = null;
    this.#documents?.destroy();
    this.#documents = null;
    this.#undecided = null;
    this.#stopModel?.();
    this.#stopModel = null;
    if (this.#layered) this.helios?.layers?.removeLayer?.(this.#layerName);
    this.#workspace.unscope();
    this.#workspace.remove();
    this.#isolationHost?.remove();
  }

  // --- the engine's contract ---------------------------------------------------------

  /**
   * The state of the interface, for a session: `{ theme, arrangement,
   * interface }`, with the panels and the order of the side docks also in the
   * shape 0.12 wrote (`panels`, `dockOrder`), so that 0.12 restores it. In
   * that part a panel a 0.12 factory made is named by its 0.12 id.
   * @returns {{ theme: string, arrangement: object, interface: object, panels: Record<string, { id: string, dock: string, position: { x: number, y: number }, lastFreePosition: { x: number, y: number }, width: number | null, collapsed: boolean }>, dockOrder: { left: string[], right: string[] } }}
   * @example
   * const saved = ui.serializeState();
   * // ... later, or in another page
   * ui.restoreState(saved);
   */
  serializeState() {
    return serializeState(this, { legacyIdOf: (key) => this.#legacyIdOf(key), behavior: this.#interfaceBehavior });
  }

  /**
   * Applies a state `serializeState()` wrote, in this version or in 0.12:
   * `{ theme, arrangement, interface }`, or `{ theme, panels, dockOrder,
   * interface }`. The panels of the 0.12 shape are read under their 0.12 ids
   * (`helios-ui-layout`), their 0.12 names, or the ids they have now. A theme
   * is applied when it is not the one shown.
   * @param {object} [state]
   * @returns {this}
   */
  restoreState(state = {}) {
    this.#assertAlive();
    restoreState(this, state, { keyOf: (id) => this.#keyOfLegacy(id), behavior: this.#interfaceBehavior });
    return this;
  }

  /**
   * The engine's `InterfaceBehavior` this interface is bound to. One the
   * instance does not have yet is attached when this is first read.
   * @returns {object | null} `null` without a Helios instance.
   */
  get interfaceBehavior() {
    if (!this.#interfaceBehavior && !this.#destroyed && typeof this.helios?.useBehavior === 'function') {
      const behavior = this.helios.useBehavior('interface');
      if (behavior) this.#adoptInterfaceBehavior(behavior);
    }
    return this.#interfaceBehavior;
  }

  /**
   * The width the interface behavior decides its mode from: of the element
   * the workspace is mounted in, else of the workspace, of the canvas, or of
   * the window.
   * @returns {number} Width in CSS pixels; 0 when nothing has one.
   */
  getViewportWidth() {
    return getViewportWidth(this);
  }

  /**
   * Takes the state the interface behavior publishes. With the breakpoints of
   * the behavior in the option `interface`, and no `layout`, its mode sets the
   * layout mode: `fullscreen` is `phone`, `desktop` and `compact` are
   * `desktop`. Otherwise the workspace decides the layout from its own box
   * and reports it to the behavior, whose mode is then the one that goes with
   * the layout. The mode is kept on the workspace as `data-interface-mode`.
   * @param {{ mode?: 'desktop' | 'compact' | 'fullscreen', dockSide?: string, controlsOpen?: boolean, activePanelId?: string | null, focused?: boolean, interfaceVisible?: boolean }} [state]
   * @returns {this}
   */
  applyInterfaceBehaviorState(state = {}) {
    if (!this.#destroyed) applyInterfaceBehaviorState(this, state, this.#drivesLayout);
    return this;
  }

  // --- deprecated: the 0.12 surface (14, sections 4 to 8) ------------------------------

  /**
   * The option `styles` as it was given: `'default'` when none was.
   * @deprecated The elements of the library always adopt their style sheets.
   * @returns {'default' | boolean | null | string}
   */
  get styles() {
    deprecateOn(this, 'ui.styles', '');
    return this.#styles;
  }

  /**
   * Whether setting marks are drawn: `false` when the option `marks` (or
   * `persistenceIndicators`) was `false`.
   * @deprecated Read the option `marks`.
   * @returns {boolean}
   */
  get persistenceIndicators() {
    deprecateOn(this, 'ui.persistenceIndicators', 'the option marks');
    return this.#marks;
  }

  /**
   * The 0.12 panel manager, over the arrangement and the panels of this
   * interface: `getPanel(id)` finds a panel a factory or `createPanel` made
   * by the id it was made with.
   * @deprecated Use `ui.arrangement`, `ui.panel(id)` and `ui.insets`.
   * @returns {PanelManagerFacade}
   */
  get panelManager() {
    deprecateOn(this, 'ui.panelManager', 'ui.arrangement, ui.panel(id) and ui.insets');
    this.#panelManager ??= new PanelManagerFacade(this, this.#legacyPanels());
    return this.#panelManager;
  }

  /**
   * Registers a value with the state manager of the instance, with the scope
   * and the delay 0.12 gave its path.
   * @deprecated Use `helios.states.register(owner, prefix, entries)`.
   * @param {string} path - A state path.
   * @param {{ defaultValue?: *, scope?: string, type?: string, label?: string, controller?: string, debounceMs?: number }} [options]
   * @returns {(() => void) | null} What undoes the registration; `null` without a state manager.
   */
  registerStateControl(path, options = {}) {
    deprecateOn(this, 'ui.registerStateControl()', 'helios.states.register(owner, prefix, entries)');
    return registerStateControl(this, path, options);
  }

  /**
   * Writes a value through the state manager of the instance.
   * @deprecated Use `ui.settings.set(path, value, options)`.
   * @param {string} path - A state path.
   * @param {*} value
   * @param {{ scope?: string, source?: string, reason?: string, autosave?: boolean, applyBinding?: boolean, debounceMs?: number, journal?: boolean, trackOverride?: boolean }} [options]
   * @returns {*} What the state manager returned; `null` without one.
   */
  writeStateControl(path, value, options = {}) {
    deprecateOn(this, 'ui.writeStateControl()', 'ui.settings.set(path, value, options)');
    return writeStateControl(this, path, value, options);
  }

  /**
   * A setting mark for a state path, or, with `options.mode: 'scope'`, for
   * every key under a prefix. It shows the state once it is inside the
   * interface (in a panel, or in an element given to `ui.scope()`).
   * @deprecated Use a `helios-setting-mark` element with `key` (and `scope` for a prefix).
   * @param {string} [path=''] - The state path, or the prefix.
   * @param {string | null} [scope=null] - The prefix the mark covers, when it is not `path`.
   * @param {{ mode?: 'scope', register?: boolean, defaultValue?: *, persistenceScope?: string, debounceMs?: number }} [options]
   * @returns {HTMLElement | null} The mark; `null` with `marks: false`.
   */
  createStateIndicator(path = '', scope = null, options = {}) {
    deprecateOn(this, 'ui.createStateIndicator()', 'a helios-setting-mark element with key');
    return createStateIndicator(this, path, scope, options, this.#marks);
  }

  /**
   * A `UIAttribute` over an accessor of the engine. Its value is the setting
   * the accessor is registered under (`nodeSizeScale`:
   * `behaviors.appearance.nodeSizeScale`), so the mark, reset and saving
   * behave as for a bound control. An accessor with no setting is bound
   * directly, and the engine event `ui:binding-change` keeps it current.
   * @deprecated Bind a control to the settings key: `<helios-setting key="behaviors.appearance.nodeSizeScale">`, or `ui.settings.get(key)` and `ui.settings.set(key, value)`.
   * @param {string} accessorName - The name of the accessor method: `'nodeSizeScale'`.
   * @param {object} [options] - `id`, `label`, `type`, `defaultValue`, `readOnly`, `min`, `max`, `step`, `domain`, `recommendedRange`, `meta`, `persistenceScope`, `persistenceDebounceMs`.
   * @returns {import('../compat/UIAttribute.js').UIAttribute}
   * @throws {Error} Without an instance, or for a name that is not an accessor.
   */
  bindHeliosAccessor(accessorName, options = {}) {
    deprecateOn(this, 'ui.bindHeliosAccessor()', 'the settings key of the accessor, with ui.settings or a control with key');
    return bindHeliosAccessor(this, accessorName, options);
  }

  /**
   * A `UIAttribute` over an accessor of a behavior: its value is the setting
   * `behaviors.<id>.<name>`, or the accessor when no such setting exists.
   * @deprecated Bind a control to the settings key `behaviors.<id>.<name>`.
   * @param {object} behavior - A behavior of the instance.
   * @param {string} accessorName - The name of its accessor method.
   * @param {object} [options] - As for `bindHeliosAccessor`, and `persistencePath`.
   * @returns {import('../compat/UIAttribute.js').UIAttribute}
   * @throws {Error} For a name that is not an accessor of the behavior.
   */
  bindBehaviorAccessor(behavior, accessorName, options = {}) {
    deprecateOn(this, 'ui.bindBehaviorAccessor()', 'the settings key behaviors.<id>.<name>, with ui.settings or a control with key');
    return bindBehaviorAccessor(this, behavior, accessorName, options);
  }

  /**
   * Shows a panel of the host's whose content is a `TabbedPanel`: a tab bar
   * over the tabs it is given. A call in the task that constructed an
   * interface that named no preset gives it the `panels` preset.
   * @deprecated Register a view with tabs: `ui.panels.register({ id, name, tabs, render })`, then `ui.open(id)`.
   * @param {object} [options] - As for `createPanel` (`id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `icon`, `onDestroy`), and `tabs` (`[{ id, title, icon, content }]`), `activeId`, `barRight`, `variant`, `onActiveChanged`.
   * @returns {PanelFacade} The panel object; its `tabs` is the `TabbedPanel`.
   * @throws {TypeError} Without an id.
   */
  createTabbedPanel(options = {}) {
    return createTabbedPanel(this, (name, instead) => deprecateOn(this, name, instead), options);
  }

  /**
   * Opens the Scene panel, and, unless `includeDataPanel` is `false`, the
   * Network data panel with the Export and Workspace panels collapsed beside
   * it, where the 0.12 Scene and Data panels were.
   * @deprecated Use `ui.open('scene')` and `ui.open('data')`.
   * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `onDestroy`, `onDockChange`; `includeDataPanel`, `dataPanelId`, `dataPanelTitle`, `dataPanelPosition`, `dataPanelDock`; `showNetworkFileActions: false` takes the capability `files` away, `showPersistenceSync: false` the capability `sync`, `showSessionTab: false` the capability `sessions`.
   * @returns {PanelFacade} The object of the Scene panel; its `dataPanel` is the object of the Data panel.
   * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
   */
  createDemoPanel(options = {}) {
    return createLegacyPanel(this, this.#legacyPanels(), 'demo', options);
  }

  /**
   * Opens the Mapping & style panel where the 0.12 Mappers panel was.
   * @deprecated Use `ui.open('mapping')`.
   * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `onDestroy`, `onDockChange`.
   * @returns {PanelFacade}
   * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
   */
  createMappersPanel(options = {}) {
    return createLegacyPanel(this, this.#legacyPanels(), 'mappers', options);
  }

  /**
   * Opens the Layout panel where the 0.12 Layout panel was.
   * @deprecated Use `ui.open('layout')`.
   * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `onDestroy`, `onDockChange`.
   * @returns {PanelFacade}
   * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
   */
  createLayoutPanel(options = {}) {
    return createLegacyPanel(this, this.#legacyPanels(), 'layout', options);
  }

  /**
   * Opens the section Legends of the Mapping & style panel as a panel of its
   * own, where the 0.12 Legends panel was.
   * @deprecated Use `ui.open('legends')`.
   * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `onDestroy`, `onDockChange`.
   * @returns {PanelFacade}
   * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
   */
  createLegendsPanel(options = {}) {
    return createLegacyPanel(this, this.#legacyPanels(), 'legends', options);
  }

  /**
   * Opens the section Camera of the Scene panel as a panel of its own, where
   * the 0.12 Camera panel was.
   * @deprecated Use `ui.open('camera')`.
   * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `onDestroy`, `onDockChange`.
   * @returns {PanelFacade}
   * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
   */
  createCameraPanel(options = {}) {
    return createLegacyPanel(this, this.#legacyPanels(), 'camera', options);
  }

  /**
   * Opens the Inspect & select panel at its Selection tab, where the 0.12
   * Selection panel was. With `createInspectorPanel` it gives a second object
   * over the same panel.
   * @deprecated Use `ui.open('inspect', { tab: 'select' })`.
   * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `onDestroy`, `onDockChange`.
   * @returns {PanelFacade}
   * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
   */
  createSelectionPanel(options = {}) {
    return createLegacyPanel(this, this.#legacyPanels(), 'selection', options);
  }

  /**
   * Opens the Inspect & select panel at its Inspector tab, where the 0.12
   * Inspector panel was. With `createSelectionPanel` it gives a second object
   * over the same panel.
   * @deprecated Use `ui.open('inspect', { tab: 'inspect' })`.
   * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `onDestroy`, `onDockChange`.
   * @returns {PanelFacade}
   * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
   */
  createInspectorPanel(options = {}) {
    return createLegacyPanel(this, this.#legacyPanels(), 'inspector', options);
  }

  /**
   * Opens the section Filters of the Inspect & select panel as a panel of its
   * own, where the 0.12 Filter panel was.
   * @deprecated Use `ui.open('filters')`.
   * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `onDestroy`, `onDockChange`.
   * @returns {PanelFacade}
   * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
   */
  createFilterPanel(options = {}) {
    return createLegacyPanel(this, this.#legacyPanels(), 'filter', options);
  }

  /**
   * Opens the Analyze panel, collapsed, where the 0.12 Metrics panel was.
   * @deprecated Use `ui.open('analyze')`.
   * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed` (default `true`), `onDestroy`, `onDockChange`.
   * @returns {PanelFacade}
   * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
   */
  createMetricsPanel(options = {}) {
    return createLegacyPanel(this, this.#legacyPanels(), 'metrics', options);
  }

  /**
   * Sets the capability `debug` and opens the Workspace panel at its History
   * tab with Diagnostics open, collapsed, where the 0.12 Debug panel was.
   * @deprecated Use `ui.capabilities.set('debug', true)` and `ui.open('workspace', { tab: 'debug' })`.
   * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed` (default `true`), `onDestroy`, `onDockChange`.
   * @returns {PanelFacade}
   * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
   */
  createDebugPanel(options = {}) {
    return createLegacyPanel(this, this.#legacyPanels(), 'debug', options);
  }

  // --- inside --------------------------------------------------------------------

  // Makes the controller of the documents and opens the document to show. The workspace has its parts and its
  // start arrangement by now, so the arrangement of the document, when it has one, replaces it.
  async #startDocuments({ catalog, drafts, confirmLeave, draftDelay }, given) {
    if (this.#destroyed) return;
    const workspace = this.#workspace;
    const controller = new DocumentController({
      helios: this.helios,
      catalog,
      arrangement: workspace.arrangement,
      settings: this.settings,
      strings: contextOf(workspace, 'strings') ?? null,
      storageKey: `${typeof given.storageKey === 'string' && given.storageKey ? given.storageKey : 'helios-ui'}.documents`,
      drafts,
      confirmLeave,
      window: this.#document.defaultView ?? globalThis,
      ...(draftDelay === undefined ? {} : { draftDelay }),
      examples: Array.isArray(given.examples) ? given.examples : [],
    });
    this.#documents = controller;
    // The events of the documents, on the interface and, bubbling, on the workspace element.
    const forward = (event) => {
      const detail = event.type === 'helios-document-change' ? { ...event.detail, document: controller.current() } : { ...event.detail };
      this.dispatchEvent(new CustomEvent(event.type, { detail }));
      workspace.dispatchEvent(new CustomEvent(event.type, { detail, bubbles: true }));
    };
    const types = ['helios-document-change', 'helios-save-state', 'helios-document-error'];
    for (const type of types) controller.addEventListener(type, forward);
    this.#stopDocuments = () => { for (const type of types) controller.removeEventListener(type, forward); };
    // The session the instance began for this visit, when the sessions are the documents: `null` when it began none,
    // and the start then opens the one that was left unfinished.
    const own = catalog instanceof SessionCatalog ? (this.helios?.storage?.sessionId ?? null) : null;
    try {
      await controller.init();
    } catch (error) {
      // The canvas keeps working; the reason stays on the screen until it is dismissed.
      workspace.setAttribute('data-error', '');
      contextOf(workspace, 'notices')?.report(error, { duration: 0, id: 'documents.start' });
      throw error;
    }
    if (this.#destroyed) return;
    workspace.documents = controller;
    // A network file dropped on the canvas becomes a document, as one opened from the menu does: the engine hands
    // the file over and neither asks nor loads (the document that was shown is kept in the list).
    if (typeof this.helios?.setHostHooks === 'function') {
      this.#releaseConfirmations = this.helios.setHostHooks({
        openNetworkFile: ({ source }) => workspace.commands.run('workspace.open', { file: source }),
      });
    }
    // The network of the host is shown, as the session of this visit: the work of an earlier visit is offered, not
    // opened. It is not part of the start, so a storage that cannot answer leaves the interface ready.
    if (own !== null && own !== '' && controller.current()?.id === String(own)) {
      this.#offerResume(controller).catch((error) => contextOf(workspace, 'notices')?.report(error, { id: 'resume' }));
    }
  }

  // The work of an earlier visit (13, section 4, "Resuming"): the network the host gave is shown, and a notice that
  // stays offers the session that was left unfinished. An edit is an answer: the notice leaves with the first one.
  async #offerResume(controller) {
    const storage = this.helios?.storage ?? null;
    if (typeof storage?.getResumePrompt !== 'function') return;
    const prompt = await storage.getResumePrompt();
    const workspace = this.#workspace;
    const notices = contextOf(workspace, 'notices');
    if (this.#destroyed || !notices || prompt?.visible !== true || typeof prompt.sessionId !== 'string') return;
    const strings = contextOf(workspace, 'strings');
    const several = (prompt.sessions?.length ?? 0) > 1;
    const source = prompt.networkSource?.name ?? prompt.networkSource?.baseName ?? '';
    const text = several ? resolveString(strings, 'documents.resume.several')
      : source ? resolveString(strings, 'documents.resume.from', { source })
        : resolveString(strings, 'documents.resume.one');
    const notice = notices.show(text, {
      id: 'resume',
      duration: 0,
      action: {
        label: resolveString(strings, several ? 'documents.resume.choose' : 'documents.resume.action'),
        run: () => (several ? workspace.openDocumentList() : controller.open(prompt.sessionId)),
      },
    });
    // An edit is an answer. A page writes at its start too (a host that styles its network once the interface is
    // ready), so only an edit that follows something the person did counts: a press or a key outside the notice.
    const watching = new AbortController();
    const { signal } = watching;
    const page = workspace.ownerDocument;
    let touched = false;
    const touch = (event) => {
      if (!notice.contains(event.composedPath()[0] ?? event.target)) touched = true;
    };
    page.addEventListener('pointerdown', touch, { capture: true, passive: true, signal });
    page.addEventListener('keydown', touch, { capture: true, passive: true, signal });
    controller.addEventListener('helios-document-edit', () => {
      if (touched && notices.current === notice) notice.close('api');
    }, { signal });
    notice.addEventListener('helios-close', () => watching.abort(), { once: true });
    // The interface may be destroyed with the offer still shown.
    const stopDocuments = this.#stopDocuments;
    this.#stopDocuments = () => {
      watching.abort();
      stopDocuments?.();
    };
  }

  // The properties of the workspace that a preset decides, with the options of the host over them.
  #parts(preset, given, quick) {
    const listed = given.panels !== undefined ? given.panels : preset.panels;
    this.#allowed = listed === false ? [] : this.#listedPanels(listed);
    const presetToolbar = preset.toolbar && typeof preset.toolbar === 'object' ? preset.toolbar : null;
    const quickToolbar = preset.toolbar === false && given.toolbar === undefined ? false
      : !quick ? presetToolbar
        : quick.enabled === false ? false
          : { ...(presetToolbar ?? {}), zoomFactor: quick.zoomFactor, reserveLegendSpace: quick.reserveLegendSpace };
    // The rail of the preset shows the counts and the save state when the preset has a status.
    const presetRail = preset.rail === true ? { showStatus: preset.status !== false } : (preset.rail || null);
    const shortcuts = given.shortcuts !== undefined ? given.shortcuts : preset.shortcuts;
    // The `tools` option, in the terms of the toolbar. What `toolbar` says itself comes first.
    const tools = given.tools && typeof given.tools === 'object' ? given.tools : null;
    const chosenTools = {};
    if (tools) {
      if (ROW_GROUPS.some((group) => tools[group] === false)) chosenTools.rowTools = ROW_GROUPS.filter((group) => tools[group] !== false);
      if (COLUMN_GROUPS.some((group) => tools[group] === false)) chosenTools.columnTools = COLUMN_GROUPS.filter((group) => tools[group] !== false);
      if (tools.links === false) chosenTools.corner = false;
    }
    return {
      // A workspace without a frame is what the element calls "none", whatever the preset is named.
      preset: preset.frame === false ? 'none' : preset.id,
      defaultArrangement: given.arrangement ?? this.#arrangementFor(preset.arrangement ?? null, given.panels),
      // A panel the host made itself may always open.
      allowedPanels: this.#allowed ? (id) => this.#allows(id) : null,
      files: given.files && typeof given.files === 'object' ? given.files : null,
      toolbar: given.toolbar === false || !quickToolbar ? (given.toolbar ? { ...chosenTools, ...given.toolbar } : given.toolbar ?? quickToolbar)
        : { ...quickToolbar, ...chosenTools, ...(given.toolbar ?? {}) },
      rail: preset.frame === false ? null : given.rail !== undefined ? given.rail : presetRail,
      shortcutTarget: shortcuts === false ? 'none'
        : ['host', 'element', 'document'].includes(shortcuts) ? shortcuts
          : given.container ? 'element' : 'host',
    };
  }

  // Ends the choice of an interface that named no preset: the one of a 0.12 page, which the workspace started
  // with, or the default one, whose parts the workspace is given now.
  #settle(legacy) {
    const open = this.#undecided;
    if (!open) return;
    this.#undecided = null;
    if (legacy) {
      this.#preset = open.legacy;
      return;
    }
    this.#defaulted = true;
    const parts = this.#parts(open.preset, open.given, open.quick);
    // The toolbar is the same in both unless a preset says otherwise: it is not made again for nothing.
    if (open.preset.toolbar === open.legacy.toolbar) delete parts.toolbar;
    Object.assign(this.#workspace, parts);
  }

  // The ids the option `panels` lets open: those of the new library, and the 0.12 and mockup names as the ids and
  // sections they have now (14, section 6.2). `null` for every panel.
  #listedPanels(listed) {
    if (listed === true) return null;
    const list = legacyPanelList(listed);
    if (!list) return null;
    const ids = [];
    for (const { name, key, entry } of list) {
      if (entry && !entry.current) deprecate(`The panel name "${name}" (in the option panels)`, `"${key}"`, { mode: this.constructor.deprecations });
      ids.push(entry ? key : registryId(key), ...(entry?.also ?? []));
    }
    return [...new Set(ids)];
  }

  // The default arrangement of an interface whose option `panels` lists panels: the preset's, when it shows one of
  // them; else the first listed panel in the right dock (14, section 2).
  #arrangementFor(arrangement, listed) {
    const allowed = this.#allowed;
    if (arrangement === null || !allowed?.length || listed === undefined || listed === false) return arrangement;
    const spec = typeof arrangement === 'string' ? this.#registry.arrangements.get(arrangement) : arrangement;
    const keys = Array.isArray(spec?.panels) ? spec.panels.map((item) => item?.key) : [];
    if (keys.some((key) => this.#allows(key))) return arrangement;
    return { panels: [{ key: allowed[0], dock: 'right' }] };
  }

  // Whether the option `panels` lists a panel, or the panel of a section. A panel the host created is its own.
  #allows(id) {
    if (this.#recordOf(id)) return true;
    const allowed = this.#allowed;
    if (!allowed || allowed.includes(id)) return true;
    const owner = resolvePanel(this.#registry.panels, id)?.spec?.id;
    return Boolean(owner) && allowed.includes(owner);
  }

  #mount(container, isolate) {
    // Isolated, the workspace stands in the shadow root of one host, and the host goes where the workspace would.
    let placed = this.#workspace;
    if (isolate) {
      this.#isolationHost = createIsolationHost(this.#document);
      this.#isolationHost.shadowRoot.append(this.#workspace);
      placed = this.#isolationHost;
    }
    if (container) {
      container.append(placed);
      const view = this.#document.defaultView;
      if (view?.getComputedStyle?.(container).position === 'static') {
        warnOnce('ui-container-static', 'Helios UI: the container of the interface is not positioned, so the interface fills the nearest positioned element around it. Give the container "position: relative".');
      }
      return;
    }
    const layers = this.helios?.layers;
    if (!layers || typeof layers.addLayer !== 'function') return;
    if (layers.layers?.has?.(this.#layerName)) {
      throw new Error(`Helios UI: this Helios instance has a layer named "${this.#layerName}" already. An instance has one interface: destroy the first, or give this one a container.`);
    }
    layers.addLayer(this.#layerName, placed);
    this.#layered = true;
  }

  #readDeprecatedOptions(given) {
    const note = (name, instead, options) => deprecate(name, instead, { ...options, mode: this.constructor.deprecations });
    if (Object.hasOwn(given, 'allowDrag')) note('The option allowDrag of HeliosUI', 'arrangeable');
    if (Object.hasOwn(given, 'persistenceIndicators')) note('The option persistenceIndicators of HeliosUI', 'marks');
    if (Object.hasOwn(given, 'labelColumn')) {
      if (labelColumnOf(given.labelColumn)) note('The option labelColumn of HeliosUI', 'the token --helios-ui-label-col');
      else note('The option labelColumn of HeliosUI with a value that is not a length', 'the token --helios-ui-label-col', { ignored: true });
    }
    // The elements of the library adopt their style sheets themselves (14, section 4).
    if (Object.hasOwn(given, 'styles') && (given.styles === false || given.styles === null)) {
      warnOnce('ui-option:styles', `Helios UI: the option styles: ${given.styles} of HeliosUI is ignored: the elements of the interface always adopt their style sheets. Style them with the --helios-ui-* tokens.`);
    }
    const behavior = interfaceOptions(given);
    for (const name of Object.keys(behavior ?? {})) {
      if (INTERFACE_LAYOUT_OPTIONS.includes(name)) continue;
      note(`The option interface.${name} of HeliosUI`, '', { ignored: true });
    }
    for (const name of Object.keys(given)) {
      if (APPLIED.includes(name) || DEPRECATED_OPTIONS.includes(name)) continue;
      warnOnce(`ui-option:${name}`, `Helios UI: the option "${name}" of HeliosUI is not applied in this version of the interface.`);
    }
  }

  // What the interface keeps for a panel it created, by the id the panel is registered under.
  #recordOf(panelId) {
    for (const record of this.#records.values()) {
      if (record.panelId === panelId) return record;
    }
    return null;
  }

  // Ends a panel createPanel made: the arrangement forgets it, the page loses its element, and the id is free again.
  #endPanel(record) {
    if (this.#records.get(record.id) !== record) return;
    this.#records.delete(record.id);
    this.#workspace.arrangement.forget(record.panelId);
    record.panel.remove();
    this.#registry.panels.unregister(record.panelId);
  }

  // What every call that creates a panel the 0.12 way does first. A page that names no preset and creates its
  // panels in the task that constructed the interface has panels alone, as in 0.12 (14, section 2).
  #begin(method) {
    if (this.#undecided) {
      this.#settle(true);
    } else if (this.#defaulted) {
      warnOnce('ui-preset:late-panel', `Helios UI: ${method} was called on an interface that has the "${DEFAULT_PRESET}" preset, because no preset was named and no panel was created in the task that constructed it. The panel opens in that workspace. Pass preset: "${LEGACY_PRESET}" to HeliosUI for panels alone, as in 0.12, or preset: "${DEFAULT_PRESET}" when the workspace is what is meant.`);
    }
  }

  // An earlier panel name given by code: what it stands for, after its notice. `null` for an id of this version.
  #legacyName(id, where) {
    const entry = legacyPanelName(id);
    if (!entry || entry.current) return null;
    deprecate(`The panel name "${id}" (in ${where})`, entry.instead, { mode: this.constructor.deprecations });
    return entry;
  }

  // An arrangement given by code, with the earlier names of its panels as the ids they have now.
  #renamed(arrangement, where) {
    if (!arrangement || typeof arrangement !== 'object' || !Array.isArray(arrangement.panels)) return arrangement;
    let changed = false;
    const panels = arrangement.panels.map((item) => {
      const entry = item && typeof item === 'object' ? this.#legacyName(item.key, where) : null;
      if (!entry) return item;
      changed = true;
      return { ...item, key: entry.section ?? entry.id, ...(entry.tab && !entry.section && item.tab === undefined ? { tab: entry.tab } : {}) };
    });
    return changed ? { ...arrangement, panels } : arrangement;
  }

  // The interface behavior of the instance: bound to this interface, as in 0.12. With options of the host it is
  // attached now, and the breakpoints among them decide the layout mode; else it is attached when it is first asked
  // for, or found when the instance has one.
  #bindInterfaceBehavior(given) {
    const helios = this.helios;
    if (!helios) return;
    helios.behaviors?.setUI?.(this);
    const options = interfaceOptions(given);
    const forced = given.layout === 'desktop' || given.layout === 'phone';
    this.#drivesLayout = !forced && Boolean(options) && INTERFACE_LAYOUT_OPTIONS.some((name) => options[name] !== undefined);
    const behavior = options ? (helios.useBehavior?.('interface', options) ?? null) : (helios.behaviors?.get?.('interface') ?? null);
    if (behavior) this.#adoptInterfaceBehavior(behavior);
    // The behavior is told the size of the interface when it changes, and when the interface first has one.
    this.#workspace.addEventListener('helios-layout-change', (event) => {
      if (event.target === this.#workspace) this.#reportLayout();
    });
    this.#ready.then(() => this.#reportLayout());
  }

  #adoptInterfaceBehavior(behavior) {
    this.#interfaceBehavior = behavior;
    behavior.bindUI?.(this);
    this.#reportLayout();
  }

  // Tells the interface behavior the size of the interface. With the host's breakpoints the behavior decides
  // its mode from the width, and that mode sets the layout. Otherwise the workspace decides its layout from
  // its own box, and the behavior publishes the mode that goes with it: `phone` is its `fullscreen`, a narrow
  // desktop its `compact` (14, section 11), so that the two never disagree (01, section 12.2).
  #reportLayout() {
    const behavior = this.#interfaceBehavior;
    const layout = this.#workspace.layout;
    if (!behavior || !layout || this.#destroyed) return;
    if (this.#drivesLayout) {
      behavior.setViewportSize(this.getViewportWidth(), layout.height, { silent: true });
      return;
    }
    const mode = layout.mode === 'phone' ? 'fullscreen' : (layout.narrow ? 'compact' : 'desktop');
    behavior.setViewportSize(layout.width, layout.height, { mode, silent: true });
  }

  // What the 0.12 factories are given: how they report themselves and where the panels they made are kept.
  #legacyPanels() {
    if (this.#legacyHost) return this.#legacyHost;
    this.#legacyHost = {
      note: (name, instead, options) => deprecateOn(this, name, instead, options),
      begin: (method) => this.#begin(method),
      made: (name) => this.#made.get(name) ?? null,
      remember: (name, facade) => { this.#made.set(name, facade); },
      add: (record) => {
        this.#legacy.delete(record.id);
        this.#legacy.set(record.id, { ...record, dock: this.#workspace.arrangement.dockOf(record.key) ?? null });
      },
      remove: (id, facade) => {
        if (this.#legacy.get(id)?.facade === facade) this.#legacy.delete(id);
        for (const [name, made] of this.#made) if (made === facade) this.#made.delete(name);
      },
      find: (id) => {
        const own = this.#records.get(id) ?? this.#recordOf(id);
        if (own) return own.facade;
        const made = this.#legacy.get(id);
        if (made) return made.facade;
        // A panel by the id it has now: the last object made over it.
        const records = [...this.#legacy.values()].filter((record) => record.key === id || record.key === legacyPanelName(id)?.section || record.key === legacyPanelName(id)?.id);
        return records.at(-1)?.facade ?? null;
      },
      list: () => [...new Set([...[...this.#records.values()].map((record) => record.facade), ...[...this.#legacy.values()].map((record) => record.facade)])],
    };
    return this.#legacyHost;
  }

  // The 0.12 id the saved state of 0.12 names a panel by: the id a factory gave it, else its id.
  #legacyIdOf(key) {
    let id = key;
    for (const record of this.#legacy.values()) if (record.key === key) id = record.id;
    for (const record of this.#records.values()) if (record.panelId === key) id = record.id;
    return id;
  }

  // The key of a panel the interface made, by the id it was made with.
  #keyOfLegacy(id) {
    return this.#legacy.get(id)?.key ?? this.#records.get(id)?.panelId ?? null;
  }
}
