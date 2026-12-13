/**
 * A `DocumentCatalog` over the engine's own sessions (`helios.storage`): one
 * document is one session, and the engine captures and applies its sessions
 * itself, so the controller never handles network bytes.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 6, the part
 * "`SessionCatalog`: the mapping to the engine", and section 4, "Resuming".
 */
import { resolveString } from '../../core/strings.js';
import { summaryOf } from './DocumentCatalog.js';

const READABLE = Object.freeze(['saved', 'draft', 'previous']);

/** The reasons of the storage's `change` event after which the list of sessions may differ. */
export const SESSION_LIST_REASONS = Object.freeze(['session-save', 'session-nickname', 'session-state-delta-save']);

const count = (value) => (Number.isFinite(Number(value)) && value !== null ? Number(value) : 0);
const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * A catalogue whose documents are the sessions of `helios.storage`.
 *
 * - `list()` gives every session of the storage's workspace, finished or not.
 * - `read(id, 'saved')` gives a snapshot whose `apply(helios)` restores the
 *   session with `storage.restoreSession(id)`, the call of the 0.12 session list.
 * - `write(id, 'saved')` saves the engine's current session with
 *   `storage.saveSession(...)` and then `storage.acknowledgeSavedSnapshot()`;
 *   an id the storage does not know starts a new session with that id
 *   (`storage.startNewSession({ id })`). Any other id throws: the engine has
 *   one current session, and a session that is not shown cannot be written.
 * - The arrangement travels in the session as the settings key
 *   `ui.arrangement`, so snapshots of this catalogue carry none.
 *
 * Capabilities: no drafts and no previous save, since the engine autosaves
 * into the session itself and keeps no earlier save (gaps S1 and S2 of the
 * specification). Thumbnails when the storage can capture one.
 *
 * Writes are as atomic as the engine's session store: a store that throws
 * before it wrote anything leaves the previous save intact, but the store
 * writes a session's network bytes and its record in separate steps.
 *
 * A new document without a network (`newDocument()`) starts a session that is
 * not stored until its first save: until then it lives in this catalogue only,
 * and is gone after a reload.
 *
 * @public
 * @example
 * const helios = new Helios(network, { container, storage: { type: 'browser' } });
 * const documents = new DocumentController({ helios, catalog: new SessionCatalog({ helios }) });
 * await documents.init();
 */
export class SessionCatalog {
  #helios;
  #strings;
  #listeners = new Set();
  #stopStorage = null;
  #pending = null; // the current session while it is not stored: { id, name, icon, modified }

  /**
   * @param {object} options
   * @param {object} options.helios - The Helios instance. Only its public member `storage` (a `HeliosStorageManager` with sessions) is used.
   * @param {object | null} [options.strings] - A strings collection, for the name of a session that has none.
   * @throws {TypeError} Without a Helios instance whose storage keeps sessions.
   */
  constructor({ helios, strings = null } = {}) {
    if (!helios || typeof helios !== 'object') throw new TypeError('Helios UI: SessionCatalog needs a Helios instance.');
    if (helios.storage?.capabilities?.sessions !== true) {
      throw new TypeError('Helios UI: SessionCatalog needs a Helios instance whose storage keeps sessions.');
    }
    this.#helios = helios;
    this.#strings = strings ?? null;
  }

