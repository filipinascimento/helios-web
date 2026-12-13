/**
 * `HeliosView`: the class behind the content of a panel. A panel creates one
 * view and asks it to draw a tab; a host can mount a view on its own.
 *
 * Layer 4: views. Specification: docs/ui/spec/11_views_project_and_data.md, section 1.
 */

import { HeliosButton } from '../components/controls/HeliosButton.js';
import { HeliosSettingGroup } from '../components/settings/HeliosSettingGroup.js';
import { ImplicitSettings, SettingsBuilder } from '../components/settings/SettingsBuilder.js';
import { focusableElements } from '../core/focus.js';
import { HeliosElement } from '../core/HeliosElement.js';
import { followReasons } from '../core/reasons.js';
import { setInternal } from '../core/properties.js';
import { frameThrottle } from '../core/timing.js';
import { viewStyles } from './HeliosView.styles.js';

/** The tab of a view that declares none. */
const MAIN_TAB = 'main';

/** How long a tab that is still being drawn shows nothing before it says so, in milliseconds. */
const LOADING_DELAY = 150;

/** The reasons a view draws its tab again for, unless it names its own. */
const DEFAULT_REFRESH_ON = Object.freeze(['network', 'capabilities']);

// 'camera' gives 'Camera', 'node-styles' gives 'NodeStyles': the middle of a method name.
function pascal(id) {
  return String(id).split(/[^A-Za-z0-9]+/).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join('');
}

// What a draw method returned, as a list of nodes.
function nodesOf(result, into = []) {
  if (Array.isArray(result)) {
    for (const item of result) nodesOf(item, into);
  } else if (result != null && result !== false && typeof result === 'object' && typeof result.nodeType === 'number') {
    into.push(result);
  }
  return into;
}

// The groups among the nodes and inside them, each once.
function groupsIn(nodes) {
  const found = [];
  for (const node of nodes) {
    if (node instanceof HeliosSettingGroup) found.push(node);
    if (typeof node.querySelectorAll === 'function') {
      for (const inner of node.querySelectorAll('.helios-setting-group')) {
        if (inner instanceof HeliosSettingGroup) found.push(inner);
      }
    }
  }
  return found;
}

/**
 * @typedef {object} ViewDrawContext
 * @property {AbortSignal} signal - Aborts when another tab is shown, the tab is drawn again, or the view leaves the page.
 * @property {string} tab - The tab that is drawn.
 * @property {object} params - What `open` was given for the view.
 * @property {HeliosView} view - The view.
 * @property {object | null} panel - The panel that holds the view, or `null`.
 * @property {object | undefined} helios - The Helios instance of the scope.
 * @property {object | null} settings - The settings store of the scope.
 */

/**
 * The class behind the content of a panel.
 *
 * A subclass describes its panel with static members (`id`, `title`, `tabs`,
 * `sections`, ...) and writes one method per tab: `render<Tab>Tab(ui, context)`
 * for the tab with that id in Pascal case (`renderCameraTab` for `camera`), or
 * `renderContent(ui, context)` for a view without tabs. A method returns an
 * element, an array of elements, or a promise of either; `ui` is the settings
 * builder. By convention each group has a method of its own
 * (`render<Group>Group`), so that a subclass replaces one group and keeps the
 * rest.
 *
 * Registered with `registry.panels.register(ViewClass)`, the class gives a
 * panel. Placed in a page inside a `<helios-scope>`, with a `tab` attribute,
 * the view draws that tab in itself.
 *
 * A bound control follows its key by itself. A view is drawn again only when
 * its structure may differ: `refresh(reason)` draws the active tab again for
 * the reasons in `static refreshOn`, at most once per frame, never while it
 * is hidden, and keeps the scroll position, the open folds and the focus.
 *
 * @abstract
 * @public
 * @example
 * class HubsView extends HeliosView {
 *   static tag = 'lab-hubs-view';
 *   static id = 'lab.hubs';
 *   static title = 'Hubs';
 *   static tabs = { settings: 'Settings' };
 *   renderSettingsTab(ui) {
 *     return ui.group('Highlight', ui.setting('lab.highlight.enabled'));
 *   }
 * }
 * registry.panels.register(HubsView);
 */
