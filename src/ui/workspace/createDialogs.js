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
import { HeliosIconButton } from '../components/controls/HeliosIconButton.js';
import { HeliosTextField } from '../components/controls/HeliosTextField.js';
import { BUILTIN_GENERATORS, POSITION_ATTRIBUTE, placeOnSpiral } from '../components/data/generators/builtinGenerators.js';
import { modelPreview, drawModel } from '../components/data/generators/modelPreview.js';
import { TABLE_SLICE_THRESHOLD, readTable, validateTable } from '../components/data/tables/parseTable.js';
import { sampleTables, tableNetwork } from '../components/data/tables/tableNetwork.js';
import { SettingsBuilder } from '../components/settings/SettingsBuilder.js';
import { HeliosDialog } from '../components/windows/HeliosDialog.js';
import { createElement } from '../core/HeliosElement.js';
import { contextOf } from '../core/context.js';
import { icon } from '../core/icons.js';
import { nextUid } from '../core/ids.js';
import { hasString, resolveString } from '../core/strings.js';
import { adoptSheets } from '../core/styles.js';
import { createDialogStyles } from './createDialogs.styles.js';

/** The files "Import tables" asks for. */
export const TABLE_FILE_ACCEPT = '.csv,.tsv,.txt,.parquet,.feather,.arrow';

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

