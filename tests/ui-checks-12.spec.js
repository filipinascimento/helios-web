// Open checks of docs/ui/spec/12_views_appearance_and_output.md: the Scene view across a save and a reload.
// A real Helios instance with a browser storage that keeps sessions, and an interface with documents: true.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const AXIS = 'camera.controls.orbitAxis';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A database of the test's own, so that runs in parallel do not share sessions.
function storageNames(testInfo) {
  const tag = `${testInfo.project.name}-${testInfo.testId}-${Date.now().toString(36)}`;
  return { dbName: `helios-ui-checks-12-${tag}`, workspaceId: `checks-12-${tag}` };
}

// The engine in 2D over the test's database, the studio with the sessions as documents, and the Scene panel at its
// Camera tab. The interface is `window.__shell`.
async function open(page, names) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async (names) => {
    await window.__ui.create({
      storage: { type: 'browser', sessions: { dbName: names.dbName } }, workspaceId: names.workspaceId, warnOnUnsavedSessionChanges: false,
    }, { width: 1100, height: 760 });
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({ helios, preset: 'studio', shortcuts: false, documents: { confirmLeave: false } });
    await window.__shell.ready;
    window.__shell.open('scene', { tab: 'camera', params: { focus: 'orbit-axis' } });
    await window.__shell.panel('scene').updateComplete;
  }, names);
  await frames(page);
  return page.locator('helios-panel[panel-id="scene"]');
}

const read = (page) => page.evaluate((key) => {
  const helios = window.__ui.helios;
  const row = document.querySelector(`.helios-setting[key="${key}"]`);
  return {
    mode: helios.mode(),
    axis: Array.from(helios.cameraControls().orbitAxis, (value) => Math.round(value * 1000) / 1000 + 0),
    representation: row?.controlElement?.representation ?? null,
    stored: window.__shell.settings.get(`${key}.representation`) ?? null,
    document: window.__shell.documents?.current()?.id ?? null,
  };
}, AXIS);

test.describe('ui-checks 12: the Scene view across a reload', () => {
  test('views-scene-07, edit-globe-10: after a save and reload the mode is 3D, the orbit axis is the same and the globe\'s representation is still Az·El', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    let panel = await open(page, names);
    // In 2D the fold offers the way to 3D.
    const fold = panel.locator('.helios-disclosure').filter({ hasText: '3D orbit' });
    await expect(fold).toBeVisible();
    if (!(await fold.evaluate((element) => element.isOpen))) await fold.getByText('3D orbit').first().click();
    await fold.getByRole('button', { name: 'Switch to 3D' }).click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.mode())).toBe('3d');
    await expect(panel.locator(`.helios-setting[key="${AXIS}"]`)).toBeVisible();
    // The user aims the axis with the globe, and chooses azimuth and elevation.
    await page.evaluate((key) => {
      window.__ui.helios.cameraControls({ autoFit: false });
      document.querySelector(`.helios-setting[key="${key}"]`).controlElement.commit([0.6, 0, 0.8]);
    }, AXIS);
    await panel.getByRole('radio', { name: 'Az·El', exact: true }).click();
    await frames(page);
    const before = await read(page);
    expect(before.mode).toBe('3d');
    expect(before.representation).toBe('angles');
    expect(before.stored).toBe('angles');
    expect(before.axis).not.toEqual([0, 1, 0]);
    // Save, and open the page again over the same database.
    await page.evaluate(async () => { await window.__shell.documents.save(); });
    expect(await page.evaluate(() => window.__shell.documents.state)).toBe('saved');
    panel = await open(page, names);
    await expect(panel.locator(`.helios-setting[key="${AXIS}"]`)).toBeVisible();
    const after = await read(page);
    expect(after.document).toBe(before.document);
    expect(after.mode).toBe('3d');
    expect(after.axis).toEqual(before.axis);
    expect(after.stored).toBe('angles');
    expect(after.representation).toBe('angles');
    await expect(panel.getByRole('radio', { name: 'Az·El', exact: true })).toHaveAttribute('aria-checked', 'true');
    watch.assertClean();
  });
});