export class HeliosView extends HeliosElement {
  static abstract = true;

  static styles = [viewStyles];

  /** The panel id. @type {string} */
  static id = '';

  /** The title in the header of the panel. @type {string} */
  static title = '';

  /**
   * The reasons `refresh` draws the active tab again for. A view is given
   * `'network'`, `'attributes'`, `'topology'`, `'selection'`, `'dimension'`
   * and `'editing'` when the Helios instance of its scope says so (by its
   * panel, or by itself when it stands on its own), and `'capabilities'`
   * when what the scope can do changes.
   * @type {readonly string[]}
   */
  static refreshOn = DEFAULT_REFRESH_ON;

  static properties = {
    /** The tab a view outside a panel shows. In a panel the panel chooses. */
    tab: { type: String, default: '' },
  };

  #panel = null;
  #draws = new Map();          // the place a tab was drawn in → { tab, signal }
  #main = null;                // the place of the tab that is shown
  #own = null;                 // outside a panel: { controller, builder, implicit }
  #params = {};
  #stale = false;              // asked to draw again, and not done yet
  #place = null;               // what a redraw puts back: scroll, folds, focus
  #waiting = null;             // watches a hidden place until it is shown
  #warned = new Set();
  #stopCapabilities = null;
  #capabilitiesOf = null;
  #stopDocuments = null;
  #documentsOf = null;
  #stopReasons = null;
  #reasonsOf = null;
  #redrawSoon = frameThrottle(() => this.#redraw());

  // --- what a view reads ------------------------------------------------------

  /** The Helios instance of the scope, or `undefined`. @returns {object | undefined} */
  get helios() {
    return this.context('helios') ?? undefined;
  }

  /** The settings store of the scope. @returns {object | null} */
  get settings() {
    return this.context('settings') ?? null;
  }

  /** The registry of the scope. @returns {import('../core/registry.js').UIRegistry | null} */
  get registry() {
    return this.context('registry') ?? null;
  }

  /** The workspace the view stands in, or `null` in a scope of a host. @returns {HTMLElement | null} */
  get workspace() {
    return this.closest('.helios-workspace');
  }

  /** The panel that holds the view, or `null` for a view a host placed itself. @returns {object | null} */
  get panel() {
    return this.#panel;
  }

  set panel(value) {
    this.#panel = value ?? null;
    if (this.isConnected) this.#followInstance();
  }

  /**
   * The lifetime of the tab that is shown: it aborts when another tab is
   * shown, when the tab is drawn again, and when the view leaves the page.
   * @returns {AbortSignal}
   */
  get tabSignal() {
    return this.#draws.get(this.#main)?.signal ?? AbortSignal.abort();
  }

  // --- lifecycle --------------------------------------------------------------

  render() {
    // Every view carries the class of the base, whatever its own tag is.
    this.classList.add('helios-view');
  }

  connected() {
    this.#followCapabilities();
    this.#followDocuments();
    this.#followInstance();
  }

  disconnected() {
    this.#redrawSoon.cancel();
    this.#stopWaiting();
    this.#stopCapabilities?.();
    this.#stopCapabilities = null;
    this.#capabilitiesOf = null;
    this.#stopDocuments?.();
    this.#stopDocuments = null;
    this.#documentsOf = null;
    this.#stopReasons?.();
    this.#stopReasons = null;
    this.#reasonsOf = null;
    this.#endOwn();
    this.#draws.clear();
    this.#main = null;
    this.#place = null;
    this.#stale = false;
  }

