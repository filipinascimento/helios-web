// The workspace switch, the document list and the manage dialog: docs/ui/spec/13_shell_and_documents.md, section 7.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

// A workspace of the studio preset with documents in a `MemoryCatalog`, and the two examples of the mockup, which
// make paths of nodes. Nothing is returned: the interface is `window.__host.ui`.
async function createStudio(page, size = { width: 1100, height: 700 }) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate((size) => window.__ui.create({}, size), size);
  await page.evaluate(async () => {
    const { lib, helios, AttributeType } = window.__ui;
    const path = async (count) => {
      const HeliosNetwork = helios.network.constructor;
      const network = await HeliosNetwork.create({ directed: false, initialNodes: 0 });
      network.defineNodeAttribute('_helios_visuals_position', AttributeType.Float, 3);
      const nodes = network.addNodes(count);
      // Allocate first, view second: the buffer is read only inside the access block.
      network.withBufferAccess(() => {
        const position = network.getNodeAttributeBuffer('_helios_visuals_position').view;
        nodes.forEach((id, index) => { position[id * 3] = index * 10 - 40; position[id * 3 + 1] = 0; position[id * 3 + 2] = 0; });
      });
      network.addEdges(Array.from(nodes).slice(1).map((id, index) => [nodes[index], id]));
      return { network };
    };
    const examples = [
      { id: 'example:karate', name: 'Karate club', icon: 'club', nodes: 34, edges: 78, load: () => path(6) },
      { id: 'example:miserables', name: 'Les Misérables', icon: 'cast', nodes: 77, edges: 254, load: () => path(7) },
    ];
    const ui = new lib.HeliosUI({
      helios, preset: 'studio', examples, documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false, drafts: false },
    });
    window.__host = { ui };
    await ui.ready;
  });
}

const drawer = (page) => page.locator('helios-drawer.helios-document-switch__drawer');
const switchButton = (page) => page.getByRole('button', { name: /^Manage workspaces · / });

