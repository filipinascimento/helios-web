/**
 * A `DocumentCatalog` over a `Map`: for tests, and for a host with storage
 * off that still wants several documents in one visit. Nothing outlives the
 * page.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 6.
 */
import { summaryOf } from './DocumentCatalog.js';

const WRITABLE = Object.freeze(['saved', 'draft']);
const READABLE = Object.freeze(['saved', 'draft', 'previous']);

/**
 * A catalogue that keeps its documents in memory.
 *
 * Every write is atomic: the new record is built aside and replaces the old
 * one only when nothing failed, so a write that throws leaves the record as
 * it was.
 *
 * @public
 * @example
 * const catalog = new MemoryCatalog();
 * const documents = new DocumentController({ helios, catalog });
 * await documents.init();
 * @example
 * // A slow catalogue whose third write fails, for a test.
 * let writes = 0;
 * const catalog = new MemoryCatalog({
 *   delay: () => new Promise((resolve) => setTimeout(resolve, 20)),
 *   failWrite: () => ++writes === 3,
 * });
 */
export class MemoryCatalog {
  #records = new Map();
  #active = null;
  #listeners = new Set();
  #delay;
  #failWrite;

  /**
   * @param {object} [options]
   * @param {(operation: string, id: string | null) => (Promise<void> | void)} [options.delay] - A test hook awaited at the start of every operation (`'list'`, `'read'`, `'write'`, `'rename'`, `'remove'`, `'discardDraft'`, `'activeId'`, `'setActiveId'`).
   * @param {(id: string, which: 'saved' | 'draft', snapshot: object) => boolean} [options.failWrite] - A test hook asked before a write is committed: `true`, or a throw, makes the write fail and leaves the record as it was.
   */
  constructor({ delay = null, failWrite = null } = {}) {
    this.#delay = typeof delay === 'function' ? delay : null;
    this.#failWrite = typeof failWrite === 'function' ? failWrite : null;
  }

  /**
   * What the catalogue keeps: drafts and the save before the last, no thumbnails.
   * @returns {{ drafts: true, previous: true, thumbnails: false }}
   */
  get capabilities() {
    return { drafts: true, previous: true, thumbnails: false };
  }

  /**
   * Every document's summary, in the order they were created.
   * @returns {Promise<import('./DocumentCatalog.js').DocumentSummary[]>}
   */
  async list() {
    await this.#wait('list', null);
    return [...this.#records.values()].map((record) => summaryOf(record));
  }

  /**
   * One snapshot of a document.
   * @param {string} id
   * @param {'saved' | 'draft' | 'previous'} which
   * @returns {Promise<import('./DocumentCatalog.js').Snapshot | null>} A shallow copy of the snapshot, or `null` when the document or the snapshot does not exist.
   */
  async read(id, which) {
    if (!READABLE.includes(which)) throw new TypeError(`MemoryCatalog: "${which}" is not a kind of snapshot.`);
    await this.#wait('read', id);
    const snapshot = this.#records.get(id)?.[which] ?? null;
    return snapshot ? { ...snapshot } : null;
  }

  /**
   * Writes a snapshot, creating the document when the id is new. Writing
   * `'saved'` moves the last save to `previous` and discards the draft.
   * @param {string} id
   * @param {'saved' | 'draft'} which
   * @param {import('./DocumentCatalog.js').Snapshot} snapshot
   * @param {Partial<import('./DocumentCatalog.js').DocumentSummary>} [summary] - `name` and `icon` to store. A new document needs `name`.
   * @returns {Promise<void>}
   * @throws {Error} When the `failWrite` hook says so, or for a draft of a document that does not exist.
   */
  async write(id, which, snapshot, summary = {}) {
    if (!WRITABLE.includes(which)) throw new TypeError(`MemoryCatalog: "${which}" cannot be written.`);
    if (!snapshot || typeof snapshot !== 'object') throw new TypeError('MemoryCatalog: write takes a snapshot.');
    await this.#wait('write', id);
    const old = this.#records.get(id) ?? null;
    if (!old && which === 'draft') throw new Error(`MemoryCatalog: there is no document "${id}" to write a draft of.`);
    const base = old ?? { id: String(id), name: '', icon: 'network', saved: null, draft: null, previous: null };
    const next = { ...base, saved: base.saved, draft: base.draft, previous: base.previous };
    if (typeof summary?.name === 'string') next.name = summary.name;
    if (typeof summary?.icon === 'string' && summary.icon) next.icon = summary.icon;
    if (which === 'saved') {
      next.previous = base.saved;
      next.saved = { ...snapshot };
      next.draft = null;
    } else {
      next.draft = { ...snapshot };
    }
    if (this.#failWrite?.(id, which, snapshot) === true) throw new Error(`MemoryCatalog: the write of "${id}" failed.`);
    this.#records.set(next.id, next);
    this.#notify();
  }

  /**
   * Renames a document.
   * @param {string} id
   * @param {string} name
   * @returns {Promise<void>}
   * @throws {Error} For an unknown id.
   */
  async rename(id, name) {
    await this.#wait('rename', id);
    const record = this.#need(id);
    this.#records.set(id, { ...record, name: String(name) });
    this.#notify();
  }

  /**
   * Deletes a document, and forgets it as the active one.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async remove(id) {
    await this.#wait('remove', id);
    if (!this.#records.delete(id)) return;
    if (this.#active === id) this.#active = null;
    this.#notify();
  }

  /**
   * Deletes the draft of a document.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async discardDraft(id) {
    await this.#wait('discardDraft', id);
    const record = this.#records.get(id);
    if (!record?.draft) return;
    this.#records.set(id, { ...record, draft: null });
    this.#notify();
  }

  /**
   * The document to open at start-up.
   * @returns {Promise<string | null>}
   */
  async activeId() {
    await this.#wait('activeId', null);
    return this.#active;
  }

  /**
   * Remembers the document to open at start-up.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async setActiveId(id) {
    await this.#wait('setActiveId', id);
    this.#active = id == null ? null : String(id);
  }

  /**
   * Calls `listener` after every change of the list.
   * @param {() => void} listener
   * @returns {() => void} Stops the calls.
   */
  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }

  async #wait(operation, id) {
    if (this.#delay) await this.#delay(operation, id);
  }

  #need(id) {
    const record = this.#records.get(id);
    if (!record) throw new Error(`MemoryCatalog: there is no document "${id}".`);
    return record;
  }

  #notify() {
    for (const listener of [...this.#listeners]) listener();
  }
}
