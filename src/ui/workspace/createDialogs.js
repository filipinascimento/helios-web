/**
 * The dialogs that create a network: "New workspace", "Generate network" and
 * "Import tables". Each is a `HeliosDialog` opened in the scope of an
 * element, so the rail, the Import tab, the welcome and the document list
 * open the same thing through the commands `workspace.new`,
 * `network.generate` and `network.import-tables`.
 *
 * Where the result goes depends on the scope. With documents (the context
 * `documents`, a `DocumentController`), "New workspace" makes a new empty
 * document, and the network of the other two goes to `addNetwork`: into the
 * empty current document, else into a new one. Without documents, "New
 * workspace" is not offered and the network replaces the one shown, with
 * `helios.replaceNetwork(network)`, which disposes the old network.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 8.
 * Mockup: `newDialog`, `openTableImport`, `openGenerator` and `createFromGraph`,
 * `studio.js` 771 to 802; `generator` and `tables`, `import.js`.
 */
import { simpleTable } from '../components/charts/simpleTable.js';
import { HeliosButton } from '../components/controls/HeliosButton.js';
import { HeliosTextField } from '../components/controls/HeliosTextField.js';
import { POSITION_ATTRIBUTE, placeOnSpiral } from '../components/data/generators/builtinGenerators.js';
import { TABLE_SLICE_THRESHOLD, readTable } from '../components/data/tables/parseTable.js';
import { sampleTables, tableNetwork } from '../components/data/tables/tableNetwork.js';
import { SettingsBuilder } from '../components/settings/SettingsBuilder.js';
import { HeliosDialog } from '../components/windows/HeliosDialog.js';
import { createElement } from '../core/HeliosElement.js';
import { contextOf } from '../core/context.js';
import { nextUid } from '../core/ids.js';
import { hasString, resolveString } from '../core/strings.js';
import { adoptSheets } from '../core/styles.js';
import { createDialogStyles } from './createDialogs.styles.js';

/** The files "Import tables" asks for. */
export const TABLE_FILE_ACCEPT = '.csv,.tsv,.txt';

// What Enter does not submit from: it already means something there.
const OWN_ENTER = 'button, select, textarea, a[href], [role="button"], [role="combobox"], [role="listbox"], [role="option"], [role="menuitem"]';

const isDocuments = (value) => Boolean(value)
  && typeof value.newDocument === 'function'
  && typeof value.addNetwork === 'function'
  && typeof value.empty === 'function';

// The services of the scope of an element, read now.
function scopeOf(element) {
  if (!element?.ownerDocument) throw new TypeError('Helios UI: a dialog that creates a network needs an element of the workspace or scope it belongs to.');
  const strings = contextOf(element, 'strings');
  const documents = contextOf(element, 'documents');
  return {
    element,
    doc: element.ownerDocument,
    registry: contextOf(element, 'registry') ?? null,
    documents: isDocuments(documents) ? documents : null,
    Dialog: contextOf(element, 'dialogs') ?? HeliosDialog,
    t: (key, params) => resolveString(strings, key, params),
    // The text of an optional key, or a fallback: for labels a host may give without a key.
    text: (key, fallback) => (key && hasString(strings, key) ? resolveString(strings, key) : fallback),
  };
}

function messageOf(scope, error) {
  if (error == null) return '';
  if (typeof error === 'string') return error;
  if (typeof error.key === 'string' && error.name === 'TableError') return scope.t(error.key, error.params);
  return String(error.message ?? error);
}

// After a network or a document was made: the overview, and a notice.
function finish(scope, message) {
  const { element, registry } = scope;
  const commands = contextOf(element, 'commands');
  if (typeof commands?.has === 'function' && commands.has('panel.open')) {
    const overview = registry?.panels?.has?.('workspace') ? { id: 'workspace', tab: 'contents' } : { id: 'data', tab: 'network' };
    // The command reports its own errors to the listeners of its collection.
    Promise.resolve(commands.run('panel.open', overview)).catch(() => {});
  }
  contextOf(element, 'notices')?.show?.(message);
}

// Gives a new network to the documents of the scope, or to its engine. Returns the text of the notice.
async function deliver(scope, name, network) {
  if (!network || typeof network !== 'object') throw new TypeError('Helios UI: the network generator returned no network.');
  if (scope.documents) {
    await scope.documents.addNetwork(name, network);
    return scope.t('create.notice.opened', { name: scope.documents.current?.()?.name ?? name });
  }
  const helios = contextOf(scope.element, 'helios');
  if (typeof helios?.replaceNetwork !== 'function') {
    network.dispose?.();
    throw new Error(scope.t('create.error.noEngine'));
  }
  await helios.replaceNetwork(network);
  return scope.t('create.notice.opened', { name });
}