  contextChanged(key) {
    if (key === 'capabilities') {
      this.#followCapabilities();
      this.refresh('capabilities');
    }
    if (key === 'documents') {
      this.#followDocuments();
      this.refresh('document', { reason: 'documents', id: this.context('documents')?.current?.()?.id ?? null });
    }
    if (key === 'helios') this.#followInstance();
    // A view of its own follows another store or another instance. In a panel the panel draws again.
    if (!this.#panel && (key === 'settings' || key === 'helios' || key === 'registry')) this.requestUpdate();
  }

  // What the view can do may change while it is shown: a network is opened, storage is turned off.
  #followCapabilities() {
    const capabilities = this.context('capabilities') ?? null;
    if (capabilities === this.#capabilitiesOf) return;
    this.#stopCapabilities?.();
    this.#capabilitiesOf = capabilities;
    this.#stopCapabilities = capabilities?.subscribe?.(() => this.refresh('capabilities')) ?? null;
  }

  // The document that is shown may change while the view is shown: another one is opened, this one is renamed,
  // saved, or gets its first network. The detail is the one of `helios-document-change`: `{ reason, id }`.
  #followDocuments() {
    const documents = this.context('documents') ?? null;
    if (documents === this.#documentsOf) return;
    this.#stopDocuments?.();
    this.#stopDocuments = null;
    this.#documentsOf = documents;
    if (typeof documents?.addEventListener !== 'function') return;
    const told = (event) => this.refresh('document', event.detail);
    documents.addEventListener('helios-document-change', told);
    this.#stopDocuments = () => documents.removeEventListener('helios-document-change', told);
  }

  // What the instance shows may change while the view is shown: another network, an attribute, the selection.
  // In a panel the panel tells, as it does for a view that is no element.
  #followInstance() {
    const helios = this.#panel ? null : this.context('helios') ?? null;
    if (helios === this.#reasonsOf) return;
    this.#stopReasons?.();
    this.#reasonsOf = helios;
    this.#stopReasons = helios ? followReasons(helios, (reason, detail) => this.refresh(reason, detail)) : null;
  }

  update(changed) {
    if (this.#panel) return;
    const shown = this.#draws.get(this)?.tab ?? null;
    if (changed.has('tab') || shown === null || this.#own?.settings !== this.settings) this.#drawSelf();
  }

  // --- drawing ----------------------------------------------------------------

  /**
   * Draws a tab. The panel calls it with the place to draw in. Called without
   * `body`, a view in a panel asks its panel to show the tab; a view on its
   * own draws the tab in itself.
   * @param {object} [options]
   * @param {string} [options.tab] - The tab id. Default: the tab that is shown, else the first.
   * @param {AbortSignal} [options.signal] - The lifetime of the tab.
   * @param {object} [options.params] - What `open` was given for the view.
   * @param {Element} [options.body] - Where to draw.
   * @param {object} [options.panel] - The panel that asks.
   * @param {SettingsBuilder} [options.ui] - The settings builder of the panel.
   * @returns {void | Promise<void>} A promise while an async tab is being drawn.
   */
  activate({ tab = null, signal = null, params = null, body = null, panel = null, ui = null } = {}) {
    if (panel) this.#panel = panel;
    if (!body) {
      const wanted = tab ?? (this.tab || null);
      if (this.#panel) {
        // The panel owns the tab and its lifetime: it calls back with the place to draw in.
        this.#panel.show(wanted ?? undefined);
        return undefined;
      }
      if (wanted !== null && wanted !== this.tab) setInternal(this, 'tab', wanted);
      return this.#drawSelf();
    }
    const id = this.#tabId(tab);
    const main = !this.#panel || body === this.#panel.bodyElement;
    if (params) this.#params = params;
    if (main) {
      this.#main = body;
      if (this.tab !== id) setInternal(this, 'tab', id);
    }
    const record = { tab: id, signal: signal ?? this.signal };
    this.#draws.set(body, record);
    record.signal.addEventListener('abort', () => {
      if (this.#draws.get(body) === record) this.#draws.delete(body);
    }, { once: true });
    const builder = ui ?? this.#builder();
    return this.#draw(body, id, record, builder, main);
  }

  /**
   * Draws the active tab again when `reason` is one of `static refreshOn`.
   * A subclass overrides it to react more finely than with a redraw.
   * @param {string} [reason] - `'network'`, `'attributes'`, `'topology'`, `'selection'`, `'dimension'`, `'editing'`, `'capabilities'`, `'document'`, or a reason of the host's.
   * @param {unknown} [detail]
   */
  // eslint-disable-next-line no-unused-vars
  refresh(reason = '', detail = undefined) {
    if (this.constructor.refreshOn.includes(reason)) this.redraw();
  }

  /**
   * Draws the active tab again: at most once per frame, and not while the
   * view is hidden (it is drawn when it is shown again). The scroll
   * position, the open folds and the focused control are kept.
   */
  redraw() {
    if (!this.#main || !this.#draws.has(this.#main)) return;
    this.#stale = true;
    this.#redrawSoon();
  }

  /**
   * The element of one section, without the rest of its tab. The default
   * calls `render<Section>Group(ui, context)` when the view has that method,
   * and otherwise draws the section's tab apart and takes the group out.
   * @param {string} id - A section id of `static sections`.
   * @param {object} [options]
   * @param {AbortSignal} [options.signal]
   * @param {SettingsBuilder} [options.ui] - The settings builder of the panel that shows the section.
   * @returns {HeliosSettingGroup | null | Promise<HeliosSettingGroup | null>} `null` when the tab draws no group with that id.
   */
  renderSection(id, { signal = null, ui = null } = {}) {
    const entry = this.constructor.sections?.[id];
    if (!entry) return null;
    const lifetime = signal ?? this.signal;
    const builder = ui ?? this.#builder();
    const context = this.createDrawContext(entry.tab, lifetime);
    const method = this[`render${pascal(id)}Group`];
    if (typeof method === 'function') {
      const direct = method.call(this, builder, context);
      const pick = (result) => nodesOf(result).find((node) => node instanceof HeliosSettingGroup) ?? null;
      return typeof direct?.then === 'function' ? direct.then(pick) : pick(direct);
    }
    const take = (nodes) => {
      const found = groupsIn(nodes).find((group) => group.section === id) ?? null;
      found?.remove();
      return found;
    };
    const drawn = this.#content(entry.tab, builder, context);
    return typeof drawn?.then === 'function' ? drawn.then(take) : take(drawn);
  }

  /**
   * What a draw method receives after the builder. A subclass adds services of its own.
   * @protected
   * @param {string} tab
   * @param {AbortSignal} signal
   * @returns {ViewDrawContext}
   */
  createDrawContext(tab, signal) {
    return { signal, tab, params: this.#params, view: this, panel: this.#panel, helios: this.helios, settings: this.settings };
  }

  /**
   * Runs a function now, and again after each change of one of some
   * settings, until a signal aborts. It is how a tab shows, hides or fills a
   * part in place when another setting says so, without being drawn again.
   * @protected
   * @param {string[]} keys - State keys of the scope's store.
   * @param {(get: (key: string) => unknown) => void} run - Given a function that reads a key.
   * @param {AbortSignal} signal - The lifetime of the draw: the one a draw method receives.
   * @example
   * renderEdgesGroup(ui, { signal }) {
   *   const timing = ui.more('Timing', ui.setting('lab.edges.probe'));
   *   this.watch(['lab.edges.adaptive'], (get) => { timing.hidden = !get('lab.edges.adaptive'); }, signal);
   *   return ui.group('Edges', ui.setting('lab.edges.adaptive'), timing);
   * }
   */
  watch(keys, run, signal) {
    if (signal?.aborted) return;
    const settings = this.settings;
    const get = (key) => settings?.get?.(key);
    const call = () => { if (!signal?.aborted) run(get); };
    const stops = typeof settings?.subscribe === 'function' ? keys.map((key) => settings.subscribe(key, call)) : [];
    signal?.addEventListener('abort', () => { for (const stop of stops) stop(); }, { once: true });
    call();
  }

  /**
   * What a view on its own shows when its tab threw. In a panel the panel shows the error.
   * @protected
   * @param {unknown} error
   * @returns {HTMLElement}
   */
  renderError(error) {
    const retry = this.el(HeliosButton, { label: this.t('panel.retry') });
    retry.addEventListener('helios-press', () => this.#drawSelf());
    return this.el('div', { class: 'helios-view__error', role: 'alert' },
      this.el('p', { class: 'helios-view__error-title', text: this.t('view.error') }),
      this.el('p', { class: 'helios-view__error-message', text: error?.message ? String(error.message) : String(error) }),
      retry);
  }

  // --- private ----------------------------------------------------------------

  #name() {
    return this.constructor.title || this.constructor.id || this.localName;
  }

  // A tab id the view has: the one asked for, else the one it opens at, else the first.
  #tabId(tab) {
    const tabs = this.constructor.tabs;
    const ids = tabs && typeof tabs === 'object' ? Object.keys(tabs) : [];
    if (!ids.length) return MAIN_TAB;
    if (tab && ids.includes(tab)) return tab;
    const first = this.constructor.openTab;
    return first && ids.includes(first) ? first : ids[0];
  }

  // Outside a panel the view has a builder of its own.
  #builder() {
    const settings = this.settings;
    if (this.#own && this.#own.settings !== settings) this.#endOwn();
    if (!this.#own) {
      const implicit = new ImplicitSettings();
      const View = this.constructor;
      this.#own = {
        settings,
        implicit,
        controller: null,
        builder: new SettingsBuilder({
          settings,
          owner: View.id,
          keys: Array.isArray(View.keys) ? View.keys : null,
          implicit,
          registry: this.registry ?? undefined,
          document: this.ownerDocument,
        }),
      };
    }
    return this.#own.builder;
  }

  #endOwn() {
    const own = this.#own;
    if (!own) return;
    this.#own = null;
    own.controller?.abort();
    own.builder.dispose();
    own.implicit.dispose();
  }

  // A view on its own: the tab is drawn in the view itself.
  #drawSelf() {
    if (!this.isConnected || this.#panel) return undefined;
    const builder = this.#builder();
    this.#own.controller?.abort();
    const controller = new AbortController();
    this.#own.controller = controller;
    const id = this.#tabId(this.tab || null);
    this.#main = this;
    const record = { tab: id, signal: controller.signal };
    this.#draws.set(this, record);
    this.replaceChildren();
    let result;
    try {
      result = this.#draw(this, id, record, builder, true);
    } catch (error) {
      this.#failed(error, record);
      return undefined;
    }
    if (typeof result?.then === 'function') return result.catch((error) => this.#failed(error, record));
    return undefined;
  }

  #failed(error, record) {
    if (record.signal.aborted || this.#draws.get(this) !== record) return;
    // eslint-disable-next-line no-console
    console.error(`Helios UI: the view "${this.constructor.id || this.localName}" could not show its tab "${record.tab}".`, error);
    this.#place = null;
    this.replaceChildren(this.renderError(error));
  }

  // Fills a place with a tab. A tab that takes time says so after a moment, and is dropped when its lifetime ended.
  #draw(body, tab, record, builder, main) {
    const context = this.createDrawContext(tab, record.signal);
    const missing = this.#missing();
    if (missing) {
      body.append(this.el('p', { class: 'helios-view__note', text: missing }));
      if (main) this.#restorePlace(body, tab);
      return undefined;
    }
    const drawn = this.#content(tab, builder, context);
    const current = () => !record.signal.aborted && this.#draws.get(body) === record;
    const place = (nodes) => {
      if (!current()) return;
      body.replaceChildren(...nodes);
      if (main) this.#restorePlace(body, tab);
    };
    if (typeof drawn?.then !== 'function') {
      place(drawn);
      return undefined;
    }
    const view = this.ownerDocument.defaultView;
    const timer = view.setTimeout(() => {
      if (current()) body.replaceChildren(this.el('p', { class: 'helios-view__note', role: 'status', text: this.t('view.loading') }));
    }, LOADING_DELAY);
    record.signal.addEventListener('abort', () => view.clearTimeout(timer), { once: true });
    return drawn.then((nodes) => {
      view.clearTimeout(timer);
      place(nodes);
    }, (error) => {
      view.clearTimeout(timer);
      // A tab that was left while it was drawn has nothing to report.
      if (!current()) return;
      throw error;
    });
  }

  // What a tab shows: the groups of the view, then what was added to the panel, without what was hidden.
  #content(tab, builder, context) {
    const name = tab === MAIN_TAB && !this.constructor.tabs ? 'renderContent' : `render${pascal(tab)}Tab`;
    const method = typeof this[name] === 'function' ? this[name] : (tab === MAIN_TAB ? this.renderContent : null);
    if (typeof method !== 'function') {
      throw new TypeError(`Helios UI: the view "${this.constructor.id || this.localName}" has no method ${name}(ui, context) for its tab "${tab}".`);
    }
    const result = method.call(this, builder, context);
    const finish = (value) => this.#arrange(nodesOf(value), tab, builder, context);
    return typeof result?.then === 'function' ? result.then(finish) : finish(result);
  }

  // Places the contributions of the registry beside the groups they name, and takes out the hidden groups.
  #arrange(nodes, tab, builder, context) {
    const id = this.constructor.id;
    const panels = this.registry?.panels ?? null;
    const capabilities = this.context('capabilities') ?? null;
    const added = typeof panels?.contributions === 'function' ? panels.contributions(id, tab) : [];
    for (const contribution of added) {
      if (contribution.requires?.length && capabilities && !capabilities.allows(contribution.requires)) continue;
      const made = nodesOf(contribution.render({ ...context, ui: builder, body: null }));
      if (!made.length) continue;
      const anchor = contribution.before ?? contribution.after ?? '';
      const target = anchor ? groupsIn(nodes).find((group) => group.resolvedGroupId === anchor) ?? null : null;
      if (anchor && !target) {
        const key = `${contribution.id}:${anchor}`;
        if (!this.#warned.has(key)) {
          this.#warned.add(key);
          // eslint-disable-next-line no-console
          console.warn(`Helios UI: the contribution "${contribution.id}" names the group "${anchor}", which the tab "${tab}" of "${id}" does not draw. It is placed at the end.`);
        }
      }
      if (!target) {
        nodes.push(...made);
        continue;
      }
      const index = nodes.indexOf(target);
      const before = contribution.before != null;
      if (index >= 0) nodes.splice(before ? index : index + 1, 0, ...made);
      else if (before) target.before(...made);
      else target.after(...made);
    }
    const hidden = typeof panels?.configuration === 'function' ? panels.configuration(id)?.hiddenGroups ?? [] : [];
    if (!hidden.length) return nodes;
    const kept = [];
    for (const node of nodes) {
      if (node instanceof HeliosSettingGroup && hidden.includes(node.resolvedGroupId)) continue;
      for (const inner of groupsIn([node])) {
        if (inner !== node && hidden.includes(inner.resolvedGroupId)) inner.remove();
      }
      kept.push(node);
    }
    return kept;
  }

  // What the view cannot work without, as a sentence; `''` when nothing is missing.
  #missing() {
    const requires = this.constructor.requires;
    const capabilities = this.context('capabilities') ?? null;
    if (!requires?.length || !capabilities || capabilities.allows(requires)) return '';
    const name = this.#name();
    const needsNetwork = requires.some((capability) => (capability === 'network' || capability === 'helios') && !capabilities.has(capability));
    return this.t(needsNetwork ? 'view.needsNetwork' : 'view.unavailable', { name });
  }

