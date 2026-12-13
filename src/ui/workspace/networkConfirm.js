/**
 * What a workspace without a document model asks before a network replaces
 * work of the engine's session that is not synced: the two questions of the
 * 0.12 interface ("Open Network"), given to the engine as its host hooks
 * (`helios.setHostHooks({ confirmNetworkLoad, confirmUnsyncedSession })`) and
 * asked by the command `network.open`.
 *
 * With a document model nothing is asked: an opened or dropped network
 * becomes a new document and the previous one is kept.
 *
 * Layer 5: workspace.
 */
import { contextOf } from '../core/context.js';
import { resolveString } from '../core/strings.js';

const say = (workspace, key, params) => resolveString(contextOf(workspace, 'strings'), key, params);

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : '');

// When the network bytes of the session were last stored, or null.
function savedAtOf(status) {
  const savedAt = Number(status?.networkData?.savedAt);
  return Number.isFinite(savedAt) && savedAt > 0 ? savedAt : null;
}

// "Not synced yet." or "Last synced {time}.".
function syncSummary(workspace, status) {
  const savedAt = savedAtOf(status);
  return savedAt === null
    ? say(workspace, 'workspace.confirm.notSynced')
    : say(workspace, 'workspace.confirm.lastSynced', { time: new Date(savedAt).toLocaleTimeString() });
}

/**
 * Whether the engine's current session has work that is not synced, and why:
 * a sync that runs or failed, changes or positions not written, or a session
 * whose network was never stored. As the 0.12 Load button read it.
 * @public
 * @param {Element} workspace - The workspace (any element of its scope): its `helios` and its strings are used.
 * @param {object | null} [helios] - Default: `workspace.helios`.
 * @returns {{ status: object, reason: string, summary: string } | null} `null` when there is nothing to lose (or no storage with sessions).
 */
export function unsyncedSessionInfo(workspace, helios = workspace?.helios ?? null) {
  const storage = helios?.storage ?? null;
  if (storage?.capabilities?.sessions !== true || typeof storage.persistenceStatus !== 'function') return null;
  const status = storage.persistenceStatus();
  if (!status?.sessionId) return null;
  const networkData = status.networkData ?? {};
  const sessionSync = status.sessionSync ?? {};
  const syncing = status.syncing === true || sessionSync.pending === true;
  const failed = Boolean(status.lastError) || Boolean(networkData.remoteWarning) || sessionSync.status === 'error';
  const pending = storage.hasPendingStateChanges?.() === true;
  const never = savedAtOf(status) === null;
  let reason = 'workspace.confirm.reason.other';
  if (syncing) reason = 'workspace.confirm.reason.syncing';
  else if (failed) reason = 'workspace.confirm.reason.failed';
  else if (networkData.positionsDirty === true) reason = 'workspace.confirm.reason.positions';
  else if (networkData.dirty === true || pending) reason = 'workspace.confirm.reason.changes';
  else if (never) reason = 'workspace.confirm.reason.never';
  else return null;
  return { status, reason: say(workspace, reason), summary: syncSummary(workspace, status) };
}

// The dialog of 0.12: a heading, the message, a line with the sync summary, Cancel and the confirming button, which
// has the focus.
function ask(workspace, { message, detail, confirmLabel, danger = false }) {
  const dialogs = contextOf(workspace, 'dialogs');
  if (typeof dialogs?.open !== 'function' || !workspace?.ownerDocument) return Promise.resolve(false);
  const doc = workspace.ownerDocument;
  const paragraph = (value, name) => {
    const node = doc.createElement('p');
    node.className = name;
    node.textContent = value;
    return node;
  };
  const dialog = dialogs.open(workspace, {
    heading: say(workspace, 'workspace.confirm.heading'),
    body: [paragraph(message, 'helios-dialog__message'), detail ? paragraph(detail, 'helios-dialog__message') : null],
    actions: [
      { id: 'cancel', label: say(workspace, 'action.cancel'), value: false },
      { id: 'confirm', label: confirmLabel, value: true, variant: danger ? 'danger' : 'primary', autofocus: true },
    ],
  });
  return dialog.closed.then((value) => value === true);
}

/**
 * Asks before a network replaces the engine's session, when that session has
 * work that is not synced ("Open Network", with the file's name, the sync
 * summary and the reason). Nothing is asked otherwise.
 * @public
 * @param {Element} workspace - The workspace.
 * @param {{ sourceName?: string | null }} [detail] - `sourceName`: the name of the file, when it is known.
 * @returns {Promise<boolean>} `true` to go on.
 */
export async function confirmNetworkLoad(workspace, detail = {}) {
  const info = unsyncedSessionInfo(workspace);
  if (!info) return true;
  const name = text(detail?.sourceName);
  return ask(workspace, {
    message: name ? say(workspace, 'workspace.confirm.open.messageNamed', { name }) : say(workspace, 'workspace.confirm.open.message'),
    detail: `${info.summary} ${info.reason}`,
    confirmLabel: say(workspace, 'workspace.confirm.open.confirm'),
  });
}

/**
 * Asks whether to go on when the engine could not sync the session it leaves
 * for a new network: what `storage.startNewSession` asks through its
 * `confirmUnsyncedSession` option.
 * @public
 * @param {Element} workspace - The workspace.
 * @param {{ error?: Error, previousId?: string, status?: object, sourceName?: string | null }} [detail] - What the storage gives, with the name of the file.
 * @returns {Promise<boolean>} `true` to go on without the sync.
 */
export function confirmUnsyncedSession(workspace, detail = {}) {
  const name = text(detail?.sourceName);
  const error = text(detail?.error?.message);
  return ask(workspace, {
    message: name ? say(workspace, 'workspace.confirm.unsynced.messageNamed', { name }) : say(workspace, 'workspace.confirm.unsynced.message'),
    detail: [syncSummary(workspace, detail?.status ?? null), error].filter(Boolean).join(' '),
    confirmLabel: say(workspace, 'workspace.confirm.unsynced.confirm'),
    danger: true,
  });
}

/**
 * Gives the engine of a workspace without a document model the two
 * questions as its host hooks, so that a network file dropped on the canvas
 * asks them.
 * @public
 * @param {Element & { helios?: object | null }} workspace - The workspace.
 * @returns {() => void} Takes the hooks back (the function `setHostHooks` returned); does nothing when the engine has no `setHostHooks`.
 * @example
 * const release = registerNetworkConfirmations(workspace);
 * // ... when the interface goes:
 * release();
 */
export function registerNetworkConfirmations(workspace) {
  const helios = workspace?.helios ?? null;
  if (typeof helios?.setHostHooks !== 'function') return () => {};
  const release = helios.setHostHooks({
    confirmNetworkLoad: (detail) => confirmNetworkLoad(workspace, detail),
    confirmUnsyncedSession: (detail) => confirmUnsyncedSession(workspace, detail),
  });
  return typeof release === 'function' ? release : () => {};
}
