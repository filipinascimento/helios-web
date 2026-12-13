/**
 * The records of the document model and the interface of the storage a
 * `DocumentController` writes to, with the small helpers the controller and
 * the catalogues share.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, sections 5.1 and 6.
 */
import { nextUid } from '../../core/ids.js';

/**
 * The size of a snapshot, without its bytes: what a list shows.
 * @typedef {object} SnapshotInfo
 * @property {number} modified - When the snapshot was taken, in milliseconds since 1970.
 * @property {number} nodes - The number of nodes of its network.
 * @property {number} edges - The number of edges of its network.
 */

/**
 * A document as a list shows it. Summaries are small and are stored apart
 * from the network bytes, so listing does not read networks.
 * @typedef {object} DocumentSummary
 * @property {string} id - The id of the document.
 * @property {string} name - The workspace name.
 * @property {string} icon - A glyph name: `'network'`, `'topics'`, `'club'`, `'cast'`, or a registered icon.
 * @property {SnapshotInfo | null} saved - The last explicit save.
 * @property {SnapshotInfo | null} draft - A recovery draft newer than the save.
 * @property {SnapshotInfo | null} [previous] - The save before the last one, when the catalogue keeps it.
 * @property {string} [thumbnail] - An object URL or data URL, when the catalogue has one.
 */

/**
 * What a document holds at one moment.
 *
 * Two members are an addition for a catalogue backed by the engine's own
 * storage (its sessions), which captures and applies by itself:
 * - a snapshot read from a catalogue may have `apply(helios)`. The controller
 *   then awaits it instead of loading `network` and `view` itself, and still
 *   applies `arrangement` afterwards when the snapshot has one.
 * - the catalogue may have `capture(helios, { arrangement, empty })` (see
 *   `DocumentCatalog`), whose result is the snapshot the controller writes.
 *
 * @typedef {object} Snapshot
 * @property {number} modified - When it was taken, in milliseconds since 1970.
 * @property {number} nodes - The number of nodes.
 * @property {number} edges - The number of edges.
 * @property {boolean} [empty] - `true` for a document with no network: a new workspace before anything is imported.
 * @property {ArrayBuffer | Blob | null} network - The network in a portable format (BXNet unless `format` says otherwise); `null` when empty.
 * @property {string} [format] - The format of `network`. Default: `'bxnet'`.
 * @property {object | null} view - The engine's visualization state (`helios.serializeVisualizationStateAsync()`); `null` when empty.
 * @property {object} arrangement - The `ArrangementModel` snapshot; `{}` when the controller has no arrangement.
 * @property {(helios: object) => Promise<void> | void} [apply] - Shows the snapshot in the engine. When present the controller calls it instead of loading `network` and `view`.
 */

