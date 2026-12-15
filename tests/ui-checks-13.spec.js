// Open checks of docs/ui/spec/13_shell_and_documents.md: the shell (HeliosUI, the workspace, start-up) and the
// documents (examples, a network file opened into a document, the portable file and the files of the mockup).
// A real Helios instance through the engine fixture; documents in a `MemoryCatalog` unless a test says otherwise.
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const SIZE = 'behaviors.appearance.nodeSizeScale';
const STUDIO_FIXTURE = new URL('./fixtures/ui-checks-studio.helios-workspace', import.meta.url);
// A serializeState() of the 0.12 app (see tests/ui-compat-state.test.js for what it holds).
const STATE_012 = JSON.parse(readFileSync(new URL('./fixtures/ui-state-0.12.json', import.meta.url), 'utf8'));

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A database of the test's own, so that runs in parallel do not share sessions.
function storageNames(testInfo) {
  const tag = `${testInfo.project.name}-${testInfo.testId}-${Date.now().toString(36)}`;
  return { dbName: `helios-ui-checks-13-${tag}`, workspaceId: `checks-13-${tag}` };
}

// The engine fixture with a Helios instance of the given size; `options` are more options of the engine.
async function engine(page, { size = { width: 1100, height: 700 }, options = {} } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([options, size]) => window.__ui.create(options, size), [options, size]);
}

// The studio over the instance, with documents in a MemoryCatalog (drafts off, nothing asked on leaving). The
// interface is `window.__host.ui`.
async function studio(page, { theme = undefined } = {}) {
  await page.evaluate(async (theme) => {
    const { lib, helios } = window.__ui;
    const ui = new lib.HeliosUI({
      helios, preset: 'studio', theme, documents: { catalog: new lib.MemoryCatalog(), drafts: false, confirmLeave: false },
    });
    window.__host = { ui };
    await ui.ready;
  }, theme);
  await frames(page);
}

// The bytes of a Blob the page holds as `window[name]`, read in Node.
async function bytesOf(page, name) {
  const base64 = await page.evaluate(async (name) => {
    const bytes = new Uint8Array(await window[name].arrayBuffer());
    let text = '';
    for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    return btoa(text);
  }, name);
  return Buffer.from(base64, 'base64');
}

// Opens a file through a command of the interface that asks for one (`workspace.open`, `network.open`): the
// browser's chooser is answered with the given file.
async function openThroughCommand(page, command, file) {
  const chooser = page.waitForEvent('filechooser');
  await page.evaluate((command) => { window.__run = window.__host.ui.commands.run(command); }, command);
  await (await chooser).setFiles(file);
  await page.evaluate(() => window.__run);
}

// The open panels of each place of the arrangement.
const places = (page) => page.evaluate(() => {
  const model = window.__host.ui.arrangement;
  return Object.fromEntries(['left', 'right', 'top', 'bottom', 'float'].map((place) => [place, model.keys(place)]));
});

