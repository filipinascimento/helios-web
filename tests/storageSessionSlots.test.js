// Sessions keep an explicit save apart from the autosaved draft (C12): docs/persistence.md, "Explicit saves and drafts".
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BrowserStorageManager,
  PERSISTENCE_KINDS,
  SessionStore,
  createPersistenceEnvelope,
} from '../src/index.js';

function wait(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

// An object store like the IndexedDB one, with a log of writes and a switch that makes some writes fail.
function memoryStore() {
  const records = new Map();
  const puts = [];
  const deletes = [];
  const store = {
    records,
    puts,
    deletes,
    failPut: null,
    async put(record) {
      if (store.failPut?.(record)) throw new Error(`put of ${record.id} failed`);
      puts.push(record.id);
      records.set(record.id, structuredClone(record));
      return record;
    },
    async get(id) {
      return records.has(id) ? structuredClone(records.get(id)) : null;
    },
    async getAll() {
      return Array.from(records.values()).map((entry) => structuredClone(entry));
    },
    async delete(id) {
      deletes.push(id);
      records.delete(id);
      return true;
    },
  };
  return store;
}

// A Helios stand-in: the network bytes are [version], so a test can tell which network a record holds.
function setup({ sessionId = 'doc' } = {}) {
  const store = memoryStore();
  const calls = { networkSaves: 0, loads: [], imports: [] };
  const engine = { version: 1, nodes: 12 };
  let storage = null;
  const helios = {
    serializeVisualizationStateAsync: async () => createPersistenceEnvelope(PERSISTENCE_KINDS.visualization, {
      storageState: storage.serializeSnapshot(),
      networkSource: { baseName: `net-${engine.version}`, name: `net-${engine.version}`, nodeCount: engine.nodes, edgeCount: engine.nodes },
    }),
    savePortableNetwork: async () => {
      calls.networkSaves += 1;
      return Uint8Array.from([engine.version]);
    },
    loadNetwork: async (data) => {
      calls.loads.push(Array.from(data));
    },
    importVisualizationState: async (state) => {
      calls.imports.push(state?.payload?.storageState?.state?.overrides?.['doc.size.value'] ?? null);
    },
  };
  storage = new BrowserStorageManager({
    helios,
    sessionId,
    sessionStore: new SessionStore({ store }),
    autosyncMinIntervalMs: 0,
    autosyncInteractionIdleMs: 0,
    sessionThumbnail: false,
    sessionSyncTimingLog: false,
    restore: false,
  });
  storage.states.register(null, 'doc.size', { value: { default: 1, type: 'number' } });
  const edit = (value) => storage.states.set('doc.size.value', value, { source: 'ui', reason: 'test-edit', debounceMs: 5 });
  return { store, calls, engine, storage, edit };
}

const overrideOf = (record) => record?.payload?.visualizationState?.payload?.storageState?.state?.overrides?.['doc.size.value'];
const bytesOf = (record) => Array.from(record?.payload?.networkData?.data ?? []);

test('slots-01: without the new options a session keeps one record, as in 0.12', async () => {
  const { store, storage, edit } = setup();
  await storage.saveSession({ id: 'doc', includeNetwork: true });
  edit(2);
  await wait(60);
  assert.deepEqual([...store.records.keys()].sort(), ['doc', 'doc::network-data']);
  assert.equal(overrideOf(await storage.getSession('doc')), 2);
  const [summary] = await storage.listSessionSummaries({ includeFinished: true });
  assert.equal(summary.draftAt, null);
  assert.equal(summary.savedAt, summary.updatedAt);
  assert.equal(summary.empty, false);
  storage.destroy();
});

test('slots-02: a session stored by 0.12 reads as an explicit save with no draft and opens', async () => {
  const { store, storage, calls } = setup();
  const legacy = createPersistenceEnvelope(PERSISTENCE_KINDS.session, {
    session: { id: 'old', createdAt: 1, updatedAt: 5, workspaceId: 'default', nickname: 'Old', unfinished: true, status: 'active' },
    networkData: { format: 'zxnet', data: Uint8Array.from([7]) },
    visualizationState: createPersistenceEnvelope(PERSISTENCE_KINDS.visualization, {
      storageState: { state: { schema: 'helios-web.state', version: 1, overrides: { 'doc.size.value': 4 } } },
    }),
  });
  legacy.id = 'old';
  await new SessionStore({ store }).put(legacy);
  const [summary] = await storage.listSessionSummaries({ includeFinished: true });
  assert.equal(summary.nickname, 'Old');
  assert.equal(summary.savedAt, 5);
  assert.equal(summary.draftAt, null);
  assert.equal(await storage.restoreSession('old', { slot: 'draft' }), null);
  assert.ok(await storage.restoreSession('old', { slot: 'saved' }));
  assert.deepEqual(calls.loads.at(-1), [7]);
  storage.destroy();
});

test('slots-03: after an explicit save the autosave writes a draft that refers to the unchanged network bytes', async () => {
  const { store, storage, edit, calls } = setup();
  const changes = [];
  storage.addEventListener('change', (event) => changes.push(event.detail));
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  assert.equal(calls.networkSaves, 1);
  const saved = await storage.getSession('doc');
  assert.equal(saved.metadata.slots.explicit, true);
  assert.ok(changes.some((detail) => detail.reason === 'session-save' && detail.slot === 'saved'));

  store.puts.length = 0;
  edit(2);
  await wait(60);
  assert.deepEqual(store.puts, ['doc::draft']);
  assert.equal(calls.networkSaves, 1);
  assert.equal(overrideOf(await storage.getSession('doc')), undefined);
  const draft = await storage.getSession('doc', { slot: 'draft' });
  assert.equal(overrideOf(draft), 2);
  assert.equal(draft.payload.session.id, 'doc');
  assert.equal(draft.payload.networkData.dataRef, 'doc::network-data');
  assert.deepEqual(bytesOf(draft), [1]);
  assert.ok(changes.some((detail) => detail.reason === 'session-state-delta-save' && detail.slot === 'draft'));

  const [summary] = await storage.listSessionSummaries({ includeFinished: true });
  assert.equal(summary.id, 'doc');
  assert.ok(summary.draftAt >= summary.savedAt);
  assert.equal(summary.updatedAt, summary.draftAt);
  assert.equal((await storage.listSessions({ includeFinished: true })).length, 1);
  storage.destroy();
});

test('slots-04: a changed network goes to the draft\'s own record; the explicit save keeps its bytes', async () => {
  const { store, storage, engine, calls } = setup();
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  engine.version = 2;
  storage.markNetworkDirty('test-network-change');
  await wait(850);
  assert.equal(calls.networkSaves, 2);
  assert.deepEqual(bytesOf(await storage.getSession('doc')), [1]);
  const draft = await storage.getSession('doc', { slot: 'draft' });
  assert.equal(draft.payload.networkData.dataRef, 'doc::draft::network-data');
  assert.deepEqual(bytesOf(draft), [2]);
  const [summary] = await storage.listSessionSummaries({ includeFinished: true });
  assert.equal(summary.draftNetworkSource.baseName, 'net-2');
  assert.ok(summary.draftBytes > 0);

  // The newest state is restored without a slot, as in 0.12; each slot on request.
  await storage.restoreSession('doc');
  assert.deepEqual(calls.loads.at(-1), [2]);
  await storage.restoreSession('doc', { slot: 'saved' });
  assert.deepEqual(calls.loads.at(-1), [1]);

  // The next explicit save writes the network again even when told to leave it out, and removes the draft.
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: false });
  assert.deepEqual(bytesOf(await storage.getSession('doc')), [2]);
  assert.equal(await storage.getSession('doc', { slot: 'draft' }), null);
  assert.deepEqual([...store.records.keys()].sort(), ['doc', 'doc::network-data']);
  storage.destroy();
});

