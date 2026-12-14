// The dialogs that create a network with a real Helios instance: docs/ui/spec/13_shell_and_documents.md, section 8
// (checks shell-create-01 and -02; "Import tables" with the sample tables and with files from a host hook; both
// destinations: a scope with a DocumentController over MemoryCatalog, and a scope without documents).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

// A scope around the element given to the dialogs: the engine, a `panel.open` that records what it was asked, a host
// `files.open` hook that gives the files queued by a test, and documents when `withDocuments`.
async function start(page, { withDocuments = false, width = 640, height = 420 } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async ([withDocuments, width, height]) => {
    await window.__ui.create({}, { width, height });
    const { lib, helios } = window.__ui;
    lib.defineHeliosUI();
    lib.registerBuiltinGenerators(lib.defaultRegistry);
    const state = { runs: [], requests: [], queue: [], result: undefined, error: null, documents: null };
    const commands = new lib.CommandCollection({ parent: lib.defaultRegistry.commands });
    commands.register({ id: 'panel.open', label: 'Open panel', run: (argument) => { state.runs.push(argument); } });
    const scope = document.createElement('helios-scope');
    scope.helios = helios;
    scope.commands = commands;
    scope.files = { open: async (request) => { state.requests.push(request); return state.queue.shift() ?? null; } };
    if (withDocuments) {
      state.documents = new lib.DocumentController({ helios, catalog: new lib.MemoryCatalog(), drafts: false, confirmLeave: false });
      await state.documents.init();
      scope.documents = state.documents;
    }
    const inner = document.createElement('div');
    scope.append(inner);
    document.body.append(scope);
    state.inner = inner;
    // Kept on the page, never returned: a test reads plain data from it.
    window.__create = state;
  }, [withDocuments, width, height]);
}

// Opens one of the three dialogs; its promise is kept, not returned.
const open = (page, name) => page.evaluate((name) => {
  const state = window.__create;
  state.result = undefined;
  state.error = null;
  window.__ui.lib[name](state.inner).then((value) => { state.result = value; }, (error) => { state.error = error.message; });
}, name);

const read = (page) => page.evaluate(async () => {
  const { helios } = window.__ui;
  const { documents, runs, requests, result, error } = window.__create;
  return {
    nodes: helios.network.nodeCount,
    edges: helios.network.edgeCount,
    name: documents?.current()?.name ?? null,
    empty: documents?.empty() ?? null,
    count: documents ? (await documents.list()).length : null,
    runs: runs.map((entry) => `${entry.id}/${entry.tab}`),
    requests,
    result,
    error,
  };
});

const overview = (page) => page.evaluate(() => (window.__ui.lib.defaultRegistry.panels.has('workspace') ? 'workspace/contents' : 'data/network'));

const MODELS = Object.freeze([
  ['Small world', 'Rewiring probability', '0.1'],
  ['Preferential attachment', 'Edges per new node', '2'],
  ['Random geometric', 'Radius', '0.12'],
  ['Waxman', 'Alpha', '0.4'],
]);

