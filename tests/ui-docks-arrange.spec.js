// The arrange dialog of a panel, and named arrangements: docs/ui/spec/07_docks_and_arrangement.md, sections 8 and 9.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';
import { boxes, frames, mountWorkspace, panelOf } from './ui-docks-helpers.js';

const near = (actual, expected, tolerance = 1) => expect(Math.abs(actual - expected), `${actual} is near ${expected}`).toBeLessThanOrEqual(tolerance);

// Where each open panel is, and whether it is pinned.
const places = (page) => page.evaluate(() => Object.fromEntries(window.__model.openKeys().map((key) => {
  const state = window.__model.panel(key);
  return [key, [window.__model.dockOf(key), state.tab ?? null, Boolean(state.pinned)]];
})));

const dialogOf = (page) => page.locator('#box helios-dialog');

// Opens the arrange dialog of a panel with its header button.
async function arrange(page, id, name) {
  await panelOf(page, id).getByRole('button', { name: `Arrange ${name}`, exact: true }).click();
  await expect(dialogOf(page).getByRole('heading', { name, exact: true })).toBeVisible();
  return dialogOf(page);
}

test.describe('the arrange dialog of a panel, and named arrangements', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1600, height: 1300 });
  });
  test.afterEach(() => watch.assertClean());

  test('docks-arrange-01, -02: a place moves the panel, pins it and closes the dialog; the place it is in is the one checked', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => window.__ws.open('mapping'));
    await frames(page);
    expect(await places(page)).toEqual({ mapping: ['right', 'main', false] });

    let dialog = await arrange(page, 'mapping', 'Mapping & style');
    const names = ['Attach left', 'Attach right', 'Attach above graph', 'Attach below graph', 'Float on canvas'];
    const checked = async () => {
      const out = [];
      for (const name of names) out.push(await dialog.getByRole('radio', { name, exact: true }).getAttribute('aria-checked'));
      return out;
    };
    await expect(dialog.getByRole('radiogroup', { name: 'Place' })).toBeVisible();
    expect(await checked()).toEqual(['false', 'true', 'false', 'false', 'false']);
    // Each choice is at least 42 pixels high, and they lie in two columns.
    const sizes = await dialog.locator('.helios-dock-choices__option').evaluateAll((options) => options.map((option) => {
      const box = option.getBoundingClientRect();
      return [Math.round(box.left), Math.round(box.height)];
    }));
    expect(sizes.every(([, height]) => height >= 42)).toBe(true);
    expect(new Set(sizes.map(([left]) => left)).size).toBe(2);

    await dialog.getByRole('radio', { name: 'Attach below graph', exact: true }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await frames(page);
    expect(await places(page)).toEqual({ mapping: ['bottom', 'main', true] });
    const below = await boxes(page);
    near(below.panels.mapping.bottom, 900);
    near(below.panels.mapping.top, below.bottom.top);

    dialog = await arrange(page, 'mapping', 'Mapping & style');
    expect(await checked()).toEqual(['false', 'false', 'false', 'true', 'false']);
    await dialog.getByRole('radio', { name: 'Attach right', exact: true }).click();
    await frames(page);
    expect((await places(page)).mapping[0]).toBe('right');
    near((await boxes(page)).panels.mapping.right, 1440);

    dialog = await arrange(page, 'mapping', 'Mapping & style');
    await dialog.getByRole('radio', { name: 'Float on canvas', exact: true }).click();
    await frames(page);
    expect((await places(page)).mapping[0]).toBe('float');
    expect(await page.evaluate(() => Boolean(window.__ws.panel('mapping').closest('helios-window')))).toBe(true);

    // The place it is in already: the dialog closes, and the panel is pinned.
    await page.evaluate(() => { window.__model.setPinned('mapping', false); });
    dialog = await arrange(page, 'mapping', 'Mapping & style');
    expect(await checked()).toEqual(['false', 'false', 'false', 'false', 'true']);
    await dialog.getByRole('radio', { name: 'Float on canvas', exact: true }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    expect(await places(page)).toEqual({ mapping: ['float', 'main', true] });
  });

  test('docks-arrange-03: the size slider has the limits of the dock, and the dock follows as it moves', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => window.__ws.open('layout', { pin: true }));
    await frames(page);
    let dialog = await arrange(page, 'layout', 'Layout');
    await expect(dialog.getByRole('heading', { name: 'Width', exact: true })).toBeVisible();
    let slider = dialog.getByRole('slider', { name: 'Dock width', exact: true });
    expect([await slider.getAttribute('aria-valuemin'), await slider.getAttribute('aria-valuemax'), await slider.getAttribute('aria-valuenow')]).toEqual(['240', '650', '322']);
    // The dock follows each step, with the dialog open.
    await slider.focus();
    const seen = [];
    for (let step = 0; step < 3; step += 1) {
      await page.keyboard.press('ArrowRight');
      await frames(page, 2);
      seen.push(await page.evaluate(() => [window.__model.state.sideWidths.right, Math.round(window.__ws.frame.docks.right.getBoundingClientRect().width)]));
    }
    expect(seen.map(([model]) => model)).toEqual([seen[0][0], seen[0][0] + (seen[1][0] - seen[0][0]), seen[2][0]]);
    expect(seen[2][0]).toBeGreaterThan(322);
    for (const [model, drawn] of seen) expect(drawn).toBe(model);
    await page.keyboard.press('End');
    await frames(page, 2);
    expect(await page.evaluate(() => window.__model.state.sideWidths.right)).toBe(650);
    await page.keyboard.press('Home');
    await frames(page, 2);
    expect(await page.evaluate(() => [window.__model.state.sideWidths.right, Math.round(window.__ws.frame.docks.right.getBoundingClientRect().width)])).toEqual([240, 240]);
    await expect(dialogOf(page)).toHaveCount(1);
    // The slider may show its hint while it has the focus, and Escape closes the topmost overlay only:
    // the hint first. The close button closes the dialog whatever is shown.
    await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
    await expect(dialogOf(page)).toHaveCount(0);

    // In a row: the height, from 96 to the limit of the row; and the two corners.
    await page.evaluate(() => window.__model.move('layout', 'bottom'));
    await frames(page, 4);
    dialog = await arrange(page, 'layout', 'Layout');
    await expect(dialog.getByRole('heading', { name: 'Height', exact: true })).toBeVisible();
    slider = dialog.getByRole('slider', { name: 'Dock height', exact: true });
    const limit = await page.evaluate(() => window.__ws.frame.docks.bottom.limits);
    expect([Number(await slider.getAttribute('aria-valuemin')), Number(await slider.getAttribute('aria-valuemax'))]).toEqual(limit);
    expect(limit[0]).toBe(96);
    const before = await page.evaluate(() => Math.round(window.__ws.frame.docks.bottom.getBoundingClientRect().height));
    expect(Number(await slider.getAttribute('aria-valuenow'))).toBe(before);
    await slider.focus();
    await page.keyboard.press('Home');
    await frames(page, 3);
    expect(await page.evaluate(() => [window.__model.state.rowHeights.bottom, Math.round(window.__ws.frame.docks.bottom.getBoundingClientRect().height)])).toEqual([96, 96]);

    const corners = ['Priority over left dock', 'Priority over right dock'];
    for (const name of corners) await expect(dialog.getByRole('switch', { name, exact: true })).toHaveAttribute('aria-checked', 'true');
    await dialog.getByRole('switch', { name: corners[1], exact: true }).click();
    expect(await page.evaluate(() => window.__model.state.rowEnds.bottom)).toEqual({ left: true, right: false });
    // A switch leaves the dialog open.
    await expect(dialogOf(page)).toHaveCount(1);
    await page.keyboard.press('Escape');

    // A window: its own width.
    await page.evaluate(() => window.__model.move('layout', 'float', { x: 200, y: 120 }));
    await frames(page, 3);
    dialog = await arrange(page, 'layout', 'Layout');
    slider = dialog.getByRole('slider', { name: 'Panel width', exact: true });
    expect([await slider.getAttribute('aria-valuemin'), await slider.getAttribute('aria-valuemax')]).toEqual(['240', '650']);
    await slider.focus();
    await page.keyboard.press('End');
    await frames(page, 3);
    expect(await page.evaluate(() => [window.__model.panel('layout').width, Math.round(window.__ws.panel('layout').closest('helios-window').getBoundingClientRect().width)])).toEqual([650, 650]);
    await expect(dialog.getByRole('switch')).toHaveCount(0);
  });

  test('docks-arrange-04: a second panel goes below the first; "Earlier" and "Later" change the order, and each is disabled at its end', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => { window.__ws.open('layout', { pin: true }); window.__ws.open('analyze', { pin: true, place: 'left' }); });
    await frames(page);
    // One panel in its dock: no order to change.
    let dialog = await arrange(page, 'analyze', 'Analyze');
    await expect(dialog.getByRole('heading', { name: 'Stack order', exact: true })).toHaveCount(0);
    await dialog.getByRole('radio', { name: 'Attach right', exact: true }).click();
    await frames(page);
    let placed = await boxes(page);
    expect(await page.evaluate(() => window.__model.keys('right'))).toEqual(['layout', 'analyze']);
    near(placed.panels.analyze.left, placed.panels.layout.left, 0.5);
    near(placed.panels.analyze.top, placed.panels.layout.bottom);

    dialog = await arrange(page, 'analyze', 'Analyze');
    await expect(dialog.getByRole('heading', { name: 'Stack order', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Later', exact: true })).toHaveAttribute('aria-disabled', 'true');
    await expect(dialog.getByRole('button', { name: 'Earlier', exact: true })).toHaveAttribute('aria-disabled', 'false');
    await dialog.getByRole('button', { name: 'Earlier', exact: true }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await frames(page);
    expect(await page.evaluate(() => window.__model.keys('right'))).toEqual(['analyze', 'layout']);
    placed = await boxes(page);
    near(placed.panels.layout.top, placed.panels.analyze.bottom);

    dialog = await arrange(page, 'analyze', 'Analyze');
    await expect(dialog.getByRole('button', { name: 'Earlier', exact: true })).toHaveAttribute('aria-disabled', 'true');
    // A disabled button does nothing.
    await dialog.getByRole('button', { name: 'Earlier', exact: true }).click({ force: true });
    await expect(dialogOf(page)).toHaveCount(1);
    await dialog.getByRole('button', { name: 'Later', exact: true }).click();
    await frames(page);
    expect(await page.evaluate(() => window.__model.keys('right'))).toEqual(['layout', 'analyze']);
  });

  test('the pin row pins and unpins, and the dialog is not for a panel that cannot be arranged', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => window.__ws.open('layout'));
    await frames(page);
    let dialog = await arrange(page, 'layout', 'Layout');
    await dialog.getByRole('button', { name: 'Keep panel open', exact: true }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    expect((await places(page)).layout[2]).toBe(true);
    dialog = await arrange(page, 'layout', 'Layout');
    await expect(dialog.getByRole('button', { name: 'Keep panel open', exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Unpin panel', exact: true }).click();
    expect((await places(page)).layout[2]).toBe(false);

    // From code: the dialog of an open panel, nothing for a closed one.
    expect(await page.evaluate(() => [window.__ws.openArrangeDialog('export'), window.__ws.openArrangeDialog('layout')?.localName])).toEqual([null, 'helios-dialog']);
    await expect(dialogOf(page).getByRole('heading', { name: 'Layout', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    // A workspace whose panels cannot be arranged has no arrange button.
    await page.evaluate(() => { window.__ws.arrangeable = false; });
    await frames(page);
    await expect(panelOf(page, 'layout').getByRole('button', { name: 'Arrange Layout', exact: true })).toHaveCount(0);
  });

  test('docks-arrange-05: the sections of a panel open as panels of their own, beside their owner, and return to it', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const group = (heading, section) => {
        const element = lib.createElement(document, lib.HeliosSettingGroup, { heading, section });
        const text = document.createElement('p');
        text.textContent = `${heading} settings`;
        element.append(text);
        return element;
      };
      window.__registry.panels.register({
        id: 'effects',
        name: 'Scene & effects',
        tabs: { canvas: 'Scene', camera: 'Camera' },
        sections: {
          shading: { name: 'Shading', tab: 'canvas' },
          occlusion: { name: 'Ambient occlusion', tab: 'canvas' },
          orbit: { name: 'Camera', tab: 'camera' },
        },
        render({ body, tab }) {
          if (tab === 'camera') body.append(group('Camera', 'orbit'));
          else body.append(group('Shading', 'shading'), group('Ambient occlusion', 'occlusion'));
        },
      });
      window.__ws.open('effects');
    });
    await frames(page);
    let dialog = await arrange(page, 'effects', 'Scene & effects');
    await expect(dialog.getByRole('heading', { name: 'Open as separate panel', exact: true })).toBeVisible();
    const rows = dialog.locator('.helios-button[data-variant="row"]');
    expect(await rows.evaluateAll((buttons) => buttons.map((button) => [button.label, button.caption]))).toEqual([
      ['Keep panel open', ''], ['Shading', '↗'], ['Ambient occlusion', '↗'], ['Camera', '↗'],
    ]);
    await dialog.getByRole('button', { name: 'Shading', exact: true }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await frames(page);
    // Pinned, in the dock opposite its owner, and the owner stays open though it is not pinned.
    expect(await places(page)).toEqual({ effects: ['right', 'canvas', false], shading: ['left', null, true] });
    await expect(panelOf(page, 'shading')).toBeVisible();
    expect(await page.evaluate(() => window.__model.focus)).toBe('shading');

    // The owner's dialog says which sections are open.
    dialog = await arrange(page, 'effects', 'Scene & effects');
    expect(await rows.evaluateAll((buttons) => buttons.map((button) => [button.label, button.caption]))).toEqual([
      ['Keep panel open', ''], ['Shading', 'Open'], ['Ambient occlusion', '↗'], ['Camera', '↗'],
    ]);
    await page.keyboard.press('Escape');

    // The section's panel returns to its owner, at the tab the section is on.
    await page.evaluate(() => { window.__model.setTab('effects', 'camera'); });
    dialog = await arrange(page, 'shading', 'Shading');
    await expect(dialog.getByRole('heading', { name: 'Open as separate panel', exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Return to Scene & effects', exact: true }).click();
    await frames(page);
    expect(await places(page)).toEqual({ effects: ['right', 'canvas', false] });

    // The detach button of a group does the same.
    await panelOf(page, 'effects').locator('helios-setting-group[section="occlusion"] .helios-setting-group__detach').click();
    await frames(page);
    expect((await places(page)).occlusion).toEqual(['left', null, true]);
  });

  test('docks-arrange-06: every place is reached with the keyboard alone, from the header of the panel', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => window.__ws.open('layout', { pin: true }));
    await frames(page);
    const focused = () => page.evaluate(() => {
      const element = document.activeElement;
      return element ? [element.getAttribute('role'), element.getAttribute('aria-label') ?? element.textContent.trim()] : null;
    });
    const header = panelOf(page, 'layout').locator('helios-panel-header');
    await header.locator('[tabindex="0"], button').first().focus();
    // To the arrange button, and into the dialog.
    for (let step = 0; step < 8 && (await focused())?.[1] !== 'Arrange Layout'; step += 1) await page.keyboard.press('Tab');
    expect(await focused()).toEqual(['button', 'Arrange Layout']);
    await page.keyboard.press('Enter');
    await expect(dialogOf(page)).toHaveCount(1);
    for (let step = 0; step < 6 && (await focused())?.[0] !== 'radio'; step += 1) await page.keyboard.press('Tab');
    // The tab stop of the group is the place the panel is in.
    expect(await focused()).toEqual(['radio', 'Attach right']);
    // The arrows pass over the places without choosing one.
    const walked = [];
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End']) {
      await page.keyboard.press(key);
      walked.push((await focused())[1]);
    }
    expect(walked).toEqual([
      'Attach above graph', 'Attach below graph', 'Float on canvas', 'Attach left',
      'Float on canvas', 'Attach above graph', 'Float on canvas', 'Attach left', 'Float on canvas',
    ]);
    expect((await places(page)).layout[0]).toBe('right');
    await expect(dialogOf(page)).toHaveCount(1);
    await page.keyboard.press('Home');
    await page.keyboard.press('Space');
    await expect(dialogOf(page)).toHaveCount(0);
    await frames(page);
    expect((await places(page)).layout[0]).toBe('left');
    // The next tab stop of the group is one stop: Tab leaves it.
    await page.evaluate(() => window.__ws.openArrangeDialog('layout'));
    for (let step = 0; step < 6 && (await focused())?.[0] !== 'radio'; step += 1) await page.keyboard.press('Tab');
    expect(await focused()).toEqual(['radio', 'Attach left']);
    await page.keyboard.press('Tab');
    expect((await focused())[0]).not.toBe('radio');
  });

  test('docks-arrangements-01, -03: a named arrangement puts its panels in their places; a registered one is in the dialog', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => { window.__ui.lib.registerBuiltins(window.__registry); window.__ws.open('layout'); });
    await frames(page);
    expect(await page.evaluate(() => window.__ws.arrange('inspect-data'))).toBe(true);
    await frames(page, 4);
    expect(await places(page)).toEqual({ data: ['bottom', 'nodes', true], inspect: ['right', 'inspect', true] });
    expect(await page.evaluate(() => window.__model.focus)).toBe('inspect');
    const placed = await boxes(page);
    near(placed.panels.data.bottom, 900);
    near(placed.panels.inspect.right, 1440);

    // The dialog: the three built-in arrangements, the reset, and the undo since one was applied.
    await page.evaluate(() => { window.__ws.openArrangeDialog(); });
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { name: 'Arrange workspace', exact: true })).toBeVisible();
    const rows = dialog.locator('.helios-button[data-variant="row"]');
    const listed = () => rows.evaluateAll((buttons) => buttons.map((button) => [button.label, button.caption]));
    expect(await listed()).toEqual([
      ['Explore', 'Mapping and style'],
      ['Inspect data', 'Table and inspector'],
      ['Design a figure', 'Mapping and figure preview'],
      ['Classic', 'Every setting in two side docks'],
      ['Reset arrangement', 'Restore the default panel positions and widths'],
      ['Undo arrangement', ''],
    ]);
    // The caption describes the button; the name is the label.
    await expect(dialog.getByRole('button', { name: 'Explore', exact: true })).toHaveAccessibleDescription('Mapping and style');
    await page.keyboard.press('Escape');

    // One that a host registers, and an arrangement given as an object.
    await page.evaluate(() => {
      window.__registry.arrangements.register({ id: 'lab.compare', name: 'Compare', caption: 'Two tables', panels: [
        { key: 'data', dock: 'top', tab: 'fields' }, { key: 'analyze', dock: 'left' }, { key: 'not-registered', dock: 'right' },
      ] });
      window.__ws.openArrangeDialog();
    });
    // In the order of the registry: its own entries, then the ones it inherits.
    expect((await listed()).map(([label]) => label)).toEqual(['Compare', 'Explore', 'Inspect data', 'Design a figure', 'Classic', 'Reset arrangement', 'Undo arrangement']);
    await dialog.getByRole('button', { name: 'Compare', exact: true }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await frames(page, 4);
    // A panel that is not registered is skipped.
    expect(await places(page)).toEqual({ data: ['top', 'fields', true], analyze: ['left', 'main', true] });
    expect(await page.evaluate(() => {
      const out = [];
      window.__ws.arrange({ panels: [{ key: 'export', dock: 'float', x: 90, y: 70 }] });
      out.push(window.__model.openKeys(), window.__model.panel('export').pinned);
      try { window.__ws.arrange('lab.missing'); } catch (error) { out.push(error.constructor.name, error.message); }
      try { window.__ws.arrange(7); } catch (error) { out.push(error.constructor.name); }
      try { window.__registry.arrangements.register({ id: 'lab.bad', name: 'Bad', panels: [{ key: 'data', dock: 'middle' }] }); } catch (error) { out.push(error.constructor.name); }
      try { window.__registry.arrangements.register({ id: 'lab.unnamed', panels: [] }); } catch (error) { out.push(error.constructor.name); }
      return out;
    })).toEqual([
      ['export'], false,
      'RangeError', 'Helios UI: no arrangement is registered as "lab.missing". Registered: lab.compare, explore, inspect-data, design-figure, classic.',
      'TypeError', 'RangeError', 'TypeError',
    ]);
  });

  test('docks-arrangements-02: the reset returns to the default arrangement and the undo to what was there; no other setting changes', async ({ page }) => {
    // A default of its own, with a panel that "Design a figure" does not hold: the reset is told from that arrangement.
    await mountWorkspace(page, { width: 1440, height: 900, props: { defaultArrangement: { panels: [{ key: 'workspace', tab: 'contents', dock: 'right' }] } } });
    await page.evaluate(() => {
      window.__ui.lib.registerBuiltins(window.__registry);
      window.__settings.register('lab.name', { type: 'string', default: 'Untitled' });
      window.__settings.set('lab.name', 'Karate club');
    });
    // The workspace had no arrangement: it started with its default, and there is nothing to undo.
    await frames(page);
    // The test panel has no tab named "contents": it shows its only tab, and says so.
    expect(await places(page)).toEqual({ workspace: ['right', 'main', false] });
    expect(await page.evaluate(() => window.__model.canUndo)).toBe(false);
    // What the user arranged afterwards is kept when the workspace leaves the page and comes back.
    await page.evaluate(() => {
      window.__ws.open('layout');
      window.__ws.remove();
      window.__box.append(window.__ws);
    });
    await frames(page, 4);
    expect(Object.keys(await places(page))).toEqual(['layout']);
    const dialog = dialogOf(page);
    const open = async () => {
      await page.evaluate(() => { window.__ws.openArrangeDialog(); });
      await expect(dialog.getByRole('heading', { name: 'Arrange workspace', exact: true })).toBeVisible();
    };
    await open();
    await expect(dialog.getByRole('button', { name: 'Undo arrangement', exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Design a figure', exact: true }).click();
    await frames(page, 4);
    expect(await places(page)).toEqual({ mapping: ['left', 'main', true], export: ['right', 'main', true] });
    near((await boxes(page)).panels.mapping.width, 390);
    // The user changes a width and a row height on the way.
    await page.evaluate(() => { window.__model.resizeSide('left', 500); window.__model.resizeRow('bottom', 300); });

    await open();
    await dialog.getByRole('button', { name: 'Reset arrangement', exact: true }).click();
    await expect(dialogOf(page)).toHaveCount(0);
    await frames(page, 4);
    expect(await places(page)).toEqual({ workspace: ['right', 'main', false] });
    expect(await page.evaluate(() => [window.__model.panel('mapping'), window.__model.state.rowHeights])).toEqual([undefined, {}]);

    await open();
    await dialog.getByRole('button', { name: 'Undo arrangement', exact: true }).click();
    await frames(page, 4);
    expect(await places(page)).toEqual({ mapping: ['left', 'main', true], export: ['right', 'main', true] });
    near((await boxes(page)).panels.mapping.width, 500);
    expect(await page.evaluate(() => [window.__settings.get('lab.name'), window.__model.state.rowHeights.bottom, window.__model.canUndo])).toEqual(['Karate club', 300, false]);
    // One level: nothing more to return to.
    await open();
    await expect(dialog.getByRole('button', { name: 'Undo arrangement', exact: true })).toHaveCount(0);
  });

  test('the material of the panels: the switch of the dialog, the setting and the attribute follow each other', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    const state = () => page.evaluate(() => [window.__ws.getAttribute('data-surface'), window.__ws.surface.choice, window.__ws.surface.resolved, window.__settings.get('ui.surface')]);
    expect(await state()).toEqual(['glass', 'auto', 'glass', 'auto']);
    await page.evaluate(() => { window.__ws.openArrangeDialog(); });
    const blur = dialogOf(page).getByRole('switch', { name: 'Blur panel backgrounds', exact: true });
    await expect(blur).toHaveAttribute('aria-checked', 'true');
    await blur.click();
    expect(await state()).toEqual(['solid', 'solid', 'solid', 'solid']);
    await expect(dialogOf(page)).toHaveCount(1);
    await blur.click();
    expect(await state()).toEqual(['glass', 'glass', 'glass', 'glass']);
    await page.keyboard.press('Escape');
    // From the setting, and from code.
    await page.evaluate(() => window.__settings.set('ui.surface', 'solid'));
    expect(await state()).toEqual(['solid', 'solid', 'solid', 'solid']);
    await page.evaluate(() => window.__ws.surface.set('auto'));
    expect(await state()).toEqual(['glass', 'auto', 'glass', 'auto']);
  });
});