/**
 * Opens a dialog whose one action makes something. Pressing the action, or
 * Enter in a field, runs `submit`; while it runs the dialog stays open, and
 * when it throws its message is shown under the form (role `alert`) and the
 * dialog stays open. When it succeeds the dialog closes and `finish` runs.
 */
function openForm(scope, { heading, submitLabel, content, submit, ready = true }) {
  const { doc, element, Dialog } = scope;
  const error = createElement(doc, 'p', { class: 'helios-create-dialog__error', role: 'alert', hidden: true, attrs: { id: nextUid('helios-create-error') } });
  const form = createElement(doc, 'div', { class: 'helios-create-dialog' }, [content, error]);
  adoptSheets(element.getRootNode(), [createDialogStyles]);
  const controller = new AbortController();
  const action = Object.freeze({ id: 'submit', label: submitLabel, variant: 'primary' });
  const dialog = Dialog.open(element, { heading, body: form, actions: ready ? [action] : [] });
  let busy = false;
  let created = false;

  let invalid = null;   // the field the message is about
  const setError = (reason, field = null) => {
    const message = messageOf(scope, reason);
    error.textContent = message;
    error.hidden = !message;
    // The field the message is about is invalid, and described by the message.
    if (invalid && invalid !== field) {
      invalid.removeAttribute('aria-invalid');
      invalid.removeAttribute('aria-describedby');
    }
    invalid = message ? field : null;
    if (invalid) {
      invalid.setAttribute('aria-invalid', 'true');
      invalid.setAttribute('aria-describedby', error.id);
    }
  };
  const setBusy = (value) => {
    const button = dialog.querySelector('[data-action="submit"]');
    if (button) button.busy = value;
  };
  const run = async () => {
    if (busy || !dialog.actions?.length) return;
    busy = true;
    setError(null);
    setBusy(true);
    try {
      const message = await submit({ signal: controller.signal });
      if (controller.signal.aborted || message === null) return;
      created = true;
      dialog.close('api');
      finish(scope, message);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason);
    } finally {
      busy = false;
      setBusy(false);
    }
  };

  dialog.addEventListener('helios-open', () => adoptSheets(dialog.getRootNode(), [createDialogStyles]));
  dialog.addEventListener('helios-before-close', (event) => {
    const { reason, action: id } = event.detail ?? {};
    if (reason === 'action' && id === 'submit') {
      event.preventDefault();
      run();
    } else if (busy && reason !== 'api') {
      // A network that is being made is not left behind half-way.
      event.preventDefault();
    }
  });
  dialog.addEventListener('helios-close', () => controller.abort(), { once: true });
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target?.closest?.(OWN_ENTER)) return;
    event.preventDefault();
    run();
  });

  return {
    dialog,
    signal: controller.signal,
    setError,
    // Shows or hides the action: "Import tables" has one only once both tables are read.
    setReady(value) {
      const shown = Boolean(dialog.actions?.length);
      if (shown !== Boolean(value)) dialog.actions = value ? [action] : [];
    },
    done: dialog.closed.then(() => created),
  };
}

/**
 * Opens "New workspace": a field "New workspace name" holding "Untitled
 * workspace", selected, and the action "Create workspace", which calls
 * `documents.newDocument(name)`, closes, opens the overview and notifies
 * "Created workspace".
 *
 * @public
 * @param {Element} scopeElement - The workspace, or any element of its scope. Its context `documents` must be a
 * `DocumentController` (or an object with `newDocument`, `addNetwork` and `empty`).
 * @returns {Promise<boolean>} Resolves when the dialog closes: `true` when a document was made, `false` when the
 * dialog was dismissed.
 * @throws {Error} The promise rejects at once, with no dialog, when the scope keeps no documents.
 * @example
 * registry.commands.register({ id: 'workspace.new', label: 'New workspace', run: () => openNewWorkspaceDialog(workspace) });
 */
export async function openNewWorkspaceDialog(scopeElement) {
  const scope = scopeOf(scopeElement);
  const { doc, t, documents } = scope;
  if (!documents) throw new Error(t('create.error.noDocuments'));
  const field = createElement(doc, HeliosTextField, { label: t('create.workspaceName'), value: t('documents.untitled'), commitOn: 'input' });
  const form = openForm(scope, {
    heading: t('create.newWorkspace'),
    submitLabel: t('create.createWorkspace'),
    content: [field],
    async submit() {
      await documents.newDocument(String(field.inputElement?.value ?? field.value ?? '').trim());
      return t('create.notice.created');
    },
  });
  form.dialog.addEventListener('helios-open', () => field.inputElement?.select?.(), { once: true });
  return form.done;
}