test('slots-05: a failed draft write leaves the explicit save as it was', async () => {
  const { store, storage, edit, engine } = setup();
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  const before = structuredClone(store.records.get('doc'));
  const beforeBytes = structuredClone(store.records.get('doc::network-data'));
  store.failPut = (record) => String(record.id).startsWith('doc::draft');
  engine.version = 3;
  const originalError = console.error;
  console.error = () => {};
  try {
    await assert.rejects(storage.saveSession({ id: 'doc', includeNetwork: true }));
    edit(5);
    await wait(60);
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(store.records.get('doc'), before);
  assert.deepEqual(store.records.get('doc::network-data'), beforeBytes);
  assert.equal(store.records.has('doc::draft'), false);
  storage.destroy();
});

test('slots-06: discardSessionDraft removes the draft and its bytes, cancels the pending autosave, and tells', async () => {
  const { store, storage, edit, engine } = setup();
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  engine.version = 2;
  await storage.saveSession({ id: 'doc', includeNetwork: true });
  assert.ok(store.records.has('doc::draft::network-data'));
  const changes = [];
  storage.addEventListener('change', (event) => changes.push(event.detail));
  edit(9);
  assert.equal(await storage.discardSessionDraft('doc'), true);
  await wait(60);
  assert.equal(store.records.has('doc::draft'), false);
  assert.equal(store.records.has('doc::draft::network-data'), false);
  assert.ok(changes.some((detail) => detail.reason === 'session-draft-discard' && detail.sessionId === 'doc' && detail.discarded === true));
  const [summary] = await storage.listSessionSummaries({ includeFinished: true });
  assert.equal(summary.draftAt, null);
  assert.equal(await storage.discardSessionDraft('doc'), false);
  storage.destroy();
});

test('slots-07: an autosave scheduled in one session never lands in the next one after a switch', async () => {
  const { store, storage, edit } = setup({ sessionId: 'first' });
  await storage.saveSession({ id: 'first', explicit: true, includeNetwork: true });
  store.puts.length = 0;
  edit(3);
  await storage.startNewSession({ id: 'second', flushPrevious: false, saveInitialSession: false });
  await wait(80);
  assert.deepEqual(store.puts, []);
  const stats = storage.debugStats();
  assert.ok(stats.recentPersistenceChanges.some((entry) => entry.type === 'session-autosave-dropped' && entry.id === 'first' && entry.reason === 'session-switch'));

  // With the default flush, the edit is written to the previous session before the switch.
  edit(4);
  await storage.startNewSession({ id: 'third', saveInitialSession: false });
  assert.equal(overrideOf(await storage.getSession('second')), 4);
  await wait(80);
  assert.equal(store.records.has('third'), false);
  storage.destroy();
});

test('slots-08: deleteSession deletes both slots and emits change', async () => {
  const { store, storage, engine } = setup();
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  engine.version = 2;
  await storage.saveSession({ id: 'doc', includeNetwork: true });
  const changes = [];
  storage.addEventListener('change', (event) => changes.push(event.detail));
  assert.equal(await storage.deleteSession('doc'), true);
  assert.equal(store.records.size, 0);
  assert.deepEqual(changes.map((detail) => [detail.reason, detail.sessionId, detail.deleted]), [['session-delete', 'doc', true]]);
  storage.destroy();
});

test('slots-09: a session that records "no network" stays empty through autosaves until a save fills it', async () => {
  const { store, storage, calls } = setup();
  await storage.saveSession({ id: 'doc', explicit: true, empty: true, includeNetwork: false });
  assert.equal(calls.networkSaves, 0);
  let [summary] = await storage.listSessionSummaries({ includeFinished: true });
  assert.equal(summary.empty, true);
  assert.equal(summary.networkSource.nodeCount ?? 0, 0);
  // The engine still holds the network it showed before: an autosave of the empty document does not store it.
  storage.markNetworkDirty('network-replaced');
  await wait(850);
  assert.equal(calls.networkSaves, 0);
  assert.equal(store.records.has('doc::network-data'), false);
  assert.equal(store.records.has('doc::draft::network-data'), false);
  [summary] = await storage.listSessionSummaries({ includeFinished: true });
  assert.equal(summary.draftEmpty, true);
  // A save that fills the document stores the network.
  await storage.saveSession({ id: 'doc', explicit: true, empty: false, includeNetwork: true });
  assert.equal(calls.networkSaves, 1);
  [summary] = await storage.listSessionSummaries({ includeFinished: true });
  assert.equal(summary.empty, false);
  assert.equal(summary.draftAt, null);
  assert.deepEqual(bytesOf(await storage.getSession('doc')), [1]);
  storage.destroy();
});

test('slots-10: restoring a 0.12 session by slot sends its autosave to a draft; a rename keeps the draft', async () => {
  const { store, storage, edit } = setup();
  await storage.saveSession({ id: 'doc', includeNetwork: true });
  assert.equal(store.records.get('doc').metadata.slots.explicit, undefined);
  await storage.restoreSession('doc', { slot: 'saved' });
  edit(6);
  await wait(60);
  assert.equal(overrideOf(await storage.getSession('doc', { slot: 'draft' })), 6);
  assert.equal(overrideOf(await storage.getSession('doc')), undefined);
  await storage.setSessionNickname('Renamed', 'doc');
  const [summary] = await storage.listSessionSummaries({ includeFinished: true });
  assert.equal(summary.nickname, 'Renamed');
  assert.notEqual(summary.draftAt, null);
  storage.destroy();
});

test('slots-11: a draft whose base is not the current explicit save is ignored', async () => {
  const { store, storage, edit } = setup();
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  edit(2);
  await wait(60);
  const staleDraft = structuredClone(store.records.get('doc::draft'));
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: false });
  // As if deleting the draft had failed.
  store.records.set('doc::draft', staleDraft);
  const [summary] = await storage.listSessionSummaries({ includeFinished: true });
  assert.equal(summary.draftAt, null);
  assert.equal(await storage.getSession('doc', { slot: 'draft' }), null);
  storage.destroy();
});

