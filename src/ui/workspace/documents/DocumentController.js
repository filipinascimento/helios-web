/**
 * The document model: the one place that opens, saves and switches the
 * documents (workspaces) of an interface. It keeps no data itself: it
 * captures from the engine and stores through a `DocumentCatalog`.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, sections 5 and 6,
 * and section 9 for `exportFile` and `importFile`.
 * Mockup: `createLibrary`, concepts/workspace/studio/workspaces.js, and the
 * save state, studio.js lines 156 to 210 and 599 to 612.
 */
import { resolveString } from '../../core/strings.js';
import { isDescriptionStore } from '../../components/data/attributes.js';
import { ARRANGEMENT_KEY } from '../../components/docks/arrangementStorage.js';
import { isDocumentCatalog, newDocumentId, summaryOf } from './DocumentCatalog.js';
import { readStudioWorkspace, STUDIO_WORKSPACE_EXTENSION } from './studioWorkspace.js';

/** The settings key of "Keep a local recovery draft": boolean, default `true`, scope `user`. */
export const DOCUMENT_DRAFTS_KEY = 'workspace.drafts';

/** How long after the last edit a recovery draft is written, in milliseconds. */
export const DOCUMENT_DRAFT_DELAY = 1500;

/** The format of the portable file `exportFile` writes. */
export const DOCUMENT_PORTABLE_FORMAT = 'zxnet';

/** The reasons of `selection:changed` that a user's choice gives (section 5.3, rule 1). */
const SELECTION_EDITS = Object.freeze([
  'node-selection', 'edge-selection', 'node-selection-set', 'edge-selection-set', 'clear',
  'selector-rules', 'restore-attribute', 'options', 'binding',
]);

/** The origins of `camera:move` that are a user's move. */
const CAMERA_EDITS = Object.freeze(['user', 'interaction', 'ui']);

/** The reasons of the layout behavior's `change` that start, pause or reheat a layout. */
const LAYOUT_EDITS = Object.freeze(['start', 'stop', 'reheat']);

/** The operations of the arrangement model that are not the user's: a restore and the panels a registration brought or a host placed. */
const ARRANGEMENT_NOT_EDITS = Object.freeze(['restore', 'adopt', 'mount', 'forget']);

/**
 * What a network that becomes a new document is shown with: the default
 * mappings of the view (`replaceNetwork`'s `keepMappers: false`), not those
 * of the document shown before. A file whose attached state names mappings
 * gets them on top (the engine imports that state after the network).
 */
const NEW_DOCUMENT_NETWORK = Object.freeze({ keepMappers: false });

/** Settings scopes a document does not carry. */
const SCOPES_NOT_CARRIED = Object.freeze(['user', 'session']);

/**
 * What the controller listens to in order to call `markChanged` (section 5.3,
 * rule 1), one entry per event. `source` says where the event comes from:
 * `'helios'` (the engine, `helios.on`), `'network'` (the shown network,
 * `helios.network.on`, followed across `network:replaced`), `'layout'` (the
 * layout behavior, `helios.behavior.layout.on`), `'settings'` (the settings
 * store: its writes, or the `change` events of `helios.states` for a store
 * over it) and `'arrangement'` (the `ArrangementModel`, `subscribe`).
 * `accepts(detail, context)` says whether one event is an edit; `context` is
 * `{ entry(key), held }`: the settings entry of a key, and whether a gesture
 * of the arrangement is in progress. `reason` is what `markChanged` is called
 * with.
 *
 * Not listened to, so not edits: hovers (`node:hover`, `edge:hover`),
 * legend redraws, renderer bookkeeping (`render:*`, `resize`), and camera
 * moves whose origin is not `user`, `interaction` or `ui`.
 *
 * @public
 * @type {ReadonlyArray<Readonly<{ source: 'helios' | 'network' | 'layout' | 'settings' | 'arrangement', type: string, reason: string, accepts: (detail: any, context: { entry: (key: string) => object | null, held: boolean }) => boolean }>>}
 */
export const DOCUMENT_EDIT_EVENTS = Object.freeze([
  Object.freeze({
    source: 'settings', type: 'change', reason: 'settings',
    // A write by the interface to a key the document carries. The arrangement key is followed through the model.
    accepts: (change, context) => {
      if (change?.source !== 'ui' || typeof change.key !== 'string' || change.key === ARRANGEMENT_KEY) return false;
      const entry = context.entry(change.key);
      return !!entry && !SCOPES_NOT_CARRIED.includes(entry.scope);
    },
  }),
  Object.freeze({ source: 'network', type: 'topology:changed', reason: 'topology', accepts: () => true }),
  Object.freeze({
    source: 'network', type: 'attribute:changed', reason: 'attribute',
    accepts: (detail) => isDescriptionStore(detail) || !(typeof detail?.name === 'string' && detail.name.startsWith('_helios_')),
  }),
  Object.freeze({ source: 'network', type: 'attribute:removed', reason: 'attribute', accepts: isDescriptionStore }),
  Object.freeze({
    source: 'helios', type: 'selection:changed', reason: 'selection',
    accepts: (detail) => SELECTION_EDITS.includes(detail?.reason),
  }),
  Object.freeze({
    source: 'helios', type: 'camera:move', reason: 'camera',
    accepts: (detail) => CAMERA_EDITS.includes(detail?.origin),
  }),
  Object.freeze({
    source: 'arrangement', type: 'change', reason: 'arrangement',
    // A committed change: not one step of a gesture in progress, but its release.
    accepts: (change, context) => {
      const operation = change?.operation;
      if (operation === 'release') return true;
      return typeof operation === 'string' && !ARRANGEMENT_NOT_EDITS.includes(operation) && !context.held;
    },
  }),
  Object.freeze({
    source: 'layout', type: 'change', reason: 'layout',
    accepts: (detail) => LAYOUT_EDITS.includes(detail?.reason),
  }),
  // Outside a document operation: inside one, nothing is an edit.
  Object.freeze({ source: 'helios', type: 'network:replaced', reason: 'network', accepts: () => true }),
]);

