// The interface of the app and its flag `?interface=<preset>`: docs/ui/spec/17_phases_and_tasks.md, tasks P6.7 and
// P11.4 (the app shows the studio by default).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

// The labels the rail shows for the panels an interface has: by group (Project, Data, View, Output), in the order they
// were registered within a group, then the "Arrange" button.
const expectedRail = (ui) => {
  const groups = ['Project', 'Data', 'View', 'Output'];
  return ui.panels.list()
    .map((spec, index) => ({ spec, index }))
    .sort((a, b) => (groups.indexOf(a.spec.group) - groups.indexOf(b.spec.group)) || (a.index - b.index))
    .map(({ spec }) => spec.shortName || spec.name)
    // The actions come after the panels: opening and saving a network, where the host allows files.
    .concat(ui.capabilities.allows(['files']) ? ['network.open', 'network.save'].filter((id) => ui.commands.has(id)).map((id) => ui.commands.get(id).label) : [])
    .concat('Arrange');
};

const ready = (page) => page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready === true || window.__HELIOS_DIAGNOSTICS__?.error);

// What the app shows as its interface.
const read = (page) => page.evaluate((expectedRailSource) => {
  const rail = document.querySelector('helios-navigation-rail');
  // eslint-disable-next-line no-new-func
  const expectedRail = new Function(`return (${expectedRailSource})`)();
  return {
    expectedRail: typeof window.__heliosUI?.panels?.list === 'function' ? expectedRail(window.__heliosUI) : null,
    error: window.__HELIOS_DIAGNOSTICS__?.error ?? null,
    workspace: document.querySelectorAll('helios-workspace').length,
    preset: window.__heliosUI?.preset?.id ?? null,
    rail: rail ? [...rail.querySelectorAll('button')].map((button) => button.textContent.trim()).filter(Boolean) : null,
    toolbars: document.querySelectorAll('helios-canvas-toolbar').length,
    docks: [...document.querySelectorAll('helios-dock')].filter((dock) => dock.getBoundingClientRect().width > 0).length,
    panels: [...document.querySelectorAll('helios-panel')].map((panel) => panel.getAttribute('panel-id')),
    ui: window.__heliosUI != null,
    engineUi: window.__helios?.ui != null,
  };
}, expectedRail.toString());

test.describe('the app flag for the workspace interface', () => {
  test('?interface=studio boots the app with the workspace interface, and a panel of it changes the instance', async ({ page }) => {
    test.setTimeout(90000);
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/?session=0&nodes=200&renderer=webgl&interface=studio');
    await ready(page);
    const app = await read(page);
    expect(app.error).toBeNull();
    expect([app.workspace, app.preset, app.toolbars, app.ui]).toEqual([1, 'studio', 1, true]);
    // Every registered panel is in the rail, in the order of the groups.
    expect(app.rail).toEqual(app.expectedRail);
    expect(app.rail).toEqual(expect.arrayContaining(['Mapping', 'Layout', 'Scene', 'Arrange']));

    // The rail opens a panel; its control writes the state of the instance.
    await page.locator('helios-navigation-rail').getByRole('button', { name: 'Scene & effects' }).click();
    const scene = page.locator('helios-panel[panel-id="scene"]');
    await expect(scene.getByRole('heading', { name: 'Scene & effects' })).toBeVisible();
    const before = await page.evaluate(() => window.__helios.mode());
    await scene.getByRole('switch', { name: /^Dimension/ }).click();
    await expect.poll(() => page.evaluate(() => window.__helios.mode())).toBe(before === '3d' ? '2d' : '3d');
    watch.assertClean();
  });

  test('without the flag the app shows the studio; the flag names another preset or turns the interface off; a preset nobody registered is reported', async ({ page }) => {
    test.setTimeout(120000);
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/?session=0&nodes=200&renderer=webgl');
    await ready(page);
    const standard = await read(page);
    expect(standard.error).toBeNull();
    expect([standard.workspace, standard.preset, standard.toolbars, standard.ui]).toEqual([1, 'studio', 1, true]);
    expect(standard.rail).toEqual(standard.expectedRail);

    // The `panels` preset: the standard set of 0.12 in the two side docks, with no rail.
    await page.goto('/?session=0&nodes=200&renderer=webgl&interface=panels');
    await ready(page);
    const panels = await read(page);
    expect(panels.error).toBeNull();
    expect([panels.workspace, panels.preset, panels.rail, panels.docks]).toEqual([1, 'panels', null, 2]);
    expect(panels.panels).toEqual(expect.arrayContaining(['scene', 'data', 'mapping', 'layout', 'legends']));

    // No interface at all: the canvas and its toolbar.
    await page.goto('/?session=0&nodes=200&renderer=webgl&interface=off');
    await ready(page);
    const off = await read(page);
    expect(off.error).toBeNull();
    expect([off.workspace, off.preset, off.ui, off.engineUi]).toEqual([0, null, false, false]);
    await expect(page.locator('.helios-quick-controls, helios-canvas-toolbar').first()).toBeVisible();
    watch.assertClean();

    await page.goto('/?session=0&nodes=200&renderer=webgl&interface=nothing');
    await ready(page);
    expect((await read(page)).error).toBe('Helios UI: no preset is registered as "nothing". Registered: studio, panels, viewer, none.');
    await expect(page.getByRole('alert')).toContainText('no preset is registered as "nothing"');
  });
});
