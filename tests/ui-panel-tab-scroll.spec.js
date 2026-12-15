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