// The choices of a select parameter, with their texts in the language of the dialog.
function optionsOf(scope, param) {
  const raw = typeof param.options === 'function' ? param.options({ weights: [], network: null }) : param.options;
  return (Array.isArray(raw) ? raw : []).map((entry) => (Array.isArray(entry)
    ? { value: entry[0], label: scope.text(entry[2], entry[1] ?? String(entry[0])) }
    : entry));
}

// The control of a parameter, as the Analyze view draws it. A number is not clamped: a value outside its range
// is reported when the form is sent.
function controlOf(scope, ui, param, value) {
  switch (param.type) {
    case 'select':
      return ui.select(null, optionsOf(scope, param), value);
    case 'number': {
      const slider = Number.isFinite(param.sliderMax);
      return ui.number(null, value, slider
        ? { min: param.min, max: param.max, step: param.step, sliderMin: param.min ?? 0, sliderMax: param.sliderMax }
        : { step: param.step });
    }
    case 'text':
      return ui.text(null, value ?? '');
    case 'toggle':
      return ui.toggle(null, value === true);
    default:
      throw new TypeError(`Helios UI: a generator parameter has the unknown type "${param.type}".`);
  }
}

function readValue(param, control) {
  const value = control.value;
  if (param.type === 'number') return value === '' || value == null ? Number.NaN : Number(value);
  if (param.type === 'toggle') return value === true;
  if (param.type === 'text') return String(value ?? '').trim();
  return value;
}

// The message of a number outside its range, or `null`.
function rangeProblem(scope, param, value, label) {
  if (param.type !== 'number') return null;
  const { min, max, step } = param;
  const whole = Number.isInteger(step) && step >= 1;
  const bad = !Number.isFinite(value)
    || (Number.isFinite(min) && value < min)
    || (Number.isFinite(max) && value > max)
    || (whole && !Number.isInteger(value));
  if (!bad) return null;
  return scope.t(param.rangeKey || 'generator.range', { label, min: min ?? '', max: max ?? '' });
}

/**
 * Opens "Generate network": the Model select (the entries of the registry
 * collection `generators`), a row per parameter of the model, and the action
 * "Generate network" (into an empty workspace, or without documents) or
 * "Create workspace". A value out of range, or an error of the generator, is
 * shown in the dialog, which stays open. The network gets start positions on
 * a spiral when it has none, then goes to `documents.addNetwork(model, network)`
 * or `helios.replaceNetwork(network)`; the overview opens and the notice reads
 * "Opened {name}".
 *
 * @public
 * @param {Element} scopeElement - The workspace, or any element of its scope.
 * @returns {Promise<boolean>} Resolves when the dialog closes: `true` when a network was made, `false` when the
 * dialog was dismissed.
 * @throws {Error} The promise rejects at once, with no dialog, when the registry has no generators.
 * @example
 * registry.commands.register({ id: 'network.generate', label: 'Generate network', run: () => openGenerateDialog(workspace) });
 */
