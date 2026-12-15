// Files and the host: the engine's public file facts and host hooks, the file service of an interface, and the
// commands that open and save a network. docs/ui/spec/13_shell_and_documents.md, sections 8 and 9;
// docs/ui/spec/17_phases_and_tasks.md, core change C2.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A page with an instance. `ui` is the engine's `ui` option; a host interface is made by the test itself.
async function create(page, options = {}, size = { width: 1100, height: 700 }) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([options, size]) => window.__ui.create(options, size), [options, size]);
}

// Counts the file inputs and the download links the page creates from now on, attached or not.
const watchElements = (page) => page.evaluate(() => {
  window.__made = { inputs: 0, links: 0 };
  const create = Document.prototype.createElement;
  Document.prototype.createElement = function createElement(name, ...rest) {
    const element = create.call(this, name, ...rest);
    const tag = String(name).toLowerCase();
    if (tag === 'input') {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'type');
      Object.defineProperty(element, 'type', {
        configurable: true,
        get() { return set.get.call(this); },
        set(value) { if (value === 'file') window.__made.inputs += 1; set.set.call(this, value); },
      });
    }
    if (tag === 'a') {
      const set = Object.getOwnPropertyDescriptor(HTMLAnchorElement.prototype, 'download');
      Object.defineProperty(element, 'download', {
        configurable: true,
        get() { return set.get.call(this); },
        set(value) { window.__made.links += 1; set.set.call(this, value); },
      });
    }
    return element;
  };
});

test.describe('files and the host', () => {

  test('shell-files-03: with the hooks of a host no file input and no download link is created', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    await watchElements(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const calls = [];
      const blob = await helios.saveNetwork('bxnet', { output: 'blob' });
      const nodes = helios.network.nodeCount;
      const ui = new lib.HeliosUI({
        helios,
        preset: 'studio',
        files: {
          open: async (request) => { calls.push(['open', request.accept, request.purpose]); return new File([blob], 'Saved Network.bxnet'); },
          save: async (file, name, detail) => { calls.push(['save', file.size, name, detail.purpose]); },
        },
      });
      await ui.ready;
      window.__host = ui;
      const service = ui.files;
      await service.save(new Blob(['abc']), 'figure.png', { purpose: 'figure' });
      await ui.commands.run('network.open');
      return {
        host: [service.hostOpens, service.hostSaves],
        calls,
        nodes: helios.network.nodeCount === nodes,
        file: helios.networkFile(),
        data: [ui.isOpen('data'), ui.panel('data')?.tab ?? null],
        made: window.__made,
      };
    });
    expect(result.host).toEqual([true, true]);
    expect(result.calls).toEqual([
      ['save', 3, 'figure.png', 'figure'],
      ['open', '.bxnet,.zxnet,.xnet,.gml,.gt,.gt.zst', 'network'],
    ]);
    expect(result.nodes).toBe(true);
    expect(result.file).toEqual({ name: 'Saved Network.bxnet', baseName: 'Saved Network', format: 'bxnet' });
    // The table of the nodes is shown, and a notice names the file.
    expect(result.data).toEqual([true, 'nodes']);
    await expect(page.locator('helios-notice')).toContainText('Opened Saved Network.bxnet');
    expect(result.made).toEqual({ inputs: 0, links: 0 });
    watch.assertClean();
  });

  test('"Open network" is in the rail and has a shortcut; a file that is no network is refused with its name; no file changes nothing', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      let next = null;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', files: { open: async () => next } });
      await ui.ready;
      window.__host = ui;
      const nodes = helios.network.nodeCount;
      const open = ui.commands.get('network.open');
      const none = await ui.commands.run('network.open').then(() => 'done', (error) => error.message);
      next = new File(['id,name'], 'table.csv');
      const wrong = await ui.commands.run('network.open').then(() => 'done', (error) => error.message);
      const said = document.querySelector('helios-notice')?.text ?? null;
      return {
        said,
        label: open.label,
        shortcut: open.shortcut,
        enabled: ui.commands.enabled('network.open'),
        none,
        wrong,
        nodes: helios.network.nodeCount === nodes,
        withoutFiles: (() => { ui.capabilities.set('files', false); return ui.commands.enabled('network.open'); })(),
      };
    });
    expect(result.label).toBe('Open network');
    expect(result.shortcut).toBe('Mod+O');
    expect(result.enabled).toBe(true);
    expect(result.none).toBe('done');
    expect(result.wrong).toBe('done');
    expect(result.said).toBe('“table.csv” is not a network file Helios can read.');
    expect(result.nodes).toBe(true);
    expect(result.withoutFiles).toBe(false);
    await frames(page);
    // Without the capability the rail has neither action.
    await expect(page.locator('helios-navigation-rail').getByRole('button', { name: 'Open network' })).toHaveCount(0);
    await page.evaluate(() => { window.__host.capabilities.set('files', true); });
    await frames(page);
    await expect(page.locator('helios-navigation-rail').getByRole('button', { name: 'Open network' })).toBeVisible();
    watch.assertClean();
  });
});
