// The document model over the engine's own sessions: docs/ui/spec/13_shell_and_documents.md, section 6
// ("SessionCatalog: the mapping to the engine", checks shell-catalog-02 to -05) and section 4 ("Resuming").
// A real Helios instance with a browser storage (IndexedDB, one database per test), the controller and SessionCatalog.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const SIZE = 'behaviors.appearance.nodeSizeScale';
const ARRANGEMENT = 'ui.arrangement';

// One database and one workspace per test, so that runs never see each other's sessions.
function storageNames(testInfo) {
  const tag = `${testInfo.project.name}-${testInfo.testId}-${Date.now().toString(36)}`;
  return { dbName: `helios-ui-sessions-${tag}`, workspaceId: `documents-${tag}` };
}

// Makes the engine with a browser storage, the settings store, an arrangement bound to `ui.arrangement`, and
// (unless `controller: false`) the controller over a SessionCatalog. Nothing is returned: tests read plain data.
async function start(page, names, { init = true, controller = true } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async ({ names, key, init, controller }) => {
    await window.__ui.create({
      storage: { type: 'browser', sessions: { dbName: names.dbName } },
      workspaceId: names.workspaceId,
      warnOnUnsavedSessionChanges: false,
    });
    window.__documents = { key, states: [] };
    if (controller) await window.__makeDocuments(init);
  }, { names, key: SIZE, init, controller });
}

// Defined in every page before `start`: builds the controller (kept on the page, never returned).
async function installMaker(page) {
  await page.addInitScript(() => {
    window.__makeDocuments = async (init) => {
      const { lib, helios } = window.__ui;
      const settings = new lib.HeliosStatesStore(helios.states);
      const arrangement = new lib.ArrangementModel();
      const binding = lib.storeArrangement(arrangement, settings, { schedule: (run) => run() });
      const catalog = new lib.SessionCatalog({ helios });
      const documents = new lib.DocumentController({
        helios, catalog, settings, arrangement, draftDelay: 60, confirmLeave: false,
      });
      const states = window.__documents.states;
      documents.addEventListener('helios-save-state', (event) => states.push(event.detail.state));
      const listChanges = { count: 0 };
      catalog.subscribe(() => { listChanges.count += 1; });
      Object.assign(window.__documents, { documents, settings, arrangement, binding, catalog, listChanges });
      if (init) await documents.init();
    };
  });
}

// What a test compares: the counts, the mapped size, the arrangement key, the state and the current document.
const read = (page) => page.evaluate(() => {
  const { documents, settings, key } = window.__documents;
  const { helios } = window.__ui;
  return {
    nodes: helios.network.nodeCount,
    edges: helios.network.edgeCount,
    size: settings.get(key),
    arrangement: JSON.stringify(helios.states.get('ui.arrangement') ?? null),
    state: documents.state,
    name: documents.current()?.name ?? null,
    id: documents.current()?.id ?? null,
    session: helios.storage.sessionId ?? null,
  };
});

const list = (page) => page.evaluate(async () => (await window.__documents.documents.list())
  .map(({ id, name, icon, saved, draft, thumbnail }) => ({ id, name, icon, saved, draft, thumbnail: typeof thumbnail === 'string' })));

// The mapped size stored in one slot of a session (`'saved'` or `'draft'`), or null when the slot is absent.
const storedSize = (page, id, slot) => page.evaluate(async ([sessionId, which]) => {
  const session = await window.__ui.helios.storage.getSession(sessionId, { slot: which });
  if (!session) return null;
  const overrides = session.payload?.visualizationState?.payload?.storageState?.state?.overrides ?? {};
  const key = Object.keys(overrides).find((name) => name.endsWith('nodeSizeScale') || name.endsWith('nodeStyle.sizeScale'));
  return key ? overrides[key] : null;
}, [id, slot]);

