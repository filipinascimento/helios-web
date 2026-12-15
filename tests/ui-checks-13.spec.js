// Open checks of docs/ui/spec/13_shell_and_documents.md: the shell (HeliosUI, the workspace, start-up) and the
// documents (examples, a network file opened into a document, the portable file and the files of the mockup).
// A real Helios instance through the engine fixture; documents in a `MemoryCatalog` unless a test says otherwise.
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const SIZE = 'behaviors.appearance.nodeSizeScale';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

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
});