test('slots-12: the options are checked', async () => {
  const { storage } = setup();
  await assert.rejects(storage.saveSession({ id: 'doc', explicit: true, draft: true }), TypeError);
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  await assert.rejects(storage.restoreSession('doc', { slot: 'previous' }), TypeError);
  storage.destroy();
});

// The switch for the storage's automatic writes of the current session (`session.autosave`, `setSessionAutosave`).
function autosaveSetup() {
  const listeners = new Map();
  const base = setup();
  const { store, calls, engine } = base;
  base.storage.destroy();
  let storage = null;
  const helios = {
    on(type, listener) {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
      return () => set.delete(listener);
    },
    serializeVisualizationStateAsync: async () => createPersistenceEnvelope(PERSISTENCE_KINDS.visualization, {
      storageState: storage.serializeSnapshot(),
      networkSource: { baseName: `net-${engine.version}`, name: `net-${engine.version}`, nodeCount: engine.nodes, edgeCount: engine.nodes },
    }),
    savePortableNetwork: async () => {
      calls.networkSaves += 1;
      return Uint8Array.from([engine.version]);
    },
  };
  storage = new BrowserStorageManager({
    helios,
    sessionId: 'doc',
    sessionStore: new SessionStore({ store }),
    autosyncMinIntervalMs: 0,
    autosyncInteractionIdleMs: 0,
    sessionThumbnail: false,
    sessionSyncTimingLog: false,
    restore: false,
  });
  storage.states.register(null, 'doc.size', { value: { default: 1, type: 'number' } });
  const edit = (value) => storage.states.set('doc.size.value', value, { source: 'ui', reason: 'test-edit', debounceMs: 5 });
  const emit = (type, detail) => { for (const listener of listeners.get(type) ?? []) listener({ type, detail }); };
  return { store, calls, engine, storage, edit, emit };
}