/**
 * The storage a `DocumentController` writes to. It is an interface, so that
 * the browser, a desktop host and a test each bring their own. Every method
 * returns a promise.
 *
 * Writes are atomic: after a failure the record is what it was. A catalogue
 * that cannot promise this says so in its documentation.
 *
 * @typedef {object} DocumentCatalog
 * @property {() => Promise<DocumentSummary[]>} list - Every document's summary.
 * @property {(id: string, which: 'saved' | 'draft' | 'previous') => Promise<Snapshot | null>} read - One snapshot of a document, or `null` when it has none of that kind. Throws for an unknown id only if the catalogue wants to; the controller treats `null` as missing.
 * @property {(id: string, which: 'saved' | 'draft', snapshot: Snapshot, summary: Partial<DocumentSummary>, options?: { beside?: boolean }) => Promise<void>} write - Writes a snapshot, and the fields of `summary` (`name`, `icon`) into the summary; creates the document when the id is new. `options.beside` is `true` when the new document is a copy saved beside the open one (`saveCopy()`): a catalogue that writes through the engine must leave the engine on the open document. Writing `'saved'` moves the last save to `previous` (when the catalogue keeps one) and discards the draft, in the same atomic step.
 * @property {(id: string, name: string) => Promise<void>} rename - Renames a document.
 * @property {(id: string) => Promise<void>} remove - Deletes a document.
 * @property {(id: string) => Promise<void>} discardDraft - Deletes the draft of a document.
 * @property {() => Promise<string | null>} activeId - The document to open at start-up, remembered across reloads. It may name a document that is not stored yet (the session an engine began for this visit): the controller then creates its first document under that id.
 * @property {(id: string, summary?: { name?: string }) => Promise<void>} [begin] - Told before the controller puts the content of a new document `id` in the engine. A catalogue whose engine writes by itself makes `id` the target of those writes here, so that nothing written before the first `write` lands in the document shown before. If the step fails, the controller calls `remove(id)`.
 * @property {(id: string) => Promise<void>} setActiveId - Remembers the document to open at start-up.
 * @property {{ drafts: boolean, previous: boolean, thumbnails: boolean }} capabilities - What the views show: without `previous` there is no "Previous save" row; without `drafts` the recovery switch is absent and the state `draft` never occurs.
 * @property {(listener: () => void) => () => void} [subscribe] - Calls `listener` when the list changed elsewhere, for example in another tab. Returns what stops the calls.
 * @property {(helios: object, context: { arrangement: object, empty: boolean }) => Promise<Snapshot>} [capture] - Makes the snapshot the controller writes, in place of the controller's own capture. For a catalogue backed by the engine's storage.
 * @property {(on: boolean) => void} [automatic] - Turns the writes the catalogue's storage makes by itself on or off. The controller calls it at `init` and whenever whether it writes recovery drafts changes (the setting "Keep a local recovery draft", the `drafts` option, the catalogue's `capabilities.drafts`): `false` means nothing may be written without the controller asking. For a catalogue whose engine writes by itself; a catalogue that writes only when asked leaves it out.
 */

/** The kinds of snapshot a document keeps, in the order a list names them. */
export const SNAPSHOT_KINDS = Object.freeze(['saved', 'draft', 'previous']);

/** The reasons of `helios-document-change`. */
export const DOCUMENT_CHANGE_REASONS = Object.freeze(['open', 'rename', 'save', 'revert', 'create', 'remove']);

/**
 * The size of a snapshot without its bytes.
 * @public
 * @param {Snapshot | SnapshotInfo | null | undefined} snapshot
 * @returns {SnapshotInfo | null} `null` for no snapshot.
 */
export function snapshotInfo(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const count = (value) => (Number.isFinite(value) ? Number(value) : 0);
  return { modified: count(snapshot.modified), nodes: count(snapshot.nodes), edges: count(snapshot.edges) };
}

/**
 * The summary of a document from its fields and snapshots.
 * @public
 * @param {{ id: string, name: string, icon?: string, saved?: Snapshot | null, draft?: Snapshot | null, previous?: Snapshot | null, thumbnail?: string }} record
 * @param {{ previous?: boolean }} [options] - `previous: false` leaves `previous` out, for a catalogue that keeps no earlier save.
 * @returns {DocumentSummary}
 */
export function summaryOf(record, { previous = true } = {}) {
  const summary = {
    id: String(record.id),
    name: String(record.name ?? ''),
    icon: typeof record.icon === 'string' && record.icon ? record.icon : 'network',
    saved: snapshotInfo(record.saved),
    draft: snapshotInfo(record.draft),
  };
  if (previous) summary.previous = snapshotInfo(record.previous);
  if (typeof record.thumbnail === 'string' && record.thumbnail) summary.thumbnail = record.thumbnail;
  return summary;
}

/**
 * Whether a value has every method of the `DocumentCatalog` interface.
 * @public
 * @param {unknown} value
 * @returns {boolean}
 */
export function isDocumentCatalog(value) {
  if (!value || typeof value !== 'object') return false;
  const methods = ['list', 'read', 'write', 'rename', 'remove', 'discardDraft', 'activeId', 'setActiveId'];
  return methods.every((name) => typeof value[name] === 'function') && !!value.capabilities && typeof value.capabilities === 'object';
}

/**
 * A new document id: a random UUID where the platform has one, else an id
 * made of a page-unique id and the time.
 * @public
 * @returns {string}
 */
export function newDocumentId() {
  const crypto = globalThis.crypto;
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
  return `${nextUid('document')}-${Date.now().toString(36)}`;
}