  /**
   * What the catalogue keeps: no drafts, no previous save, and thumbnails
   * when the storage can capture one.
   * @returns {{ drafts: false, previous: false, thumbnails: boolean }}
   */
  get capabilities() {
    return { drafts: false, previous: false, thumbnails: this.#canCaptureThumbnails() };
  }

  /**
   * Every session of the storage's workspace as a document, newest first.
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary[]>}
   */
  async list() {
    const sessions = await this.#storage.listSessionSummaries({ includeFinished: true });
    const summaries = sessions.filter((session) => session?.id != null).map((session) => this.#summaryOf(session));
    const pending = this.#currentPending();
    if (pending && !summaries.some((summary) => summary.id === pending.id)) {
      summaries.unshift(summaryOf({ ...pending, saved: { modified: pending.modified, nodes: 0, edges: 0 } }, { previous: false }));
    }
    return summaries;
  }

  /**
   * One snapshot of a document. Only `'saved'` exists: its `apply(helios)`
   * restores the session through the storage.
   * @param {string} id
   * @param {'saved' | 'draft' | 'previous'} which
   * @returns {Promise<import('./DocumentCatalog.js').Snapshot | null>} `null` for a draft, a previous save, or an unknown id.
   */
  async read(id, which) {
    if (!READABLE.includes(which)) throw new TypeError(`SessionCatalog: "${which}" is not a kind of snapshot.`);
    if (which !== 'saved' || id == null) return null;
    const target = String(id);
    const pending = this.#currentPending();
    if (pending?.id === target) {
      return { modified: pending.modified, nodes: 0, edges: 0, empty: true, network: null, view: null, arrangement: {} };
    }
    const session = await this.#session(target);
    if (!session) return null;
    const info = this.#summaryOf(session).saved;
    return {
      ...info,
      empty: false,
      network: null,
      view: null,
      arrangement: {},
      apply: async (helios) => {
        const storage = helios?.storage ?? this.#storage;
        const restored = await storage.restoreSession(target);
        if (!restored) throw new Error(resolveString(this.#strings, 'documents.notFound'));
      },
    };
  }

  /**
   * Saves the engine's current session, or starts a new session for an id
   * the storage does not know.
   * @param {string} id
   * @param {'saved' | 'draft'} which - Only `'saved'`: the catalogue keeps no drafts.
   * @param {import('./DocumentCatalog.js').Snapshot} snapshot - A snapshot made by `capture`; only its `empty` is read, since the engine serializes itself.
   * @param {Partial<import('./DocumentCatalog.js').DocumentSummary>} [summary] - `name` becomes the session's nickname. `icon` is not kept by sessions.
   * @returns {Promise<void>}
   * @throws {Error} For a draft; for a known document that is not the engine's current session; the store's error when the save fails.
   */
  async write(id, which, snapshot, summary = {}) {
    if (which !== 'saved') throw new Error(`SessionCatalog: "${which}" cannot be written; the engine's sessions keep no drafts.`);
    if (!snapshot || typeof snapshot !== 'object') throw new TypeError('SessionCatalog: write takes a snapshot.');
    if (id == null || String(id) === '') throw new TypeError('SessionCatalog: write takes a document id.');
    const target = String(id);
    const storage = this.#storage;
    const name = text(summary?.name) || null;
    const empty = snapshot.empty === true;
    const current = storage.sessionId == null ? null : String(storage.sessionId);
    const pending = this.#currentPending();
    if (current === target) {
      if (empty) {
        this.#pending = { id: target, name: name ?? pending?.name ?? '', icon: 'network', modified: Date.now() };
        this.#notify();
        return;
      }
      await this.#save(target, name ?? (pending?.id === target ? pending.name : null));
      if (pending?.id === target) this.#pending = null;
      return;
    }
    if (await this.#session(target)) {
      throw new Error(`SessionCatalog: "${target}" is not the engine's current session; open it before writing it.`);
    }
    // A new document. The controller has already put its content in the engine,
    // so the previous session is not flushed: that would write this content into it.
    await storage.startNewSession({
      id: target,
      nickname: name ?? undefined,
      flushPrevious: false,
      saveInitialSession: false,
    });
    this.#pending = null;
    if (empty) {
      this.#pending = { id: target, name: name ?? '', icon: 'network', modified: Date.now() };
      this.#notify();
      return;
    }
    await this.#save(target, name);
  }

  /**
   * Makes the snapshot the controller writes: the counts and the time,
   * without bytes, since `write` lets the engine serialize the session.
   * @param {object} helios - The Helios instance.
   * @param {{ arrangement: object, empty: boolean }} context - The arrangement is left out: the session carries it as the key `ui.arrangement`.
   * @returns {Promise<import('./DocumentCatalog.js').Snapshot>}
   */
  async capture(helios, { empty = false } = {}) {
    const network = helios?.network ?? null;
    return {
      modified: Date.now(),
      nodes: empty ? 0 : count(network?.nodeCount),
      edges: empty ? 0 : count(network?.edgeCount),
      empty: empty === true,
      network: null,
      view: null,
      arrangement: {},
    };
  }

  /**
   * Renames a document: the session's nickname.
   * @param {string} id
   * @param {string} name
   * @returns {Promise<void>}
   * @throws {Error} For an unknown id.
   */
  async rename(id, name) {
    const target = String(id);
    const pending = this.#currentPending();
    if (pending?.id === target) {
      this.#pending = { ...pending, name: String(name) };
      this.#notify();
      return;
    }
    const renamed = await this.#storage.setSessionNickname(String(name), target);
    if (!renamed) throw new Error(resolveString(this.#strings, 'documents.notFound'));
  }

  /**
   * Deletes a document's session.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async remove(id) {
    const target = String(id);
    if (this.#pending?.id === target) this.#pending = null;
    await this.#storage.deleteSession(target);
    this.#notify();
  }

  /**
   * Does nothing: the catalogue keeps no drafts.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async discardDraft(id) {
    void id;
  }

  /**
   * The document to open at start-up: the engine's current session, else
   * its unfinished session.
   * @returns {Promise<string | null>}
   */
  async activeId() {
    const storage = this.#storage;
    if (storage.sessionId != null && String(storage.sessionId) !== '') return String(storage.sessionId);
    const unfinished = await storage.getUnfinishedSessionId();
    return unfinished == null || unfinished === '' ? null : String(unfinished);
  }

  /**
   * Remembers the document to open at start-up, as the storage's unfinished session.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async setActiveId(id) {
    await this.#storage.setUnfinishedSessionId(id == null ? null : String(id));
  }

  /**
   * Calls `listener` when the list of sessions may have changed in this page:
   * a save, a rename or a delete. The storage has no signal from other tabs:
   * a list made again after a page is reopened shows their sessions.
   * @param {() => void} listener
   * @returns {() => void} Stops the calls.
   */
  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this.#listeners.add(listener);
    this.#listenStorage();
    return () => {
      this.#listeners.delete(listener);
      if (!this.#listeners.size) {
        this.#stopStorage?.();
        this.#stopStorage = null;
      }
    };
  }

  // --- inside ------------------------------------------------------------------------

  get #storage() {
    return this.#helios.storage;
  }

  #canCaptureThumbnails() {
    const storage = this.#storage;
    const helios = this.#helios;
    if (typeof storage?.captureSessionThumbnail !== 'function' || storage.sessionThumbnail?.enabled === false) return false;
    return typeof helios.captureSessionThumbnailBlob === 'function' || typeof helios.exportFigurePreviewBlob === 'function';
  }

  // The empty document that is the engine's current session, while it is not stored.
  #currentPending() {
    const pending = this.#pending;
    const current = this.#storage.sessionId;
    if (!pending || current == null || String(current) !== pending.id) return null;
    return pending;
  }

  async #session(id) {
    const sessions = await this.#storage.listSessionSummaries({ includeFinished: true });
    return sessions.find((session) => session?.id != null && String(session.id) === id) ?? null;
  }

  async #save(id, name) {
    const storage = this.#storage;
    await storage.saveSession({
      id,
      ...(name ? { nickname: name } : {}),
      reason: 'document-save',
      includeNetwork: true,
      captureThumbnail: this.#canCaptureThumbnails(),
      retention: { enabled: false },
    });
    storage.acknowledgeSavedSnapshot('document-save');
  }

  #summaryOf(session) {
    const source = session.networkSource ?? {};
    const name = text(session.nickname) || text(source.baseName) || text(source.name)
      || resolveString(this.#strings, 'documents.untitled');
    const modified = Number.isFinite(session.updatedAt) ? session.updatedAt : count(session.createdAt);
    const thumbnail = typeof session.thumbnail?.dataUrl === 'string' ? session.thumbnail.dataUrl : undefined;
    return summaryOf({
      id: String(session.id),
      name,
      icon: 'network',
      saved: { modified, nodes: count(source.nodeCount), edges: count(source.edgeCount) },
      draft: null,
      ...(thumbnail ? { thumbnail } : {}),
    }, { previous: false });
  }

  #listenStorage() {
    if (this.#stopStorage) return;
    const storage = this.#storage;
    const handler = (event) => {
      if (SESSION_LIST_REASONS.includes(event?.detail?.reason)) this.#notify();
    };
    storage.addEventListener('change', handler);
    this.#stopStorage = () => storage.removeEventListener('change', handler);
  }

  #notify() {
    for (const listener of [...this.#listeners]) listener();
  }
}
