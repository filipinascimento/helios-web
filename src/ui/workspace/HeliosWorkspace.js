/**
 * `<helios-workspace>`: the root element of the interface.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 2, and
 * docs/ui/spec/07_docks_and_arrangement.md, section 1.
 */
import { HeliosElement, createElement } from '../core/HeliosElement.js';
import { DEFAULT_ZOOM_FACTOR } from '../components/bars/builtinTools.js';
import { HeliosCanvasToolbar } from '../components/bars/HeliosCanvasToolbar.js';
import { HeliosNavigationRail } from '../components/bars/HeliosNavigationRail.js';
import { HeliosButton } from '../components/controls/HeliosButton.js';
import { HeliosToolbar } from '../components/bars/HeliosToolbar.js';
import { arrangePanel } from '../components/docks/arrangePanel.js';
import { arrangeWorkspace } from '../components/docks/arrangeWorkspace.js';
import { ArrangementModel, PANEL_TAB_ALIASES } from '../components/docks/ArrangementModel.js';
import { resolveArrangement } from '../components/docks/arrangements.js';
import { storeArrangement } from '../components/docks/arrangementStorage.js';
import { HeliosDock } from '../components/docks/HeliosDock.js';
import { HeliosDockResizer } from '../components/docks/HeliosDockResizer.js';
import { HeliosDockRow } from '../components/docks/HeliosDockRow.js';
import { HeliosRowEnds } from '../components/docks/HeliosRowEnds.js';
import { normalizeInsets, sameInsets, watchInsets } from '../components/docks/insets.js';
import { PanelPresenter } from '../components/docks/PanelPresenter.js';
import { HeliosDialog } from '../components/windows/HeliosDialog.js';
import { HeliosSheet } from '../components/windows/HeliosSheet.js';
import { Capabilities } from '../core/capabilities.js';
import { CommandCollection } from '../core/commands.js';
import { contextOf, provide, unprovide } from '../core/context.js';
import { warnOnce } from '../core/dev.js';
import { activeElementOf } from '../core/focus.js';
import { HeliosScope } from '../core/HeliosScope.js';
import { mountParentOf } from '../core/isolation.js';
import { observeLayoutMode } from '../core/layoutMode.js';
import { resolvePanel } from '../core/panelSpec.js';
import { setInternal } from '../core/properties.js';
import { ScopeContexts } from '../core/scopeContexts.js';
import { Shortcuts } from '../core/shortcuts.js';
import { resolveString } from '../core/strings.js';
import { SurfaceManager } from '../theme/surface.js';
import { workspaceCommands } from './commands.js';
import { workspaceStyles } from './HeliosWorkspace.styles.js';
import { HeliosDocumentSwitch } from './documents/HeliosDocumentSwitch.js';

const SURFACE_KEY = 'ui.surface';
// The colour of the canvas: what the cover of an empty workspace follows.
const BACKGROUND_KEY = 'behaviors.appearance.background';
// The panel that stays usable without a network, and its tab: the overview of the workspace.
const HOME_PANEL = 'workspace';
const HOME_TAB = 'contents';

/**
 * The root of an interface: it fills the element it is mounted in, lies over
 * it, and is the scope of everything inside. It provides the Helios
 * instance, the settings store, the registry, the strings, the theme, the
 * overlay layer its windows, menus, tooltips and notices are shown in, and
 * the layout mode, which follows its own size and not the size of the page.
 *
 * It is also the frame the panels are shown in: a dock at each side of the
 * graph, a row above and one below, the dividers that resize them, and, in
 * the phone layout, a sheet. Which panel is where is kept in `arrangement`,
 * an `ArrangementModel`; `open(id)` and `close(id)` change it, and the page
 * follows. With a settings store, the arrangement is kept in the key
 * `ui.arrangement`, so sessions carry it. With `preset="none"` the
 * workspace has no frame, and a panel that is opened floats in a window.
 *
 * `HeliosUI` creates one. A page can also write one itself, in an element
 * that is positioned and has a size.
 *
 * @public
 * @fires helios-layout-change - `{ layout, previous }` when the layout mode or the size of the workspace changed
 * @fires helios-ui-ready - Once, when the workspace has built its parts and shown its arrangement. It has the attribute `data-ready` from then on.
 * @fires helios-empty-change - `{ empty }` when the document that is shown gains its first network, or a document without one is shown. The workspace has the attribute `data-empty` while it is.
 * @example
 * <div style="position: relative; height: 480px">
 *   <helios-workspace theme="light"></helios-workspace>
 * </div>
 * <script type="module">
 *   const workspace = document.querySelector('helios-workspace');
 *   workspace.helios = helios;
 *   HeliosWindow.open(workspace, notes, { heading: 'Notes' });
 * </script>
 */
// What the option `toolbar` may set on the canvas toolbar, and what each is without it.
const TOOLBAR_OPTIONS = Object.freeze({
  corner: null,
  chip: false,
  zoomFactor: DEFAULT_ZOOM_FACTOR,
  reserveLegendSpace: true,
  rowTools: null,
  columnTools: null,
  label: '',
});

// What the `rail` option of a workspace sets on its navigation rail, and the value of each without it.
const RAIL_OPTIONS = Object.freeze({
  brand: null,
  panelFilter: null,
  actions: null,
  showStatus: true,
  label: '',
});

// What `mountTools` may set on the toolbar it creates.
const MOUNTED_TOOLBAR_OPTIONS = Object.freeze(['orientation', 'label', 'overflow', 'size', 'material', 'reverse', 'options']);

export class HeliosWorkspace extends HeliosElement {
  static tag = 'helios-workspace';

  static styles = [workspaceStyles];

