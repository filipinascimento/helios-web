import { icon, setIcon } from '../../core/icons.js';
import { HeliosBar } from './HeliosBar.js';
import { layoutRunning, selectionCount } from './canvasActions.js';
import { statusBarStyles } from './HeliosStatusBar.styles.js';

/**
 * An item of the host's in a status bar.
 * @typedef {object} StatusItemSpec
 * @property {string} id - The host's own id: `'lab.sample'`.
 * @property {(context: { helios: object | null, settings: object | null, signal: AbortSignal, t: (key: string, params?: Record<string, unknown>) => string }) => HTMLElement | string} render - What the item shows: a text, or an element. It is called again after a change of what `watch` names; `signal` is aborted before the next call and when the item leaves.
 * @property {string[]} [watch] - As for tools: events of the instance (names with a colon, `'camera:move'`) and settings keys.
 */

/**
 * The states of the document a status bar shows on its save item
 * (13, section 5.3).
 */
export const SAVE_STATES = Object.freeze(['saved', 'dirty', 'draft', 'saving', 'error']);

/** The items of a status bar unless a host names others. */
export const STATUS_ITEMS = Object.freeze(['counts', 'selection', 'save']);

// The built-in facts, and the events of the instance after which each is read again.
const FACTS = Object.freeze({
  counts: Object.freeze(['network:replaced']),
  selection: Object.freeze(['selection:changed', 'network:replaced']),
  layout: Object.freeze(['layout:start', 'layout:stop', 'layout:changed', 'network:replaced']),
});

// The live region is written at most this often, in milliseconds: a drag selection changes the count on every move.
const LIVE_INTERVAL = 250;

// Writes the text of an element into the text node it has: nothing is removed
// from under the pointer, and a reader of the live region hears a change of text.
function setText(element, text) {
  const node = element.firstChild;
  if (node && node.nodeType === 3 && !node.nextSibling) {
    if (node.data !== text) node.data = text;
  } else {
    element.textContent = text;
  }
}

/**
 * A few short facts about the network and the workspace, kept current: how
 * many nodes and edges, how much is selected, and whether the workspace is
 * saved. It stands at the foot of the navigation rail, and works alone in a
 * host's page inside a scope.
 *
 * The counts and the selection are one live region, written at most four
 * times a second. With `compact` the region is not drawn and stays in the
 * page, so that a screen reader still hears a change where there is room for
 * the save item alone. The save item is a button beside it: it shows the
 * state of the document (the context `documents`) and saves it, and its name
 * begins with the word it shows ("Unsaved. Save workspace"). Without that
 * context there is no save item.
 *
 * @public
 * @example
 * <helios-scope id="scope">
 *   <helios-status-bar></helios-status-bar>
 * </helios-scope>
 * @example
 * const bar = document.createElement('helios-status-bar');
 * bar.content = ['counts', 'layout', {
 *   id: 'lab.zoom',
 *   watch: ['camera:move'],
 *   render: ({ helios }) => `Zoom ${helios.cameraPose().zoom.toFixed(1)}`,
 * }];
 */
export class HeliosStatusBar extends HeliosBar {
  static tag = 'helios-status-bar';

  static styles = [statusBarStyles];

  static role = 'group';

  static properties = {
    /**
     * Which items, in order: `'counts'`, `'selection'`, `'save'`, `'layout'`
     * (says "Layout running" while it does), and items of the host
     * (`StatusItemSpec`). Default: `['counts', 'selection', 'save']`. The save
     * item stands before the facts when it is named first, else after them.
     */
    content: { type: Array, attribute: false, default: null },
    /** How the save item shows its word: `'beside'` its icon, or `'stacked'` under it, as in a narrow rail. */
    saveFace: { type: String, attribute: 'save-face', default: 'beside', values: ['beside', 'stacked'] },
    /**
     * Whether the facts are left out of the drawing, for a place with room
     * for the save item alone, as the collapsed navigation rail. They stay in
     * the page as the same live region: a change of the counts or of the
     * selection is announced as in a bar that draws them.
     */
    compact: { type: Boolean, default: false },
  };

  #facts = null;
  #save = null;
  #saveIcon = null;
  #saveWord = null;
  #saveShape = '';
  #releaseTooltips = null;
  #items = new Map();        // id → { id, element, value, spec, abort, text }
  #followed = null;          // what the bar listens to: the instance, its network, the capabilities, the documents
  #stops = [];
  #networkStop = null;
  #watching = new Map();     // a watch entry of the host's items → its stop
  #dirty = new Set();        // the items to read at the next write
  #timer = 0;
  #written = -Infinity;      // when the live region was written last