  // --- drawing again ----------------------------------------------------------

  #redraw() {
    if (!this.#stale || !this.isConnected) return;
    const body = this.#main;
    const record = body ? this.#draws.get(body) : null;
    if (!record) {
      this.#stale = false;
      return;
    }
    if (this.#hidden()) {
      this.#waitUntilShown();
      return;
    }
    this.#stopWaiting();
    this.#stale = false;
    this.#place = this.#recordPlace(body, record.tab);
    if (this.#panel) this.#panel.show();
    else this.#drawSelf();
  }

  // The element whose box says whether the view can be seen.
  #frame() {
    return this.#panel?.contentElement ?? this;
  }

  #hidden() {
    const panel = this.#panel;
    if (panel && (panel.collapsed || panel.opened === false)) return true;
    const box = this.#frame().getBoundingClientRect();
    return box.width <= 0 || box.height <= 0;
  }

  // A hidden view that was asked to draw again does so when it has a box again.
  #waitUntilShown() {
    if (this.#waiting) return;
    const View = this.ownerDocument.defaultView;
    const observer = new View.ResizeObserver(() => {
      if (this.#stale && !this.#hidden()) this.#redrawSoon();
    });
    observer.observe(this.#frame());
    if (this.#panel && this.#panel !== this.#frame()) observer.observe(this.#panel);
    this.#waiting = observer;
  }

  #stopWaiting() {
    this.#waiting?.disconnect();
    this.#waiting = null;
  }

  // Where the user is in the tab: how far each part is scrolled, which folds are open, and what has focus.
  #recordPlace(body, tab) {
    const scrollers = this.#scrollers(body).map((scroller) => [scroller.scrollLeft, scroller.scrollTop]);
    const folds = new Map();
    for (const fold of body.querySelectorAll('.helios-disclosure')) folds.set(this.#foldKey(fold), Boolean(fold.isOpen ?? fold.open));
    let focus = null;
    const active = this.ownerDocument.activeElement;
    if (active && body.contains(active)) {
      const setting = active.closest('.helios-setting');
      const group = active.closest('.helios-setting-group');
      if (setting?.key) {
        focus = { key: setting.key, index: Math.max(0, focusableElements(setting).indexOf(active)) };
      } else if (group) {
        focus = { group: group.resolvedGroupId ?? '', index: Math.max(0, focusableElements(group).indexOf(active)) };
      } else {
        focus = {};
      }
    }
    return { tab, scrollers, folds, focus };
  }

  #restorePlace(body, tab) {
    const place = this.#place;
    this.#place = null;
    if (!place || place.tab !== tab) return;
    for (const fold of body.querySelectorAll('.helios-disclosure')) {
      const was = place.folds.get(this.#foldKey(fold));
      if (was !== undefined && Boolean(fold.isOpen ?? fold.open) !== was) fold.open = was;
    }
    const scroll = () => {
      // What was drawn is placed now, so that it has its height before it is scrolled.
      body.fit?.();
      const scrollers = this.#scrollers(body);
      if (scrollers.length === place.scrollers.length) {
        scrollers.forEach((scroller, index) => {
          const [left, top] = place.scrollers[index];
          if (scroller.scrollLeft !== left) scroller.scrollLeft = left;
          if (scroller.scrollTop !== top) scroller.scrollTop = top;
        });
      } else if (scrollers[0] && place.scrollers[0]) {
        scrollers[0].scrollTop = place.scrollers[0][1];
      }
    };
    scroll();
    // The rows build their controls when they update: the place is put back again when they have, and focus with it.
    const record = this.#draws.get(body);
    const pending = [...body.querySelectorAll('.helios-setting, .helios-setting-group, .helios-disclosure')]
      .map((element) => element.updateComplete).filter((promise) => typeof promise?.then === 'function');
    Promise.all(pending).then(() => {
      if (!this.isConnected || this.#draws.get(body) !== record || record?.signal.aborted) return;
      scroll();
      this.#restoreFocus(body, tab, place);
    });
  }

  #restoreFocus(body, tab, place) {
    if (!place.focus) return;
    // The user went elsewhere meanwhile: focus stays where they put it.
    const active = this.ownerDocument.activeElement;
    if (active && active !== this.ownerDocument.body && !body.contains(active) && !this.#frame().contains(active)) return;
    let target = null;
    if (place.focus.key) {
      const setting = [...body.querySelectorAll('.helios-setting')].find((candidate) => candidate.key === place.focus.key) ?? null;
      if (setting) target = focusableElements(setting)[place.focus.index] ?? focusableElements(setting)[0] ?? null;
    } else if (place.focus.group !== undefined) {
      const group = groupsIn([body]).find((candidate) => candidate.resolvedGroupId === place.focus.group) ?? null;
      if (group) target = focusableElements(group)[place.focus.index] ?? null;
    }
    // Focus that has nowhere to return to goes to the tab.
    target ??= this.#panel?.tabBar?.tabElement?.(tab) ?? null;
    target?.focus({ preventScroll: true });
  }

  // The parts that scroll: the one the tab is in, then those inside the tab.
  #scrollers(body) {
    const outer = this.#panel?.contentElement?.scroller ?? null;
    const inner = [...body.querySelectorAll('.helios-scroll-area')].map((area) => area.scroller).filter(Boolean);
    return outer ? [outer, ...inner] : inner;
  }

  // A fold is known by the group it is in and its own name.
  #foldKey(fold) {
    const group = fold.closest('.helios-setting-group');
    return `${group?.resolvedGroupId ?? ''}|${fold.name || fold.heading || ''}`;
  }
}
