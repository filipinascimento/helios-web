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
const WRITABLE = Object.freeze(['saved', 'draft']);

/** The reasons of the storage's `change` event after which the list of sessions may differ. */
export const SESSION_LIST_REASONS = Object.freeze([
  'session-save', 'session-nickname', 'session-state-delta-save', 'session-delete', 'session-draft-discard',
]);

const count = (value) => (Number.isFinite(Number(value)) && value !== null ? Number(value) : 0);
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const time = (value) => (Number.isFinite(value) ? Number(value) : null);

/**
 * A catalogue whose documents are the sessions of `helios.storage`.
 *
 * - `list()` gives every session of the storage's workspace, finished or not,
 *   with its explicit save and its draft (`listSessionSummaries`, fields
 *   `savedAt` and `draftAt`).
 * - `read(id, 'saved')` and `read(id, 'draft')` give a snapshot whose
 *   `apply(helios)` restores that slot of the session with
 *   `storage.restoreSession(id, { slot })`.
 * - `write(id, 'saved')` makes an explicit save of the engine's current
 *   session (`storage.saveSession({ explicit: true })`, then
 *   `storage.acknowledgeSavedSnapshot()`), which discards its draft; an id the
 *   storage does not know starts a new session with that id
 *   (`storage.startNewSession({ id })`). `write(id, 'draft')` writes the
 *   current session's draft (`storage.flush({ draft: true })`), with the
 *   network bytes and positions only when they changed. Any other id throws:
 *   the engine has one current session, and a session that is not shown
 *   cannot be written.
 * - `discardDraft(id)` deletes the draft (`storage.discardSessionDraft(id)`),
 *   which a revert does after restoring the explicit save.
 * - The engine's own autosave writes the draft of the current session too, so
 *   the draft may be newer than the controller's last `write(id, 'draft')`.
 *   `automatic(on)` turns that autosave off and on
 *   (`storage.setSessionAutosave(on)`, the engine key `session.autosave`): the
 *   controller calls it with whether it writes recovery drafts, so with the
 *   setting "Keep a local recovery draft" off nothing is written by itself.
 * - A document without a network is a session that records "no network"
 *   (`saveSession({ empty: true })`), so that no autosave stores the network
 *   the engine still holds into it.
 * - The arrangement travels in the session as the settings key
 *   `ui.arrangement`, so snapshots of this catalogue carry none.
 *
 * Capabilities: drafts; no previous save (gap S2 of the specification: the
 * engine keeps no earlier explicit save). Thumbnails when the storage can
 * capture one.
 *
 * Writes: a failed draft write never changes the explicit save. An explicit
 * save is as atomic as the engine's session store: a store that throws before
 * it wrote anything leaves the previous save intact, but the store writes a
 * session's network bytes and its record in separate steps.
 *
 * A new document starts its session without flushing the previous one
 * (`flushPrevious: false`): when the catalogue is told about the new document,
 * the controller has already put its content in the engine, and has already
 * written a draft of the previous document's changes.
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
   * What the catalogue keeps: drafts, no previous save, and thumbnails when
   * the storage can capture one.
   * @returns {{ drafts: true, previous: false, thumbnails: boolean }}
   */
  get capabilities() {
    return { drafts: true, previous: false, thumbnails: this.#canCaptureThumbnails() };
  }

  /**
   * Every session of the storage's workspace as a document, newest first.
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary[]>}
   */
  async list() {
    const sessions = await this.#storage.listSessionSummaries({ includeFinished: true });
    return sessions.filter((session) => session?.id != null).map((session) => this.#summaryOf(session));
  }

  /**
   * One snapshot of a document: its explicit save or its draft. Its
   * `apply(helios)` restores that slot of the session through the storage.
   * @param {string} id
   * @param {'saved' | 'draft' | 'previous'} which
   * @returns {Promise<import('./DocumentCatalog.js').Snapshot | null>} `null` for a previous save, a draft the session does not have, or an unknown id.
   */
  async read(id, which) {
    if (!READABLE.includes(which)) throw new TypeError(`SessionCatalog: "${which}" is not a kind of snapshot.`);
    if (which === 'previous' || id == null) return null;
    const target = String(id);
    const session = await this.#session(target);
    if (!session) return null;
    const summary = this.#summaryOf(session);
    const info = summary[which];
    if (!info) return null;
    const empty = which === 'draft' ? session.draftEmpty === true : session.empty === true;
    return {
      ...info,
      empty,
      network: null,
      view: null,
      arrangement: {},
      apply: async (helios) => {
        const storage = helios?.storage ?? this.#storage;
        const restored = await storage.restoreSession(target, { slot: which });
        if (!restored) throw new Error(resolveString(this.#strings, 'documents.notFound'));
      },
    };
  }

  /**
   * Saves the engine's current session, explicitly or as its draft, or starts
   * a new session for an id the storage does not know.
   * @param {string} id
   * @param {'saved' | 'draft'} which - `'saved'`: an explicit save, which discards the draft. `'draft'`: the draft of the current session.
   * @param {import('./DocumentCatalog.js').Snapshot} snapshot - A snapshot made by `capture`; only its `empty` is read, since the engine serializes itself.
   * @param {Partial<import('./DocumentCatalog.js').DocumentSummary>} [summary] - `name` becomes the session's nickname. `icon` is not kept by sessions.
   * @param {{ beside?: boolean }} [options] - `beside: true`, for a new id and `'saved'`: the engine's state is saved as a session of its own and the engine's current session stays the one it was, with what it still has to save.
   * @returns {Promise<void>}
   * @throws {Error} For a known document that is not the engine's current session; for a draft of a document the storage does not know; the store's error when the save fails.
   */
  async write(id, which, snapshot, summary = {}, options = {}) {
    if (!WRITABLE.includes(which)) throw new TypeError(`SessionCatalog: "${which}" cannot be written.`);
    if (!snapshot || typeof snapshot !== 'object') throw new TypeError('SessionCatalog: write takes a snapshot.');
    if (id == null || String(id) === '') throw new TypeError('SessionCatalog: write takes a document id.');
    const target = String(id);
    const storage = this.#storage;
    const name = text(summary?.name) || null;
    const empty = snapshot.empty === true;
    const current = storage.sessionId == null ? null : String(storage.sessionId);
    const known = await this.#session(target);
    if (current === target && known) {
      if (which === 'draft') await this.#draft(target, empty);
      else await this.#save(target, name, empty);
      return;
    }
    if (known) {
      throw new Error(`SessionCatalog: "${target}" is not the engine's current session; open it before writing it.`);
    }
    if (which === 'draft') {
      throw new Error(`SessionCatalog: "${target}" has no explicit save; a draft cannot be its first write.`);
    }
    if (options?.beside === true && current !== null && current !== target) {
      // A copy of what the engine shows. The storage writes a session that is not the current one beside it.
      await storage.saveSession({
        id: target,
        explicit: true,
        empty,
        ...(name ? { nickname: name } : {}),
        reason: 'document-copy',
        includeNetwork: !empty,
        captureThumbnail: !empty && this.#canCaptureThumbnails(),
        retention: { enabled: false },
      });
      return;
    }
    // A new document. The controller has already put its content in the engine,
    // so the previous session is not flushed: that would write this content into it.
    if (current !== target) {
      await storage.startNewSession({
        id: target,
        nickname: name ?? undefined,
        flushPrevious: false,
        saveInitialSession: false,
      });
    }
    await this.#save(target, name, empty);
  }

  /**
   * Makes `id` the session the engine writes to, before the controller puts
   * the content of that new document in the engine: the engine saves by
   * itself after a change, and what it saves between the change and the
   * first `write` would otherwise land in the session shown before. The
   * previous session is not flushed here; the controller has written its
   * draft already.
   * @param {string} id - A document that is not stored yet.
   * @param {{ name?: string }} [summary] - `name` becomes the session's nickname.
   * @returns {Promise<void>}
   */
  async begin(id, summary = {}) {
    if (id == null || String(id) === '') throw new TypeError('SessionCatalog: begin takes a document id.');
    const target = String(id);
    const storage = this.#storage;
    if (storage.sessionId != null && String(storage.sessionId) === target) return;
    await storage.startNewSession({
      id: target,
      nickname: text(summary?.name) || undefined,
      flushPrevious: false,
      saveInitialSession: false,
    });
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
   * Turns the engine's automatic writes of the current session on or off
   * (`storage.setSessionAutosave(on)`, the engine key `session.autosave`). The
   * value is not stored with the session's state: the interface setting that
   * drives it ("Keep a local recovery draft") is the preference. Off, edits are
   * still tracked by the storage, and an explicit save or draft writes them.
   * @param {boolean} on - `false`: nothing is written without the controller asking.
   * @returns {void}
   */
  automatic(on) {
    this.#storage.setSessionAutosave(on !== false);
  }

  /**
   * Renames a document: the session's nickname.
   * @param {string} id
   * @param {string} name
   * @returns {Promise<void>}
   * @throws {Error} For an unknown id.
   */
  async rename(id, name) {
    const renamed = await this.#storage.setSessionNickname(String(name), String(id));
    if (!renamed) throw new Error(resolveString(this.#strings, 'documents.notFound'));
  }

  /**
   * Deletes a document's session, its explicit save and its draft. The
   * storage tells the subscribers (its `change` event, reason `session-delete`).
   * @param {string} id
   * @returns {Promise<void>}
   */
  async remove(id) {
    await this.#storage.deleteSession(String(id));
  }

  /**
   * Deletes the draft of a document, so that its explicit save is its newest
   * state; for the current session the autosave the engine had scheduled is
   * cancelled too.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async discardDraft(id) {
    if (id == null) return;
    await this.#storage.discardSessionDraft(String(id));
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
   * a save or a draft, a rename, a delete, a discarded draft. The storage has
   * no signal from other tabs: a list made again after a page is reopened
   * shows their sessions.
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

  async #session(id) {
    const sessions = await this.#storage.listSessionSummaries({ includeFinished: true });
    return sessions.find((session) => session?.id != null && String(session.id) === id) ?? null;
  }

  async #save(id, name, empty) {
    const storage = this.#storage;
    await storage.saveSession({
      id,
      explicit: true,
      empty,
      ...(name ? { nickname: name } : {}),
      reason: 'document-save',
      includeNetwork: !empty,
      captureThumbnail: !empty && this.#canCaptureThumbnails(),
      retention: { enabled: false },
    });
    storage.acknowledgeSavedSnapshot('document-save');
  }

  async #draft(id, empty) {
    const storage = this.#storage;
    const status = storage.networkData ?? {};
    // Only what changed since the slot written over: the draft refers to the stored bytes otherwise.
    await storage.flush({
      id,
      draft: true,
      empty,
      reason: 'document-draft',
      usePendingAutosaveOptions: true,
      includeNetwork: !empty && status.networkDirty === true,
      includePositions: !empty && status.positionsDirty === true,
      captureThumbnail: empty ? false : 'auto',
    });
    // The state changes the draft holds are written; the network and position flags stay as the save left them.
    storage.acknowledgeSavedSnapshot('document-draft', { network: false, positions: false });
  }

  #summaryOf(session) {
    const source = session.networkSource ?? {};
    const name = text(session.nickname) || text(source.baseName) || text(source.name)
      || resolveString(this.#strings, 'documents.untitled');
    const savedAt = time(session.savedAt) ?? time(session.updatedAt) ?? count(session.createdAt);
    const draftAt = time(session.draftAt);
    const draftSource = session.draftNetworkSource ?? {};
    const thumbnail = typeof session.thumbnail?.dataUrl === 'string' ? session.thumbnail.dataUrl : undefined;
    return summaryOf({
      id: String(session.id),
      name,
      icon: 'network',
      saved: {
        modified: savedAt,
        nodes: session.empty ? 0 : count(source.nodeCount),
        edges: session.empty ? 0 : count(source.edgeCount),
      },
      draft: draftAt == null ? null : {
        modified: draftAt,
        nodes: session.draftEmpty ? 0 : count(draftSource.nodeCount),
        edges: session.draftEmpty ? 0 : count(draftSource.edgeCount),
      },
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