// After a network or a document was made: a notice. The panels stay as they are; a workspace shows its overview
// by itself while its document has no network.
function finish(scope, message) {
  contextOf(scope.element, 'notices')?.show?.(message);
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
 * `documents.newDocument(name)`, closes and notifies "Created workspace".
 * A workspace shows its overview while the new document has no network.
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

// Short labels stay outside the drawings so even dense topologies remain legible.
const MODEL_CODES = Object.freeze({
  'small-world': 'WS', 'preferential-attachment': 'BA', 'random-geometric': 'GEO',
  waxman: 'WAX', lattice: 'LA', block: 'SBM', 'erdos-renyi': 'ER',
});

// The control of a parameter, as the Analyze view draws it. A number is not clamped: a value outside its range
// is reported when the form is sent.
function controlOf(scope, ui, param, value, builtin) {
  switch (param.type) {
    case 'select':
      return ui.select(null, optionsOf(scope, param), value);
    case 'number': {
      if (builtin && param.key !== 'seed') {
        return ui.number(null, value, {
          sliderMin: param.min, sliderMax: param.max, step: param.step, scale: param.key === 'nodes' ? 'log' : 'linear',
        });
      }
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
 * Opens "Generate network": the model picker (the entries of the registry
 * collection `generators`), a row per parameter of the model, and the action
 * "Generate network" (into an empty workspace, or without documents) or
 * "Create workspace". A value out of range, or an error of the generator, is
 * shown in the dialog, which stays open. The network gets start positions on
 * a spiral when it has none, then goes to `documents.addNetwork(model, network)`
 * or `helios.replaceNetwork(network)`; the notice reads "Opened {name}" and
 * the panels stay as they are.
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
  const rows = createElement(doc, 'div', { class: 'helios-create-dialog__params' });
  const settings = createElement(doc, 'div', { class: 'helios-create-dialog__settings' }, [rows]);
  const seed = createElement(doc, 'div', { class: 'helios-create-dialog__random' });
  const name = createElement(doc, 'div', { class: 'helios-create-dialog__name', 'aria-live': 'polite' });
  const buttons = new Map();
  const isBuiltin = (entry) => BUILTIN_GENERATORS.some((item) => item.id === entry.id && item.generate === entry.generate);
  const canvas = createElement(doc, 'canvas', { class: 'helios-create-dialog__graph', role: 'img' });
  const badge = createElement(doc, 'span', { class: 'helios-create-dialog__count', hidden: true });
  const preview = createElement(doc, 'div', { class: 'helios-create-dialog__model' }, [canvas, badge]);
  const view = doc.defaultView;
  let frame = 0;
  const redraw = () => {
    if (frame || preview.hidden) return;
    frame = view.requestAnimationFrame(() => {
      frame = 0;
      if (preview.hidden || !canvas.isConnected) return;
      const values = {};
      for (const [key, { param, control }] of fields) {
        const value = readValue(param, control);
        if (rangeProblem(scope, param, value, param.label)) return;
        values[key] = value;
      }
      const graph = modelPreview(model.id, values);
      drawModel(canvas, graph, model.id);
      badge.hidden = graph.nodes.length === graph.total;
      badge.textContent = badge.hidden ? '' : t('generator.sample', { shown: graph.nodes.length, total: graph.total });
    });
  };
  const parameterRow = (label, control, key) => {
    const hint = text(`generator.help.${key}`, '');
    const row = ui.row(label, control, { hint });
    if (hint) row.labelElement.classList.add('helios-create-dialog__help');
    return row;
  };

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
    const builtin = isBuiltin(model);
    for (const [key, button] of buttons) button.pressed = key === model.id;
    name.textContent = text(model.labelKey, model.label);
    preview.hidden = !builtin;
    canvas.setAttribute('aria-label', t('generator.preview', { model: name.textContent }));
    seed.replaceChildren();
    fields = new Map();
    const list = model.parameters.map((param) => {
      const kept = remembered.get(param.key);
      const control = controlOf(scope, ui, param, kept !== undefined && !Number.isNaN(kept) ? kept : param.initial, builtin);
      const row = parameterRow(text(param.labelKey, param.label), control, builtin ? param.key : '');
      fields.set(param.key, { param, control, row });
      if (builtin && param.key === 'seed') {
        const dice = createElement(doc, HeliosIconButton, { icon: 'dice', label: t('generator.randomize') });
        dice.addEventListener('helios-press', () => {
          control.value = view.crypto.getRandomValues(new Uint32Array(1))[0];
          redraw();
        });
        seed.append(row, dice);
        return null;
      }
      if (builtin && param.type === 'number') row.classList.add('helios-create-dialog__parameter');
      if (builtin && param.type === 'toggle') row.layout = 'spread';
      return row;
    });
    rows.replaceChildren(...list.filter(Boolean));
    reconcile();
    redraw();
  };
  rows.addEventListener('input', redraw);
  rows.addEventListener('change', () => { reconcile(); redraw(); });
  seed.addEventListener('input', redraw);
  seed.addEventListener('change', redraw);
  const choose = (id) => {
    if (id === model.id) {
      const current = buttons.get(id);
      if (current) current.pressed = true;
      return;
    }
    form.setError(null);
    show(id);
  };
  const picker = createElement(doc, 'div', { class: 'helios-create-dialog__picker', role: 'group', 'aria-label': t('generator.model') });
  if (generators.every(isBuiltin)) {
    for (const entry of generators) {
      const code = MODEL_CODES[entry.id];
      const button = createElement(doc, HeliosIconButton, {
        icon: `model-${code.toLowerCase()}`, text: code, label: text(entry.labelKey, entry.label),
        hint: text(`generator.name.${code}`, ''), size: 'rail',
      });
      button.addEventListener('helios-press', () => choose(entry.id));
      buttons.set(entry.id, button);
      picker.append(button);
    }
  } else {
    // Hosts can supply arbitrary models without an icon or an abbreviation.
    const options = generators.map((entry) => ({ value: entry.id, label: text(entry.labelKey, entry.label) }));
    picker.append(parameterRow(t('generator.model'), ui.select(null, options, model.id, choose), 'model'));
    picker.classList.add('helios-create-dialog__custom');
  }
  show(model.id);

  const form = openForm(scope, {
    heading: t('generator.heading'),
    submitLabel: t(documents && !documents.empty() ? 'create.createWorkspace' : 'create.generate'),
    content: [createElement(doc, 'div', { class: 'helios-create-dialog__generator' }, [picker, preview, name, settings])],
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
  await form.dialog.updateComplete;
  form.dialog.headerElement.prepend(icon('document-network', { document: doc, icons: registry?.icons }));
  // Keep the dialog's submit action and its busy state together with the parameters.
  form.dialog.footerElement.prepend(seed);
  settings.append(form.dialog.footerElement);
  const observer = new view.ResizeObserver(redraw);
  observer.observe(canvas);
  form.signal.addEventListener('abort', () => {
    observer.disconnect();
    view.cancelAnimationFrame(frame);
  }, { once: true });
  return form.done;
}

/**
 * Opens "Import tables" with Nodes and Edges drop zones and file pickers
 * for CSV, TSV, text, Parquet or Feather V2 (Arrow IPC). The dialog offers
 * "Use sample tables" and, once both tables are read, the status
 * "{n} nodes · {m} edges", the selects Node ID, Source, Target and Direction,
 * a preview of the edge table's first three rows and the action "Import
 * network" (into an empty workspace, or without documents) or "Import as new
 * workspace". A text table above 5 megabytes is read in slices under a progress
 * bar. Parsing and validation messages are shown in the dialog, which stays
 * open. The network goes to `documents.addNetwork('Imported tables', network)`
 * or `helios.replaceNetwork(network)`; the notice reads "Opened {name}" and
 * the panels stay as they are.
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
  const pending = new Set();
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
      form?.setReady(false);
      if (progress.hidden) status.textContent = '';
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
  const load = async (which, file) => {
    const turn = ++reads[which];
    const name = file.name || t(`tables.${which}`);
    // A host may supply an unnamed text Blob through the file service.
    const format = file.name ? file.name.split('.').pop().toLowerCase() : 'txt';
    const signal = form.signal;
    showFile(which, name);
    tables[which] = null;
    form.setError(null);
    pending.delete(which);
    progress.hidden = !pending.size;
    refresh();
    try {
      if (!TABLE_FILE_ACCEPT.split(',').includes('.' + format)) throw new Error(t('tables.error.format'));
      if (file.size > TABLE_SLICE_THRESHOLD) {
        pending.add(which);
        progress.removeAttribute('value');
        progress.hidden = false;
        progress.setAttribute('aria-label', t('tables.reading', { name }));
        status.textContent = t('tables.reading', { name });
      }
      let table;
      if (['parquet', 'feather', 'arrow'].includes(format)) {
        const { decodeColumns } = await import('../components/data/tables/columnarTable.js');
        if (turn !== reads[which] || signal.aborted) return;
        const bytes = await file.arrayBuffer();
        if (turn !== reads[which]) return;
        const { header, data } = await decodeColumns(bytes, format, signal);
        table = validateTable(header, data);
      } else {
        const text = await file.text();
        if (turn !== reads[which]) return;
        table = await readTable(text, {
          signal,
          onProgress: (fraction) => { if (turn === reads[which]) progress.value = fraction; },
        });
      }
      if (turn !== reads[which] || signal.aborted) return;
      tables[which] = table;
    } catch (reason) {
      if (turn === reads[which] && !form?.signal.aborted) form?.setError(reason);
    } finally {
      if (turn === reads[which]) {
        pending.delete(which);
        progress.hidden = !pending.size;
      }
    }
    if (turn === reads[which]) refresh();
  };

  const buttons = {};
  // Keep the full file name available when the drop zone truncates it.
  const showFile = (which, text) => {
    names[which].textContent = text;
    names[which].title = text;
    buttons[which]?.setAttribute('aria-description', text);
  };
  const fileField = (which) => {
    const label = t(`tables.${which}`);
    const name = createElement(doc, 'span', { class: 'helios-create-dialog__file-name', text: t('tables.noFile') });
    const button = createElement(doc, HeliosButton, { label: t('tables.choose'), icon: 'open-network' });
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
      await load(which, file);
    });
    const text = createElement(doc, 'strong', { id: nextUid('helios-tables-label'), text: label });
    const zone = createElement(doc, 'div', {
      class: 'helios-create-dialog__drop', role: 'group', 'aria-labelledby': text.id, dataset: { table: which },
    }, [icon(which, { document: doc, icons: registry?.icons }), text, name, button]);
    for (const type of ['dragenter', 'dragover', 'drop']) {
      zone.addEventListener(type, (event) => {
        event.preventDefault();
        event.stopPropagation();
        const transfer = event.dataTransfer;
        if (type !== 'drop') {
          if (transfer) transfer.dropEffect = 'copy';
          zone.setAttribute('data-drag', '');
          return;
        }
        zone.removeAttribute('data-drag');
        if (transfer?.files.length === 1) load(which, transfer.files[0]);
        else form.setError(t('tables.error.oneFile'));
      });
    }
    zone.addEventListener('dragleave', (event) => {
      if (!zone.contains(event.relatedTarget)) zone.removeAttribute('data-drag');
    });
    button.id = nextUid('helios-tables-choose');
    button.setAttribute('aria-labelledby', `${button.id} ${text.id}`);
    buttons[which] = button;
    showFile(which, t('tables.noFile'));
    return zone;
  };

  const sample = createElement(doc, HeliosButton, { label: t('tables.sample') });
  sample.addEventListener('helios-press', () => {
    reads.nodes += 1;
    reads.edges += 1;
    pending.clear();
    progress.hidden = true;
    Object.assign(tables, sampleTables());
    showFile('nodes', t('tables.sampleName'));
    showFile('edges', t('tables.sampleName'));
    form?.setError(null);
    refresh();
  });

  const content = [
    createElement(doc, 'div', { class: 'helios-create-dialog__files' }, [fileField('nodes'), fileField('edges')]),
    createElement(doc, 'div', { class: 'helios-create-dialog__sample' }, [
      createElement(doc, 'span', { text: t('tables.formats') }), sample,
    ]), status, progress, preview,
  ];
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
