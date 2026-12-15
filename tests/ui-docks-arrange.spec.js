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
});
