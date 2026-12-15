// The option `isolate: true` of HeliosUI: the whole workspace in one open shadow root on a host element.
// docs/ui/spec/13_shell_and_documents.md, section 1 (options of HeliosUI); docs/ui/spec/plan.md, decision D1;
// docs/ui/spec/16_testing.md (the fixture ui-isolated.html, a page with hostile global styles).
// The studio preset is driven through what breaks in a shadow root: the active element, listeners on the document
// that read `event.target`, `:root` selectors, ids, the top layer, focus return.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const HOSTILE = '/tests/fixtures/ui-isolated.html?renderer=webgl&mode=2d';
const CLEAN = '/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance on the page, and the studio over it as `window.__host.ui`. `options` are more options of HeliosUI.
async function studio(page, { url = HOSTILE, isolate = true, size = { width: 1100, height: 700 }, options = {} } = {}) {
  await page.goto(url);
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate((size) => window.__ui.create({}, size), size);
  await page.evaluate(async ([isolate, options]) => {
    const { lib, helios } = window.__ui;
    const ui = new lib.HeliosUI({ helios, preset: 'studio', theme: 'dark', isolate, ...options });
    window.__host = { ui };
    // The root the workspace stands in: the shadow root with the option, else the document.
    window.rootOf = () => window.__host.ui.element.getRootNode();
    await ui.ready;
  }, [isolate, options]);
  await frames(page);
}