test.describe('the document list', () => {
  test('shell-list-04: the list alone shows the documents of a given controller, patches by id and dispatches its events', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, ({ lib, el }) => {
      const records = [
        { id: 'a', name: 'Older', icon: 'cast', saved: { modified: 100, nodes: 5, edges: 4 }, draft: null },
        { id: 'b', name: 'Current one', icon: 'topics', saved: { modified: 50, nodes: 1, edges: 0 }, draft: null },
        { id: 'c', name: 'Newer', icon: 'mystery', saved: { modified: 10, nodes: 1200, edges: 3 }, draft: { modified: 300, nodes: 1300, edges: 1 } },
      ];
      const controller = Object.assign(new EventTarget(), {
        calls: 0,
        list: async () => { controller.calls += 1; return records.map((entry) => ({ ...entry })); },
        current: () => records.find((entry) => entry.id === 'b'),
        examples: [{ id: 'example:karate', name: 'Karate club', icon: 'club', nodes: 34, edges: 78, load: async () => ({}) }],
        capabilities: { drafts: true, previous: false, thumbnails: false },
      });
      const list = el(lib.HeliosDocumentList, { documents: controller });
      const events = [];
      for (const type of ['helios-document-open', 'helios-document-manage', 'helios-document-new', 'helios-document-import', 'helios-example-open']) {
        list.addEventListener(type, (event) => events.push([type, event.detail?.id ?? null]));
      }
      window.__list = { records, controller, events };
      return list;
    });
    const list = page.locator('helios-document-list');
    const local = list.getByRole('region', { name: 'On this device' });
    const examples = list.getByRole('region', { name: 'Examples' });
    await expect(local.getByRole('button', { name: /^Open / })).toHaveCount(3);
    // The current one first, then newest first.
    expect(await local.getByRole('button', { name: /^Open / }).evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))).toEqual(['Open Current one', 'Open Newer', 'Open Older']);
    const current = local.getByRole('button', { name: 'Open Current one' });
    await expect(current).toHaveAttribute('aria-current', 'true');
    await expect(current).toContainText('Current');
    await expect(current).toContainText('1 node · 0 edges');
    // The draft's counts, and an unknown glyph drawn as network.
    const newer = local.getByRole('button', { name: 'Open Newer' });
    await expect(newer).toContainText('1,300 nodes · 1 edge');
    await expect(newer).not.toHaveAttribute('aria-current', 'true');
    expect(await newer.locator('.helios-document-glyph').getAttribute('data-icon')).toBe('document-network');
    expect(await current.locator('.helios-document-glyph').getAttribute('data-icon')).toBe('document-topics');
    await expect(examples.getByRole('button', { name: 'Open Karate club' })).toContainText('34 nodes · 78 edges');
    await expect(examples.getByRole('button', { name: /^Manage/ })).toHaveCount(0);

    await list.getByRole('button', { name: 'New workspace…' }).click();
    await list.getByRole('button', { name: 'Open file…' }).click();
    await newer.click();
    await local.getByRole('button', { name: 'Manage Older' }).click();
    await examples.getByRole('button', { name: 'Open Karate club' }).click();
    expect(await page.evaluate(() => window.__list.events)).toEqual([
      ['helios-document-new', null], ['helios-document-import', null], ['helios-document-open', 'c'],
      ['helios-document-manage', 'a'], ['helios-example-open', 'example:karate'],
    ]);

    // A rename patches the row that is there; the others are not rebuilt.
    const patched = await page.evaluate(async () => {
      const { records, controller } = window.__list;
      const list = document.querySelector('helios-document-list');
      const before = ['a', 'b', 'c'].map((id) => list.rowOf(id));
      records[0].name = 'Renamed';
      controller.dispatchEvent(new CustomEvent('helios-document-change', { detail: { reason: 'rename', id: 'a' } }));
      await list.refresh();
      return { same: ['a', 'b', 'c'].every((id, index) => list.rowOf(id) === before[index]), text: list.rowOf('a').textContent };
    });
    expect(patched.same).toBe(true);
    expect(patched.text).toContain('Renamed');
    await expect(local.getByRole('button', { name: 'Manage Renamed' })).toBeVisible();

    // Without the buttons; and a removed list follows nothing.
    const after = await page.evaluate(async () => {
      const { controller } = window.__list;
      const list = document.querySelector('helios-document-list');
      list.actions = false;
      await list.updateComplete;
      const hidden = list.querySelector('.helios-document-list__actions').hidden;
      list.remove();
      const calls = controller.calls;
      controller.dispatchEvent(new CustomEvent('helios-document-change', { detail: { reason: 'save', id: 'b' } }));
      await new Promise((resolve) => setTimeout(resolve, 30));
      return { hidden, followed: controller.calls !== calls };
    });
    expect(after).toEqual({ hidden: true, followed: false });
    watch.assertClean();
  });

  test('shell-list-05: Manage renames; Delete is not offered for the current document, asks first and removes the row', async ({ page }) => {
    const watch = watchPage(page);
    await createStudio(page);
    const button = switchButton(page);
    const list = drawer(page);
    // A second document, which becomes current: the first one can then be deleted.
    await button.click();
    await list.getByRole('button', { name: 'Open Les Misérables' }).click();
    await expect(button).toHaveAccessibleName('Manage workspaces · Les Misérables');

    // The current document: Save workspace, no Delete.
    await button.click();
    await list.getByRole('button', { name: 'Manage Les Misérables' }).click();
    const dialog = page.getByRole('dialog', { name: 'Manage workspace' });
    await expect(dialog).toBeVisible();
    await expect(list).toBeHidden();
    await expect(dialog.getByRole('textbox', { name: 'Workspace name' })).toHaveValue('Les Misérables');
    await expect(dialog.getByRole('button', { name: 'Save workspace' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Delete' })).toHaveCount(0);
    // Rename, with Enter in the field.
    await dialog.getByRole('textbox', { name: 'Workspace name' }).fill('Co-appearances');
    await dialog.getByRole('textbox', { name: 'Workspace name' }).press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Renamed workspace')).toBeVisible();
    await expect(button).toHaveAccessibleName('Manage workspaces · Co-appearances');

    // Another document: Delete, no Save workspace. Cancel keeps it.
    await button.click();
    await list.getByRole('button', { name: 'Manage Untitled workspace' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save workspace' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Delete' }).click();
    const ask = page.getByRole('alertdialog', { name: 'Delete workspace' });
    await expect(ask).toBeVisible();
    await expect(ask).toContainText('Delete Untitled workspace? This cannot be undone.');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toBeHidden();
    expect(await page.evaluate(async () => (await window.__host.ui.documents.list()).map((entry) => entry.name).sort())).toEqual(['Co-appearances', 'Untitled workspace']);

    // Again, confirmed: the document and its row are gone.
    await button.click();
    await list.getByRole('button', { name: 'Manage Untitled workspace' }).click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await ask.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Deleted workspace')).toBeVisible();
    expect(await page.evaluate(async () => (await window.__host.ui.documents.list()).map((entry) => entry.name))).toEqual(['Co-appearances']);
    await button.click();
    await expect(list.getByRole('button', { name: 'Open Co-appearances' })).toBeVisible();
    await expect(list.getByRole('button', { name: 'Open Untitled workspace' })).toHaveCount(0);

    // The controller refuses the current document even when asked directly.
    const refused = await page.evaluate(async () => {
      const { documents } = window.__host.ui;
      try { await documents.remove(documents.current().id); return false; } catch { return true; }
    });
    expect(refused).toBe(true);
    watch.assertClean();
  });
});