export async function openGenerateDialog(scopeElement) {
  const scope = scopeOf(scopeElement);
  const { doc, t, text, registry, documents } = scope;
  const generators = registry?.generators?.list?.() ?? [];
  if (!generators.length) throw new Error(t('create.error.noGenerators'));
  const ui = new SettingsBuilder({ registry: registry ?? undefined, document: doc });
  const remembered = new Map();   // the value of each key, kept when the model changes
  let model = generators[0];
  let fields = new Map();
  const rows = createElement(doc, 'div', { class: 'helios-create-dialog' });

  const reconcile = () => {
    const values = {};
    for (const [key, { param, control }] of fields) values[key] = readValue(param, control);
    for (const { param, row } of fields.values()) {
      const hidden = typeof param.when === 'function' && !param.when(values);
      if (row.hidden !== hidden) row.hidden = hidden;
    }
    return values;
  };
  const show = (id) => {
    for (const [key, { param, control }] of fields) remembered.set(key, readValue(param, control));
    model = generators.find((entry) => entry.id === id) ?? generators[0];
    fields = new Map();
    const list = model.parameters.map((param) => {
      const kept = remembered.get(param.key);
      const control = controlOf(scope, ui, param, kept !== undefined && !Number.isNaN(kept) ? kept : param.initial);
      const row = ui.row(text(param.labelKey, param.label), control);
      fields.set(param.key, { param, control, row });
      return row;
    });
    rows.replaceChildren(...list);
    reconcile();
  };
  rows.addEventListener('change', () => reconcile());
  const select = ui.select(null, generators.map((entry) => ({ value: entry.id, label: text(entry.labelKey, entry.label) })), model.id, (id) => show(id));
  show(model.id);

  const form = openForm(scope, {
    heading: t('generator.heading'),
    submitLabel: t(documents && !documents.empty() ? 'create.createWorkspace' : 'create.generate'),
    content: [ui.row(t('generator.model'), select), rows],
    async submit({ signal }) {
      const values = reconcile();
      for (const { param, row } of fields.values()) {
        if (row.hidden) continue;
        const problem = rangeProblem(scope, param, values[param.key], text(param.labelKey, param.label));
        if (problem) {
          // The dialog stays open, with the message on its field.
          form.setError(problem, fields.get(param.key).control.focusTarget ?? null);
          return null;
        }
      }
      const chosen = model;
      const network = await chosen.generate(values, { signal, t });
      if (signal.aborted) {
        network?.dispose?.();
        return null;
      }
      if (network && typeof network.hasNodeAttribute === 'function' && !network.hasNodeAttribute(POSITION_ATTRIBUTE)) placeOnSpiral(network);
      return deliver(scope, text(chosen.labelKey, chosen.label), network);
    },
  });
  return form.done;
}

/**
 * Opens "Import tables": the file fields "Nodes" and "Edges" (each asks the
 * file service of the scope for a `.csv`, `.tsv` or `.txt` file and shows its
 * name), "Use sample tables", and, once both tables are read, the status
 * "{n} nodes · {m} edges", the selects Node ID, Source, Target and Direction,
 * a preview of the edge table's first three rows and the action "Import
 * network" (into an empty workspace, or without documents) or "Import as new
 * workspace". A table above 5 megabytes is read in slices under a progress
 * bar. Parsing and validation messages are shown in the dialog, which stays
 * open. The network goes to `documents.addNetwork('Imported tables', network)`
 * or `helios.replaceNetwork(network)`; the overview opens and the notice reads
 * "Opened {name}".
 *
 * @public
 * @param {Element} scopeElement - The workspace, or any element of its scope. Its context `files` (a `FileService`)
 * gives the files.
 * @returns {Promise<boolean>} Resolves when the dialog closes: `true` when a network was made, `false` when the
 * dialog was dismissed.
 * @example
 * registry.commands.register({ id: 'network.import-tables', label: 'Import tables', run: () => openImportTablesDialog(workspace) });
 */