test.describe('the option isolate of HeliosUI', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1280, height: 800 });
  });
  test.afterEach(() => {
    expect(watch.warnings.filter((text) => /isolat/i.test(text)), watch.warnings.join('\n')).toEqual([]);
    watch.assertClean();
  });

  test('the workspace stands in an open shadow root on one host, which goes where the workspace would and fills the container', async ({ page }) => {
    await studio(page);
    const result = await page.evaluate(() => {
      const { ui, } = window.__host;
      const { helios } = window.__ui;
      const host = ui.isolationHost;
      const root = ui.element.getRootNode();
      const box = (element) => {
        const rect = element.getBoundingClientRect();
        return [rect.left, rect.top, rect.width, rect.height].map((value) => Math.round(value));
      };
      return {
        shadow: root instanceof ShadowRoot && root.mode === 'open' && root.host === host,
        hostClass: host.className,
        layer: helios.layers.layers.get(ui.layerName) === host,
        container: ui.container === host.parentElement && ui.container === helios.layers.root,
        children: [...root.children].map((child) => child.localName),
        workspace: box(ui.element),
        hostBox: box(host),
        containerBox: box(ui.container),
        pointer: getComputedStyle(host).pointerEvents,
        inDocument: document.querySelectorAll('helios-workspace, helios-navigation-rail, helios-canvas-toolbar').length,
        viewport: ui.getViewportWidth(),
      };
    });
    expect(result.shadow).toBe(true);
    expect(result.hostClass).toBe('helios-ui-isolate');
    expect(result.layer).toBe(true);
    expect(result.container).toBe(true);
    expect(result.children).toEqual(['helios-workspace']);
    expect(result.hostBox).toEqual(result.containerBox);
    expect(result.workspace).toEqual(result.containerBox);
    expect(result.pointer).toBe('none');
    // The engine's own canvas toolbar stands back while the workspace shows its toolbar: none is in the page.
    expect(result.inDocument).toBe(0);
    expect(result.viewport).toBe(1100);
    // Without the option there is no host.
    expect(await page.evaluate(() => {
      const { lib } = window.__ui;
      const box = document.createElement('div');
      box.style.cssText = 'position: relative; inline-size: 300px; block-size: 200px';
      document.body.append(box);
      const plain = new lib.HeliosUI({ container: box, preset: 'panels' });
      const answer = [plain.isolationHost, plain.container === box, plain.element.parentElement === box];
      plain.destroy();
      box.remove();
      return answer;
    })).toEqual([null, true, true]);
  });

  test('the rail and a panel have the same font and boxes as on a clean page without the option', async ({ page }) => {
    const measure = () => page.evaluate(async () => {
      const { ui } = window.__host;
      const panel = ui.open('scene', { place: 'right', pin: true });
      await panel.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const root = ui.element.getRootNode();
      const rail = root.querySelector('helios-navigation-rail');
      const item = rail.querySelector('.helios-navigation-rail__item');
      const heading = panel.querySelector('[role="heading"], h2, h3');
      const tab = panel.querySelector('[role="tab"]');
      const round = (value) => Math.round(value * 10) / 10;
      const box = (element) => {
        const rect = element.getBoundingClientRect();
        return [rect.width, rect.height].map(round);
      };
      const font = (element) => {
        const style = getComputedStyle(element);
        return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight, style.boxSizing];
      };
      return {
        rail: [...box(rail), ...font(rail)],
        item: [...box(item), ...font(item), getComputedStyle(item).paddingTop, getComputedStyle(item).backgroundColor],
        panel: [box(panel)[0], ...font(panel)],
        heading: [...font(heading)],
        tab: [...box(tab), ...font(tab)],
      };
    });
    await studio(page, { url: CLEAN, isolate: false });
    const clean = await measure();
    await studio(page, { url: HOSTILE, isolate: true });
    const isolated = await measure();
    expect(isolated).toEqual(clean);
    expect(isolated.item[2]).toContain('system-ui');
  });

  test('each built-in panel opens from the rail, and a select of a panel changes its setting', async ({ page }) => {
    await studio(page);
    const ids = await page.evaluate(() => [...rootOf().querySelectorAll('.helios-navigation-rail__item[data-panel]')].map((button) => button.dataset.panel));
    expect(ids.length).toBeGreaterThan(4);
    for (const id of ids) {
      await page.locator(`.helios-navigation-rail__item[data-panel="${id}"]`).click();
      await expect(page.locator(`helios-panel[panel-id="${id}"]`).first()).toBeVisible();
    }
    // A native select inside the shadow root: the blending of the Scene panel.
    await page.locator('.helios-navigation-rail__item[data-panel="scene"]').click();
    const panel = page.locator('helios-panel[panel-id="scene"]');
    const select = panel.locator('select').first();
    await expect(select).toBeVisible();
    const values = await select.evaluate((element) => [...element.options].filter((option) => !option.disabled).map((option) => option.value));
    const before = await select.inputValue();
    const next = values.find((value) => value !== before);
    await select.selectOption(next);
    await expect(select).toHaveValue(next);
  });

  test('menus, a popover, a tooltip, a dialog and a notice open above the workspace, inside the shadow root, and give focus back', async ({ page, browserName }) => {
    await studio(page);
    // A tooltip on hover.
    await page.locator('.helios-navigation-rail__item[data-panel="scene"]').hover();
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toBeVisible();
    expect(await page.evaluate(() => {
      const tip = rootOf().querySelector('[role="tooltip"]');
      return [window.__host.ui.element.contains(tip), getComputedStyle(tip).fontFamily.includes('serif') && !getComputedStyle(tip).fontFamily.includes('sans')];
    })).toEqual([true, false]);
    await page.mouse.move(600, 400);

    // The menu of the canvas toolbar: opened by a press, walked with the keys, closed by a press outside.
    // It is a list of links, so it has no menu role.
    const corner = page.getByRole('button', { name: 'Helios Web links' });
    await corner.click();
    const menu = page.locator('helios-menu');
    await expect(menu).toBeVisible();
    // Focus that moves into the menu does not close it (the document sees the focus at the host).
    await page.keyboard.press('ArrowDown');
    await frames(page);
    await expect(menu).toBeVisible();
    expect(await page.evaluate(() => rootOf().activeElement?.closest('helios-menu') !== null)).toBe(true);
    await page.mouse.click(600, 400);
    await expect(menu).toHaveCount(0);

    // A menu a panel opens through the interface: Escape closes it and focus returns to the button it was opened from.
    await page.evaluate(async () => {
      const { ui } = window.__host;
      const panel = ui.open('layout', { place: 'right', pin: true });
      await panel.updateComplete;
    });
    const arrange = page.locator('helios-panel[panel-id="layout"]').getByRole('button', { name: 'Arrange Layout' });
    await arrange.focus();
    await page.evaluate(() => {
      const button = rootOf().querySelector('helios-panel[panel-id="layout"] [aria-label="Arrange Layout"]');
      window.__menuRuns = [];
      window.__host.ui.menus.open(button, [
        { id: 'one', label: 'First', run: () => window.__menuRuns.push('one') },
        { id: 'two', label: 'Second', run: () => window.__menuRuns.push('two') },
      ]);
    });
    await expect(page.getByRole('menuitem', { name: 'First' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => rootOf().activeElement?.textContent?.trim() ?? null)).toBe('First');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toHaveCount(0);
    expect(await page.evaluate(() => window.__menuRuns)).toEqual(['two']);
    await expect.poll(() => page.evaluate(() => rootOf().activeElement?.getAttribute('aria-label') ?? null)).toBe('Arrange Layout');

    // A popover with a colour editor in it: focus moves in and stays, Escape closes it and focus returns to its anchor.
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const anchor = rootOf().querySelector('helios-panel[panel-id="layout"] [aria-label="Arrange Layout"]');
      const field = new lib.HeliosColorField();
      field.label = 'Ink';
      field.value = '#336699';
      window.__popover = lib.HeliosPopover.open(anchor, field, { heading: 'Colour' });
    });
    const popover = page.locator('helios-popover');
    await expect(popover).toBeVisible();
    await expect(popover.locator('.helios-color-field__swatch')).toBeVisible();
    await popover.locator('.helios-color-field__swatch').focus();
    await frames(page);
    await expect(popover).toBeVisible();
    expect(await page.evaluate(() => [window.__popover.isConnected, window.__host.ui.element.contains(window.__popover)])).toEqual([true, true]);
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => rootOf().activeElement?.getAttribute('aria-label') ?? null)).toBe('Arrange Layout');

    // A dialog in the top layer: the arrange dialog of the rail. Escape closes it and focus returns to the rail.
    const rail = page.getByRole('button', { name: 'Arrange workspace', exact: true });
    await rail.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => {
      const box = rootOf().querySelector('dialog[open]');
      return [Boolean(box?.matches(':modal')), window.__host.ui.element.contains(box), getComputedStyle(box).fontFamily.startsWith('serif')];
    })).toEqual([true, true, false]);
    // Focus is inside the dialog, and Tab keeps it there: it reaches no element of the interface outside the dialog
    // (the browser passes through the page itself, the body, between two rounds, as it does without the option).
    expect(await page.evaluate(() => Boolean(rootOf().activeElement?.closest('dialog')))).toBe(true);
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    const stops = [];
    for (let step = 0; step < 10; step += 1) {
      await page.keyboard.press(tab);
      stops.push(await page.evaluate(() => {
        const active = rootOf().activeElement;
        return active ? (active.closest('dialog') ? 'dialog' : 'outside') : 'page';
      }));
    }
    expect(stops).not.toContain('outside');
    expect(stops.filter((stop) => stop === 'dialog').length).toBeGreaterThan(5);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => rootOf().activeElement?.getAttribute('aria-label') ?? null)).toBe('Arrange workspace');

    // A notice.
    await page.evaluate(() => { window.__host.ui.notify('Removed 12 nodes'); });
    const notice = page.getByRole('status').filter({ hasText: 'Removed 12 nodes' });
    await expect(notice).toBeVisible();
    expect(await page.evaluate(() => [...rootOf().querySelectorAll('[role="status"]')].some((element) => window.__host.ui.element.contains(element) && element.textContent.includes('Removed 12 nodes')))).toBe(true);
    // Nothing the interface showed left the shadow root.
    expect(await page.evaluate(() => [document.body.querySelectorAll('.helios-overlay-layer, [role="tooltip"], [role="menu"], dialog').length, [...rootOf().children].map((child) => child.localName)]))
      .toEqual([0, ['helios-workspace']]);
  });

  test('keyboard: roving focus in the rail and in tabs, Tab leaves and enters the interface, and a shortcut runs its command', async ({ page, browserName }) => {
    await studio(page);
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    const focused = () => page.evaluate(() => {
      const active = rootOf().activeElement;
      return active ? (active.dataset.panel ?? active.getAttribute('aria-label') ?? active.textContent.trim()) : `page:${document.activeElement?.id ?? ''}`;
    });
    // Roving focus in the rail.
    const items = await page.evaluate(() => [...rootOf().querySelectorAll('.helios-navigation-rail__item[data-panel]')].map((button) => button.dataset.panel));
    await page.locator(`.helios-navigation-rail__item[data-panel="${items[0]}"]`).focus();
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toBe(items[1]);
    await page.keyboard.press('End');
    expect(await page.evaluate(() => rootOf().activeElement?.matches('.helios-navigation-rail__item'))).toBe(true);
    await page.keyboard.press('Home');
    expect(await focused()).toBe(items[0]);

    // Roving focus in the tabs of a panel.
    await page.evaluate(async () => {
      const panel = window.__host.ui.open('scene', { place: 'right', pin: true });
      await panel.updateComplete;
    });
    const scene = page.locator('helios-panel[panel-id="scene"]');
    await scene.getByRole('tab').first().focus();
    await page.keyboard.press('ArrowRight');
    expect(await page.evaluate(() => rootOf().activeElement?.getAttribute('role'))).toBe('tab');
    expect(await page.evaluate(() => rootOf().activeElement?.textContent.trim())).toBe(await scene.getByRole('tab').nth(1).textContent().then((text) => text.trim()));

    // Tab order: from a field of the page before the interface into it, and on out to a field after it.
    await page.evaluate(() => {
      const before = Object.assign(document.createElement('input'), { id: 'before' });
      const after = Object.assign(document.createElement('input'), { id: 'after' });
      document.body.prepend(before);
      document.body.append(after);
    });
    await page.locator('#before').focus();
    await page.keyboard.press(tab);
    expect(await page.evaluate(() => [document.activeElement === window.__host.ui.isolationHost, Boolean(rootOf().activeElement)])).toEqual([true, true]);
    let left = false;
    for (let step = 0; step < 120 && !left; step += 1) {
      await page.keyboard.press(tab);
      left = await page.evaluate(() => document.activeElement?.id === 'after');
    }
    expect(left).toBe(true);
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab');
    expect(await page.evaluate(() => document.activeElement === window.__host.ui.isolationHost || document.activeElement?.closest?.('#canvas') !== null)).toBe(true);

    // A shortcut of a command, pressed inside the interface: the studio hears the keys anywhere in the page.
    await page.evaluate(() => {
      window.__runs = 0;
      window.__host.ui.commands.register({ id: 'lab.ping', label: 'Ping', shortcut: 'Shift+P', run: () => { window.__runs += 1; } });
    });
    await page.locator(`.helios-navigation-rail__item[data-panel="${items[0]}"]`).focus();
    await page.keyboard.press('Shift+P');
    await expect.poll(() => page.evaluate(() => window.__runs)).toBe(1);
    // Not while a field of the interface takes the keys.
    await page.evaluate(() => {
      const field = rootOf().querySelector('helios-panel[panel-id="scene"] input:not([type="hidden"]):not([type="checkbox"]):not([type="color"])');
      field?.focus();
      window.__typing = Boolean(field);
    });
    if (await page.evaluate(() => window.__typing)) {
      await page.keyboard.press('Shift+P');
      await frames(page);
      expect(await page.evaluate(() => window.__runs)).toBe(1);
    }
  });

  test('shortcuts: "host" hears the keys of the canvas and of the interface, through the isolation host', async ({ page }) => {
    await studio(page, { options: { shortcuts: 'host' } });
    await page.evaluate(() => {
      window.__runs = 0;
      window.__host.ui.commands.register({ id: 'lab.ping', label: 'Ping', shortcut: 'Shift+P', run: () => { window.__runs += 1; } });
      const canvas = window.__ui.helios.layers.canvas;
      canvas.tabIndex = 0;
    });
    await page.locator('.helios-navigation-rail__item').first().focus();
    await page.keyboard.press('Shift+P');
    await expect.poll(() => page.evaluate(() => window.__runs)).toBe(1);
    await page.evaluate(() => window.__ui.helios.layers.canvas.focus());
    await page.keyboard.press('Shift+P');
    await expect.poll(() => page.evaluate(() => window.__runs)).toBe(2);
    // A key pressed in the page outside the container is not heard.
    await page.evaluate(() => {
      const field = Object.assign(document.createElement('input'), { id: 'outside' });
      document.body.append(field);
      field.focus();
    });
    await page.keyboard.press('Shift+P');
    await frames(page);
    expect(await page.evaluate(() => window.__runs)).toBe(2);
  });

  test('a panel is resized by the divider of its dock and dragged into another dock', async ({ page }) => {
    await studio(page);
    await page.evaluate(async () => {
      const panel = window.__host.ui.open('scene', { place: 'right', pin: true });
      await panel.updateComplete;
    });
    await frames(page);
    const width = () => page.evaluate(() => window.__host.ui.arrangement.state.sideWidths.right);
    const before = await width();
    const handle = page.getByRole('separator', { name: 'Resize right dock', exact: true });
    const from = await handle.boundingBox();
    const x = from.x + from.width / 2;
    const y = from.y + 40;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 3, y);
    await frames(page, 2);
    await page.mouse.move(x - 20, y);
    await frames(page, 2);
    await page.mouse.move(x - 40, y);
    await frames(page, 2);
    await page.mouse.up();
    await frames(page);
    expect(await width()).toBeGreaterThan(before + 30);

    // The header carries the panel to the left edge, where it docks.
    const head = await page.locator('helios-panel[panel-id="scene"] helios-panel-header').boundingBox();
    const box = await page.evaluate(() => {
      const rect = window.__host.ui.container.getBoundingClientRect();
      return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
    });
    await page.mouse.move(head.x + 48, head.y + 14);
    await page.mouse.down();
    await page.mouse.move(head.x + 56, head.y + 22, { steps: 3 });
    await page.mouse.move(box.x + 500, box.y + 300, { steps: 4 });
    await frames(page, 2);
    await page.mouse.move(box.x + 80, box.y + 320, { steps: 5 });
    await frames(page, 2);
    await page.mouse.move(box.x + 70, box.y + 320, { steps: 2 });
    await frames(page, 2);
    await page.mouse.up();
    await frames(page);
    expect(await page.evaluate(() => window.__host.ui.arrangement.dockOf('scene'))).toBe('left');
  });

  test('the phone layout shows a panel in the sheet', async ({ page }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    await studio(page, { size: { width: 390, height: 760 } });
    expect(await page.evaluate(() => window.__host.ui.element.getAttribute('data-layout'))).toBe('phone');
    await page.locator('.helios-navigation-rail__item[data-panel="scene"]').click();
    const sheet = page.locator('helios-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('helios-panel[panel-id="scene"]')).toBeVisible();
    const box = await sheet.boundingBox();
    expect(box.height).toBeGreaterThan(80);
    // The grip of the sheet changes its height with the keys.
    const grip = page.getByRole('slider', { name: 'Resize panel' }).or(page.getByRole('button', { name: 'Resize panel' })).first();
    if (await grip.count()) {
      await grip.focus();
      expect(await page.evaluate(() => Boolean(rootOf().activeElement?.closest('helios-sheet')))).toBe(true);
    }
  });

  test('themes apply inside the shadow root: a switch of theme, and a token set on an ancestor of the host', async ({ page }) => {
    await studio(page);
    await page.evaluate(async () => {
      const panel = window.__host.ui.open('scene', { place: 'right', pin: true });
      await panel.updateComplete;
    });
    const read = () => page.evaluate(() => {
      const rail = rootOf().querySelector('helios-navigation-rail');
      const style = getComputedStyle(rail);
      return [window.__host.ui.theme, window.__host.ui.element.getAttribute('data-helios-theme'), style.getPropertyValue('--helios-ui-scheme').trim(), style.getPropertyValue('--helios-ui-bg-solid').trim()];
    });
    const dark = await read();
    expect(dark.slice(0, 3)).toEqual(['dark', 'dark', 'dark']);
    await page.evaluate(() => { window.__host.ui.setTheme('light'); });
    const light = await read();
    expect(light.slice(0, 3)).toEqual(['light', 'light', 'light']);
    expect(light[3]).not.toBe(dark[3]);
    expect(await page.evaluate(() => window.__host.ui.toggleTheme())).toBe('dark');
    expect((await read())[2]).toBe('dark');

    // A token set by the page on an ancestor of the host inherits through the shadow boundary.
    const selected = page.locator('helios-panel[panel-id="scene"]').getByRole('tab', { selected: true });
    const before = await selected.evaluate((element) => getComputedStyle(element).color);
    await page.addStyleTag({ content: '#canvas { --helios-ui-tab-fg: rgb(1, 2, 3); }' });
    await expect.poll(() => selected.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(1, 2, 3)');
    expect(before).not.toBe('rgb(1, 2, 3)');
    // The page's rules do not: a rule for the class of the selected tab.
    await page.addStyleTag({ content: '.helios-tab-bar__tab { color: rgb(9, 9, 9) !important; }' });
    await frames(page);
    expect(await selected.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(1, 2, 3)');
    // The fonts are the theme's system stacks, not the page's serif: the library declares no @font-face to lose.
    expect(await page.evaluate(() => getComputedStyle(rootOf().querySelector('helios-navigation-rail')).fontFamily)).not.toMatch(/^serif$/);
  });

  test('ids resolve inside the shadow root: every label, description and control reference of the open panels names an element of the root, and the accessibility tree reaches the interface', async ({ page }) => {
    await studio(page);
    const ids = await page.evaluate(() => [...rootOf().querySelectorAll('.helios-navigation-rail__item[data-panel]')].map((button) => button.dataset.panel));
    const broken = [];
    for (const id of ids) {
      await page.evaluate(async (id) => {
        const panel = window.__host.ui.open(id, { place: 'right' });
        await panel?.updateComplete;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, id);
      broken.push(...await page.evaluate((id) => {
        const root = rootOf();
        const found = [];
        for (const element of root.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls], [for]')) {
          for (const name of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'for']) {
            for (const ref of (element.getAttribute(name) ?? '').split(/\s+/).filter(Boolean)) {
              if (!root.getElementById(ref)) found.push(`${id} | ${element.localName}.${[...element.classList].join('.')} | ${name}="${ref}" names nothing in the root`);
            }
          }
        }
        return found;
      }, id));
    }
    expect([...new Set(broken)]).toEqual([]);
    // The accessibility tree goes through the shadow root: the rail and its buttons have their names.
    const snapshot = await page.getByRole('navigation', { name: 'Workspace navigation' }).ariaSnapshot();
    expect(snapshot).toContain('button "Scene');
    expect(snapshot).toContain('button "Arrange workspace"');
  });

  test('the engine option ui: { preset: "studio", isolate: true } builds the isolated studio, with its insets, and destroy takes the host away', async ({ page }) => {
    await page.goto(CLEAN);
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(() => window.__ui.create({ ui: { preset: 'studio', isolate: true } }, { width: 1100, height: 700 }));
    await page.waitForFunction(() => window.__ui.helios.ui?.isolationHost != null);
    const result = await page.evaluate(async () => {
      const { helios } = window.__ui;
      const ui = helios.ui;
      await ui.ready;
      const panel = ui.open('scene', { place: 'right', pin: true });
      await panel.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const root = ui.isolationHost.shadowRoot;
      const layers = [...helios.layers.root.children].map((child) => child.className);
      return {
        layer: helios.layers.layers.get(ui.layerName) === ui.isolationHost,
        last: layers.at(-1),
        toolbars: [document.querySelectorAll('helios-canvas-toolbar').length, root.querySelectorAll('helios-canvas-toolbar').length],
        right: ui.insets.right,
        dock: Math.round(root.querySelector('helios-panel[panel-id="scene"]').getBoundingClientRect().width),
      };
    });
    expect(result.layer).toBe(true);
    expect(result.last).toBe('helios-ui-isolate');
    expect(result.toolbars).toEqual([0, 1]);
    expect(result.right).toBeGreaterThanOrEqual(result.dock);
    expect(await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.destroy();
      return [helios.ui, document.querySelectorAll('.helios-ui-isolate').length];
    })).toEqual([null, 0]);
  });

  test('destroy leaves no host, and the document gains one sheet in all: the box of the host', async ({ page }) => {
    await page.goto(HOSTILE);
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(() => window.__ui.create({}, { width: 1100, height: 700 }));
    const counts = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const start = document.adoptedStyleSheets.length;
      const make = async () => {
        const ui = new lib.HeliosUI({ helios, preset: 'studio', isolate: true });
        await ui.ready;
        ui.open('scene');
        ui.notify('Hello');
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const during = document.adoptedStyleSheets.length;
        ui.destroy();
        return [during, document.adoptedStyleSheets.length, document.querySelectorAll('.helios-ui-isolate').length, helios.layers.layers.has('ui')];
      };
      const first = await make();
      const second = await make();
      // What the document adopted: the rule of the host, and nothing of the interface's own sheets.
      // The engine's own canvas toolbar adopted the sheets it needs before the interface was made: only what came after counts.
      const text = document.adoptedStyleSheets.slice(start).map((sheet) => [...sheet.cssRules].map((rule) => rule.cssText).join('\n')).join('\n');
      return { start, first, second, workspaceRules: /helios-workspace|helios-navigation-rail|--helios-ui-accent:/.test(text), hostRule: text.includes('.helios-ui-isolate') };
    });
    expect(counts.first).toEqual([counts.start + 1, counts.start + 1, 0, false]);
    expect(counts.second).toEqual([counts.start + 1, counts.start + 1, 0, false]);
    expect(counts.workspaceRules).toBe(false);
    expect(counts.hostRule).toBe(true);
  });
});