// A path of `count` nodes, built in the page with the class of the fixture's network.
const makePath = (count) => {
  const { helios, AttributeType } = window.__ui;
  const HeliosNetwork = helios.network.constructor;
  return HeliosNetwork.create({ directed: false, initialNodes: 0 }).then((network) => {
    network.defineNodeAttribute('_helios_visuals_position', AttributeType.Float, 3);
    const nodes = network.addNodes(count);
    // Allocate first, view second: the buffer is read only inside the access block.
    network.withBufferAccess(() => {
      const position = network.getNodeAttributeBuffer('_helios_visuals_position').view;
      nodes.forEach((id, index) => { position[id * 3] = index * 20 - 40; position[id * 3 + 1] = 0; position[id * 3 + 2] = 0; });
    });
    network.addEdges(Array.from(nodes).slice(1).map((id, index) => [nodes[index], id]));
    return network;
  });
};

const addPath = (page, name, count) => page.evaluate(async ([name, count, source]) => {
  const network = await (0, eval)(`(${source})`)(count);
  const summary = await window.__documents.documents.addNetwork(name, network);
  return summary.id;
}, [name, count, makePath.toString()]);

// Known engine issue, reported to the lead: every `helios.loadNetwork` (which a session restore calls) logs
// "Scheduler lifecycle listener failed RangeError: Paused duration must rebase the transition clock" from
// LabelTransitionManager.rebaseTime. One note is the browser's, not the page's: the GPU driver's performance notes
// (Chromium).
function expectOnlyKnownWarnings(watch) {
  const engineIssue = (text) => text.startsWith('Scheduler lifecycle listener failed ');
  const browserNote = (text) => text.startsWith('[.WebGL-');
  if (watch.warnings.some(engineIssue)) test.info().annotations.push({ type: 'engine-issue', description: 'LabelTransitionManager.rebaseTime warns on loadNetwork' });
  expect(watch.warnings.filter((text) => !engineIssue(text) && !browserNote(text))).toEqual([]);
}