test.describe('ui-checks 13: the shell and the documents', () => {
  test('shell-ui-03: two interfaces over two instances on one page keep separate panels, themes, shortcuts and documents', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 1000 });
    await engine(page, { size: { width: 900, height: 440 } });
    await page.evaluate(async () => {
      const { lib, helios, AttributeType } = window.__ui;
      // A second instance with a path of five nodes, under the first.
      const host = document.createElement('div');
      host.id = 'second';
      host.style.cssText = 'inline-size: 900px; block-size: 440px;';
      document.body.append(host);
      const HeliosNetwork = helios.network.constructor;
      const network = await HeliosNetwork.create({ directed: false, initialNodes: 0 });
      network.defineNodeAttribute('_helios_visuals_position', AttributeType.Float, 3);
      const nodes = network.addNodes(5);
      // Allocate first, view second: the buffer is read only inside the access block.
      network.withBufferAccess(() => {
        const position = network.getNodeAttributeBuffer('_helios_visuals_position').view;
        nodes.forEach((id, index) => { position[id * 3] = index * 20 - 40; position[id * 3 + 1] = 0; position[id * 3 + 2] = 0; });
      });
      network.addEdges(Array.from(nodes).slice(1).map((id, index) => [nodes[index], id]));
      const second = new helios.constructor(network, {
        container: host, renderer: 'webgl', mode: '2d', layout: { type: 'static', options: { bounds: [-100, -100, 100, 100] } },
        ui: false, storage: false, session: false, warnOnUnsavedChanges: false,
      });
      await second.ready;
      const make = (instance, theme) => new lib.HeliosUI({
        helios: instance, preset: 'studio', theme, shortcuts: 'workspace',
        documents: { catalog: new lib.MemoryCatalog(), drafts: false, confirmLeave: false },
      });
      const interfaces = [make(helios, 'light'), make(second, 'dark')];
      window.__two = { interfaces, second };
      await Promise.all(interfaces.map((ui) => ui.ready));
    });
    await frames(page);
    const read = () => page.evaluate(() => {
      const { interfaces } = window.__two;
      return interfaces.map((ui) => ({
        open: ui.arrangement.openKeys(),
        scenePanels: ui.element.querySelectorAll('helios-panel[panel-id="scene"]').length,
        theme: ui.theme,
        attribute: ui.element.getAttribute('data-helios-theme'),
        background: getComputedStyle(ui.element).getPropertyValue('--helios-ui-bg-solid').trim(),
        state: ui.documents.state,
        name: ui.documents.current().name,
        nodes: ui.documents.current().saved?.nodes,
      }));
    });

    let [first, second] = await read();
    expect([first.theme, first.attribute, second.theme, second.attribute]).toEqual(['light', 'light', 'dark', 'dark']);
    expect(first.background).not.toBe(second.background);
    expect([first.nodes, second.nodes]).toEqual([12, 5]);
    expect(await page.evaluate(() => {
      const [a, b] = window.__two.interfaces;
      return [a.documents !== b.documents, a.documents.catalog !== b.documents.catalog, a.registry !== b.registry, a.settings !== b.settings, a.commands !== b.commands];
    })).toEqual([true, true, true, true, true]);

    // Panels: a panel opened in one is open in that one only.
    await page.evaluate(() => { window.__two.interfaces[0].open('scene'); });
    await frames(page);
    [first, second] = await read();
    expect(first.open).toContain('scene');
    expect(second.open).not.toContain('scene');
    expect([first.scenePanels, second.scenePanels]).toEqual([1, 0]);

    // Themes: changing the theme of one leaves the other.
    await page.evaluate(() => { window.__two.interfaces[1].setTheme('light'); window.__two.interfaces[0].setTheme('dark'); });
    await frames(page);
    [first, second] = await read();
    expect([first.theme, first.attribute, second.theme, second.attribute]).toEqual(['dark', 'dark', 'light', 'light']);

    // Documents: an edit of one instance makes its own document dirty; a rename stays in its own catalogue.
    await page.evaluate(async (key) => {
      const [a, b] = window.__two.interfaces;
      a.settings.set(key, 1.8, { source: 'ui' });
      await b.documents.rename('Second workspace');
    }, SIZE);
    await expect.poll(async () => (await read()).map((entry) => [entry.state, entry.name]))
      .toEqual([['dirty', 'Untitled workspace'], ['saved', 'Second workspace']]);
    await page.evaluate((key) => { window.__two.interfaces[1].settings.set(key, 2.4, { source: 'ui' }); }, SIZE);
    await expect.poll(async () => (await read()).map((entry) => entry.state)).toEqual(['dirty', 'dirty']);
    expect(await page.evaluate((key) => [window.__ui.helios.states.get(key), window.__two.second.states.get(key)], SIZE)).toEqual([1.8, 2.4]);

    // Shortcuts: Mod+S pressed in the second workspace saves the second document only, and then in the first.
    await page.locator('#second helios-workspace helios-navigation-rail').getByRole('button').first().focus();
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(async () => (await read()).map((entry) => entry.state)).toEqual(['dirty', 'saved']);
    await page.locator('#canvas helios-workspace helios-navigation-rail').getByRole('button').first().focus();
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(async () => (await read()).map((entry) => entry.state)).toEqual(['saved', 'saved']);
    expect(await page.evaluate(async () => Promise.all(window.__two.interfaces.map(async (ui) => (await ui.documents.list()).map((entry) => entry.name)))))
      .toEqual([['Untitled workspace'], ['Second workspace']]);
    watch.assertClean();
  });

  test('shell-ui-04: after destroy() the counts of elements, listeners and observers are those from before construction', async ({ page }) => {
    // Counts the listeners on window and document, and the observers that observe something, from the first script on.
    await page.addInitScript(() => {
      const listeners = [];
      const watched = (target) => target === window || target === document;
      const captureOf = (options) => (typeof options === 'boolean' ? options : Boolean(options?.capture));
      const add = EventTarget.prototype.addEventListener;
      const remove = EventTarget.prototype.removeEventListener;
      const indexOf = (target, type, listener, capture) => listeners.findIndex((entry) => entry.target === target
        && entry.type === type && entry.listener === listener && entry.capture === capture);
      EventTarget.prototype.addEventListener = function addEventListener(type, listener, options) {
        if (watched(this) && listener && !(typeof options === 'object' && options?.once) && !(options?.signal?.aborted)) {
          const capture = captureOf(options);
          if (indexOf(this, type, listener, capture) < 0) {
            const entry = { target: this, type, listener, capture };
            listeners.push(entry);
            options?.signal?.addEventListener('abort', () => {
              const index = listeners.indexOf(entry);
              if (index >= 0) listeners.splice(index, 1);
            });
          }
        }
        return add.call(this, type, listener, options);
      };
      EventTarget.prototype.removeEventListener = function removeEventListener(type, listener, options) {
        if (watched(this)) {
          const index = indexOf(this, type, listener, captureOf(options));
          if (index >= 0) listeners.splice(index, 1);
        }
        return remove.call(this, type, listener, options);
      };
      const observing = new Map();
      for (const name of ['ResizeObserver', 'MutationObserver', 'IntersectionObserver']) {
        const prototype = window[name]?.prototype;
        if (!prototype) continue;
        const { observe, unobserve, disconnect } = prototype;
        prototype.observe = function (target, ...rest) {
          if (!observing.has(this)) observing.set(this, { name, targets: new Set() });
          observing.get(this).targets.add(target);
          return observe.call(this, target, ...rest);
        };
        if (unobserve) {
          prototype.unobserve = function (target) {
            const record = observing.get(this);
            record?.targets.delete(target);
            if (record && !record.targets.size) observing.delete(this);
            return unobserve.call(this, target);
          };
        }
        prototype.disconnect = function () {
          observing.delete(this);
          return disconnect.call(this);
        };
      }
      window.__leaks = () => {
        const byType = {};
        for (const entry of listeners) {
          const key = `${entry.target === window ? 'window' : 'document'}:${entry.type}`;
          byType[key] = (byType[key] ?? 0) + 1;
        }
        const observers = {};
        for (const { name } of observing.values()) observers[name] = (observers[name] ?? 0) + 1;
        return { elements: document.getElementsByTagName('*').length, listeners: byType, observers };
      };
    });
    const watch = watchPage(page);
    await engine(page);
    await frames(page, 5);
    const before = await page.evaluate(() => window.__leaks());
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { catalog: new lib.MemoryCatalog(), confirmLeave: true } });
      window.__host = { ui };
      await ui.ready;
      for (const id of ['scene', 'mapping', 'data', 'layout']) ui.open(id);
      ui.notify('A notice');
    });
    await frames(page, 6);
    // Something was made: the counts while the interface stands differ from those before it.
    const during = await page.evaluate(() => window.__leaks());
    expect(during.elements).toBeGreaterThan(before.elements);
    await page.locator('helios-navigation-rail').getByRole('button').first().hover();
    await page.evaluate(() => { window.__host.ui.destroy(); });
    await frames(page, 6);
    const after = await page.evaluate(() => window.__leaks());
    expect(after).toEqual(before);
    watch.assertClean();
  });

  test('shell-ui-05: restoreState accepts the state 0.12 saved and opens the same panels in the same docks', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1500, height: 900 });
    await engine(page, { size: { width: 1400, height: 820 } });
    await studio(page);
    const result = await page.evaluate(async (state) => {
      const { ui } = window.__host;
      ui.restoreState(state);
      for (let index = 0; index < 4; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      const model = ui.arrangement;
      const places = Object.fromEntries(['left', 'right', 'top', 'bottom', 'float'].map((place) => [place, model.keys(place)]));
      const shown = (id) => {
        const panel = ui.panel(id);
        return Boolean(panel && panel.isConnected && panel.getClientRects().length);
      };
      return {
        places,
        shown: model.openKeys().filter((key) => !shown(key)),
        collapsed: model.openKeys().filter((key) => model.panel(key).collapsed).sort(),
        theme: ui.theme,
      };
    }, STATE_012);
    // The 0.12 corner docks are the side docks of their side, in the order of dockOrder; the free panel floats;
    // Inspector and Selection are one panel now (tests/ui-compat-state.test.js, docks-compat-01, for the model).
    expect(result.places).toEqual({
      left: ['data', 'scene', 'analyze'],
      right: ['mapping', 'layout', 'legends', 'inspect', 'filters', 'workspace'],
      top: [], bottom: [], float: ['camera'],
    });
    expect(result.shown).toEqual([]);
    expect(result.collapsed).toEqual(['analyze', 'legends', 'workspace']);
    expect(result.theme).toBe('dark');
    watch.assertClean();
  });

  test('shell-ui-06: with isolate: true the page\'s style sheets do not reach the interface and its sheets do not reach the page', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    // A hostile page: its rules aim at what the interface draws, and a page element carries a class of the library.
    await page.addStyleTag({ content: 'button, [role="button"], .helios-panel, .helios-navigation-rail { background: rgb(255, 0, 0) !important; font-family: serif !important; }' });
    await page.evaluate(() => {
      const probe = document.createElement('button');
      probe.id = 'probe';
      probe.className = 'helios-button helios-navigation-rail';
      probe.textContent = 'Page button';
      document.body.append(probe);
      window.__probeBefore = getComputedStyle(probe).cssText || [...getComputedStyle(probe)].map((name) => getComputedStyle(probe).getPropertyValue(name)).join(';');
    });
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', isolate: true });
      window.__host = { ui };
      await ui.ready;
      ui.open('scene');
    });
    await frames(page);
    const result = await page.evaluate(() => {
      const { ui } = window.__host;
      const root = ui.element.getRootNode();
      const rail = root.querySelector?.('helios-navigation-rail') ?? null;
      const button = rail?.querySelector('button') ?? null;
      const probe = document.getElementById('probe');
      return {
        shadow: root instanceof ShadowRoot,
        inDocument: document.querySelectorAll('helios-navigation-rail').length,
        railBackground: rail ? getComputedStyle(rail).backgroundColor : null,
        buttonFont: button ? getComputedStyle(button).fontFamily : null,
        probe: getComputedStyle(probe).cssText || [...getComputedStyle(probe)].map((name) => getComputedStyle(probe).getPropertyValue(name)).join(';'),
      };
    });
    expect(result.shadow).toBe(true);
    expect(result.inDocument).toBe(0);
    expect(result.railBackground).not.toBe('rgb(255, 0, 0)');
    expect(result.buttonFont).not.toContain('serif');
    expect(result.probe).toBe(await page.evaluate(() => window.__probeBefore));
    expect(watch.warnings.filter((text) => text.includes('isolate'))).toEqual([]);
    watch.assertClean();
  });

  test('shell-workspace-05: the canvas that shows the network is an image named "Network view" while the workspace hosts it', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const canvas = page.locator('#canvas canvas.helios-layer-canvas3d');
    const named = () => canvas.evaluate((element) => [element.getAttribute('role'), element.getAttribute('aria-label')]);
    const drawn = () => canvas.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return [element.width, element.height, box.width, box.height, getComputedStyle(element).pointerEvents, element.tabIndex];
    });
    await expect(canvas).toHaveCount(1);
    expect(await named()).toEqual([null, null]);
    const before = await drawn();
    await studio(page);
    expect(await named()).toEqual(['img', 'Network view']);
    await expect(page.getByRole('img', { name: 'Network view', exact: true })).toHaveCount(1);
    // The name is all that changed: the canvas has the size it had, hears the pointer as before, and is no stop.
    expect(await drawn()).toEqual(before);
    // The name is a string of the catalogue: it follows the strings of the workspace, in place.
    await page.evaluate(async () => {
      const workspace = window.__host.ui.element;
      workspace.strings = { 'workspace.canvas': 'Graph' };
      await workspace.updateComplete;
    });
    expect(await named()).toEqual(['img', 'Graph']);
    // The interface leaves: what it wrote on the canvas leaves with it.
    await page.evaluate(() => window.__host.ui.destroy());
    expect(await named()).toEqual([null, null]);

    // A name the host gave the canvas stays, with the interface and after it.
    await canvas.evaluate((element) => element.setAttribute('aria-label', 'Co-authorship network'));
    await studio(page);
    expect(await named()).toEqual(['img', 'Co-authorship network']);
    await page.evaluate(() => window.__host.ui.destroy());
    expect(await named()).toEqual([null, 'Co-authorship network']);
    watch.assertClean();
  });

  test('shell-workspace-01: the workspace fills the overlay layer and the render canvas keeps its size when docks open and close', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1300, height: 900 });
    await engine(page, { size: { width: 1200, height: 760 } });
    await studio(page);
    const measure = () => page.evaluate(() => {
      const { ui } = window.__host;
      const box = (element) => {
        const rect = element.getBoundingClientRect();
        return [rect.left, rect.top, rect.width, rect.height].map((value) => Math.round(value * 10) / 10);
      };
      const canvas = document.querySelector('#canvas canvas');
      return {
        layer: ui.container === window.__ui.helios.layers.layers.get(ui.layerName)?.parentElement || ui.container?.contains(ui.element),
        workspace: box(ui.element),
        container: box(ui.container),
        canvas: { box: box(canvas), width: canvas.width, height: canvas.height },
        open: ui.arrangement.openKeys(),
      };
    });
    const start = await measure();
    expect(start.layer).toBe(true);
    expect(start.workspace).toEqual(start.container);
    expect(start.canvas.box[2]).toBeGreaterThan(1000);

    // Docks open on every side, then close.
    await page.evaluate(() => {
      const { ui } = window.__host;
      ui.open('scene', { place: 'right', pin: true });
      ui.open('mapping', { place: 'left', pin: true });
      ui.open('data', { place: 'bottom', pin: true });
      ui.open('layout', { place: 'top', pin: true });
    });
    await frames(page, 4);
    const docked = await measure();
    expect(docked.open).toEqual(expect.arrayContaining(['scene', 'mapping', 'data', 'layout']));
    expect(await page.evaluate(() => Object.values(window.__host.ui.insets).some((value) => value > 0))).toBe(true);
    expect(docked.canvas).toEqual(start.canvas);
    expect(docked.workspace).toEqual(start.workspace);

    await page.evaluate(() => { for (const id of ['scene', 'mapping', 'data', 'layout']) window.__host.ui.close(id); });
    await frames(page, 4);
    const closed = await measure();
    expect(closed.open).toEqual([]);
    expect(closed.canvas).toEqual(start.canvas);
    expect(closed.workspace).toEqual(closed.container);
    watch.assertClean();
  });

  test('shell-start-01: the theme is applied before the first paint of the workspace', async ({ page }) => {
    const watch = watchPage(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const read = (ui) => {
        const rail = ui.element.querySelector('helios-navigation-rail');
        return {
          attribute: ui.element.getAttribute('data-helios-theme'),
          token: getComputedStyle(ui.element).getPropertyValue('--helios-ui-bg-solid').trim(),
          rail: rail ? getComputedStyle(rail).color : null,
        };
      };
      const ui = new lib.HeliosUI({ helios, preset: 'studio', theme: 'light' });
      window.__host = { ui };
      // In the same task as the constructor, and in the frame callback of the first frame: what is painted first.
      const constructed = read(ui);
      const first = await new Promise((resolve) => requestAnimationFrame(() => queueMicrotask(() => resolve(read(ui)))));
      await ui.ready;
      for (let index = 0; index < 3; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      return { constructed, first, settled: read(ui) };
    });
    expect(result.settled.attribute).toBe('light');
    expect(result.settled.token.replace(/\s/g, '').toLowerCase()).toBe('#f7f7f9');
    expect(result.constructed.attribute).toBe('light');
    expect(result.constructed.token).toBe(result.settled.token);
    expect(result.first.attribute).toBe('light');
    expect(result.first.token).toBe(result.settled.token);
    expect(result.first.rail).not.toBeNull();
    expect(result.first.rail).toBe(result.settled.rail);
    watch.assertClean();
  });

  test('shell-start-05: an arrangement that names a panel registered 200 ms later shows that panel when it arrives', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    // A first interface with the extension's panel docked left saves the document; it goes.
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const catalog = new lib.MemoryCatalog();
      window.__catalog = catalog;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { catalog, drafts: false, confirmLeave: false } });
      await ui.ready;
      ui.panels.register({ id: 'lab.late', name: 'Late panel', group: 'Lab', render({ body }) { body.textContent = 'Arrived late'; } });
      ui.open('lab.late', { place: 'left', pin: true });
      await ui.documents.save();
      ui.destroy();
    });
    // The same document in an interface whose extension registers the panel 200 ms after construction.
    const start = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { catalog: window.__catalog, drafts: false, confirmLeave: false } });
      window.__host = { ui };
      const registered = new Promise((resolve) => setTimeout(() => {
        ui.panels.register({ id: 'lab.late', name: 'Late panel', group: 'Lab', render({ body }) { body.textContent = 'Arrived late'; } });
        resolve(performance.now());
      }, 200));
      const begun = performance.now();
      await ui.ready;
      const ready = { at: performance.now() - begun, open: ui.isOpen('lab.late'), left: ui.arrangement.keys('left') };
      window.__registered = registered;
      return ready;
    });
    if (start.at < 190) {
      expect(start.open).toBe(false);
      expect(start.left).not.toContain('lab.late');
    }
    await page.evaluate(() => window.__registered);
    await expect.poll(() => page.evaluate(() => [window.__host.ui.isOpen('lab.late'), window.__host.ui.arrangement.keys('left')]))
      .toEqual([true, ['lab.late']]);
    await expect(page.locator('helios-panel[panel-id="lab.late"]')).toBeVisible();
    await expect(page.getByText('Arrived late')).toBeVisible();
    watch.assertClean();
  });

  test('shell-doc-01: opening an example from the list shows its name in the switch, closes the list and keeps the open panels; the overview shows its network name and node count', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    await page.evaluate(async () => {
      const { lib, helios, AttributeType } = window.__ui;
      // An example whose network carries its name, as the example files of the mockup do.
      const named = async (count, name) => {
        const HeliosNetwork = helios.network.constructor;
        const network = await HeliosNetwork.create({ directed: false, initialNodes: 0 });
        network.defineNodeAttribute('_helios_visuals_position', AttributeType.Float, 3);
        const nodes = network.addNodes(count);
        network.withBufferAccess(() => {
          const position = network.getNodeAttributeBuffer('_helios_visuals_position').view;
          nodes.forEach((id, index) => { position[id * 3] = index * 10 - 40; position[id * 3 + 1] = (index % 2) * 10; position[id * 3 + 2] = 0; });
        });
        network.addEdges(Array.from(nodes).slice(1).map((id, index) => [nodes[index], id]));
        network.networkAttribute('name', name, { type: 'string' });
        return { network };
      };
      const examples = [
        { id: 'example:karate', name: 'Karate club', icon: 'club', nodes: 34, edges: 78, load: () => named(9, 'Karate club') },
        { id: 'example:miserables', name: 'Les Misérables', icon: 'cast', nodes: 77, edges: 254, load: () => named(7, 'Les Misérables') },
      ];
      const ui = new lib.HeliosUI({ helios, preset: 'studio', examples, documents: { catalog: new lib.MemoryCatalog(), drafts: false, confirmLeave: false } });
      window.__host = { ui };
      await ui.ready;
    });
    const button = page.getByRole('button', { name: /^Manage workspaces · / });
    const list = page.locator('helios-drawer.helios-document-switch__drawer');
    await expect(button).toHaveAccessibleName('Manage workspaces · Untitled workspace');
    await button.click();
    await expect(list).toBeVisible();
    await list.getByRole('button', { name: 'Open Les Misérables' }).click();
    await expect(button).toHaveAccessibleName('Manage workspaces · Les Misérables');
    await expect(list).toBeHidden();
    // The panel that was open stays, and nothing of the opening is an edit of the example.
    expect(await page.evaluate(() => [window.__host.ui.arrangement.openKeys(), window.__host.ui.documents.state])).toEqual([['mapping'], 'saved']);
    // The overview of the Workspace panel names the network and counts its nodes.
    await page.evaluate(() => window.__host.ui.open('workspace', { tab: 'overview' }));
    const panel = page.locator('helios-panel[panel-id="workspace"]');
    await expect(panel.getByRole('textbox', { name: 'Network name' })).toHaveValue('Les Misérables');
    await expect(panel.locator('.helios-workspace-view__measures dd').first()).toHaveText('7');
    expect(await page.evaluate(() => [window.__ui.helios.network.nodeCount, window.__host.ui.documents.current().name])).toEqual([7, 'Les Misérables']);
    watch.assertClean();
  });

  test('shell-doc-10: with documents: false the rail has no switch and no save button, the Workspace view has no History tab and no name, and ui.documents is null', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    // An instance whose storage keeps sessions: without the option, it would have documents.
    await engine(page, {
      options: { storage: { type: 'browser', sessions: { dbName: names.dbName } }, workspaceId: names.workspaceId, warnOnUnsavedSessionChanges: false },
    });
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: false });
      window.__host = { ui };
      await ui.ready;
      ui.open('workspace');
      await ui.panel('workspace').updateComplete;
      return { sessions: helios.storage?.capabilities?.sessions === true, documents: ui.documents, context: lib.contextOf(ui.element, 'documents') ?? null };
    });
    await frames(page);
    expect(result).toEqual({ sessions: true, documents: null, context: null });
    const rail = page.locator('helios-navigation-rail');
    await expect(rail).toBeVisible();
    await expect(rail.locator('helios-document-switch')).toHaveCount(0);
    await expect(rail.getByRole('button', { name: /^Manage workspaces/ })).toHaveCount(0);
    await expect(page.locator('.helios-status-bar__save')).toBeHidden();
    await expect(rail.getByRole('button', { name: /Save workspace/ })).toHaveCount(0);
    // Expanded, the rail still has no switch and no save button.
    await rail.getByRole('button', { name: 'Expand navigation' }).click();
    await expect(rail.getByRole('button', { name: /^Manage workspaces/ })).toHaveCount(0);
    await expect(rail.getByRole('button', { name: /Save workspace/ })).toHaveCount(0);
    const panel = page.locator('helios-panel[panel-id="workspace"]');
    await expect(panel.getByRole('tab')).not.toHaveText([]);
    expect(await panel.getByRole('tab').allTextContents()).not.toContain('History');
    await expect(panel.getByRole('textbox', { name: 'Workspace name' })).toHaveCount(0);
    await expect(panel.getByRole('textbox', { name: 'Network name' })).toBeVisible();
    watch.assertClean();
  });

  test('shell-create-06: opening a .bxnet file replaces the network of the current document, keeps the earlier save as "Previous save", and notifies', async ({ page }) => {
    // The catalogue is a MemoryCatalog: it keeps the save before the last one (capabilities.previous). The
    // SessionCatalog of documents: true keeps none (S2).
    const watch = watchPage(page);
    await engine(page);
    await studio(page);
    const before = await page.evaluate(async () => {
      const { ui } = window.__host;
      const { helios } = window.__ui;
      // The ring of the fixture as a network file without attached state; then the document grows and is saved.
      window.__file = await helios.savePortableNetwork('bxnet', { output: 'blob' });
      helios.network.addNodes(3);
      await ui.documents.save();
      return { id: ui.documents.current().id, nodes: helios.network.nodeCount, previous: ui.documents.capabilities.previous };
    });
    expect(before).toMatchObject({ nodes: 15, previous: true });
    const buffer = await bytesOf(page, '__file');
    // Every text the page shows from now on, so that a notice that comes and goes is not missed.
    await page.evaluate(() => {
      window.__texts = [];
      new MutationObserver(() => window.__texts.push(document.body.innerText)).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    await openThroughCommand(page, 'network.open', { name: 'ring.bxnet', mimeType: 'application/octet-stream', buffer });
    await expect.poll(() => page.evaluate(() => window.__texts.some((text) => text.includes('Opened ring.bxnet'))), { timeout: 10_000 }).toBe(true);
    const after = await page.evaluate(async () => {
      const { ui } = window.__host;
      const current = ui.documents.current();
      return {
        id: current.id,
        listed: (await ui.documents.list()).length,
        nodes: window.__ui.helios.network.nodeCount,
        saved: current.saved?.nodes,
        previous: current.previous?.nodes ?? null,
        state: ui.documents.state,
      };
    });
    // The state is not asserted: the command opens Network data afterwards, and a change of the arrangement is an edit.
    expect(after).toMatchObject({ id: before.id, listed: 1, nodes: 12, saved: 12, previous: 15 });
    // "Previous save" is reachable in History, and restores the document before the file.
    await page.evaluate(() => window.__host.ui.open('workspace', { tab: 'history' }));
    const panel = page.locator('helios-panel[panel-id="workspace"]');
    const previous = panel.getByRole('button', { name: /^Restore previous save, / });
    await expect(previous).toBeVisible();
    await expect(previous).toContainText('Previous save');
    await previous.click();
    // Opening Network data after the file was an edit: the restore asks first.
    if (await page.evaluate(() => window.__host.ui.documents.changed)) {
      await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
    }
    await expect.poll(() => page.evaluate(() => window.__ui.helios.network.nodeCount)).toBe(15);
    watch.assertClean();
  });

  test('shell-files-01: a downloaded workspace file opens in a fresh browser context with the same network, mapping, camera and arrangement', async ({ page, browser }, testInfo) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1300, height: 860 });
    await engine(page, { size: { width: 1200, height: 760 } });
    await studio(page);
    // The work of the first context: a mapping, a camera, panels in two docks.
    await page.evaluate(async (key) => {
      const { ui } = window.__host;
      const { helios } = window.__ui;
      ui.settings.set(key, 2.25, { source: 'ui' });
      helios.behavior.mappers.setChannelConfig('node', 'color', { type: 'constant', value: '#d04020' });
      helios.network.addNodes(2);
      ui.open('scene', { place: 'right', pin: true });
      ui.open('data', { place: 'bottom', pin: true });
    }, SIZE);
    // The camera is set once the docks stand and the graph is framed in what is left, with automatic framing off
    // (the Fit tool), so that nothing frames the graph after it.
    const zoom = () => page.evaluate(() => Math.round(window.__ui.helios.cameraPose().zoom * 1000));
    let last = null;
    await expect.poll(async () => { const now = await zoom(); const still = now === last; last = now; return still; }, { intervals: [250] }).toBe(true);
    await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.cameraControls({ autoFit: false });
      helios.setCameraPose({ mode: '2d', target: [0, 0, 0], zoom: 2.5, pan2D: [14, -9] });
    });
    await frames(page, 6);
    await page.evaluate(async () => { await window.__host.ui.documents.save(); });
    await frames(page, 4);
    const read = (target) => target.evaluate((key) => {
      const { helios } = window.__ui;
      const model = window.__host.ui.arrangement;
      const pose = helios.cameraPose();
      const round = (value) => Math.round(value * 1000) / 1000;
      return {
        nodes: helios.network.nodeCount,
        edges: helios.network.edgeCount,
        size: helios.states.get(key),
        color: helios.behavior.mappers.getChannelConfig('node', 'color'),
        camera: { zoom: round(pose.zoom), pan: (pose.pan2D ?? []).map(round) },
        places: Object.fromEntries(['left', 'right', 'top', 'bottom', 'float'].map((place) => [place, model.keys(place)])),
      };
    }, SIZE);
    const original = await read(page);
    expect(original.nodes).toBe(14);
    expect(original.camera.zoom).toBeCloseTo(2.5, 2);
    expect(original.places.right).toContain('scene');
    expect(original.places.bottom).toContain('data');

    // "Download" of the manage dialog: the portable file through the files service, as a download.
    const download = page.waitForEvent('download');
    await page.evaluate(async () => {
      const { ui } = window.__host;
      const blob = await ui.documents.exportFile();
      await ui.files.save(blob, `${ui.documents.current().name}.zxnet`, { purpose: 'workspace' });
    });
    const file = await download;
    const buffer = readFileSync(await file.path());
    expect(file.suggestedFilename()).toBe('Untitled workspace.zxnet');

    // A fresh context: nothing of the first one is kept.
    const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL, viewport: { width: 1300, height: 860 } });
    try {
      const fresh = await context.newPage();
      const freshWatch = watchPage(fresh);
      await engine(fresh, { size: { width: 1200, height: 760 } });
      await studio(fresh);
      const blank = await read(fresh);
      expect(blank.nodes).toBe(12);
      expect(blank.places).not.toEqual(original.places);
      expect(blank.camera.zoom).not.toBeCloseTo(original.camera.zoom, 1);
      await openThroughCommand(fresh, 'workspace.open', { name: file.suggestedFilename(), mimeType: 'application/octet-stream', buffer });
      await expect.poll(() => fresh.evaluate(() => window.__ui.helios.network.nodeCount)).toBe(14);
      await frames(fresh, 4);
      const reopened = await read(fresh);
      expect(reopened.nodes).toBe(original.nodes);
      expect(reopened.edges).toBe(original.edges);
      expect(reopened.size).toBe(original.size);
      expect(reopened.color).toMatchObject({ type: 'constant', value: '#d04020' });
      expect(reopened.places).toEqual(original.places);
      expect(reopened.camera.zoom).toBeCloseTo(original.camera.zoom, 2);
      expect(reopened.camera.pan[0]).toBeCloseTo(original.camera.pan[0], 1);
      expect(reopened.camera.pan[1]).toBeCloseTo(original.camera.pan[1], 1);
      expect(await fresh.evaluate(async () => (await window.__host.ui.documents.list()).length)).toBe(2);
      freshWatch.assertClean();
    } finally {
      await context.close();
    }
    watch.assertClean();
  });

  test('shell-files-02: a .helios-workspace file written by the mockup opens as a new document', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1500, height: 900 });
    await engine(page, { size: { width: 1400, height: 820 } });
    await studio(page);
    const buffer = readFileSync(STUDIO_FIXTURE);
    // The header of the fixture, as the mockup's `pack` writes it: a 4 byte length, then the JSON.
    const header = JSON.parse(buffer.subarray(4, 4 + buffer.readUInt32LE(0)).toString('utf8'));
    expect([header.format, header.version]).toEqual(['helios-workspace', 1]);
    await openThroughCommand(page, 'workspace.open', { name: `${header.name}.helios-workspace`, mimeType: 'application/octet-stream', buffer });
    await expect.poll(() => page.evaluate(() => window.__host.ui.documents.current()?.name)).toBe(header.name);
    const result = await page.evaluate(async () => {
      const { ui } = window.__host;
      const { helios } = window.__ui;
      return {
        listed: (await ui.documents.list()).map((entry) => entry.name).sort(),
        icon: ui.documents.current().icon,
        nodes: helios.network.nodeCount,
        edges: helios.network.edgeCount,
        state: ui.documents.state,
      };
    });
    expect(result).toEqual({
      listed: [header.name, 'Untitled workspace'].sort(), icon: header.icon, nodes: header.nodes, edges: header.edges, state: 'saved',
    });
    // The mockup's arrangement, with its panel ids read as the library's (style is mapping, motion layout,
    // output export).
    expect(await places(page)).toEqual({ left: ['workspace', 'mapping'], right: ['scene'], top: ['layout'], bottom: ['data'], float: ['export'] });
    // The view of the file: the node scale it was written with.
    expect(await page.evaluate((key) => window.__ui.helios.states.get(key), SIZE)).toBe(1.75);
    watch.assertClean();
  });

  test('shell-files-04: a plain network file: a network file without attached state opens with default settings and no error', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    await studio(page);
    const defaults = await page.evaluate(async (key) => {
      const { helios } = window.__ui;
      const { ui } = window.__host;
      const values = { size: helios.states.get(key), color: helios.behavior.mappers.getChannelConfig('node', 'color') };
      // A plain network file: the ring with two more nodes, saved without its visualization state.
      helios.network.addNodes(2);
      window.__file = await helios.savePortableNetwork('xnet', { output: 'blob' });
      // The current document is then styled away from the defaults.
      ui.settings.set(key, 3.5, { source: 'ui' });
      helios.behavior.mappers.setChannelConfig('node', 'color', { type: 'constant', value: '#20a040' });
      await ui.documents.save();
      return values;
    }, SIZE);
    const buffer = await bytesOf(page, '__file');
    await openThroughCommand(page, 'workspace.open', { name: 'plain.xnet', mimeType: 'text/plain', buffer });
    await expect.poll(() => page.evaluate(async () => (await window.__host.ui.documents.list()).length)).toBe(2);
    const result = await page.evaluate((key) => {
      const { helios } = window.__ui;
      return {
        nodes: helios.network.nodeCount,
        name: window.__host.ui.documents.current().name,
        size: helios.states.get(key),
        color: helios.behavior.mappers.getChannelConfig('node', 'color'),
        error: window.__host.ui.element.hasAttribute('data-error'),
      };
    }, SIZE);
    expect(result.nodes).toBe(14);
    expect(result.name).toBe('plain');
    expect(result.error).toBe(false);
    expect(result.size).toBe(defaults.size);
    // The default mapping of a new network (its domain follows the network): the type, the colormap and the source.
    expect(result.color).toMatchObject({ type: defaults.color.type, colormap: defaults.color.colormap, attributes: defaults.color.attributes });
    await expect(page.locator('helios-notice[kind="error"], .helios-notice[data-kind="error"]')).toHaveCount(0);
    watch.assertClean();
  });
});
