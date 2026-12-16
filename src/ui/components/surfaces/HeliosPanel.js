import { activeElementOf, firstFocusable } from '../../core/focus.js';
import {
  MAIN_TAB, PANEL_DEFAULT_WIDTH, clampPanelWidth, normalizePanelDock, normalizePanelSpec, normalizePanelState,
  panelTabHasColumns, resolvePanel, usablePanelTabs,
} from '../../core/panelSpec.js';
import { isExplicit, setInternal } from '../../core/properties.js';
import { followReasons } from '../../core/reasons.js';
import { frameThrottle } from '../../core/timing.js';
import { HeliosButton } from '../controls/HeliosButton.js';
import { HeliosSettingGroup } from '../settings/HeliosSettingGroup.js';
import { HeliosSettingsView } from '../settings/HeliosSettingsView.js';
import { ImplicitSettings, SettingsBuilder } from '../settings/SettingsBuilder.js';
import { HeliosColumns } from './HeliosColumns.js';
import { panelStyles } from './HeliosPanel.styles.js';
import { HeliosPanelHeader } from './HeliosPanelHeader.js';
import { HeliosScrollArea } from './HeliosScrollArea.js';
import { HeliosSurface } from './HeliosSurface.js';

/**
 * @typedef {object} PanelAction
 * A button of the panel header. `icon`, `label`, `hint`, `pressed`, `expanded` and
 * `shown` are values, or functions of the panel that are read again each time
 * the panel updates.
 * @property {string} id
 * @property {string | ((panel: HeliosPanel) => string)} icon - An icon name.
 * @property {string | ((panel: HeliosPanel) => string)} label - The accessible name: "Close Scene & effects".
 * @property {string | ((panel: HeliosPanel) => string)} [hint] - The tooltip, when it differs from the name.
 * @property {boolean | null | ((panel: HeliosPanel) => boolean | null)} [expanded] - Whether the content of a disclosure button is visible.
 * @property {boolean | null | ((panel: HeliosPanel) => boolean | null)} [pressed] - `true` or `false` makes the button a toggle.
 * @property {boolean | ((panel: HeliosPanel) => boolean)} [shown] - Default: shown.
 * @property {(panel: HeliosPanel, context: { anchor: HTMLElement | null }) => void} run - Called when the button is pressed.
 */

/**
 * @typedef {object} PanelRenderContext
 * @property {HTMLElement} body - The empty element to fill.
 * @property {string | null} tab - The tab to draw.
 * @property {SettingsBuilder} ui - The settings builder of the panel.
 * @property {object | undefined} helios - The Helios instance, when there is one.
 * @property {object | null} settings - The settings store.
 * @property {AbortSignal} signal - Aborts when the tab changes or the panel closes.
 * @property {HeliosPanel} panel
 * @property {object} params - What `open` was given for the view: `{ channel: 'size' }`.
 */

/** The properties whose change is a change of the saved state. */
const STATE_PROPERTIES = Object.freeze(['tab', 'dock', 'pinned', 'width', 'height', 'position', 'collapsed']);

const NO_TABS = Object.freeze([]);
// How long `flash()` marks a panel, in milliseconds: the length of the animation in the styles.
const FLASH_MS = 1100;

const read = (value, panel) => (typeof value === 'function' ? value(panel) : value);

const foldedPanel = (panel) => panel.collapsed || (panel.dock === 'sheet' && panel.sheetSize === 'peek');
const nameOf = (panel) => panel.heading || panel.t('panel.untitled');

/**
 * A panel: a header with a title, tabs and actions, above content that
 * scrolls. It shows a **view**: an entry of the panel registry (by id), a
 * panel specification, or a view class.
 *
 * The panel draws one tab at a time. Each tab has a lifetime, an
 * `AbortSignal` that the view receives: it aborts when another tab is shown,
 * when the panel closes and when the panel leaves the document for good. A
 * panel that is moved to another container keeps its tab, its elements and
 * its lifetime.
 *
 * A panel shows itself while it is in the document. `close()` hides it and
 * ends the lifetime; the container that holds it (a dock, a window) removes
 * it then.
 *
 * @public
 * @fires helios-tab-change - `{ tab, previous }` after a tab was shown.
 * @fires helios-pin-change - `{ pinned }` after the pin was pressed.
 * @fires helios-collapse-change - `{ collapsed }`
 * @fires helios-panel-focus - `{ panelId }` when focus or a pointer press entered the panel.
 * @fires helios-arrange-request - `{ panelId, anchor }` when the arrange button was pressed.
 * @fires helios-sheet-size-request - `{ panelId }` when the sheet height button was pressed.
 * @fires helios-state-change - `{ state }` after anything of `serializeState()` changed.
 * @fires helios-section-detach - `{ section }` from a group inside.
 * @example
 * <helios-scope id="scope">
 *   <helios-panel view="scene" tab="camera" closable="false" pinnable="false" arrangeable="false"></helios-panel>
 * </helios-scope>
 * @example
 * const panel = document.createElement('helios-panel');
 * panel.view = { id: 'lab.counts', name: 'Counts', render({ body, ui }) { body.append(ui.group('Totals', ui.setting('lab.counts.limit'))); } };
 * sidebar.append(panel);
 */
export class HeliosPanel extends HeliosSurface {
  static tag = 'helios-panel';

  static styles = [panelStyles];

