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

// The ids of the groups the shown tab draws, and whether each is shown.
const groups = (page) => page.evaluate(() => [...window.__shell.panel('workspace').bodyElement.querySelectorAll('.helios-setting-group')]
  .map((group) => [group.resolvedGroupId, group.getClientRects().length > 0]));

test.describe('workspace view', () => {
  test('the panel has the title, the rail label, the tabs, the groups and comes first in the rail', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openWorkspace(page);
    await expect(panel.getByRole('tab')).toHaveText(['Overview', 'Import', 'History']);
    await expect(panel.getByRole('tab', { selected: true })).toHaveText('Overview');
    const facts = await page.evaluate(() => {
      const { lib } = window.__ui;
      const spec = window.__shell.panels.get('workspace');
      const rail = document.querySelector('.helios-navigation-rail');
      return {
        spec: [spec.name, spec.shortName, spec.group, spec.icon, spec.width, Object.keys(spec.tabs), spec.view === lib.HeliosWorkspaceView],
        tabRequires: lib.HeliosWorkspaceView.tabRequires,
        first: lib.BUILTIN_VIEWS[0] === lib.HeliosWorkspaceView,
        railFirst: rail?.querySelector('[data-panel]')?.dataset.panel,
        railLabel: rail?.querySelector('[data-panel]')?.textContent.trim(),
        resolve: ['documents', 'debug', 'import'].map((tab) => lib.HeliosWorkspaceView.resolveTab(tab, {})),
      };
    });
    expect(facts.spec).toEqual(['Workspace', 'Overview', 'Project', 'workspace', 322, ['contents', 'import', 'history'], true]);
    expect(facts.tabRequires).toEqual({ import: ['files'], history: ['documents'] });
    expect(facts.first).toBe(true);
    expect(facts.railFirst).toBe('workspace');
    expect(facts.railLabel).toBe('Overview');
    expect(facts.resolve).toEqual(['contents', 'history', 'import']);
    expect(await groups(page)).toEqual([['names', true], ['measures', true]]);
    // The measures of the network. The recovery draft switch is in the History tab, and arranging is the rail's.
    const measures = panel.locator('.helios-workspace-view__measures');
    await expect(measures.locator('dt')).toHaveText(['Nodes', 'Edges', 'Network type', 'Mean degree']);
    const counts = await page.evaluate(() => {
      const { network } = window.__ui.helios;
      return [network.nodeCount, network.edgeCount, network.directed];
    });
    const mean = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
    await expect(measures.locator('dd')).toHaveText([
      counts[0].toLocaleString(), counts[1].toLocaleString(), counts[2] ? 'Directed' : 'Undirected',
      mean.format(counts[0] ? (counts[2] ? 1 : 2) * counts[1] / counts[0] : 0),
    ]);
    await expect(panel.getByText('Keep a local recovery draft')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Arrange panels…' })).toHaveCount(0);

    // The Import tab: the commands, and the formats as the engine lists them.
    await panel.getByRole('tab', { name: 'Import' }).click();
    await frames(page);
    expect(await groups(page)).toEqual([['network-file', true], ['workspace-file', true], ['create', true]]);
    for (const name of ['Open a network…', 'Open a workspace…', 'Import node & edge tables…', 'Generate network…', 'New network…']) {
      await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();
    }
    const formats = await page.evaluate(() => window.__ui.helios.networkFileFormats().map((format) => format.id));
    const names = { xnet: 'XNet', bxnet: 'BXNet', zxnet: 'ZXNet', gml: 'GML', gt: 'GT' };
    const listed = new Intl.ListFormat(undefined, { type: 'disjunction' }).format(formats.map((id) => names[id] ?? id.toUpperCase()));
    await expect(panel.getByText(`${listed}.`)).toBeVisible();
    watch.assertClean();
  });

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

  test('views-workspace-03: adding a node patches Nodes and Mean degree without drawing the tab again', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openWorkspace(page);
    const measures = panel.locator('.helios-workspace-view__measures');
    const before = await page.evaluate(() => {
      const body = window.__shell.panel('workspace').bodyElement;
      const stats = body.querySelector('.helios-workspace-view__measures');
      const group = stats.closest('.helios-setting-group');
      const field = body.querySelector('.helios-workspace-view__network-name');
      window.__marks = { stats, group, field, row: stats.querySelector('dd') };
      return window.__ui.helios.network.nodeCount;
    });
    await page.evaluate(() => window.__ui.helios.network.addNodes(3));
    await expect(measures.locator('dd').first()).toHaveText((before + 3).toLocaleString());
    const edges = await page.evaluate(() => window.__ui.helios.network.edgeCount);
    const mean = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format((2 * edges) / (before + 3));
    await expect(measures.locator('dd').nth(3)).toHaveText(mean);
    const same = await page.evaluate(() => {
      const body = window.__shell.panel('workspace').bodyElement;
      const stats = body.querySelector('.helios-workspace-view__measures');
      const { marks } = { marks: window.__marks };
      return [stats === marks.stats, stats.closest('.helios-setting-group') === marks.group,
        body.querySelector('.helios-workspace-view__network-name') === marks.field, stats.querySelector('dd') === marks.row];
    });
    expect(same).toEqual([true, true, true, true]);
    watch.assertClean();
  });

  test('views-workspace-04: the panel has no "Open network" or "Save network" button, and the page one "Save workspace"', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openWorkspace(page);
    for (const tab of ['Overview', 'Import', 'History']) {
      await panel.getByRole('tab', { name: tab }).click();
      await frames(page);
      await expect(panel.getByRole('button', { name: 'Open network', exact: true })).toHaveCount(0);
      await expect(panel.getByRole('button', { name: 'Save network', exact: true })).toHaveCount(0);
    }
    // The save item of the rail: its name is the state it shows and then the action ("Saved. Save workspace").
    await expect(page.getByRole('button', { name: /^\S.*[.…] Save workspace$/ })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Save workspace' })).toHaveCount(1);
    watch.assertClean();
  });

  test('views-workspace-05: without files the Import tab is absent; without documents, the Workspace name and History are absent', async ({ page }) => {
    const watch = watchPage(page);
    let panel = await openWorkspace(page, { capabilities: { files: false } });
    await expect(panel.getByRole('tab')).toHaveText(['Overview', 'History']);
    await expect(panel.getByRole('textbox', { name: 'Workspace name' })).toBeVisible();

    panel = await openWorkspace(page, { documents: false });
    await expect(panel.getByRole('tab')).toHaveText(['Overview', 'Import']);
    await expect(panel.getByRole('textbox', { name: 'Workspace name' })).toHaveCount(0);
    await expect(panel.getByRole('textbox', { name: 'Network name' })).toBeVisible();
    // Without documents there is no History tab, and no recovery draft switch anywhere.
    await expect(panel.getByText('Keep a local recovery draft')).toHaveCount(0);
    // Asked for History anyway, the panel shows a tab it can use.
    await page.evaluate(() => window.__shell.open('workspace', { tab: 'history' }));
    await frames(page);
    await expect(panel.getByRole('tab', { selected: true })).toHaveText('Overview');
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

  test('views-workspace-07: opening the tab "debug" shows History with Diagnostics open; "documents" shows Overview', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openWorkspace(page, { storage: true, open: { tab: 'debug' } });
    await expect(panel.getByRole('tab', { selected: true })).toHaveText('History');
    expect(await groups(page)).toEqual([['revisions', true], ['diagnostics', true]]);
    // "Keep a local recovery draft" stands with the revisions, and is the switch of the documents' key.
    const drafts = panel.getByRole('switch', { name: 'Keep a local recovery draft' });
    await expect(drafts).toBeVisible();
    expect(await drafts.evaluate((element) => element.closest('.helios-setting-group').resolvedGroupId)).toBe('revisions');
    const key = await page.evaluate(() => window.__shell.documents.draftsKey);
    expect(await page.evaluate((name) => window.__shell.settings.get(name), key)).toBe(true);
    await drafts.click();
    await expect.poll(() => page.evaluate((name) => window.__shell.settings.get(name), key)).toBe(false);
    await drafts.click();
    await expect.poll(() => page.evaluate((name) => window.__shell.settings.get(name), key)).toBe(true);
    const fold = panel.locator('.helios-disclosure').filter({ hasText: 'Diagnostics' });
    expect(await fold.evaluate((element) => element.isOpen)).toBe(true);
    await expect(fold.getByText('Last 5 minutes')).toBeVisible();
    for (const label of ['Tracked states', 'State changes', 'UI changes', 'Persistence changes', 'Network status', 'Session']) {
      await expect(fold.getByText(label, { exact: true })).toBeVisible();
    }
    // "Refresh counts" reads the stats again.
    const before = await page.evaluate(() => window.__ui.helios.storage.debugStats({ windowMs: 300000, includeRecent: false, includeKeys: false, includeNetworkData: false }).stateChangeCount);
    await page.evaluate((key) => window.__shell.settings.set(key, 1.9, { source: 'ui' }), SIZE);
    await fold.getByRole('button', { name: 'Refresh counts' }).click();
    const after = await page.evaluate(() => window.__ui.helios.storage.debugStats({ windowMs: 300000, includeRecent: false, includeKeys: false, includeNetworkData: false }).stateChangeCount);
    expect(after).toBeGreaterThanOrEqual(before);
    await expect(fold.locator('.helios-workspace-view__value').nth(1)).toHaveText(String(after));

    await page.evaluate(() => window.__shell.open('workspace', { tab: 'documents' }));
    await frames(page);
    await expect(panel.getByRole('tab', { selected: true })).toHaveText('Overview');
    watch.assertClean();
  });

  test('without storage the Diagnostics group is absent', async ({ page }) => {
    const watch = watchPage(page);
    // The fixture's instance keeps no storage of its own; the host says so too, whatever the instance has.
    const panel = await openWorkspace(page, { capabilities: { storage: false }, open: { tab: 'history' } });
    expect((await groups(page)).map(([id]) => id)).toEqual(['revisions']);
    await expect(panel.getByText('Diagnostics')).toHaveCount(0);
    watch.assertClean();
  });

  test('an empty document shows "No network loaded." and the actions of the Import tab', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openWorkspace(page);
    await page.evaluate(() => window.__shell.documents.newDocument('Blank'));
    await expect(panel.getByText('No network loaded.')).toBeVisible();
    await expect(panel.locator('.helios-workspace-view__measures')).toBeHidden();
    await expect(panel.getByRole('textbox', { name: 'Network name' })).toBeHidden();
    await expect(panel.getByRole('textbox', { name: 'Workspace name' })).toHaveValue('Blank');
    for (const name of ['Open a network…', 'Open a workspace…', 'New network…']) {
      await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();
    }
    watch.assertClean();
  });

  test('a file dropped on the Import tab is opened through the commands, and a drag outlines the tab', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openWorkspace(page, { open: { tab: 'import' } });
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
  test('the capability debug shows Diagnostics without documents, at the end of the Overview tab, and "debug" opens it there', async ({ page }) => {
    const watch = watchPage(page);
    // Without documents and without debug: no Diagnostics (no History tab either); the engine's session instead.
    let panel = await openWorkspace(page, { documents: false, storage: true });
    await expect(panel.getByRole('tab')).toHaveText(['Overview', 'Import']);
    expect((await groups(page)).map(([id]) => id)).toEqual(['names', 'measures', 'session']);
    // The capability is the host's to set: Diagnostics stands at the end of Overview, closed.
    await page.evaluate(() => window.__shell.capabilities.set('debug', true));
    await expect.poll(() => groups(page)).toEqual([['names', true], ['measures', true], ['session', true], ['diagnostics', true]]);
    const fold = panel.locator('.helios-disclosure').filter({ hasText: 'Diagnostics' });
    expect(await fold.evaluate((element) => element.isOpen)).toBe(false);
    // "debug" gives the Overview tab where History is not available, and opens the fold in place.
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('workspace');
      return window.__ui.lib.HeliosWorkspaceView.resolveTab('debug', { settings: window.__shell.settings, panel });
    })).toBe('contents');
    await page.evaluate(() => { window.__overview = window.__shell.panel('workspace').bodyElement.querySelector('.helios-setting-group'); });
    await page.evaluate(() => window.__shell.element.open('debug'));
    await expect.poll(() => fold.evaluate((element) => element.isOpen)).toBe(true);
    await expect(panel.getByRole('tab', { selected: true })).toHaveText('Overview');
    await expect(fold.getByText('Tracked states', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__overview === window.__shell.panel('workspace').bodyElement.querySelector('.helios-setting-group'))).toBe(true);
    await page.evaluate(() => window.__shell.capabilities.set('debug', null));
    await expect.poll(async () => (await groups(page)).map(([id]) => id)).toEqual(['names', 'measures', 'session']);

    // Opened with debug on a page without documents: Overview with Diagnostics open.
    panel = await openWorkspace(page, { documents: false, storage: true, capabilities: { debug: true }, open: { tab: 'debug' } });
    await expect(panel.getByRole('tab', { selected: true })).toHaveText('Overview');
    expect(await groups(page)).toEqual([['names', true], ['measures', true], ['session', true], ['diagnostics', true]]);
    expect(await panel.locator('.helios-disclosure').filter({ hasText: 'Diagnostics' }).evaluate((element) => element.isOpen)).toBe(true);

    // With documents nothing changes: History, and Diagnostics there, with or without debug.
    panel = await openWorkspace(page, { storage: true, capabilities: { debug: true }, open: { tab: 'debug' } });
    await expect(panel.getByRole('tab', { selected: true })).toHaveText('History');
    expect(await groups(page)).toEqual([['revisions', true], ['diagnostics', true]]);
    await page.evaluate(() => window.__shell.open('workspace', { tab: 'contents' }));
    await frames(page);
    expect((await groups(page)).map(([id]) => id)).toEqual(['names', 'measures']);
    watch.assertClean();
  });

  test('a view on its own: activate with the tab "debug" shows History, or Overview without documents, with Diagnostics open', async ({ page }) => {
    const watch = watchPage(page);
    await openWorkspace(page, { documents: false, storage: true, capabilities: { debug: true } });
    const facts = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const view = new lib.HeliosWorkspaceView();
      // In the same scope as the workspace, without a panel.
      window.__shell.element.append(view);
      await view.updateComplete;
      view.activate({ tab: 'debug' });
      await view.updateComplete;
      const fold = view.querySelector('.helios-disclosure');
      const result = [view.tab, Boolean(fold?.isOpen)];
      view.remove();
      return result;
    });
    expect(facts).toEqual(['contents', true]);
    watch.assertClean();
  });
});
