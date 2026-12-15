// What Chrome gives the macOS accessibility interface (what VoiceOver reads) of the data table, of the network view
// and of the mapping board, on the studio preset over a real instance: ui-a11y-platform.js. Google Chrome on macOS only.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';
import { PlatformTree, platformTreeHere } from './ui-a11y-platform.js';

// The engine with a network of 12 nodes that has a category (`kind`) and a number (`Degree`), and the studio preset
// over it, with documents in memory. `window.__shell` is the interface.
async function openStudio(page, { width = 1280, height = 720 } = {}) {
  await page.setViewportSize({ width, height });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async () => {
    const { lib, helios, AttributeType } = window.__ui;
    const network = helios.network;
    network.defineNodeAttribute('kind', AttributeType.String, 1);
    ['west', 'east', 'west', 'north', 'east', 'west', 'south', 'north', 'west', 'east', 'south', 'west']
      .forEach((kind, id) => network.setNodeStringAttribute('kind', id, kind));
    network.categorizeNodeAttribute('kind');
    network.defineNodeAttribute('Degree', AttributeType.Float, 1);
    network.withBufferAccess(() => {
      network.getNodeAttributeBuffer('Degree').view.set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    });
    const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false, drafts: false } });
    window.__shell = ui;
    await ui.ready;
  });
}

// The engine may warn about things that are not the interface's.
function expectQuiet(watch) {
  const browserNote = (text) => text.startsWith('[.WebGL-') || text.includes('GPU stall due to ReadPixels');
  expect(watch.warnings.filter((text) => !browserNote(text))).toEqual([]);
  watch.assertClean();
}

// Every node under a node, in order.
const under = (node) => node.children.flatMap((child) => [child, ...under(child)]);

// The rows of the node table as the platform has them, the head left out: the id of each (the name of the button of
// its first cell), whether it is selected, and its place in the whole table.
function tableRows(nodes) {
  const table = nodes.find((node) => node.role === 'AXTable' && node.attributes.AXARIARowCount);
  const rows = table.children.filter((node) => node.role === 'AXRow').slice(1);
  return rows.map((row) => ({
    id: under(row).find((node) => node.role === 'AXButton')?.attributes.AXTitle ?? null,
    selected: row.attributes.AXSelected,
    index: under(row).find((node) => node.role === 'AXCell')?.attributes.AXARIARowIndex ?? null,
    node: row,
  }));
}

async function openNodes(page) {
  await page.evaluate(async () => {
    window.__shell.open('data', { tab: 'nodes' });
    await window.__shell.panel('data').updateComplete;
  });
  await expect(page.locator('.helios-data-table__row')).toHaveCount(12);
}

