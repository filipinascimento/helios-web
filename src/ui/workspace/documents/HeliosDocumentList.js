/**
 * `HeliosDocumentList`: the documents of a workspace and the examples it
 * offers, as the drawer of the workspace switch shows them, and as a home
 * page by itself.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 7.
 * Mockup: `homeView` and `workspaceRow`, concepts/workspace/studio/home-view.js
 * lines 112 to 177; styles in workspace.css lines 3 to 21.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { icon } from '../../core/icons.js';
import { HeliosButton } from '../../components/controls/HeliosButton.js';
import { createDocumentGlyph, updateDocumentGlyph } from './documentGlyph.js';
import { documentGlyphStyles } from './documentGlyph.styles.js';
import { availableExamples, documentCounts, orderDocuments } from './documentOrder.js';
import { documentListStyles } from './HeliosDocumentList.styles.js';

const isController = (value) => Boolean(value) && typeof value.list === 'function';

/**
 * The list of the documents (workspaces) on this device, the current one
 * first and the others newest first, with the examples not opened yet and
 * the buttons "New workspace…" and "Open file…".
 *
 * A row is one button "Open {name}" holding the glyph, the name and the
 * counts of nodes and edges, and the word "Current" for the current
 * document; beside it a button "Manage {name}". The list only says what was
 * chosen, with events: in a workspace the workspace switch handles them; a
 * host that uses the list alone listens to them.
 *
 * The rows are keyed by document id: a rename or a save patches one row.
 * The list is read from the controller when the element is attached, and
 * again on each `helios-document-change` of the controller and each change
 * the catalogue reports (`catalog.subscribe`, another tab) while attached.
 *
 * @public
 * @fires helios-document-open - `{ id }`: the row of a document was chosen.
 * @fires helios-document-manage - `{ id }`: the "Manage" button of a document was pressed.
 * @fires helios-document-new - `{}`: "New workspace…" was pressed.
 * @fires helios-document-import - `{}`: "Open file…" was pressed.
 * @fires helios-example-open - `{ id, example }`: the row of an example was chosen; `example` is the `ExampleSpec`.
 * @example
 * const list = document.createElement('helios-document-list');
 * list.documents = ui.documents;
 * list.addEventListener('helios-document-open', (event) => ui.documents.open(event.detail.id));
 * home.append(list);
 */
export class HeliosDocumentList extends HeliosElement {
  static tag = 'helios-document-list';

  static styles = [documentGlyphStyles, documentListStyles];

  static properties = {
    /**
     * The documents to list: a `DocumentController`, or any object with
     * `list()`, `current()` and, to be followed, `addEventListener`.
     * `null`: the controller of the context `documents`.
     */
    documents: { type: Object, attribute: false, default: null },
    /** The examples to offer (`ExampleSpec[]`). `null`: those of the controller (`documents.examples`). */
    examples: { type: Array, attribute: false, default: null },
    /** Whether the buttons "New workspace…" and "Open file…" are shown. */
    actions: { type: Boolean, default: true },
  };

  #actions = null;
  #newButton = null;
  #importButton = null;
  #local = null;
  #localLabel = null;
  #localRows = null;
  #examplesGroup = null;
  #examplesLabel = null;
  #exampleRows = null;
  #rows = new Map();          // document id → row record
  #exampleRecords = new Map(); // example id → row record
  #shownExamples = new Map(); // example id → ExampleSpec, as last drawn
  #followed = null;
  #stopFollowing = null;
  #loading = null;
  #again = false;
  #releaseTooltips = null;

