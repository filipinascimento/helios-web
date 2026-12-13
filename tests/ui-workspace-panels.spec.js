// The workspace element, the first part of the new HeliosUI and createPanel:
// docs/ui/spec/13_shell_and_documents.md, sections 1 and 2, and
// docs/ui/spec/14_compatibility.md, section 7.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

// A host element of a given size, and an interface in it. Runs in the page.
async function mountInterface(page, { width = 900, height = 520, options = {} } = {}) {
  await openGallery(page);
  await page.evaluate(({ width, height, options }) => {
    const { lib, stage } = window.__ui;
    const host = document.createElement('div');
    host.id = 'host';
    Object.assign(host.style, { position: 'relative', flex: 'none', inlineSize: `${width}px`, blockSize: `${height}px`, overflow: 'hidden' });
    stage.append(host);
    lib.HeliosUI.deprecations = 'throw';
    window.__host = host;
    window.__interface = new lib.HeliosUI({ preset: 'panels', container: host, ...options });
    window.__content = (text) => {
      const node = document.createElement('p');
      node.className = 'host-content';
      node.textContent = text;
      return node;
    };
  }, { width, height, options });
}

const frames = (page, count = 2) => page.evaluate((count) => new Promise((resolve) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
  step(count);
}), count);

// Where an element lies inside the host.
const placeOf = (page, selector) => page.evaluate((selector) => {
  const host = window.__host.getBoundingClientRect();
  const box = window.__host.querySelector(selector).getBoundingClientRect();
  return {
    left: Math.round(box.left - host.left),
    top: Math.round(box.top - host.top),
    right: Math.round(host.right - box.right),
    width: Math.round(box.width),
  };
}, selector);

