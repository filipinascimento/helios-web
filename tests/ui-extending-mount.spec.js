// Panels in the host's own layout: docs/ui/spec/15_extending_and_reuse.md, section 4, checks extend-03 to extend-06.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const BLENDING = 'behaviors.appearance.edgeTransparencyMode';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance beside a sidebar of the host's. `options` are the options of the interface, which is
// `window.__shell`; nothing is mounted yet.
async function openHost(page, options = { preset: 'none' }, { create = true } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  if (create) await page.evaluate(() => window.__ui.create({}, { width: 640, height: 420 }));
  await page.evaluate(async (options) => {
    const { lib, helios } = window.__ui;
    const side = document.createElement('aside');
    side.id = 'sidebar';
    Object.assign(side.style, { inlineSize: '340px', display: 'flex', flexDirection: 'column', gap: '8px' });
    document.body.append(side);
    if (!options) return;
    window.__shell = new lib.HeliosUI({ helios, shortcuts: false, ...options });
    await window.__shell.ready;
  }, options);
}

// What a mounted panel looks like: [id, heading, collapsed, collapsible, header, material, inline width, drawn width].
const look = (page, id) => page.evaluate((id) => {
  const panel = window.__shell.panel(id);
  return panel ? [panel.panelId, panel.heading, panel.collapsed, panel.collapsible, panel.header, panel.dataset.material ?? '', panel.style.inlineSize, Math.round(panel.getBoundingClientRect().width)] : null;
}, id);

test.describe('extending: panels in the layout of the host', () => {
  test('extend-03: a mounted panel stands in the element of the host, and nothing of the interface is drawn over the graph', async ({ page }) => {
    const watch = watchPage(page);
    await openHost(page);
    await page.evaluate(async () => {
      const side = document.querySelector('#sidebar');
      const ui = window.__shell;
      const scene = ui.mount('scene', side);
      ui.mount('layout', side, { collapsed: true });
      ui.mount('mapping', side, { section: 'legends', heading: 'Legend settings' });
      await scene.updateComplete;
    });
    await frames(page);

    // The defaults: the name of the panel, a header that collapses it, the solid material, the width of the host's element.
    expect(await look(page, 'scene')).toEqual(['scene', 'Scene & effects', false, true, 'full', 'solid', '100%', 340]);
    expect(await look(page, 'layout')).toEqual(['layout', 'Layout', true, true, 'full', 'solid', '100%', 340]);
    // A section is a panel under its own id, with the heading the host gave.
    expect(await look(page, 'legends')).toEqual(['legends', 'Legend settings', false, true, 'full', 'solid', '100%', 340]);

    const out = await page.evaluate(() => {
      const side = document.querySelector('#sidebar');
      const canvas = document.querySelector('#canvas');
      const workspace = canvas.querySelector('helios-workspace');
      return {
        order: [...side.querySelectorAll('helios-panel')].map((panel) => panel.panelId),
        scopes: side.querySelectorAll('helios-scope').length,
        places: window.__shell.arrangement.keys('external'),
        // No panel, window, dock, rail or sheet of the interface is in the graph container ...
        over: canvas.querySelectorAll('helios-panel, helios-window, helios-dock, helios-dock-row, helios-rail, helios-sheet').length,
        // ... and the workspace, which is where a panel would float, draws nothing.
        drawn: workspace ? [...workspace.querySelectorAll('*')].filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
        }).length : 0,
        legendRows: window.__shell.panel('legends').querySelectorAll('.helios-setting-row').length,
        layoutBody: window.__shell.panel('layout').querySelectorAll('.helios-setting-row').length,
      };
    });
    expect(out.order).toEqual(['scene', 'layout', 'legends']);
    expect(out.scopes).toBe(1);
    expect(out.places).toEqual(['scene', 'layout', 'legends']);
    expect(out.over).toBe(0);
    expect(out.drawn).toBe(0);
    // The section alone: the switch, the six kinds, and the six rows of the disclosure.
    expect(out.legendRows).toBe(13);

    // Rule 5 of file 07: no close, pin or arrange button unless the host asks. The header collapses the panel.
    const side = page.locator('#sidebar');
    await expect(side.getByRole('button', { name: /^(Close|Keep) / })).toHaveCount(0);
    await expect(side.getByRole('button', { name: 'Collapse Scene & effects' })).toHaveCount(1);
    await expect(side.getByRole('button', { name: 'Expand Layout' })).toHaveCount(1);
    await expect(side.getByRole('button', { name: 'Collapse Legend settings' })).toHaveCount(1);
    await expect(side.getByRole('tab', { name: 'Camera' })).toBeVisible();
    watch.assertClean();
  });

  test('extend-05: a control of a mounted panel and the same key in a panel of the workspace stay equal', async ({ page }) => {
    const watch = watchPage(page);
    await openHost(page, { preset: 'studio', layout: 'desktop' });
    await page.evaluate(async () => {
      const ui = window.__shell;
      // Rule 5: the same view a second time, under an id of its own. Its sections stay those of the first.
      ui.panels.register({ ...ui.panels.get('scene'), id: 'scene-compact', sections: {} });
      const mounted = ui.mount('scene-compact', document.querySelector('#sidebar'));
      const docked = ui.open('scene', { pin: true });
      await Promise.all([mounted.updateComplete, docked.updateComplete]);
    });
    await frames(page);
    const mounted = page.locator(`#sidebar .helios-setting[key="${BLENDING}"] select`);
    const docked = page.locator(`helios-dock .helios-setting[key="${BLENDING}"] select`);
    await expect(mounted).toHaveCount(1);
    await expect(docked).toHaveCount(1);
    // [the mounted control, the control in the dock, the instance]
    const values = () => page.evaluate((key) => [
      document.querySelector(`#sidebar .helios-setting[key="${key}"]`).controlElement.value,
      document.querySelector(`helios-dock .helios-setting[key="${key}"]`).controlElement.value,
      window.__ui.helios.states.get(key),
    ], BLENDING);
    const first = await values();
    expect(first).toEqual([first[2], first[2], first[2]]);

    // Two other blendings of the list, chosen as the user chooses them.
    const labels = await mounted.locator('option').allTextContents();
    const shown = await mounted.evaluate((select) => select.selectedOptions[0].textContent);
    const [one, two] = labels.filter((label) => label !== shown);
    await mounted.selectOption({ label: one });
    await frames(page);
    const afterOne = await values();
    expect(afterOne[2]).not.toBe(first[2]);
    expect(afterOne).toEqual([afterOne[2], afterOne[2], afterOne[2]]);
    await expect(docked.locator('option:checked')).toHaveText(one);
    await docked.selectOption({ label: two });
    await frames(page);
    const afterTwo = await values();
    expect(afterTwo[2]).not.toBe(afterOne[2]);
    expect(afterTwo).toEqual([afterTwo[2], afterTwo[2], afterTwo[2]]);
    await expect(mounted.locator('option:checked')).toHaveText(two);
    const other = afterOne[2];
    // A change from the instance reaches both, and both show that the value is not the default.
    await page.evaluate(([key, value]) => { window.__ui.helios.states.set(key, value); }, [BLENDING, other]);
    await frames(page);
    expect(await values()).toEqual([other, other, other]);
    expect(await page.evaluate((key) => [...document.querySelectorAll(`.helios-setting[key="${key}"] .helios-setting-mark`)].map((mark) => mark.dataset.state), BLENDING)).toEqual(['changed', 'changed']);
    watch.assertClean();
  });
});