  static properties = {
    /** The Helios instance. Provides `helios`, and `settings` over `helios.states`. */
    helios: { type: Object, attribute: false, default: null },
    /** A settings store, for use without Helios. Wins over the store made from `helios`. */
    settings: { type: Object, attribute: false, default: null },
    /** The registry of the workspace: its panels, tools, commands, themes, strings and icons. */
    registry: { type: Object, attribute: false, default: null },
    /** String keys to override: `{ 'panel.close': 'Dismiss {name}' }`. */
    strings: { type: Object, attribute: false, default: null },
    /** A theme name, or `'auto'`, which follows the system. */
    theme: { type: String, default: 'auto' },
    /** `'auto'` takes the layout mode from the size of the workspace; `'desktop'` and `'phone'` force one. */
    layoutMode: { type: String, attribute: 'layout-mode', default: 'auto', values: ['auto', 'desktop', 'phone'] },
    /** The preset the workspace was started with. `'none'`: no docks, rows, dividers or sheet. Read once, when the workspace is built. */
    preset: { type: String, default: '' },
    /** `false`: the user cannot move or resize panels: no divider, no row grip, and windows that stay where they are. */
    arrangeable: { type: Boolean, default: true },
    /**
     * A function `(id) => element` that gives the panel element for an id
     * when the panel opens, for a shell that makes some panel elements itself
     * and keeps them. Nothing returned: the workspace makes the element.
     * Read once, when the workspace enters the page.
     */
    panelFactory: { type: Object, attribute: false, default: null },
    /**
     * The arrangement of a workspace that has none yet, and what "Reset
     * arrangement" returns to: the id of a registered arrangement, or an
     * arrangement (`{ panels: [{ key, dock }] }`). `null`: no panels. One
     * that is given in the task the workspace enters the page in is applied
     * as if it had been there before.
     */
    defaultArrangement: { type: Object, attribute: false, default: null },
    /**
     * Where the shortcuts of commands are heard: `'element'` (keys pressed
     * inside the workspace), `'host'` (inside the element the workspace is
     * mounted in, which holds the canvas when the workspace is a layer of the
     * instance), `'document'` (anywhere in the page) or `'none'`.
     */
    shortcutTarget: { type: String, attribute: 'shortcut-target', default: 'element', values: ['element', 'host', 'document', 'none'] },
    /**
     * The canvas toolbar: `false` for none, or what it is given: `corner`
     * (a `CanvasToolbarCorner`, or `false`), `chip`, `zoomFactor`,
     * `reserveLegendSpace`, `rowTools`, `columnTools` and `label`. A
     * workspace without a frame (`preset="none"`) has no canvas toolbar.
     */
    toolbar: { type: Object, attribute: false, default: null },
    /**
     * The navigation rail: `true`, or what it is given: `brand`
     * (`{ icon, label }`, or `false`), `panelFilter`, `actions`, `showStatus`
     * and `label`. `false` or nothing: no rail. It is a column at the start
     * edge, and a strip along the bottom in the phone layout. A workspace
     * without a frame (`preset="none"`) has no rail.
     */
    rail: { type: Object, attribute: false, default: null },
    /**
     * Which panels are listed in the rail and may open: `null` for every
     * registered panel, `false` for none, a list of panel ids, or a function
     * `(id) => boolean`. A section may open when its panel may.
     */
    allowedPanels: { type: Object, attribute: false, default: null },
    /**
     * The file hooks of the host: `{ open({ accept, purpose }), save(blob,
     * name, { purpose }) }`. With `open` the workspace never creates a file
     * input, with `save` never a download link. `null`: the browser's file
     * chooser and its downloads.
     */
    files: { type: Object, attribute: false, default: null },
    /**
     * The documents of the workspace: a `DocumentController`, which names the
     * document that is shown, says whether it is saved, and saves it. The
     * status of the rail, the commands `workspace.save` and `network.open`,
     * and the views read it from the context `documents`. `null`: the
     * workspace shows one network and keeps no documents.
     */
    documents: { type: Object, attribute: false, default: null },
    /**
     * Whether setting marks are drawn. `false`: no `helios-setting-mark` in
     * the workspace is drawn or follows the store; the workspace provides the
     * context `marks` as `false`, which every mark below it reads. It is what
     * the deprecated 0.12 option `persistenceIndicators: false` becomes.
     * Marks in a panel the host mounted outside the workspace are not
     * covered.
     */
    marks: { type: Boolean, default: true },
    /**
     * The label track of every setting row in the workspace: a CSS track
     * (`'160px'`, `'minmax(100px, 1fr)'`) written as the custom property
     * `--helios-ui-label-col` on the workspace element. A plain number, or a
     * string of digits, is a width in pixels. `null`: the property is
     * removed and rows use the theme's track. It is what the deprecated 0.12
     * option `labelColumn` becomes.
     */
    labelColumn: {
      type: String,
      attribute: 'label-column',
      default: null,
      convert: (value) => (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()) ? `${value.trim()}px` : value),
    },
  };

  #contexts = new ScopeContexts(this, { detached: false, themeKey: true });
  #layout = null;
  #themeWatched = null;
  #stopTheme = null;
  #stopThemeAttribute = null;   // keeps `data-theme` on the theme in effect
  #model = null;
  #frame = null;
  #presenter = null;
  #scopes = new Map();          // an element of the host's layout → the scope the panels mounted in it stand in
  #insetsWatch = null;
  #insets = normalizeInsets(null);
  #extraInsets = null;
  #insetsTold = null;           // the instance the insets were given to last
  #binding = null;
  #boundStore = null;
  #bindingStarts = false;      // while the store is read for the first time
  #surface = null;
  #started = false;             // whether the default arrangement was applied to a workspace without a store
  #defaultOwed = false;         // the workspace started without a default arrangement: one given before its first update is applied then
  #panelsWatched = null;
  #stopPanels = null;
  #capabilities = null;
  #shortcuts = null;
  #shortcutsOf = null;          // the commands the shortcuts were made for
  #stopErrors = null;
  #heard = null;                // what the keys are heard on
  #stopKeys = null;
  #commands = null;             // the commands of this workspace, over those of its registry
  #builtinCommands = new Map(); // id → the built-in command as this workspace registered it
  #commandStrings = null;       // the strings the names of the built-in commands were read from
  #commandsOf = null;           // the instance whose events say that a command may be enabled or not
  #stopCommands = [];
  #commandsStale = false;
  #toolbar = null;              // the canvas toolbar
  #toolbarSizes = null;         // tells the insets that the column of the toolbar is another width
  #engineTools = null;          // the instance whose own canvas toolbar gave way to this one, and how to give it back
  #mountedTools = new Set();    // the toolbars `mountTools` placed in the host's own layout
  #hostScopes = new Map();      // an element of the host's → the scope `scope()` wrapped its content in
  #rail = null;                 // the navigation rail
  #documentSwitch = null;       // the workspace switch at the top of the rail, while there are documents
  #readyTold = false;           // whether `helios-ui-ready` was dispatched
  #empty = false;               // whether the document that is shown has no network
  #emptyOf = null;              // the documents whose changes say so
  #stopEmpty = null;
  #cover = null;                // what hides the graph of the document before, while empty
  #welcome = null;              // "Add a network", in the canvas area
  #coverColor = null;           // ends following the background of the instance
  #railPlace = null;            // the part of the frame the rail stands in
  #surfaceNamed = null;         // the canvas of the instance the workspace named, and what it wrote on it

  render() {
    // The 0.12 root class, kept for host style sheets and readers until 1.0 (14, section 10).
    this.classList.add('helios-ui');
    if (this.preset === 'none') return;
    const area = this.el('div', { class: 'helios-workspace__canvas-area' });
    const docks = {
      left: this.el(HeliosDock, { side: 'left', id: this.uid('dock-left') }),
      right: this.el(HeliosDock, { side: 'right', id: this.uid('dock-right') }),
      top: this.el(HeliosDockRow, { side: 'top', id: this.uid('dock-top') }),
      bottom: this.el(HeliosDockRow, { side: 'bottom', id: this.uid('dock-bottom') }),
    };
    const sides = { left: docks.left, right: docks.right };
    const ends = {
      top: this.el(HeliosRowEnds, { row: 'top', docks: sides }),
      bottom: this.el(HeliosRowEnds, { row: 'bottom', docks: sides }),
    };
    // The dividers lie in a layer of their own: a panel moves between docks without a divider being built again.
    const resizers = this.el('div', { class: 'helios-workspace__resizers' },
      ...['left', 'right', 'top', 'bottom'].map((side) => this.el(HeliosDockResizer, { side, target: docks[side] })));
    const sheet = this.el(HeliosSheet);
    this.#frame = { area, docks, ends, resizers, sheet };
    this.append(area, docks.left, docks.right, docks.top, docks.bottom, ends.top, ends.bottom, resizers, sheet);
  }

  connected() {
    this.#sync();
    this.#layout = observeLayoutMode(this, {
      force: this.#forced(),
      onChange: (state, previous) => {
        provide(this, 'layout', state);
        this.#applyLayout(state);
        // Not for the first measurement: nothing changed yet.
        if (previous) this.emit('helios-layout-change', { layout: state, previous });
      },
    });
    const model = this.arrangement;
    provide(this, 'arrangement', model);
    this.#presenter = new PanelPresenter({
      host: this,
      model,
      docks: this.#frame?.docks ?? null,
      ends: this.#frame?.ends ?? null,
      sheet: this.#frame?.sheet ?? null,
      area: this.#frame?.area ?? null,
      create: typeof this.panelFactory === 'function' ? (id) => this.panelFactory(id) : null,
      arrangeable: this.arrangeable,
      // A panel that had keyboard focus closed: focus goes back to its button in the rail.
      focusLost: (key) => {
        const button = this.navigationRail?.panelButton(key) ?? null;
        if (!button?.isConnected || button.disabled) return false;
        button.focus();
        return activeElementOf(this) === button;
      },
    });
    this.#applyLayout(this.#layout.state);
    this.#bindStore();
    // Without a store nothing says that the workspace has no arrangement yet: the default is applied once.
    if (!this.#binding && !this.#started) this.#applyDefault(true);
    this.#started = true;
    this.#watchInsets();
    // Ready when the parts are built and the arrangement is shown: after the first update.
    this.updateComplete.then(() => {
      if (!this.isConnected) return;
      this.toggleAttribute('data-ready', true);
      if (this.#readyTold) return;
      this.#readyTold = true;
      this.emit('helios-ui-ready', {});
    });
    this.listen(this, 'helios-arrange-request', (event) => {
      const id = event.detail?.panelId;
      // Of a panel in the frame: a panel a host placed is arranged by the host.
      if (typeof id === 'string' && id && this.#presenter?.panel(id) === event.target) this.openArrangeDialog(id);
    });
  }

  // The network is drawn in the canvas of the instance, which assistive technology is given as an image without a
  // name. The workspace hosts that canvas, so it names it: an image, "Network view". It changes nothing of what
  // the engine draws or hears. A role or a name that is on the canvas already (the host's, the engine's) stays,
  // and what the workspace wrote leaves when the workspace leaves the page or shows another instance.
  #nameSurface() {
    const canvas = this.isConnected ? this.helios?.layers?.canvas ?? null : null;
    const named = this.#surfaceNamed;
    if (named && named.canvas !== canvas) {
      if (named.role && named.canvas.getAttribute('role') === 'img') named.canvas.removeAttribute('role');
      if (named.label !== null && named.canvas.getAttribute('aria-label') === named.label) named.canvas.removeAttribute('aria-label');
      this.#surfaceNamed = null;
    }
    if (typeof canvas?.setAttribute !== 'function') return;
    // The strings the workspace provides, with what the host overrode.
    const label = resolveString(contextOf(this, 'strings'), 'workspace.canvas');
    const mine = this.#surfaceNamed;
    if (!mine) {
      const role = !canvas.hasAttribute('role');
      const free = !canvas.hasAttribute('aria-label') && !canvas.hasAttribute('aria-labelledby');
      if (role) canvas.setAttribute('role', 'img');
      if (free) canvas.setAttribute('aria-label', label);
      this.#surfaceNamed = { canvas, role, label: free ? label : null };
      return;
    }
    // The strings changed: the name the workspace wrote is written again, unless someone else wrote another since.
    if (mine.label !== null && mine.label !== label && canvas.getAttribute('aria-label') === mine.label) {
      canvas.setAttribute('aria-label', label);
      mine.label = label;
    }
  }

  // The engine is told which part of its canvas the frame leaves free: after a size changed, once per frame.
  #watchInsets() {
    const frame = this.#frame;
    if (!frame) {
      // Without a frame the workspace covers nothing itself: only what the host says it covers.
      this.#reportInsets(normalizeInsets(this.#extraInsets));
      return;
    }
    this.#insetsWatch = watchInsets({
      area: frame.area,
      docks: frame.docks,
      // The graph is drawn in the canvas of the instance; without one, behind the workspace.
      surface: () => this.helios?.layers?.canvas ?? this,
      read: () => ({
        extra: this.#extraInsets,
        // Legends and labels keep clear of the column of the canvas toolbar.
        tools: this.#toolbar?.reservedWidth ?? 0,
        // On a phone the graph does not fit itself to a sheet that covers most of it.
        bottomLimit: this.#layout?.state?.mode === 'phone' && !frame.sheet.beside ? frame.sheet.halfLimit : null,
      }),
      report: (insets) => this.#reportInsets(insets),
    });
    this.#insetsWatch.measure();
  }

  #reportInsets(insets) {
    const helios = this.helios;
    const changed = !sameInsets(insets, this.#insets);
    this.#insets = insets;
    // An instance that was given later is told what the others before it were told.
    if ((changed || helios !== this.#insetsTold) && typeof helios?.overlayInsets === 'function') {
      helios.overlayInsets({ ...insets });
    }
    this.#insetsTold = helios;
    if (changed) this.emit('helios-insets-change', { insets: { ...insets } });
  }

  // What the frame does in a layout: panels in the sheet on a phone, the sheet beside the graph on a shallow landscape one.
  #applyLayout(state) {
    const sheet = this.#frame?.sheet;
    if (sheet) sheet.beside = Boolean(state?.landscape);
    this.#presenter?.setLayout(state?.mode ?? 'desktop');
    // On a phone the rail is a strip along the bottom.
    if (this.#rail) this.#rail.orientation = state?.mode === 'phone' ? 'horizontal' : 'vertical';
  }

  disconnected() {
    this.removeAttribute('data-ready');
    this.#binding?.flush();
    this.#binding?.release();
    this.#binding = null;
    this.#boundStore = null;
    this.#insetsWatch?.stop();
    this.#insetsWatch = null;
    this.#toolbarSizes?.disconnect();
    this.#toolbarSizes = null;
    this.#holdEngineTools();
    // The interface leaves: the engine has its whole canvas again.
    this.#reportInsets(normalizeInsets(null));
    this.#insetsTold = null;
    this.#presenter?.destroy();
    this.#presenter = null;
    this.#dropEmptyScopes();
    this.#stopPanels?.();
    this.#stopPanels = null;
    this.#panelsWatched = null;
    unprovide(this, 'arrangement');
    this.#layout?.destroy();
    this.#layout = null;
    unprovide(this, 'layout');
    this.#stopTheme?.();
    this.#stopTheme = null;
    this.#stopThemeAttribute?.();
    this.#stopThemeAttribute = null;
    this.removeAttribute('data-theme');
    this.#themeWatched = null;
    this.#surface?.attachTheme(null);
    this.#surface?.attachSettings(null);
    this.#stopKeys?.();
    this.#stopKeys = null;
    this.#heard = null;
    this.#shortcuts?.destroy();
    this.#shortcuts = null;
    this.#shortcutsOf = null;
    this.#stopErrors?.();
    this.#stopErrors = null;
    this.#releaseCommands();
    this.#stopEmpty?.();
    this.#stopEmpty = null;
    this.#emptyOf = null;
    this.#coverColor?.();
    this.#coverColor = null;
    // The capabilities stay, with what the host set; they follow no instance while the workspace is away.
    if (this.#capabilities) this.#capabilities.helios = null;
    // The name the workspace gave the canvas leaves with it: before the strings do.
    this.#nameSurface();
    this.#contexts.release();
  }

  update(changed) {
    this.#sync();
    this.#syncToolbar();
    this.#syncRail();
    this.#syncEmpty();
    this.#nameSurface();
    if (this.#defaultOwed) {
      this.#defaultOwed = false;
      this.#applyDefault(true);
    }
    if (changed.has('layoutMode')) this.#layout?.setForced(this.#forced());
    // The deprecated options of 0.12: marks that are not drawn, and a label track for every row.
    if (changed.has('marks')) {
      if (this.marks === false) provide(this, 'marks', false);
      else unprovide(this, 'marks');
    }
    if (changed.has('labelColumn')) {
      if (this.labelColumn) this.style.setProperty('--helios-ui-label-col', this.labelColumn);
      else this.style.removeProperty('--helios-ui-label-col');
    }
    // Panels that waited because they might not open here.
    if (changed.has('allowedPanels') && changed.get('allowedPanels') !== undefined) this.arrangement.adoptPending();
    const frozen = !this.arrangeable;
    if (this.#presenter) this.#presenter.arrangeable = !frozen;
    const frame = this.#frame;
    if (frame) {
      for (const resizer of frame.resizers.children) resizer.disabled = frozen;
      for (const ends of Object.values(frame.ends)) ends.disabled = frozen;
    }
    // Another instance is told the insets the one before it had.
    if (changed.has('helios') && this.isConnected) {
      if (this.#insetsWatch) this.#insetsWatch.refresh();
      this.#reportInsets(this.#insets);
    }
  }

  contextChanged(key) {
    if (key === 'registry') this.#sync();
  }

  /**
   * The layout the workspace is in: `{ mode, narrow, landscape, touch, width, height }`.
   * Also written as `data-layout`, `data-narrow`, `data-landscape` and `data-touch`.
   * `null` while the workspace is not in the page.
   * @type {import('../core/layoutMode.js').LayoutState | null}
   */
  get layout() {
    return this.#layout?.state ?? null;
  }

  /** The theme manager of the workspace. `null` while it is not in the page. @returns {import('../theme/Theme.js').ThemeManager | null} */
  get themeManager() {
    return this.#contexts.themeManager;
  }

  /** The overlay layer of the workspace. `null` while it is not in the page. @returns {import('../core/overlay.js').OverlayLayer | null} */
  get overlay() {
    return this.#contexts.overlay;
  }

  /** The settings store the workspace provides: the one it was given, else the one over `helios.states`, else `null`. @returns {object | null} */
  get store() {
    return this.#contexts.settings;
  }

  /**
   * What the Helios instance and the host make possible: `has('editing')`,
   * `allows(['storage', 'sessions'])`, `set('files', false)`, `subscribe`.
   * A panel, a tool or a command whose `requires` names a missing capability
   * is not shown. It lives as long as the workspace.
   * @returns {Capabilities}
   */
  get capabilities() {
    this.#capabilities ??= new Capabilities();
    return this.#capabilities;
  }

  /**
   * The shortcuts of the workspace's commands: `list()` gives every binding,
   * `faceOf(id)` the shortcut of a command as the user reads it. `null`
   * while the workspace is not in the page.
   * @returns {Shortcuts | null}
   */
  get shortcuts() {
    return this.#shortcuts;
  }

  /**
   * Which panels are open and where: the model the docks, the rows, the
   * windows and the sheet are drawn from. It lives as long as the workspace.
   * @returns {ArrangementModel}
   */
  get arrangement() {
    if (!this.#model) {
      this.#model = new ArrangementModel({ framed: this.preset !== 'none' });
      // A panel that may not open here waits in the arrangement, as one that is not registered does.
      this.#model.allows = (id) => this.allows(id);
    }
    return this.#model;
  }

  /**
   * The room the interface covers at each edge of the canvas, in pixels, as
   * the engine was told last: `{ top, right, bottom, left }`. The event
   * `helios-insets-change` (`{ insets }`) reports a change.
   * @returns {import('../components/docks/insets.js').Insets}
   */
  get insets() {
    return { ...this.#insets };
  }

  /**
   * Adds room that elements of the host's own cover, to each edge of what the
   * workspace measures itself. `null`, or no argument, takes it away.
   * @param {Partial<import('../components/docks/insets.js').Insets> | null} [insets]
   * @example
   * workspace.setExtraInsets({ left: 200 });   // a sidebar of the page lies over the left of the canvas
   */
  setExtraInsets(insets = null) {
    this.#extraInsets = insets ? normalizeInsets(insets) : null;
    if (this.#insetsWatch) this.#insetsWatch.measure();
    else if (this.isConnected) this.#reportInsets(normalizeInsets(this.#extraInsets));
  }

  /**
   * The material of the surfaces over the canvas: glass, with the canvas
   * blurred behind it, or solid. `set('glass' | 'solid' | 'auto')` chooses,
   * `configure({ blur, opacity })` tunes the glass, `resolved` is the material
   * in effect. The choice is the settings key `ui.surface`.
   * @returns {SurfaceManager}
   */
  get surface() {
    this.#surface ??= new SurfaceManager({ element: this });
    return this.#surface;
  }

  /**
   * The commands of this workspace: the built-in ones (`BUILTIN_COMMANDS`),
   * which act on this workspace and its instance, and the ones a host
   * registers here, over the commands of the registry. The tools, the buttons
   * and the shortcuts of the workspace run them.
   * @returns {import('../core/commands.js').CommandCollection}
   * @example
   * workspace.commands.register({ id: 'lab.snapshot', label: 'Save a snapshot', shortcut: 'Mod+Shift+S', run: () => saveSnapshot() });
   * workspace.commands.unregister('panel.next');   // F6 is the browser's again
   * await workspace.commands.run('view.fit');
   */
  get commands() {
    if (!this.#commands) {
      this.#commands = new CommandCollection({ parent: this.#registry()?.commands ?? null });
      this.#nameCommands();
    }
    return this.#commands;
  }

  /**
   * Moves keyboard focus to the next open panel, in the order of the
   * arrangement (the left dock, the right, the top row, the bottom row, the
   * windows, then the panels the host placed), and wraps. The command
   * `panel.next` (F6) and `panel.previous` (Shift+F6) call it.
   * @param {1 | -1} [step=1] - `-1` for the previous panel.
   * @returns {boolean} Whether a panel took the focus.
   */
  focusNextPanel(step = 1) {
    const presenter = this.#presenter;
    if (!presenter) return false;
    const model = this.arrangement;
    const keys = model.openKeys().filter((key) => presenter.panel(key));
    if (!keys.length) return false;
    const direction = step < 0 ? -1 : 1;
    const active = activeElementOf(this);
    const current = keys.findIndex((key) => presenter.panel(key).contains(active));
    // From outside the panels: the first one, or the last one going back.
    const from = current >= 0 ? current : (direction > 0 ? -1 : keys.length);
    for (let offset = 1; offset <= keys.length; offset += 1) {
      const key = keys[(((from + direction * offset) % keys.length) + keys.length) % keys.length];
      // On a phone the sheet shows the focused panel; a window comes to the front.
      model.setFocus(key);
      if (presenter.panel(key)?.focusPanel()) return true;
    }
    return false;
  }

  /**
   * Shows a set of panels in their places in one step. Every shown panel
   * closes and keeps what it remembers; the panels named open, pinned when
   * there is more than one. `arrangement.undo()` returns to what was there.
   * @param {string | import('../components/docks/ArrangementModel.js').ArrangementSpec} arrangement - The id of a registered arrangement, or an arrangement: `{ panels: [{ key, dock, tab?, width? }] }`.
   * @returns {true}
   * @throws {RangeError} For an id that is not registered.
   * @example
   * workspace.arrange('inspect-data');
   * workspace.arrange({ panels: [{ key: 'data', dock: 'bottom' }, { key: 'inspect', dock: 'right' }] });
   */
  arrange(arrangement) {
    return this.arrangement.apply(resolveArrangement(this.#registry(), arrangement));
  }

  /**
   * Returns to the default arrangement, with the default positions and
   * widths: `defaultArrangement`, or no panels. `arrangement.undo()` returns
   * to what was there.
   * @returns {true}
   */
  resetArrangement() {
    return this.arrangement.apply(this.#defaultSpec() ?? { panels: [] }, { forget: true });
  }

  /**
   * Opens the arrange dialog: of a panel, with its places, its size and its
   * order; or, without an id, of the workspace, with the named arrangements.
   * @param {string} [panelId] - The id of an open panel.
   * @returns {import('../components/windows/HeliosDialog.js').HeliosDialog | null} The dialog. `null` for a panel that is not open, and while the workspace is not in the page.
   */
  openArrangeDialog(panelId) {
    if (!this.#presenter) return null;
    const dialogClass = this.#registry()?.components?.get('dialog') ?? HeliosDialog;
    if (panelId === undefined) {
      return arrangeWorkspace({
        scope: this,
        model: this.arrangement,
        registry: this.#registry(),
        surface: this.surface,
        reset: () => this.resetArrangement(),
        dialogClass,
      });
    }
    return arrangePanel({
      scope: this,
      presenter: this.#presenter,
      key: panelId,
      docks: this.#frame?.docks ?? null,
      // Without a frame every panel floats.
      places: this.#frame ? null : ['float'],
      dialogClass,
    });
  }

  /** The parts of the frame: `{ area, docks: { left, right, top, bottom }, ends: { top, bottom }, resizers, sheet }`, or `null` for a workspace without a frame. @returns {object | null} */
  get frame() {
    this.prepare();
    return this.#frame;
  }

  /**
   * Opens a panel, or shows another tab of an open one. A panel that was not
   * open closes the open panels that are not pinned, unless `keep` is true;
   * it opens where it was last, else in `place`, else in the right dock, and
   * becomes the focused panel. A panel that is open stays where it is and is
   * brought into view.
   *
   * `keep` and `highlight` are for a link: a control inside one panel that
   * leads to another. The panel the link is in stays open, and the target is
   * marked for a moment where it stands, so that the eye finds it.
   * @param {string} id - The id of a registered panel, or of a section that opens as a panel.
   * @param {{ tab?: string, pin?: boolean, place?: 'left' | 'right' | 'top' | 'bottom' | 'float', x?: number, y?: number, params?: object, keep?: boolean, highlight?: boolean }} [options] - `keep`: the open panels stay open. `highlight`: the panel is marked for a moment (`HeliosPanel.flash()`). `params` says what to show inside the tab and is handed to the view: `{ focus: 'orbit-axis' }` for the camera. A view ignores what it does not know.
   * @returns {import('../components/surfaces/HeliosPanel.js').HeliosPanel | undefined} The panel element, while the workspace is in the page.
   */
  open(id, { tab, pin, place, x, y, params, keep = false, highlight = false } = {}) {
    // A document without a network has nothing for a panel that needs one: the overview opens in its place.
    if (this.#empty && this.#needsNetwork(id) && id !== HOME_PANEL && this.#registry()?.panels?.has(HOME_PANEL) && this.allows(HOME_PANEL)) {
      return this.open(HOME_PANEL, { tab: HOME_TAB });
    }
    if (tab === undefined && Object.hasOwn(PANEL_TAB_ALIASES, id) && this.arrangement.resolveKey(id) !== id) tab = PANEL_TAB_ALIASES[id];
    if (!this.allows(id)) {
      warnOnce(`workspace-panel:${id}`, `Helios UI: the panel "${id}" is not among the panels of this interface (the option "panels"), and was not opened.`);
      return undefined;
    }
    // A panel that was open already and has nothing new to show is still brought into view.
    if (!this.arrangement.open(id, { tab, pin, dock: place, x, y, keepOthers: keep === true })) this.#presenter?.reveal(id);
    const panel = this.panel(id);
    if (panel && params !== undefined) panel.params = params ?? null;
    if (panel && highlight === true) panel.flash();
    return panel;
  }

  /**
   * Closes a panel. What it remembers (its place, its tab, its width) is kept for the next time.
   * @param {string} id
   * @returns {boolean} Whether a panel was open.
   */
  close(id) {
    return this.arrangement.close(id);
  }

  /**
   * Opens a closed panel and closes an open one.
   * @param {string} id
   * @param {object} [options] - As for `open`.
   * @returns {boolean} Whether the panel is open now.
   */
  toggle(id, options) {
    if (this.arrangement.isOpen(id)) {
      this.arrangement.close(id);
      return false;
    }
    this.open(id, options);
    return true;
  }

  /** Whether a panel is open. @param {string} id @returns {boolean} */
  isOpen(id) {
    return this.arrangement.isOpen(id);
  }

  /**
   * Whether a panel may open here and is listed in the rail: what
   * `allowedPanels` says. A section may open when its panel may.
   * @param {string} id - The id of a panel, or of a section that opens as a panel.
   * @returns {boolean}
   */
  allows(id) {
    const allowed = this.allowedPanels;
    if (allowed === null || allowed === undefined || allowed === true) return true;
    if (allowed === false) return false;
    if (typeof allowed === 'function') return allowed(id) !== false;
    if (!Array.isArray(allowed) || allowed.includes(id)) return true;
    const owner = resolvePanel(this.#registry()?.panels ?? null, id)?.spec?.id;
    return Boolean(owner) && allowed.includes(owner);
  }

  /** Whether the workspace has built its parts and shown its arrangement. It has the attribute `data-ready` then. @returns {boolean} */
  get ready() {
    return this.hasAttribute('data-ready');
  }

  /**
   * The element of an open panel.
   * @param {string} id
   * @returns {import('../components/surfaces/HeliosPanel.js').HeliosPanel | undefined}
   */
  panel(id) {
    return this.#presenter?.panel(id);
  }

  /**
   * Shows a panel in an element of the host's own layout, outside the frame.
   * The panel stands in a `<helios-scope>` inside `container`: an element
   * without a box of its own that gives the panel the instance, the settings
   * store, the registry, the strings and the theme of the workspace.
   * @param {string} id
   * @param {Element} container
   * @param {{ tab?: string, section?: string, actions?: Array<'close' | 'pin' | 'arrange'>, collapsible?: boolean, collapsed?: boolean, heading?: string, header?: boolean | 'full' | 'tabs' | 'none', width?: number | string, material?: 'solid' | 'glass' | 'auto' }} [options] - `tab`: the tab to show. `section`: one section of the panel, as a panel of its own. `actions`: the header buttons the panel keeps (default: none). `collapsible` (default `true`). `collapsed`: for a panel that has no state yet. `heading`: the text of the header. `header`: `false` mounts the body alone. `width` (default `'100%'`). `material` (default `'solid'`).
   * @returns {import('../components/surfaces/HeliosPanel.js').HeliosPanel} The panel element.
   * @throws {Error} When the panel requires a capability the workspace does not have; the message names it.
   */
  mount(id, container, options) {
    if (!this.#presenter) throw new Error('Helios UI: a panel is mounted through a workspace that is in the page.');
    if (!(container instanceof this.ownerDocument.defaultView.Element)) {
      throw new TypeError('Helios UI: a panel is mounted in an element.');
    }
    const requires = resolvePanel(this.#registry()?.panels ?? null, this.arrangement.resolveKey(id))?.spec?.requires ?? [];
    const missing = requires.filter((name) => !this.capabilities.has(name));
    if (missing.length) {
      throw new Error(`Helios UI: the panel "${id}" cannot be mounted: it requires ${missing.map((name) => `"${name}"`).join(' and ')}, which ${missing.length > 1 ? 'are' : 'is'} not available.`);
    }
    const panel = this.#presenter.mount(id, this.#scopeIn(container), options);
    this.#dropEmptyScopes();
    return panel;
  }

  /**
   * Takes away a panel that was mounted. Its tab is kept for the next time.
   * @param {string} id
   * @returns {boolean} Whether the panel was mounted.
   */
  unmount(id) {
    const done = this.#presenter?.unmount(id) ?? false;
    this.#dropEmptyScopes();
    return done;
  }

  /**
   * Wraps the content of an element of the host's in a `<helios-scope>` that
   * is bound to this workspace, for markup the host wrote itself: a
   * `<helios-setting key="...">`, a `<helios-panel view="scene">` or a
   * control with a `key` inside it reads and writes the same state as the
   * panels of the workspace, with its registry, strings, commands and theme.
   * The scope has no box of its own, so the layout of the element stays.
   * Content that is added later goes into the scope: `scope.append(node)`.
   * @param {Element} target
   * @returns {HeliosScope} The scope. The same one for an element that has one already.
   * @example
   * const scope = ui.scope(document.querySelector('#sidebar'));
   * scope.insertAdjacentHTML('beforeend', '<helios-setting key="behaviors.legends.enabled"></helios-setting>');
   */
  scope(target) {
    if (!(target instanceof this.ownerDocument.defaultView.Element)) {
      throw new TypeError('Helios UI: a scope is made in an element.');
    }
    let scope = this.#hostScopes.get(target);
    if (scope?.parentElement === target) return scope;
    scope = createElement(this.ownerDocument, HeliosScope, this.#scopeValues());
    scope.append(...target.childNodes);
    target.append(scope);
    this.#hostScopes.set(target, scope);
    return scope;
  }

  /**
   * Takes away the scopes `scope()` made: the content of each is back in its
   * element, in its order, and no longer bound to the workspace.
   * @param {Element} [target] - The element of one scope. Default: every scope.
   * @returns {number} How many scopes were taken away.
   */
  unscope(target) {
    const targets = target ? [target] : [...this.#hostScopes.keys()];
    let count = 0;
    for (const element of targets) {
      const scope = this.#hostScopes.get(element);
      if (!scope) continue;
      this.#hostScopes.delete(element);
      if (scope.parentElement) scope.replaceWith(...scope.childNodes);
      count += 1;
    }
    return count;
  }

  /**
   * The canvas toolbar of the workspace: the toolbar over the graph.
   * @returns {HeliosCanvasToolbar | null} `null` without one: `toolbar` is `false`, or the workspace has no frame.
   */
  get canvasToolbar() {
    return this.#toolbar;
  }

  /**
   * The navigation rail of the workspace.
   * @returns {HeliosNavigationRail | null} `null` without one: `rail` is not set, or the workspace has no frame.
   */
  get navigationRail() {
    return this.#rail;
  }

  /**
   * Places a toolbar of the registry's tools in an element of the host's own
   * layout, outside the frame. The toolbar stands in a `<helios-scope>` inside
   * `container` that gives it the instance, the registry, the commands and
   * the theme of the workspace, so its tools act on the same graph as those
   * of the canvas toolbar. Remove the toolbar element to take it away.
   * @param {Element} container
   * @param {object} [options]
   * @param {string[] | string} [options.groups] - Which groups of tools, in order: `['view']`. Default: every group.
   * @param {string[]} [options.ids] - Exact tool ids, in order, in place of groups.
   * @param {'horizontal' | 'vertical'} [options.orientation='horizontal']
   * @param {string} [options.label] - The accessible name. Default: "Tools".
   * @param {'none' | 'wrap' | 'scroll' | 'menu'} [options.overflow] - What happens when the tools do not fit. Default: `'wrap'`.
   * @param {'tool' | 'compact'} [options.size] - Default: `'tool'`.
   * @param {'none' | 'auto' | 'glass' | 'solid'} [options.material] - The frame around the tools. Default: `'none'`.
   * @param {object} [options.options] - Values the tools read as `context.options`: `{ zoomFactor: 1.5 }`.
   * @returns {HeliosToolbar} The toolbar element.
   * @example
   * workspace.mountTools(document.querySelector('#tools'), { groups: ['view'], overflow: 'menu' });
   */
  mountTools(container, options = {}) {
    if (!(container instanceof this.ownerDocument.defaultView.Element)) {
      throw new TypeError('Helios UI: a toolbar is mounted in an element.');
    }
    const given = options ?? {};
    const props = {};
    for (const name of MOUNTED_TOOLBAR_OPTIONS) if (given[name] !== undefined) props[name] = given[name];
    if (given.groups !== undefined) props.tools = given.groups;
    if (given.ids !== undefined) props.toolIds = given.ids;
    const toolbar = createElement(this.ownerDocument, HeliosToolbar, props);
    this.#mountedTools.add(toolbar);
    this.#scopeIn(container).append(toolbar);
    this.#dropEmptyScopes();
    return toolbar;
  }

  // A panel outside the workspace stands in a scope that gives it what the workspace gives its own: the
  // instance, the settings, the registry, the strings and the theme. The scope has no box of its own.
  #scopeIn(container) {
    // An element inside the workspace has all of that already.
    if (this.contains(container)) return container;
    let scope = this.#scopes.get(container);
    if (!scope || scope.parentElement !== container) {
      scope = createElement(this.ownerDocument, HeliosScope, this.#scopeValues());
      this.#scopes.set(container, scope);
      container.append(scope);
    }
    return scope;
  }

  #scopeValues() {
    return {
      // The service of the workspace itself, so that a panel mounted elsewhere opens and saves the same way.
      files: this.#contexts.files ?? this.files,
      documents: this.documents,
      helios: this.helios,
      settings: this.store,
      registry: this.registry ?? this.context('registry') ?? null,
      strings: this.strings,
      theme: this.theme || 'auto',
      capabilities: this.capabilities,
      shortcuts: this.#shortcuts,
      commands: this.commands,
    };
  }

  // The built-in commands are registered once. Their names follow the strings of the workspace; a command the
  // host replaced or removed stays as the host left it.
  #nameCommands() {
    const commands = this.#commands;
    const strings = contextOf(this, 'strings') ?? null;
    const first = this.#builtinCommands.size === 0;
    if (!first && strings === this.#commandStrings) return;
    this.#commandStrings = strings;
    for (const spec of workspaceCommands(this, strings)) {
      if (!first && commands.get(spec.id) !== this.#builtinCommands.get(spec.id)) continue;
      commands.set(spec);
      this.#builtinCommands.set(spec.id, commands.get(spec.id));
    }
  }

  // The commands inherit those of the registry in use, and are told when what they ask may have changed.
  #syncCommands() {
    const commands = this.commands;
    commands.inherit(this.#registry()?.commands ?? null);
    this.#nameCommands();
    const helios = this.helios ?? null;
    if (helios === this.#commandsOf && this.#stopCommands.length) return;
    this.#releaseCommands();
    this.#commandsOf = helios;
    const stale = () => this.#refreshCommandsSoon();
    this.#stopCommands = [this.arrangement.subscribe(stale)];
    if (typeof helios?.on === 'function') {
      for (const type of ['selection:changed', 'editing:changed', 'network:replaced']) this.#stopCommands.push(helios.on(type, stale));
    }
    stale();
  }

  #releaseCommands() {
    for (const stop of this.#stopCommands) stop?.();
    this.#stopCommands = [];
    this.#commandsOf = null;
  }

  // At most once per frame: a lasso changes the selection many times.
  #refreshCommandsSoon() {
    if (this.#commandsStale) return;
    this.#commandsStale = true;
    requestAnimationFrame(() => {
      this.#commandsStale = false;
      if (this.isConnected) this.#commands?.refresh();
    });
  }

  // The shortcuts follow the commands of the workspace, and are heard where `shortcutTarget` says.
  #syncShortcuts() {
    const commands = this.commands;
    if (commands !== this.#shortcutsOf) {
      this.#stopKeys?.();
      this.#stopKeys = null;
      this.#heard = null;
      this.#shortcuts?.destroy();
      this.#stopErrors?.();
      this.#shortcutsOf = commands;
      this.#shortcuts = commands ? new Shortcuts({ commands, scopes: { canvas: (target) => this.#onCanvas(target) } }) : null;
      // A command that fails says so, and the workspace keeps working.
      this.#stopErrors = commands?.onError?.((error) => this.context('notices')?.report(error)) ?? null;
    }
    const wanted = !this.#shortcuts || this.shortcutTarget === 'none' ? null
      : this.shortcutTarget === 'document' ? this.ownerDocument
        : this.shortcutTarget === 'host' ? (mountParentOf(this) ?? this) : this;
    if (wanted !== this.#heard) {
      this.#stopKeys?.();
      this.#stopKeys = wanted ? this.#shortcuts.listen(wanted) : null;
      this.#heard = wanted;
    }
  }

  // Whether the focus is on the graph: on the canvas, on the free area of the frame, or on nothing.
  #onCanvas(target) {
    if (!target || target === this || target === this.#frame?.area) return true;
    const doc = this.ownerDocument;
    if (target === doc.body || target === doc.documentElement) return true;
    if (this.contains(target)) return false;
    const canvas = this.helios?.layers?.canvas ?? null;
    return Boolean(canvas) && (canvas === target || canvas.contains(target));
  }

  // A scope leaves the page with the last panel that was mounted in it.
  #dropEmptyScopes() {
    const used = new Set(this.#presenter?.containers ?? []);
    // A toolbar the host removed is forgotten; the scope of one that is still there stays.
    for (const toolbar of [...this.#mountedTools]) {
      if (toolbar.isConnected) used.add(toolbar.parentElement);
      else this.#mountedTools.delete(toolbar);
    }
    for (const [container, scope] of this.#scopes) {
      if (used.has(scope)) continue;
      scope.remove();
      this.#scopes.delete(container);
    }
  }

  // The canvas toolbar stands in the canvas area: beside the right dock, over the graph.
  #syncToolbar() {
    const area = this.#frame?.area ?? null;
    const wanted = Boolean(area) && this.toolbar !== false;
    const Class = wanted ? this.#registry()?.components?.get('canvas-toolbar') ?? HeliosCanvasToolbar : null;
    if (this.#toolbar && this.#toolbar.constructor !== Class) {
      this.#toolbarSizes?.disconnect();
      this.#toolbarSizes = null;
      this.#toolbar.remove();
      this.#toolbar = null;
      this.#insetsWatch?.refresh();
    }
    if (!wanted) {
      this.#holdEngineTools();
      return;
    }
    const given = this.toolbar && typeof this.toolbar === 'object' ? this.toolbar : {};
    const created = !this.#toolbar;
    this.#toolbar ??= this.el(Class);
    for (const [name, fallback] of Object.entries(TOOLBAR_OPTIONS)) this.#toolbar[name] = given[name] ?? fallback;
    if (created) area.append(this.#toolbar);
    if (this.isConnected && !this.#toolbarSizes) {
      // The width of the column is part of the right inset the engine is given.
      this.#toolbarSizes = new this.ownerDocument.defaultView.ResizeObserver(() => this.#insetsWatch?.refresh());
      this.#toolbarSizes.observe(this.#toolbar.columnElement ?? this.#toolbar);
    }
    this.#holdEngineTools();
    this.#insetsWatch?.refresh();
  }

  // The rail stands in the first column of the frame, beside the rows and the docks; on a phone it is a strip
  // under the sheet. The canvas area is what is left, so the insets the engine is told follow by themselves.
  #syncRail() {
    const frame = this.#frame;
    const wanted = Boolean(frame) && Boolean(this.rail);
    const Class = wanted ? this.#registry()?.components?.get('navigation-rail') ?? HeliosNavigationRail : null;
    if (this.#rail && this.#rail.constructor !== Class) {
      this.#rail.remove();
      this.#rail = null;
    }
    this.toggleAttribute('data-rail', wanted);
    if (!wanted) {
      this.#railPlace?.remove();
      this.#railPlace = null;
      return;
    }
    const given = this.rail && typeof this.rail === 'object' ? this.rail : {};
    const created = !this.#rail;
    this.#rail ??= this.el(Class);
    for (const [name, fallback] of Object.entries(RAIL_OPTIONS)) this.#rail[name] = given[name] ?? fallback;
    // The rail lists the panels that may open.
    if (this.allowedPanels !== null && this.allowedPanels !== undefined && this.allowedPanels !== true) {
      const filter = typeof given.panelFilter === 'function' ? given.panelFilter : null;
      this.#rail.panelFilter = (spec) => this.allows(spec.id) && (!filter || filter(spec) !== false);
    }
    this.#rail.orientation = this.#layout?.state?.mode === 'phone' ? 'horizontal' : 'vertical';
    if (!this.#railPlace) {
      this.#railPlace = this.el('div', { class: 'helios-workspace__rail' });
      this.prepend(this.#railPlace);
    }
    if (created) this.#railPlace.append(this.#rail);
    this.#syncDocumentSwitch();
  }

  /**
   * Whether the document that is shown has no network yet: a new workspace
   * before anything is opened, imported or generated. The workspace has the
   * attribute `data-empty` then, shows "Add a network" where the graph is,
   * and the capability `network` is `false`. Always `false` without documents.
   * @returns {boolean}
   */
  get empty() {
    return this.#empty;
  }

  /**
   * Opens the list of workspaces: the drawer of the switch at the top of the
   * rail.
   * @returns {boolean} Whether there is a list to open: `false` without documents, and without a rail.
   */
  openDocumentList() {
    const drawer = this.#documentSwitch?.isConnected ? this.#documentSwitch.drawerElement : null;
    if (!drawer) return false;
    drawer.open();
    return true;
  }

  #needsNetwork(id) {
    const spec = resolvePanel(this.#registry()?.panels ?? null, this.arrangement.resolveKey(id))?.spec ?? null;
    return (spec?.requires ?? []).includes('network');
  }

  // The documents say when the one that is shown has no network (13, section 4, "The empty workspace").
  #syncEmpty() {
    const documents = this.isConnected ? this.documents ?? null : null;
    if (documents !== this.#emptyOf) {
      this.#stopEmpty?.();
      this.#stopEmpty = null;
      this.#emptyOf = documents;
      if (typeof documents?.addEventListener === 'function') {
        const read = (event) => this.#readEmpty(event?.detail?.reason);
        documents.addEventListener('helios-document-change', read);
        this.#stopEmpty = () => documents.removeEventListener('helios-document-change', read);
      }
    }
    this.#readEmpty();
  }

  // `reason` is the reason of the document change that brought the answer, if one did.
  #readEmpty(reason) {
    const empty = typeof this.#emptyOf?.empty === 'function' && this.#emptyOf.empty() === true;
    if (empty === this.#empty) return;
    this.#empty = empty;
    this.toggleAttribute('data-empty', empty);
    this.capabilities.empty = empty;
    this.#showWelcome(empty);
    const helios = this.helios ?? null;
    if (empty) {
      // Nothing keeps working on the network of the document before.
      this.#registry()?.analysis?.cancel?.(helios?.network ?? null);
      helios?.stopLayout?.('empty');
      // The overview is the one panel that works without a network: it takes the place of the others.
      if (this.#registry()?.panels?.has(HOME_PANEL) && this.allows(HOME_PANEL)) this.open(HOME_PANEL, { tab: HOME_TAB });
    } else {
      // The network that arrived is shown whole, at once.
      if (helios?.network) helios.frameNetwork?.({ animate: false });
      // The document that got its network shows its overview. Another document that was opened shows its own panels.
      if (reason !== 'open' && this.#registry()?.panels?.has(HOME_PANEL) && this.allows(HOME_PANEL)) this.open(HOME_PANEL, { tab: HOME_TAB });
    }
    this.#refreshCommandsSoon();
    this.emit('helios-empty-change', { empty });
  }

  // The cover lies under every part of the frame and over the graph; the welcome stands where the graph is seen.
  #showWelcome(empty) {
    const area = this.#frame?.area ?? null;
    if (empty && !this.#cover) {
      this.#cover = this.el('div', { class: 'helios-workspace__cover', hidden: true });
      this.prepend(this.#cover);
      if (area) {
        const heading = this.el('h2', { class: 'helios-workspace__welcome-heading', id: this.uid('welcome'), text: this.t('workspace.welcome.heading') });
        this.#welcome = this.el('section', { class: 'helios-workspace__welcome', hidden: true, attrs: { 'aria-labelledby': heading.id } },
          heading,
          this.el(HeliosButton, { label: this.t('workspace.welcome.open'), variant: 'primary', command: 'network.open' }),
          this.el(HeliosButton, { label: this.t('workspace.welcome.import'), command: 'network.import-tables' }),
          this.el(HeliosButton, { label: this.t('workspace.welcome.generate'), command: 'network.generate' }));
        area.append(this.#welcome);
      }
    }
    if (this.#cover) this.#cover.hidden = !empty;
    if (this.#welcome) this.#welcome.hidden = !empty;
    this.#coverColor?.();
    this.#coverColor = null;
    if (!empty) return;
    // The cover has the colour of the canvas it hides, without its transparency.
    const helios = this.helios ?? null;
    const paint = () => {
      const color = typeof helios?.background === 'function' ? helios.background() : null;
      if (Array.isArray(color) && color.length >= 3) {
        this.#cover.style.setProperty('--helios-workspace-empty-background', `rgb(${color.slice(0, 3).map((part) => Math.round(Math.min(1, Math.max(0, Number(part) || 0)) * 255)).join(' ')})`);
      } else {
        this.#cover.style.removeProperty('--helios-workspace-empty-background');
      }
    };
    paint();
    const store = this.store;
    if (typeof store?.subscribe === 'function' && store.has?.(BACKGROUND_KEY)) this.#coverColor = store.subscribe(BACKGROUND_KEY, paint);
  }

  // The workspace switch stands in the rail's slot `switch` while the workspace has documents (13, section 7).
  #syncDocumentSwitch() {
    const rail = this.#rail;
    const control = this.#documentSwitch;
    if (!rail || !this.documents) {
      if (control?.parentNode) {
        const holder = control.closest('.helios-navigation-rail');
        control.remove();
        if (holder?.rendered) holder.refreshItems();
      }
      return;
    }
    this.#documentSwitch ??= this.el(HeliosDocumentSwitch, { slot: 'switch' });
    if (!rail.contains(this.#documentSwitch)) rail.append(this.#documentSwitch);
  }

  // One toolbar over a canvas: an instance that made a canvas toolbar of its own (the `quickControls` option of
  // the engine) takes it away while the workspace shows this one, and has it back afterwards.
  #holdEngineTools() {
    const helios = this.isConnected && this.#toolbar ? this.helios ?? null : null;
    if ((this.#engineTools?.helios ?? null) === helios) return;
    this.#engineTools?.release();
    this.#engineTools = null;
    const release = typeof helios?.suspendQuickControls === 'function' ? helios.suspendQuickControls() : null;
    if (typeof release === 'function') this.#engineTools = { helios, release };
  }

  #forced() {
    return this.layoutMode === 'auto' ? null : this.layoutMode;
  }

  #registry() {
    return this.registry ?? this.context('registry') ?? null;
  }

  #defaultSpec() {
    return this.defaultArrangement == null ? null : resolveArrangement(this.#registry(), this.defaultArrangement);
  }

  // The arrangement of a workspace that has none. At the start, panels the host opened before stay as they are.
  #applyDefault(starting) {
    const spec = this.#defaultSpec();
    const model = this.arrangement;
    // Asked for when the workspace entered the page, with none to apply: the first update asks again.
    if (starting && !spec && !this.#started) this.#defaultOwed = true;
    if (!spec || (starting && model.openKeys().length)) return;
    model.apply(spec);
    // Not an arrangement the user chose: there is nothing to return to.
    model.clearUndo();
  }

  // The arrangement knows which ids are registered, and opens a panel that waited when it is registered.
  #watchPanels() {
    const panels = (this.registry ?? this.context('registry'))?.panels ?? null;
    if (panels === this.#panelsWatched) return;
    this.#stopPanels?.();
    this.#panelsWatched = panels;
    const model = this.arrangement;
    model.panels = panels;
    this.#stopPanels = panels?.subscribe?.(() => model.adoptPending()) ?? null;
    model.adoptPending();
  }

  // The arrangement is kept in the settings store of the workspace, written at most once per frame.
  #bindStore() {
    const store = this.store;
    if (store === this.#boundStore) return;
    this.#binding?.flush();
    this.#binding?.release();
    this.#boundStore = store;
    this.#bindingStarts = true;
    this.#binding = store
      ? storeArrangement(this.arrangement, store, {
        schedule: (run) => requestAnimationFrame(run),
        // The store holds no arrangement: at the start, and for a document that has none.
        empty: () => this.#applyDefault(this.#bindingStarts),
      })
      : null;
    this.#bindingStarts = false;
    // The material is a setting of the user.
    if (store && !store.entry?.(SURFACE_KEY)) {
      store.register?.(SURFACE_KEY, { type: 'string', default: 'auto', options: ['auto', 'glass', 'solid'], scope: 'user', description: 'The material of the surfaces over the canvas.' });
    }
    this.surface.attachSettings(store);
  }

  #sync() {
    if (!this.isConnected) return;
    const { helios, settings, registry, strings } = this;
    const capabilities = this.capabilities;
    capabilities.helios = helios;
    capabilities.documents = Boolean(this.documents);
    this.#syncShortcuts();
    this.#contexts.sync({ helios, settings, registry, strings, theme: this.theme || 'auto', capabilities, shortcuts: this.#shortcuts, commands: this.commands, files: this.files, documents: this.documents }, () => this.context('registry'));
    // After the contexts: the names of the built-in commands are read from the strings the workspace provides.
    this.#syncCommands();
    this.#watchPanels();
    if (this.#presenter) this.#bindStore();
    // The panels the host mounted outside the workspace follow, and so does the markup the host wrapped in a scope.
    if (this.#scopes.size || this.#hostScopes.size) {
      const values = this.#scopeValues();
      for (const scope of this.#scopes.values()) Object.assign(scope, values);
      for (const scope of this.#hostScopes.values()) Object.assign(scope, values);
    }
    // A theme chosen through the manager (a toggle, a saved setting) is the workspace's theme too.
    const manager = this.#contexts.themeManager;
    this.surface.attachTheme(manager);
    if (manager !== this.#themeWatched) {
      this.#stopTheme?.();
      this.#themeWatched = manager;
      this.#stopTheme = manager?.subscribe(({ name }) => {
        if (name !== this.theme) setInternal(this, 'theme', name);
      }) ?? null;
      // The 0.12 attribute: the theme in effect, never 'auto', for the readers of section 10 of 14.
      this.#stopThemeAttribute?.();
      this.#stopThemeAttribute = manager?.subscribe(({ resolved }) => this.setAttribute('data-theme', resolved)) ?? null;
      if (manager) this.setAttribute('data-theme', manager.resolved);
      else this.removeAttribute('data-theme');
    }
  }
}
