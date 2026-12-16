// The Workspace view: docs/ui/spec/11_views_project_and_data.md, section 2 (checks views-workspace-01 to -07).
// A real Helios instance with a real `HeliosUI` over it (`window.__shell`), with a document model on a
// `MemoryCatalog` unless a test says otherwise.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const SIZE = 'behaviors.appearance.nodeSizeScale';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

async function openWorkspace(page, { documents = true, capabilities = undefined, storage = false, open = {} } = {}) {
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate((storage) => window.__ui.create(storage ? { storage: true } : {}, { width: 640, height: 420 }), storage);
  await page.evaluate(async ([documents, capabilities, open]) => {
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({
      helios, preset: 'studio', shortcuts: false, capabilities,
      // The panel under test is the one the workspace starts with: opening it is no change of the document.
      arrangement: { panels: [{ key: 'workspace', tab: 'contents', dock: 'right' }] },
      documents: documents ? { catalog: new lib.MemoryCatalog(), confirmLeave: false, draftDelay: 40 } : undefined,
    });
    await window.__shell.ready;
    window.__shell.open('workspace', open);
    await window.__shell.panel('workspace').updateComplete;
  }, [documents, capabilities, open]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Workspace', exact: true }) });
}

test.describe('workspace view', () => {

  test('views-workspace-01: renaming the workspace updates the document and the stored list; an empty name and Escape restore', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openWorkspace(page);
    const field = panel.getByRole('textbox', { name: 'Workspace name' });
    await expect(field).toHaveValue('Untitled workspace');
    await field.fill('Karate club');
    await field.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__shell.documents.current().name)).toBe('Karate club');
    expect(await page.evaluate(async () => (await window.__shell.documents.list()).map((entry) => entry.name))).toEqual(['Karate club']);
    await expect(field).toHaveValue('Karate club');
    // The document switch shows the new name, where the workspace has one.
    const shown = await page.evaluate(() => [...document.querySelectorAll('.helios-document-switch')].map((element) => element.textContent));
    for (const text of shown) expect(text).toContain('Karate club');

    // An empty name restores the previous one.
    await field.fill('   ');
    await field.press('Enter');
    await expect(field).toHaveValue('Karate club');
    // Escape restores and leaves the field.
    await field.fill('Something else');
    await field.press('Escape');
    await expect(field).toHaveValue('Karate club');
    await expect(field).not.toBeFocused();
    expect(await page.evaluate(() => window.__shell.documents.current().name)).toBe('Karate club');

    // A rename made elsewhere is shown.
    await page.evaluate(() => window.__shell.documents.rename('Renamed elsewhere'));
    await expect(field).toHaveValue('Renamed elsewhere');

    // A rename the documents refuse restores the name and says why.
    await page.evaluate(() => {
      const documents = window.__shell.documents;
      documents.rename = async () => { throw new Error('Storage refused the name'); };
    });
    await field.fill('Refused');
    await field.press('Enter');
    await expect(field).toHaveValue('Renamed elsewhere');
    await expect(page.getByText('Storage refused the name')).toBeVisible();
    watch.assertClean();
  });

  test('views-workspace-02: typing a network name writes a String network attribute and marks the document unsaved', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openWorkspace(page);
    const field = panel.getByRole('textbox', { name: 'Network name' });
    await expect(field).toHaveValue('');
    expect(await page.evaluate(() => window.__shell.documents.state)).toBe('saved');
    await field.fill('Zachary karate club');
    await field.press('Enter');
    await expect.poll(() => page.evaluate(() => {
      const { network } = window.__ui.helios;
      return network.hasNetworkAttribute('title') ? network.getNetworkStringAttribute('title') : null;
    })).toBe('Zachary karate club');
    const facts = await page.evaluate(() => {
      const { lib, helios } = window.__ui;
      const info = helios.network.getNetworkAttributeInfo('title');
      return { type: lib.attributeTypeName(info.type), state: window.__shell.documents.state, changed: window.__shell.documents.changed, read: lib.readNetworkName(helios.network) };
    });
    expect(facts.type).toBe('String');
    expect(['dirty', 'draft']).toContain(facts.state);
    expect(facts.changed).toBe(true);
    expect(facts.read).toBe('Zachary karate club');
    // A name written elsewhere is shown.
    await page.evaluate(() => window.__ui.helios.network.networkAttribute('title', 'From code', { type: 'string' }));
    await page.evaluate(() => window.__ui.helios.network.defineNetworkAttribute('other', window.__ui.AttributeType.Float));
    await expect(field).toHaveValue('From code');
    watch.assertClean();
  });

  test('views-workspace-06: "Last explicit save" with unsaved changes asks first; after it the document equals the saved one', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openWorkspace(page, { open: { tab: 'history' } });
    const saved = await page.evaluate((key) => window.__shell.settings.get(key), SIZE);
    const last = panel.getByRole('button', { name: /^Restore last explicit save, / });
    await expect(last).toBeVisible();
    await expect(last).toContainText('Last explicit save');
    // The previous save appears after a second save; the draft line while a draft exists.
    await expect(panel.getByRole('button', { name: /^Restore previous save, / })).toHaveCount(0);
    await page.evaluate(() => window.__shell.documents.save());
    await expect(panel.getByRole('button', { name: /^Restore previous save, / })).toBeVisible();
    await page.evaluate((key) => window.__shell.settings.set(key, 2.4, { source: 'ui' }), SIZE);
    await expect(panel.getByText(/^Current draft · /)).toBeVisible();

    // With unsaved changes it asks; Cancel keeps them.
    await last.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Discard changes since the last save?')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate((key) => window.__shell.settings.get(key), SIZE)).toBe(2.4);

    // Restore goes back to the save.
    await last.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByText('Restored last save')).toBeVisible();
    const after = await page.evaluate((key) => ({
      size: window.__shell.settings.get(key), changed: window.__shell.documents.changed, state: window.__shell.documents.state,
      draft: window.__shell.documents.current().draft,
    }), SIZE);
    expect(after).toEqual({ size: saved, changed: false, state: 'saved', draft: null });
    await expect(panel.getByText(/^Current draft · /)).toBeHidden();

    // Without changes it restores at once.
    await last.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    watch.assertClean();
  });

  test('a file dropped on the Import tab is opened through the commands, and a drag outlines the tab', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openWorkspace(page, { open: { tab: 'import' } });
    await expect(panel.locator('.helios-workspace-view__import-actions .helios-button .helios-icon')).toHaveCount(5);
    for (const name of ['Tables', 'Generate', 'New']) {
      await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await page.evaluate(() => {
      const commands = window.__shell.commands;
      window.__ran = [];
      const run = commands.run.bind(commands);
      commands.run = async (id, argument) => {
        if (argument?.file) {
          window.__ran.push([id, argument.file.name]);
          return true;
        }
        return run(id, argument);
      };
    });
    const outlined = () => page.evaluate(() => [...window.__shell.panel('workspace').bodyElement.querySelectorAll('.helios-workspace-view__drop')]
      .map((group) => group.hasAttribute('data-file-drag')));
    await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['x'], 'karate.gml'));
      window.__transfer = transfer;
      window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: transfer, bubbles: true }));
    });
    expect(await outlined()).toEqual([true, true, true]);
    for (const name of ['karate.gml', 'saved.helios-workspace']) {
      await page.evaluate((name) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(['x'], name));
        const body = window.__shell.panel('workspace').bodyElement;
        const over = new DragEvent('dragover', { dataTransfer: transfer, bubbles: true, cancelable: true });
        body.dispatchEvent(over);
        window.__over = over.defaultPrevented;
        body.querySelector('.helios-workspace-view__drop').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
      }, name);
    }
    await expect.poll(() => page.evaluate(() => window.__ran)).toEqual([['network.open', 'karate.gml'], ['workspace.open', 'saved.helios-workspace']]);
    expect(await page.evaluate(() => window.__over)).toBe(true);
    expect(await outlined()).toEqual([false, false, false]);
    await expect(panel.getByRole('tab', { selected: true })).toHaveText('Import');
    watch.assertClean();
  });
});
