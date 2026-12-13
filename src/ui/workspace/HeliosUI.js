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
import { HeliosPanel } from '../components/surfaces/HeliosPanel.js';
import { HeliosWindow } from '../components/windows/HeliosWindow.js';
import { PanelFacade } from '../compat/PanelFacade.js';
import { deprecate } from '../compat/deprecate.js';
import { defineHeliosUI } from '../defineHeliosUI.js';
import { registerBuiltinViews } from '../views/builtinViews.js';
import { isDocumentCatalog } from './documents/DocumentCatalog.js';
import { DocumentController } from './documents/DocumentController.js';
import { SessionCatalog } from './documents/SessionCatalog.js';
import { HeliosWorkspace } from './HeliosWorkspace.js';
import { DEFAULT_PRESET, resolvePreset } from './presets.js';

/** The preset of an interface that named none and made its panels itself, as a 0.12 page does. */
const LEGACY_PRESET = 'panels';

/** Where a free panel is placed that was given no position: this far from the top left corner of the workspace, in pixels. */
const EDGE = 12;

// The options this version applies, and the 0.12 names that are read as one of them.
const APPLIED = ['helios', 'container', 'layerName', 'document', 'theme', 'layout', 'arrangeable', 'arrangement', 'registry', 'strings', 'preset', 'capabilities', 'shortcuts', 'toolbar', 'tools', 'rail', 'panels', 'documents', 'files', 'storageKey', 'examples'];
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
// Options whose given value asks for what happens anyway.
const SAME_AS_DEFAULT = {
  styles: (value) => value === true || value === 'default',
  marks: (value) => value === true,
  persistenceIndicators: (value) => value === true,
};