test.describe('SessionCatalog: the document model over the engine sessions', () => {
  test.describe.configure({ timeout: 60000 });
  test.beforeEach(async ({ page }) => { await installMaker(page); });

  test('shell-catalog-02: create, rename, save, edit, a second document, switch, reload, remove', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    await start(page, names);

    const capabilities = await page.evaluate(() => window.__documents.documents.capabilities);
    expect(capabilities).toMatchObject({ drafts: true, previous: false });
    expect(typeof capabilities.thumbnails).toBe('boolean');

    // The first document is a new session of the engine, with the controller's id.
    const first = await read(page);
    expect(first).toMatchObject({ nodes: 12, edges: 12, state: 'saved', name: 'Untitled workspace' });
    expect(first.session).toBe(first.id);
    let documents = await list(page);
    expect(documents).toEqual([expect.objectContaining({ id: first.id, name: 'Untitled workspace', icon: 'network', draft: null })]);
    expect(documents[0].saved).toMatchObject({ nodes: 12, edges: 12 });

    // Rename, save.
    await page.evaluate(async () => {
      await window.__documents.documents.rename('Ring');
      await window.__documents.documents.save();
    });
    expect(await read(page)).toMatchObject({ name: 'Ring', state: 'saved' });
    expect((await list(page))[0]).toMatchObject({ id: first.id, name: 'Ring' });
    // A save captures a thumbnail when the storage can.
    if (capabilities.thumbnails) expect((await list(page))[0].thumbnail).toBe(true);
    testInfo.annotations.push({ type: 'thumbnails', description: String(capabilities.thumbnails) });

    // An edit of a settings key with source `ui`, and an arrangement change: dirty, then a draft; then saved.
    const savedArrangement = await page.evaluate(() => {
      const { settings, key, arrangement } = window.__documents;
      settings.set(key, 2, { source: 'ui' });
      arrangement.open('mapping', { dock: 'right' });
      return JSON.stringify(window.__ui.helios.states.get('ui.arrangement') ?? null);
    });
    expect(savedArrangement).toContain('mapping');
    expect((await read(page)).state).toBe('dirty');
    await expect.poll(async () => (await read(page)).state).toBe('draft');
    expect((await list(page))[0].draft).toMatchObject({ nodes: 12, edges: 12 });
    const beforeSave = (await list(page))[0].saved.modified;
    await page.evaluate(() => window.__documents.documents.save());
    expect(await read(page)).toMatchObject({ state: 'saved', size: 2, arrangement: savedArrangement });
    expect((await list(page))[0].saved.modified).toBeGreaterThanOrEqual(beforeSave);
    expect((await list(page))[0].draft).toBe(null);

    // A second document from another network: a second session, current in the engine.
    const second = await addPath(page, 'Path', 5);
    expect(await read(page)).toMatchObject({ nodes: 5, edges: 4, name: 'Path', id: second, session: second, state: 'saved' });
    const otherArrangement = await page.evaluate(async () => {
      const { documents, settings, key, arrangement } = window.__documents;
      settings.set(key, 3, { source: 'ui' });
      arrangement.close('mapping');
      arrangement.open('layout', { dock: 'left' });
      await documents.save();
      return JSON.stringify(window.__ui.helios.states.get('ui.arrangement') ?? null);
    });
    expect(otherArrangement).not.toBe(savedArrangement);
    expect(await read(page)).toMatchObject({ size: 3, state: 'saved' });
    documents = await list(page);
    expect(documents.map((entry) => entry.id).sort()).toEqual([first.id, second].sort());
    expect(documents.find((entry) => entry.id === second)).toMatchObject({ name: 'Path', saved: { nodes: 5, edges: 4 } });
    expect(documents.find((entry) => entry.id === first.id)).toMatchObject({ name: 'Ring', saved: { nodes: 12, edges: 12 } });

    // Switching restores each session through the engine: network, mapping, and the arrangement key.
    await page.evaluate((id) => window.__documents.documents.open(id), first.id);
    expect(await read(page)).toMatchObject({ nodes: 12, edges: 12, size: 2, arrangement: savedArrangement, id: first.id, session: first.id, name: 'Ring', state: 'saved' });
    expect(await page.evaluate(() => window.__documents.arrangement.isOpen('mapping'))).toBe(true);
    await page.evaluate((id) => window.__documents.documents.open(id), second);
    expect(await read(page)).toMatchObject({ nodes: 5, edges: 4, size: 3, arrangement: otherArrangement, id: second, session: second, state: 'saved' });
    expect(await page.evaluate(() => window.__documents.arrangement.isOpen('layout'))).toBe(true);
    // What the engine does in the frames after a switch is no edit.
    await page.waitForTimeout(400);
    expect((await read(page)).state).toBe('saved');
    expect(await page.evaluate(() => window.__documents.listChanges.count)).toBeGreaterThan(0);

    // Reload with the same database: init() opens the active document with its name, counts, mapping and arrangement.
    await page.evaluate(() => window.__documents.documents.destroy());
    expectOnlyKnownWarnings(watch);
    watch.assertClean();
    const afterReload = watchPage(page);
    await start(page, names);
    expect(await read(page)).toMatchObject({ nodes: 5, edges: 4, size: 3, arrangement: otherArrangement, id: second, session: second, name: 'Path', state: 'saved' });

    // remove() deletes the other document's session.
    await page.evaluate((id) => window.__documents.documents.remove(id), first.id);
    documents = await list(page);
    expect(documents.map((entry) => entry.id)).toEqual([second]);
    expect(await page.evaluate((id) => window.__ui.helios.storage.getSession(id).then((session) => session == null), first.id)).toBe(true);

    await page.evaluate(() => window.__documents.documents.destroy());
    afterReload.assertClean();
    expectOnlyKnownWarnings(afterReload);
  });

  test('shell-catalog-03: a 0.12 session appears with its nickname and counts, is resumed at start-up, and opens', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    await start(page, names, { controller: false });
    // What 0.12 does: the engine saves a session with a nickname; no controller exists yet.
    const legacy = await page.evaluate(async () => {
      const envelope = await window.__ui.helios.storage.saveSession({ nickname: 'Legacy ring', includeNetwork: true, retention: { enabled: false } });
      return envelope?.payload?.session?.id ?? null;
    });
    expect(legacy).toBeTruthy();

    // A new visit: the engine shows its own network; the controller resumes the unfinished session.
    await start(page, names, { init: false });
    expect(await list(page)).toEqual([expect.objectContaining({ id: legacy, name: 'Legacy ring', saved: expect.objectContaining({ nodes: 12, edges: 12 }), draft: null })]);
    await page.evaluate(() => window.__documents.documents.init());
    expect(await read(page)).toMatchObject({ id: legacy, session: legacy, name: 'Legacy ring', nodes: 12, edges: 12, state: 'saved' });

    // Another document, then open() goes back to the 0.12 session.
    const path = await addPath(page, 'Path', 5);
    expect(await read(page)).toMatchObject({ id: path, nodes: 5 });
    await page.evaluate((id) => window.__documents.documents.open(id), legacy);
    expect(await read(page)).toMatchObject({ id: legacy, name: 'Legacy ring', nodes: 12, edges: 12, state: 'saved' });

    await page.evaluate(() => window.__documents.documents.destroy());
    watch.assertClean();
    expectOnlyKnownWarnings(watch);
  });

  test('shell-catalog-04: a document created in one tab appears in the list of another after it is reopened', async ({ page, context }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    await start(page, names);
    const first = (await read(page)).id;
    await page.evaluate(() => window.__documents.documents.rename('From tab one'));

    const other = await context.newPage();
    const otherWatch = watchPage(other);
    await installMaker(other);
    await start(other, names, { init: false });
    expect(await list(other)).toEqual([expect.objectContaining({ id: first, name: 'From tab one', saved: expect.objectContaining({ nodes: 12, edges: 12 }) })]);
    await other.close();

    await page.evaluate(() => window.__documents.documents.destroy());
    watch.assertClean();
    otherWatch.assertClean();
    expectOnlyKnownWarnings(watch);
    expectOnlyKnownWarnings(otherWatch);
  });

  test('shell-catalog-05: a quota error during a save rejects with the store error, gives error, and keeps the previous save', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    await start(page, names);
    await page.evaluate(async () => {
      const { documents, settings, key } = window.__documents;
      settings.set(key, 2, { source: 'ui' });
      await documents.save();
    });
    const id = (await read(page)).id;

    // The stored record, without its bytes: what an intact previous save keeps.
    const record = (sessionId) => window.__ui.helios.storage.getSession(sessionId).then((session) => ({
      updatedAt: session?.payload?.session?.updatedAt ?? null,
      nickname: session?.payload?.session?.nickname ?? null,
      state: JSON.stringify(session?.payload?.visualizationState?.payload?.storageState ?? null),
      bytes: session?.payload?.networkData?.data?.byteLength ?? session?.payload?.networkData?.data?.length ?? 0,
    }));
    const failed = await page.evaluate(async ([sessionId, recordSource]) => {
      const readRecord = (0, eval)(`(${recordSource})`);
      const { documents, settings, key } = window.__documents;
      // The store of the engine's session store (an IndexedDBSessionStore) throws as a full disk does.
      const store = window.__ui.helios.storage.sessionStore.store;
      const put = store.put;
      store.put = () => Promise.reject(new DOMException('The quota has been exceeded.', 'QuotaExceededError'));
      window.__restorePut = () => { store.put = put; };
      const before = await readRecord(sessionId);
      settings.set(key, 4, { source: 'ui' });
      let error = null;
      try { await documents.save(); } catch (caught) { error = { name: caught?.name ?? null, message: String(caught?.message ?? caught) }; }
      const after = await readRecord(sessionId);
      return { error, state: documents.state, before, after };
    }, [id, record.toString()]);
    expect(failed.error).toMatchObject({ name: 'QuotaExceededError' });
    expect(failed.state).toBe('error');
    expect(failed.before.bytes).toBeGreaterThan(0);
    expect(failed.after).toEqual(failed.before);

    // With the store back, the next save writes the edit.
    const saved = await page.evaluate(async ([sessionId, recordSource]) => {
      window.__restorePut();
      await window.__documents.documents.save();
      const after = await (0, eval)(`(${recordSource})`)(sessionId);
      return { state: window.__documents.documents.state, after };
    }, [id, record.toString()]);
    expect(saved.state).toBe('saved');
    expect(saved.after.updatedAt).toBeGreaterThan(failed.before.updatedAt);
    expect(saved.after.state).not.toBe(failed.before.state);

    await page.evaluate(() => window.__documents.documents.destroy());
    // The engine logs the failed save itself, once: the one error this test expects.
    const expected = (text) => text.startsWith('console.error: [HeliosStorage] Session sync failed');
    if (watch.errors.some(expected)) test.info().annotations.push({ type: 'expected-error', description: 'HeliosStorageManager logs the failed session save' });
    expect(watch.errors.filter((text) => !expected(text))).toEqual([]);
    expectOnlyKnownWarnings(watch);
  });

  // Drafts over the engine's sessions (C12: the engine keeps an explicit save apart from the autosaved draft).

  test('shell-doc-02 with the draft step: an edit gives dirty then draft, the explicit save is untouched, and a reload keeps the draft', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    await start(page, names);
    await page.evaluate(async () => {
      const { documents, settings, key } = window.__documents;
      await documents.rename('Drafted');
      settings.set(key, 2, { source: 'ui' });
      await documents.save();
    });
    const { id } = await read(page);
    expect(await read(page)).toMatchObject({ state: 'saved', size: 2, name: 'Drafted' });

    await page.evaluate(() => window.__documents.settings.set(window.__documents.key, 3, { source: 'ui' }));
    expect((await read(page)).state).toBe('dirty');
    await expect.poll(async () => (await read(page)).state).toBe('draft');
    const [entry] = await list(page);
    expect(entry).toMatchObject({ id, name: 'Drafted', saved: { nodes: 12, edges: 12 }, draft: { nodes: 12, edges: 12 } });
    expect(entry.draft.modified).toBeGreaterThanOrEqual(entry.saved.modified);
    // The explicit save keeps the saved value; the draft has the edit.
    expect(await storedSize(page, id, 'saved')).toBe(2);
    expect(await storedSize(page, id, 'draft')).toBe(3);

    // A new visit opens the draft: the edit is there and the state is draft.
    await page.evaluate(() => window.__documents.documents.destroy());
    expectOnlyKnownWarnings(watch);
    watch.assertClean();
    const afterReload = watchPage(page);
    await start(page, names);
    expect(await read(page)).toMatchObject({ id, session: id, name: 'Drafted', size: 3, state: 'draft' });

    // Saving makes it the explicit save and removes the draft.
    await page.evaluate(() => window.__documents.documents.save());
    expect(await read(page)).toMatchObject({ state: 'saved', size: 3 });
    expect((await list(page))[0].draft).toBe(null);
    expect(await storedSize(page, id, 'saved')).toBe(3);
    expect(await storedSize(page, id, 'draft')).toBe(null);

    await page.evaluate(() => window.__documents.documents.destroy());
    expectOnlyKnownWarnings(afterReload);
    afterReload.assertClean();
  });

  test('revert() returns to the explicit save after the engine autosaved a draft, and discards the draft', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    await start(page, names);
    await page.evaluate(async () => {
      const { documents, settings, key } = window.__documents;
      settings.set(key, 2, { source: 'ui' });
      await documents.save();
    });
    const { id } = await read(page);

    // The controller's drafts are off here, so the draft in the storage is the engine's own autosave
    // (flushed at once: while the layout runs the engine postpones a state-only autosave).
    await page.evaluate(async () => {
      const { settings, key } = window.__documents;
      settings.set('workspace.drafts', false, { source: 'ui' });
      settings.set(key, 5, { source: 'ui' });
      await window.__ui.helios.storage.flushAutosync();
    });
    expect((await read(page)).state).toBe('dirty');
    expect(await storedSize(page, id, 'draft')).toBe(5);
    expect(await storedSize(page, id, 'saved')).toBe(2);

    await page.evaluate(() => window.__documents.documents.revert());
    expect(await read(page)).toMatchObject({ id, size: 2, state: 'saved', nodes: 12, edges: 12 });
    expect(await storedSize(page, id, 'draft')).toBe(null);
    // Nothing the engine had scheduled writes a draft back after the revert.
    await page.waitForTimeout(1500);
    expect(await storedSize(page, id, 'draft')).toBe(null);
    expect((await list(page))[0].draft).toBe(null);
    expect((await read(page)).state).toBe('saved');

    await page.evaluate(() => window.__documents.documents.destroy());
    expectOnlyKnownWarnings(watch);
    watch.assertClean();
  });

  // S2 (docs/ui/spec/13_shell_and_documents.md, section 6) is not built: the engine keeps no earlier explicit save.
  test('a network added as a new document never reaches the document shown before, even when the engine autosaves before the first write', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    await start(page, names);
    const first = await read(page);
    expect(first).toMatchObject({ nodes: 12, state: 'saved' });

    // The engine saves by itself after a change. Here it does so at the worst moment: after the new network
    // replaced the engine's and before the catalogue wrote the new document (the capture is that moment).
    const second = await page.evaluate(async ([count, source]) => {
      const { documents, catalog } = window.__documents;
      const storage = window.__ui.helios.storage;
      const capture = catalog.capture.bind(catalog);
      let during = null;
      catalog.capture = async (...args) => {
        during = storage.sessionId;
        storage.markNetworkDirty?.('test');
        await storage.flushAutosync();
        return capture(...args);
      };
      const network = await (0, eval)(`(${source})`)(count);
      const summary = await documents.addNetwork('Second', network);
      catalog.capture = capture;
      return { id: summary.id, during };
    }, [5, makePath.toString()]);
    expect(second.id).not.toBe(first.id);
    // The catalogue was told first: the engine's own save went to the new document.
    expect(second.during).toBe(second.id);
    expect(await read(page)).toMatchObject({ id: second.id, nodes: 5, state: 'saved' });
    expect(await page.evaluate((id) => window.__ui.helios.storage.getSession(id, { slot: 'draft' }), first.id)).toBe(null);

    await page.evaluate((id) => window.__documents.documents.open(id), first.id);
    expect(await read(page)).toMatchObject({ id: first.id, nodes: 12, edges: 12, state: 'saved' });
    expect((await list(page)).map((entry) => entry.id).sort()).toEqual([first.id, second.id].sort());

    await page.evaluate(() => window.__documents.documents.destroy());
    expectOnlyKnownWarnings(watch);
    watch.assertClean();
  });

  test('a new document whose content cannot be shown leaves nothing behind under its id', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    await start(page, names);
    const first = await read(page);

    const failed = await page.evaluate(async () => {
      const { documents } = window.__documents;
      try {
        await documents.openExample({
          id: 'example-that-fails',
          name: 'Broken example',
          load: async () => { throw new Error('the example could not be fetched'); },
        });
        return null;
      } catch (error) {
        return error.message;
      }
    });
    expect(failed).toBe('the example could not be fetched');
    expect(await read(page)).toMatchObject({ id: first.id, session: first.id, nodes: 12, state: 'saved' });
    expect((await list(page)).map((entry) => entry.id)).toEqual([first.id]);
    // The engine writes to the first document again.
    await page.evaluate(async () => {
      const { settings, key } = window.__documents;
      settings.set(key, 3, { source: 'ui' });
      await window.__ui.helios.storage.flushAutosync();
    });
    expect(await storedSize(page, first.id, 'draft')).toBe(3);
    expect((await list(page)).map((entry) => entry.id)).toEqual([first.id]);

    await page.evaluate(() => window.__documents.documents.destroy());
    expectOnlyKnownWarnings(watch);
    watch.assertClean();
  });

  test('shell-doc-08 without S2: the catalogue keeps no previous save, so previous() does nothing and lists have no previous row', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    await start(page, names);
    await page.evaluate(async () => {
      const { documents, settings, key } = window.__documents;
      settings.set(key, 2, { source: 'ui' });
      await documents.save();
      settings.set(key, 3, { source: 'ui' });
      await documents.save();
    });
    const result = await page.evaluate(async () => {
      const { documents } = window.__documents;
      const listed = await documents.list();
      return {
        capabilities: documents.capabilities,
        first: await documents.previous(),
        second: await documents.previous(),
        hasPrevious: listed.some((entry) => 'previous' in entry),
        read: await documents.catalog.read(documents.current().id, 'previous'),
      };
    });
    expect(result).toEqual({
      capabilities: expect.objectContaining({ previous: false }), first: false, second: false, hasPrevious: false, read: null,
    });
    expect(await read(page)).toMatchObject({ size: 3, state: 'saved' });
    await page.evaluate(() => window.__documents.documents.destroy());
    expectOnlyKnownWarnings(watch);
    watch.assertClean();
  });
});
