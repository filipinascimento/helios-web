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
    // The rail counts nothing (the counts are not drawn in the rail; they are what a screen reader is told).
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
});
