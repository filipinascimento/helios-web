// A docked panel stays where it is when one of its tabs is chosen (the owner, 2026-12-15: with the dock column
// scrolled, choosing "Rendering" in the Scene panel made the panel jump). The body of a panel is emptied before
// the rows of the new tab have their height; the panel keeps the height of its body until they do
// (HeliosPanel, #holdHeight).
import { test, expect } from '@playwright/test';

test('a tab chosen in a docked panel does not move the panel: the scrolled dock column keeps its place', async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 640 });
  await page.goto('/?interface=studio&renderer=webgl&nodes=120&startup=0');
  await page.waitForFunction(() => window.__heliosUI?.documents?.current?.() != null, null, { timeout: 60000 });
  // Three pinned panels in the right dock: more than the column holds, so it scrolls.
  await page.evaluate(() => {
    const ui = window.__heliosUI;
    ui.open('mapping', { pin: true });
    ui.open('layout', { pin: true });
    ui.open('scene', { pin: true, tab: 'scene' });
  });
  const scene = page.locator('helios-panel[panel-id="scene"]');
  await expect(scene).toBeVisible();
  const column = () => page.evaluate(() => {
    const element = document.querySelector('helios-panel[panel-id="scene"]').closest('.helios-dock__column');
    return { top: element.scrollTop, room: element.scrollHeight - element.clientHeight };
  });
  // Scrolled to its end, where the Scene panel is.
  await page.evaluate(() => {
    const element = document.querySelector('helios-panel[panel-id="scene"]').closest('.helios-dock__column');
    element.scrollTop = element.scrollHeight;
  });
  const before = await column();
  expect(before.top).toBeGreaterThan(20);
  // The least scroll position the column passes through while the tab is drawn.
  await page.evaluate(() => {
    const element = document.querySelector('helios-panel[panel-id="scene"]').closest('.helios-dock__column');
    window.__least = element.scrollTop;
    element.addEventListener('scroll', () => { window.__least = Math.min(window.__least, element.scrollTop); });
  });
  await scene.getByRole('tab', { name: 'Rendering' }).click();
  await expect(scene.getByRole('tab', { name: 'Rendering' })).toHaveAttribute('aria-selected', 'true');
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 150)))));
  const after = await column();
  // The column is where it was, or as far down as the new tab leaves room for: never back at the top on the way.
  expect(Math.abs(after.top - Math.min(before.top, after.room))).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => window.__least)).toBeGreaterThanOrEqual(Math.min(before.top, after.room) - 1);
});

test('a stacked mapper keeps its palette trigger and header anchored when the tab becomes shorter', async ({ page }) => {
  await page.setViewportSize({ width: 1430, height: 890 });
  await page.goto('/?interface=studio&renderer=webgl&mode=2d&nodes=120&startup=0');
  await page.waitForFunction(() => window.__heliosUI?.documents?.current?.() != null);
  await page.evaluate(async () => {
    const ui = window.__heliosUI;
    await ui.ready;
    window.__helios.stopLayout('test');
    ui.open('analyze', { pin: true, place: 'right' });
    ui.open('mapping', { keep: true, place: 'right', tab: 'nodes' });
  });
  const panel = page.locator('helios-panel[panel-id="mapping"]');
  const trigger = panel.locator('.helios-palette-picker__trigger').first();
  await expect(trigger).toBeVisible();
  const settle = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
  await settle();
  await panel.evaluate((p) => { p.parentElement.scrollTop = p.parentElement.scrollHeight; });
  await settle();
  const y = async (item) => (await item.boundingBox()).y;
  const top = await y(panel);
  const position = await y(trigger);
  expect(await panel.evaluate((p) => p.parentElement.scrollTop)).toBeGreaterThan(50);
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await settle();
  expect(await y(trigger)).toBeCloseTo(position, 0);
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await settle();
  expect(await y(trigger)).toBeCloseTo(position, 0);
  for (const name of ['Edges', 'Nodes', 'Edges']) {
    await panel.getByRole('tab', { name }).click();
    await settle();
    expect(await y(panel)).toBeCloseTo(top, 0);
  }
  await panel.evaluate((p) => { p.parentElement.scrollTop = 0; });
  await settle();
  const column = await panel.evaluate((p) => [p.parentElement.scrollTop, p.parentElement.scrollHeight, p.offsetTop + p.offsetHeight]);
  expect(column[0]).toBe(0);
  expect(column[1]).toBeLessThanOrEqual(column[2] + 1);
});