  render() {
    this.#newButton = this.el(HeliosButton, { class: 'helios-document-list__new', variant: 'primary' });
    this.#importButton = this.el(HeliosButton, { class: 'helios-document-list__import' });
    this.#actions = this.el('div', { class: 'helios-document-list__actions' }, this.#newButton, this.#importButton);
    this.#localLabel = this.el('h3', { class: 'helios-document-list__label', id: this.uid('local') });
    this.#localRows = this.el('div', { class: 'helios-document-list__rows', role: 'list' });
    this.#local = this.el('section', { class: 'helios-document-list__group helios-document-list__local', hidden: true, 'aria-labelledby': this.uid('local') },
      this.#localLabel, this.#localRows);
    this.#examplesLabel = this.el('h3', { class: 'helios-document-list__label', id: this.uid('examples') });
    this.#exampleRows = this.el('div', { class: 'helios-document-list__rows', role: 'list' });
    this.#examplesGroup = this.el('section', { class: 'helios-document-list__group helios-document-list__examples', hidden: true, 'aria-labelledby': this.uid('examples') },
      this.#examplesLabel, this.#exampleRows);
    this.append(this.#actions, this.#local, this.#examplesGroup);
  }

  connected() {
    this.listen(this.#newButton, 'helios-press', () => this.emit('helios-document-new'));
    this.listen(this.#importButton, 'helios-press', () => this.emit('helios-document-import'));
    this.listen(this, 'click', (event) => this.#choose(event));
    this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
    this.#follow();
    this.refresh();
  }

  disconnected() {
    this.#unfollow();
    this.#releaseTooltips?.();
    this.#releaseTooltips = null;
  }

  contextChanged(key) {
    if (!this.isConnected) return;
    if (key === 'tooltips') {
      this.#releaseTooltips?.();
      this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
    }
    if (key === 'documents' && !this.documents) {
      this.#follow();
      this.refresh();
    }
    if (key === 'strings') {
      this.requestUpdate();
      this.#forgetTexts();
      this.refresh();
    }
  }

  update(changed) {
    this.#newButton.label = this.t('documentList.new');
    this.#importButton.label = this.t('documentList.import');
    this.#localLabel.textContent = this.t('documentList.local');
    this.#examplesLabel.textContent = this.t('documentList.examples');
    this.#actions.hidden = !this.actions;
    if (changed.has('documents') && changed.get('documents') !== undefined) {
      this.#follow();
      this.refresh();
    } else if (changed.has('examples') && changed.get('examples') !== undefined) {
      this.refresh();
    }
  }

  /**
   * The controller the list reads: the `documents` property, else the
   * context `documents`.
   * @returns {object | null} `null` when there is none.
   */
  get controller() {
    const given = this.documents ?? this.context('documents') ?? null;
    return isController(given) ? given : null;
  }

  /**
   * Reads the documents again and patches the rows. Several calls while a
   * read runs give one more read after it.
   * @returns {Promise<void>} Resolves once the rows show the newest list.
   */
  refresh() {
    if (this.#loading) {
      this.#again = true;
      return this.#loading;
    }
    this.#loading = (async () => {
      do {
        this.#again = false;
        await this.#draw();
      } while (this.#again && this.isConnected);
    })().finally(() => { this.#loading = null; });
    return this.#loading;
  }

  /**
   * The row of a document.
   * @param {string} id - A document id.
   * @returns {HTMLElement | null} `null` when the list shows no such document.
   */
  rowOf(id) {
    return this.#rows.get(id)?.row ?? null;
  }

  // --- reading -------------------------------------------------------------------

  #follow() {
    const controller = this.isConnected ? this.controller : null;
    if (controller === this.#followed) return;
    this.#unfollow();
    if (!controller) return;
    this.#followed = controller;
    const stop = new AbortController();
    const again = () => { if (this.isConnected) this.refresh(); };
    controller.addEventListener?.('helios-document-change', again, { signal: stop.signal });
    const unsubscribe = controller.catalog?.subscribe?.(again);
    if (typeof unsubscribe === 'function') stop.signal.addEventListener('abort', unsubscribe, { once: true });
    this.#stopFollowing = stop;
  }

  #unfollow() {
    this.#stopFollowing?.abort();
    this.#stopFollowing = null;
    this.#followed = null;
  }

  async #draw() {
    if (!this.isConnected) return;
    const controller = this.controller;
    let summaries = [];
    if (controller) {
      try {
        summaries = await controller.list();
      } catch (error) {
        // The list keeps what it showed; the error goes where the errors of the interface go.
        this.context('notices')?.show?.(String(error?.message ?? error), { kind: 'error' });
        return;
      }
    }
    if (!this.isConnected || controller !== this.controller) return;
    const currentId = controller?.current?.()?.id ?? null;
    const ordered = orderDocuments(Array.isArray(summaries) ? summaries : [], currentId);
    const examples = availableExamples(this.examples ?? controller?.examples ?? [], ordered);
    const thumbnails = controller?.capabilities?.thumbnails !== false;
    const icons = this.context('registry')?.icons ?? null;

    this.#sync(this.#localRows, this.#rows, ordered.map((summary) => ({
      id: summary.id,
      name: String(summary.name ?? ''),
      icon: summary.icon,
      thumbnail: thumbnails && typeof summary.thumbnail === 'string' ? summary.thumbnail : null,
      ...documentCounts(summary),
      current: summary.id === currentId,
      manage: true,
    })), icons);
    this.#local.hidden = ordered.length === 0;

