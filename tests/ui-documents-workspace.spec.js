// The documents of an interface: docs/ui/spec/13_shell_and_documents.md, sections 1, 4 and 5. `new HeliosUI({ helios,
// documents })` makes the controller, opens the document to show before `ready` settles, shows the save state in the
// rail, and saves with the command `workspace.save`. The catalogue is `MemoryCatalog`.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const SIZE = 'behaviors.appearance.nodeSizeScale';

async function create(page, size = { width: 1100, height: 700 }) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate((size) => window.__ui.create({}, size), size);
}

test.describe('the documents of an interface', () => {
  test('shell-ui-02 (documents): the option makes ui.documents, the rail shows the save state, and "Save workspace" saves', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    const start = await page.evaluate(async (key) => {
      const { lib, helios } = window.__ui;
      const events = [];
      const ui = new lib.HeliosUI({
        helios, preset: 'studio', documents: { catalog: new lib.MemoryCatalog(), draftDelay: 60, confirmLeave: false },
      });
      window.__host = { ui, events, key };
      const before = ui.documents;
      for (const type of ['helios-document-change', 'helios-save-state']) {
        ui.addEventListener(type, (event) => events.push([type, 'ui', event.detail.reason ?? event.detail.state]));
        ui.element.addEventListener(type, (event) => events.push([type, 'element', event.detail.reason ?? event.detail.state]));
      }
      await ui.ready;
      const documents = ui.documents;
      return {
        before,
        controller: documents instanceof lib.DocumentController,
        context: lib.contextOf(ui.element, 'documents') === documents,
        name: documents.current()?.name,
        state: documents.state,
        listed: (await documents.list()).length,
        nodes: helios.network.nodeCount,
        counted: documents.current()?.saved?.nodes,
        commands: ['workspace.save', 'workspace.open'].map((id) => [ui.commands.has(id), ui.commands.enabled(id)]),
        shortcut: ui.shortcuts.faceOf('workspace.save') !== '',
      };
    }, SIZE);
    expect(start.before).toBeNull();
    expect(start.controller).toBe(true);
    expect(start.context).toBe(true);
    expect(start.name).toBe('Untitled workspace');
    expect(start.state).toBe('saved');
    expect(start.listed).toBe(1);
    expect(start.counted).toBe(start.nodes);
    expect(start.commands).toEqual([[true, true], [true, true]]);
    expect(start.shortcut).toBe(true);

    // The rail shows the state of the document on its save button.
    const save = page.locator('helios-status-bar .helios-status-bar__save');
    await expect(save).toBeVisible();
    await expect(save).toHaveAttribute('data-state', 'saved');

    // An edit of the interface: dirty, then a recovery draft.
    await page.evaluate(() => { const { ui, key } = window.__host; ui.settings.set(key, 1.7, { source: 'ui' }); });
    await expect(save).toHaveAttribute('data-state', /dirty|draft/);
    await expect(save).toHaveAttribute('data-state', 'draft');

    // The button saves, through the command, and a notice says so.
    await save.click();
    await expect(save).toHaveAttribute('data-state', 'saved');
    await expect(page.getByText('Saved workspace')).toBeVisible();

    // The shortcut does the same.
    await page.evaluate(() => { const { ui, key } = window.__host; ui.settings.set(key, 2.1, { source: 'ui' }); });
    await expect(save).toHaveAttribute('data-state', /dirty|draft/);
    await page.keyboard.press('ControlOrMeta+s');
    await expect(save).toHaveAttribute('data-state', 'saved');

    const end = await page.evaluate(async () => {
      const { ui, events, key } = window.__host;
      const saved = await ui.documents.catalog.read(ui.documents.current().id, 'saved');
      return {
        events,
        size: ui.settings.get(key),
        hasDraft: ui.documents.current().draft,
        savedNodes: saved?.nodes ?? null,
      };
    });
    expect(end.size).toBe(2.1);
    expect(end.hasDraft).toBeNull();
    expect(end.savedNodes).toBe(start.nodes);
    // Each event is heard on the interface and on the workspace element.
    const states = (where) => end.events.filter(([type, at]) => type === 'helios-save-state' && at === where).map(([, , state]) => state);
    expect(states('ui')).toEqual(states('element'));
    expect(states('ui').filter((state) => state === 'saved').length).toBeGreaterThanOrEqual(2);
    expect(states('ui')).toContain('dirty');
    expect(end.events.some(([type, at]) => type === 'helios-document-change' && at === 'ui')).toBe(true);

    // After destroy the controller is gone and follows nothing.
    const after = await page.evaluate(async () => {
      const { ui, key } = window.__host;
      const { helios } = window.__ui;
      const controller = ui.documents;
      ui.destroy();
      const state = controller.state;
      helios.states.set(key, 3, { source: 'ui' });
      await new Promise((resolve) => setTimeout(resolve, 150));
      return [ui.documents, state, controller.state, document.querySelectorAll('helios-workspace').length];
    });
    expect(after).toEqual([null, 'saved', 'saved', 0]);
    // The option is one the interface applies: it says nothing about it.
    expect(watch.warnings.filter((text) => text.includes('not applied'))).toEqual([]);
    watch.assertClean();
  });

  test('a second document is opened and switched to through ui.documents, and the rail follows', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    const result = await page.evaluate(async (key) => {
      const { lib, helios, AttributeType } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false } });
      window.__host = { ui };
      await ui.ready;
      const first = ui.documents.current();
      const firstNodes = helios.network.nodeCount;
      ui.settings.set(key, 1.5, { source: 'ui' });
      await ui.documents.save();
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
      const second = await ui.documents.addNetwork('Path of five', network);
      const shown = { nodes: helios.network.nodeCount, name: ui.documents.current().name };
      await ui.documents.open(first.id);
      const back = { nodes: helios.network.nodeCount, name: ui.documents.current().name, size: ui.settings.get(key) };
      return { firstNodes, second: second.id !== first.id, shown, back, listed: (await ui.documents.list()).map((entry) => entry.name).sort() };
    }, SIZE);
    expect(result.second).toBe(true);
    expect(result.shown).toEqual({ nodes: 5, name: 'Path of five' });
    expect(result.back).toEqual({ nodes: result.firstNodes, name: 'Untitled workspace', size: 1.5 });
    expect(result.listed).toEqual(['Path of five', 'Untitled workspace']);
    // The wide rail names the counts of the document that is shown.
    await page.getByRole('button', { name: 'Expand navigation' }).click();
    await expect.poll(() => page.evaluate(() => window.__host.ui.navigationRail.statusElement.itemElement('counts')?.textContent ?? ''))
      .toContain(`${result.firstNodes} nodes`);
    watch.assertClean();
  });

  test('shell-start-02: a catalogue that fails at start-up rejects ready, shows the reason and leaves the canvas working', async ({ page }) => {
    await create(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const catalog = new lib.MemoryCatalog();
      catalog.activeId = async () => { throw new Error('The catalogue could not be read'); };
      const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { catalog, confirmLeave: false } });
      window.__host = { ui };
      let message = null;
      try { await ui.ready; } catch (error) { message = error.message; }
      for (let index = 0; index < 3; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      return {
        message,
        error: ui.element.hasAttribute('data-error'),
        ready: ui.element.hasAttribute('data-ready'),
        rail: Boolean(ui.navigationRail),
        nodes: helios.network.nodeCount,
      };
    });
    expect(result.message).toBe('The catalogue could not be read');
    expect(result.error).toBe(true);
    expect(result.ready).toBe(true);
    expect(result.rail).toBe(true);
    expect(result.nodes).toBeGreaterThan(0);
    await expect(page.getByText('The catalogue could not be read')).toBeVisible();
    // The canvas still answers: a panel opens.
    await page.evaluate(() => window.__host.ui.open('scene'));
    await expect(page.locator('helios-panel[panel-id="scene"]')).toBeVisible();
  });

  test('documents: true makes the sessions of the storage the documents: a save survives a reload; without sessions there are none', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const tag = `${testInfo.project.name}-${testInfo.testId}-${Date.now().toString(36)}`;
    const names = { dbName: `helios-ui-workspace-${tag}`, workspaceId: `workspace-${tag}` };
    const open = async () => {
      await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
      await page.waitForFunction(() => window.__ui?.ready === true);
      return page.evaluate(async ([names, key]) => {
        await window.__ui.create({
          storage: { type: 'browser', sessions: { dbName: names.dbName } }, workspaceId: names.workspaceId, warnOnUnsavedSessionChanges: false,
        }, { width: 1100, height: 700 });
        const { lib, helios } = window.__ui;
        const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { confirmLeave: false } });
        window.__host = { ui, key };
        await ui.ready;
        const documents = ui.documents;
        return {
          sessions: documents.catalog instanceof lib.SessionCatalog,
          capability: ui.element.capabilities.has('documents'),
          id: documents.current().id,
          name: documents.current().name,
          state: documents.state,
          size: ui.settings.get(key),
          listed: (await documents.list()).length,
        };
      }, [names, SIZE]);
    };
    const first = await open();
    expect(first.sessions).toBe(true);
    expect(first.capability).toBe(true);
    expect(first.state).toBe('saved');
    expect(first.listed).toBe(1);
    const save = page.locator('helios-status-bar .helios-status-bar__save');
    await expect(save).toHaveAttribute('data-state', 'saved');
    await page.evaluate(async () => {
      const { ui, key } = window.__host;
      await ui.documents.rename('Kept work');
      ui.settings.set(key, 1.9, { source: 'ui' });
    });
    await expect(save).toHaveAttribute('data-state', 'dirty');
    await save.click();
    await expect(save).toHaveAttribute('data-state', 'saved');
    // The page is opened again over the same storage: the document, its name and its setting are there.
    const second = await open();
    expect(second).toMatchObject({ sessions: true, id: first.id, name: 'Kept work', state: 'saved', size: 1.9, listed: 1 });
    // An instance whose storage keeps no sessions has no documents, whatever the option says.
    const none = await page.evaluate(async () => {
      window.__host.ui.destroy();
      await window.__ui.create({}, { width: 1100, height: 700 });
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: true });
      await ui.ready;
      return [ui.documents, ui.element.capabilities.has('documents'), ui.commands.enabled('workspace.save')];
    });
    expect(none).toEqual([null, false, false]);
    watch.assertClean();
  });

  test('the commands "New workspace" and "Generate network" open their dialogs; a generated network fills the empty document', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false } });
      window.__host = { ui };
      await ui.ready;
    });
    expect(await page.evaluate(() => ['workspace.new', 'network.generate', 'network.import-tables'].map((id) => window.__host.ui.commands.enabled(id)))).toEqual([true, true, true]);
    await page.evaluate(() => { window.__host.ui.commands.run('workspace.new'); });
    const created = page.getByRole('dialog', { name: 'New workspace' });
    await expect(created).toBeVisible();
    await created.getByRole('textbox').fill('Second study');
    await page.keyboard.press('Enter');
    await expect(created).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => { const documents = window.__host.ui.documents; return [documents.current().name, documents.empty()]; })).toEqual(['Second study', true]);
    await page.evaluate(() => { window.__host.ui.commands.run('network.generate'); });
    const generate = page.getByRole('dialog', { name: 'Generate network' });
    await expect(generate).toBeVisible();
    await generate.getByRole('button', { name: 'Generate network' }).click();
    await expect(generate).toHaveCount(0);
    const result = await page.evaluate(async () => {
      const documents = window.__host.ui.documents;
      return { name: documents.current().name, empty: documents.empty(), nodes: window.__ui.helios.network.nodeCount, listed: (await documents.list()).length };
    });
    expect(result.name).toBe('Second study');
    expect(result.empty).toBe(false);
    expect(result.nodes).toBeGreaterThan(5);
    expect(result.listed).toBe(2);
    // "Import tables" opens too, and Escape closes it.
    await page.evaluate(() => { window.__host.ui.commands.run('network.import-tables'); });
    const tables = page.getByRole('dialog', { name: 'Import tables' });
    await expect(tables).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tables).toHaveCount(0);
    watch.assertClean();
  });

  test('shell-start-07: an example, a copy and a generated network keep the open panels; a new workspace shows the overview; a document opened again shows its own panels; each stays saved', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const small = async (count) => {
        const network = await helios.network.constructor.create({ directed: false, initialNodes: 0 });
        const nodes = network.addNodes(count);
        network.addEdges(Array.from(nodes).slice(1).map((id, index) => [nodes[index], id]));
        return { network };
      };
      const examples = [{ id: 'example:path', name: 'Path', icon: 'network', nodes: 6, edges: 5, load: () => small(6) }];
      const ui = new lib.HeliosUI({ helios, preset: 'studio', examples, documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false, draftDelay: 40 } });
      window.__host = { ui };
      await ui.ready;
    });
    // What is shown and what the documents say, once a draft would have been written.
    const read = async () => {
      await page.waitForTimeout(160);
      return page.evaluate(() => {
        const { ui } = window.__host;
        return { panels: ui.arrangement.openKeys(), state: ui.documents.state, name: ui.documents.current().name, empty: ui.documents.empty() };
      });
    };
    const first = await read();
    expect(first).toMatchObject({ panels: ['mapping'], state: 'saved', empty: false });

    // An example: the panel that was open stays.
    await page.getByRole('button', { name: /^Manage workspaces · / }).click();
    await page.locator('helios-document-list').getByRole('button', { name: 'Open Path' }).click();
    await expect.poll(() => page.evaluate(() => window.__host.ui.documents.current().name)).toBe('Path');
    expect(await read()).toEqual({ panels: ['mapping'], state: 'saved', name: 'Path', empty: false });

    // The user's own change of panel is an edit, and it is saved with the document.
    await page.evaluate(async () => {
      const { ui } = window.__host;
      ui.open('layout');
      await ui.documents.save();
    });
    expect(await read()).toEqual({ panels: ['layout'], state: 'saved', name: 'Path', empty: false });

    // A copy, made from the dialog "Manage workspace", shows what its original shows.
    await page.getByRole('button', { name: /^Manage workspaces · / }).click();
    await page.locator('helios-document-list').getByRole('button', { name: 'Manage Path' }).click();
    const manage = page.getByRole('dialog', { name: 'Manage workspace' });
    await manage.getByRole('button', { name: 'Duplicate' }).click();
    await expect(manage).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__host.ui.documents.current().name)).toBe('Path copy');
    expect(await read()).toEqual({ panels: ['layout'], state: 'saved', name: 'Path copy', empty: false });

    // A network generated into a document that has one: a new document, the same panels.
    await page.evaluate(() => { window.__host.ui.commands.run('network.generate'); });
    const generate = page.getByRole('dialog', { name: 'Generate network' });
    await generate.locator('[data-action="submit"]').click();
    await expect(generate).toHaveCount(0);
    const generated = await read();
    expect(generated).toMatchObject({ panels: ['layout'], state: 'saved', empty: false });

    // A new workspace has no network: the overview takes the place of the panel that needs one.
    await page.evaluate(() => { window.__host.ui.commands.run('workspace.new'); });
    const created = page.getByRole('dialog', { name: 'New workspace' });
    await created.getByRole('textbox').fill('Blank');
    await page.keyboard.press('Enter');
    await expect(created).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__host.ui.documents.current().name)).toBe('Blank');
    expect(await read()).toEqual({ panels: ['workspace'], state: 'saved', name: 'Blank', empty: true });
    await expect(page.locator('helios-panel[panel-id="workspace"]').getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');

    // The example that was saved with the Layout panel shows it again.
    await page.evaluate(async () => {
      const { ui } = window.__host;
      const path = (await ui.documents.list()).find((entry) => entry.name === 'Path');
      await ui.documents.open(path.id);
    });
    expect(await read()).toEqual({ panels: ['layout'], state: 'saved', name: 'Path', empty: false });
    watch.assertClean();
  });

  test('shell-start-03, -04: a new workspace shows "Add a network", offers nothing of the network before, and a generated network fills it', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false } });
      window.__host = { ui, events: [] };
      ui.element.addEventListener('helios-empty-change', (event) => window.__host.events.push(event.detail.empty));
      await ui.ready;
      helios.startLayout();
    });
    const state = () => page.evaluate(() => {
      const { ui } = window.__host;
      const workspace = ui.element;
      const rail = workspace.querySelector('helios-navigation-rail');
      const welcome = workspace.querySelector('.helios-workspace__welcome');
      const cover = workspace.querySelector('.helios-workspace__cover');
      const toolbar = workspace.querySelector('helios-canvas-toolbar');
      const box = (element) => { const rect = element.getBoundingClientRect(); return [Math.round(rect.width), Math.round(rect.height)]; };
      return {
        attribute: workspace.hasAttribute('data-empty'),
        empty: workspace.empty,
        network: ui.capabilities.has('network'),
        welcome: Boolean(welcome) && !welcome.hidden && getComputedStyle(welcome).display !== 'none',
        buttons: welcome ? [...welcome.querySelectorAll('[role="button"]')].map((button) => [button.textContent.trim(), button.blocked]) : [],
        cover: cover && !cover.hidden ? box(cover) : null,
        coverColor: cover && !cover.hidden ? getComputedStyle(cover).backgroundColor : null,
        workspace: box(workspace),
        toolbar: toolbar ? getComputedStyle(toolbar).visibility : null,
        // The panels of the rail: which may be pressed.
        panels: [...rail.querySelectorAll('button[data-panel]')].map((button) => [button.getAttribute('data-panel'), button.disabled]),
        commands: ['network.save', 'arrange.open', 'view.fit', 'view.layout-toggle', 'network.open', 'network.generate', 'network.import-tables'].map((id) => ui.commands.enabled(id)),
        layout: window.__ui.helios.scheduler.getLayoutState(),
      };
    });
    const before = await state();
    expect([before.attribute, before.empty, before.network, before.welcome, before.cover, before.toolbar]).toEqual([false, false, true, false, null, 'visible']);
    expect(before.commands).toEqual([true, true, true, true, true, true, true]);
    expect(before.layout).not.toBe('stopped');

    // A new workspace: nothing of the network the instance still holds is offered.
    await page.evaluate(() => window.__host.ui.documents.newDocument('Second study'));
    await expect.poll(() => state().then((now) => now.attribute)).toBe(true);
    const empty = await state();
    expect([empty.empty, empty.network, empty.welcome, empty.toolbar]).toEqual([true, false, true, 'hidden']);
    expect(empty.cover).toEqual(empty.workspace);
    // The cover is opaque: the graph of the document before is not seen through it.
    expect(empty.coverColor).toMatch(/^rgb\(/);
    await expect.poll(() => state().then((now) => now.buttons)).toEqual([['Open network…', false], ['Import tables…', false], ['Generate…', false]]);
    await expect(page.getByRole('heading', { name: 'Add a network' })).toBeVisible();
    // Every panel that needs a network is disabled; the commands that act on one are too, and those that bring one are not.
    expect(empty.panels.length).toBeGreaterThan(4);
    expect(empty.panels.filter(([id, disabled]) => id !== 'workspace' && !disabled)).toEqual([]);
    expect(empty.commands).toEqual([false, false, false, false, true, true, true]);
    // The layout that ran was stopped.
    expect(empty.layout).toBe('stopped');
    // The rail counts nothing.
    await page.getByRole('button', { name: 'Expand navigation' }).click();
    await expect.poll(() => page.evaluate(() => window.__host.ui.navigationRail.statusElement.itemElement('counts')?.textContent ?? '')).toMatch(/(^|\D)0 nodes · 0 edges/);
    // A panel that needs a network does not open.
    expect(await page.evaluate(() => { window.__host.ui.open('mapping'); return window.__host.ui.isOpen('mapping'); })).toBe(false);

    // "Generate…" of the welcome fills the same document, and the graph is back.
    await page.getByRole('button', { name: 'Generate…' }).click();
    const generate = page.getByRole('dialog', { name: 'Generate network' });
    await expect(generate).toBeVisible();
    await generate.getByRole('button', { name: 'Generate network' }).click();
    await expect(generate).toHaveCount(0);
    await expect.poll(() => state().then((now) => now.attribute)).toBe(false);
    const filled = await state();
    expect([filled.empty, filled.network, filled.welcome, filled.cover, filled.toolbar]).toEqual([false, true, false, null, 'visible']);
    expect(filled.commands).toEqual([true, true, true, true, true, true, true]);
    expect(filled.panels.filter(([, disabled]) => disabled)).toEqual([]);
    expect(await page.evaluate(() => [window.__host.ui.documents.current().name, window.__host.events])).toEqual(['Second study', [true, false]]);
    await expect.poll(() => page.evaluate(() => window.__host.ui.navigationRail.statusElement.itemElement('counts')?.textContent ?? '')).toMatch(/\D[1-9]\d* nodes/);
    watch.assertClean();
  });

  test('without the option the interface keeps no documents; a wrong option says what it takes', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio' });
      await ui.ready;
      const plain = [ui.documents, lib.contextOf(ui.element, 'documents') ?? null, ui.commands.enabled('workspace.save'), ui.commands.enabled('workspace.open')];
      ui.destroy();
      let message = null;
      try { new lib.HeliosUI({ helios, preset: 'studio', documents: { list() {} } }); } catch (error) { message = error.message; }
      return { plain, message, left: document.querySelectorAll('helios-workspace').length };
    });
    expect(result.plain).toEqual([null, null, false, false]);
    expect(result.message).toContain('"documents"');
    expect(result.left).toBe(0);
    watch.assertClean();
  });
});