test.describe('the platform\'s tree: the data table, the network view and the mapping board', () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeEach(({}, testInfo) => {
    test.skip(!platformTreeHere(testInfo), 'chrome://accessibility with the mac interface: Google Chrome on macOS');
  });

  test('the selection of a row is in the row\'s own line, which is the line that has focus when Space selects it', async ({ page }) => {
    const watch = watchPage(page);
    await openStudio(page);
    const tree = await PlatformTree.open(page);
    await openNodes(page);
    await page.getByRole('region', { name: 'Scrollable node rows' }).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    // The arrow keys move focus by rows: the row is what has focus, and it says that it is not selected.
    let nodes = await tree.read();
    let focused = PlatformTree.focused(nodes);
    expect(focused.role).toBe('AXRow');
    expect(focused.attributes.AXSelected).toBe('0');
    expect(under(focused).find((node) => node.role === 'AXButton').attributes.AXTitle).toBe('1');
    expect(tableRows(nodes).filter((row) => row.selected === '1')).toEqual([]);

    await page.keyboard.press('Space');
    nodes = await tree.read();
    focused = PlatformTree.focused(nodes);
    expect(focused.role).toBe('AXRow');
    expect(focused.attributes.AXSelected).toBe('1');
    expect(tableRows(nodes).filter((row) => row.selected === '1').map((row) => row.id)).toEqual(['1']);

    // Shift and Space adds a row; the first stays selected.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Shift+Space');
    nodes = await tree.read();
    expect(PlatformTree.focused(nodes).attributes.AXSelected).toBe('1');
    expect(tableRows(nodes).filter((row) => row.selected === '1').map((row) => row.id)).toEqual(['1', '3']);
    await tree.close();
    expectQuiet(watch);
  });

  test('a row that is selected and inspected stays where its id puts it', async ({ page }) => {
    const watch = watchPage(page);
    await openStudio(page);
    const tree = await PlatformTree.open(page);
    await openNodes(page);
    await page.getByRole('region', { name: 'Scrollable node rows' }).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    // Enter selects node 1 and opens the Inspector in place of the table.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: 'Inspector' })).toBeFocused();
    expect(await page.evaluate(() => [...window.__ui.helios.behavior.selection.state.selectedNodes])).toEqual([1]);
    await openNodes(page);
    const rows = tableRows(await tree.read());
    expect(rows.map((row) => row.id)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
    expect(rows.map((row) => row.index)).toEqual(['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13']);
    expect(rows.filter((row) => row.selected === '1').map((row) => row.id)).toEqual(['1']);
    await tree.close();
    expectQuiet(watch);
  });

  test('the network view is an image with a name', async ({ page }) => {
    const watch = watchPage(page);
    await openStudio(page);
    const tree = await PlatformTree.open(page);
    const nodes = await tree.read();
    const canvas = nodes.filter((node) => (node.attributes.AXDOMClassList ?? '').includes('helios-layer-canvas3d'));
    expect(canvas).toHaveLength(1);
    expect(canvas[0].role).toBe('AXImage');
    expect(canvas[0].attributes.AXDescription).toBe('Network view');
    await tree.close();
    expectQuiet(watch);
  });

  test('a legend is a group with its title as its name, and each of its texts is there once', async ({ page }) => {
    const watch = watchPage(page);
    await openStudio(page);
    await expect(page.locator('.helios-legends-layer .helios-legend')).not.toHaveCount(0);
    const legends = await page.evaluate(() => [...document.querySelectorAll('.helios-legends-layer .helios-legend')].map((legend) => ({
      name: legend.getAttribute('aria-label'),
      said: [...legend.querySelectorAll('text')].filter((text) => text.getAttribute('aria-hidden') !== 'true').map((text) => text.textContent),
      drawn: legend.querySelectorAll('text').length,
    })));
    const tree = await PlatformTree.open(page);
    const nodes = await tree.read();
    for (const legend of legends) {
      expect(legend.name, 'the legend has a title').toBeTruthy();
      // The outline copies are drawn and not read.
      expect(legend.drawn).toBe(legend.said.length * 2);
      const groups = nodes.filter((node) => node.role === 'AXGroup' && node.attributes.AXDescription === legend.name && (node.attributes.AXDOMClassList ?? '').includes('helios-legend'));
      expect(groups, legend.name).toHaveLength(1);
      expect(PlatformTree.texts(groups[0]), legend.name).toEqual(legend.said);
    }
    await tree.close();
    expectQuiet(watch);
  });

  test('the value of an item of the mapping board is whether it is pressed; what it is connected to is its description', async ({ page }) => {
    const watch = watchPage(page);
    await openStudio(page);
    const tree = await PlatformTree.open(page);
    await page.evaluate(async () => {
      window.__shell.open('mapping', { tab: 'nodes' });
      await window.__shell.panel('mapping').updateComplete;
    });
    const board = page.locator('helios-mapping-board');
    const body = (name) => board.getByRole('button', { name, exact: true });
    await expect(body('Color channel')).toHaveAttribute('aria-pressed', 'true');
    // A body of the board is a toggle button: the platform gives its pressed state as its value.
    const item = (nodes, name) => nodes.find((node) => node.attributes.AXSubrole === 'AXToggleButton'
      && (node.attributes.AXTitle === name || node.attributes.AXDescription === name));
    const values = (nodes) => ['Attribute kind', 'Color channel', 'Size channel'].map((name) => item(nodes, name).attributes.AXValue);
    let nodes = await tree.read();
    // The channel whose editor is shown is pressed; nothing is connected yet.
    expect(values(nodes)).toEqual(['0', '1', '0']);
    expect(await body('Attribute kind').getAttribute('aria-description')).toBeNull();
    expect(await body('Size channel').getAttribute('aria-description')).toBeNull();

    // "kind" is connected to Size: Size is shown, so it is the pressed one. The values say nothing of the connection.
    await board.getByRole('button', { name: 'Attribute port, kind', exact: true }).click();
    await board.getByRole('button', { name: 'Visual port, Size', exact: true }).click();
    await expect(board.locator('.helios-mapping-board__status')).toHaveText('kind connected to Size');
    nodes = await tree.read();
    expect(values(nodes)).toEqual(['0', '0', '1']);
    // The connection is the description of both items, which this tree does not print: read where it is written.
    await expect(body('Attribute kind')).toHaveAttribute('aria-description', 'Mapped to Size');
    await expect(body('Size channel')).toHaveAttribute('aria-description', 'Mapped from kind');
    await expect(body('Attribute kind')).toHaveAccessibleDescription('Mapped to Size');
    expect(await body('Color channel').getAttribute('aria-description')).toBeNull();
    // A second visual: the attribute lists both.
    await board.getByRole('button', { name: 'Attribute port, kind', exact: true }).click();
    await board.getByRole('button', { name: 'Visual port, Color', exact: true }).click();
    await expect(body('Attribute kind')).toHaveAttribute('aria-description', 'Mapped to Color and Size');
    await expect(body('Color channel')).toHaveAttribute('aria-description', 'Mapped from kind');

    // The groups of the board are named: its two lists. (The group without a name around the board is the Mapping
    // view's own group of settings, which has no heading.)
    nodes = await tree.read();
    const inBoard = nodes.find((node) => node.attributes.AXDOMClassList === "['helios-mapping-board']");
    const groups = under(inBoard).filter((node) => node.attributes.AXSubrole === 'AXApplicationGroup');
    expect(groups.map((node) => node.attributes.AXDescription ?? node.attributes.AXTitle ?? '')).toEqual(['Attributes', 'Visuals']);
    await tree.close();
    expectQuiet(watch);
  });
});
