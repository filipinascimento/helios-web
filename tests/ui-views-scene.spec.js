// The Scene & effects view: docs/ui/spec/12_views_appearance_and_output.md, section 4.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance with the interface over it and the Scene panel open. The interface is `window.__shell`.
async function openScene(page, { mode = '2d', open = {}, width = 1000, height = 700 } = {}) {
  await page.goto(`/tests/fixtures/ui-engine.html?renderer=webgl&mode=${mode}`);
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async ([open]) => {
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout: 'desktop', shortcuts: false });
    await window.__shell.ready;
    window.__shell.open('scene', open);
    await window.__shell.panel('scene').updateComplete;
  }, [open]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Scene & effects' }) });
}

const state = (page, key) => page.evaluate((key) => window.__ui.helios.states.get(key), key);

test.describe('scene view', () => {

  test('views-scene-01: one switch named for the dimension; End and a click turn 3D on, Home and Space turn it off; the Camera tab then shows Distance', async ({ page, browserName }) => {
    const watch = watchPage(page);
    const panel = await openScene(page);
    const dimension = panel.getByRole('switch', { name: /^Dimension/ });
    await expect(dimension).toHaveCount(1);
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    const mode = () => page.evaluate(() => window.__ui.helios.mode());
    await dimension.focus();
    await page.keyboard.press('End');
    await expect.poll(mode).toBe('3d');
    await expect(dimension).toHaveAttribute('aria-checked', 'true');
    await expect(dimension).toHaveAccessibleName(/3D/);
    // The key holds what the engine shows, as a change of the user.
    await expect.poll(() => state(page, 'scene.dimension')).toBe('3d');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.states.status('scene.dimension').state)).not.toBe('default');
    await page.keyboard.press('Home');
    await expect.poll(mode).toBe('2d');
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    await dimension.click();
    await expect.poll(mode).toBe('3d');
    await expect(dimension).not.toHaveAttribute('aria-busy', 'true');
    // A choice made while the view is still switching is not lost: the last one is where the view ends.
    await page.evaluate(() => {
      const control = document.querySelector('.helios-mode-switch');
      control.commit('2d');
      control.commit('3d');
      control.commit('2d');
    });
    await expect.poll(mode).toBe('2d');
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    await expect(dimension).not.toHaveAttribute('aria-busy', 'true');
    await dimension.click();
    await expect.poll(mode).toBe('3d');
    if (browserName !== 'webkit') {
      await dimension.focus();
      await page.keyboard.press('Space');
      await expect.poll(mode).toBe('2d');
      await dimension.click();
      await expect.poll(mode).toBe('3d');
    }
    // A switch from code shows in the row.
    await page.evaluate(() => { window.__ui.helios.setMode('2d', { animate: false }); });
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    await page.evaluate(() => { window.__shell.commands.run('view.dimension', '3d'); });
    await expect(dimension).toHaveAttribute('aria-checked', 'true');
    // The Camera tab shows the pose field of the dimension.
    await panel.getByRole('tab', { name: 'Camera' }).click();
    await expect(panel.getByText('Distance', { exact: true })).toBeVisible();
    await expect(panel.getByText('Zoom', { exact: true })).toBeHidden();
    await page.evaluate(() => { window.__ui.helios.setMode('2d', { animate: false }); });
    await expect(panel.getByText('Zoom', { exact: true })).toBeVisible();
    await expect(panel.getByText('Distance', { exact: true })).toBeHidden();
    const switchTo3d = panel.getByRole('button', { name: 'Switch to 3D' });
    const orbit = panel.getByRole('button', { name: '3D orbit', exact: true });
    await expect(orbit).toBeHidden();
    await switchTo3d.click();
    await expect(switchTo3d).toBeHidden();
    await expect(orbit).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByText('Orbit axis', { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(panel.getByRole('switch', { name: 'Orbit', exact: true })).toBeVisible();
    watch.assertClean();
  });

  test('views-scene-02: every bound row of the three tabs changes its state key and the engine\'s accessor of the same name', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page, { mode: '3d' });
    const checked = [];
    for (const tab of ['Scene', 'Camera', 'Rendering']) {
      await panel.getByRole('tab', { name: tab }).click();
      await frames(page, 2);
      if (tab === 'Scene') {
        await page.evaluate(() => { window.__ui.helios.shadedEnabled(true); });
        await expect(panel.getByText('Light direction', { exact: true }).filter({ visible: true })).toHaveCount(1);
      }
      const result = await page.evaluate(async () => {
        const helios = window.__ui.helios;
        const panel = window.__shell.panel('scene');
        const close = (a, b) => (Array.isArray(a) && Array.isArray(b)
          ? a.length === b.length && a.every((value, index) => Math.abs(value - b[index]) < 1e-6)
          : (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a === b));
        const out = [];
        for (const row of panel.querySelectorAll('.helios-setting')) {
          const key = row.key;
          if (key === 'ui.theme') continue;   // the theme of the interface: its own check
          await row.updateComplete;
          const control = row.controlElement;
          const before = helios.states.get(key);
          let next;
          if (typeof before === 'boolean') next = !before;
          else if (typeof before === 'number' && control.options?.length) next = control.options.find((option) => option.value !== before).value;
          else if (typeof before === 'number') next = Number((before + (Number(control.step) || 1) * 3).toFixed(4));
          else if (typeof before === 'string') next = control.options.find((option) => option.value !== before).value;
          else if (control.localName === 'helios-direction-globe') next = [0, 0.6, 0.8];
          else if (Array.isArray(before)) next = [0.25, 0.5, 0.75, before[3] ?? 1];
          control.commit(next);
          await new Promise((resolve) => requestAnimationFrame(() => resolve()));
          const stored = helios.states.get(key);
          const name = key.split('.').pop();
          const engine = key.startsWith('camera.controls.') ? helios.cameraControls()[name] : helios[name]();
          const engineValue = ArrayBuffer.isView(engine) ? Array.from(engine) : engine;
          out.push([key, close(stored, next), close(Array.isArray(next) ? engineValue.slice(0, next.length) : engineValue, next)]);
        }
        return out;
      });
      checked.push(...result);
    }
    expect(checked.filter(([, stored, engine]) => !(stored && engine))).toEqual([]);
    // Every key the tables of the specification list, but for the theme.
    expect(checked).toHaveLength(43);
    watch.assertClean();
  });

  test('views-scene-09: the Zoom value follows the camera within 200 milliseconds, and not while its field has focus; a typed zoom moves the camera', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page, { open: { tab: 'camera' } });
    const zoom = panel.getByRole('spinbutton', { name: 'Zoom' });
    await expect(zoom).toBeVisible();
    const shown = async () => Number(await zoom.inputValue());
    await page.evaluate(() => {
      const helios = window.__ui.helios;
      helios.cameraControls({ autoFit: false });
      helios.setCameraPose({ zoom: 2.5 }, { source: 'ui' });
    });
    await expect.poll(shown, { timeout: 1000 }).toBeCloseTo(2.5, 2);
    // Many moves in a row: the row follows at most every 100 milliseconds, and ends on the last value.
    await page.evaluate(async () => {
      const helios = window.__ui.helios;
      for (let step = 1; step <= 12; step += 1) {
        helios.setCameraPose({ zoom: 2.5 + step * 0.1 }, { source: 'ui' });
        await new Promise((resolve) => setTimeout(resolve, 8));
      }
    });
    await expect.poll(shown, { timeout: 1000 }).toBeCloseTo(3.7, 2);
    // With focus in the field the camera does not write over what is typed.
    await zoom.focus();
    await page.evaluate(() => { window.__ui.helios.setCameraPose({ zoom: 6 }, { source: 'ui' }); });
    await page.waitForTimeout(260);
    expect(await shown()).toBeCloseTo(3.7, 2);
    await zoom.fill('1.5');
    await zoom.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.cameraPose().zoom)).toBeCloseTo(1.5, 3);
    // A zoom the user typed is kept: the view is no longer fitted by itself.
    await page.evaluate(() => { window.__ui.helios.cameraControls({ autoFit: true }); });
    await zoom.fill('2');
    await zoom.press('Enter');
    expect(await page.evaluate(() => window.__ui.helios.cameraControls().autoFit)).toBe(false);
    // "Fit network" frames once.
    await panel.getByRole('button', { name: 'Fit network' }).click();
    await expect.poll(() => page.evaluate(() => Math.abs(window.__ui.helios.cameraPose().zoom - 2) > 0.01)).toBe(true);
    watch.assertClean();
  });

  test('the mark of the dimension reset while the view is still switching restores the default when the switch is over', async ({ page }) => {
    const watch = watchPage(page);
    await openScene(page);
    const read = () => page.evaluate(() => {
      const { helios } = window.__ui;
      const mark = document.querySelector('.helios-mode-switch').closest('helios-setting-row').markElement;
      return [helios.mode(), helios.states.status('scene.dimension').state, mark.state];
    });
    // 3D and back: 2D is a choice now, and the mark shows it.
    await page.evaluate(async () => {
      await document.querySelector('.helios-mode-switch').commit('3d');
      await document.querySelector('.helios-mode-switch').commit('2d');
    });
    await expect.poll(read).toEqual(['2d', 'changed', 'changed']);
    // 3D again, and the reset of the mark at once (what its menu item does): the camera is still moving, and the
    // tab is drawn again when it arrives.
    await page.evaluate(() => {
      const control = document.querySelector('.helios-mode-switch');
      control.commit('3d');
      control.closest('helios-setting-row').markElement.restore();
    });
    await expect.poll(read).toEqual(['2d', 'default', 'default']);
    await frames(page, 6);
    expect(await read()).toEqual(['2d', 'default', 'default']);
    watch.assertClean();
  });
});
