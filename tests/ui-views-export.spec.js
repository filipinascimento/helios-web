// The Export view: docs/ui/spec/12_views_appearance_and_output.md, section 5.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const key = (option) => `behaviors.exporter.${option}`;

// A Helios instance, the interface over it (`window.__shell`), and the Export panel open. `hostSave: true` gives
// the interface a `files.save` hook that records what it receives in `window.__saved`. `documents: true` gives it a
// document model (a `MemoryCatalog`), and with it the Workspace tab.
async function openExport(page, { width = 1000, height = 720, layout = 'desktop', open = {}, hostSave = false, slow = false, documents = false } = {}) {
  await page.setViewportSize({ width, height });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [Math.min(width, 640), Math.min(height, 420)]);
  await page.evaluate(async ([layout, open, hostSave, slow, documents]) => {
    const { lib, helios } = window.__ui;
    // Every preview the view asks for is recorded; a slowed one answers late, the earlier requests the latest.
    window.__previews = [];
    const preview = helios.exportFigurePreviewBlob.bind(helios);
    helios.exportFigurePreviewBlob = async (options, size) => {
      const index = window.__previews.length;
      window.__previews.push({ width: options.width, height: options.height, size });
      const blob = await preview(options, size);
      if (slow) await new Promise((resolve) => setTimeout(resolve, Math.max(0, 600 - index * 60)));
      return blob;
    };
    window.__saved = [];
    const files = hostSave ? { save: async (blob, name, detail) => { window.__saved.push({ blob, name, purpose: detail?.purpose, type: blob.type, size: blob.size }); } } : undefined;
    window.__shell = new lib.HeliosUI({
      helios, preset: 'panels', layout, shortcuts: false, files,
      documents: documents ? { catalog: new lib.MemoryCatalog(), confirmLeave: false } : undefined,
    });
    await window.__shell.ready;
    window.__shell.open('export', open);
    await window.__shell.panel('export').updateComplete;
  }, [layout, open, hostSave, slow, documents]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Export', exact: true }) });
}

// The ids of the groups the shown tab draws.
const groups = (page) => page.evaluate(() => [...window.__shell.panel('export').querySelectorAll('.helios-setting-group')]
  .filter((group) => group.getClientRects().length).map((group) => group.resolvedGroupId));

const setState = (page, option, value) => page.evaluate(([name, value]) => window.__ui.helios.states.set(name, value, { source: 'ui' }), [key(option), value]);

const selectedTab = (panel) => panel.getByRole('tab', { selected: true });

// Settles when the preview shows the image of the last request.
const previewSize = (page) => page.evaluate(() => {
  const image = window.__shell.panel('export').querySelector('.helios-export-view__preview');
  return image?.complete && image.naturalWidth ? [image.naturalWidth, image.naturalHeight] : null;
});