test.describe('the dialogs that create a network', () => {
  test('shell-create-02: each model makes the asked node count; 5 nodes shows the range message and keeps the dialog open', async ({ page }) => {
    const watch = watchPage(page);
    await start(page);
    const expected = await overview(page);
    for (const [index, [model, parameter, initial]] of MODELS.entries()) {
      await open(page, 'openGenerateDialog');
      const dialog = page.getByRole('dialog', { name: 'Generate network' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('combobox', { name: 'Model' }).selectOption({ label: model });
      await expect(dialog.getByRole('spinbutton', { name: parameter })).toHaveValue(initial);
      await expect(dialog.getByRole('spinbutton', { name: 'Seed' })).toHaveValue('1');
      const nodes = dialog.getByRole('spinbutton', { name: 'Nodes' });
      await expect(nodes).toHaveValue('120');
      // Without documents the action replaces the shown network.
      const action = dialog.getByRole('button', { name: 'Generate network' });
      if (index === 0) {
        await nodes.fill('5');
        await nodes.press('Tab');
        await action.click();
        await expect(dialog.getByRole('alert')).toHaveText('Use 6 to 10,000 nodes.');
        await expect(dialog).toBeVisible();
        // The field the message is about is invalid, and described by the message.
        await expect(nodes).toHaveAttribute('aria-invalid', 'true');
        await expect(nodes).toHaveAccessibleDescription('Use 6 to 10,000 nodes.');
        expect((await read(page)).nodes).toBe(12);
      }
      const count = 40 + index * 10;
      await nodes.fill(String(count));
      await nodes.press('Tab');
      await action.click();
      await expect(dialog).toHaveCount(0);
      await page.waitForFunction(() => window.__create.result !== undefined);
      const after = await read(page);
      expect(after.nodes).toBe(count);
      expect(after.edges).toBeGreaterThan(0);
      expect(after.result).toBe(true);
      expect(after.runs.at(-1)).toBe(expected);
      await expect(page.getByText(`Opened ${model}`)).toBeVisible();
    }
    watch.assertClean();
  });

  test('import tables: the sample tables, then files from the host hook with a parsing error and a validation error', async ({ page }) => {
    const watch = watchPage(page);
    await start(page);
    await open(page, 'openImportTablesDialog');
    const dialog = page.getByRole('dialog', { name: 'Import tables' });
    await expect(dialog).toBeVisible();
    // No action before both tables are read.
    await expect(dialog.getByRole('button', { name: 'Import network' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Use sample tables' }).click();
    await expect(dialog.getByText('4 nodes · 4 edges')).toBeVisible();
    const chosen = (name) => dialog.getByRole('combobox', { name }).evaluate((select) => select.selectedOptions[0]?.textContent);
    expect([await chosen('Node ID'), await chosen('Source'), await chosen('Target'), await chosen('Direction')]).toEqual(['id', 'source', 'target', 'Undirected']);
    await expect(dialog.getByRole('table', { name: 'First rows of the edge table' }).getByRole('row')).toHaveCount(4);
    // The same column twice is refused in the dialog.
    await dialog.getByRole('combobox', { name: 'Target' }).selectOption({ label: 'source' });
    await dialog.getByRole('button', { name: 'Import network' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Choose different source and target columns.');
    await dialog.getByRole('combobox', { name: 'Target' }).selectOption({ label: 'target' });
    await dialog.getByRole('combobox', { name: 'Direction' }).selectOption({ label: 'Directed' });
    await dialog.getByRole('button', { name: 'Import network' }).click();
    await expect(dialog).toHaveCount(0);
    await page.waitForFunction(() => window.__create.result !== undefined);
    expect(await read(page)).toMatchObject({ nodes: 4, edges: 4, result: true });
    expect(await page.evaluate(() => {
      const { network } = window.__ui.helios;
      return [network.directed, network.getNodeStringAttribute('Name', 1), network.hasNodeAttribute('Score'), network.hasEdgeAttribute('Weight')];
    })).toEqual([true, 'Station', true, true]);
    await expect(page.getByText('Opened Imported tables')).toBeVisible();

    // Files through the host's hook: a table with an unclosed quote, then good tables.
    const choose = (table) => dialog.locator('.helios-setting-row', { hasText: table }).getByRole('button', { name: 'Choose file' });
    await open(page, 'openImportTablesDialog');
    await page.evaluate(() => {
      window.__create.queue.push(new File(['id,Name\na,"Library\n'], 'broken.csv', { type: 'text/csv' }));
    });
    // Each file button says which table it chooses, and is described by the file it holds.
    await expect(dialog.getByRole('button', { name: 'Choose file Nodes', exact: true })).toHaveAccessibleDescription('No file chosen');
    await expect(dialog.getByRole('button', { name: 'Choose file Edges', exact: true })).toHaveAccessibleDescription('No file chosen');
    await choose('Nodes').click();
    await expect(dialog.getByRole('alert')).toHaveText('Unclosed quoted field.');
    await expect(dialog.getByText('broken.csv')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Choose file Nodes', exact: true })).toHaveAccessibleDescription('broken.csv');
    await page.evaluate(() => {
      window.__create.queue.push(
        new File(['id\tLabel\n1\tOne\n2\tTwo\n3\tThree'], 'nodes.tsv'),
        new File(['from,to,w\n1,2,0.5\n2,3,1\n3,9,2'], 'edges.csv'),
      );
    });
    await choose('Nodes').click();
    await expect(dialog.getByText('nodes.tsv')).toBeVisible();
    await expect(dialog.getByRole('alert')).toBeHidden();
    await choose('Edges').click();
    await expect(dialog.getByText('edges.csv')).toBeVisible();
    await expect(dialog.getByText('3 nodes · 3 edges')).toBeVisible();
    await dialog.getByRole('button', { name: 'Import network' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Unknown endpoint: 9');
    await expect(dialog).toBeVisible();
    expect((await read(page)).requests).toEqual([
      { accept: '.csv,.tsv,.txt', purpose: 'table' },
      { accept: '.csv,.tsv,.txt', purpose: 'table' },
      { accept: '.csv,.tsv,.txt', purpose: 'table' },
    ]);
    // Escape closes the dialog without importing.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.waitForFunction(() => window.__create.result !== undefined);
    expect(await read(page)).toMatchObject({ nodes: 4, result: false });
    watch.assertClean();
  });

  test('rule 7: a node table above 5 megabytes is read in slices under a progress bar', async ({ page }) => {
    const watch = watchPage(page);
    await start(page);
    await open(page, 'openImportTablesDialog');
    const dialog = page.getByRole('dialog', { name: 'Import tables' });
    await expect(dialog).toBeVisible();
    const rows = await page.evaluate(() => {
      const lines = ['id,Label,Score'];
      let length = lines[0].length;
      for (let index = 0; length < 6 * 1024 * 1024; index += 1) {
        const line = `n${index},"Label ${index}, long enough to fill the file",${index % 97}`;
        lines.push(line);
        length += line.length + 1;
      }
      const state = window.__create;
      state.queue.push(new File([lines.join('\n')], 'big.csv'), new File(['a,b\nn0,n1\nn1,n2'], 'edges.csv'));
      // What the progress bar showed while the table was read.
      state.progress = [];
      const box = document.querySelector('.helios-dialog__box[open]');
      new MutationObserver(() => {
        const bar = box.querySelector('.helios-create-dialog__progress');
        if (bar && !bar.hidden) state.progress.push(bar.value);
      }).observe(box, { subtree: true, attributes: true, childList: true, characterData: true });
      return lines.length - 1;
    });
    const choose = (table) => dialog.locator('.helios-setting-row', { hasText: table }).getByRole('button', { name: 'Choose file' });
    await choose('Nodes').click();
    await expect(dialog.getByText('big.csv', { exact: true })).toBeVisible();
    await choose('Edges').click();
    await expect(dialog.getByText(`${rows} nodes · 2 edges`)).toBeVisible({ timeout: 15000 });
    await expect(dialog.locator('.helios-create-dialog__progress')).toBeHidden();
    expect((await page.evaluate(() => window.__create.progress.length))).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    watch.assertClean();
  });

  test('shell-create-01 with documents: Create workspace gives an empty document with the typed name; then networks go to addNetwork', async ({ page }) => {
    const watch = watchPage(page);
    await start(page, { withDocuments: true });
    const expected = await overview(page);
    expect(await read(page)).toMatchObject({ name: 'Untitled workspace', empty: false, count: 1 });

    // A current document that is not empty: Generate makes a new document named after the model.
    await open(page, 'openGenerateDialog');
    let dialog = page.getByRole('dialog', { name: 'Generate network' });
    await dialog.getByRole('combobox', { name: 'Model' }).selectOption({ label: 'Waxman' });
    await dialog.getByRole('spinbutton', { name: 'Nodes' }).fill('30');
    await dialog.getByRole('button', { name: 'Create workspace' }).click();
    await expect(dialog).toHaveCount(0);
    await page.waitForFunction(() => window.__create.result !== undefined);
    expect(await read(page)).toMatchObject({ nodes: 30, name: 'Waxman', empty: false, count: 2 });
    await expect(page.getByText('Opened Waxman')).toBeVisible();

    // New workspace: the name is selected, so typing replaces it; Enter creates.
    await open(page, 'openNewWorkspaceDialog');
    dialog = page.getByRole('dialog', { name: 'New workspace' });
    const field = dialog.getByRole('textbox', { name: 'New workspace name' });
    await expect(field).toHaveValue('Untitled workspace');
    await expect(field).toBeFocused();
    expect(await field.evaluate((input) => [input.selectionStart, input.selectionEnd])).toEqual([0, 'Untitled workspace'.length]);
    await page.keyboard.type('Lab notes');
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await page.waitForFunction(() => window.__create.result !== undefined);
    let state = await read(page);
    expect(state).toMatchObject({ name: 'Lab notes', empty: true, count: 3, result: true });
    expect(state.runs.at(-1)).toBe(expected);
    await expect(page.getByText('Created workspace')).toBeVisible();

    // Into the empty document: the action reads "Import network" and the document keeps its name.
    await open(page, 'openImportTablesDialog');
    dialog = page.getByRole('dialog', { name: 'Import tables' });
    await dialog.getByRole('button', { name: 'Use sample tables' }).click();
    await dialog.getByRole('button', { name: 'Import network' }).click();
    await expect(dialog).toHaveCount(0);
    await page.waitForFunction(() => window.__create.result !== undefined);
    state = await read(page);
    expect(state).toMatchObject({ nodes: 4, edges: 4, name: 'Lab notes', empty: false, count: 3 });
    await expect(page.getByText('Opened Lab notes')).toBeVisible();

    // Not empty again: the other labels.
    await open(page, 'openImportTablesDialog');
    await dialog.getByRole('button', { name: 'Use sample tables' }).click();
    await expect(dialog.getByRole('button', { name: 'Import as new workspace' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close dialog' }).click();
    await expect(dialog).toHaveCount(0);
    watch.assertClean();
  });

  test('without documents New workspace is not offered; Enter submits Generate, Escape closes it', async ({ page }) => {
    const watch = watchPage(page);
    await start(page);
    await open(page, 'openNewWorkspaceDialog');
    await page.waitForFunction(() => window.__create.error !== null);
    expect((await read(page)).error).toMatch(/keeps no workspaces/);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await open(page, 'openGenerateDialog');
    const dialog = page.getByRole('dialog', { name: 'Generate network' });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.waitForFunction(() => window.__create.result !== undefined);
    expect(await read(page)).toMatchObject({ nodes: 12, result: false });

    await open(page, 'openGenerateDialog');
    const nodes = dialog.getByRole('spinbutton', { name: 'Nodes' });
    await nodes.fill('25');
    await nodes.press('Enter');
    await expect(dialog).toHaveCount(0);
    await page.waitForFunction(() => window.__create.result !== undefined);
    expect(await read(page)).toMatchObject({ nodes: 25, result: true });
    watch.assertClean();
  });

  test('at the phone width 390 no dialog scrolls sideways', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 390, height: 780 });
    await start(page, { withDocuments: true, width: 390, height: 300 });
    const sideways = () => page.evaluate(() => {
      const box = document.querySelector('.helios-dialog__box[open]');
      const body = box.querySelector('.helios-dialog__body');
      const rect = box.getBoundingClientRect();
      return {
        page: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        body: body.scrollWidth > body.clientWidth + 1,
        inside: rect.left >= 0 && rect.right <= window.innerWidth,
      };
    });
    for (const [name, heading] of [['openNewWorkspaceDialog', 'New workspace'], ['openGenerateDialog', 'Generate network'], ['openImportTablesDialog', 'Import tables']]) {
      await open(page, name);
      const dialog = page.getByRole('dialog', { name: heading });
      await expect(dialog).toBeVisible();
      if (name === 'openImportTablesDialog') {
        await dialog.getByRole('button', { name: 'Use sample tables' }).click();
        await expect(dialog.getByText('4 nodes · 4 edges')).toBeVisible();
      }
      expect(await sideways(), heading).toEqual({ page: false, body: false, inside: true });
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
    watch.assertClean();
  });
});