test.describe('the workspace and panels with content of a host', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1300, height: 800 });
  });
  test.afterEach(() => watch.assertClean());

  test('shell-workspace-02: the workspace fills its container and is the scope of what is inside', async ({ page }) => {
    await mountInterface(page, { options: { theme: 'light' } });
    const result = await page.evaluate(() => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      const workspace = ui.element;
      const host = window.__host.getBoundingClientRect();
      const box = workspace.getBoundingClientRect();
      const overlay = lib.contextOf(workspace, 'overlay');
      return {
        tag: workspace.localName,
        container: ui.container === window.__host,
        fills: [box.left - host.left, box.top - host.top, box.width, box.height],
        presses: getComputedStyle(workspace).pointerEvents,
        overlayInside: workspace.contains(overlay.element) || !overlay.element.isConnected,
        overlayIsOwn: overlay === workspace.overlay,
        tooltips: lib.contextOf(workspace, 'tooltips') === overlay.tooltips,
        settings: lib.contextOf(workspace, 'settings') === ui.settings && ui.settings instanceof lib.MemorySettings,
        registry: lib.contextOf(workspace, 'registry') === ui.registry && ui.panels === ui.registry.panels,
        inherits: ui.registry.components.get('dialog') === lib.HeliosDialog,
        theme: [workspace.getAttribute('data-helios-theme'), ui.theme, lib.contextOf(workspace, 'theme') === workspace.themeManager],
        layout: [workspace.getAttribute('data-layout'), lib.contextOf(workspace, 'layout').mode, workspace.layout.width, workspace.layout.height],
      };
    });
    expect(result).toEqual({
      tag: 'helios-workspace',
      container: true,
      fills: [0, 0, 900, 520],
      presses: 'none',
      overlayInside: true,
      overlayIsOwn: true,
      tooltips: true,
      settings: true,
      registry: true,
      inherits: true,
      theme: ['light', 'light', true],
      layout: ['desktop', 'desktop', 900, 520],
    });

    // A control in a panel, a window and a dialog of the workspace resolves the same store and theme.
    const shared = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      ui.settings.register('demo.size', { type: 'number', default: 1 });
      const inPanel = lib.createElement(document, lib.HeliosSlider, { key: 'demo.size', min: 0, max: 4 });
      const panel = ui.createPanel({ id: 'controls', title: 'Controls', content: inPanel });
      const inWindow = lib.createElement(document, lib.HeliosSlider, { key: 'demo.size', min: 0, max: 4 });
      lib.HeliosWindow.open(ui.element, inWindow, { heading: 'Loose', x: 400, y: 40 });
      const inDialog = lib.createElement(document, lib.HeliosSlider, { key: 'demo.size', min: 0, max: 4 });
      const dialog = lib.HeliosDialog.open(ui.element, { heading: 'Ask', body: [inDialog], actions: [{ id: 'ok', label: 'OK' }] });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      ui.settings.set('demo.size', 3);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const token = (element) => getComputedStyle(element).getPropertyValue('--helios-ui-fg').trim();
      const out = {
        values: [inPanel.value, inWindow.value, inDialog.value],
        stores: [inPanel, inWindow, inDialog].every((control) => lib.contextOf(control, 'settings') === ui.settings),
        themes: [inPanel, inWindow, inDialog].every((control) => token(control) === token(ui.element)),
        differs: token(ui.element) !== token(document.documentElement),
        inside: [panel.element, inWindow, dialog].every((element) => ui.element.contains(element)),
      };
      dialog.close();
      return out;
    });
    expect(shared).toEqual({ values: [3, 3, 3], stores: true, themes: true, differs: true, inside: true });
  });

  test('the theme of the interface: a name, a toggle, and what the manager chose', async ({ page }) => {
    await mountInterface(page, { options: { theme: 'dark' } });
    const result = await page.evaluate(async () => {
      const ui = window.__interface;
      const workspace = ui.element;
      const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const read = () => [ui.theme, workspace.theme, workspace.getAttribute('data-helios-theme')];
      const out = { start: read() };
      out.toggled = [ui.toggleTheme(), ...read()];
      await settle();
      out.kept = read();
      ui.setTheme('high-contrast');
      out.named = read();
      // The manager is what a theme button uses: the workspace follows it.
      workspace.themeManager.set('light');
      await settle();
      out.manager = read();
      // Another property that changes does not take the theme back.
      workspace.layoutMode = 'phone';
      await settle();
      out.after = [...read(), workspace.getAttribute('data-layout')];
      let error = '';
      try { ui.setTheme('no-such-theme'); } catch (caught) { error = caught.constructor.name; }
      out.unknown = [error, ...read()];
      return out;
    });
    expect(result).toEqual({
      start: ['dark', 'dark', 'dark'],
      toggled: ['light', 'light', 'light', 'light'],
      kept: ['light', 'light', 'light'],
      named: ['high-contrast', 'high-contrast', 'high-contrast'],
      manager: ['light', 'light', 'light'],
      after: ['light', 'light', 'light', 'phone'],
      unknown: ['RangeError', 'light', 'light', 'light'],
    });
  });

  test('shell-workspace-04: a narrow container gives the phone layout in a wide window, and a host can force a mode', async ({ page }) => {
    await mountInterface(page, { width: 600, height: 520 });
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      const workspace = ui.element;
      const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const changes = [];
      workspace.addEventListener('helios-layout-change', (event) => changes.push([event.detail.previous.mode, event.detail.layout.mode, event.detail.layout.width]));
      const read = () => [workspace.getAttribute('data-layout'), workspace.hasAttribute('data-touch'), lib.contextOf(workspace, 'layout').mode, workspace.layout.width];
      const out = { window: window.innerWidth, narrow: read() };
      window.__host.style.inlineSize = '1010px';
      await settle();
      out.wide = read();
      workspace.layoutMode = 'phone';
      await settle();
      out.forced = read();
      out.changes = [...changes];
      // A consumer of the context is told.
      const seen = [];
      class Probe extends lib.HeliosElement {
        static tag = 'probe-layout';
        connected() { seen.push(this.context('layout').mode); }
        contextChanged(key) { if (key === 'layout') seen.push(this.context('layout').mode); }
      }
      lib.defineElement(Probe);
      workspace.append(new Probe());
      workspace.layoutMode = 'auto';
      await settle();
      out.seen = seen;
      return out;
    });
    expect(result).toEqual({
      window: 1300,
      narrow: ['phone', true, 'phone', 600],
      wide: ['desktop', false, 'desktop', 1010],
      forced: ['phone', true, 'phone', 1010],
      changes: [['phone', 'desktop', 1010], ['desktop', 'phone', 1010]],
      seen: ['phone', 'desktop'],
    });
    const forcedFromStart = await page.evaluate(() => {
      const { lib } = window.__ui;
      const host = document.createElement('div');
      Object.assign(host.style, { position: 'relative', inlineSize: '500px', blockSize: '300px' });
      window.__ui.stage.append(host);
      const ui = new lib.HeliosUI({ preset: 'panels', container: host, layout: 'desktop' });
      const mode = ui.element.getAttribute('data-layout');
      ui.destroy();
      host.remove();
      return mode;
    });
    expect(forcedFromStart).toBe('desktop');
  });

  test('compat-api-04: createPanel shows host content in a panel, the panel object keeps its 0.12 names, and destroy removes it', async ({ page }) => {
    // Wide enough for a dock to have the width it is given: up to 1180 pixels a dock takes at most 29% of the workspace.
    await page.setViewportSize({ width: 1500, height: 800 });
    await mountInterface(page, { width: 1300 });
    const made = await page.evaluate(() => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      window.__destroyed = 0;
      const panel = ui.createPanel({
        id: 'app-overview',
        title: 'Overview',
        content: window.__content('A small generated network.'),
        dock: 'top-right',
        position: { x: 16, y: 16 },
        width: 312,
        minWidth: 312,
        onDestroy: () => { window.__destroyed += 1; },
      });
      window.__panel = panel;
      const element = panel.element;
      return {
        facade: panel instanceof lib.PanelFacade,
        id: panel.id,
        title: panel.title,
        element: [element.localName, element.panelId, element.dataset.panelId, element instanceof lib.HeliosPanel],
        found: [ui.panel('app-overview') === element, ui.panel('nothing')],
        registered: [ui.panels.has('app-overview'), ui.panels.get('app-overview').name],
        body: panel.body.querySelector('.host-content')?.textContent,
        parts: [panel.header === element.headerElement, panel.header.contains(panel.titleEl), panel.actionsEl.parentNode === panel.header],
        // In the dock at the right, and pinned: it stays when another panel opens.
        inDock: element.parentNode.parentNode === ui.element.frame.docks.right && !(element.parentNode instanceof lib.HeliosWindow),
        arrangement: [ui.arrangement.dockOf('app-overview'), ui.arrangement.panel('app-overview').pinned, ui.arrangement.state.sideWidths.right],
      };
    });
    expect(made).toEqual({
      facade: true,
      id: 'app-overview',
      title: 'Overview',
      element: ['helios-panel', 'app-overview', 'app-overview', true],
      found: [true, undefined],
      registered: [true, 'Overview'],
      body: 'A small generated network.',
      parts: [true, true, true],
      inDock: true,
      arrangement: ['right', true, 312],
    });
    await frames(page);
    expect(await page.evaluate(() => [window.__panel.titleEl.textContent, window.__panel.element.getAttribute('panel-id'), window.__panel.element.dock]))
      .toEqual(['Overview', 'app-overview', 'right']);

    // In the dock at the side its dock mode names, at the width it was given, as tall as its content.
    expect(await placeOf(page, 'helios-panel')).toEqual({ left: 1300 - 312, top: 0, right: 0, width: 312 });
    expect(await page.evaluate(() => window.__panel.element.getBoundingClientRect().height)).toBeLessThan(200);
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await expect(page.locator('#host .host-content')).toBeVisible();
    // A panel of a host can be arranged and collapsed; it has no close button and no pin.
    await expect(page.locator('#host helios-panel').getByRole('button')).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Arrange Overview' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Collapse Overview' })).toBeVisible();

    // Content that is appended later is shown, and stays when the panel is drawn again.
    await page.evaluate(() => {
      window.__panel.body.append(window.__content('Added later.'));
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Help';
      button.id = 'host-action';
      window.__panel.actionsEl.append(button);
      window.__panel.element.show();
    });
    await frames(page);
    await expect(page.locator('#host .host-content')).toHaveText(['A small generated network.', 'Added later.']);
    await expect(page.locator('#host-action')).toBeVisible();
    expect(await page.evaluate(() => window.__panel.header.contains(document.getElementById('host-action')))).toBe(true);

    // The new form: the panel's own property.
    await page.evaluate(() => { window.__panel.element.collapsed = true; });
    await expect(page.locator('#host .host-content').first()).toBeHidden();
    await expect(page.getByRole('button', { name: 'Expand Overview' })).toBeVisible();
    // A collapsed panel is only its header, and the arrangement knows.
    expect(await page.evaluate(() => {
      const element = window.__panel.element;
      // The header, and the line under the panel.
      return [element.getBoundingClientRect().height - element.headerElement.getBoundingClientRect().height <= 2, window.__interface.arrangement.panel('app-overview').collapsed];
    })).toEqual([true, true]);
    await page.getByRole('button', { name: 'Expand Overview' }).click();
    await expect(page.locator('#host .host-content').first()).toBeVisible();
    expect(await page.evaluate(() => window.__interface.arrangement.panel('app-overview').collapsed ?? false)).toBe(false);

    // A title that is set later is the heading.
    await page.evaluate(() => { window.__panel.title = 'Summary'; });
    await expect(page.getByRole('heading', { name: 'Summary' })).toBeVisible();

    // destroy(): the panel leaves, its registration too, and onDestroy is called once.
    const gone = await page.evaluate(async () => {
      const ui = window.__interface;
      const panel = window.__panel;
      panel.destroy();
      panel.destroy();
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      return {
        destroyed: [panel.destroyed, window.__destroyed],
        left: [window.__host.querySelector('helios-window'), window.__host.querySelector('helios-panel')],
        registered: ui.panels.has('app-overview'),
        found: ui.panel('app-overview'),
      };
    });
    expect(gone).toEqual({ destroyed: [true, 1], left: [null, null], registered: false, found: undefined });
    // The arrangement has forgotten it, and the id is free again: a new panel of that id starts where it is told.
    expect(await page.evaluate(() => {
      const ui = window.__interface;
      const before = [ui.arrangement.isOpen('app-overview'), ui.arrangement.panel('app-overview') ?? null];
      const again = ui.createPanel({ id: 'app-overview', dock: 'left' });
      return [before, again.title, ui.arrangement.dockOf('app-overview')];
    })).toEqual([[false, null], 'app-overview', 'left']);
  });

  test('where panels are placed: a window at a point, the dock a dock mode names, and where the user puts them', async ({ page }) => {
    await page.setViewportSize({ width: 1700, height: 800 });
    await mountInterface(page, { width: 1300 });
    await page.evaluate(() => {
      const ui = window.__interface;
      window.__panels = {
        free: ui.createPanel({ id: 'Free Panel', title: 'Free', content: window.__content('free'), position: { x: 340, y: 60 } }),
        plain: ui.createPanel({ id: 'plain', title: 'Plain', content: window.__content('plain') }),
        left: ui.createPanel({ id: 'left', title: 'Left', content: window.__content('left'), dock: 'bottom-left', width: 260 }),
        right: ui.createPanel({ id: 'right', title: 'Right', content: window.__content('right'), dock: 'right', width: 300 }),
        second: ui.createPanel({ id: 'second', title: 'Second', content: window.__content('second'), dock: 'top-right', width: 280, collapsed: true }),
        below: ui.createPanel({ id: 'below', title: 'Below', content: window.__content('below'), dock: 'bottom' }),
      };
    });
    await frames(page, 3);
    const windowOf = (id) => placeOf(page, `helios-window:has([data-panel-id="${id}"])`);
    const panelAt = (id) => placeOf(page, `helios-panel[data-panel-id="${id}"]`);
    // Free panels float: at the point given, or near the corner.
    expect(await windowOf('Free Panel')).toEqual({ left: 340, top: 60, right: 1300 - 340 - 322, width: 322 });
    expect(await windowOf('plain')).toMatchObject({ left: 12, top: 12 });
    // A dock mode names a dock; a corner is read as its side. The panels of one dock have one width: the first one's.
    expect(await panelAt('left')).toMatchObject({ left: 0, top: 0, width: 260 });
    expect(await panelAt('right')).toMatchObject({ right: 0, top: 0, width: 300 });
    const second = await panelAt('second');
    expect(second).toMatchObject({ right: 0, width: 300 });
    expect(second.top).toBeGreaterThan(40);
    expect(await page.evaluate(() => {
      const ui = window.__interface;
      const { docks, sideWidths } = ui.arrangement.state;
      return { docks, sideWidths, places: Object.values(window.__panels).map((panel) => panel.element.dock) };
    })).toEqual({
      docks: { left: ['left'], right: ['right', 'second'], top: [], bottom: ['below'], float: ['free-panel', 'plain'], external: [] },
      sideWidths: { left: 260, right: 300 },
      places: ['float', 'float', 'left', 'right', 'right', 'bottom'],
    });
    // An id is registered in lower case, with other characters as a dash; the element keeps the id it was given.
    expect(await page.evaluate(() => {
      const element = window.__panels.free.element;
      return [element.panelId, element.dataset.panelId, window.__interface.panels.has('free-panel'), window.__interface.panel('free-panel') === element, window.__interface.panel('Free Panel') === element,
        window.__panels.second.element.collapsed];
    })).toEqual(['free-panel', 'Free Panel', true, true, true, true]);

    // The container grows: the dock at the right follows its edge, the windows stay.
    await page.evaluate(() => { window.__host.style.inlineSize = '1500px'; });
    await frames(page, 3);
    expect(await panelAt('right')).toMatchObject({ right: 0, top: 0, width: 300 });
    expect(await panelAt('left')).toMatchObject({ left: 0 });
    expect(await windowOf('Free Panel')).toMatchObject({ left: 340, top: 60 });

    // The user drags a panel out of its dock by its header: it floats where it is dropped, and stays there.
    const header = page.locator('helios-panel[data-panel-id="right"] helios-panel-header');
    const box = await header.boundingBox();
    await page.mouse.move(box.x + 60, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 52, box.y + box.height / 2 + 8, { steps: 3 });
    await frames(page);
    await page.mouse.move(box.x - 140, box.y + box.height / 2 + 80, { steps: 4 });
    await frames(page);
    await page.mouse.up();
    await frames(page, 3);
    const moved = await windowOf('right');
    // The header went where the pointer went: 200 pixels to the left, 80 down.
    const dropped = await header.boundingBox();
    expect([Math.round(dropped.x - box.x), Math.round(dropped.y - box.y)]).toEqual([-200, 80]);
    expect(moved.left).toBeGreaterThanOrEqual(1500 - 300 - 201);
    expect(moved.left).toBeLessThanOrEqual(1500 - 300 - 199);
    expect(await page.evaluate(() => {
      const ui = window.__interface;
      return [ui.arrangement.dockOf('right'), ui.arrangement.keys('right'), window.__panels.right.element.dock, window.__panels.right.element === ui.panel('right')];
    })).toEqual(['float', ['second'], 'float', true]);
    await page.evaluate(() => { window.__host.style.inlineSize = '1400px'; });
    await frames(page, 3);
    expect(await windowOf('right')).toMatchObject({ left: moved.left, top: moved.top });
    expect(await panelAt('second')).toMatchObject({ right: 0, top: 0, width: 300 });
    // A workspace that is not wide leaves more of the graph: a dock takes at most 29% of it.
    await page.evaluate(() => { window.__host.style.inlineSize = '900px'; });
    await frames(page, 3);
    expect(await panelAt('second')).toMatchObject({ right: 0, top: 0, width: 261 });
    expect(await panelAt('left')).toMatchObject({ left: 0, width: 260 });
    expect(await page.evaluate(() => window.__interface.arrangement.state.sideWidths)).toEqual({ left: 260, right: 300 });
  });

  test('docks-insets-01: the engine is told the room the docks take, once per frame, and gets it back', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const host = document.createElement('div');
      Object.assign(host.style, { position: 'relative', flex: 'none', inlineSize: '1300px', blockSize: '560px', overflow: 'hidden' });
      stage.append(host);
      // What the interface uses of an instance here: the public overlayInsets().
      const told = [];
      const helios = { overlayInsets: (insets) => { told.push(`${insets.left},${insets.right},${insets.top},${insets.bottom}`); } };
      lib.HeliosUI.deprecations = 'silent';
      const ui = new lib.HeliosUI({ preset: 'panels', helios, container: host });
      const events = [];
      ui.element.addEventListener('helios-insets-change', (event) => events.push(event.detail.insets));
      const out = {};
      const read = () => { const { left, right, top, bottom } = ui.insets; return `${left},${right},${top},${bottom}`; };
      await settle();
      // Nothing is docked: the engine keeps its controls 8 pixels from the top and the right.
      out.start = [told.splice(0), read()];
      const free = ui.createPanel({ id: 'free', position: { x: 300, y: 200 } });
      await settle();
      out.free = told.splice(0);
      // Three panels in one task: one call.
      const right = ui.createPanel({ id: 'right', dock: 'top-right', width: 300 });
      const second = ui.createPanel({ id: 'second', dock: 'right', width: 280 });
      const left = ui.createPanel({ id: 'left', dock: 'left', width: 260 });
      out.sameTask = told.length;
      await settle();
      out.sides = [told.splice(0), read()];
      second.setPosition(400, 300);          // a window takes no room
      left.restoreState({ width: 320 });     // wider
      await settle();
      out.changed = told.splice(0);
      right.setDock('left');                 // the right dock is empty: it takes no room
      await settle();
      out.moved = told.splice(0);
      // A row below: its height.
      const below = ui.createPanel({ id: 'below', dock: 'bottom', content: Object.assign(document.createElement('div'), { style: 'block-size: 120px' }) });
      await settle();
      out.below = [told.splice(0).length, ui.insets.bottom === Math.round(ui.element.frame.docks.bottom.getBoundingClientRect().height), ui.insets.bottom > 120];
      below.destroy();
      await settle();
      told.length = 0;
      // What the host covers itself is added.
      out.same = ui.setExtraInsets({ top: 40, left: 10 }) === ui;
      await settle();
      out.extra = told.splice(0);
      ui.setExtraInsets();
      await settle();
      out.plain = told.splice(0);
      // A phone layout that is wider than tall: the sheet stands beside the graph, and takes its width there.
      ui.element.layoutMode = 'phone';
      await settle();
      out.landscape = told.splice(0);
      // Upright, the docks take no room at the sides, and the sheet takes its height below: at most its half limit.
      Object.assign(host.style, { inlineSize: '400px', blockSize: '700px' });
      await settle();
      out.phone = told.splice(0).map((text) => text.split(',').slice(0, 3).join(','));
      out.sheet = [ui.insets.bottom > 0, ui.insets.bottom <= Math.round(700 * 0.46),
        ui.insets.bottom === Math.min(Math.round(ui.element.frame.sheet.getBoundingClientRect().height), ui.element.frame.sheet.halfLimit)];
      ui.element.frame.sheet.setSize('tall');
      await settle();
      out.tall = [ui.element.frame.sheet.getBoundingClientRect().height > ui.element.frame.sheet.halfLimit, ui.insets.bottom === ui.element.frame.sheet.halfLimit];
      told.length = 0;
      Object.assign(host.style, { inlineSize: '1300px', blockSize: '560px' });
      ui.element.layoutMode = 'auto';
      await settle();
      out.desktop = told.splice(0);
      left.destroy();
      right.destroy();
      await settle();
      out.destroyed = told.splice(0);
      out.events = [events.length > 6, events.at(-1)];
      // The interface leaves: the engine has its whole canvas again.
      ui.destroy();
      out.end = told.splice(0);
      free.destroy();
      host.remove();
      lib.HeliosUI.deprecations = 'throw';
      return out;
    });
    expect(result).toEqual({
      start: [['0,8,8,0'], '0,8,8,0'],
      free: [],
      sameTask: 0,
      // The width of the dock at each side, and 8 pixels beside the dock at the right.
      sides: [['260,308,8,0'], '260,308,8,0'],
      changed: ['320,308,8,0'],
      moved: ['320,8,8,0'],
      below: [1, true, true],
      same: true,
      extra: ['330,8,48,0'],
      plain: ['320,8,8,0'],
      landscape: ['0,348,8,0'],
      phone: ['0,8,8'],
      sheet: [true, true, true],
      tall: [true, true],
      desktop: ['320,8,8,0'],
      destroyed: ['0,8,8,0'],
      events: [true, { top: 8, right: 8, bottom: 0, left: 0 }],
      end: ['0,0,0,0'],
    });
  });

  test('what createPanel refuses, and what the options of the interface do', async ({ page }) => {
    await mountInterface(page, { options: { arrangeable: false } });
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      const fails = (run) => { try { run(); return ''; } catch (error) { return `${error.constructor.name}: ${error.message}`; } };
      const out = {};
      out.noId = fails(() => ui.createPanel({ title: 'Nameless' }));
      const first = ui.createPanel({ id: 'notes', title: 'Notes', content: window.__content('notes') });
      out.twice = fails(() => ui.createPanel({ id: 'notes' }));
      out.sameSlug = fails(() => ui.createPanel({ id: 'Notes' }));
      out.arrangeable = [ui.arrangeable, first.element.parentNode.movable, first.element.parentNode.resizable];
      // An interface that is not in the page cannot show a panel yet.
      const loose = new lib.HeliosUI({ preset: 'panels' });
      out.loose = [loose.container, loose.element.isConnected, fails(() => loose.createPanel({ id: 'early' }))];
      loose.destroy();
      // A panel that is closed is not destroyed: it stays registered, and opens again as the element it was.
      const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      let ended = 0;
      const closing = ui.createPanel({ id: 'closing', title: 'Closing', dock: 'right', content: window.__content('closing'), onDestroy: () => { ended += 1; } });
      await settle();
      out.closeButton = closing.element.closable;
      ui.close('closing');
      await settle();
      out.closed = [ended, closing.destroyed, ui.panels.has('closing'), ui.panel('closing'), ui.isOpen('closing'), closing.element.isConnected];
      const again = ui.open('closing');
      await settle();
      out.reopened = [again === closing.element, ui.isOpen('closing'), ui.arrangement.dockOf('closing'), closing.element.opened,
        closing.body.querySelector('.host-content').getClientRects().length > 0, ended];
      closing.destroy();
      out.ended = [ended, closing.destroyed, ui.panels.has('closing'), closing.element.isConnected];
      // destroy() of the interface: every panel ends, and the workspace leaves the page.
      let last = 0;
      ui.createPanel({ id: 'last', onDestroy: () => { last += 1; } });
      ui.destroy();
      ui.destroy();
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      out.destroyed = [last, window.__host.childElementCount, ui.panels.has('notes'), fails(() => ui.createPanel({ id: 'after' }))];
      return out;
    });
    expect(result).toEqual({
      noId: 'TypeError: Helios UI: createPanel needs an id.',
      twice: 'Error: Helios UI: a panel with the id "notes" exists already.',
      sameSlug: 'Error: Helios UI: the panel "Notes" would be registered as "notes", and a panel with that id is registered already. Give it another id.',
      arrangeable: [false, false, false],
      loose: [null, false, 'Error: Helios UI: the interface is not in the page. Give HeliosUI a Helios instance or a container, or place ui.element, before a panel is created.'],
      closeButton: false,
      closed: [0, false, true, undefined, false, false],
      reopened: [true, true, 'right', true, true, 0],
      ended: [1, true, false, false],
      destroyed: [1, 0, false, 'Error: Helios UI: this interface was destroyed.'],
    });
  });

  test('compat-layer-02: the 0.12 members of the panel object work, and say once that they are deprecated', async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 800 });
    await mountInterface(page, { width: 1300 });
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const docks = [];
      const panel = ui.createPanel({ id: 'legacy', title: 'Legacy', content: window.__content('legacy'), dock: 'top-right', width: 300, onDockChange: (facade) => docks.push(facade.id) });
      window.__panel = panel;
      await settle();
      const out = {};
      // With 'throw', a deprecated member throws and names its replacement.
      try { panel.setCollapsed(true); out.thrown = ''; } catch (error) { out.thrown = error.message; }
      out.untouched = panel.element.collapsed;

      lib.HeliosUI.deprecations = 'warn';
      panel.setCollapsed(true);
      panel.setCollapsed(true);
      out.collapsed = [panel.collapsed(), panel.element.collapsed];
      panel.toggleCollapsed();
      out.expanded = panel.collapsed();
      out.place = [panel.dock, panel.width, panel.minWidth, panel.draggable, panel.position, panel.lastFreePosition];
      out.parts = [panel.collapseButton === panel.header.actionElement('collapse'), panel.resizeHandle];
      out.state = panel.serializeState();

      panel.setPosition(50, 70);
      await settle();
      out.moved = [panel.position, panel.element.position];
      panel.setDock('left');
      await settle();
      out.left = panel.position;
      panel.setDock('bottom-left');   // the same side: no change of place
      panel.setDock('free');
      await settle();
      out.freed = [panel.dock, panel.position, panel.lastFreePosition];
      out.docks = [...docks];
      out.ignored = [panel.setZIndex(9), panel.setDockEdgeOverride('left'), panel.setResponsiveMode('compact'), panel.syncDockStyles()];

      out.restored = panel.restoreState({ id: 'legacy', dock: 'free', position: { x: 120, y: 90 }, lastFreePosition: { x: 1, y: 2 }, width: 340, collapsed: true }) === panel;
      await settle();
      out.after = [panel.position, panel.width, panel.collapsed()];
      panel.restoreState({ dock: 'top-right', position: { x: 5, y: 5 }, collapsed: false });
      await settle();
      out.docked = [panel.position, panel.collapsed()];
      return out;
    });
    expect(result.thrown).toBe('[helios-web] panel.setCollapsed() is deprecated and will be removed in 1.0. Use panel.element.collapsed = value. See https://heliosweb.io/docs/ui/migrating');
    expect(result).toMatchObject({
      untouched: false,
      collapsed: [true, true],
      expanded: false,
      // In the dock at the right: its place there is its position, also the last one, for a panel that never floated.
      place: ['right', 300, 240, true, { x: 1300 - 300, y: 0 }, { x: 1300 - 300, y: 0 }],
      parts: [true, null],
      state: { id: 'legacy', dock: 'right', position: { x: 1000, y: 0 }, lastFreePosition: { x: 1000, y: 0 }, width: 300, collapsed: false },
      moved: [{ x: 50, y: 70 }, { x: 50, y: 70 }],
      left: { x: 0, y: 0 },
      // Back in a window, at the place it floated at last.
      freed: ['free', { x: 50, y: 70 }, { x: 50, y: 70 }],
      // To a window, to the dock at the left, to a window again.
      docks: ['legacy', 'legacy', 'legacy'],
      ignored: [undefined, undefined, undefined, undefined],
      restored: true,
      after: [{ x: 120, y: 90 }, 340, true],
      docked: [{ x: 1300 - 340, y: 0 }, false],
    });
    // One notice for each name, however often it is used.
    const notices = watch.warnings.filter((text) => text.startsWith('[helios-web] '));
    expect(notices.filter((text) => text.includes('panel.setCollapsed()'))).toHaveLength(1);
    expect(new Set(notices).size).toBe(notices.length);
    expect(notices.every((text) => text.endsWith('See https://heliosweb.io/docs/ui/migrating'))).toBe(true);
    expect(notices.find((text) => text.includes('panel.setZIndex()'))).toBe('[helios-web] panel.setZIndex() is deprecated and will be removed in 1.0. It does nothing in this version. Use bringToFront() of the window the panel is in. See https://heliosweb.io/docs/ui/migrating');
    for (const name of ['panel.collapsed()', 'panel.toggleCollapsed()', 'panel.dock', 'panel.width', 'panel.minWidth', 'panel.draggable', 'panel.position', 'panel.lastFreePosition', 'panel.collapseButton', 'panel.resizeHandle', 'panel.serializeState()', 'panel.setPosition()', 'panel.setDock()', 'panel.setDockEdgeOverride()', 'panel.setResponsiveMode()', 'panel.syncDockStyles()', 'panel.restoreState()']) {
      expect(notices.filter((text) => text.startsWith(`[helios-web] ${name} is deprecated`)), name).toHaveLength(1);
    }

    // 'silent' logs nothing, for a name that was not used yet either.
    const before = watch.warnings.length;
    await page.evaluate(() => {
      const { lib } = window.__ui;
      lib.HeliosUI.deprecations = 'silent';
      const host = document.createElement('div');
      Object.assign(host.style, { position: 'relative', inlineSize: '400px', blockSize: '300px' });
      window.__ui.stage.append(host);
      const ui = new lib.HeliosUI({ preset: 'panels', container: host, allowDrag: false });
      const movable = ui.arrangeable;
      ui.destroy();
      host.remove();
      lib.HeliosUI.deprecations = 'throw';
      return movable;
    });
    expect(watch.warnings.length).toBe(before);
  });

  test('the 0.12 options are read: allowDrag, persistenceIndicators and labelColumn apply and say once that they are deprecated; an unknown option is named once', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const host = document.createElement('div');
      Object.assign(host.style, { inlineSize: '400px', blockSize: '300px' });   // not positioned
      window.__ui.stage.append(host);
      lib.HeliosUI.deprecations = 'warn';
      const ui = new lib.HeliosUI({ preset: 'panels', container: host, allowDrag: false, persistenceIndicators: false, styles: 'default', marks: true, labelColumn: 120, lab: 1 });
      const again = new lib.HeliosUI({ preset: 'panels', container: host, persistenceIndicators: false, lab: 2 });
      await Promise.all([ui.ready, again.ready]);
      const out = [ui.arrangeable, again.arrangeable, host.querySelectorAll('helios-workspace').length,
        [ui.element.marks, again.element.marks, ui.element.labelColumn, getComputedStyle(ui.element).getPropertyValue('--helios-ui-label-col').trim()]];
      ui.destroy();
      again.destroy();
      lib.HeliosUI.deprecations = 'throw';
      let thrown = '';
      try { new lib.HeliosUI({ preset: 'panels', container: host, allowDrag: true }); } catch (error) { thrown = error.message; }
      out.push(thrown, host.childElementCount);
      host.remove();
      return out;
    });
    expect(result).toEqual([false, true, 2, [true, false, '120px', '120px'], '[helios-web] The option allowDrag of HeliosUI is deprecated and will be removed in 1.0. Use arrangeable. See https://heliosweb.io/docs/ui/migrating', 0]);
    expect(watch.warnings.filter((text) => text.includes('is not applied in this version'))).toEqual([
      'Helios UI: the option "lab" of HeliosUI is not applied in this version of the interface.',
    ]);
    expect(watch.warnings.filter((text) => text.startsWith('[helios-web] The option'))).toEqual([
      '[helios-web] The option allowDrag of HeliosUI is deprecated and will be removed in 1.0. Use arrangeable. See https://heliosweb.io/docs/ui/migrating',
      '[helios-web] The option persistenceIndicators of HeliosUI is deprecated and will be removed in 1.0. Use marks. See https://heliosweb.io/docs/ui/migrating',
      '[helios-web] The option labelColumn of HeliosUI is deprecated and will be removed in 1.0. Use the token --helios-ui-label-col. See https://heliosweb.io/docs/ui/migrating',
    ]);
    expect(watch.warnings.filter((text) => text.includes('not positioned'))).toHaveLength(1);
  });

  test('a workspace written in a page is the scope of its content, and a subclass is a workspace', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const host = document.createElement('div');
      Object.assign(host.style, { position: 'relative', inlineSize: '700px', blockSize: '400px' });
      host.innerHTML = '<helios-workspace theme="light" layout-mode="phone"></helios-workspace>';
      stage.append(host);
      const workspace = host.firstElementChild;
      const store = new lib.MemorySettings({ 'demo.on': { type: 'boolean', default: false } });
      workspace.settings = store;
      workspace.strings = { 'window.untitled': 'No title' };
      await settle();
      const frame = lib.HeliosWindow.open(workspace, lib.createElement(document, lib.HeliosSwitch, { key: 'demo.on' }), { x: 20, y: 20 });
      await settle();
      const out = {
        written: [workspace instanceof lib.HeliosWorkspace, workspace.theme, workspace.getAttribute('data-helios-theme'), workspace.getAttribute('data-layout'), workspace.store === store],
        window: [workspace.contains(frame), document.getElementById(frame.getAttribute('aria-labelledby')).textContent, lib.contextOf(frame, 'settings') === store],
      };
      // Taken out and put back: it provides again.
      workspace.remove();
      await settle();
      out.out = [workspace.overlay, workspace.themeManager, workspace.layout];
      host.append(workspace);
      await settle();
      out.back = [workspace.getAttribute('data-helios-theme'), workspace.layout.mode, lib.contextOf(workspace, 'overlay') === workspace.overlay];

      class LabWorkspace extends lib.HeliosWorkspace {
        static tag = 'lab-workspace';
      }
      lib.defineElement(LabWorkspace);
      const lab = new LabWorkspace();
      lab.theme = 'dark';
      host.append(lab);
      await settle();
      out.subclass = [lab.classList.contains('helios-workspace'), lab.classList.contains('lab-workspace'), getComputedStyle(lab).position, lab.getAttribute('data-helios-theme'), lib.contextOf(lab, 'overlay') === lab.overlay];
      host.remove();
      return out;
    });
    expect(result).toEqual({
      written: [true, 'light', 'light', 'phone', true],
      window: [true, 'No title', true],
      out: [null, null, null],
      back: ['light', 'phone', true],
      subclass: [true, true, 'absolute', 'dark', true],
    });
  });
});
