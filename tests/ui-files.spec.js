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
  test('the engine names its file formats, the file of the shown network, and takes the questions of its host', async ({ page }) => {
    const watch = watchPage(page);
    await create(page, { networkFileDrop: true });
    const facts = await page.evaluate(async () => {
      const { helios } = window.__ui;
      const formats = helios.networkFileFormats();
      const before = helios.networkFile();
      const blob = await helios.saveNetwork('bxnet', { output: 'blob' });
      const nodes = helios.network.nodeCount;
      await helios.loadNetwork(new File([blob], 'Karate Club.bxnet'), { createSession: false });
      const asked = [];
      const first = () => { asked.push('first'); return true; };
      const second = () => { asked.push('second'); return false; };
      const releaseFirst = helios.setHostHooks({ confirmNetworkLoad: first });
      const releaseSecond = helios.setHostHooks({ confirmNetworkLoad: second });
      // The first one is released while the second one is set: the second stays.
      releaseFirst();
      const dropped = await helios._handleNetworkFileDrop(new File([blob], 'dropped.bxnet'));
      releaseSecond();
      // A host that opens network files itself is handed the dropped file: nothing is asked, nothing is loaded.
      const taken = [];
      const releaseAsk = helios.setHostHooks({ confirmNetworkLoad: () => { asked.push('with openNetworkFile'); return true; } });
      const releaseOpen = helios.setHostHooks({ openNetworkFile: (detail) => { taken.push(detail); return 'opened by the host'; } });
      const handed = await helios._handleNetworkFileDrop(new File([blob], 'handed.bxnet'));
      const ignored = await helios._handleNetworkFileDrop(new File(['x'], 'notes.txt'));
      releaseOpen();
      releaseAsk();
      let refused = '';
      try { helios.setHostHooks({ confirmNetworkLoad: 'yes' }); } catch (error) { refused = error.constructor.name; }
      return {
        handed,
        ignored,
        taken: taken.map(({ source, ...rest }) => ({ ...rest, file: source instanceof File ? source.name : null })),
        fileAfterHanded: helios.networkFile().name,
        leftOpen: helios._openNetworkFileFromUi ?? null,
        ids: formats.map((format) => format.id),
        extensions: formats.map((format) => format.extensions.join(' ')),
        frozen: Object.isFrozen(formats) && formats.every((format) => Object.isFrozen(format) && typeof format.description === 'string' && format.description.length > 0),
        named: ['a.BXNET', 'b.gt.zst', 'c.gt', 'd.csv', ''].map((name) => helios.networkFileFormat(name)),
        before,
        after: helios.networkFile(),
        sameNodes: helios.network.nodeCount === nodes,
        asked,
        dropped: dropped === null,
        // After both were released nothing asks.
        left: helios._confirmNetworkLoadFromUi ?? null,
        refused,
      };
    });
    expect(facts.ids).toEqual(['bxnet', 'zxnet', 'xnet', 'gml', 'gt']);
    expect(facts.extensions).toEqual(['.bxnet', '.zxnet', '.xnet', '.gml', '.gt .gt.zst']);
    expect(facts.frozen).toBe(true);
    expect(facts.named).toEqual(['bxnet', 'gt', 'gt', null, null]);
    expect(facts.before).toEqual({ name: null, baseName: null, format: null });
    expect(facts.after).toEqual({ name: 'Karate Club.bxnet', baseName: 'Karate Club', format: 'bxnet' });
    expect(facts.sameNodes).toBe(true);
    expect(facts.asked).toEqual(['second']);
    expect(facts.handed).toBe('opened by the host');
    expect(facts.ignored).toBeNull();
    expect(facts.taken).toEqual([{ sourceName: 'handed.bxnet', format: 'bxnet', trigger: 'drop', file: 'handed.bxnet' }]);
    expect(facts.fileAfterHanded).toBe('Karate Club.bxnet');
    expect(facts.leftOpen).toBeNull();
    expect(facts.dropped).toBe(true);
    expect(facts.left).toBeNull();
    expect(facts.refused).toBe('TypeError');
    watch.assertClean();
  });

  test('without hooks the interface asks the browser for a file and downloads what it saves', async ({ page }) => {
    const watch = watchPage(page);
    await create(page, { ui: { preset: 'studio' } });
    expect(await page.evaluate(() => [window.__ui.helios.ui.files.hostOpens, window.__ui.helios.ui.files.hostSaves])).toEqual([false, false]);

    const chooser = page.waitForEvent('filechooser');
    await page.evaluate(() => { window.__opened = window.__ui.helios.ui.files.open({ accept: '.csv,.tsv', purpose: 'table' }).then((file) => (file ? [file.name, file.size] : null)); });
    const asked = await chooser;
    expect(await asked.element().getAttribute('accept')).toBe('.csv,.tsv');
    await asked.setFiles({ name: 'nodes.csv', mimeType: 'text/csv', buffer: Buffer.from('id,name\n1,a\n') });
    expect(await page.evaluate(() => window.__opened)).toEqual(['nodes.csv', 12]);

    // A request that a newer one replaces gives nothing.
    const second = page.waitForEvent('filechooser');
    await page.evaluate(() => {
      const files = window.__ui.helios.ui.files;
      window.__first = files.open({ accept: '.csv' });
      window.__second = files.open({ accept: '.tsv' }).then((file) => file?.name ?? null);
    });
    // Two choosers were asked for; the one that counts is the second.
    expect(await page.evaluate(() => window.__first)).toBeNull();
    await second;

    const download = page.waitForEvent('download');
    await page.evaluate(() => window.__ui.helios.ui.files.save(new Blob(['a,b\n1,2\n'], { type: 'text/csv' }), '  degrees.csv ', { purpose: 'table' }));
    expect((await download).suggestedFilename()).toBe('degrees.csv');
    expect(await page.evaluate(() => window.__ui.helios.ui.files.save('text', 'x.txt').then(() => 'saved', (error) => error.constructor.name))).toBe('TypeError');
    watch.assertClean();
  });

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

  test('a scope gives its panels the hooks of the host, and a scope with an instance and no hooks the browser', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.defineHeliosUI();
      const saved = [];
      const make = (props) => {
        const scope = Object.assign(document.createElement('helios-scope'), props);
        const inside = document.createElement('helios-button');
        scope.append(inside);
        document.body.append(scope);
        return inside;
      };
      const hosted = make({ helios, files: { save: (blob, name) => { saved.push(name); } } });
      const plain = make({ helios });
      const bare = make({});
      await Promise.all([hosted.updateComplete, plain.updateComplete, bare.updateComplete]);
      await hosted.context('files').save(new Blob(['x']), 'a.txt');
      return {
        hosted: [hosted.context('files') instanceof lib.FileService, hosted.context('files').hostSaves, hosted.context('files').hostOpens],
        plain: [plain.context('files') instanceof lib.FileService, plain.context('files').hostSaves],
        bare: bare.context('files') ?? null,
        saved,
        accept: lib.acceptOf(helios.networkFileFormats()),
        names: [lib.fileBaseName('  my/net:work?  '), lib.fileBaseName(''), lib.fileBaseName('..hidden', 'x')],
      };
    });
    expect(result.hosted).toEqual([true, true, false]);
    expect(result.plain).toEqual([true, false]);
    expect(result.bare).toBeNull();
    expect(result.saved).toEqual(['a.txt']);
    expect(result.accept).toBe('.bxnet,.zxnet,.xnet,.gml,.gt,.gt.zst');
    expect(result.names).toEqual(['my net work', 'network', 'hidden']);
    watch.assertClean();
  });
});