// What an event tells: its `detail`, or the value itself when an emitter gives the detail directly.
const detailOf = (event) => (event && typeof event === 'object' && 'detail' in event ? event.detail ?? undefined : event ?? undefined);

const isRecord = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

// Listens with `on` when the target has it, else with `addEventListener`; the signal ends both.
function listen(target, type, handler, signal) {
  if (typeof target?.on === 'function') {
    const stop = target.on(type, handler, { signal });
    if (typeof stop === 'function') signal.addEventListener('abort', stop, { once: true });
    return true;
  }
  if (typeof target?.addEventListener === 'function') {
    target.addEventListener(type, handler, { signal });
    return true;
  }
  return false;
}

/**
 * Opens, saves, drafts, lists, switches, creates, exports and imports the
 * documents of a workspace. A document is a network, its visual settings and
 * the arrangement of panels, under a name. Reached as `ui.documents` in a
 * workspace.
 *
 * Every operation that reads or writes runs after the previous one has
 * settled. A switch writes a draft of the current document first when it
 * changed, and goes back to it when the target cannot be shown.
 *
 * The controller dispatches events and shows nothing: the workspace shows
 * the notices ("Saved workspace") and the save button.
 *
 * @public
 * @fires helios-document-change - `detail: { reason, id }`, `reason` one of `'open'`, `'rename'`, `'save'`, `'revert'`, `'create'`, `'copy'`, `'remove'`. `'copy'` names a copy that was saved beside the open document, which stays open. A revert to the previous save gives `'revert'`; a network added to or loaded into the current document gives `'save'`.
 * @fires helios-save-state - `detail: { state, previous }` on every change of `state`.
 * @fires helios-document-edit - `detail: { reason }` for every edit that marks the document changed, also while it is already `dirty`.
 * @fires helios-document-error - `detail: { error, operation }` when a recovery draft written by the timer failed (`operation: 'draft'`); the state stays `dirty`. Errors of the methods are thrown to their callers instead.
 * @example
 * const documents = new DocumentController({ helios, catalog: new MemoryCatalog(), arrangement: ui.arrangement, settings: ui.settings });
 * documents.addEventListener('helios-save-state', (event) => { saveButton.dataset.state = event.detail.state; });
 * await documents.init();
 * await documents.save();
 */
export class DocumentController extends EventTarget {
  #helios;
  #catalog;
  #arrangement;
  #settings;
  #strings;
  #storageKey;
  #draftsOption;
  #confirmLeave;
  #page;
  #draftDelay;
  #examples;

  #queue = Promise.resolve();
  #current = null;
  #empty = false;
  #state = 'saved';
  #revision = 0;
  #changed = false;     // the document differs from its last save (the states dirty and draft)
  #transitions = 0;     // document operations in progress
  #timer = null;
  #listening = null;    // ends every listener of the edits
  #networkListening = null;
  #removeDraftSetting = null;
  #unload = null;
  #destroyed = false;
  #automatic = null;    // what the catalogue's `automatic` was last told, or null before `init()`