// A 0.12 dock mode as a place of the arrangement. Corners are read as their side, as resolveDockTarget of 0.12 did.
function placeOf(mode) {
  if (mode === 'right' || mode.endsWith('-right')) return 'right';
  if (mode === 'left' || mode.endsWith('-left')) return 'left';
  if (mode === 'top' || mode === 'bottom') return mode;
  return 'float';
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
   * What a use of a deprecated 0.12 name does: `'warn'` logs one notice per
   * name and page, `'silent'` logs nothing, `'throw'` throws.
   * @type {'warn' | 'silent' | 'throw'}
   */
  static deprecations = 'warn';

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
  #destroyed = false;
  #preset;
  #allowed = null;            // the ids the option `panels` lists; `null` for all
  #ready;
  #undecided = null;          // while no preset is chosen yet: what the choice needs
  #defaulted = false;         // whether the interface has the default preset because none was named

  /**
   * @param {object} [options]
   * @param {object} [options.helios] - The Helios instance to control. Without it the interface still shows panels, in `container`.
   * @param {HTMLElement} [options.container] - The element the workspace is mounted in. It must be positioned (`position: relative`, for example) and have a size. Default: a layer over the canvas of `helios`.
   * @param {string} [options.layerName='ui'] - The name of the engine layer the workspace is mounted in, when there is no `container`.
   * @param {Document} [options.document] - The document elements are created in. Default: the document of `container`, else the global one.
   * @param {string} [options.theme='auto'] - A theme name, or `'auto'`, which follows the system.
   * @param {'auto' | 'desktop' | 'phone'} [options.layout='auto'] - Forces a layout mode. `'auto'` follows the size of the workspace.
   * @param {boolean} [options.arrangeable=true] - `false`: the user cannot move or resize panels. The 0.12 name `allowDrag` is read too.
   * @param {string | import('../components/docks/ArrangementModel.js').ArrangementSpec} [options.arrangement] - The arrangement of an interface that has none yet, and what "Reset arrangement" returns to: the id of a registered arrangement (`'explore'`, `'inspect-data'`, `'design-figure'`, or one of the host's), or `{ panels: [{ key, dock }] }`. Default: no panels.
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
      return documents ? this.#startDocuments(documents, given) : undefined;
    });
    // A start-up that fails is told by the notice; a host that does not await `ready` is not left with an
    // unhandled rejection.
    this.#ready.catch(() => {});
    // The events of the workspace that a host hears in one place.
    this.#workspace.addEventListener('helios-ui-ready', (event) => {
      if (event.target === this.#workspace) this.dispatchEvent(new CustomEvent('helios-ui-ready', { detail: {} }));
    });
    for (const [name, value] of Object.entries(given.capabilities ?? {})) {
      if (typeof value === 'boolean') this.#workspace.capabilities.set(name, value);
    }
    this.#mount(given.container ?? null);
    // A created panel is told when it stands in another dock.
    const model = this.#workspace.arrangement;
    this.#stopModel = model.subscribe(() => {
      for (const record of [...this.#records.values()]) {
        const dock = model.dockOf(record.panelId) ?? null;
        if (dock === record.dock) continue;
        const before = record.dock;
        record.dock = dock;
        if (before !== null && dock !== null) record.onDockChange?.(record.facade);
      }
    });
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

  /** The element the workspace is mounted in, or `null` while it is not in the page. @returns {HTMLElement | null} */
  get container() { return this.#workspace.parentElement; }

  /** The name of the engine layer the workspace is mounted in. @returns {string} */
  get layerName() { return this.#layerName; }

  /** The registry of this interface. @returns {import('../core/registry.js').UIRegistry} */
  get registry() { return this.#registry; }

  /** The registered panels. @returns {import('../core/registry.js').RegistryCollection} */
  get panels() { return this.#registry.panels; }

  /**
   * The tools: `register({ id, group, label, icon, run })` adds a button to
   * every toolbar that shows the group.
   * @returns {import('../core/registry.js').RegistryCollection}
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

  /** The control classes by the type of a setting, and by name. @returns {import('../core/registry.js').RegistryCollection} */
  get controls() { return this.#registry.controls; }

  /** The component classes by role: `'dialog'`, `'window'`, `'notice'`, `'menu'`. Replace one to change what the interface creates. @returns {import('../core/registry.js').RegistryCollection} */
  get components() { return this.#registry.components; }

  /** The analysis methods. @returns {import('../core/registry.js').RegistryCollection} */
  get analysis() { return this.#registry.analysis; }

  /** The network generators. @returns {import('../core/registry.js').RegistryCollection} */
  get generators() { return this.#registry.generators; }

  /** The themes by name. @returns {import('../core/registry.js').RegistryCollection} */
  get themes() { return this.#registry.themes; }

  /** The texts of the interface by key: `set({ 'panel.close': 'Dismiss {name}' })` replaces some. @returns {import('../core/registry.js').RegistryCollection} */
  get strings() { return this.#registry.strings; }

  /** The icons by name. @returns {import('../core/registry.js').RegistryCollection} */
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
   * @returns {import('../core/registry.js').RegistryCollection}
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
    this.#workspace.arrange(arrangement);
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
   * that was not open closes the open panels that are not pinned. It opens
   * where it was last, else in `place`, else in the right dock.
   * @param {string} id - The id of a registered panel, or of a section that opens as a panel.
   * @param {{ tab?: string, pin?: boolean, place?: 'left' | 'right' | 'top' | 'bottom' | 'float', x?: number, y?: number, params?: object }} [options] - `params` says what to show inside the tab and is handed to the view: `ui.open('scene', { tab: 'camera', params: { focus: 'orbit-axis' } })`.
   * @returns {HTMLElement | undefined} The panel element.
   * @throws {Error} For an id no panel is registered with.
   * @example
   * ui.panels.register({ id: 'lab.notes', name: 'Notes', render: ({ body }) => body.append(notes) });
   * ui.open('lab.notes', { place: 'left', pin: true });
   */
  open(id, options) {
    this.#assertAlive();
    return this.#workspace.open(id, options);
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
    // A page that names no preset and creates its panels itself has panels alone, as in 0.12.
    if (this.#undecided) this.#settle(true);
    else if (this.#defaulted) {
      warnOnce('ui-preset:late-panel', `Helios UI: createPanel was called on an interface that has the "${DEFAULT_PRESET}" preset, because no preset was named and no panel was created in the task that constructed it. The panel opens in that workspace. Pass preset: "${LEGACY_PRESET}" to HeliosUI for panels alone, as in 0.12, or preset: "${DEFAULT_PRESET}" when the workspace is what is meant.`);
    }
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
    record.facade = new PanelFacade({ id, panel, body, host: this.#facadeHost(record), onDestroy: options.onDestroy ?? null });
    this.#records.set(id, record);

    // Registering the panel opens it where a restored session had it. Otherwise it opens where the call says.
    const model = this.#workspace.arrangement;
    this.#registry.panels.register(spec);
    if (model.isOpen(panelId)) {
      model.setPinned(panelId, true);
    } else {
      const mode = typeof options.dock === 'string' && options.dock.trim() ? options.dock.trim() : 'free';
      const place = placeOf(mode);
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
    return this.#workspace.panel(record ? record.panelId : id);
  }

  /**
   * Removes the interface: its panels, its workspace element and its engine
   * layer. `onDestroy` of each panel is called.
   */
  destroy() {
    if (this.#destroyed) return;
    for (const record of [...this.#records.values()]) record.facade.destroy();
    this.#destroyed = true;
    this.#stopDocuments?.();
    this.#stopDocuments = null;
    this.#documents?.destroy();
    this.#documents = null;
    this.#undecided = null;
    this.#stopModel?.();
    this.#stopModel = null;
    if (this.#layered) this.helios?.layers?.removeLayer?.(this.#layerName);
    this.#workspace.unscope();
    this.#workspace.remove();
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
      if (!notice.contains(event.target)) touched = true;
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
    this.#allowed = listed === false ? [] : Array.isArray(listed) ? listed.map((id) => registryId(id)) : null;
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
      defaultArrangement: given.arrangement ?? preset.arrangement ?? null,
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

  // Whether the option `panels` lists a panel, or the panel of a section. A panel the host created is its own.
  #allows(id) {
    if (this.#recordOf(id)) return true;
    const allowed = this.#allowed;
    if (!allowed || allowed.includes(id)) return true;
    const owner = resolvePanel(this.#registry.panels, id)?.spec?.id;
    return Boolean(owner) && allowed.includes(owner);
  }

  #mount(container) {
    if (container) {
      container.append(this.#workspace);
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
    layers.addLayer(this.#layerName, this.#workspace);
    this.#layered = true;
  }

  #readDeprecatedOptions(given) {
    const note = (name, instead) => deprecate(name, instead, { mode: this.constructor.deprecations });
    if (Object.hasOwn(given, 'allowDrag')) note('The option allowDrag of HeliosUI', 'arrangeable');
    for (const name of Object.keys(given)) {
      if (APPLIED.includes(name) || name === 'allowDrag') continue;
      if (SAME_AS_DEFAULT[name]?.(given[name])) continue;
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

  // What the 0.12 panel object asks: all of it goes through the arrangement.
  #facadeHost(record) {
    const { panelId } = record;
    const model = () => this.#workspace.arrangement;
    // A panel that an arrangement closed is shown again before it is placed.
    const shown = () => {
      if (!model().isOpen(panelId)) model().open(panelId, { pin: true });
    };
    // Where the panel is in the workspace: its window, or its place in a dock. A panel that is not shown is at the corner.
    const placeOfPanel = () => {
      const panel = record.panel;
      const frame = panel.parentElement instanceof HeliosWindow ? panel.parentElement : panel;
      if (!frame.isConnected) return { x: 0, y: 0 };
      const origin = this.#workspace.getBoundingClientRect();
      const box = frame.getBoundingClientRect();
      return { x: Math.round(box.left - origin.left), y: Math.round(box.top - origin.top) };
    };
    return {
      dock: () => {
        const dock = model().dockOf(panelId);
        return dock === 'left' || dock === 'right' || dock === 'top' || dock === 'bottom' ? dock : 'free';
      },
      position: () => placeOfPanel(),
      lastFreePosition: () => {
        const state = model().panel(panelId);
        return Number.isFinite(state?.x) && Number.isFinite(state?.y) ? { x: state.x, y: state.y } : placeOfPanel();
      },
      minWidth: () => record.minWidth,
      draggable: () => this.#arrangeable && record.panel.arrangeable,
      moveTo: (x, y) => {
        shown();
        model().move(panelId, 'float', { x, y });
      },
      resizeTo: (width) => {
        const dock = model().dockOf(panelId);
        const wanted = Math.max(record.minWidth, width);
        if (dock === 'float') model().resizeWindow(panelId, { width: wanted });
        else if (dock === 'left' || dock === 'right') model().resizeSide(dock, wanted);
      },
      setDock: (mode) => {
        shown();
        model().move(panelId, placeOf(mode));
      },
      destroy: () => {
        if (this.#records.get(record.id) !== record) return;
        this.#records.delete(record.id);
        // The arrangement forgets the panel, the page loses its element, and the id is free again.
        model().forget(panelId);
        record.panel.remove();
        this.#registry.panels.unregister(panelId);
      },
      note: (name, instead, options = {}) => deprecate(name, instead, { ...options, mode: this.constructor.deprecations }),
    };
  }
}