    this.#shownExamples = new Map(examples.map((example) => [example.id, example]));
    this.#sync(this.#exampleRows, this.#exampleRecords, examples.map((example) => ({
      id: example.id,
      name: String(example.name ?? ''),
      icon: example.icon,
      thumbnail: null,
      ...documentCounts(example),
      current: false,
      manage: false,
    })), icons);
    this.#examplesGroup.hidden = examples.length === 0;
  }

  // --- rows --------------------------------------------------------------------------

  // Keeps one row per entry, in order: a row is made for a new entry, patched for a changed one, moved only when
  // it is out of place, and removed when its entry is gone.
  #sync(container, records, entries, icons) {
    const wanted = new Set(entries.map((entry) => entry.id));
    for (const [id, record] of records) {
      if (wanted.has(id)) continue;
      record.row.remove();
      records.delete(id);
    }
    entries.forEach((entry, index) => {
      let record = records.get(entry.id);
      if (!record) {
        record = this.#makeRow(entry);
        records.set(entry.id, record);
      }
      this.#patchRow(record, entry, icons);
      const at = container.children[index];
      if (at !== record.row) container.insertBefore(record.row, at ?? null);
    });
  }

  #makeRow(entry) {
    const doc = this.ownerDocument;
    const glyph = createDocumentGlyph(doc, { icon: entry.icon, thumbnail: entry.thumbnail });
    const name = this.el('span', { class: 'helios-document-list__name' });
    const counts = this.el('span', { class: 'helios-document-list__counts' });
    const current = this.el('span', { class: 'helios-document-list__current', hidden: true });
    const open = this.el('button', { class: 'helios-document-list__open', type: 'button' },
      glyph, this.el('span', { class: 'helios-document-list__title' }, name, counts), current);
    const manage = entry.manage
      ? this.el('button', { class: 'helios-document-list__manage', type: 'button' }, icon('more', { document: doc }))
      : null;
    const row = this.el('div', { class: 'helios-document-list__row', role: 'listitem', dataset: { id: entry.id } }, open, manage);
    return { row, open, glyph, name, counts, current, manage, shown: {} };
  }

  #patchRow(record, entry, icons) {
    const { shown } = record;
    if (shown.name !== entry.name) {
      record.name.textContent = entry.name;
      record.open.setAttribute('aria-label', this.t('documentList.open', { name: entry.name }));
      if (record.manage) {
        const label = this.t('documentList.manage', { name: entry.name });
        record.manage.setAttribute('aria-label', label);
        record.manage.setAttribute('data-helios-tooltip', label);
      }
    }
    if (shown.icon !== entry.icon || shown.thumbnail !== entry.thumbnail) {
      updateDocumentGlyph(record.glyph, { icon: entry.icon, thumbnail: entry.thumbnail, icons });
    }
    if (shown.nodes !== entry.nodes || shown.edges !== entry.edges) {
      record.counts.textContent = this.t('documentList.counts', {
        nodes: this.t('documentList.nodes', { count: entry.nodes, number: entry.nodes.toLocaleString() }),
        edges: this.t('documentList.edges', { count: entry.edges, number: entry.edges.toLocaleString() }),
      });
    }
    if (shown.current !== entry.current) {
      record.current.hidden = !entry.current;
      record.current.textContent = entry.current ? this.t('documentList.current') : '';
      if (entry.current) record.open.setAttribute('aria-current', 'true');
      else record.open.removeAttribute('aria-current');
    }
    record.shown = { name: entry.name, icon: entry.icon, thumbnail: entry.thumbnail, nodes: entry.nodes, edges: entry.edges, current: entry.current };
  }

  // The language changed: every text is written again at the next draw.
  #forgetTexts() {
    for (const record of [...this.#rows.values(), ...this.#exampleRecords.values()]) {
      record.shown = { ...record.shown, name: undefined, nodes: undefined, current: undefined };
    }
  }

  #choose(event) {
    const button = event.target?.closest?.('.helios-document-list__open, .helios-document-list__manage');
    if (!button || !this.contains(button)) return;
    const row = button.closest('.helios-document-list__row');
    const id = row?.dataset.id;
    if (id == null) return;
    if (this.#exampleRows.contains(row)) {
      const example = this.#shownExamples.get(id);
      if (example) this.emit('helios-example-open', { id, example });
      return;
    }
    if (button.classList.contains('helios-document-list__manage')) this.emit('helios-document-manage', { id });
    else this.emit('helios-document-open', { id });
  }
}
