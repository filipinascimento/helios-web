/**
 * The dialog "Manage workspace": rename, duplicate, download, save or delete
 * one document. Opened from the "Manage" button of a row of the document
 * list, in the scope of an element.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 7, "The
 * manage dialog". Mockup: `manageDocument`, concepts/workspace/studio/studio.js
 * lines 621 to 632.
 */
import { HeliosTextField } from '../../components/controls/HeliosTextField.js';
import { HeliosDialog } from '../../components/windows/HeliosDialog.js';
import { createElement } from '../../core/HeliosElement.js';
import { contextOf } from '../../core/context.js';
import { fileBaseName } from '../../core/files.js';
import { resolveString } from '../../core/strings.js';
import { adoptSheets } from '../../core/styles.js';
import { DOCUMENT_PORTABLE_FORMAT } from './DocumentController.js';
import { manageDialogStyles } from './manageDialog.styles.js';

// A controller of documents: what the dialog acts on.
const isDocuments = (value) => Boolean(value) && typeof value.list === 'function' && typeof value.rename === 'function';

/**
 * Shows the overview of the workspace, the tab "Contents" of the panel
 * `workspace`, when that panel is registered and the scope has the command
 * `panel.open`. Nothing happens otherwise.
 * @param {Element} element - An element of the workspace or scope.
 * @returns {void}
 */
export function showWorkspaceOverview(element) {
  const commands = contextOf(element, 'commands');
  const registry = contextOf(element, 'registry');
  if (typeof commands?.has !== 'function' || !commands.has('panel.open')) return;
  if (!registry?.panels?.has?.('workspace')) return;
  // The command reports its own errors to the listeners of its collection.
  Promise.resolve(commands.run('panel.open', { id: 'workspace', tab: 'contents' })).catch(() => {});
}

/**
 * Opens "Manage workspace" for one document: a field "Workspace name"
 * holding its name, selected, and the actions Rename, Duplicate, Download,
 * Save workspace (the current document only) and Delete (any other
 * document; it asks first). Each action that succeeds closes the dialog and
 * shows its notice ("Renamed workspace", "Duplicated workspace", "Saved
 * workspace", "Deleted workspace"); one that fails shows its message in the
 * dialog, which stays open. Duplicate then shows the overview. Download
 * saves `documents.exportFile(id)` through the file service of the scope,
 * named after the document, with the portable ending (`.zxnet`).
 *
 * @public
 * @param {Element} scopeElement - The workspace, or any element of its scope. Its context `documents` must be a
 * `DocumentController`; `files` and `notices` are used when the scope has them.
 * @param {string} id - The id of the document to manage.
 * @returns {Promise<string | null>} Resolves when the dialog closes (after the deletion was asked about, for Delete):
 * the id of the action that was done (`'rename'`, `'duplicate'`, `'copy'`, `'download'`, `'save'`, `'delete'`), or `null` when
 * the dialog was dismissed or the deletion was not confirmed.
 * @throws {Error} The promise rejects at once, with no dialog, when the scope keeps no documents or the id is unknown.
 * @example
 * list.addEventListener('helios-document-manage', (event) => openManageDialog(workspace, event.detail.id));
 */
