// The document model: docs/ui/spec/13_shell_and_documents.md, sections 5 and 6 (checks shell-doc-03 to -09,
// shell-catalog-01) and section 9 (the reader of `.helios-workspace` files). A fake engine records the calls the
// controller makes; the catalogue is `MemoryCatalog`.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DocumentController, DOCUMENT_EDIT_EVENTS, DOCUMENT_DRAFTS_KEY,
} from '../src/ui/workspace/documents/DocumentController.js';
import { MemoryCatalog } from '../src/ui/workspace/documents/MemoryCatalog.js';
import { readStudioWorkspace } from '../src/ui/workspace/documents/studioWorkspace.js';
import { isDocumentCatalog, snapshotInfo, summaryOf } from '../src/ui/workspace/documents/DocumentCatalog.js';
import { MemorySettings } from '../src/ui/core/settings/MemorySettings.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class FakeNetwork extends EventTarget {
  constructor(nodeCount, edgeCount) {
    super();
    this.nodeCount = nodeCount;
    this.edgeCount = edgeCount;
  }

  on(type, handler, options) {
    this.addEventListener(type, handler, options);
    return () => this.removeEventListener(type, handler, options);
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

class FakeLayout extends EventTarget {
  on(type, handler, options) {
    this.addEventListener(type, handler, options);
    return () => this.removeEventListener(type, handler, options);
  }
}

// The members of Helios the controller uses. A network file is JSON: `{ nodes, edges, view?, serial }`.
class FakeHelios extends EventTarget {
  constructor(nodes = 12, edges = 12) {
    super();
    this.calls = [];
    this.serial = 0;
    this.network = new FakeNetwork(nodes, edges);
    this.view = { size: 1 };
    this.fileBase = null;
    this.behavior = { layout: new FakeLayout() };
    const helios = this;
    this.storage = {
      async saveNetworkSnapshot(format, options) {
        helios.calls.push(['saveNetworkSnapshot', format, options]);
        return new Blob([JSON.stringify({ nodes: helios.network.nodeCount, edges: helios.network.edgeCount, view: helios.view })]);
      },
      async restoreNetworkSnapshot(file, options) {
        helios.calls.push(['restoreNetworkSnapshot', options]);
        await helios.#read(file);
        if (typeof file.name === 'string') helios.fileBase = file.name.replace(/\..*$/, '');
      },
    };
  }

  on(type, handler, options) {
    this.addEventListener(type, handler, options);
    return () => this.removeEventListener(type, handler, options);
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  async saveNetwork(format, options) {
    this.calls.push(['saveNetwork', format, options]);
    this.serial += 1;
    return new Blob([JSON.stringify({ nodes: this.network.nodeCount, edges: this.network.edgeCount, serial: this.serial })]);
  }

  async serializeVisualizationStateAsync() {
    this.calls.push(['serializeVisualizationStateAsync']);
    return structuredClone(this.view);
  }

  async loadNetwork(source, options) {
    this.calls.push(['loadNetwork', options]);
    await this.#read(source);
  }

  async restoreVisualizationState(view) {
    this.calls.push(['restoreVisualizationState']);
    if (view?.broken) throw new Error('The view cannot be read');
    this.view = structuredClone(view);
  }

  async replaceNetwork(network) {
    this.calls.push(['replaceNetwork']);
    this.network = network;
    this.emit('network:replaced', { network });
  }

  networkFile() {
    return { name: null, baseName: this.fileBase, format: null };
  }

  async #read(source) {
    const data = JSON.parse(await source.text());   // a corrupt file throws here, before anything is replaced
    this.network = new FakeNetwork(data.nodes, data.edges);
    if (data.view) this.view = structuredClone(data.view);
    this.emit('network:replaced', { network: this.network });
  }
}

class FakeArrangement {
  state = { focus: 'mapping', docks: { right: ['mapping'] } };
  held = false;
  restored = [];
  #listeners = new Set();

  snapshot() { return structuredClone(this.state); }

  restore(snapshot) {
    this.restored.push(snapshot);
    this.state = structuredClone(snapshot);
    this.emit('restore');
    return true;
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  emit(operation) {
    for (const listener of this.#listeners) listener({ operation, keys: [], state: this.state });
  }
}

class FakeWindow extends EventTarget {}

function setup({ catalog = new MemoryCatalog(), helios = new FakeHelios(), settings = null, ...options } = {}) {
  const arrangement = new FakeArrangement();
  const page = new FakeWindow();
  const documents = new DocumentController({ helios, catalog, arrangement, settings, window: page, draftDelay: 20, ...options });
  const events = [];
  documents.addEventListener('helios-document-change', (event) => events.push(['change', event.detail.reason, event.detail.id]));
  documents.addEventListener('helios-save-state', (event) => events.push(['state', event.detail.state, event.detail.previous]));
  return { documents, helios, catalog, arrangement, page, events };
}

// A catalogue whose writes are counted, and slowed down when asked.
function countingCatalog({ delay = 0, fail = () => false } = {}) {
  const writes = [];
  const catalog = new MemoryCatalog({
    delay: (operation) => (operation === 'write' && delay ? sleep(delay) : undefined),
    failWrite: (id, which, snapshot) => {
      writes.push([id, which, snapshot]);
      return fail(id, which, snapshot);
    },
  });
  return { catalog, writes };
}

const leaveCancelled = (page) => {
  const event = new Event('beforeunload', { cancelable: true });
  page.dispatchEvent(event);
  return event.defaultPrevented;
};

test('the helpers and MemoryCatalog follow the interface', async () => {
  const catalog = new MemoryCatalog();
  assert.equal(isDocumentCatalog(catalog), true);
  assert.equal(isDocumentCatalog({ list() {} }), false);
  assert.deepEqual(catalog.capabilities, { drafts: true, previous: true, thumbnails: false });
  assert.deepEqual(snapshotInfo({ modified: 5, nodes: 2, edges: 1, network: 'x' }), { modified: 5, nodes: 2, edges: 1 });
  assert.equal(snapshotInfo(null), null);
  assert.deepEqual(summaryOf({ id: 'a', name: 'A' }), { id: 'a', name: 'A', icon: 'network', saved: null, draft: null, previous: null });

  let lists = 0;
  catalog.subscribe(() => { lists += 1; });
  const one = { modified: 1, nodes: 1, edges: 0, network: null, view: null, arrangement: {} };
  const two = { ...one, modified: 2 };
  await catalog.write('a', 'saved', one, { name: 'A' });
  await catalog.write('a', 'draft', two, {});
  assert.equal((await catalog.list())[0].draft.modified, 2);
  await catalog.write('a', 'saved', two, {});
  const [summary] = await catalog.list();
  assert.deepEqual([summary.saved.modified, summary.previous.modified, summary.draft], [2, 1, null]);
  await assert.rejects(catalog.write('nobody', 'draft', one, {}));
  await catalog.setActiveId('a');
  await catalog.remove('a');
  assert.equal(await catalog.activeId(), null);
  assert.ok(lists >= 4);
});

test('a write that fails leaves the record as it was', async () => {
  let failing = false;
  const catalog = new MemoryCatalog({ failWrite: () => failing });
  const one = { modified: 1, nodes: 1, edges: 0, network: null, view: null, arrangement: {} };
  await catalog.write('a', 'saved', one, { name: 'A' });
  failing = true;
  await assert.rejects(catalog.write('a', 'saved', { ...one, modified: 9 }, { name: 'B' }));
  const [summary] = await catalog.list();
  assert.deepEqual([summary.name, summary.saved.modified, summary.previous], ['A', 1, null]);
});

test('init creates the first document from what is shown, then opens the active one', async () => {
  const { documents, helios, catalog, events } = setup();
  helios.fileBase = 'karate';
  const current = await documents.init();
  assert.equal(current.name, 'karate');
  assert.equal(documents.state, 'saved');
  assert.equal(await catalog.activeId(), current.id);
  assert.deepEqual(events, [['change', 'create', current.id]]);
  assert.deepEqual(helios.calls.map(([name]) => name), ['serializeVisualizationStateAsync', 'saveNetwork']);
  assert.deepEqual(helios.calls[1].slice(1), ['bxnet', { output: 'blob' }]);
  documents.destroy();

  // Rule 7: another controller over the same catalogue opens the active document.
  const second = setup({ catalog, helios: new FakeHelios(3, 2) });
  await second.documents.addNetwork('Other', new FakeNetwork(5, 4)).catch(() => {});
  assert.equal(second.documents.current(), null, 'nothing is added before init');
  const opened = await second.documents.init();
  assert.equal(opened.id, current.id);
  assert.equal(second.helios.network.nodeCount, 12);
  const load = second.helios.calls.find(([name]) => name === 'loadNetwork');
  assert.deepEqual(load[1], { format: 'bxnet', restoreVisualizationState: false, createSession: false });
  assert.equal(second.arrangement.restored.length, 1);
  second.documents.destroy();
});

test('the active document survives a new controller over the same catalogue (rule 7)', async () => {
  const catalog = new MemoryCatalog();
  const first = setup({ catalog });
  await first.documents.init();
  const other = await first.documents.addNetwork('Other', new FakeNetwork(5, 4));
  first.documents.destroy();
  const second = setup({ catalog, helios: new FakeHelios(1, 0) });
  assert.equal((await second.documents.init()).id, other.id);
  assert.deepEqual([second.helios.network.nodeCount, second.helios.network.edgeCount], [5, 4]);
  second.documents.destroy();
});

test('shell-doc-03: ten saves in a row write ten times in order and end saved', async () => {
  const { catalog, writes } = countingCatalog({ delay: 3 });
  const { documents, events } = setup({ catalog });
  await documents.init();
  writes.length = 0;
  events.length = 0;
  documents.markChanged('test');
  const saves = Array.from({ length: 10 }, () => documents.save());
  assert.equal(documents.state, 'dirty');
  await Promise.all(saves);
  assert.equal(writes.length, 10);
  assert.ok(writes.every(([, which]) => which === 'saved'));
  const serials = [];
  for (const [, , snapshot] of writes) serials.push(JSON.parse(await snapshot.network.text()).serial);
  assert.deepEqual(serials, [...serials].sort((a, b) => a - b));
  assert.equal(new Set(serials).size, 10);
  assert.equal(documents.state, 'saved');
  assert.equal(events.filter(([kind, reason]) => kind === 'change' && reason === 'save').length, 10);
  documents.destroy();
});

test('shell-doc-04 and rule 3: a document that cannot be read leaves the previous one on screen', async () => {
  const { documents, helios, catalog } = setup();
  const first = await documents.init();
  // A record whose network cannot be read.
  await catalog.write('broken', 'saved', { modified: 1, nodes: 3, edges: 2, network: new Blob(['not a network']), view: { size: 9 }, arrangement: {} }, { name: 'Broken' });
  helios.view = { size: 4 };
  await documents.save();
  helios.calls.length = 0;
  await assert.rejects(documents.open('broken'), SyntaxError);
  assert.equal(documents.current().id, first.id);
  assert.deepEqual([helios.network.nodeCount, helios.network.edgeCount, helios.view.size], [12, 12, 4]);
  // The previous document was shown again.
  assert.equal(helios.calls.filter(([name]) => name === 'loadNetwork').length, 2);
  assert.equal(documents.state, 'saved');

  // A view the engine refuses: the network was replaced, and the previous document comes back.
  await catalog.write('view', 'saved', { modified: 1, nodes: 3, edges: 2, network: new Blob([JSON.stringify({ nodes: 3, edges: 2 })]), view: { broken: true }, arrangement: {} }, { name: 'View' });
  await assert.rejects(documents.open('view'), /cannot be read/);
  assert.deepEqual([documents.current().id, helios.network.nodeCount, helios.view.size], [first.id, 12, 4]);
  await assert.rejects(documents.open('nobody'), /Workspace could not be found/);
  documents.destroy();
});

test('shell-doc-05: an edit made while a save is in progress leaves the state dirty', async () => {
  const { catalog } = countingCatalog({ delay: 30 });
  const { documents, events } = setup({ catalog, draftDelay: 10000 });
  await documents.init();
  events.length = 0;
  const saving = documents.save();
  await sleep(10);
  assert.equal(documents.state, 'saving');
  assert.equal(documents.markChanged('edit'), true);
  await saving;
  assert.equal(documents.state, 'dirty');
  assert.equal(documents.changed, true);
  assert.deepEqual(events.filter(([kind]) => kind === 'state').map(([, state]) => state), ['saving', 'dirty']);
  documents.destroy();
});

test('shell-doc-06: drafts off gives dirty and no write, and leaving is confirmed; drafts on gives draft and nothing is asked', async () => {
  for (const off of [{ drafts: false }, { settings: new MemorySettings() }]) {
    const { catalog, writes } = countingCatalog();
    const { documents, page } = setup({ catalog, ...off });
    if (off.settings) {
      assert.deepEqual([off.settings.entry(DOCUMENT_DRAFTS_KEY).scope, off.settings.get(DOCUMENT_DRAFTS_KEY)], ['user', true]);
      off.settings.set(DOCUMENT_DRAFTS_KEY, false, { source: 'ui' });
    }
    await documents.init();
    writes.length = 0;
    assert.equal(leaveCancelled(page), false);
    documents.markChanged('edit');
    await sleep(60);
    assert.equal(documents.state, 'dirty');
    assert.equal(writes.length, 0);
    assert.equal(leaveCancelled(page), true);
    documents.destroy();
    assert.equal(leaveCancelled(page), false, 'destroy removes the listener');
  }

  const { catalog, writes } = countingCatalog();
  const { documents, page } = setup({ catalog });
  await documents.init();
  writes.length = 0;
  documents.markChanged('edit');
  assert.equal(leaveCancelled(page), true);
  await sleep(60);
  assert.equal(documents.state, 'draft');
  assert.deepEqual(writes.map(([, which]) => which), ['draft']);
  assert.equal(documents.current().draft !== null, true);
  assert.equal(leaveCancelled(page), false);

  // With confirmLeave off nothing is asked.
  const quiet = setup({ confirmLeave: false, drafts: false });
  await quiet.documents.init();
  quiet.documents.markChanged('edit');
  assert.equal(leaveCancelled(quiet.page), false);
  quiet.documents.destroy();
  documents.destroy();
});

test('revisions: a draft that finishes after a newer edit leaves the state dirty', async () => {
  const { catalog } = countingCatalog({ delay: 30 });
  const { documents } = setup({ catalog });
  await documents.init();
  documents.markChanged('edit');
  const draft = documents.draft();
  await sleep(5);
  documents.markChanged('edit again');
  await draft;
  assert.equal(documents.state, 'dirty');
  await sleep(90);
  assert.equal(documents.state, 'draft', 'another draft was scheduled');
  documents.destroy();
});

// One edit and the non-edits next to it for each entry of DOCUMENT_EDIT_EVENTS.
const SAMPLES = {
  'settings change': {
    edit: [{ key: 'demo.size', source: 'ui' }],
    not: [{ key: 'demo.size', source: 'api' }, { key: 'demo.user', source: 'ui' }, { key: 'demo.session', source: 'ui' }, { key: 'ui.arrangement', source: 'ui' }, { key: 'unknown', source: 'ui' }],
  },
  'network topology:changed': { edit: [{ kind: 'nodes', op: 'added' }], not: [] },
  'network attribute:changed': {
    edit: [{ scope: 'node', name: 'weight' }, { scope: 'network', name: '_helios_attribute_descriptions' }],
    not: [{ scope: 'node', name: '_helios_visuals_position' }, { scope: 'network', name: '_helios_visualization_state' }],
  },
  'network attribute:removed': {
    edit: [{ scope: 'network', name: '_helios_attribute_descriptions' }],
    not: [{ scope: 'network', name: '_helios_visualization_state' }],
  },
  'helios selection:changed': {
    edit: ['node-selection', 'edge-selection', 'node-selection-set', 'edge-selection-set', 'clear', 'selector-rules', 'restore-attribute', 'options', 'binding'].map((reason) => ({ reason })),
    not: ['restore', 'area-tool', 'save', 'attributes', 'network-replaced', 'ui-binding', 'detach'].map((reason) => ({ reason })),
  },
  'helios camera:move': { edit: ['user', 'interaction', 'ui'].map((origin) => ({ origin })), not: [{ origin: null }, { origin: 'program' }, { origin: 'api' }] },
  'arrangement change': { edit: [{ operation: 'move' }, { operation: 'release' }], not: [{ operation: 'restore' }, { operation: 'adopt' }, { operation: 'mount' }] },
  'layout change': { edit: ['start', 'stop', 'reheat'].map((reason) => ({ reason })), not: [{ reason: 'parameter' }, { reason: 'type-refresh' }] },
  'helios network:replaced': { edit: [{}], not: [] },
};

function fire(setupResult, entry, detail) {
  const { helios, arrangement, settings } = setupResult;
  if (entry.source === 'helios') helios.emit(entry.type, detail);
  else if (entry.source === 'network') helios.network.emit(entry.type, detail);
  else if (entry.source === 'layout') helios.behavior.layout.dispatchEvent(new CustomEvent('change', { detail }));
  else if (entry.source === 'arrangement') arrangement.emit(detail.operation);
  else if (entry.source === 'settings') settings.set(detail.key, settings.get(detail.key) + 1, { source: detail.source });
}

test('shell-doc-07: the listened events are edits, and a programmatic camera move, a hover and a legend redraw are not', async () => {
  assert.ok(Object.isFrozen(DOCUMENT_EDIT_EVENTS));
  assert.deepEqual(DOCUMENT_EDIT_EVENTS.map((entry) => `${entry.source} ${entry.type}`).sort(), Object.keys(SAMPLES).sort());
  const settings = new MemorySettings({
    'demo.size': { type: 'number', default: 1, scope: 'workspace' },
    'demo.user': { type: 'number', default: 1, scope: 'user' },
    'demo.session': { type: 'number', default: 1, scope: 'session' },
    'ui.arrangement': { type: 'number', default: 1, scope: 'workspace' },
    unknown: { type: 'number', default: 1, scope: 'session' },
  });
  const result = setup({ settings, draftDelay: 10000 });
  result.settings = settings;
  const { documents, helios } = result;
  await documents.init();
  for (const entry of DOCUMENT_EDIT_EVENTS) {
    const sample = SAMPLES[`${entry.source} ${entry.type}`];
    await documents.save();
    for (const detail of sample.not) {
      fire(result, entry, detail);
      assert.equal(documents.state, 'saved', `${entry.type} ${JSON.stringify(detail)} is not an edit`);
    }
    for (const detail of sample.edit) {
      await documents.save();
      fire(result, entry, detail);
      assert.equal(documents.state, 'dirty', `${entry.type} ${JSON.stringify(detail)} is an edit`);
    }
  }
  await documents.save();
  // A gesture of the arrangement in progress is not committed; its release is.
  result.arrangement.held = true;
  result.arrangement.emit('resizeSide');
  assert.equal(documents.state, 'saved');
  result.arrangement.held = false;
  // Hovers, a legend redraw and renderer bookkeeping are not listened to.
  for (const type of ['node:hover', 'node:hover:in', 'edge:hover', 'render:after', 'resize', 'legends:changed', 'mappers:changed']) helios.emit(type, {});
  assert.equal(documents.state, 'saved');
  // The network that replaced the first one is followed.
  const next = new FakeNetwork(2, 1);
  await documents.addNetwork('Second', next);
  assert.equal(documents.state, 'saved', 'nothing is an edit inside a document operation');
  next.emit('topology:changed', { kind: 'nodes' });
  assert.equal(documents.state, 'dirty');
  documents.destroy();
  await documents.save();
  next.emit('topology:changed', { kind: 'nodes' });
  assert.equal(documents.state, 'saved', 'nothing is followed after destroy');
});

test('rule 6: changes made while a document operation runs are not edits', async () => {
  const { documents, helios, catalog } = setup();
  await documents.init();
  await catalog.write('slow', 'saved', { modified: 1, nodes: 3, edges: 2, network: new Blob([JSON.stringify({ nodes: 3, edges: 2 })]), view: { size: 2 }, arrangement: {} }, { name: 'Slow' });
  const original = helios.restoreVisualizationState.bind(helios);
  let busyInside = null;
  helios.restoreVisualizationState = async (view) => {
    busyInside = documents.busy;
    helios.emit('camera:move', { origin: 'user' });
    assert.equal(documents.markChanged('inside'), false);
    return original(view);
  };
  await documents.open('slow');
  assert.equal(busyInside, true);
  assert.equal(documents.busy, false);
  assert.equal(documents.state, 'saved');
  documents.destroy();
});

test('shell-doc-08: previous() twice returns to the same save', async () => {
  const { documents, helios } = setup();
  await documents.init();
  helios.view = { size: 2 };
  await documents.save();
  const second = documents.current().saved.modified;
  assert.equal(await documents.previous(), true);
  assert.equal(helios.view.size, 1);
  assert.equal(documents.state, 'saved');
  assert.equal(documents.current().previous.modified, second);
  assert.equal(await documents.previous(), true);
  assert.equal(helios.view.size, 2);
  assert.equal(documents.current().saved.modified, second);
  documents.destroy();

  const fresh = setup();
  await fresh.documents.init();
  assert.equal(await fresh.documents.previous(), false);
  fresh.documents.destroy();
});

test('revert() returns to the last save and discards the draft', async () => {
  const { documents, helios } = setup();
  await documents.init();
  helios.view = { size: 5 };
  documents.markChanged('edit');
  await documents.draft();
  assert.equal(documents.state, 'draft');
  assert.ok(documents.current().draft);
  await documents.revert();
  assert.deepEqual([helios.view.size, documents.state, documents.current().draft, documents.changed], [1, 'saved', null, false]);
  documents.destroy();
});

test('shell-doc-09: duplicate() creates "{name} copy" with the same counts and leaves the original unchanged', async () => {
  const { documents, catalog } = setup();
  const original = await documents.init();
  await documents.rename('Research');
  const before = (await catalog.list())[0];
  const copy = await documents.duplicate();
  assert.equal(copy.name, 'Research copy');
  assert.notEqual(copy.id, original.id);
  assert.deepEqual([copy.saved.nodes, copy.saved.edges], [before.saved.nodes, before.saved.edges]);
  assert.equal(documents.current().id, copy.id);
  assert.deepEqual((await catalog.list()).find((summary) => summary.id === original.id), before);

  // A document that is not the current one is opened first.
  const again = await documents.duplicate(original.id);
  assert.equal(again.name, 'Research copy');
  assert.equal((await catalog.list()).length, 3);
  documents.destroy();
});

test('saveCopy() saves what is shown as a new document and leaves the open one as it is, changes included', async () => {
  const { documents, helios, catalog, events } = setup();
  const original = await documents.init();
  await documents.rename('Research');
  helios.view = { size: 3 };
  documents.markChanged('test');
  const stateBefore = documents.state;
  const savedBefore = (await catalog.list()).find((summary) => summary.id === original.id).saved;
  events.length = 0;

  const copy = await documents.saveCopy();
  assert.equal(copy.name, 'Research copy');
  assert.notEqual(copy.id, original.id);
  // The open document: the same id, the same state, the same save.
  assert.equal(documents.current().id, original.id);
  assert.equal(await catalog.activeId(), original.id);
  assert.equal(documents.state, stateBefore);
  assert.equal(documents.changed, true);
  assert.deepEqual((await catalog.list()).find((summary) => summary.id === original.id).saved, savedBefore);
  assert.deepEqual(events.filter(([kind, reason]) => kind === 'change' && reason === 'copy').map(([, , id]) => id), [copy.id]);
  assert.deepEqual(events.filter(([kind]) => kind === 'state'), []);

  const named = await documents.saveCopy('  Before the filter  ');
  assert.equal(named.name, 'Before the filter');
  assert.equal((await catalog.list()).length, 3);
  assert.equal(documents.current().id, original.id);

  // The copy holds what was shown, the change included, as a save: opening it shows that.
  helios.view = { size: 9 };
  await documents.open(copy.id);
  assert.deepEqual([helios.view.size, documents.state, documents.current().draft], [3, 'saved', null]);
  documents.destroy();
});

test('rename, remove, newDocument, addNetwork, loadFile, openExample', async () => {
  const { documents, helios, catalog, events } = setup();
  const first = await documents.init();
  await assert.rejects(documents.rename('   '), { message: 'Enter a workspace name' });
  await documents.rename('  Topics  ');
  assert.equal(documents.current().name, 'Topics');

  const blank = await documents.newDocument('');
  assert.equal(blank.name, 'Untitled workspace');
  assert.equal(documents.empty(), true);
  assert.equal(documents.current().saved.nodes, 0);
  await assert.rejects(documents.exportFile(), /no network to export/);
  // Into an empty document: fills it and saves it.
  await documents.addNetwork('Ignored', new FakeNetwork(7, 6));
  assert.deepEqual([documents.current().id, documents.current().name, documents.empty(), documents.current().saved.nodes], [blank.id, 'Untitled workspace', false, 7]);
  // Otherwise a new document.
  const added = await documents.addNetwork('Added', new FakeNetwork(4, 3));
  assert.notEqual(added.id, blank.id);
  assert.equal(added.name, 'Added');

  await assert.rejects(documents.remove(added.id), { message: 'The open workspace cannot be deleted' });
  await documents.remove(blank.id);
  assert.equal((await documents.list()).some((summary) => summary.id === blank.id), false);

  const file = new Blob([JSON.stringify({ nodes: 9, edges: 8 })]);
  await documents.loadFile(file, 'bxnet');
  assert.equal(documents.current().id, added.id);
  assert.equal(documents.current().saved.nodes, 9);
  assert.deepEqual(helios.calls.filter(([name]) => name === 'loadNetwork').at(-1)[1], { format: 'bxnet', createSession: false });

  let loads = 0;
  const example = {
    id: 'example:karate', name: 'Karate club', icon: 'club',
    load: async () => { loads += 1; return { network: new FakeNetwork(34, 78), configure: (engine) => { engine.view = { size: 3 }; } }; },
  };
  const karate = await documents.openExample(example);
  assert.deepEqual([karate.id, karate.name, karate.icon, karate.saved.nodes], ['example:karate', 'Karate club', 'club', 34]);
  await documents.open(first.id);
  await documents.openExample(example);
  assert.equal(loads, 1, 'the second time the document is opened');
  assert.equal(documents.current().id, 'example:karate');
  assert.equal(helios.view.size, 3);
  assert.equal(await catalog.activeId(), 'example:karate');
  assert.ok(events.length > 0);
  documents.destroy();
});

test('rule 2: a switch writes a draft of a changed document first', async () => {
  const { catalog, writes } = countingCatalog();
  const { documents, helios } = setup({ catalog, draftDelay: 10000 });
  const first = await documents.init();
  const other = await documents.addNetwork('Other', new FakeNetwork(3, 2));
  await documents.open(first.id);
  writes.length = 0;
  helios.view = { size: 8 };
  documents.markChanged('edit');
  helios.calls.length = 0;
  await documents.open(other.id);
  assert.deepEqual(writes.map(([id, which]) => [id, which]), [[first.id, 'draft']]);
  const names = helios.calls.map(([name]) => name);
  assert.ok(names.indexOf('saveNetwork') < names.indexOf('loadNetwork'), 'the draft is captured before the target is shown');
  assert.equal(documents.state, 'saved');
  // Coming back opens the draft.
  await documents.open(first.id);
  assert.equal(documents.state, 'draft');
  assert.equal(helios.view.size, 8);
  documents.destroy();
});

test('rule 8: every operation dispatches its event, and every change of state', async () => {
  const { documents, events } = setup({ draftDelay: 10000 });
  const first = await documents.init();
  const second = await documents.newDocument('Second');
  await documents.rename('Renamed', first.id);
  documents.markChanged('edit');
  await documents.save();
  await documents.open(first.id);
  await documents.revert();
  await documents.remove(second.id);
  const changes = events.filter(([kind]) => kind === 'change').map(([, reason, id]) => [reason, id]);
  assert.deepEqual(changes, [
    ['create', first.id], ['create', second.id], ['rename', first.id], ['save', second.id],
    ['open', first.id], ['revert', first.id], ['remove', second.id],
  ]);
  const states = events.filter(([kind]) => kind === 'state').map(([, state, previous]) => `${previous}>${state}`);
  assert.deepEqual(states, ['saved>dirty', 'dirty>saving', 'saving>saved']);

  // A failed save gives error, and the next save retries.
  let failing = false;
  const flaky = setup({ catalog: new MemoryCatalog({ failWrite: (id, which) => which === 'saved' && failing }) });
  await flaky.documents.init();
  failing = true;
  flaky.documents.markChanged('edit');
  await assert.rejects(flaky.documents.save());
  assert.equal(flaky.documents.state, 'error');
  failing = false;
  await flaky.documents.save();
  assert.equal(flaky.documents.state, 'saved');
  flaky.documents.destroy();
  documents.destroy();
});

test('a catalogue with capture and snapshots with apply: the controller lets it capture and apply', async () => {
  const applied = [];
  class EngineCatalog extends MemoryCatalog {
    captures = 0;
    async capture(helios, { arrangement, empty }) {
      this.captures += 1;
      const nodes = helios.network.nodeCount;
      const serial = this.captures;
      return {
        nodes, edges: helios.network.edgeCount, modified: Date.now(), empty, network: null, view: null, arrangement,
        apply: async (engine) => { applied.push(serial); engine.network = new FakeNetwork(nodes, 0); },
      };
    }
  }
  const catalog = new EngineCatalog();
  const { documents, helios, arrangement } = setup({ catalog });
  const first = await documents.init();
  await documents.addNetwork('Second', new FakeNetwork(5, 4));
  arrangement.restored.length = 0;
  await documents.open(first.id);
  assert.deepEqual(applied, [1]);
  assert.equal(helios.network.nodeCount, 12);
  assert.equal(arrangement.restored.length, 1, 'the arrangement of the snapshot is applied by the controller');
  const engineCalls = helios.calls.map(([name]) => name);
  for (const name of ['saveNetwork', 'serializeVisualizationStateAsync', 'loadNetwork', 'restoreVisualizationState']) {
    assert.equal(engineCalls.includes(name), false, `${name} is not called`);
  }
  assert.equal(catalog.captures, 2);
  documents.destroy();
});

test('exportFile and importFile go through helios.storage, and exporting another document opens it first', async () => {
  const { documents, helios } = setup();
  const first = await documents.init();
  helios.view = { size: 6 };
  await documents.save();
  const other = await documents.addNetwork('Other', new FakeNetwork(3, 2));
  const blob = await documents.exportFile(first.id);
  assert.equal(documents.current().id, first.id);
  assert.deepEqual(helios.calls.find(([name]) => name === 'saveNetworkSnapshot').slice(1), ['zxnet', { output: 'blob' }]);
  assert.ok(blob instanceof Blob);

  await documents.open(other.id);
  const file = new File([await blob.arrayBuffer()], 'study.zxnet');
  const imported = await documents.importFile(file);
  assert.deepEqual([imported.name, imported.saved.nodes, imported.saved.edges], ['study', 12, 12]);
  assert.equal(helios.view.size, 6);
  assert.deepEqual(helios.calls.find(([name]) => name === 'restoreNetworkSnapshot')[1], { createSession: false, keepMappers: false });

  // A Blob without a name is read as the portable format and named "Imported workspace".
  const anonymous = await documents.importFile(blob);
  assert.equal(anonymous.name, 'Imported workspace');
  assert.deepEqual(helios.calls.filter(([name]) => name === 'restoreNetworkSnapshot').at(-1)[1], { createSession: false, keepMappers: false, format: 'zxnet' });

  // Without storage: savePortableNetwork with the state attached.
  delete helios.storage;
  helios.savePortableNetwork = async (format, options) => {
    helios.calls.push(['savePortableNetwork', format, options]);
    return new Blob(['x']);
  };
  await documents.exportFile();
  assert.deepEqual(helios.calls.at(-1).slice(1), ['zxnet', { includeVisualization: true, output: 'blob' }]);
  documents.destroy();
});

// A `.helios-workspace` file as the design preview writes it (`pack`, workspaces.js lines 146 to 165).
function studioFile(header, network, name = 'study.helios-workspace') {
  const meta = new TextEncoder().encode(typeof header === 'string' ? header : JSON.stringify(header));
  const prefix = new DataView(new ArrayBuffer(4));
  prefix.setUint32(0, meta.length, true);
  return new File(network ? [prefix, meta, network] : [prefix, meta], name);
}

test('readStudioWorkspace reads the container of the design preview and names its four errors', async () => {
  const network = JSON.stringify({ nodes: 34, edges: 78 });
  const header = { format: 'helios-workspace', version: 1, name: 'Club', icon: 'club', view: { size: 7 }, arrangement: { focus: 'mapping', panels: [] }, nodes: 34, edges: 78, modified: 5 };
  const read = await readStudioWorkspace(studioFile(header, network));
  assert.deepEqual([read.name, read.icon, read.empty, read.view, read.nodes, read.edges, read.modified], ['Club', 'club', false, { size: 7 }, 34, 78, 5]);
  assert.equal(await read.network.text(), network);
  const empty = await readStudioWorkspace(studioFile({ format: 'helios-workspace', version: 1, empty: true, arrangement: {} }, null));
  assert.deepEqual([empty.name, empty.empty, empty.network, empty.view], ['Imported workspace', true, null, null]);

  const cases = [
    [new Blob(['1234']), 'documents.file.choose', 'Choose a Helios workspace file'],
    [(() => { const view = new DataView(new ArrayBuffer(8)); view.setUint32(0, 400, true); return new Blob([view]); })(), 'documents.file.header', 'Invalid workspace header'],
    [studioFile('{not json', network), 'documents.file.header', 'Invalid workspace header'],
    [studioFile({ ...header, format: 'other' }, network), 'documents.file.unsupported', 'Unsupported workspace document'],
    [studioFile({ ...header, version: 2 }, network), 'documents.file.unsupported', 'Unsupported workspace document'],
    [studioFile({ ...header, arrangement: undefined }, network), 'documents.file.unsupported', 'Unsupported workspace document'],
    [studioFile(header, null), 'documents.file.missingNetwork', 'Missing workspace graph'],
  ];
  for (const [file, code, message] of cases) {
    await assert.rejects(readStudioWorkspace(file), { code, message });
  }
  // A strings collection translates the messages.
  await assert.rejects(readStudioWorkspace(new Blob(['1']), { strings: { 'documents.file.choose': 'Wählen' } }), { message: 'Wählen' });

  // importFile reads it and creates a document with its name and glyph.
  const { documents, helios, arrangement } = setup();
  await documents.init();
  const imported = await documents.importFile(studioFile(header, network));
  assert.deepEqual([imported.name, imported.icon, imported.saved.nodes, imported.saved.edges], ['Club', 'club', 34, 78]);
  assert.equal(helios.view.size, 7);
  assert.deepEqual(arrangement.restored.at(-1), header.arrangement);
  await assert.rejects(documents.importFile(studioFile({ ...header, version: 3 }, network)), /Unsupported workspace document/);
  assert.equal(documents.current().id, imported.id);
  documents.destroy();
});