  static properties = {
    /** What the panel shows: the id of a registered panel (or of a section that opens as a panel), a panel specification, or a view class. */
    view: { type: Object, attribute: 'view', default: null },
    /** The identity of the panel in an arrangement and in saved state. Default: the view's id. */
    panelId: { type: String, attribute: 'panel-id', default: '' },
    /** Shows only this section of the view. */
    section: { type: String, default: '' },
    /** The tab shown. Default: the spec's `openTab`, else the first tab. Also written as `data-tab`. */
    tab: { type: String, default: '' },
    /** A pinned panel stays when another panel is opened. */
    pinned: { type: Boolean, default: false },
    /** Shows only the header. The view stays alive. */
    collapsed: { type: Boolean, default: false },
    /** Where the panel is: `'left'`, `'right'`, `'top'`, `'bottom'`, `'float'`, `'sheet'` or `'external'`. The container that holds the panel sets it. The 0.12 value `'free'` is read as `'float'`. Also written as `data-dock`. */
    dock: { type: String, default: 'external', convert: (value) => normalizePanelDock(value) ?? 'external' },
    /** The preferred width in a side dock or a window, 240 to 650 pixels. Default: the spec's width, else 322. */
    width: { type: Number, attribute: false, default: 0, convert: (value) => (value > 0 ? clampPanelWidth(value) : 0) },
    /** A height chosen by the user for a window. `null` is as tall as the content. */
    height: { type: Object, attribute: false, default: null },
    /** The position of the window the panel is in, `{ x, y }`, as chosen and not as limited to the viewport. */
    position: { type: Object, attribute: false, default: null },
    /** Whether the header has a close button. */
    closable: { type: Boolean, default: true },
    /** Whether the header has a pin. */
    pinnable: { type: Boolean, default: true },
    /** Whether the header has an arrange button. */
    arrangeable: { type: Boolean, default: true },
    /** Whether the header has a collapse button. */
    collapsible: { type: Boolean, default: false },
    /** Whether a container moves the panel by its header: shows the grip. The container sets it. */
    movable: { type: Boolean, default: false },
    /** `'full'`, `'tabs'` (only the tab bar) or `'none'` (the host draws its own header). */
    header: { type: String, default: 'full', values: ['full', 'tabs', 'none'] },
    /** The level of the title heading, for a page with its own outline. */
    headingLevel: { type: Number, attribute: 'heading-level', default: 2 },
    /** What `open` was given for the view. Handed to the view with the tab. */
    params: { type: Object, attribute: false, default: null },
    /** Where the keys the view names without registering them are recorded. A workspace gives one per registered panel, so that they outlive a closed panel. Default: one the panel keeps while it shows the same view. */
    implicit: { type: Object, attribute: false, default: null },
    /** The size of the phone sheet the panel is in, for the name of the sheet height button. The sheet sets it. */
    sheetSize: { type: String, attribute: false, default: '' },
  };

  /**
   * The header actions, in order. A subclass replaces the list or adds to it.
   * @type {PanelAction[]}
   */
  static actions = [
    {
      id: 'sheet',
      icon: 'sheet-height',
      // A sheet that stands beside the content has no sizes, and tells its panel none.
      shown: (panel) => panel.dock === 'sheet' && panel.sheetSize !== '',
      label: (panel) => panel.t('panel.sheetHeight', { size: panel.sheetSize }),
      run: (panel) => panel.emit('helios-sheet-size-request', { panelId: panel.panelId }),
    },
    {
      id: 'pin',
      icon: 'pin',
      shown: (panel) => panel.pinnable,
      label: (panel) => panel.t('panel.pin', { name: nameOf(panel) }),
      hint: (panel) => panel.t(panel.pinned ? 'panel.unpinHint' : 'panel.pinHint'),
      pressed: (panel) => panel.pinned,
      run: (panel) => panel.togglePinned(),
    },
    {
      id: 'arrange',
      icon: 'more',
      shown: (panel) => panel.arrangeable,
      label: (panel) => panel.t('panel.arrange', { name: nameOf(panel) }),
      hint: (panel) => panel.t('panel.arrangeHint'),
      run: (panel, { anchor }) => panel.emit('helios-arrange-request', { panelId: panel.panelId, anchor }),
    },
    {
      id: 'collapse',
      icon: (panel) => (foldedPanel(panel) ? 'plus' : 'minus'),
      shown: (panel) => panel.collapsible,
      expanded: (panel) => !foldedPanel(panel),
      label: (panel) => panel.t(foldedPanel(panel) ? 'panel.expand' : 'panel.collapse', { name: nameOf(panel) }),
      run: (panel) => {
        if (!panel.collapsed && foldedPanel(panel)) panel.emit('helios-sheet-size-request', { panelId: panel.panelId });
        else panel.toggleCollapsed();
      },
    },
    {
      id: 'close',
      icon: 'close',
      shown: (panel) => panel.closable,
      label: (panel) => panel.t('panel.close', { name: nameOf(panel) }),
      hint: (panel) => panel.t('panel.closeHint'),
      run: (panel) => panel.close('user'),
    },
  ];

  static get observedAttributes() {
    // The 0.12 name of the icon attribute is kept.
    return [...super.observedAttributes, 'panel-icon'];
  }

  #header = null;
  #content = null;
  #body = null;
  #releaseHeight = null;      // ends the hold of the body's height while a tab is drawn
  #flashTimer = 0;

  #source = undefined;        // what the spec was resolved from
  #spec = null;
  #section = '';              // the section shown alone, resolved
  #problem = '';              // why there is nothing to draw
  #stale = true;
  #needsPaint = false;

  #shown = null;              // the tab drawn
  #lifetime = null;
  #cleanup = null;
  #builder = null;
  #ownImplicit = null;
  #viewInstance = null;
  #schemaView = null;
  #tabList = NO_TABS;
  #actionSignature = '';
  #closed = false;            // hidden by close()

  #lent = new Map();          // in an owner: section id to the panel that shows it
  #placeholders = new Map();  // in an owner: section id to the row in its place
  #lender = null;             // in a section's panel: the owner its group came from
  #adopted = null;            // in a section's panel: the group that was handed over

  #stopRegistry = null;
  #stopCapabilities = null;
  #heliosWatch = null;
  #pendingRefresh = false;
  #scrollBack = 0;            // where the content was scrolled to before a redraw
  #redrawSoon = frameThrottle(() => this.#redraw());
  #panelIdWritten = null;     // the value of `data-panel-id` the panel wrote; another value is the host's

  attributeChangedCallback(attribute, previous, value) {
    if (attribute === 'panel-icon') {
      if (previous !== value && !this.hasAttribute('icon')) this.icon = value ?? '';
      return;
    }
    super.attributeChangedCallback(attribute, previous, value);
  }

