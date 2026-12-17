// The dialogs that create a network with a real Helios instance: docs/ui/spec/13_shell_and_documents.md, section 8
// (checks shell-create-01 and -02; both
// destinations: a scope with a DocumentController over MemoryCatalog, and a scope without documents).
import { readFile } from 'node:fs/promises';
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

const MODELS = Object.freeze([
  ['Small world', 'Rewiring probability', '0.1'],
  ['Preferential attachment', 'Edges per new node', '2'],
  ['Random geometric', 'Radius', '0.12'],
  ['Waxman', 'Alpha', '0.4'],
  ['Stochastic block', 'Groups', '3'],
  ['Erdős–Rényi', 'Edge probability', '0.05'],
]);

test.describe('the dialogs that create a network', () => {
  test('drop nodes and choose edges with large integer IDs', async ({ page }) => {
    const watch = watchPage(page);
    await start(page);
    await open(page, 'openImportTablesDialog');
    const dialog = page.getByRole('dialog', { name: 'Import tables' });
    const nodes = dialog.getByRole('group', { name: 'Nodes' });
    const edges = dialog.getByRole('group', { name: 'Edges' });
    expect((await nodes.boundingBox()).y).toBe((await edges.boundingBox()).y);
    const bytes = async (name) => [...await readFile(new URL('./fixtures/tables/' + name, import.meta.url))];
    await nodes.evaluate((el, data) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(data)], 'nodes.parquet'));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
    }, await bytes('nodes.parquet'));
    await page.evaluate((data) => {
      window.__create.queue.push(new File([new Uint8Array(data)], 'edges.feather'));
    }, await bytes('edgeslz4.feather'));
    await edges.getByRole('button').click();
    await expect(dialog.getByText('3 nodes · 2 edges')).toBeVisible();
    await dialog.getByRole('button', { name: 'Import network' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await read(page)).toMatchObject({ nodes: 3, edges: 2 });
    watch.assertClean();
  });

  test('replacing a table clears a stale preview until the next valid drop', async ({ page }) => {
    await start(page);
    await open(page, 'openImportTablesDialog');
    const dialog = page.getByRole('dialog', { name: 'Import tables' });
    await dialog.getByRole('button', { name: 'Use sample tables' }).click();
    const drop = (zone, name, csv) => dialog.getByRole('group', { name: zone }).evaluate((el, [fileName, content]) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([content], fileName));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
    }, [name, csv]);
    await drop('Nodes', 'wrong.png', 'x');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Import network' })).toHaveCount(0);
    await drop('Nodes', 'nodes.csv', 'id\na\nb');
    await drop('Edges', 'edges.csv', 'source,target\na,b');
    await expect(dialog.getByRole('alert')).toBeHidden();
    await dialog.getByRole('button', { name: 'Import network' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await read(page)).toMatchObject({ nodes: 2, edges: 1 });
  });

  test('preview sits beside the controls when they fit and above them on narrow screens', async ({ page }) => {
    const watch = watchPage(page);
    await start(page);
    await open(page, 'openGenerateDialog');
    const dialog = page.getByRole('dialog', { name: 'Generate network' });
    const picker = dialog.getByRole('group', { name: 'Model' });
    await expect(picker.getByRole('button')).toHaveText(['WS', 'BA', 'GEO', 'WAX', 'LA', 'SBM', 'ER']);
    await picker.getByRole('button', { name: 'Preferential attachment' }).hover();
    await expect(page.getByRole('tooltip')).toHaveText('Preferential attachment (Barabási–Albert)');
    const ws = picker.getByRole('button', { name: 'Small world' });
    await ws.click();
    await expect(ws).toHaveAttribute('aria-pressed', 'true');
    const canvas = dialog.locator('canvas');
    const nodes = dialog.getByRole('spinbutton', { name: 'Nodes' });
    for (const width of [1100, 390, 740]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => canvas.evaluate((el) => el.width === Math.round(el.clientWidth * devicePixelRatio))).toBe(true);
      const graph = await canvas.boundingBox();
      const field = await nodes.boundingBox();
      const rail = await picker.boundingBox();
      expect(rail.height > rail.width).toBe(width === 1100);
      const track = await dialog.getByRole('slider').first().boundingBox();
      expect(track.width).toBeGreaterThan(field.width * 2);
      const seed = await dialog.getByRole('spinbutton', { name: 'Seed' }).boundingBox();
      const action = await dialog.getByRole('button', { name: 'Generate network' }).boundingBox();
      expect(seed.x).toBeGreaterThan(track.x);
      expect(action.x).toBeGreaterThan(seed.x + seed.width);
      expect(Math.abs(seed.y + seed.height / 2 - action.y - action.height / 2)).toBeLessThan(2);
      expect(Math.abs(graph.width - graph.height)).toBeLessThan(1);
      // Check the drawn ring too. A square canvas alone cannot prevent stretched coordinates.
      const diameters = await canvas.evaluate((el) => {
        const { width, height } = el;
        const { data } = el.getContext('2d').getImageData(0, 0, width, height);
        let left = width, right = 0, top = height, bottom = 0;
        for (let i = 0; i < width * height; i += 1) {
          if (!data[i * 4 + 3]) continue;
          const x = i % width;
          const y = Math.floor(i / width);
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
        return [right - left, bottom - top];
      });
      expect(diameters[0]).toBeGreaterThan(0);
      expect(Math.abs(diameters[0] - diameters[1])).toBeLessThanOrEqual(1);
      if (width === 390) {
        expect(graph.y + graph.height).toBeLessThan(field.y);
      } else {
        expect(graph.x + graph.width).toBeLessThan(field.x);
        expect(graph.y).toBeLessThan(field.y);
        expect(graph.y + graph.height).toBeGreaterThan(field.y + field.height);
      }
      await expect(nodes).toHaveValue('120');
    }
    watch.assertClean();
  });

  test('model preview reacts to sliders and seed and indicates sampling', async ({ page }) => {
    const watch = watchPage(page);
    await start(page);
    await open(page, 'openGenerateDialog');
    const dialog = page.getByRole('dialog', { name: 'Generate network' });
    await expect(dialog.getByRole('slider')).toHaveCount(3);
    const canvas = dialog.locator('canvas');
    await expect(canvas).toBeVisible();
    const pixels = () => canvas.evaluate((el) => el.toDataURL());
    const nodes = dialog.getByRole('spinbutton', { name: 'Nodes' });
    const slider = dialog.getByRole('slider').first();
    await slider.press('End');
    await expect(dialog.getByText('500 of 10000 nodes')).toBeVisible();
    await nodes.fill('1000');
    await nodes.press('Tab');
    await expect(dialog.getByText('500 of 1000 nodes')).toBeVisible();
    const before = await pixels();
    await dialog.getByRole('button', { name: 'Randomize seed' }).click();
    await expect(dialog.getByRole('spinbutton', { name: 'Seed' })).not.toHaveValue('1');
    await expect.poll(async () => (await pixels()) !== before).toBe(true);
    await dialog.getByRole('button', { name: '2D lattice', exact: true }).click();
    await expect(dialog.getByRole('slider')).toHaveCount(2);
    await expect(dialog.getByRole('spinbutton', { name: 'Seed' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Stochastic block' }).press('Enter');
    await expect(dialog.getByRole('img', { name: 'Stochastic block preview' })).toBeVisible();
    await expect(nodes).toHaveValue('1000');
    await expect(dialog.getByRole('spinbutton', { name: 'Seed' })).not.toHaveValue('1');
    await expect(dialog.getByRole('button', { pressed: true })).toHaveCount(1);
    watch.assertClean();
  });

  test('shell-create-02: each model makes the asked node count; 5 nodes shows the range message and keeps the dialog open', async ({ page }) => {
    const watch = watchPage(page);
    await start(page);
    for (const [index, [model, parameter, initial]] of MODELS.entries()) {
      await open(page, 'openGenerateDialog');
      const dialog = page.getByRole('dialog', { name: 'Generate network' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: model, exact: true }).click();
      await expect(dialog.getByRole('spinbutton', { name: parameter, exact: true })).toHaveValue(initial);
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
      // The dialog opens no panel: the panels stay as they are.
      expect(after.runs).toEqual([]);
      await expect(page.getByText(`Opened ${model}`)).toBeVisible();
    }
    watch.assertClean();
  });

  test('shell-create-01 with documents: Create workspace gives an empty document with the typed name; then networks go to addNetwork', async ({ page }) => {
    const watch = watchPage(page);
    await start(page, { withDocuments: true });
    expect(await read(page)).toMatchObject({ name: 'Untitled workspace', empty: false, count: 1 });

    // A current document that is not empty: Generate makes a new document named after the model.
    await open(page, 'openGenerateDialog');
    let dialog = page.getByRole('dialog', { name: 'Generate network' });
    await dialog.getByRole('button', { name: 'Waxman', exact: true }).click();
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
    // The dialog opens no panel: a workspace shows the overview of an empty document by itself.
    expect(state.runs).toEqual([]);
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
});
