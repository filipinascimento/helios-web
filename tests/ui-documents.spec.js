// The document model with a real Helios instance: docs/ui/spec/13_shell_and_documents.md, sections 5 and 9.
// Two documents from two networks, the save states driven by a settings write of the interface, a revert, and the
// portable file that `exportFile` writes and `importFile` opens. The catalogue is `MemoryCatalog`.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const SIZE = 'behaviors.appearance.nodeSizeScale';

async function start(page) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async (key) => {
    await window.__ui.create();
    const { lib, helios } = window.__ui;
    const settings = new lib.HeliosStatesStore(helios.states);
    const arrangement = new lib.ArrangementModel();
    const documents = new lib.DocumentController({
      helios, catalog: new lib.MemoryCatalog(), settings, arrangement, draftDelay: 60, confirmLeave: false,
    });
    const states = [];
    documents.addEventListener('helios-save-state', (event) => states.push(event.detail.state));
    // Kept on the page, never returned: a test reads plain data from it.
    window.__documents = { documents, settings, states, key };
    await documents.init();
  }, SIZE);
}

// What a test compares: the counts, the mapped size, the state and the current document.
const read = (page) => page.evaluate(() => {
  const { documents, settings, key } = window.__documents;
  const { helios } = window.__ui;
  return {
    nodes: helios.network.nodeCount,
    edges: helios.network.edgeCount,
    size: settings.get(key),
    state: documents.state,
    name: documents.current()?.name ?? null,
    id: documents.current()?.id ?? null,
  };
});

// A path of `count` nodes, built in the page with the class of the fixture's network.
const addPath = (page, name, count) => page.evaluate(async ([name, count]) => {
  const { helios, AttributeType } = window.__ui;
  const HeliosNetwork = helios.network.constructor;
  const network = await HeliosNetwork.create({ directed: false, initialNodes: 0 });
  network.defineNodeAttribute('_helios_visuals_position', AttributeType.Float, 3);
  const nodes = network.addNodes(count);
  // Allocate first, view second: the buffer is read only inside the access block.
  network.withBufferAccess(() => {
    const position = network.getNodeAttributeBuffer('_helios_visuals_position').view;
    nodes.forEach((id, index) => { position[id * 3] = index * 20 - 40; position[id * 3 + 1] = 0; position[id * 3 + 2] = 0; });
  });
  network.addEdges(Array.from(nodes).slice(1).map((id, index) => [nodes[index], id]));
  const summary = await window.__documents.documents.addNetwork(name, network);
  return summary.id;
}, [name, count]);

test.describe('the document model with a real engine', () => {
  test('two documents keep their networks and their mapping; edits give dirty then draft; save, revert, export and import', async ({ page }) => {
    const watch = watchPage(page);
    await start(page);
    const first = await read(page);
    expect([first.nodes, first.edges, first.state, first.name]).toEqual([12, 12, 'saved', 'Untitled workspace']);
    expect(first.size).not.toBe(2);

    // An edit of a settings key with source `ui`: dirty, then a draft after the delay; then saved.
    await page.evaluate(() => {
      const { settings, key } = window.__documents;
      settings.set(key, 2, { source: 'ui' });
    });
    expect((await read(page)).state).toBe('dirty');
    await page.waitForFunction(() => window.__documents.documents.state === 'draft');
    await page.evaluate(() => window.__documents.documents.save());
    expect((await read(page)).state).toBe('saved');
    expect(await page.evaluate(() => window.__documents.states)).toEqual(['dirty', 'draft', 'saving', 'saved']);

    // A second document from another network, with its own size.
    const second = await addPath(page, 'Path', 5);
    expect(await read(page)).toMatchObject({ nodes: 5, edges: 4, name: 'Path', id: second, state: 'saved' });
    await page.evaluate(async () => {
      const { documents, settings, key } = window.__documents;
      settings.set(key, 3, { source: 'ui' });
      await documents.save();
    });
    expect(await read(page)).toMatchObject({ size: 3, state: 'saved' });

    // Switching brings each document back with its network and its mapping.
    await page.evaluate((id) => window.__documents.documents.open(id), first.id);
    expect(await read(page)).toMatchObject({ nodes: 12, edges: 12, size: 2, id: first.id, state: 'saved' });
    await page.evaluate((id) => window.__documents.documents.open(id), second);
    expect(await read(page)).toMatchObject({ nodes: 5, edges: 4, size: 3, id: second, state: 'saved' });
    // What the engine does in the frames after a switch (renderer bookkeeping, programmatic camera moves) is no edit.
    await page.waitForTimeout(400);
    expect((await read(page)).state).toBe('saved');

    // revert() restores the view state of the last save.
    await page.evaluate(() => {
      const { settings, key } = window.__documents;
      settings.set(key, 5, { source: 'ui' });
    });
    expect(await read(page)).toMatchObject({ size: 5, state: 'dirty' });
    await page.evaluate(() => window.__documents.documents.revert());
    expect(await read(page)).toMatchObject({ size: 3, state: 'saved', nodes: 5 });

    // The portable file opens as a new document with the same counts and mapping.
    const imported = await page.evaluate(async () => {
      const { documents } = window.__documents;
      const blob = await documents.exportFile();
      const file = new File([blob], 'exported path.zxnet');
      const before = (await documents.list()).length;
      const summary = await documents.importFile(file);
      return { isBlob: blob instanceof Blob, size: blob.size, before, after: (await documents.list()).length, name: summary.name, nodes: summary.saved.nodes, edges: summary.saved.edges };
    });
    expect(imported).toMatchObject({ isBlob: true, before: 2, after: 3, name: 'exported path', nodes: 5, edges: 4 });
    expect(imported.size).toBeGreaterThan(0);
    expect(await read(page)).toMatchObject({ nodes: 5, edges: 4, size: 3, state: 'saved', name: 'exported path' });

    await page.evaluate(() => window.__documents.documents.destroy());
    watch.assertClean();
    // Known engine issue, reported to the lead: every `helios.loadNetwork` (which `open`, `revert` and `importFile`
    // call) logs "Scheduler lifecycle listener failed RangeError: Paused duration must rebase the transition clock"
    // from LabelTransitionManager.rebaseTime when replaceNetwork restarts the scheduler. It happens with the engine
    // alone, without the controller (Firefox prints the error as "JSHandle@object"). Two notes are the browser's,
    // not the page's: the GPU driver's performance notes (Chromium), and Firefox's parser note about the 0.12 file
    // src/ui/HeliosUI.js, which the fixture's library imports.
    const engineIssue = (text) => text.startsWith('Scheduler lifecycle listener failed ');
    const browserNote = (text) => text.startsWith('[.WebGL-')
      || (text.includes('unreachable code after return statement') && text.includes('/src/ui/HeliosUI.js'));
    if (watch.warnings.some(engineIssue)) test.info().annotations.push({ type: 'engine-issue', description: 'LabelTransitionManager.rebaseTime warns on loadNetwork' });
    expect(watch.warnings.filter((text) => !engineIssue(text) && !browserNote(text))).toEqual([]);
  });
});