  /**
   * Builds the items of the bar. Called once, by `render()`.
   * @protected
   * @returns {Node[]}
   */
  renderItems() {
    this.classList.add('helios-status-bar');
    this.#facts = this.el('div', {
      class: 'helios-status-bar__facts',
      role: 'status',
      'aria-live': 'polite',
      'aria-atomic': 'false',
    });
    this.#saveIcon = this.el('span', { class: 'helios-status-bar__save-icon' });
    this.#saveWord = this.el('span', { class: 'helios-status-bar__save-word' });
    this.#save = this.el('button', {
      class: 'helios-status-bar__save',
      type: 'button',
      hidden: true,
      dataset: { barItem: '', itemId: 'save' },
    }, this.#saveIcon, this.#saveWord);
    return [this.#facts, this.#save];
  }

  connected() {
    this.listen(this.#save, 'click', () => this.#runSave());
    // The tooltip of the save item is an attribute: the service of the scope shows it.
    this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
    this.#follow();
  }

  disconnected() {
    this.#unfollow();
    this.ownerDocument.defaultView?.clearTimeout(this.#timer);
    this.#timer = 0;
    for (const item of this.#items.values()) item.abort?.abort();
    this.#releaseTooltips?.();
    this.#releaseTooltips = null;
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (!this.isConnected) return;
    if (key === 'tooltips') {
      this.#releaseTooltips?.();
      this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
    }
    if (['helios', 'capabilities', 'documents', 'settings'].includes(key)) {
      this.#follow();
      this.requestUpdate();
    }
    if (key === 'strings' || key === 'shortcuts' || key === 'commands') this.requestUpdate();
  }

  update(changed) {
    this.dataset.orientation = this.orientation;
    // Not drawn, and still read: the class every text for a screen reader alone has.
    this.#facts.classList.toggle('helios-visually-hidden', this.compact);
    this.#syncItems();
    this.#rewatch();
    super.update(changed);
    if (!this.label) this.setAttribute('aria-label', this.t('status.label'));
    // The strings may be another language: every item is read again.
    for (const id of this.#items.keys()) this.#dirty.add(id);
    this.#write();
    this.#readSave();
  }

  /**
   * The button that shows the save state.
   * @returns {HTMLButtonElement | null} `null` before the bar was built.
   */
  get saveElement() {
    return this.#save;
  }

  /**
   * The element of an item.
   * @param {string} id - `'counts'`, `'selection'`, `'layout'`, or the id of a host's item.
   * @returns {HTMLElement | null}
   */
  itemElement(id) {
    return this.#items.get(id)?.element ?? null;
  }

  /**
   * Reads every item again now, without waiting for an event: for a source
   * that has none.
   * @returns {this}
   */
  refresh() {
    for (const id of this.#items.keys()) this.#dirty.add(id);
    this.#write();
    this.#readSave();
    return this;
  }

  // --- the items ----------------------------------------------------------------------

  #content() {
    return (this.content ?? STATUS_ITEMS).filter((entry) => typeof entry === 'string' ? entry === 'save' || Object.hasOwn(FACTS, entry) : typeof entry?.id === 'string' && typeof entry.render === 'function');
  }

  // One element per item, kept while the item stays: a change of `content` builds only what is new.
  #syncItems() {
    const content = this.#content();
    const wanted = content.filter((entry) => entry !== 'save');
    const ids = new Set(wanted.map((entry) => typeof entry === 'string' ? entry : entry.id));
    for (const [id, item] of [...this.#items]) {
      if (ids.has(id)) continue;
      item.abort?.abort();
      item.element.remove();
      this.#items.delete(id);
    }
    let previous = null;
    for (const entry of wanted) {
      const id = typeof entry === 'string' ? entry : entry.id;
      let item = this.#items.get(id);
      if (!item) {
        item = this.#build(id, typeof entry === 'string' ? null : entry);
        this.#items.set(id, item);
        this.#dirty.add(id);
      } else if (item.spec !== (typeof entry === 'string' ? null : entry)) {
        item.spec = typeof entry === 'string' ? null : entry;
        this.#dirty.add(id);
      }
      const after = previous ? previous.nextSibling : this.#facts.firstChild;
      if (after !== item.element) this.#facts.insertBefore(item.element, after);
      previous = item.element;
    }
    this.#facts.toggleAttribute('data-empty', this.#items.size === 0);
    // The save item stands before the facts when it is named first.
    const track = this.#facts.parentNode;
    const first = content[0] === 'save';
    if (first && track.firstElementChild !== this.#save) track.insertBefore(this.#save, this.#facts);
    else if (!first && this.#facts.nextElementSibling !== this.#save) this.#facts.after(this.#save);
  }

  #build(id, spec) {
    const value = this.el('span', { class: 'helios-status-bar__value' });
    const element = this.el('div', { class: 'helios-status-bar__item', dataset: { itemId: id } });
    if (id === 'counts' && !spec) element.append(this.el('span', { class: 'helios-status-bar__heading', dataset: { part: 'heading' } }));
    element.append(value);
    return { id, element, value, spec, abort: null, text: null };
  }

  // What a built-in fact says now.
  #fact(id) {
    const helios = this.context('helios') ?? null;
    const capabilities = this.context('capabilities') ?? null;
    // An empty workspace shows nothing of the network it had.
    const network = capabilities && !capabilities.has('network') ? null : helios?.network ?? null;
    if (id === 'counts') {
      const nodes = network?.nodeCount ?? 0;
      const edges = network?.edgeCount ?? 0;
      return this.t('status.counts', {
        nodes: this.t('status.nodes', { count: nodes, number: nodes.toLocaleString() }),
        edges: this.t('status.edges', { count: edges, number: edges.toLocaleString() }),
      });
    }
    if (id === 'selection') {
      const count = network ? selectionCount(helios).total : 0;
      return this.t('status.selected', { count, number: count.toLocaleString() });
    }
    // The layout: a fact only while it runs.
    return network && typeof helios?.scheduler?.getLayoutState === 'function' && layoutRunning(helios) ? this.t('status.layout.running') : '';
  }

  // Writes the items that changed. Each write is one text node, or one element of the host's.
  #write() {
    const view = this.ownerDocument.defaultView;
    view?.clearTimeout(this.#timer);
    this.#timer = 0;
    this.#written = view?.performance?.now?.() ?? Date.now();
    const dirty = [...this.#dirty];
    this.#dirty.clear();
    for (const id of dirty) {
      const item = this.#items.get(id);
      if (!item) continue;
      if (item.spec) {
        this.#draw(item);
        continue;
      }
      if (id === 'counts') {
        const heading = item.element.firstElementChild;
        const name = this.t('status.network');
        setText(heading, name);
      }
      const text = this.#fact(id);
      if (text === item.text) continue;
      item.text = text;
      setText(item.value, text);
      if (id === 'layout') item.element.hidden = text === '';
    }
  }

  #draw(item) {
    item.abort?.abort();
    item.abort = new AbortController();
    const made = item.spec.render({
      helios: this.context('helios') ?? null,
      settings: this.context('settings') ?? null,
      signal: item.abort.signal,
      t: (key, params) => this.t(key, params),
    });
    if (made && typeof made === 'object' && made.nodeType === 1) {
      if (item.value.firstChild !== made || item.value.childNodes.length !== 1) item.value.replaceChildren(made);
      item.text = null;
      return;
    }
    const text = made == null ? '' : String(made);
    if (text === item.text) return;
    item.text = text;
    setText(item.value, text);
  }

  // The facts are read again soon: at once when the live region was quiet, else when its interval is over.
  #touch(ids) {
    for (const id of ids) this.#dirty.add(id);
    if (!this.rendered || this.#timer) return;
    const view = this.ownerDocument.defaultView;
    const wait = Math.max(0, LIVE_INTERVAL - ((view.performance?.now?.() ?? Date.now()) - this.#written));
    this.#timer = view.setTimeout(() => {
      this.#timer = 0;
      if (this.isConnected) this.#write();
    }, wait);
  }

  // --- what the bar follows -----------------------------------------------------------

  #follow() {
    const helios = this.context('helios') ?? null;
    const capabilities = this.context('capabilities') ?? null;
    const documents = this.context('documents') ?? null;
    const known = this.#followed;
    if (known && known.helios === helios && known.capabilities === capabilities && known.documents === documents) return;
    this.#unfollow();
    this.#followed = { helios, capabilities, documents };
    const on = (type, handler) => {
      if (typeof helios?.on !== 'function') return;
      const stop = helios.on(type, handler);
      this.#stops.push(typeof stop === 'function' ? stop : () => helios.off?.(type, handler));
    };
    const events = new Map();   // an event → the facts read after it
    for (const [id, types] of Object.entries(FACTS)) {
      for (const type of types) events.set(type, [...(events.get(type) ?? []), id]);
    }
    for (const [type, ids] of events) on(type, () => this.#touch(ids));
    // Another network has its own events.
    on('network:replaced', () => this.#followNetwork());
    this.#followNetwork();
    const stopCapabilities = capabilities?.subscribe?.(() => this.#touch(Object.keys(FACTS)));
    if (typeof stopCapabilities === 'function') this.#stops.push(stopCapabilities);
    if (typeof documents?.addEventListener === 'function') {
      const read = () => this.#readSave();
      for (const type of ['helios-save-state', 'helios-document-change']) {
        documents.addEventListener(type, read);
        this.#stops.push(() => documents.removeEventListener(type, read));
      }
    }
    this.#touch(Object.keys(FACTS));
  }

  // Nodes and edges that are added or removed are told by the network itself.
  #followNetwork() {
    this.#networkStop?.();
    this.#networkStop = null;
    const network = this.#followed?.helios?.network ?? null;
    if (typeof network?.on !== 'function') return;
    const stop = network.on('topology:changed', () => this.#touch(['counts', 'selection']));
    if (typeof stop === 'function') this.#networkStop = stop;
  }

  #unfollow() {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    this.#networkStop?.();
    this.#networkStop = null;
    for (const stop of this.#watching.values()) stop?.();
    this.#watching.clear();
    this.#followed = null;
  }

  // The watch lists of the host's items: an entry with a colon is an event of the instance, any other a settings key.
  #rewatch() {
    const wanted = new Map();   // entry → the ids of the items that name it
    for (const item of this.#items.values()) {
      for (const entry of item.spec?.watch ?? []) wanted.set(entry, [...(wanted.get(entry) ?? []), item.id]);
    }
    for (const [entry, stop] of [...this.#watching]) {
      if (wanted.has(entry)) continue;
      stop?.();
      this.#watching.delete(entry);
    }
    const helios = this.context('helios') ?? null;
    const settings = this.context('settings') ?? null;
    for (const entry of wanted.keys()) {
      if (this.#watching.has(entry)) continue;
      // The ids are read when the entry fires: an item added later with the same entry is redrawn too.
      const fire = () => this.#touch([...this.#items.values()].filter((item) => item.spec?.watch?.includes(entry)).map((item) => item.id));
      let stop = null;
      if (entry.includes(':')) {
        if (typeof helios?.on === 'function') {
          const off = helios.on(entry, fire);
          stop = typeof off === 'function' ? off : () => helios.off?.(entry, fire);
        }
      } else if (typeof settings?.subscribe === 'function') {
        stop = settings.subscribe(entry, fire);
      }
      this.#watching.set(entry, stop);
    }
  }

  // --- the save item ------------------------------------------------------------------

  // The state of the document, on the button: its word, its name, its tooltip, its icon and `data-state`.
  #readSave() {
    if (!this.rendered) return;
    const documents = this.context('documents') ?? null;
    const state = SAVE_STATES.includes(documents?.state) ? documents.state : null;
    const shown = state !== null && this.#content().includes('save');
    if (this.#save.hidden === shown) {
      this.#save.hidden = !shown;
      this.refreshItems();
    }
    if (!shown) return;
    const set = (name, value) => { if (this.#save.getAttribute(name) !== value) this.#save.setAttribute(name, value); };
    // The name begins with the word the button shows, and then says what a press does: a user who speaks the
    // word they see reaches the button (WCAG 2.5.3).
    set('aria-label', this.t(`save.${state}.name`));
    set('data-state', state);
    set('data-face', this.saveFace);
    if (state === 'saving') set('aria-busy', 'true');
    else this.#save.removeAttribute('aria-busy');
    const word = this.t(`save.${state}`);
    setText(this.#saveWord, word);
    // A check only when saved; a disk asks for a save.
    const shape = state === 'saved' ? 'check' : 'save';
    if (shape !== this.#saveShape) {
      const icons = this.context('registry')?.icons ?? null;
      if (!this.#saveIcon.firstChild) this.#saveIcon.append(icon(shape, { icons, document: this.ownerDocument }));
      else setIcon(this.#saveIcon.firstChild, shape, { icons });
      this.#saveShape = shape;
    }
    // The tooltip says more than the name: the overlay layer of the scope shows it. It is the description too, so
    // that a screen reader hears what the name leaves out: when the workspace was saved, and the shortcut.
    const hint = this.#saveHint(state);
    set('data-helios-tooltip', hint);
    set('data-helios-tooltip-kind', 'hint');
    set('aria-description', hint);
  }

  // What the tooltip of the save item says, with the shortcut of the command.
  #saveHint(state) {
    const stamp = state === 'saved' ? this.context('documents')?.current?.()?.saved?.modified : null;
    const hint = stamp ? this.t('save.saved.hint.at', { time: new Date(stamp).toLocaleTimeString() }) : this.t(`save.${state}.hint`);
    const face = this.context('shortcuts')?.faceOf?.('workspace.save') ?? '';
    return face ? this.t('tool.hint', { label: hint, shortcut: face }) : hint;
  }

  // Saving goes through the command of the workspace where the scope has it, so that everything that saves does
  // the same; a bar that stands alone asks the documents.
  #runSave() {
    const commands = this.context('commands') ?? null;
    if (commands?.has?.('workspace.save')) {
      // A command that fails is reported where the commands are.
      commands.run('workspace.save', { source: this }).catch(() => {});
      return;
    }
    const documents = this.context('documents') ?? null;
    if (typeof documents?.save === 'function') Promise.resolve().then(() => documents.save()).catch(() => {});
  }
}
