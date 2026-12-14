// Open checks of docs/ui/spec/01_architecture.md that run in a browser.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { resetByMark, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance of the engine fixture, with the options of the engine.
async function engine(page, { mode = '2d', width = 1100, height = 700, options = {} } = {}) {
  await page.goto(`/tests/fixtures/ui-engine.html?renderer=webgl&mode=${mode}`);
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([options, width, height]) => window.__ui.create(options, { width, height }), [options, width, height]);
}

// The interface over the instance: `window.__shell`.
async function shell(page, options = {}) {
  await page.evaluate(async (options) => {
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({ helios, shortcuts: false, ...options });
    await window.__shell.ready;
  }, options);
  await frames(page);
}

const distBuilt = (name) => {
  try {
    readFileSync(fileURLToPath(new URL(`../dist/${name}`, import.meta.url)), { flag: 'r' }).subarray(0, 1);
    return true;
  } catch {
    return false;
  }
};

test.describe('architecture: definition, packaging and lifetime', () => {
  test.describe.configure({ timeout: 90000 });

  test('core-define-02: two copies of the bundle on one page both define their elements, and a workspace of each renders', async ({ page }) => {
    test.skip(!distBuilt('helios-web-ui.es.js'), 'dist/ is not built: run npm run build');
    const watch = watchPage(page);
    // A second copy of the package, at another path. The interface is two files (the entry, and the part the
    // engine shares with it), and a copy has both: a query on the entry alone would share the second file.
    // Each file is what the dev server gives for it under dist/ (with the package's imports resolved), and the
    // imports it makes of its own files stay inside the copy.
    await page.route('**/dist-second/**', async (route) => {
      const response = await route.fetch({ url: route.request().url().replace('/dist-second/', '/dist/') });
      const body = (await response.text()).replaceAll('/dist/helios-web', '/dist-second/helios-web');
      await route.fulfill({ response, body });
    });
    await page.goto('/tests/fixtures/blank.html');
    const result = await page.evaluate(async () => {
      // Two paths with the same files: the page holds two copies of every class of the library.
      const first = await import('/dist/helios-web-ui.es.js');
      const second = await import('/dist-second/helios-web-ui.es.js');
      const out = { distinct: first.HeliosUI !== second.HeliosUI && first.HeliosPanel !== second.HeliosPanel };
      const tagsA = first.defineHeliosUI();
      const tagsB = second.defineHeliosUI();
      out.tags = [tagsA.length > 20, tagsA.length === tagsB.length, tagsA.includes('helios-panel'), tagsB.includes('helios-panel-2')];
      out.suffixed = tagsB.every((tag) => /-2$/.test(tag));
      out.registered = [customElements.get('helios-panel') === first.HeliosPanel, customElements.get('helios-panel-2') === second.HeliosPanel];
      const mount = async (lib, left) => {
        const host = document.createElement('div');
        Object.assign(host.style, { position: 'absolute', left: `${left}px`, top: '0', inlineSize: '900px', blockSize: '520px' });
        document.body.append(host);
        const ui = new lib.HeliosUI({ preset: 'panels', container: host, layout: 'desktop', shortcuts: false });
        await ui.ready;
        ui.createPanel({ id: 'lab.notes', title: 'Notes', content: Object.assign(document.createElement('p'), { textContent: 'Hello' }) });
        ui.open('lab.notes');
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const panel = ui.panel('lab.notes');
        const box = panel?.getBoundingClientRect();
        return {
          workspace: ui.element.localName,
          upgraded: ui.element instanceof lib.HeliosWorkspace,
          panel: panel ? [panel.localName, panel instanceof lib.HeliosPanel, box.width > 0 && box.height > 0, panel.textContent.includes('Hello')] : null,
        };
      };
      out.first = await mount(first, 0);
      out.second = await mount(second, 950);
      return out;
    });
    expect(result).toEqual({
      distinct: true,
      tags: [true, true, true, true],
      suffixed: true,
      registered: [true, true],
      first: { workspace: 'helios-workspace', upgraded: true, panel: ['helios-panel', true, true, true] },
      second: { workspace: 'helios-workspace-2', upgraded: true, panel: ['helios-panel-2', true, true, true] },
    });
    // The one warning about the second copy, and no error.
    expect(watch.warnings.filter((text) => text.includes('second copy of the library'))).toHaveLength(1);
    watch.assertClean();
  });

  test('core-life-02: after ui.destroy() no listener the interface added is left on window or document', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    // Count the listeners of window and document from here on: added, removed, or ended by their signal.
    await page.evaluate(() => {
      const live = new Map();
      const keyOf = (target, type, listener, options) => {
        const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
        return { target, type, listener, capture };
      };
      const find = (entry) => [...live.keys()].find((key) => key.target === entry.target && key.type === entry.type && key.listener === entry.listener && key.capture === entry.capture);
      for (const [name, target] of [['window', window], ['document', document]]) {
        const add = target.addEventListener;
        const remove = target.removeEventListener;
        target.addEventListener = function addEventListener(type, listener, options) {
          add.call(this, type, listener, options);
          if (!listener || options?.signal?.aborted) return;
          const entry = keyOf(name, type, listener, options);
          if (find(entry)) return;
          live.set(entry, new Error().stack.split('\n').slice(2, 6).join(' | '));
          options?.signal?.addEventListener('abort', () => { const key = find(entry); if (key) live.delete(key); }, { once: true });
        };
        target.removeEventListener = function removeEventListener(type, listener, options) {
          remove.call(this, type, listener, options);
          const key = find(keyOf(name, type, listener, options));
          if (key) live.delete(key);
        };
      }
      window.__listeners = live;
    });
    await shell(page, { preset: 'studio', layout: 'desktop' });
    const during = await page.evaluate(async () => {
      const ui = window.__shell;
      // Open what adds listeners: panels, a window, a menu of the canvas toolbar, the tooltips.
      ui.open('scene');
      ui.open('mapping', { pin: true });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return window.__listeners.size;
    });
    // The interface listens to the page while it lives.
    expect(during).toBeGreaterThan(0);
    await page.getByRole('button', { name: /^Dimension: / }).first().click();
    await expect(page.getByRole('menuitemradio', { name: '3D', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    const left = await page.evaluate(async () => {
      window.__shell.destroy();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return [...window.__listeners].map(([key, stack]) => `${key.target} ${key.type}${key.capture ? ' (capture)' : ''}: ${stack}`)
        .filter((line) => line.includes('/src/ui/'));
    });
    expect(left).toEqual([]);
    watch.assertClean();
  });

  test('core-layout-04: InterfaceBehavior reports the same mode as the workspace attribute', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page, { width: 1300, height: 800 });
    await shell(page, { preset: 'panels' });
    // The behavior's `fullscreen` is the workspace's `phone`, its `desktop` and `compact` are `desktop` (12.2, rule 2).
    const read = (width, height) => page.evaluate(async ([width, height]) => {
      const canvas = document.getElementById('canvas');
      canvas.style.inlineSize = `${width}px`;
      canvas.style.blockSize = `${height}px`;
      for (let index = 0; index < 4; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      const ui = window.__shell;
      const mode = ui.interfaceBehavior.mode();
      return { size: `${width}x${height}`, layout: ui.element.getAttribute('data-layout'), behavior: mode === 'fullscreen' ? 'phone' : 'desktop' };
    }, [width, height]);
    const seen = [];
    for (const [width, height] of [[1300, 800], [700, 700], [1300, 800], [760, 700], [900, 480], [1100, 480]]) seen.push(await read(width, height));
    expect(seen.map(({ size, behavior }) => ({ size, layout: behavior }))).toEqual(seen.map(({ size, layout }) => ({ size, layout })));
    watch.assertClean();
  });

  test('core-settings-07, controls-modeswitch-05: the 2D/3D button of the canvas toolbar moves the thumb and the mark of the Dimension switch in the Scene view', async ({ page }) => {
    const watch = watchPage(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await engine(page, { width: 1300, height: 800 });
    await shell(page, { preset: 'studio', layout: 'desktop' });
    await page.evaluate(async () => {
      window.__shell.open('scene');
      await window.__shell.panel('scene').updateComplete;
    });
    await frames(page);
    const panel = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Scene & effects' }) });
    const dimension = panel.getByRole('switch', { name: /^Dimension/ });
    await expect(dimension).toHaveCount(1);
    // Where the thumb lies in the switch, and the mark of its row.
    const shown = () => dimension.evaluate((control) => {
      const thumb = control.querySelector('.helios-mode-switch__thumb').getBoundingClientRect();
      const box = control.getBoundingClientRect();
      const mark = control.closest('.helios-setting-row')?.querySelector('.helios-setting-mark') ?? null;
      return {
        checked: control.getAttribute('aria-checked'),
        thumb: thumb.left - box.left < box.width / 4 ? 'start' : 'end',
        mark: mark && getComputedStyle(mark).visibility === 'visible' ? mark.getAttribute('data-state') : 'hidden',
      };
    });
    const toolbar = page.locator('helios-canvas-toolbar');
    const choose = async (from, to) => {
      await toolbar.getByRole('button', { name: `Dimension: ${from}`, exact: true }).click();
      await page.getByRole('menuitemradio', { name: to, exact: true }).click();
      await expect(toolbar.getByRole('button', { name: `Dimension: ${to}`, exact: true })).toBeVisible();
      await expect.poll(() => page.evaluate(() => window.__ui.helios.mode())).toBe(to.toLowerCase());
    };
    expect(await shown()).toEqual({ checked: 'false', thumb: 'start', mark: 'hidden' });
    await choose('2D', '3D');
    await expect.poll(shown).toEqual({ checked: 'true', thumb: 'end', mark: 'changed' });
    // A dimension that was chosen and taken back is still a choice: the mark stays until it is reset, as the
    // engine counts an override (the mockup compared the value with the default, and hid the mark here).
    await choose('3D', '2D');
    await expect.poll(shown).toEqual({ checked: 'false', thumb: 'start', mark: 'changed' });
    const mark = panel.locator('.helios-setting-row', { has: page.getByRole('switch', { name: /^Dimension/ }) }).locator('.helios-setting-mark');
    await resetByMark(mark);
    await expect.poll(shown).toEqual({ checked: 'false', thumb: 'start', mark: 'hidden' });
    expect(await page.evaluate(() => [window.__ui.helios.mode(), window.__ui.helios.states.status('scene.dimension').state])).toEqual(['2d', 'default']);
    // From 3D the mark returns to the default the way a choice is made: the toolbar follows, and the mark hides.
    await choose('2D', '3D');
    await expect.poll(shown).toEqual({ checked: 'true', thumb: 'end', mark: 'changed' });
    await resetByMark(mark);
    await expect(toolbar.getByRole('button', { name: 'Dimension: 2D', exact: true })).toBeVisible();
    await expect.poll(shown).toEqual({ checked: 'false', thumb: 'start', mark: 'hidden' });
    expect(await page.evaluate(() => [window.__ui.helios.mode(), window.__ui.helios.states.status('scene.dimension').state])).toEqual(['2d', 'default']);
    watch.assertClean();
  });

  // The two examples of the mockup's extension guide (heliosweb-dev, concepts/workspace/studio/extensions.md), as a
  // contributor copies them, with only the import path changed to the library's entry ('helios-web/ui', served here
  // as /src/ui/index.js).
  test('core-registry-03: the two examples of the extension guide run with only the import path changed', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page, { width: 1300, height: 800 });
    await shell(page, { preset: 'studio', layout: 'desktop' });
    const panelExample = [
      "import { registerPanel } from '/src/ui/index.js';",
      '',
      'registerPanel({',
      "  id: 'network-counts',",
      "  name: 'Network counts',",
      "  shortName: 'Counts',",
      "  group: 'Data',",
      '  render({ body, helios, signal }) {',
      "    const counts = document.createElement('output');",
      '    const network = helios.network;',
      '    const update = () => {',
      "      counts.textContent = network.nodeCount + ' nodes · ' + network.edgeCount + ' edges';",
      '    };',
      '    update();',
      '    body.append(counts);',
      "    network.on('topology:changed', update, { signal });",
      '  },',
      '});',
    ].join('\n');
    const methodExample = [
      "import { registerAnalysisMethod } from '/src/ui/index.js';",
      "import { distribution, renderDistribution } from '/src/ui/index.js';",
      '',
      'registerAnalysisMethod({',
      "  id: 'degree-power',",
      "  label: 'Degree to a power',",
      "  group: 'Metrics',",
      '  parameters: [',
      "    { key: 'power', label: 'Exponent', type: 'number', initial: 2, min: 1, max: 4, step: 1 },",
      "    { key: 'output', label: 'Output attribute', type: 'text', initial: 'degree_power' },",
      '  ],',
      '  run(network, { power, output }) {',
      '    const { values } = network.measureDegree();',
      '    for (let i = 0; i < values.length; i++) values[i] **= power;',
      "    if (output) network.nodeAttribute(output, values, { type: 'float' });",
      '    return distribution(values);',
      '  },',
      '  renderResult: renderDistribution,',
      '});',
    ].join('\n');
    const origin = new URL(page.url()).origin;
    const served = { [`${origin}/tests/fixtures/contributed-method.js`]: methodExample, [`${origin}/tests/fixtures/contributed-panel.js`]: panelExample };
    for (const [url, body] of Object.entries(served)) await page.route(url, (route) => route.fulfill({ contentType: 'text/javascript', body }));

    // The analysis method: offered by the Analyze view, it runs and writes its attribute.
    await page.evaluate((url) => import(url), `${origin}/tests/fixtures/contributed-method.js`);
    await page.evaluate(async () => {
      window.__shell.open('analyze');
      await window.__shell.panel('analyze').updateComplete;
    });
    const analyze = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Analyze', exact: true }) });
    await analyze.getByRole('combobox', { name: 'Method', exact: true }).selectOption({ label: 'Degree to a power' });
    await analyze.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.network.getNodeAttributeNames().includes('degree_power'))).toBe(true);
    // On the ring every node has degree 2: the attribute holds 4 for each.
    expect(await page.evaluate(() => {
      const network = window.__ui.helios.network;
      return network.withBufferAccess(() => {
        const view = network.getNodeAttributeBuffer('degree_power').view;
        return [...new Set(Array.from(network.nodeIndices, (id) => view[id]))];
      }, { nodeIndices: true });
    })).toEqual([4]);
    await expect(analyze.locator('.helios-analyze-view__result')).not.toBeEmpty();

    // The panel: it gets a button in the rail, and shows the counts of the network.
    await page.evaluate((url) => import(url), `${origin}/tests/fixtures/contributed-panel.js`);
    const rail = page.locator('helios-navigation-rail');
    await rail.getByRole('button', { name: /Network counts|Counts/ }).click();
    const counts = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Network counts', exact: true }) }).locator('output');
    await expect(counts).toHaveText('12 nodes · 12 edges');
    await page.evaluate(() => { window.__ui.helios.network.addNodes(2); });
    await expect(counts).toHaveText('14 nodes · 12 edges');
    watch.assertClean();
  });

  test('core-package-02: new Helios(..., { ui: false }) asks for no interface, and a preset asks for it', async ({ page }) => {
    const watch = watchPage(page);
    const requested = [];
    page.on('request', (request) => requested.push(new URL(request.url()).pathname));
    await page.goto('/tests/fixtures/ui-checks-engine-only.html');
    await page.waitForFunction(() => window.__engine?.ready === true);
    await page.evaluate(async () => {
      await window.__engine.create({ ui: false });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    // The interface is what src/Helios.js loads with import('./ui/index.js'): that entry, the workspace and the views.
    // The canvas toolbar and the core of the library under it are static imports of the engine: they are its own
    // toolbar (dist/helios-web-ui-base.es.js in the package). The page imports the engine class, not the package
    // entry: what a bundler makes of the entry is checked in tests/ui-checks-01.test.js.
    const chunk = (path) => path === '/src/ui/index.js' || path.startsWith('/src/ui/workspace/') || /^\/src\/ui\/views\/Helios\w+View\.js$/.test(path);
    expect(requested.some((path) => path === '/src/Helios.js')).toBe(true);
    expect(requested.some((path) => path === '/src/ui/quickControls.js')).toBe(true);
    expect(requested.filter(chunk)).toEqual([]);
    // With a preset the same page asks for it: the check above can fail.
    await page.evaluate(async () => {
      await window.__engine.create({ ui: { preset: 'panels' } });
      window.__engine.helios.destroy();
      window.__engine.helios = null;
    });
    expect(requested.filter(chunk)).toContain('/src/ui/index.js');
    watch.assertClean();
  });

  test('core-package-04: the UMD build exposes HeliosWeb.HeliosUI', async ({ page }) => {
    test.skip(!distBuilt('helios-web.umd.cjs'), 'dist/ is not built: run npm run build');
    const watch = watchPage(page);
    await page.goto('/tests/fixtures/blank.html');
    // The UMD file takes helios-network from the global HeliosNetwork, as a page that loads its UMD file first.
    await page.evaluate(async () => {
      window.HeliosNetwork = await import('/node_modules/helios-network/dist/helios-network.js');
    });
    await page.addScriptTag({ path: fileURLToPath(new URL('../dist/helios-web.umd.cjs', import.meta.url)) });
    const result = await page.evaluate(() => ({
      global: typeof window.HeliosWeb,
      ui: typeof window.HeliosWeb?.HeliosUI,
      engine: typeof window.HeliosWeb?.Helios,
    }));
    expect(result).toEqual({ global: 'object', ui: 'function', engine: 'function' });
    watch.assertClean();
  });
});
