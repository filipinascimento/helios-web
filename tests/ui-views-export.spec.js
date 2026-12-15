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

const resolved = (page) => page.evaluate(() => {
  const { width, height, fitsCapability, format, filename } = window.__ui.helios.behavior.exporter.getResolvedOptions();
  return { width, height, fitsCapability, format, filename };
});

const setState = (page, option, value) => page.evaluate(([name, value]) => window.__ui.helios.states.set(name, value, { source: 'ui' }), [key(option), value]);

const selectedTab = (panel) => panel.getByRole('tab', { selected: true });

// Settles when the preview shows the image of the last request.
const previewSize = (page) => page.evaluate(() => {
  const image = window.__shell.panel('export').querySelector('.helios-export-view__preview');
  return image?.complete && image.naturalWidth ? [image.naturalWidth, image.naturalHeight] : null;
});

test.describe('export view', () => {
  test('the panel has the title, the tabs, the groups and the keys of the specification', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page);
    // The Workspace tab needs documents, which this interface does not have.
    await expect(panel.getByRole('tab')).toHaveText(['Figure', 'Network']);
    expect(await page.evaluate(() => {
      const { lib } = window.__ui;
      const spec = window.__shell.panels.get('export');
      const panel = window.__shell.panel('export');
      return {
        spec: [spec.name, spec.shortName, spec.group, spec.icon, spec.width, Object.keys(spec.tabs), spec.requires, spec.keys, spec.view === lib.HeliosExportView],
        tabRequires: lib.HeliosExportView.tabRequires,
        view: [panel.viewInstance.localName, panel.viewInstance instanceof lib.HeliosView],
        builtin: lib.BUILTIN_VIEWS.at(-1) === lib.HeliosExportView,
        alias: lib.PANEL_ID_ALIASES.output,
      };
    })).toEqual({
      spec: ['Export', 'Export', 'Output', 'export', 322, ['figure', 'network', 'workspace'], ['network'], ['behaviors.exporter', 'export'], true],
      tabRequires: { figure: ['export'], network: ['files'], workspace: ['files', 'documents'] },
      view: ['helios-export-view', true],
      builtin: true,
      alias: 'export',
    });
    expect(await groups(page)).toEqual(['figure', 'preview', 'layers', 'quality']);
    // Each row of the figure options is bound to the exporter's key.
    expect(await page.evaluate(() => [...window.__shell.panel('export').querySelectorAll('.helios-setting')].map((row) => row.key))).toEqual([
      key('format'), key('preset'), key('width'), key('height'), key('baseName'),
      key('includeLabels'), key('includeLegends'), key('legendScale'), key('includeInterface'), key('transparentBackground'), key('alphaMode'),
      key('supersampling'), key('showFrame'),
    ]);
    // "SVG content" is a row of its own, for its warning mark: its select is bound to the key.
    expect(await page.evaluate(() => window.__shell.panel('export').querySelector('.helios-export-view__svg-row .helios-select').key)).toBe(key('svgMode'));
    await expect(panel.getByRole('img', { name: 'Export preview' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Export', exact: true })).toBeEnabled();
    await panel.getByRole('tab', { name: 'Network' }).click();
    expect(await groups(page)).toEqual(['network']);
    await expect(panel.getByRole('combobox', { name: 'Network format' })).toHaveValue(/./);
    expect(await page.evaluate(() => { const entry = window.__ui.helios.states.entry('export.network.format'); return [entry?.scope, entry?.persist, window.__ui.helios.states.get('export.network.format')]; }))
      .toEqual(['session', false, 'bxnet']);
    // Without documents the panel does not list the Workspace tab, and asking for it shows the first tab.
    await expect(panel.getByRole('tab', { name: 'Workspace' })).toHaveCount(0);
    await expect(panel.getByRole('tab')).toHaveText(['Figure', 'Network']);
    await page.evaluate(() => window.__shell.open('export', { tab: 'workspace' }));
    await expect(panel.getByRole('tab', { name: 'Figure' })).toHaveAttribute('aria-selected', 'true');
    expect(await groups(page)).toEqual(['figure', 'preview', 'layers', 'quality']);
    // The mockup's panel id opens the panel.
    await page.evaluate(() => { window.__shell.close('export'); window.__shell.open('output'); });
    await expect(panel).toBeVisible();
    watch.assertClean();
  });

  test('views-export-01: Output is the resolved size of each preset; Custom shows the size rows; SVG shows "SVG content"', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page);
    const output = panel.locator('.helios-export-view__output');
    const size = panel.getByRole('combobox', { name: 'Size' });
    const presets = await page.evaluate(() => window.__ui.helios.behavior.exporter.getCapabilities().presets.map((preset) => [preset.id, preset.label]));
    expect(presets.map(([id]) => id)).toEqual(expect.arrayContaining(['window', 'window@x2', 'window@x4', '1080p', '4k', '8k', 'custom']));
    await expect(size.locator('option')).toHaveText(presets.map(([, label]) => label));
    const width = panel.getByRole('spinbutton', { name: 'Width (px)' });
    const height = panel.getByRole('spinbutton', { name: 'Height (px)' });
    for (const [id, label] of presets) {
      await size.selectOption({ label });
      await expect.poll(() => page.evaluate(() => window.__ui.helios.states.get('behaviors.exporter.preset'))).toBe(id);
      const { width: w, height: h } = await resolved(page);
      await expect(output).toHaveText(`${w}×${h}`);
      if (id === 'custom') {
        await expect(width).toBeVisible();
        await expect(height).toBeVisible();
        // Custom starts from the size that was shown.
        expect(await page.evaluate(() => [window.__ui.helios.states.get('behaviors.exporter.width'), window.__ui.helios.states.get('behaviors.exporter.height')]))
          .toEqual([w, h]);
      } else {
        await expect(width).toBeHidden();
        await expect(height).toBeHidden();
      }
    }
    // A custom size typed in a field is the Output.
    await width.fill('800');
    await width.press('Enter');
    await height.fill('600');
    await height.press('Enter');
    await expect(output).toHaveText('800×600');
    // "SVG content" is there for SVG only; "Alpha" with a transparent background only.
    const svgRow = panel.getByRole('combobox', { name: 'SVG content' });
    await expect(svgRow).toBeHidden();
    await panel.getByRole('radio', { name: 'SVG' }).click();
    await expect(svgRow).toBeVisible();
    expect(await resolved(page)).toMatchObject({ format: 'svg' });
    await panel.getByRole('radio', { name: 'PNG' }).click();
    await expect(svgRow).toBeHidden();
    await panel.getByText('Layers & background').click();
    const alpha = panel.getByRole('combobox', { name: 'Alpha' });
    await expect(alpha).toBeHidden();
    await panel.getByRole('switch', { name: 'Transparent background' }).click();
    await expect(alpha).toBeVisible();
    watch.assertClean();
  });

  test('views-export-01: an option change patches the rows in place and asks for one preview; the SVG warning is a mark', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page);
    await expect.poll(() => previewSize(page)).not.toBeNull();
    await page.evaluate(() => { window.__kept = [...window.__shell.panel('export').querySelectorAll('.helios-setting, .helios-setting-group, img')]; });
    const before = await page.evaluate(() => window.__previews.length);
    await setState(page, 'includeLabels', true);
    await frames(page, 4);
    expect(await page.evaluate(() => window.__previews.length)).toBe(before + 1);
    expect(await page.evaluate(() => {
      const now = [...window.__shell.panel('export').querySelectorAll('.helios-setting, .helios-setting-group, img')];
      return now.length === window.__kept.length && now.every((element, index) => element === window.__kept[index]);
    })).toBe(true);
    // A 3D view makes an SVG warn: the mark beside "SVG content" carries the text as its name.
    await setState(page, 'format', 'svg');
    const warning = await page.evaluate(() => window.__ui.helios.behavior.exporter.getResolvedOptions().svgWarning);
    const mark = panel.locator('.helios-export-view__warning');
    if (warning) {
      await expect(mark).toBeVisible();
      await expect(mark).toHaveAttribute('aria-label', warning);
    } else {
      await expect(mark).toBeHidden();
    }
    await page.evaluate(() => {
      const exporter = window.__ui.helios.behavior.exporter;
      const original = exporter.getResolvedOptions.bind(exporter);
      exporter.getResolvedOptions = (options) => ({ ...original(options), svgWarning: 'This SVG may be large and slow to open in a vector editor.' });
    });
    await setState(page, 'svgMode', 'vector');
    await expect(panel.getByRole('img', { name: 'This SVG may be large and slow to open in a vector editor.' })).toBeVisible();
    await setState(page, 'format', 'png');
    await expect(mark).toBeHidden();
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

  test('views-export-02: the preview URL is revoked when another is shown and when the view leaves the page; a late preview draws nothing', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page, { slow: true });
    await expect.poll(() => previewSize(page), { timeout: 5000 }).not.toBeNull();
    await page.evaluate(() => {
      window.__revoked = [];
      window.__created = 0;
      const revoke = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = (url) => { window.__revoked.push(url); revoke(url); };
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => { window.__created += 1; return create(blob); };
      window.__first = window.__shell.panel('export').querySelector('.helios-export-view__preview').src;
    });
    await setState(page, 'width', 500);
    await setState(page, 'preset', 'custom');
    await expect.poll(() => page.evaluate(() => window.__shell.panel('export').querySelector('.helios-export-view__preview').src !== window.__first), { timeout: 5000 }).toBe(true);
    expect(await page.evaluate(() => window.__revoked.includes(window.__first))).toBe(true);
    // A preview asked for and then left: the view is closed before it answers.
    const second = await page.evaluate(() => window.__shell.panel('export').querySelector('.helios-export-view__preview').src);
    await setState(page, 'width', 700);
    await frames(page, 2);
    const created = await page.evaluate(() => window.__created);
    await page.evaluate(() => window.__shell.close('export'));
    await expect(panel).toBeHidden();
    await page.waitForTimeout(900);
    expect(await page.evaluate((second) => [window.__revoked.includes(second), window.__created], second)).toEqual([true, created]);
    watch.assertClean();
  });

  test('views-export-03: a custom size above the renderer\'s limit disables "Export" and says so', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page);
    const button = panel.getByRole('button', { name: 'Export', exact: true });
    const status = panel.locator('.helios-export-view__status');
    await expect(button).toBeEnabled();
    const limit = await page.evaluate(() => window.__ui.helios.behavior.exporter.getCapabilities().maxBitmapDimension);
    await setState(page, 'preset', 'custom');
    await setState(page, 'width', limit + 100);
    await setState(page, 'height', 400);
    await expect(button).toBeDisabled();
    await expect(panel.getByText('These dimensions exceed the renderer limit.')).toBeVisible();
    expect(await resolved(page)).toMatchObject({ fitsCapability: false });
    await setState(page, 'width', 400);
    await expect(button).toBeEnabled();
    await expect(status).toHaveText('');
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

  test('views-export-09: a figure that was written is said in the status with its file name, and focus stays on "Export"', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page, { hostSave: true });
    await setState(page, 'baseName', 'hubs');
    const button = panel.getByRole('button', { name: 'Export', exact: true });
    const status = panel.locator('.helios-export-view__status');
    // A polite live region, the one a failure is shown in: not an alert, and nothing that takes the focus.
    expect(await status.evaluate((element) => [element.localName, element.getAttribute('role'), element.getAttribute('aria-live'), element.tabIndex])).toEqual(['p', 'status', null, -1]);
    await expect(status).toHaveText('');
    // Every text the status is given, in order.
    await page.evaluate(() => {
      const status = window.__shell.panel('export').querySelector('.helios-export-view__status');
      window.__status = status;
      window.__said = [];
      new MutationObserver(() => { window.__said.push(status.textContent); }).observe(status, { childList: true, characterData: true, subtree: true });
    });
    const said = () => page.evaluate(() => window.__said);
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Exported hubs.png');
    await expect(status).toBeVisible();
    await expect(button).toBeFocused();
    expect(await page.evaluate(() => window.__saved.map(({ name }) => name))).toEqual(['hubs.png']);
    expect(await said()).toEqual(['Exported hubs.png']);
    // The line stays while the graph draws its frames: it is about the file, not about the scene.
    await page.evaluate(() => { window.__ui.helios.scheduler.requestRender(); });
    await frames(page, 6);
    await expect(status).toHaveText('Exported hubs.png');

    // The same file again is said again: the status is emptied while the export runs.
    await page.keyboard.press('Enter');
    await expect.poll(said).toEqual(['Exported hubs.png', '', 'Exported hubs.png']);
    await expect(button).toBeFocused();
    // The name is the one of the file: another type, another name. The status is the same element.
    await setState(page, 'format', 'svg');
    await expect(status).toHaveText('');
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Exported hubs.svg');
    expect(await page.evaluate(() => window.__status === window.__shell.panel('export').querySelector('.helios-export-view__status'))).toBe(true);
    // A failure takes its place, and a size the renderer cannot produce after it.
    await page.evaluate(() => { window.__ui.helios.exportFigureBlob = async () => { throw new Error('The renderer was lost.'); }; });
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('The renderer was lost.');
    await expect(button).toBeFocused();
    watch.assertClean();
  });

  test('views-export-04: a host save hook receives the figure; no download is started', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page, { hostSave: true });
    let downloads = 0;
    page.on('download', () => { downloads += 1; });
    await setState(page, 'baseName', 'hubs');
    await panel.getByRole('button', { name: 'Export', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__saved.length)).toBe(1);
    expect(await page.evaluate(() => window.__saved.map(({ name, purpose, type, size }) => ({ name, purpose, type, big: size > 100 })))).toEqual([
      { name: 'hubs.png', purpose: 'figure', type: 'image/png', big: true },
    ]);
    await page.waitForTimeout(200);
    expect(downloads).toBe(0);
    watch.assertClean();
  });

  test('views-export-05: "Download network" gives a .bxnet file that opens again with the same counts', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page, { open: { tab: 'network' } });
    await expect(selectedTab(panel)).toHaveText('Network');
    await expect(panel.getByText('bxnet: binary, smallest, keeps every attribute')).toBeVisible();
    // Each format has its line.
    const select = panel.getByRole('combobox', { name: 'Network format' });
    await expect(select.locator('option')).toHaveText(['bxnet', 'zxnet', 'xnet', 'gml', 'gt']);
    // A format of other tools has a warning mark beside the select; a format that keeps everything has none.
    const mark = panel.getByRole('img', { name: /formats of other tools/ });
    await expect(mark).toBeHidden();
    await select.selectOption('gml');
    await expect(panel.getByText('gml: text, read by most network tools')).toBeVisible();
    await expect(mark).toBeVisible();
    await select.selectOption('bxnet');
    await expect(mark).toBeHidden();
    // The file of a complete format is the snapshot of the storage: it carries the state of the view.
    await page.evaluate(() => {
      const { helios } = window.__ui;
      const snapshot = helios.storage.saveNetworkSnapshot.bind(helios.storage);
      window.__snapshots = [];
      helios.storage.saveNetworkSnapshot = (format, options) => {
        window.__snapshots.push({ format, options: JSON.parse(JSON.stringify(options)) });
        return snapshot(format, options);
      };
    });
    const counts = await page.evaluate(() => [window.__ui.helios.network.nodeCount, window.__ui.helios.network.edgeCount]);
    const button = panel.getByRole('button', { name: 'Download network' });
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    expect(download.suggestedFilename()).toMatch(/^.+\.bxnet$/);
    expect(await page.evaluate(() => window.__snapshots)).toEqual([{
      format: 'bxnet',
      options: { output: 'blob', includeVisualization: true, includeCurrentPositions: true, fullVisualizationState: true, layoutRuntime: { preferDelegate: true }, storage: { includeJournal: false } },
    }]);
    const path = await download.path();
    const { readFile } = await import('node:fs/promises');
    const bytes = [...await readFile(path)];
    expect(await page.evaluate(async (bytes) => {
      const { helios } = window.__ui;
      await helios.loadNetwork(new Blob([new Uint8Array(bytes)]), { format: 'bxnet' });
      return [helios.network.nodeCount, helios.network.edgeCount];
    }, bytes)).toEqual(counts);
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

  test('views-export-06: closing the panel with "Show crop on graph" on removes the frame from the canvas', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page);
    const frame = page.locator('.helios-export-view__frame');
    await expect(frame).toHaveCount(0);
    await panel.getByText('Resolution & framing').click();
    await panel.getByRole('switch', { name: 'Show crop on graph' }).click();
    await expect(frame).toHaveCount(1);
    // The frame is the crop of the figure on the canvas.
    await setState(page, 'preset', '1080p');
    await frames(page, 3);
    const rect = await page.evaluate(() => window.__ui.helios.behavior.exporter.getResolvedOptions().previewRect);
    const box = await frame.evaluate((element) => ({ width: element.offsetWidth, height: element.offsetHeight, inOverlay: element.parentElement === window.__ui.helios.layers.overlay }));
    expect(box.inOverlay).toBe(true);
    expect(Math.abs(box.width - rect.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.height - rect.height)).toBeLessThanOrEqual(1);
    await page.evaluate(() => window.__shell.close('export'));
    await expect(frame).toHaveCount(0);
    expect(await page.evaluate(() => window.__ui.helios.states.get('behaviors.exporter.showFrame'))).toBe(false);
    watch.assertClean();
  });

  test('views-export-07: the figure options survive a save and reload', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page);
    await panel.getByRole('radio', { name: 'SVG' }).click();
    await setState(page, 'baseName', 'saved figure');
    await setState(page, 'supersampling', 2);
    await setState(page, 'includeLabels', true);
    const snapshot = await page.evaluate(() => JSON.parse(JSON.stringify(window.__ui.helios.states.snapshot())));
    await page.evaluate(() => {
      for (const option of ['format', 'baseName', 'supersampling', 'includeLabels']) window.__ui.helios.states.reset(`behaviors.exporter.${option}`, { source: 'ui' });
    });
    await expect(panel.getByRole('radio', { name: 'PNG' })).toBeChecked();
    await page.evaluate((snapshot) => window.__ui.helios.states.restore(snapshot), snapshot);
    await expect(panel.getByRole('radio', { name: 'SVG' })).toBeChecked();
    await expect(panel.getByRole('textbox', { name: 'File name' })).toHaveValue('saved figure');
    await expect(panel.getByRole('combobox', { name: 'SVG content' })).toBeVisible();
    expect(await page.evaluate(() => {
      const { config } = window.__ui.helios.behavior.exporter;
      return [config.format, config.baseName, config.supersampling, config.includeLabels];
    })).toEqual(['svg', 'saved figure', 2, true]);
    watch.assertClean();
  });

  test('the rail\'s "Save network" (command network.save) opens the Network tab', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page);
    await page.evaluate(() => window.__shell.close('export'));
    await expect(panel).toBeHidden();
    await page.evaluate(() => window.__shell.commands.run('network.save'));
    await expect(panel).toBeVisible();
    await expect(selectedTab(panel)).toHaveText('Network');
    watch.assertClean();
  });

  test('the Workspace tab: drawn with documents that export, and downloads "{document name}.zxnet"', async ({ page }) => {
    const watch = watchPage(page);
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(() => window.__ui.create({}));
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.defineHeliosUI();
      lib.registerBuiltinViews();
      window.__saved = [];
      const documents = {
        current: () => ({ id: 'doc-1', name: 'Research topics' }),
        exportFile: async (id) => { window.__exported = id; return new Blob(['zxnet'], { type: 'application/octet-stream' }); },
      };
      const scope = document.createElement('helios-scope');
      scope.theme = 'auto';
      scope.helios = helios;
      scope.files = { save: async (blob, name, detail) => { window.__saved.push({ name, purpose: detail.purpose, size: blob.size }); } };
      const view = document.createElement('helios-export-view');
      view.tab = 'workspace';
      scope.append(view);
      document.body.append(scope);
      window.__scope = scope;
      await new Promise((resolve) => setTimeout(resolve, 50));
      const empty = view.textContent.includes('This tab is not available here.');
      scope.documents = documents;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return { empty };
    });
    // Without documents the tab says it cannot be shown; with them it is drawn.
    expect(result.empty).toBe(true);
    const view = page.locator('helios-export-view');
    await expect(view.getByText('Portable document')).toBeVisible();
    await expect(view.getByText('Research topics')).toBeVisible();
    await expect(view.getByText('Network, visual settings and panel arrangement.')).toBeVisible();
    await view.getByRole('button', { name: 'Download workspace' }).click();
    await expect.poll(() => page.evaluate(() => window.__saved.length)).toBe(1);
    expect(await page.evaluate(() => [window.__exported, window.__saved[0]])).toEqual(['doc-1', { name: 'Research topics.zxnet', purpose: 'workspace', size: 5 }]);
    // A host that turns the capability `documents` off: the tab is not drawn.
    await page.evaluate(() => { window.__scope.capabilities = { documents: false }; });
    await expect(view.getByText('This tab is not available here.')).toBeVisible();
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

  test('the preview follows the graph: a frame asks for one, a press on the graph holds them, and an idle graph asks for none', async ({ page }) => {
    const watch = watchPage(page);
    await openExport(page);
    await expect.poll(() => previewSize(page)).not.toBeNull();
    // The engine's own frame after a preview is not a change: an idle graph asks for no more previews.
    await page.waitForTimeout(1500);
    const idle = await page.evaluate(() => window.__previews.length);
    await page.waitForTimeout(2500);
    expect(await page.evaluate(() => window.__previews.length)).toBe(idle);
    // A frame drawn for another reason asks for one preview, within a second of the last.
    await page.evaluate(() => { window.__ui.helios.requestRender(); });
    await expect.poll(() => page.evaluate(() => window.__previews.length), { timeout: 3000 }).toBe(idle + 1);
    // A press on the graph holds the previews until it ends, then asks for one.
    await page.waitForTimeout(1200);
    const held = await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.layers.root.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, bubbles: true }));
      helios.requestRender();
      return window.__previews.length;
    });
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => window.__previews.length)).toBe(held);
    await page.evaluate(() => { window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7 })); });
    await expect.poll(() => page.evaluate(() => window.__previews.length), { timeout: 3000 }).toBe(held + 1);
    // Previews and "Export" go through the exporter behavior.
    const routed = await page.evaluate(async () => {
      const exporter = window.__ui.helios.behavior.exporter;
      const calls = [];
      for (const name of ['exportBlob', 'exportPreviewBlob']) {
        const original = exporter[name].bind(exporter);
        exporter[name] = (...args) => { calls.push(name); return original(...args); };
      }
      window.__ui.helios.states.set('behaviors.exporter.includeLegends', false, { source: 'ui' });
      await new Promise((resolve) => setTimeout(resolve, 300));
      await window.__shell.panel('export').viewInstance.exportFigure();
      return calls;
    });
    expect(routed).toEqual(['exportPreviewBlob', 'exportBlob']);
    watch.assertClean();
  });

  test('the SVG warning follows the effects of the graph; the mark takes the focus and an open tooltip shows the new text; Output is named', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page);
    await expect(panel.getByRole('status', { name: 'Output' })).toHaveText(/^\d+×\d+$/);
    await setState(page, 'format', 'svg');
    await setState(page, 'svgMode', 'vector');
    await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.edgeTransparencyMode('alpha');
      helios.shadedEnabled(false);
      helios.densityEnabled(false);
    });
    const warning = panel.getByRole('img', { name: /preserve these effects/ });
    await expect(warning).toBeHidden();
    // An effect turned on through the engine, with no option changed, is named by the mark.
    await page.evaluate(() => { window.__ui.helios.densityEnabled(true); });
    await expect(warning).toBeVisible();
    await expect(warning).toHaveAccessibleName(/density field/);
    await expect(warning).toHaveAttribute('tabindex', '0');
    const tooltip = page.getByRole('tooltip');
    await warning.hover();
    await expect(tooltip).toContainText('density field');
    await page.evaluate(() => { window.__ui.helios.shadedEnabled(true); });
    await expect(warning).toHaveAccessibleName(/node lighting/);
    await expect(tooltip).toContainText('node lighting');
    await page.evaluate(() => {
      window.__ui.helios.densityEnabled(false);
      window.__ui.helios.shadedEnabled(false);
    });
    await expect(warning).toBeHidden();
    await expect(tooltip.filter({ hasText: /node lighting/ })).toBeHidden();
    watch.assertClean();
  });

  test('at 390 pixels no tab scrolls sideways', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openExport(page, { width: 390, height: 844, layout: 'auto', documents: true });
    for (const tab of ['Figure', 'Network', 'Workspace']) {
      await panel.getByRole('tab', { name: tab }).click();
      await expect(selectedTab(panel)).toHaveText(tab);
      if (tab === 'Figure') {
        await panel.getByText('Layers & background').click();
        await panel.getByText('Resolution & framing').click();
      }
      await frames(page);
      const sizes = await page.evaluate(() => {
        const panel = window.__shell.panel('export');
        const scroller = panel.contentElement.scroller ?? panel.contentElement;
        return [scroller.scrollWidth, scroller.clientWidth, panel.bodyElement.scrollWidth, panel.bodyElement.clientWidth, document.documentElement.scrollWidth, innerWidth];
      });
      expect(sizes[0], `${tab}: the content`).toBeLessThanOrEqual(sizes[1] + 1);
      expect(sizes[2], `${tab}: the body`).toBeLessThanOrEqual(sizes[3] + 1);
      expect(sizes[4], `${tab}: the page`).toBeLessThanOrEqual(sizes[5]);
    }
    watch.assertClean();
  });
});