// An interface that keeps the sessions as its documents opens the session of the visit while it is built, before the
// instance comes to `restoreActiveSession`. The instance must not load it a second time.
test('the start: restoreActiveSession does not load again a session that was restored before it; a later call restores', async () => {
  const first = setup();
  await first.storage.saveSession({ id: 'doc', includeNetwork: true });
  // A second visit: a new storage with the same records, which restores the session as an interface does.
  const second = setup();
  for (const [id, record] of first.store.records) second.store.records.set(id, structuredClone(record));
  const restored = await second.storage.restoreSession('doc', { slot: 'saved' });
  assert.ok(restored);
  assert.equal(second.calls.loads.length, 1);
  // The start of the instance: the session is shown already, and the same envelope is the answer.
  assert.equal(await second.storage.restoreActiveSession({ restoreNetwork: true }), restored);
  assert.equal(second.calls.loads.length, 1);
  // Only the first call looks at what was shown before it: a host that asks later gets a restore.
  assert.ok(await second.storage.restoreActiveSession({ restoreNetwork: true }));
  assert.equal(second.calls.loads.length, 2);
  second.storage.destroy();
  first.storage.destroy();
});

test('the start: restoreActiveSession does not load a session the interface saved explicitly before it', async () => {
  const { calls, storage } = setup();
  // A first visit: the interface creates the document of the visit with an explicit save.
  assert.ok(await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true }));
  assert.equal(await storage.restoreActiveSession({ restoreNetwork: true }), null);
  assert.equal(calls.loads.length, 0);
  // Later the session is restored on request.
  assert.ok(await storage.restoreActiveSession({ restoreNetwork: true }));
  assert.equal(calls.loads.length, 1);
  storage.destroy();
});

test('the start: without an earlier restore or explicit save restoreActiveSession restores, as in 0.12', async () => {
  const first = setup();
  await first.storage.saveSession({ id: 'doc', includeNetwork: true });
  const second = setup();
  for (const [id, record] of first.store.records) second.store.records.set(id, structuredClone(record));
  assert.ok(await second.storage.restoreActiveSession({ restoreNetwork: true }));
  assert.equal(second.calls.loads.length, 1);
  // A save that is not explicit (the manifest the start writes) is no reason to skip either.
  const third = setup();
  await third.storage.saveSession({ id: 'doc', includeNetwork: true });
  assert.ok(await third.storage.restoreActiveSession({ restoreNetwork: true }));
  assert.equal(third.calls.loads.length, 1);
  first.storage.destroy();
  second.storage.destroy();
  third.storage.destroy();
});

