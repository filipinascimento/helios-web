// Panels in the host's own layout: docs/ui/spec/15_extending_and_reuse.md, section 4, checks extend-03 to extend-06.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const BLENDING = 'behaviors.appearance.edgeTransparencyMode';
const LEGENDS_ON = 'behaviors.legends.enabled';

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

  test('the options of mount: header, heading, width, material and collapsible; the collapsed state is the one that was left', async ({ page }) => {
    const watch = watchPage(page);
    await openHost(page, { preset: 'studio', layout: 'desktop' });
    await page.evaluate(async () => {
      const side = document.querySelector('#sidebar');
      const ui = window.__shell;
      window.__scene = ui.mount('scene', side, { header: false, width: 280, material: 'glass', collapsible: false, heading: 'My scene' });
      ui.mount('layout', side, { collapsed: true });
      await window.__scene.updateComplete;
    });
    await frames(page);
    // `header: false` mounts the body alone; a number is a width in pixels.
    expect(await look(page, 'scene')).toEqual(['scene', 'My scene', false, false, 'none', 'glass', '280px', 280]);
    const scene = page.locator('#sidebar helios-panel[panel-id="scene"]');
    await expect(scene.getByRole('heading', { name: 'My scene' })).toHaveCount(0);
    await expect(scene.getByRole('tab')).toHaveCount(0);
    await expect(scene.locator('.helios-setting-row').first()).toBeVisible();
    // The host says what the panel is, since it has no header that does.
    await expect(scene).toHaveAttribute('aria-label', 'My scene');

    // The user expands Layout. Mounting it again with `collapsed: true` leaves it as the user left it.
    await page.locator('#sidebar').getByRole('button', { name: 'Expand Layout' }).click();
    await frames(page);
    expect(await page.evaluate(() => {
      const ui = window.__shell;
      const before = ui.panel('layout');
      const again = ui.mount('layout', document.querySelector('#sidebar'), { collapsed: true, header: 'tabs' });
      return [again === before, again.collapsed, ui.arrangement.panel('layout').collapsed ?? false, again.header];
    })).toEqual([true, false, false, 'tabs']);

    // Mounted again with other options, the one element has the new look; without a heading it has its name again.
    expect(await page.evaluate(async () => {
      const ui = window.__shell;
      const again = ui.mount('scene', document.querySelector('#sidebar'), { width: '20rem' });
      await again.updateComplete;
      return [again === window.__scene, again.heading, again.header, again.collapsible, again.dataset.material, again.style.inlineSize];
    })).toEqual([true, 'Scene & effects', 'full', true, 'solid', '20rem']);

    // Rule 10: with a preset that has docks, the panel can go back to the workspace. It is the same element,
    // as a panel of the workspace is: its own header and material, the width of its dock.
    await page.evaluate(() => { window.__shell.arrangement.move('scene', 'right'); });
    await frames(page, 4);
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('scene');
      return [panel === window.__scene, panel.dock, panel.heading, panel.header, panel.collapsible, panel.material, panel.dataset.material ?? '', panel.style.inlineSize, Boolean(panel.closest('#sidebar'))];
    })).toEqual([true, 'right', 'Scene & effects', 'full', false, 'auto', '', '', false]);
    await expect(page.locator('helios-dock helios-panel[panel-id="scene"]').getByRole('button', { name: 'Close Scene & effects' })).toHaveCount(1);

    // A section the panel does not have, and a section of another panel, are refused.
    expect(await page.evaluate(() => {
      const side = document.querySelector('#sidebar');
      const messages = [];
      for (const [id, section] of [['mapping', 'nothing'], ['scene', 'legends']]) {
        try { window.__shell.mount(id, side, { section }); messages.push('mounted'); } catch (error) { messages.push(`${error.constructor.name}: ${error.message}`); }
      }
      return messages;
    })).toEqual([
      'RangeError: Helios UI: the panel "mapping" has no section "nothing".',
      'RangeError: Helios UI: the panel "scene" has no section "legends".',
    ]);
    watch.assertClean();
  });

  test('extend-04: the tab of a mounted panel and its collapsed state are in the session, and are as left after it is restored', async ({ page }) => {
    const watch = watchPage(page);
    await openHost(page);
    // The code of the recipe, as the page of the host runs it at every load.
    const recipe = () => page.evaluate(async () => {
      const side = document.querySelector('#sidebar');
      const ui = window.__shell;
      const scene = ui.mount('scene', side);
      ui.mount('layout', side, { collapsed: true });
      await scene.updateComplete;
    });
    const left = () => page.evaluate(() => {
      const ui = window.__shell;
      return [ui.panel('scene').tab, ui.panel('scene').collapsed, ui.panel('layout').collapsed];
    });
    await recipe();
    await frames(page);
    expect(await left()).toEqual(['canvas', false, true]);

    // The user: the Camera tab, Layout expanded, and Scene collapsed after that.
    const side = page.locator('#sidebar');
    await side.getByRole('tab', { name: 'Camera' }).click();
    await side.getByRole('button', { name: 'Expand Layout' }).click();
    await side.getByRole('button', { name: 'Collapse Scene & effects' }).click();
    await frames(page, 4);
    expect(await left()).toEqual(['camera', true, false]);

    // The session carries the arrangement, and nothing of where the panels are or how large.
    const kept = await page.evaluate(async () => {
      const { helios } = window.__ui;
      window.__snapshot = await helios.storage.serializeSessionSnapshot({ id: 'mounted-panels', includeNetwork: false, snapshotLayoutRuntime: false, captureThumbnail: false });
      const stored = helios.states.get('ui.arrangement');
      return { places: stored.docks.external, scene: stored.panels.scene, layout: stored.panels.layout, inSession: JSON.stringify(window.__snapshot).includes('ui.arrangement') };
    });
    expect(kept.places).toEqual(['scene', 'layout']);
    expect(kept.scene).toMatchObject({ tab: 'camera', collapsed: true });
    expect(kept.layout.collapsed ?? false).toBe(false);
    for (const field of ['x', 'y', 'height']) expect(kept.scene).not.toHaveProperty(field);
    expect(kept.inSession).toBe(true);

    // A reload: a new instance, a new interface and the code of the recipe; then the session arrives.
    const reload = async () => {
      await page.evaluate(async () => {
        window.__shell.destroy();
        document.querySelector('#sidebar').replaceChildren();
        await window.__ui.create({}, { width: 640, height: 420 });
        const { lib, helios } = window.__ui;
        window.__shell = new lib.HeliosUI({ helios, preset: 'none', shortcuts: false });
        await window.__shell.ready;
      });
    };
    const restore = () => page.evaluate(async () => { await window.__ui.helios.storage.restoreSessionSnapshot(window.__snapshot); });
    await reload();
    await recipe();
    await frames(page);
    expect(await left()).toEqual(['canvas', false, true]);
    await restore();
    await frames(page, 4);
    expect(await left()).toEqual(['camera', true, false]);
    await expect(side.getByRole('button', { name: 'Collapse Layout' })).toHaveCount(1);
    await expect(side.getByRole('button', { name: 'Expand Scene & effects' })).toHaveCount(1);
    expect(await page.evaluate(() => document.querySelectorAll('#sidebar helios-panel').length)).toBe(2);

    // The other order: the session is there before the host mounts. `collapsed: true` is for a panel without a state.
    await reload();
    await restore();
    await frames(page);
    expect(await page.evaluate(() => [window.__shell.arrangement.keys('external'), document.querySelectorAll('#sidebar helios-panel').length])).toEqual([['scene', 'layout'], 0]);
    await recipe();
    await frames(page, 4);
    expect(await left()).toEqual(['camera', true, false]);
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

  test('a mounted panel stays mounted while its place is out of the page, and works when the place returns; unmount takes it away', async ({ page }) => {
    const watch = watchPage(page);
    await openHost(page);
    const SCALE = 'behaviors.appearance.nodeSizeScale';
    const result = await page.evaluate(async (key) => {
      const ui = window.__shell;
      const side = document.getElementById('sidebar');
      const wait = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const panel = ui.mount('mapping', side);
      await panel.updateComplete;
      await wait();
      const rows = () => panel.querySelectorAll('.helios-setting, helios-setting-row').length;
      const before = rows();
      // The host takes its sidebar out of the page, as a layout that shows one pane at a time does.
      side.remove();
      await wait();
      const away = [ui.isOpen('mapping'), panel.isConnected, ui.panel('mapping') === panel];
      window.__ui.helios.states.set(key, 1.75);
      document.body.append(side);
      await wait();
      await wait();
      const row = panel.querySelector(`.helios-setting[key="${key}"]`);
      const back = [ui.isOpen('mapping'), panel.isConnected, rows() === before, row ? row.controlElement.value : null];
      const gone = [ui.unmount('mapping'), ui.isOpen('mapping'), panel.isConnected];
      return { before, away, back, gone };
    }, SCALE);
    expect(result.before).toBeGreaterThan(0);
    expect(result.away).toEqual([true, false, true]);
    // The control shows the value that was set while the panel was away.
    expect(result.back).toEqual([true, true, true, 1.75]);
    expect(result.gone).toEqual([true, false, false]);
    watch.assertClean();
  });

  test('extend-06: mounting a panel whose capability is missing throws an error that names the capability', async ({ page }) => {
    const watch = watchPage(page);
    await openHost(page, { preset: 'none', capabilities: { network: false } });
    const out = await page.evaluate(() => {
      const side = document.querySelector('#sidebar');
      const ui = window.__shell;
      const result = {};
      try { ui.mount('layout', side); result.layout = 'mounted'; } catch (error) { result.layout = error.message; }
      // The alias of an id is the same panel.
      try { ui.mount('style', side); result.mapping = 'mounted'; } catch (error) { result.mapping = error.message; }
      // Nothing was made, and nothing is kept for the panel.
      result.after = [side.querySelectorAll('helios-panel').length, ui.isOpen('layout'), ui.arrangement.keys('external')];
      // A panel whose capabilities are there is mounted.
      result.scene = ui.mount('scene', side).panelId;
      // Once the capability is there, so is the panel.
      ui.capabilities.set('network', true);
      result.later = ui.mount('layout', side).panelId;
      return result;
    });
    expect(out.layout).toBe('Helios UI: the panel "layout" cannot be mounted: it requires "network", which is not available.');
    expect(out.mapping).toBe('Helios UI: the panel "style" cannot be mounted: it requires "network", which is not available.');
    expect(out.after).toEqual([0, false, []]);
    expect(out.scene).toBe('scene');
    expect(out.later).toBe('layout');
    watch.assertClean();
  });

  test('scope: markup of the host is bound to the interface, and has its place back when the interface goes', async ({ page }) => {
    const watch = watchPage(page);
    await openHost(page);
    const out = await page.evaluate(async ([key]) => {
      const { helios } = window.__ui;
      const ui = window.__shell;
      const side = document.querySelector('#sidebar');
      side.innerHTML = `<h3 id="mine">Mine</h3><helios-setting key="${key}" label="Legends"></helios-setting><p id="after">After</p>`;
      const row = side.querySelector('helios-setting');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const result = {};
      // Outside a scope the row has no store: it shows nothing of the instance.
      result.before = row.controlElement?.value ?? null;
      const scope = ui.scope(side);
      window.__scope = scope;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      result.scope = [scope.localName, scope.parentElement === side, side.children.length, getComputedStyle(scope).display, ui.scope(side) === scope];
      result.order = [...scope.children].map((child) => child.id || child.localName);
      result.themed = getComputedStyle(row).getPropertyValue('--helios-ui-border').trim() !== '';
      result.bound = [row.controlElement?.localName, row.controlElement?.value, helios.states.get(key)];
      return result;
    }, [LEGENDS_ON]);
    expect(out.scope).toEqual(['helios-scope', true, 1, 'contents', true]);
    expect(out.order).toEqual(['mine', 'helios-setting', 'after']);
    expect(out.themed).toBe(true);
    expect(out.bound).toEqual(['helios-switch', true, true]);

    // The row writes the key of the instance, and follows it.
    await page.locator('#sidebar helios-setting').getByRole('switch').click();
    await frames(page);
    expect(await page.evaluate((key) => window.__ui.helios.states.get(key), LEGENDS_ON)).toBe(false);
    await page.evaluate((key) => { window.__ui.helios.states.set(key, true); }, LEGENDS_ON);
    await frames(page);
    await expect(page.locator('#sidebar helios-setting').getByRole('switch')).toHaveAttribute('aria-checked', 'true');

    // What the host adds later goes into the scope: a panel by its tag is the panel of the registry.
    await page.evaluate(async () => {
      window.__scope.insertAdjacentHTML('beforeend', '<helios-panel view="scene" header="tabs"></helios-panel>');
      await window.__scope.querySelector('helios-panel').updateComplete;
    });
    await frames(page);
    await expect(page.locator('#sidebar helios-panel').getByRole('tab', { name: 'Camera' })).toBeVisible();
    await expect(page.locator('#sidebar helios-panel .helios-setting-row').first()).toBeVisible();

    // The interface goes: the content is back in the element of the host, in its order.
    expect(await page.evaluate(() => {
      const side = document.querySelector('#sidebar');
      window.__shell.destroy();
      return [side.querySelectorAll('helios-scope').length, [...side.children].map((child) => child.id || child.localName)];
    })).toEqual([0, ['mine', 'helios-setting', 'after', 'helios-panel']]);
    watch.assertClean();
  });
});