export async function openImportTablesDialog(scopeElement) {
  const scope = scopeOf(scopeElement);
  const { doc, t, registry, documents, element } = scope;
  const ui = new SettingsBuilder({ registry: registry ?? undefined, document: doc });
  const tables = { nodes: null, edges: null };
  const reads = { nodes: 0, edges: 0 };
  let slicing = 0;   // tables being read in slices: the progress bar shows while there is one
  const names = {};
  let chosen = null;   // the selects of the columns, while both tables are read
  let form = null;

  const status = createElement(doc, 'p', { class: 'helios-create-dialog__status', 'aria-live': 'polite' });
  const progress = createElement(doc, 'progress', { class: 'helios-create-dialog__progress', max: 1, value: 0, hidden: true });
  const preview = createElement(doc, 'div', { class: 'helios-create-dialog__preview', hidden: true });

  const refresh = () => {
    const { nodes, edges } = tables;
    chosen = null;
    if (!nodes || !edges) {
      preview.hidden = true;
      preview.replaceChildren();
      if (!progress.hidden) return;
      status.textContent = '';
      form?.setReady(false);
      return;
    }
    status.textContent = t('tables.status', {
      nodes: t('tables.nodeCount', { count: nodes.data.length }),
      edges: t('tables.edgeCount', { count: edges.data.length }),
    });
    const columns = (table) => table.header.map((name, index) => ({ value: index, label: name }));
    chosen = {
      id: ui.select(null, columns(nodes), 0),
      source: ui.select(null, columns(edges), 0),
      target: ui.select(null, columns(edges), Math.min(1, edges.header.length - 1)),
      direction: ui.select(null, [{ value: 'undirected', label: t('tables.undirected') }, { value: 'directed', label: t('tables.directed') }], 'undirected'),
    };
    const sheet = simpleTable(doc, edges.header, edges.data.slice(0, 3));
    sheet.setAttribute('aria-label', t('tables.preview'));
    preview.replaceChildren(
      ui.row(t('tables.nodeId'), chosen.id),
      ui.row(t('tables.source'), chosen.source),
      ui.row(t('tables.target'), chosen.target),
      ui.row(t('tables.direction'), chosen.direction),
      createElement(doc, 'div', { class: 'helios-create-dialog__sheet' }, [sheet]),
    );
    preview.hidden = false;
    form?.setReady(true);
  };

  // Reads one table; a newer read of the same table wins.
  const load = async (which, read, name) => {
    const turn = ++reads[which];
    tables[which] = null;
    form?.setError(null);
    refresh();
    let sliced = false;
    try {
      const textOfFile = await read();
      if (turn !== reads[which]) return;
      sliced = textOfFile.length > TABLE_SLICE_THRESHOLD;
      if (sliced) {
        slicing += 1;
        progress.value = 0;
        progress.hidden = false;
        progress.setAttribute('aria-label', t('tables.reading', { name }));
        status.textContent = t('tables.reading', { name });
      }
      const table = await readTable(textOfFile, {
        signal: form?.signal,
        onProgress: (fraction) => { if (turn === reads[which]) progress.value = fraction; },
      });
      if (turn !== reads[which]) return;
      tables[which] = table;
    } catch (reason) {
      if (turn === reads[which] && !form?.signal.aborted) form?.setError(reason);
    } finally {
      if (sliced) {
        slicing -= 1;
        if (slicing === 0) progress.hidden = true;
      }
    }
    if (turn === reads[which]) refresh();
  };

  const buttons = {};
  // The name of the file a table comes from, beside its button and as the button's description.
  const showFile = (which, text) => {
    names[which].textContent = text;
    buttons[which]?.setAttribute('aria-description', text);
  };
  const fileField = (which) => {
    const label = t(`tables.${which}`);
    const name = createElement(doc, 'span', { class: 'helios-create-dialog__file-name', text: t('tables.noFile') });
    const button = createElement(doc, HeliosButton, { label: t('tables.choose') });
    names[which] = name;
    button.addEventListener('helios-press', async () => {
      const files = contextOf(element, 'files');
      if (typeof files?.open !== 'function') {
        form?.setError(t('create.error.noFiles'));
        return;
      }
      let file = null;
      try {
        file = await files.open({ accept: TABLE_FILE_ACCEPT, purpose: 'table' });
      } catch (reason) {
        form?.setError(reason);
        return;
      }
      if (!file || form?.signal.aborted) return;
      showFile(which, file.name || t('tables.noFile'));
      await load(which, () => file.text(), file.name || label);
    });
    const row = ui.row(label, createElement(doc, 'div', { class: 'helios-create-dialog__file' }, [button, name]));
    // Both buttons read "Choose file": each is named with its row too ("Choose file Nodes"), and described by the
    // name of the file it holds (`showFile`).
    const text = row.labelElement.querySelector('[id]');
    button.id = nextUid('helios-tables-choose');
    if (text) button.setAttribute('aria-labelledby', `${button.id} ${text.id}`);
    buttons[which] = button;
    showFile(which, t('tables.noFile'));
    return row;
  };

  const sample = createElement(doc, HeliosButton, { label: t('tables.sample') });
  sample.addEventListener('helios-press', () => {
    reads.nodes += 1;
    reads.edges += 1;
    Object.assign(tables, sampleTables());
    showFile('nodes', t('tables.sampleName'));
    showFile('edges', t('tables.sampleName'));
    form?.setError(null);
    refresh();
  });

  const content = [fileField('nodes'), fileField('edges'), createElement(doc, 'div', { class: 'helios-create-dialog__file' }, [sample]), status, progress, preview];
  form = openForm(scope, {
    heading: t('tables.heading'),
    submitLabel: t(documents && !documents.empty() ? 'create.importAsNew' : 'create.import'),
    content,
    ready: false,
    async submit({ signal }) {
      if (!chosen) return null;
      const network = await tableNetwork(tables.nodes, tables.edges, {
        idColumn: Number(chosen.id.value),
        sourceColumn: Number(chosen.source.value),
        targetColumn: Number(chosen.target.value),
        directed: chosen.direction.value === 'directed',
      });
      if (signal.aborted) {
        network.dispose?.();
        return null;
      }
      return deliver(scope, t('tables.networkName'), network);
    },
  });
  return form.done;
}