test('the session autosave switch (1): by default the storage writes by itself, as before', async () => {
  const { store, storage, edit } = autosaveSetup();
  assert.equal(storage.sessionAutosave, true);
  assert.equal(storage.states.get('session.autosave'), true);
  assert.equal(storage.persistenceStatus().sessionSync.autosave, true);
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  store.puts.length = 0;
  edit(2);
  await wait(60);
  assert.deepEqual(store.puts, ['doc::draft']);
  storage.destroy();
});

test('the session autosave switch (2): off, no edit of any kind writes, and the changes stay tracked', async () => {
  const { store, storage, edit, emit, calls } = autosaveSetup();
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  const changes = [];
  storage.addEventListener('change', (event) => changes.push(event.detail));
  assert.equal(storage.setSessionAutosave(false), false);
  assert.equal(storage.states.get('session.autosave'), false);
  assert.ok(changes.some((detail) => detail.reason === 'session-autosave' && detail.autosave === false));
  // Not stored with the session's state: the host keeps the preference.
  assert.equal(storage.states.overrideKeys().includes('session.autosave'), false);
  store.puts.length = 0;
  const networkSaves = calls.networkSaves;
  edit(2);
  emit('camera:move', { origin: 'interaction', action: 'pan' });
  storage.markNetworkDirty('add-nodes');
  storage.markPositionsDirty('layout-update');
  await wait(900);
  assert.deepEqual(store.puts, []);
  assert.equal(calls.networkSaves, networkSaves);
  assert.equal(storage._sessionAutosaveTimer, null);
  const status = storage.persistenceStatus();
  assert.equal(status.networkData.dirty, true);
  assert.equal(status.networkData.networkDirty, true);
  assert.equal(status.networkData.positionsDirty, true);
  assert.equal(status.sessionSync.autosave, false);
  assert.equal(storage.pendingStateChangeCount() > 0, true);
  storage.destroy();
});

test('the session autosave switch (3): off, an explicit sync or save writes what is pending', async () => {
  const { store, storage, edit, calls } = autosaveSetup();
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  storage.setSessionAutosave(false);
  store.puts.length = 0;
  edit(3);
  storage.markNetworkDirty('add-nodes');
  await storage.sync();
  assert.ok(store.puts.includes('doc::draft'));
  assert.equal(overrideOf(await storage.getSession('doc', { slot: 'draft' })), 3);
  assert.equal(calls.networkSaves, 2);
  assert.equal(storage.persistenceStatus().networkData.networkDirty, false);
  // Nothing is left to write: turning it on again writes nothing.
  store.puts.length = 0;
  storage.setSessionAutosave(true);
  await wait(60);
  assert.deepEqual(store.puts, []);
  // An explicit save writes the state change made while off.
  storage.setSessionAutosave(false);
  edit(4);
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: false });
  assert.equal(overrideOf(await storage.getSession('doc')), 4);
  assert.equal(storage.pendingStateChangeCount(), 0);
  storage.destroy();
});

test('the session autosave switch (4): on again, the pending write happens; a write scheduled before it was switched off is held', async () => {
  const { store, storage, edit } = autosaveSetup();
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  store.puts.length = 0;
  edit(5);
  // Scheduled (5 ms), then switched off before it runs.
  storage.setSessionAutosave(false);
  await wait(60);
  assert.deepEqual(store.puts, []);
  storage.setSessionAutosave(true);
  assert.equal(storage.sessionAutosave, true);
  await wait(900);
  assert.deepEqual(store.puts, ['doc::draft']);
  assert.equal(overrideOf(await storage.getSession('doc', { slot: 'draft' })), 5);
  assert.equal(storage.pendingStateChangeCount(), 0);
  storage.destroy();
});

test('the session autosave switch (5): the state key drives the switch, as a bound setting does', async () => {
  const { store, storage, edit } = autosaveSetup();
  await storage.saveSession({ id: 'doc', explicit: true, includeNetwork: true });
  storage.states.set('session.autosave', false, { source: 'ui', autosave: false });
  assert.equal(storage.sessionAutosave, false);
  store.puts.length = 0;
  edit(7);
  await wait(60);
  assert.deepEqual(store.puts, []);
  storage.states.set('session.autosave', true, { source: 'ui', autosave: false });
  await wait(900);
  assert.deepEqual(store.puts, ['doc::draft']);
  storage.destroy();
});