export async function openManageDialog(scopeElement, id) {
  if (!scopeElement?.ownerDocument) throw new TypeError('Helios UI: the manage dialog needs an element of the workspace or scope it belongs to.');
  const element = scopeElement;
  const doc = element.ownerDocument;
  const strings = contextOf(element, 'strings');
  const t = (key, params) => resolveString(strings, key, params);
  const documents = contextOf(element, 'documents');
  if (!isDocuments(documents)) throw new Error(t('create.error.noDocuments'));
  const summary = (await documents.list()).find((entry) => entry.id === id);
  if (!summary) throw new Error(t('documents.notFound'));
  const isCurrent = documents.current?.()?.id === id;
  const Dialog = contextOf(element, 'dialogs') ?? HeliosDialog;
  const notify = (message, kind = 'success') => contextOf(element, 'notices')?.show?.(message, { kind });

  adoptSheets(element.getRootNode(), [manageDialogStyles]);
  const field = createElement(doc, HeliosTextField, { label: t('documents.manage.field'), value: summary.name, commitOn: 'input' });
  const caption = createElement(doc, 'span', { class: 'helios-dialog__label', text: t('documents.manage.name'), 'aria-hidden': 'true' });
  const error = createElement(doc, 'p', { class: 'helios-manage-dialog__error', role: 'alert', hidden: true });
  const body = createElement(doc, 'div', { class: 'helios-manage-dialog' }, [
    createElement(doc, 'div', { class: 'helios-dialog__field' }, [caption, field]),
    error,
  ]);
  const actions = [
    { id: 'rename', label: t('documents.manage.rename'), variant: 'primary' },
    { id: 'duplicate', label: t('documents.manage.duplicate') },
    // A copy of what is shown, with the open workspace left as it is: only the open one has something shown.
    isCurrent ? { id: 'copy', label: t('documents.manage.saveCopy') } : null,
    { id: 'download', label: t('documents.manage.download') },
    isCurrent ? { id: 'save', label: t('documents.manage.save') } : null,
    isCurrent ? null : { id: 'delete', label: t('documents.manage.delete'), variant: 'danger' },
  ].filter(Boolean).map((action) => Object.freeze(action));
  const dialog = Dialog.open(element, { heading: t('documents.manage.heading'), body, actions });
  const name = () => String(field.inputElement?.value ?? field.value ?? '');
  let busy = false;
  let done = null;
  let confirmDelete = false;

  const setError = (reason) => {
    const message = reason == null ? '' : String(reason?.message ?? reason);
    error.textContent = message;
    error.hidden = !message;
  };

  const work = {
    async rename() {
      await documents.rename(name(), id);
      return t('documents.manage.renamed');
    },
    async duplicate() {
      await documents.duplicate(id);
      return t('documents.manage.duplicated');
    },
    async copy() {
      await documents.saveCopy();
      return t('documents.manage.copySaved');
    },
    async download() {
      const files = contextOf(element, 'files');
      if (typeof files?.save !== 'function') throw new Error(t('create.error.noFiles'));
      const blob = await documents.exportFile(id);
      const latest = (await documents.list()).find((entry) => entry.id === id) ?? summary;
      await files.save(blob, `${fileBaseName(latest.name, t('view.export.workspace.untitled'))}.${DOCUMENT_PORTABLE_FORMAT}`, { purpose: 'workspace' });
      return null;
    },
    async save() {
      await documents.save();
      return t('documents.saved');
    },
  };

  const run = async (action) => {
    if (busy) return;
    if (action === 'delete') {
      // The question is a dialog of its own: one dialog of a scope is shown at a time.
      done = 'delete';
      confirmDelete = true;
      dialog.close('api');
      return;
    }
    busy = true;
    setError(null);
    const button = dialog.querySelector(`[data-action="${action}"]`);
    if (button) button.busy = true;
    try {
      const message = await work[action]();
      done = action;
      dialog.close('api');
      if (message) notify(message);
      if (action === 'duplicate') showWorkspaceOverview(element);
    } catch (reason) {
      setError(reason);
    } finally {
      busy = false;
      if (button) button.busy = false;
    }
  };

  dialog.addEventListener('helios-open', () => {
    adoptSheets(dialog.getRootNode(), [manageDialogStyles]);
    field.inputElement?.select?.();
  }, { once: true });
  dialog.addEventListener('helios-before-close', (event) => {
    const { reason, action } = event.detail ?? {};
    if (reason === 'action') {
      event.preventDefault();
      run(action);
    } else if (busy && reason !== 'api') {
      event.preventDefault();
    }
  });
  field.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    run('rename');
  });

  await dialog.closed;
  if (!confirmDelete) return done;
  const confirmed = await Dialog.confirm(element, {
    heading: t('documents.manage.deleteHeading'),
    message: t('documents.manage.deleteMessage', { name: summary.name }),
    confirmLabel: t('documents.manage.delete'),
    danger: true,
  });
  if (!confirmed) return null;
  try {
    await documents.remove(id);
  } catch (reason) {
    notify(String(reason?.message ?? reason), 'error');
    return null;
  }
  notify(t('documents.manage.deleted'));
  return 'delete';
}