test.describe('export view', () => {

  test('names follow the workspace and network until edited, and a closed preview stays idle', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page, { hostSave: true, documents: true });
    const name = panel.getByRole('textbox', { name: 'File name' });
    const preview = panel.getByRole('button', { name: 'Preview', exact: true });
    const save = panel.getByRole('button', { name: 'Export', exact: true });
    await page.evaluate(() => window.__shell.documents.rename('Field work'));
    await expect(name).toHaveValue('Field work');
    await expect.poll(() => previewSize(page)).toBeTruthy();
    await preview.click();
    await expect(preview).toHaveAttribute('aria-expanded', 'false');
    const initial = await page.evaluate(() => window.__previews.length);
    await setState(page, 'preset', '1080p');
    await page.evaluate(() => window.__ui.helios.network.networkAttribute('title', 'Sample A', { type: 'string' }));
    await expect(name).toHaveValue('Sample A');
    await name.fill('Chart 1.2.png');
    await name.press('Enter');
    await page.evaluate(() => window.__shell.documents.rename('New workspace'));
    await expect(name).toHaveValue('Chart 1.2');
    const field = await name.boundingBox();
    const action = await save.boundingBox();
    expect(Math.abs(field.x - action.x)).toBeLessThan(3);
    expect(Math.abs(field.width - action.width)).toBeLessThan(5);
    expect(action.y).toBeGreaterThan(field.y);
    await save.click();
    await expect.poll(() => page.evaluate(() => window.__saved[0]?.name)).toBe('Chart 1.2.png');
    await page.waitForTimeout(1100);
    expect(await page.evaluate(() => window.__previews.length)).toBe(initial);
    await panel.getByRole('tab', { name: 'Network' }).click();
    await expect(name).toHaveValue('Sample A');
    const format = panel.getByRole('combobox', { name: 'Network format' });
    const download = panel.getByRole('button', { name: 'Download network' });
    await name.fill('My network.gml');
    await format.selectOption('zxnet');
    expect(Math.abs((await format.boundingBox()).y - (await download.boundingBox()).y)).toBeLessThan(4);
    await download.click();
    await expect.poll(() => page.evaluate(() => window.__saved[1]?.name)).toBe('My network.zxnet');
    await panel.getByRole('tab', { name: 'Figure' }).click();
    await expect(name).toHaveValue('Chart 1.2');
    await expect(preview).toHaveAttribute('aria-expanded', 'false');
    await frames(page);
    expect(await page.evaluate(() => window.__previews.length)).toBe(initial);
    await preview.click();
    await expect.poll(() => previewSize(page)).toEqual([320, 180]);
    watch.assertClean();
  });

  test('views-export-02: ten quick option changes leave the preview of the last one', async ({ page }) => {
    const watch = watchPage(page);
    await openExport(page, { slow: true });
    await setState(page, 'preset', 'custom');
    await setState(page, 'height', 360);
    // Ten widths, one per frame: every change asks for a preview, and the earlier ones answer last.
    for (let index = 1; index <= 10; index += 1) {
      await setState(page, 'width', index * 100);
      await frames(page, 1);
    }
    await frames(page, 2);
    expect(await page.evaluate(() => window.__previews.length)).toBeGreaterThanOrEqual(3);
    // The last request: 1000×360, at most 320×180 → 320×115.
    await expect.poll(() => previewSize(page), { timeout: 5000 }).toEqual([320, 115]);
    await page.waitForTimeout(800);
    expect(await previewSize(page)).toEqual([320, 115]);
    expect(await page.evaluate(() => window.__previews.at(-1))).toMatchObject({ width: 1000, height: 360, size: { maxWidth: 320, maxHeight: 180 } });
    watch.assertClean();
  });

  test('views-export-04: "Export" downloads a file named after "File name" with the chosen type; a failure shows in the status', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page);
    const name = panel.getByRole('textbox', { name: 'File name' });
    await name.fill('karate club');
    await name.press('Enter');
    const button = panel.getByRole('button', { name: 'Export', exact: true });
    const status = panel.locator('.helios-export-view__status');
    for (const [type, ending] of [['PNG', '.png'], ['SVG', '.svg']]) {
      await panel.getByRole('radio', { name: type }).click();
      // Another type is another figure: what was said of the one before is gone.
      await expect(status).toHaveText('');
      const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
      expect(download.suggestedFilename()).toBe(`karate club${ending}`);
      await expect(button).toBeEnabled();
      // views-export-09: the status says the file that was written.
      await expect(status).toHaveText(`Exported karate club${ending}`);
    }
    // Export is disabled while it runs; an error is the status.
    await page.evaluate(() => {
      window.__ui.helios.exportFigureBlob = () => new Promise((resolve, reject) => { window.__fail = () => reject(new Error('The renderer was lost.')); });
    });
    await button.click();
    await expect(button).toBeDisabled();
    // While it runs the status says nothing: the file of the export before is not this one.
    await expect(status).toHaveText('');
    await page.evaluate(() => window.__fail());
    await expect(panel.getByText('The renderer was lost.')).toBeVisible();
    await expect(status).toHaveText('The renderer was lost.');
    await expect(button).toBeEnabled();
    watch.assertClean();
  });

  test('views-export-05 and views-export-10: a host save hook receives the network file, named after the network, and the status says the file', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page, { hostSave: true, open: { tab: 'network' } });
    let downloads = 0;
    page.on('download', () => { downloads += 1; });
    await panel.getByRole('combobox', { name: 'Network format' }).selectOption('zxnet');
    const status = panel.locator('.helios-export-view__status');
    await expect(status).toHaveRole('status');
    await expect(status).toHaveText('');
    await panel.getByRole('button', { name: 'Download network' }).click();
    await expect.poll(() => page.evaluate(() => window.__saved.length)).toBe(1);
    const base = await page.evaluate(() => window.__ui.helios.networkFile().baseName);
    // The status says the file that was written, and is emptied when another format is chosen.
    await expect(status).toHaveText(`Saved ${base || 'network'}.zxnet`);
    expect(await page.evaluate(() => window.__saved.map(({ name, purpose, size }) => ({ name, purpose, big: size > 10 })))).toEqual([
      { name: `${base || 'network'}.zxnet`, purpose: 'network', big: true },
    ]);
    // A failure is a notice; the button is there again.
    // A format of other tools is written by `saveNetwork`, after the positions of a running layout were written.
    await page.evaluate(() => {
      const { helios } = window.__ui;
      const sync = helios.syncDelegatePositionsToNetwork.bind(helios);
      const save = helios.saveNetwork.bind(helios);
      window.__order = [];
      helios.syncDelegatePositionsToNetwork = async (...given) => { window.__order.push('sync'); await sync(...given); };
      helios.saveNetwork = async (format, options) => { window.__order.push(`save:${format}`); return save(format, options); };
    });
    await panel.getByRole('combobox', { name: 'Network format' }).selectOption('gml');
    await expect(status).toHaveText('');
    await panel.getByRole('button', { name: 'Download network' }).click();
    await expect.poll(() => page.evaluate(() => window.__saved.length)).toBe(2);
    await expect(status).toHaveText(`Saved ${base || 'network'}.gml`);
    expect(await page.evaluate(() => [window.__order, window.__saved[1].name.endsWith('.gml')])).toEqual([['sync', 'save:gml'], true]);
    await page.evaluate(() => { window.__ui.helios.saveNetwork = async () => { throw new Error('No memory left.'); }; });
    await panel.getByRole('button', { name: 'Download network' }).click();
    await expect(page.getByText('The network could not be saved: No memory left.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Download network' })).toBeEnabled();
    // A failure leaves no file named in the status.
    await expect(status).toHaveText('');
    expect(downloads).toBe(0);
    watch.assertClean();
  });

  test('views-export-10 (workspace): with the documents of the interface the Workspace tab is listed, downloads the portable file of the document and says its name', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page, { hostSave: true, documents: true, open: { tab: 'workspace' } });
    await expect(panel.getByRole('tab')).toHaveText(['Figure', 'Network', 'Workspace']);
    await expect(selectedTab(panel)).toHaveText('Workspace');
    expect(await groups(page)).toEqual(['workspace']);
    await expect(panel.getByText('Untitled workspace')).toBeVisible();
    await panel.getByRole('button', { name: 'Download workspace' }).click();
    await expect.poll(() => page.evaluate(() => window.__saved.length)).toBe(1);
    const saved = await page.evaluate(() => { const { name, purpose, size } = window.__saved[0]; return { name, purpose, size }; });
    expect(saved.name).toBe('Untitled workspace.zxnet');
    expect(saved.purpose).toBe('workspace');
    expect(saved.size).toBeGreaterThan(100);
    await expect(panel.locator('.helios-export-view__status')).toHaveRole('status');
    await expect(panel.locator('.helios-export-view__status')).toHaveText('Saved Untitled workspace.zxnet');
    // The file opens again as a document with the same network.
    const again = await page.evaluate(async () => {
      const documents = window.__shell.documents;
      const nodes = window.__ui.helios.network.nodeCount;
      const summary = await documents.importFile(new File([window.__saved[0].blob], window.__saved[0].name));
      return { same: window.__ui.helios.network.nodeCount === nodes, listed: (await documents.list()).length, current: documents.current().id === summary.id };
    });
    expect(again).toEqual({ same: true, listed: 2, current: true });
    watch.assertClean();
  });
});