  render() {
    super.render();
    // What renderHeader() returned: this header, or one of a subclass.
    this.#header = [...this.children].find((child) => child instanceof HeliosPanelHeader) ?? null;
    if (!this.#header) throw new TypeError('Helios UI: renderHeader() of a panel returns a HeliosPanelHeader.');
    this.#header.classList.add('helios-panel__header');
    // The 0.12 class names of a panel and its parts, kept for host style sheets until 1.0 (14, section 10).
    this.classList.add('helios-ui-panel');
    this.#header.classList.add('helios-ui-panel__header');
    this.#header.titleElement.classList.add('helios-ui-panel__title');
    this.#header.actionsElement.classList.add('helios-ui-panel__actions');
    this.#body?.classList.add('helios-ui-panel__body');
    this.#header.titleElement.id = this.uid('title');
    // The header, then the content: the order of the Tab key.
    this.#header.after(this.#content);
    if (!this.hasAttribute('role')) this.setAttribute('role', 'region');
  }

  /**
   * Creates the header. A subclass returns a header of its own class, or
   * changes the one `super.renderHeader()` gives.
   * @protected
   * @returns {HeliosPanelHeader}
   */
  renderHeader() {
    return this.el(HeliosPanelHeader);
  }

  /**
   * Creates the content: a scroll area, and inside it the body a view fills.
   * @protected
   * @returns {HeliosColumns} The body.
   */
  renderBody() {
    // Stacked until a tab says that its groups flow into columns.
    this.#body = this.el(HeliosColumns, { class: 'helios-panel__body', maxColumns: 1 });
    this.#content = this.el(HeliosScrollArea, { class: 'helios-panel__content', scan: true, gutter: 'stable' }, this.#body);
    this.#content.id = this.uid('content');
    return this.#body;
  }

  ownsChild(node) {
    return node === this.#content || node === this.#viewInstance || super.ownsChild(node);
  }

  connected() {
    this.listen(this, 'focusin', () => this.#markFocused());
    this.listen(this, 'pointerdown', () => this.#markFocused());
    this.listen(this, 'keydown', (event) => this.#onKeydown(event));
    this.listen(this.#header, 'helios-action', (event) => this.#onAction(event));
    this.listen(this.#header, 'helios-change', (event) => {
      if (event.target === this.#header.tabBar) this.show(event.detail.value);
    });
    this.listen(this.#body, 'helios-columns-change', (event) => {
      // Columns scroll one by one: the content keeps no room for a scrollbar of its own.
      if (event.target === this.#body) this.#content.gutter = event.detail.columns ? 'auto' : 'stable';
    });
    this.#watchRegistry();
    this.#watchHelios();
    this.#watchCapabilities();
    // The registry may have changed while the panel was out of the document.
    if (typeof this.view === 'string') this.#stale = true;
    // A panel shows itself while it is in the document, unless it was closed.
    if (!this.opened && !this.opening && !this.#closed) this.open();
    // A refresh that was asked for just before a move is not lost.
    else if (this.#pendingRefresh && !this.collapsed) this.#redrawSoon();
  }

  disconnected() {
    this.ownerDocument.defaultView?.clearTimeout(this.#flashTimer);
    this.removeAttribute('data-flash');
    this.#stopRegistry?.();
    this.#stopRegistry = null;
    this.#stopCapabilities?.();
    this.#stopCapabilities = null;
    this.#heliosWatch?.abort();
    this.#heliosWatch = null;
    this.#redrawSoon.cancel();
    // A move attaches the panel again at once. Only a panel that stays out of the document ends.
    queueMicrotask(() => {
      if (!this.isConnected) this.dismiss('removed');
    });
  }

  contextChanged(key) {
    if (!this.isConnected) return;
    if (key === 'registry') {
      this.#watchRegistry();
      this.#stale = true;
    } else if (key === 'settings' || key === 'helios') {
      if (key === 'helios') this.#watchHelios();
      this.#needsPaint = true;
    } else if (key === 'capabilities') {
      this.#watchCapabilities();
      return;
    } else {
      return;
    }
    this.requestUpdate();
  }

  update(changed) {
    super.update(changed);
    if (this.#stale || changed.has('view') || changed.has('section')) this.#resolve();
    if (changed.has('panelId')) this.#writePanelIdAttribute();
    if (changed.has('implicit') && changed.get('implicit') !== undefined) this.#needsPaint = true;
    // Other params say what to show inside the tab: the tab is drawn with them.
    if (changed.has('params') && changed.get('params') !== undefined) this.#needsPaint = true;
    this.#syncChrome();
    if (this.opened && this.#spec && !this.#problem) {
      // The tab is worked out only when it may differ: a view's resolveTab is not called for nothing.
      if (this.#needsPaint || (!this.#section && (this.#shown === null || this.tab !== this.#shown))) {
        const target = this.#targetTab();
        if (this.#needsPaint || target !== this.#shown) this.#paint(target);
        else if (target && this.tab !== target) setInternal(this, 'tab', target);
      }
    } else if (this.opened && this.#needsPaint) {
      this.#needsPaint = false;
      this.#showNote();
    }
    if (changed.has('collapsed') && changed.get('collapsed') !== undefined) {
      this.emit('helios-collapse-change', { collapsed: this.collapsed });
      if (!this.collapsed && this.#pendingRefresh) this.#redrawSoon();
    }
    if (STATE_PROPERTIES.some((name) => changed.has(name) && changed.get(name) !== undefined)) {
      this.emit('helios-state-change', { state: this.serializeState() });
    }
  }

  // --- what the panel shows ------------------------------------------------

  /** The resolved specification of the view, or `null` for a panel with content of the host's. @returns {import('../../core/panelSpec.js').PanelSpec | null} */
  get spec() {
    return this.#spec;
  }

  /** The instance of the view class, when the specification has one and a tab was drawn. @returns {object | null} */
  get viewInstance() {
    return this.#viewInstance;
  }

  /** The tab bar, or `null` when the panel has fewer than two tabs. @returns {import('../bars/HeliosTabBar.js').HeliosTabBar | null} */
  get tabBar() {
    return this.headerElement?.tabBar ?? null;
  }

  /** The lifetime of the tab shown: aborts when another tab is shown and when the panel closes. Aborted already when nothing is shown. @returns {AbortSignal} */
  get tabSignal() {
    return this.#lifetime?.signal ?? AbortSignal.abort();
  }

  /** The element that scrolls. @returns {HTMLElement} */
  get contentElement() {
    this.prepare();
    return this.#content;
  }

  /** The element the view draws into, inside the element that scrolls. It has no children until a tab was drawn. @returns {HTMLElement} */
  get bodyElement() {
    this.prepare();
    return this.#body;
  }

  /**
   * The 0.12 name of `bodyElement`: the element content is appended to. It
   * builds the panel's parts when they are not built yet, so content can be
   * placed in a panel that is not in the document.
   * @deprecated Since 0.13; removed in 1.0. Use `setContent(element)`, or `bodyElement`.
   * @returns {HTMLElement}
   * @example
   * const panel = document.createElement('helios-panel');
   * panel.setAttribute('heading', 'My Panel');
   * panel.bodyEl.append('Hello!');
   * hostRoot.append(panel);
   */
  get bodyEl() {
    return this.bodyElement;
  }

  /**
   * The 0.12 name of `icon`, as the attribute `panel-icon` is: both names
   * read and write the one icon of the panel.
   * @returns {string}
   * @example
   * const panel = document.createElement('helios-panel');
   * panel.panelIcon = 'data';
   * panel.icon;   // 'data'
   */
  get panelIcon() {
    return this.icon;
  }

  set panelIcon(value) {
    this.icon = value == null ? '' : String(value);
  }

  /**
   * Shows a tab. Without an argument, shows the current tab again: a redraw.
   * @param {string} [tab] - A tab id. One the panel does not have gives the first tab.
   */
  show(tab) {
    if (tab != null) setInternal(this, 'tab', String(tab));
    if (!this.isConnected || !this.opened) {
      this.#needsPaint = true;
      this.requestUpdate();
      return;
    }
    if (this.#stale) this.#resolve();
    this.#syncChrome();
    if (this.#spec && !this.#problem) this.#paint(this.#targetTab());
    else this.#showNote();
  }

  /**
   * Asks the view to bring what it shows up to date without building it
   * again. A view class receives the call. A render function is drawn again,
   * at most once per frame, with the scroll position kept; a collapsed panel
   * waits until it is expanded.
   *
   * The panel calls it by itself when the Helios instance of its scope
   * changes: a view class is given every reason of `INSTANCE_REASONS`, a
   * render function is drawn again when another network is shown.
   * @param {string} [reason] - `'network'`, `'attributes'`, `'topology'`, `'selection'`, `'dimension'`, `'editing'`, `'theme'`, or a reason of the host's.
   * @param {unknown} [detail]
   */
  refresh(reason = '', detail = undefined) {
    if (!this.#spec || (this.#shown === null && !this.#section)) return;
    if (typeof this.#viewInstance?.refresh === 'function') {
      this.#viewInstance.refresh(reason, detail);
      return;
    }
    this.#pendingRefresh = true;
    if (!this.collapsed && this.opened) this.#redrawSoon();
  }

  /**
   * Marks the panel for about a second where it stands (`data-flash`, an
   * outline that fades), so that the eye finds it: what a link that leads to
   * the panel does. Nothing else changes: no focus moves, nothing scrolls.
   * @returns {this}
   */
  flash() {
    const view = this.ownerDocument.defaultView;
    view.clearTimeout(this.#flashTimer);
    // Taken away and set again, so that a second call starts the animation over.
    this.removeAttribute('data-flash');
    void this.offsetWidth;
    this.setAttribute('data-flash', '');
    this.#flashTimer = view.setTimeout(() => this.removeAttribute('data-flash'), FLASH_MS);
    return this;
  }

  /**
   * Makes this the focused panel and moves keyboard focus into it: to the
   * selected tab, or to the first control of a panel without tabs.
   * @param {{ target?: 'pin' }} [options] - `'pin'` moves focus to the pin, when the panel has one.
   * @returns {boolean} Whether something took focus.
   */
  focusPanel({ target = '' } = {}) {
    this.#markFocused();
    const element = (target === 'pin' ? this.#header.actionElement('pin') : null)
      ?? this.tabBar?.tabElement(this.#shown)
      ?? firstFocusable(this.#content)
      ?? firstFocusable(this);
    element?.focus();
    return Boolean(element);
  }

  /**
   * Marks the panel as the focused one of its workspace, or takes the mark
   * away (`data-focus`). Nothing is dispatched and keyboard focus stays where
   * it is: a workspace calls this when its arrangement names the focused panel.
   * @param {boolean} value
   */
  markFocused(value) {
    this.toggleAttribute('data-focus', Boolean(value));
  }

  /**
   * Collapses or expands the panel.
   * @param {boolean} value
   */
  setCollapsed(value) {
    this.collapsed = Boolean(value);
  }

  /** Collapses an expanded panel and expands a collapsed one. */
  toggleCollapsed() {
    this.collapsed = !this.collapsed;
  }

  /**
   * Pins or unpins the panel as the user does with the pin: `helios-pin-change` is dispatched.
   * @param {boolean} [value] - Default: the opposite of now.
   */
  togglePinned(value = !this.pinned) {
    const pinned = Boolean(value);
    if (pinned === this.pinned) return;
    setInternal(this, 'pinned', pinned);
    this.emit('helios-pin-change', { pinned });
  }

  /**
   * Replaces the content with a node of the host's. The panel then has no view.
   * @param {Node | null} node
   */
  setContent(node) {
    this.prepare();
    this.view = null;
    this.#endLifetime();
    this.#source = undefined;
    this.#spec = null;
    this.#section = '';
    this.#problem = '';
    this.#stale = false;
    this.#shown = null;
    this.#tabList = NO_TABS;
    this.#body.maxColumns = 1;
    this.#body.replaceChildren(...(node ? [node] : []));
    this.requestUpdate();
  }

  /**
   * Kept from 0.12: builds the panel's own elements now. The panel builds
   * itself when it is attached, so the call is only needed to place content
   * in a panel that is not in the document yet.
   * @returns {this}
   */
  ensureBuilt() {
    this.prepare();
    return this;
  }

  // --- saved state -----------------------------------------------------------

  /**
   * What an arrangement saves for the panel. The values of the controls
   * inside are settings and are not part of it.
   * @returns {import('../../core/panelSpec.js').PanelState}
   */
  serializeState() {
    const state = {
      key: this.panelId,
      tab: this.#shown ?? (this.tab || null),
      dock: this.dock,
      pinned: this.pinned,
      width: this.width || clampPanelWidth(this.#spec?.width ?? PANEL_DEFAULT_WIDTH),
    };
    const position = this.position;
    if (position && Number.isFinite(position.x) && Number.isFinite(position.y)) {
      state.x = position.x;
      state.y = position.y;
    }
    if (this.height != null) state.height = this.height;
    if (this.collapsed) state.collapsed = true;
    return state;
  }

  /**
   * Applies a saved state: the fields it finds, and nothing else. The shape
   * of 0.12 (`{ position: { x, y }, dock: 'free', width, collapsed }`) is read too.
   * @param {unknown} state
   */
  restoreState(state) {
    const saved = normalizePanelState(state);
    if (saved.tab) this.tab = saved.tab;
    if (saved.dock) this.dock = saved.dock;
    if (saved.pinned !== undefined) this.pinned = saved.pinned;
    if (saved.width !== undefined) this.width = saved.width;
    if (saved.x !== undefined) this.position = { x: saved.x, y: saved.y };
    if (saved.height !== undefined) this.height = saved.height;
    if (saved.collapsed !== undefined) this.collapsed = saved.collapsed;
  }

  // --- sections that open as panels -----------------------------------------

  /**
   * The group of a section, when the tab shown draws it.
   * @param {string} id - A section id.
   * @returns {HeliosSettingGroup | null}
   */
  sectionElement(id) {
    if (!id) return null;
    if (this.#adopted?.section === id && this.#adopted.parentNode === this.#body) return this.#adopted;
    for (const element of this.#body.querySelectorAll('*')) {
      if (element instanceof HeliosSettingGroup && element.section === id) return element;
    }
    return null;
  }

  /** The ids of the sections that are shown by panels of their own. @returns {string[]} */
  get lentSections() {
    return [...this.#lent.keys()];
  }

  /**
   * In the panel that owns a section: gives the section's group to the panel
   * that shows the section alone. The group element itself moves, now if the
   * tab that draws it is shown, and again each time that tab is drawn; a row
   * with "Show panel" takes its place. Closing the other panel brings the
   * group back.
   * @param {string} id - A section id of this panel's view.
   * @param {HeliosPanel} panel - The panel that shows the section.
   * @returns {boolean} Whether the group moved now.
   */
  lendSection(id, panel) {
    if (!this.#spec?.sections?.[id] || !(panel instanceof HeliosPanel) || panel === this) return false;
    const before = this.#lent.get(id);
    if (before && before !== panel) this.reclaimSection(id);
    this.#lent.set(id, panel);
    panel.#lender = this;
    return this.#handOver(id);
  }

  /**
   * In the owner: takes the group of a section back from the panel that
   * showed it. The same element returns to its place when the owner still
   * shows the tab it belongs to.
   * @param {string} id
   * @returns {boolean} Whether the group is back in this panel.
   */
  reclaimSection(id) {
    const panel = this.#lent.get(id);
    const back = this.#takeBack(id);
    // The other panel is left without its group: it draws one of its own.
    if (back && panel?.opened) panel.show();
    return back;
  }

  /**
   * In a section's panel: shows a group that the owner handed over, in place
   * of one the panel drew itself.
   * @param {HeliosSettingGroup} group
   */
  adoptSection(group) {
    this.prepare();
    this.#adopted = group;
    group.headingHidden = true;
    if (this.#lifetime) this.#body.replaceChildren(group);
  }

  // --- extension points ------------------------------------------------------

  /**
   * What a render function receives. A subclass adds services of its own.
   * @protected
   * @param {string | null} tab
   * @param {AbortSignal} signal - The lifetime of the tab.
   * @returns {PanelRenderContext}
   */
  createContext(tab, signal) {
    return {
      body: this.#body,
      tab,
      ui: this.#builder,
      helios: this.context('helios') ?? undefined,
      settings: this.context('settings') ?? null,
      signal,
      panel: this,
      params: this.params ?? {},
    };
  }

  /**
   * What the body shows when the view threw.
   * @protected
   * @param {unknown} error
   * @returns {HTMLElement}
   */
  renderError(error) {
    const retry = this.el(HeliosButton, { label: this.t('panel.retry') });
    retry.addEventListener('helios-press', () => this.show());
    return this.el('div', { class: 'helios-panel__error', role: 'alert' },
      this.el('p', { class: 'helios-panel__error-title', text: this.t('panel.error', { name: nameOf(this) }) }),
      this.el('p', { class: 'helios-panel__error-message', text: error?.message ? String(error.message) : String(error) }),
      retry);
  }

  /**
   * The row an owner shows where a section was, while the section is a panel of its own.
   * @protected
   * @param {string} id - The section id.
   * @param {{ name: string, tab: string }} section
   * @param {HeliosPanel} panel - The panel that shows the section.
   * @returns {HTMLElement}
   */
  renderSectionPlaceholder(id, section, panel) {
    const show = this.el(HeliosButton, { label: this.t('panel.showSection'), icon: 'detach', variant: 'quiet' });
    show.addEventListener('helios-press', () => panel.focusPanel({ target: 'pin' }));
    return this.el('div', { class: 'helios-panel__detached', dataset: { section: id }, role: 'group', 'aria-label': this.t('panel.sectionElsewhere', { name: section.name }) },
      this.el('span', { class: 'helios-panel__detached-name', text: section.name }), show);
  }

  // --- the surface -----------------------------------------------------------

  showSurface() {
    if (this.#closed) {
      this.#closed = false;
      this.hidden = false;
    }
    this.#needsPaint = true;
    this.requestUpdate();
  }

  hideSurface(reason) {
    // A section's group goes back to its owner before this panel lets go of it.
    this.#lender?.#takeBack(this.#section);
    this.#endLifetime();
    const borrowers = [...this.#lent.values()].filter((panel) => panel.#lender === this);
    this.#lent.clear();
    this.#placeholders.clear();
    this.#adopted = null;
    for (const panel of borrowers) {
      panel.#lender = null;
      // What this panel's view drew ended with the view: the panel of the section draws a group of its own.
      if (!panel.#adopted) continue;
      panel.#adopted = null;
      panel.show();
    }
    if (this.#spec) this.#body.replaceChildren();
    this.#viewInstance?.remove?.();
    this.#viewInstance = null;
    this.#shown = null;
    this.removeAttribute('data-focus');
    if (reason !== 'removed') {
      this.#closed = true;
      this.hidden = true;
    }
  }

  applyHeading() {
    this.#syncName();
  }

  // --- internals ---------------------------------------------------------------

  #watchRegistry() {
    this.#stopRegistry?.();
    const panels = this.context('registry')?.panels;
    this.#stopRegistry = panels?.subscribe?.((change) => {
      const id = change?.id;
      // What was added to the view is drawn with its tab: the specification itself is the same.
      if (change?.type === 'extend') {
        if (id !== this.#spec?.id) return;
        this.#needsPaint = true;
        this.requestUpdate();
        return;
      }
      if (typeof this.view !== 'string') return;
      if (id !== this.view && id !== this.#spec?.id) return;
      this.#stale = true;
      this.requestUpdate();
    }) ?? null;
  }

  // What the scope can do decides which tabs are listed.
  #watchCapabilities() {
    this.#stopCapabilities?.();
    this.#stopCapabilities = this.context('capabilities')?.subscribe?.(() => this.#syncTabs()) ?? null;
    this.#syncTabs();
  }

  // The tabs the scope can use. When the list differs, the tab bar is written again, and a tab that is no longer
  // listed gives way to the first that is.
  #syncTabs() {
    const spec = this.#spec;
    const next = spec && !this.#section ? usablePanelTabs(spec, this.context('capabilities') ?? null) : NO_TABS;
    const before = this.#tabList;
    if (next.length === before.length && next.every((tab, index) => tab.id === before[index].id && tab.label === before[index].label && tab.icon === before[index].icon)) return;
    this.#tabList = next.length ? Object.freeze(next) : NO_TABS;
    if (this.#shown && !next.some((tab) => tab.id === this.#shown)) this.#needsPaint = true;
    this.requestUpdate();
  }

  // What the instance shows has changed: the view is asked to follow.
  #watchHelios() {
    this.#heliosWatch?.abort();
    this.#heliosWatch = null;
    const helios = this.context('helios');
    if (!helios) return;
    this.#heliosWatch = new AbortController();
    followReasons(helios, (reason, detail) => {
      // A view class hears every reason and decides what to do. A render function is drawn again, so only for another network.
      if (this.#viewInstance || reason === 'network') this.refresh(reason, detail);
    }, this.#heliosWatch.signal);
  }

  // Finds the specification, the section and the names the panel takes from them.
  #resolve() {
    this.#stale = false;
    const view = this.view;
    let spec = null;
    let section = this.section || '';
    let problem = '';
    if (typeof view === 'string') {
      if (view) {
        const found = resolvePanel(this.context('registry')?.panels, view);
        if (found) {
          spec = found.spec;
          section ||= found.section ?? '';
        } else {
          problem = this.t('panel.noView', { id: view });
        }
      }
    } else if (view) {
      if (view === this.#source && this.#spec) {
        spec = this.#spec;
      } else {
        try {
          spec = normalizePanelSpec(view);
        } catch (error) {
          console.error(error);
          problem = error.message;
        }
      }
    }
    if (spec && section && !Object.hasOwn(spec.sections, section)) {
      problem = this.t('panel.noSection', { name: spec.name, section });
    }
    const changed = spec !== this.#spec || section !== this.#section || problem !== this.#problem;
    this.#source = view;
    if (!changed) return;
    if (spec?.id !== this.#spec?.id) {
      this.#ownImplicit?.dispose();
      this.#ownImplicit = null;
    }
    if (spec?.view !== this.#spec?.view) {
      this.#viewInstance?.remove?.();
      this.#viewInstance = null;
    }
    const hadView = Boolean(this.#spec) || Boolean(this.#problem);
    this.#spec = spec;
    this.#section = section;
    this.#problem = problem;
    this.#adopted = null;
    this.#tabList = spec && !section ? Object.freeze(usablePanelTabs(spec, this.context('capabilities') ?? null)) : NO_TABS;
    if (spec || problem || hadView) this.#needsPaint = true;
    if (!spec) return;
    const entry = section ? spec.sections[section] : null;
    if (!isExplicit(this, 'heading')) setInternal(this, 'heading', entry?.name ?? spec.name);
    if (!isExplicit(this, 'icon')) setInternal(this, 'icon', spec.icon ?? '');
    if (!isExplicit(this, 'panelId')) setInternal(this, 'panelId', section || spec.id);
    if (!isExplicit(this, 'width')) setInternal(this, 'width', clampPanelWidth(spec.width ?? PANEL_DEFAULT_WIDTH));
  }

  // The first of: the tab asked for or shown, the spec's open tab, the first tab.
  #targetTab() {
    const spec = this.#spec;
    if (this.#section) return null;
    const remembered = this.tab || spec.openTab || '';
    let resolved = remembered;
    if (typeof spec.resolveTab === 'function') {
      resolved = spec.resolveTab(remembered, {
        helios: this.context('helios') ?? undefined,
        settings: this.context('settings') ?? null,
        panel: this,
      }) ?? remembered;
    }
    // A tab the scope cannot use is not shown: the first that it can use is.
    const listed = this.#tabList;
    return listed.some((tab) => tab.id === resolved) ? resolved : listed[0]?.id ?? Object.keys(spec.tabs)[0];
  }

  // Attributes, the header and the names: cheap, and only what differs is written.
  #syncChrome() {
    const header = this.#header;
    const spec = this.#spec;
    this.setAttribute('data-dock', this.dock);
    this.toggleAttribute('data-pinned', this.pinned);
    this.toggleAttribute('data-collapsed', this.collapsed);
    const row = this.dock === 'top' || this.dock === 'bottom';
    const inSheet = this.dock === 'sheet';
    // The lowest size of a phone sheet shows the title row only, as a collapsed panel does.
    const folded = foldedPanel(this);
    this.#content.toggleAttribute('data-row', row);
    // In a side dock the panel is as tall as its content and the column of the dock scrolls: a wheel over the panel must reach it.
    this.#content.chain = this.dock === 'left' || this.dock === 'right';
    this.#content.hidden = folded;
    // In a sheet the title row resizes the sheet.
    header.toggleAttribute('data-sheet', inSheet && this.sheetSize !== '');

    // A folded panel shows its header only, without tabs.
    const tabs = folded ? NO_TABS : this.#tabList;
    const tabbed = tabs.length > 1 && this.header !== 'none';
    header.heading = this.heading;
    header.icon = this.icon;
    header.iconPath = spec?.iconPath ?? '';
    header.headingLevel = this.headingLevel;
    header.controls = this.#content;
    header.tabs = tabs;
    if (this.#shown) header.tab = this.#shown;
    header.inlineAllowed = row;
    header.movable = this.movable;
    header.mode = this.header === 'tabs' ? 'tabs' : 'full';
    header.hidden = this.header === 'none' || (this.header === 'tabs' && !tabbed);
    this.#syncActions();

    if (this.#shown) this.setAttribute('data-tab', this.#shown);
    else this.removeAttribute('data-tab');
    if (tabbed && this.#shown) {
      this.#content.setAttribute('role', 'tabpanel');
      this.#content.setAttribute('aria-labelledby', header.tabElementId(this.#shown));
    } else {
      this.#content.removeAttribute('role');
      this.#content.removeAttribute('aria-labelledby');
    }
    this.#syncName();
  }

  #syncActions() {
    const actions = [];
    for (const action of this.constructor.actions ?? []) {
      if (!action?.id || read(action.shown ?? true, this) === false) continue;
      const pressed = read(action.pressed, this);
      actions.push({
        id: action.id,
        icon: read(action.icon, this) ?? '',
        label: read(action.label, this) ?? '',
        hint: read(action.hint, this) ?? '',
        expanded: read(action.expanded, this) ?? null,
        pressed: typeof pressed === 'boolean' ? pressed : null,
      });
    }
    // The header gets a new list only when a button would differ.
    const signature = JSON.stringify(actions);
    if (signature === this.#actionSignature) return;
    this.#actionSignature = signature;
    this.#header.actions = actions;
  }

  // The panel is a region named by its title.
  #syncName() {
    if (!this.#header) return;
    const heading = this.heading;
    if (heading && this.header === 'full') {
      this.setAttribute('aria-labelledby', this.#header.titleElement.id);
      this.removeAttribute('aria-label');
    } else {
      this.removeAttribute('aria-labelledby');
      this.setAttribute('aria-label', heading || this.t('panel.untitled'));
    }
  }

  #markFocused() {
    if (this.hasAttribute('data-focus')) return;
    this.setAttribute('data-focus', '');
    this.emit('helios-panel-focus', { panelId: this.panelId });
  }

  #onKeydown(event) {
    // Escape closes an unpinned panel in a window. In a dock it is left to the fields.
    if (event.key !== 'Escape' || event.defaultPrevented || this.dock !== 'float' || this.pinned || !this.closable) return;
    event.preventDefault();
    this.close('escape');
  }

  #onAction(event) {
    const id = event.detail?.id;
    const action = (this.constructor.actions ?? []).find((candidate) => candidate?.id === id);
    if (typeof action?.run !== 'function') return;
    action.run(this, { anchor: this.#header.actionElement(id) });
  }

  #endLifetime() {
    const lifetime = this.#lifetime;
    const cleanup = this.#cleanup;
    this.#lifetime = null;
    this.#cleanup = null;
    lifetime?.abort();
    if (cleanup) {
      try {
        cleanup();
      } catch (error) {
        console.error(error);
      }
    }
    this.#builder?.dispose();
    this.#builder = null;
  }

  // Draws a tab: ends the tab shown before, then calls the view.
  #paint(tab) {
    const spec = this.#spec;
    const previous = this.#shown;
    this.#endLifetime();
    this.#needsPaint = false;
    this.#pendingRefresh = false;
    const lifetime = new AbortController();
    this.#lifetime = lifetime;
    this.#shown = tab;
    if (tab) setInternal(this, 'tab', tab);
    this.#syncChrome();
    this.#placeholders.clear();
    this.#body.maxColumns = !this.#section && panelTabHasColumns(spec, tab) ? 0 : 1;
    // A control of the tab that goes away may have focus ("Browse 12 nodes" shows the Nodes tab).
    const focusInside = this.#body.contains(activeElementOf(this));
    const release = this.#holdHeight();
    this.#body.replaceChildren();
    this.#builder = new SettingsBuilder({
      settings: this.context('settings') ?? null,
      owner: spec.id,
      keys: Array.isArray(spec.keys) ? spec.keys : null,
      implicit: this.implicit ?? (this.#ownImplicit ??= new ImplicitSettings()),
      registry: this.context('registry') ?? undefined,
      document: this.ownerDocument,
    });
    let result;
    try {
      result = this.#draw(spec, tab, lifetime.signal);
    } catch (error) {
      this.#fail(error, lifetime);
    }
    if (typeof result?.then === 'function') {
      result.then((cleanup) => this.#drawn(lifetime, cleanup), (error) => this.#fail(error, lifetime)).then(release);
    } else {
      this.#drawn(lifetime, result);
      release();
    }
    // Focus that fell with the old tab goes to the tab shown, which names the new content. (A tab drawn again keeps
    // it to its view, which puts it back on the control that had it.)
    if (focusInside && previous !== tab && !this.contains(activeElementOf(this))) (this.tabBar?.tabElement(tab) ?? firstFocusable(this.#content))?.focus();
    if (previous !== tab) this.emit('helios-tab-change', { tab, previous });
  }

  // A tab that is drawn is empty for a moment, and its rows get their height when they update. What scrolls
  // around the panel (the column of a dock that holds several panels) would lose its place meanwhile and end at
  // its start. So the body keeps the height it had until the new tab has its own. Returns what ends the hold.
  #holdHeight() {
    this.#releaseHeight?.();
    const body = this.#body;
    const height = body.getBoundingClientRect().height;
    if (!(height > 0)) return () => {};
    body.style.minBlockSize = `${height}px`;
    let held = true;
    const end = () => {
      if (!held) return;
      held = false;
      if (this.#releaseHeight === end) this.#releaseHeight = null;
      body.style.minBlockSize = '';
    };
    this.#releaseHeight = end;
    // Called when the tab is drawn: the hold ends once the rows have updated and a frame has placed them.
    return () => {
      if (!held) return;
      const pending = [...body.querySelectorAll('.helios-setting, .helios-setting-group, .helios-disclosure')]
        .map((element) => element.updateComplete).filter((promise) => typeof promise?.then === 'function');
      const view = this.ownerDocument.defaultView;
      Promise.all(pending).then(() => view.requestAnimationFrame(end), end);
    };
  }

  #draw(spec, tab, signal) {
    const context = this.createContext(tab, signal);
    if (this.#section) return this.#drawSection(spec, context);
    if (spec.view) {
      return this.#view(spec).activate({ tab, signal, params: context.params, body: context.body, panel: this, ui: context.ui });
    }
    if (spec.render) return spec.render(context);
    this.#schemaView ??= this.el(HeliosSettingsView);
    this.#schemaView.schema = spec.schema;
    // A panel that declares no tabs shows every section.
    this.#schemaView.tab = tab === MAIN_TAB && spec.tabs[MAIN_TAB] === spec.name ? '' : tab;
    context.body.append(this.#schemaView);
    return undefined;
  }

  // One section alone: the group the owner handed over, else one drawn here.
  #drawSection(spec, context) {
    const id = this.#section;
    const { body, signal } = context;
    if (this.#adopted) {
      body.append(this.#adopted);
      return undefined;
    }
    const place = (group) => {
      if (signal.aborted) return;
      if (!(group instanceof HeliosSettingGroup)) {
        body.replaceChildren(this.el('p', { class: 'helios-panel__note', text: this.t('panel.noSection', { name: spec.name, section: id }) }));
        return;
      }
      group.headingHidden = true;
      body.replaceChildren(group);
    };
    if (spec.view) {
      const view = this.#view(spec);
      if (typeof view.renderSection === 'function') {
        const group = view.renderSection(id, { signal, body, panel: this, ui: context.ui });
        if (typeof group?.then === 'function') return group.then(place);
        place(group);
        return undefined;
      }
    }
    if (spec.schema && !spec.render && !spec.view) {
      // A schema names its sections: only this one is drawn, without its heading bar.
      const sections = (spec.schema.sections ?? []).filter((section) => section?.id === id).map((section) => ({ ...section, title: '', detachable: false }));
      this.#schemaView ??= this.el(HeliosSettingsView);
      this.#schemaView.schema = { ...spec.schema, sections };
      this.#schemaView.tab = '';
      body.append(this.#schemaView);
      return undefined;
    }
    // The owner may be closed: its tab is drawn into an element that is never
    // shown, the group is taken out, and that draw's lifetime ends.
    const scratch = new AbortController();
    const holder = this.el('div');
    const tab = spec.sections[id].tab;
    const take = (cleanup) => {
      let found = null;
      for (const element of holder.querySelectorAll('*')) {
        if (element instanceof HeliosSettingGroup && element.section === id) {
          found = element;
          break;
        }
      }
      found?.remove();
      scratch.abort();
      if (typeof cleanup === 'function') cleanup();
      place(found);
    };
    let result;
    try {
      const draw = { ...context, body: holder, tab, signal: scratch.signal };
      result = spec.view
        ? this.#view(spec).activate({ tab, signal: scratch.signal, params: context.params, body: holder, panel: this, ui: context.ui })
        : spec.render(draw);
    } catch (error) {
      scratch.abort();
      throw error;
    }
    if (typeof result?.then === 'function') {
      return result.then(take, (error) => {
        scratch.abort();
        throw error;
      });
    }
    take(result);
    return undefined;
  }

  // The instance of a view class. It is kept in the panel, out of sight, so that it finds its context.
  #view(spec) {
    if (this.#viewInstance) return this.#viewInstance;
    const View = spec.view;
    const instance = typeof View.tag === 'string' && View.tag ? this.el(View) : new View();
    if (typeof instance.activate !== 'function') {
      throw new TypeError(`Helios UI: the view of the panel "${spec.id}" has no activate() method.`);
    }
    this.#viewInstance = instance;
    try {
      instance.panel = this;
    } catch {
      // A view may make `panel` read-only and find it on its own.
    }
    if (typeof instance.nodeType === 'number') {
      instance.hidden = true;
      this.append(instance);
    }
    return instance;
  }

  #drawn(lifetime, cleanup) {
    if (lifetime.signal.aborted) {
      // The tab went while its view was still drawing.
      if (typeof cleanup === 'function') cleanup();
      return;
    }
    if (typeof cleanup === 'function') this.#cleanup = cleanup;
    if (!this.#section) {
      for (const id of this.#lent.keys()) this.#handOver(id);
    }
    if (this.#scrollBack) {
      // What was drawn is placed now, not at the end of the task, so that it has its height.
      this.#body.fit();
      this.#content.scroller.scrollTop = this.#scrollBack;
      this.#scrollBack = 0;
    }
  }

  #fail(error, lifetime) {
    if (lifetime.signal.aborted) return;
    const what = this.#section ? `its section "${this.#section}"` : `its tab "${this.#shown}"`;
    console.error(`Helios UI: the panel "${this.#spec?.id}" could not show ${what}.`, error);
    this.#scrollBack = 0;
    this.#body.maxColumns = 1;
    this.#body.replaceChildren(this.renderError(error));
  }

  // `data-panel-id`, the 0.12 attribute hosts select by, follows `panelId`, unless it holds a value the host wrote
  // (the 0.12 id a factory gave the panel).
  #writePanelIdAttribute() {
    const current = this.getAttribute('data-panel-id');
    if (current !== null && current !== this.#panelIdWritten) return;
    const id = this.panelId || null;
    if (id === current) return;
    if (id) this.setAttribute('data-panel-id', id);
    else this.removeAttribute('data-panel-id');
    this.#panelIdWritten = id;
  }

  #showNote() {
    if (!this.#problem) return;
    this.#endLifetime();
    this.#shown = null;
    this.#body.maxColumns = 1;
    this.#body.replaceChildren(this.el('p', { class: 'helios-panel__note', text: this.#problem }));
  }

  #redraw() {
    if (!this.#pendingRefresh || !this.isConnected || !this.opened || this.collapsed || !this.#spec) return;
    // The place in the content is kept when what is drawn is tall enough.
    this.#scrollBack = this.#content.scroller.scrollTop;
    this.show();
  }

  // Ends the loan of a section. The group returns when its row is still in this panel.
  #takeBack(id) {
    const panel = this.#lent.get(id);
    if (!panel) return false;
    this.#lent.delete(id);
    if (panel.#lender === this) panel.#lender = null;
    const placeholder = this.#placeholders.get(id);
    this.#placeholders.delete(id);
    const group = panel.#adopted;
    if (!placeholder?.parentNode || !group) {
      placeholder?.remove();
      return false;
    }
    panel.#adopted = null;
    group.headingHidden = false;
    placeholder.replaceWith(group);
    return true;
  }

  // Moves the group of a lent section to the panel that shows it, with a row in its place.
  #handOver(id) {
    const panel = this.#lent.get(id);
    const entry = this.#spec?.sections?.[id];
    if (!panel || !entry || this.#section || entry.tab !== this.#shown) return false;
    if (this.#placeholders.get(id)?.parentNode) return false;
    const group = this.sectionElement(id);
    if (!group) return false;
    const placeholder = this.renderSectionPlaceholder(id, entry, panel);
    group.replaceWith(placeholder);
    this.#placeholders.set(id, placeholder);
    panel.adoptSection(group);
    return true;
  }
}