  /**
   * @param {object} options
   * @param {object} options.helios - The Helios instance. Only its public members are used: `network`, `saveNetwork`, `serializeVisualizationStateAsync`, `loadNetwork`, `restoreVisualizationState`, `replaceNetwork`, `savePortableNetwork`, `networkFile`, `storage`, `behavior.layout`, `on`.
   * @param {import('./DocumentCatalog.js').DocumentCatalog} options.catalog - Where the documents are stored.
   * @param {{ snapshot(): object, restore(snapshot: object): unknown, subscribe?(listener: (change: object) => void): () => void, held?: boolean } | null} [options.arrangement] - The `ArrangementModel` of the workspace. Without it a snapshot's `arrangement` is `{}` and is not applied.
   * @param {object | null} [options.settings] - The settings store of the workspace: its writes with source `ui` are edits, and it holds "Keep a local recovery draft" (`workspace.drafts`), which the controller registers when the store has no such entry.
   * @param {object | null} [options.strings] - A strings collection for the texts of errors and names.
   * @param {string} [options.storageKey='helios.documents'] - The key a browser catalogue keeps its records under. The active document is remembered by the catalogue (`setActiveId`), not by the controller.
   * @param {boolean} [options.drafts=true] - `false`: no recovery draft is written after an edit, whatever the setting says. Whether drafts are written (this option, the setting `workspace.drafts` and the catalogue's `capabilities.drafts`) is also what the catalogue's optional `automatic(on)` is told, at `init()` and on every change, so that a catalogue over the engine's sessions writes nothing by itself when drafts are off; `destroy()` turns it on again.
   * @param {boolean} [options.confirmLeave=true] - `false`: leaving the page with the state `dirty` asks nothing.
   * @param {{ addEventListener: Function, removeEventListener: Function } | null} [options.window] - Where the `beforeunload` listener is added. Default: `globalThis`.
   * @param {number} [options.draftDelay=1500] - Milliseconds after the last edit before a recovery draft is written.
   * @param {Array<{ id: string, name: string, icon?: string, nodes?: number, edges?: number, load(): Promise<{ network: object, configure?: (helios: object) => void }> }>} [options.examples] - Sample networks a document list offers until each is opened: data of the app. The library ships none.
   * @throws {TypeError} Without a Helios instance or a catalogue, or with an example that has no `id`, `name` or `load()`.
   */
  constructor({
    helios, catalog, arrangement = null, settings = null, strings = null, storageKey = 'helios.documents',
    drafts = true, confirmLeave = true, window = globalThis, draftDelay = DOCUMENT_DRAFT_DELAY, examples = [],
  } = {}) {
    super();
    if (!helios || typeof helios !== 'object') throw new TypeError('Helios UI: DocumentController needs a Helios instance.');
    if (!isDocumentCatalog(catalog)) throw new TypeError('Helios UI: DocumentController needs a DocumentCatalog.');
    this.#helios = helios;
    this.#catalog = catalog;
    this.#arrangement = arrangement ?? null;
    this.#settings = settings ?? null;
    this.#strings = strings ?? null;
    this.#storageKey = String(storageKey);
    this.#draftsOption = drafts !== false;
    this.#confirmLeave = confirmLeave !== false;
    this.#page = window ?? null;
    this.#draftDelay = Number.isFinite(draftDelay) && draftDelay >= 0 ? Number(draftDelay) : DOCUMENT_DRAFT_DELAY;
    this.#examples = Object.freeze((examples ?? []).map((example) => {
      if (!example || typeof example.id !== 'string' || !example.id || typeof example.name !== 'string' || typeof example.load !== 'function') {
        throw new TypeError('Helios UI: an example is { id, name, load() }, with icon, nodes and edges when it has them.');
      }
      return Object.freeze({ ...example });
    }));
    this.#registerDraftSetting();
  }

  // --- reading -----------------------------------------------------------------

  /** The catalogue the documents are stored in. @returns {import('./DocumentCatalog.js').DocumentCatalog} */
  get catalog() { return this.#catalog; }

  /**
   * The sample networks the app offers: what a document list shows under
   * "Examples" until each is opened with `openExample(example)`.
   * @returns {ReadonlyArray<{ id: string, name: string, icon?: string, nodes?: number, edges?: number, load(): Promise<object> }>}
   */
  get examples() { return this.#examples; }

  /** What the catalogue keeps. @returns {{ drafts: boolean, previous: boolean, thumbnails: boolean }} */
  get capabilities() { return { ...this.#catalog.capabilities }; }

  /** The key a browser catalogue keeps its records under. @returns {string} */
  get storageKey() { return this.#storageKey; }

  /**
   * The settings key of "Keep a local recovery draft" (`DOCUMENT_DRAFTS_KEY`,
   * `'workspace.drafts'`), for a view that shows the switch without
   * importing the document model.
   * @returns {string}
   */
  get draftsKey() { return DOCUMENT_DRAFTS_KEY; }

  /**
   * The save state: `'saved'`, `'dirty'`, `'draft'`, `'saving'` or `'error'`.
   * @returns {'saved' | 'dirty' | 'draft' | 'saving' | 'error'}
   */
  get state() { return this.#state; }

  /** Whether a document operation (a switch, a create, a revert, an import) runs. While one runs nothing is an edit. @returns {boolean} */
  get busy() { return this.#transitions > 0; }

  /** Whether the current document differs from its last explicit save. @returns {boolean} */
  get changed() { return this.#changed; }

  /**
   * The current document's summary.
   * @returns {import('./DocumentCatalog.js').DocumentSummary | null} `null` before `init()`.
   */
  current() { return this.#current; }

  /**
   * Whether the current document has no network.
   * @returns {boolean}
   */
  empty() { return this.#empty; }

  /**
   * Every document's summary.
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary[]>}
   */
  list() {
    return this.#serial(() => this.#catalog.list());
  }

  // --- operations -----------------------------------------------------------------

  /**
   * Opens the active document of the catalogue (its draft if it has one),
   * else creates the first document from what the engine shows, named after
   * the network's file or "Untitled workspace". When the catalogue names an
   * active document it has not stored yet (the session an engine began for
   * this visit), the first document is that one, under its id. Then begins
   * to follow the edits and adds the `beforeunload` listener.
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary>} The current document.
   */
  init() {
    return this.#serial(() => this.#transition(async () => {
      if (this.#current) return this.#current;
      this.#syncAutomatic();
      const id = await this.#catalog.activeId();
      const summary = id == null ? null : await this.#summary(id);
      const newest = summary ? await this.#newest(summary.id) : null;
      if (newest?.snapshot) {
        await this.#apply(newest.snapshot);
        await this.#adopt(summary, newest.kind, 'open');
      } else {
        const name = this.#helios.networkFile?.()?.baseName || this.#t('documents.untitled');
        await this.#create(name, await this.#capture(), id != null && !summary ? { id: String(id) } : {});
      }
      this.#follow();
      this.#listenUnload();
      return this.#current;
    }));
  }

  /**
   * Switches to another document: writes a draft of the current one if it
   * changed, then shows the target's newest snapshot. If the target cannot
   * be shown, the current document is shown again and the error is thrown.
   * @param {string} id
   * @returns {Promise<void>}
   * @throws {Error} "Workspace could not be found" for an unknown id; the error of the engine for a snapshot it cannot read.
   */
  open(id) {
    return this.#serial(() => this.#transition(() => this.#open(id)));
  }

  /**
   * An explicit save of the current document: the last save becomes the
   * previous one and the draft is discarded. The state is `saving`, then
   * `saved`, or `dirty` when an edit was made while it ran, or `error`.
   * @returns {Promise<void>}
   */
  save() {
    return this.#serial(() => this.#save());
  }

  /**
   * Writes a recovery draft of the current document if it changed since its
   * last save, and gives the state `draft` when no edit was made meanwhile.
   * @returns {Promise<boolean>} Whether a draft was written.
   */
  draft() {
    return this.#serial(async () => {
      const id = this.#current?.id;
      const before = this.#revision;
      const written = await this.#writeDraft();
      if (written && this.#changed && this.#revision === before && this.#current?.id === id) this.#setState('draft');
      return !!written;
    });
  }

  /**
   * Renames a document. Not an edit of its content.
   * @param {string} name
   * @param {string} [id] - Default: the current document.
   * @returns {Promise<void>}
   * @throws {Error} "Enter a workspace name" for a name that is empty once trimmed; "Workspace could not be found" for an unknown id.
   */
  rename(name, id) {
    return this.#serial(async () => {
      const text = String(name ?? '').trim();
      if (!text) throw new Error(this.#t('documents.nameRequired'));
      const target = id ?? this.#need().id;
      if (!(await this.#summary(target))) throw new Error(this.#t('documents.notFound'));
      await this.#catalog.rename(target, text);
      if (target === this.#current?.id) await this.#refresh();
      this.#announce('rename', target);
    });
  }

  /**
   * Opens the document if it is not the current one, then creates
   * "{name} copy" from its newest snapshot and makes the copy current. The
   * original keeps what it had (a draft of its changes, if it had changed).
   * @param {string} [id] - Default: the current document.
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary>} The copy.
   */
  duplicate(id) {
    return this.#serial(() => this.#transition(async () => {
      if (id != null && id !== this.#need().id) await this.#open(id);
      const original = this.#need();
      const written = await this.#writeDraft();
      const snapshot = written ?? (this.#changed ? await this.#capture() : (await this.#newest(original.id))?.snapshot);
      if (!snapshot) throw new Error(this.#t('documents.notFound'));
      await this.#create(this.#t('documents.copyName', { name: original.name }), snapshot, { icon: original.icon });
      return this.#current;
    }));
  }

  /**
   * Saves what the workspace shows as a new document, and keeps the current
   * one open: its save, its draft and its unsaved changes stay as they are.
   * `duplicate()` is the call that opens the copy.
   * @param {string} [name] - Default: "{name} copy".
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary>} The copy. The event `helios-document-change` has the reason `'copy'` and its id.
   * @example
   * const copy = await ui.documents.saveCopy('Before the filter');
   * ui.documents.current().id !== copy.id;   // true: the open workspace is the one it was
   */
  saveCopy(name) {
    return this.#serial(async () => {
      const original = this.#need();
      const title = String(name ?? '').trim() || this.#t('documents.copyName', { name: original.name });
      const id = newDocumentId();
      const icon = typeof original.icon === 'string' && original.icon ? original.icon : 'network';
      const snapshot = await this.#capture();
      await this.#catalog.write(id, 'saved', snapshot, { name: title, icon }, { beside: true });
      this.#announce('copy', id);
      return (await this.#summary(id)) ?? summaryOf({ id, name: title, icon, saved: snapshot });
    });
  }

  /**
   * Deletes a document that is not the current one. It cannot be undone.
   * @param {string} id
   * @returns {Promise<void>}
   * @throws {Error} "The open workspace cannot be deleted" for the current document.
   */
  remove(id) {
    return this.#serial(async () => {
      if (id === this.#current?.id) throw new Error(this.#t('documents.removeCurrent'));
      await this.#catalog.remove(id);
      this.#announce('remove', id);
    });
  }

  /**
   * Creates a new empty document and makes it current. The engine keeps the
   * network it holds; showing the document as empty (`empty()` is `true`) is
   * the workspace's part.
   * @param {string} [name] - Default: "Untitled workspace".
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary>}
   */
  newDocument(name) {
    return this.#serial(() => this.#transition(() => {
      const id = newDocumentId();
      const title = String(name ?? '').trim() || this.#t('documents.untitled');
      return this.#switching(async () => {
        this.#empty = true;
        await this.#create(title, await this.#capture(), { id });
        return this.#current;
      }, { id, name: title });
    }));
  }

  /**
   * Shows a network: into an empty current document, fills it and saves it;
   * otherwise creates a new document with that name. The network replaces
   * the engine's with `helios.replaceNetwork(network, { keepMappers: false })`:
   * the document starts from the default mappings of the view.
   * @param {string} name - The name of a new document.
   * @param {object} network - A `helios-network` instance.
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary>}
   */
  addNetwork(name, network) {
    return this.#serial(() => this.#transition(() => {
      this.#need();
      const intoBlank = this.#empty;
      const id = newDocumentId();
      const title = String(name ?? '').trim() || this.#t('documents.untitled');
      return this.#switching(async () => {
        await this.#helios.replaceNetwork(network, { ...NEW_DOCUMENT_NETWORK });
        this.#empty = false;
        if (intoBlank) await this.#save();
        else await this.#create(title, await this.#capture(), { id });
        return this.#current;
      }, intoBlank ? null : { id, name: title });
    }));
  }

  /**
   * Loads a network file into the current document (with the visualization
   * state it carries, if any) and saves the document.
   * @param {Blob} file - The file; its `name` gives the format when `format` is not given.
   * @param {'xnet' | 'zxnet' | 'bxnet' | 'gml' | 'gt'} [format]
   * @returns {Promise<void>}
   */
  loadFile(file, format) {
    return this.#serial(() => this.#transition(() => {
      this.#need();
      return this.#switching(async () => {
        await this.#helios.loadNetwork(file, { ...(format ? { format } : {}), createSession: false });
        this.#empty = false;
        await this.#save();
      });
    }));
  }

  /**
   * Opens an example's document, creating it from `example.load()` the first
   * time, with the example's id, from the default mappings of the view and
   * then the example's `configure(helios)`.
   * @param {{ id: string, name: string, icon?: string, load(): Promise<{ network: object, configure?: (helios: object) => void }> }} example
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary>}
   */
  openExample(example) {
    return this.#serial(() => this.#transition(async () => {
      if (await this.#summary(example.id)) {
        await this.#open(example.id);
        return this.#current;
      }
      return this.#switching(async () => {
        const { network, configure } = await example.load();
        await this.#helios.replaceNetwork(network, { ...NEW_DOCUMENT_NETWORK });
        this.#empty = false;
        configure?.(this.#helios);
        await this.#create(String(example.name), await this.#capture(), { id: example.id, icon: example.icon });
        return this.#current;
      }, { id: String(example.id), name: String(example.name) });
    }));
  }

  /**
   * Goes back to the last explicit save; the draft is discarded.
   * @returns {Promise<void>}
   */
  revert() {
    return this.#serial(() => this.#transition(async () => {
      const { id } = this.#need();
      const saved = await this.#catalog.read(id, 'saved');
      if (!saved) throw new Error(this.#t('documents.notFound'));
      await this.#showOrGoBack(saved);
      await this.#catalog.discardDraft(id);
      await this.#settle('revert');
    }));
  }

  /**
   * Swaps the last save and the one before it, and shows the one before.
   * The draft is discarded.
   * @returns {Promise<boolean>} `false` when there is no earlier save, or the catalogue keeps none.
   */
  previous() {
    return this.#serial(() => this.#transition(async () => {
      const { id } = this.#need();
      if (!this.#catalog.capabilities?.previous) return false;
      const earlier = await this.#catalog.read(id, 'previous');
      if (!earlier) return false;
      await this.#showOrGoBack(earlier);
      // Writing a save moves the last save to `previous`: the swap.
      await this.#catalog.write(id, 'saved', earlier, {});
      await this.#settle('revert');
      return true;
    }));
  }

  /**
   * The portable file of a document: the engine's network file
   * (`.zxnet`) with the visualization state attached, through
   * `helios.storage.saveNetworkSnapshot`, else `helios.savePortableNetwork`.
   * The arrangement travels in that state as the settings key
   * `ui.arrangement`. A document that is not the current one is opened first.
   * @param {string} [id] - Default: the current document.
   * @returns {Promise<Blob>}
   * @throws {Error} "This workspace has no network to export" for an empty document.
   */
  exportFile(id) {
    return this.#serial(async () => {
      if (id != null && id !== this.#need().id) await this.#transition(() => this.#open(id));
      this.#need();
      if (this.#empty) throw new Error(this.#t('documents.emptyExport'));
      const storage = this.#helios.storage;
      if (typeof storage?.saveNetworkSnapshot === 'function') {
        return storage.saveNetworkSnapshot(DOCUMENT_PORTABLE_FORMAT, { output: 'blob' });
      }
      return this.#helios.savePortableNetwork(DOCUMENT_PORTABLE_FORMAT, { includeVisualization: true, output: 'blob' });
    });
  }

  /**
   * A new document from a portable file: a network file, loaded with the
   * visualization state it carries (`helios.storage.restoreNetworkSnapshot`,
   * else `helios.loadNetwork`) and named after the file; or a
   * `.helios-workspace` file of the design preview, read with
   * `readStudioWorkspace`. A network file starts from the default mappings
   * of the view, so that one without attached state opens with the
   * defaults; the state a file carries is applied on top of them.
   * @param {Blob} file - A `File`, or a `Blob`; a `Blob` without a name is read as `.zxnet`.
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary>} The new document.
   */
  importFile(file) {
    return this.#serial(() => this.#transition(async () => {
      this.#need();
      const fileName = typeof file?.name === 'string' ? file.name : '';
      if (fileName.toLowerCase().endsWith(STUDIO_WORKSPACE_EXTENSION)) {
        const studio = await readStudioWorkspace(file, { strings: this.#strings });
        const id = newDocumentId();
        return this.#switching(async () => {
          await this.#apply({ ...studio, format: 'bxnet' });
          await this.#create(studio.name, await this.#capture(), { id, icon: studio.icon });
          return this.#current;
        }, { id, name: studio.name });
      }
      const id = newDocumentId();
      return this.#switching(async () => {
        const options = { createSession: false, ...NEW_DOCUMENT_NETWORK, ...(fileName ? {} : { format: DOCUMENT_PORTABLE_FORMAT }) };
        const storage = this.#helios.storage;
        if (typeof storage?.restoreNetworkSnapshot === 'function') await storage.restoreNetworkSnapshot(file, options);
        else await this.#helios.loadNetwork(file, { ...options, restoreVisualizationState: true });
        this.#empty = false;
        const name = (fileName && this.#helios.networkFile?.()?.baseName) || this.#t('documents.imported');
        await this.#create(name, await this.#capture(), { id });
        return this.#current;
      }, { id });
    }));
  }

  /**
   * Tells the controller the document changed. Views and hosts call it for
   * changes the controller cannot see; the controller's own listeners call
   * it for the events of `DOCUMENT_EDIT_EVENTS`. Ignored before `init()` and
   * while a document operation runs.
   * @param {string} [reason] - What changed, for debugging.
   * @returns {boolean} Whether the change was recorded.
   */
  markChanged(reason) {
    if (!this.#current || this.busy || this.#destroyed) return false;
    this.#revision += 1;
    this.#changed = true;
    this.#setState('dirty');
    this.#queueDraft();
    this.dispatchEvent(new CustomEvent('helios-document-edit', { detail: { reason } }));
    return true;
  }

  /**
   * Stops following the edits, the draft timer and the `beforeunload`
   * listener, and removes the drafts setting if the controller registered it.
   */
  destroy() {
    if (this.#destroyed) return;
    this.#destroyed = true;
    clearTimeout(this.#timer);
    this.#timer = null;
    this.#listening?.abort();
    this.#networkListening?.abort();
    this.#listening = null;
    this.#networkListening = null;
    if (this.#unload) this.#page?.removeEventListener?.('beforeunload', this.#unload);
    this.#unload = null;
    this.#removeDraftSetting?.();
    this.#removeDraftSetting = null;
    // The engine writes by itself again once nothing drives the switch.
    if (this.#automatic === false) this.#catalog.automatic?.(true);
    this.#automatic = null;
  }

  // --- inside ------------------------------------------------------------------------

  #t(key, params) {
    return resolveString(this.#strings, key, params);
  }

  #serial(run) {
    const next = this.#queue.then(run);
    this.#queue = next.catch(() => {});
    return next;
  }

  // A document operation: nothing is an edit and no draft is scheduled while it runs.
  async #transition(run) {
    clearTimeout(this.#timer);
    this.#timer = null;
    this.#transitions += 1;
    try {
      return await run();
    } finally {
      this.#transitions -= 1;
    }
  }

  #need() {
    if (!this.#current) throw new Error(this.#t('documents.notReady'));
    return this.#current;
  }

  async #summary(id) {
    const all = await this.#catalog.list();
    return all.find((summary) => summary.id === id) ?? null;
  }

  async #refresh() {
    if (!this.#current) return;
    this.#current = (await this.#summary(this.#current.id)) ?? this.#current;
  }

  async #newest(id) {
    const draft = this.#catalog.capabilities?.drafts === false ? null : await this.#catalog.read(id, 'draft');
    if (draft) return { snapshot: draft, kind: 'draft' };
    const saved = await this.#catalog.read(id, 'saved');
    return saved ? { snapshot: saved, kind: 'saved' } : null;
  }

  async #capture() {
    const arrangement = this.#arrangement?.snapshot?.() ?? {};
    const empty = this.#empty;
    if (typeof this.#catalog.capture === 'function') return this.#catalog.capture(this.#helios, { arrangement, empty });
    const modified = Date.now();
    if (empty) return { empty: true, network: null, view: null, nodes: 0, edges: 0, arrangement, modified };
    const helios = this.#helios;
    const view = await helios.serializeVisualizationStateAsync();
    const network = await helios.saveNetwork('bxnet', { output: 'blob' });
    return {
      network,
      format: 'bxnet',
      view,
      arrangement,
      nodes: Number(helios.network?.nodeCount ?? 0),
      edges: Number(helios.network?.edgeCount ?? 0),
      modified,
    };
  }

  async #apply(snapshot) {
    if (!isRecord(snapshot)) throw new Error(this.#t('documents.notFound'));
    const helios = this.#helios;
    if (typeof snapshot.apply === 'function') {
      await snapshot.apply(helios);
      this.#empty = snapshot.empty === true;
    } else if (snapshot.empty === true) {
      this.#empty = true;
    } else {
      await helios.loadNetwork(snapshot.network, {
        format: snapshot.format ?? 'bxnet',
        restoreVisualizationState: false,
        createSession: false,
      });
      if (snapshot.view) await helios.restoreVisualizationState(snapshot.view);
      this.#empty = false;
    }
    const arrangement = snapshot.arrangement;
    if (this.#arrangement && isRecord(arrangement) && Object.keys(arrangement).length) this.#arrangement.restore(arrangement);
  }

  // Shows a snapshot of the current document; on failure shows the newest one again and throws.
  async #showOrGoBack(snapshot) {
    try {
      await this.#apply(snapshot);
    } catch (error) {
      await this.#goBack();
      throw error;
    }
  }

  // Runs a step that shows something else, after a draft of the current document; on failure goes back.
  // `creating` names the document the step creates, when it creates one: the catalogue is told before the content
  // changes (`begin`), so that what an engine writes by itself in between belongs to the new document and not to
  // the one shown before. When the step fails, what such a write left under the new id is removed.
  async #switching(run, creating = null) {
    await this.#writeDraft();
    const begun = creating !== null && typeof this.#catalog.begin === 'function';
    try {
      if (begun) await this.#catalog.begin(creating.id, creating.name ? { name: creating.name } : {});
      return await run();
    } catch (error) {
      await this.#goBack();
      if (begun && this.#current?.id !== creating.id) {
        try {
          await this.#catalog.remove(creating.id);
        } catch {
          // Nothing was stored under the id: the error of the step is the one that is thrown.
        }
      }
      throw error;
    }
  }

  // Shows the current document's newest snapshot again (section 5.2, rule 3).
  async #goBack() {
    const current = this.#current;
    if (!current) return;
    try {
      const newest = await this.#newest(current.id);
      if (newest?.snapshot) await this.#apply(newest.snapshot);
    } catch {
      // The error of the step that failed is the one that is thrown.
    }
  }

  async #open(id) {
    if (this.#current?.id === id) return;
    const summary = await this.#summary(id);
    const newest = summary ? await this.#newest(id) : null;
    if (!newest?.snapshot) throw new Error(this.#t('documents.notFound'));
    await this.#writeDraft();
    try {
      await this.#apply(newest.snapshot);
    } catch (error) {
      await this.#goBack();
      throw error;
    }
    await this.#adopt(summary, newest.kind, 'open');
  }

  // Writes a draft of the current document when it changed and the catalogue keeps drafts. Gives the snapshot written, or null.
  async #writeDraft() {
    const current = this.#current;
    if (!current || !this.#changed || this.#catalog.capabilities?.drafts === false) return null;
    const snapshot = await this.#capture();
    await this.#catalog.write(current.id, 'draft', snapshot, {});
    if (this.#current?.id === current.id) await this.#refresh();
    return snapshot;
  }

  async #save() {
    const { id } = this.#need();
    const before = this.#revision;
    clearTimeout(this.#timer);
    this.#timer = null;
    this.#setState('saving');
    try {
      const snapshot = await this.#capture();
      await this.#catalog.write(id, 'saved', snapshot, {});
      await this.#refresh();
    } catch (error) {
      this.#setState('error');
      throw error;
    }
    if (this.#current?.id !== id) return;
    if (this.#revision === before) {
      this.#changed = false;
      this.#setState('saved');
    } else {
      // An edit was made while the save ran: the save does not hold it.
      this.#setState('dirty');
      this.#queueDraft();
    }
    this.#announce('save', id);
  }

  async #create(name, snapshot, { id = newDocumentId(), icon = 'network' } = {}) {
    const glyph = typeof icon === 'string' && icon ? icon : 'network';
    await this.#catalog.write(id, 'saved', snapshot, { name, icon: glyph });
    const summary = (await this.#summary(id)) ?? summaryOf({ id, name, icon: glyph, saved: snapshot });
    await this.#adopt(summary, 'saved', 'create');
  }

  async #adopt(summary, kind, reason) {
    await this.#catalog.setActiveId(summary.id);
    this.#syncAutomatic();
    this.#current = summary;
    this.#revision += 1;
    this.#changed = kind === 'draft';
    this.#setState(this.#changed ? 'draft' : 'saved');
    this.#announce(reason, summary.id);
  }

  // After a revert: the document equals its save.
  async #settle(reason) {
    await this.#refresh();
    this.#revision += 1;
    this.#changed = false;
    this.#setState('saved');
    this.#announce(reason, this.#current.id);
  }

  #draftsOn() {
    if (!this.#draftsOption || this.#catalog.capabilities?.drafts === false) return false;
    return this.#settings?.get?.(DOCUMENT_DRAFTS_KEY) !== false;
  }

  #queueDraft() {
    clearTimeout(this.#timer);
    this.#timer = null;
    if (!this.#draftsOn() || this.#destroyed) return;
    const before = this.#revision;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      if (this.busy || !this.#changed || this.#revision !== before || this.#destroyed) return;
      this.draft().catch((error) => {
        this.dispatchEvent(new CustomEvent('helios-document-error', { detail: { error, operation: 'draft' } }));
      });
    }, this.#draftDelay);
  }

  #setState(next) {
    const previous = this.#state;
    if (previous === next) return;
    this.#state = next;
    this.dispatchEvent(new CustomEvent('helios-save-state', { detail: { state: next, previous } }));
  }

  #announce(reason, id) {
    this.dispatchEvent(new CustomEvent('helios-document-change', { detail: { reason, id } }));
  }

  #registerDraftSetting() {
    const settings = this.#settings;
    if (!settings || typeof settings.register !== 'function' || settings.entry?.(DOCUMENT_DRAFTS_KEY)) return;
    const remove = settings.register(DOCUMENT_DRAFTS_KEY, {
      type: 'boolean',
      default: true,
      scope: 'user',
      description: 'Whether a recovery draft of the workspace is written after each edit.',
      ui: { label: this.#t('documents.keepDraft') },
    });
    this.#removeDraftSetting = typeof remove === 'function' ? remove : null;
  }

  // The listeners of DOCUMENT_EDIT_EVENTS.
  #follow() {
    if (this.#listening || this.#destroyed) return;
    const controller = new AbortController();
    this.#listening = controller;
    const { signal } = controller;
    const settings = this.#settings;
    const arrangement = this.#arrangement;
    const context = Object.freeze({
      entry: (key) => settings?.entry?.(key) ?? null,
      get held() { return arrangement?.held === true; },
    });
    const handler = (entry) => (event) => {
      const detail = detailOf(event);
      if (entry.source === 'settings' && detail?.key === DOCUMENT_DRAFTS_KEY) this.#draftSettingChanged();
      if (entry.source === 'helios' && entry.type === 'network:replaced') this.#followNetwork();
      if (this.busy || !entry.accepts(detail, context)) return;
      this.markChanged(entry.reason);
    };
    const helios = this.#helios;
    const layout = helios.behavior?.layout ?? null;
    for (const entry of DOCUMENT_EDIT_EVENTS) {
      if (entry.source === 'helios') listen(helios, entry.type, handler(entry), signal);
      else if (entry.source === 'layout' && layout) listen(layout, entry.type, handler(entry), signal);
      else if (entry.source === 'arrangement' && typeof arrangement?.subscribe === 'function') {
        signal.addEventListener('abort', arrangement.subscribe(handler(entry)), { once: true });
      } else if (entry.source === 'settings' && settings) {
        // The store over `helios.states` delivers no keyed change to a subscription to every key: its `change` events do.
        const states = settings.states;
        if (typeof states?.addEventListener === 'function') listen(states, 'change', handler(entry), signal);
        else if (typeof settings.subscribe === 'function') signal.addEventListener('abort', settings.subscribe('', handler(entry)), { once: true });
      }
    }
    this.#followNetwork();
  }

  #followNetwork() {
    if (!this.#listening) return;
    this.#networkListening?.abort();
    const controller = new AbortController();
    this.#networkListening = controller;
    const network = this.#helios.network;
    if (!network) return;
    const context = Object.freeze({ entry: () => null, held: false });
    for (const entry of DOCUMENT_EDIT_EVENTS) {
      if (entry.source !== 'network') continue;
      listen(network, entry.type, (event) => {
        if (this.busy || !entry.accepts(detailOf(event), context)) return;
        this.markChanged(entry.reason);
      }, controller.signal);
    }
  }

  // Tells the catalogue whether its storage may write by itself: the same answer as `#draftsOn()`.
  #syncAutomatic() {
    if (this.#destroyed || typeof this.#catalog.automatic !== 'function') return;
    const on = this.#draftsOn();
    if (on === this.#automatic) return;
    this.#automatic = on;
    this.#catalog.automatic(on);
  }

  #draftSettingChanged() {
    this.#syncAutomatic();
    if (!this.#draftsOn()) {
      clearTimeout(this.#timer);
      this.#timer = null;
    } else if (this.#state === 'dirty') {
      this.#queueDraft();
    }
  }

  // Section 5.3, rule 5: leaving the page with the state `dirty` asks the browser to confirm.
  #listenUnload() {
    const page = this.#page;
    if (this.#unload || typeof page?.addEventListener !== 'function') return;
    this.#unload = (event) => {
      if (!this.#confirmLeave || this.#state !== 'dirty') return;
      event.preventDefault();
    };
    page.addEventListener('beforeunload', this.#unload);
  }
}
