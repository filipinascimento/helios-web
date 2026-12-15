// The Inspector tab of Inspect & select and the engine's inspector picking: the tab keeps it on while it can be
// seen, shows a picked element without selecting it, "Select", "Edit network", "Pick on graph" and the status of a
// removed element. The 0.12 behaviour is that of `createInspectorPanel` (489f14a, src/ui/panels/InspectorPanel.js).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance with a Name attribute, the interface over it, and the Inspector tab open. The engine's `on` is
// counted for `inspector:pick`, so that a test can see that no listener is left. The interface is `window.__shell`.
async function openInspector(page, { width = 1000, height = 720, layout = 'desktop', params = undefined } = {}) {
  await page.setViewportSize({ width, height });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width: Math.min(width, 640), height: Math.min(height, 420) }), [width, height]);
  await page.evaluate(async ([layout, params]) => {
    const { lib, helios, AttributeType } = window.__ui;
    const network = helios.network;
    // The picking scopes are off: what is kept on afterwards is the Inspector's.
    helios.disableNodePicking();
    helios.disableEdgePicking();
    network.defineNodeAttribute('Name', AttributeType.String, 1);
    const nodes = network.withBufferAccess(() => Array.from(network.nodeIndices), { nodeIndices: true });
    nodes.forEach((id, index) => network.setNodeStringAttribute('Name', id, `node ${index}`));
    window.__pickListeners = 0;
    const on = helios.on.bind(helios);
    helios.on = (type, handler, options) => {
      const off = on(type, handler, options);
      if (type !== 'inspector:pick') return off;
      window.__pickListeners += 1;
      let done = false;
      return () => {
        if (!done) window.__pickListeners -= 1;
        done = true;
        return off();
      };
    };
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout, shortcuts: false });
    await window.__shell.ready;
    window.__shell.open('inspect', { tab: 'inspect', ...(params ? { params } : {}) });
    await window.__shell.panel('inspect').updateComplete;
  }, [layout, params ?? null]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Inspect & select' }) });
}

const users = (page) => page.evaluate(() => window.__ui.helios._inspectorPickingUsers ?? 0);
const pick = (page, kind, index) => page.evaluate(([kind, index]) => {
  window.__ui.helios.emit('inspector:pick', { x: 0, y: 0, kind, index });
}, [kind, index]);
const selected = (page) => page.evaluate(() => {
  const state = window.__ui.helios.behavior.selection.state;
  return { nodes: [...state.selectedNodes], edges: [...state.selectedEdges] };
});

test.describe('Inspect & select: inspector picking', () => {
  test('the Inspector tab keeps inspector picking on while it can be seen, and leaves nothing when it closes', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspector(page);
    await expect.poll(() => users(page)).toBe(1);
    expect(await page.evaluate(() => window.__pickListeners)).toBe(1);
    // Another tab: released, once.
    await page.evaluate(() => window.__shell.open('inspect', { tab: 'select' }));
    await expect.poll(() => users(page)).toBe(0);
    await page.evaluate(() => window.__shell.open('inspect', { tab: 'inspect' }));
    await expect.poll(() => users(page)).toBe(1);
    // Collapsed, and the interface hidden.
    await page.evaluate(() => { window.__shell.panel('inspect').collapsed = true; });
    await expect.poll(() => users(page)).toBe(0);
    await page.evaluate(() => { window.__shell.panel('inspect').collapsed = false; });
    await expect.poll(() => users(page)).toBe(1);
    await page.evaluate(() => { window.__shell.interfaceBehavior.interfaceVisible(false); });
    await expect.poll(() => users(page)).toBe(0);
    await page.evaluate(() => { window.__shell.interfaceBehavior.interfaceVisible(true); });
    await expect.poll(() => users(page)).toBe(1);
    // No "Pick on graph" on a desktop.
    await expect(panel.getByRole('button', { name: 'Pick on graph' })).toHaveCount(0);
    expect(await page.evaluate(async () => {
      const helios = window.__ui.helios;
      window.__shell.close('inspect');
      await new Promise((resolve) => setTimeout(resolve, 0));
      return [helios._inspectorPickingUsers, helios._pickingListenersAttached === true, helios._hasHoverPickingEnabled(), window.__pickListeners];
    })).toEqual([0, false, false, 0]);
    watch.assertClean();
  });

  test('a pick shows the element without selecting it, and the selection takes its place when it changes', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspector(page);
    const heading = panel.locator('.helios-inspector-grid__heading');
    const selectButton = panel.getByRole('button', { name: 'Select', exact: true });
    await pick(page, 'node', 3);
    await expect(heading).toHaveText('Node 3');
    await expect(panel.getByText('node 3', { exact: true })).toBeVisible();
    expect(await selected(page)).toEqual({ nodes: [], edges: [] });
    await expect(selectButton).toBeVisible();
    // More than one node selected: the selection is shown, and a pick of a node keeps it.
    await page.evaluate(() => window.__ui.helios.behavior.selection.selectNodes([1, 2], { mode: 'replace' }));
    await expect(heading).toHaveText('2 selected nodes');
    await pick(page, 'node', 5);
    await expect(heading).toHaveText('2 selected nodes');
    // An edge is shown over it.
    await pick(page, 'edge', 4);
    await expect(heading).toHaveText('Edge 4');
    // A selection emptied leaves the pick shown.
    await page.evaluate(() => window.__ui.helios.behavior.selection.clearSelection());
    await expect(heading).toHaveText('Edge 4');
    // "Select" selects the picked element through the selection behavior.
    await selectButton.click();
    expect(await selected(page)).toEqual({ nodes: [], edges: [4] });
    await expect(selectButton).toBeHidden();
    await expect(heading).toHaveText('Edge 4');
    // A click on nothing shows the selection.
    await pick(page, null, -1);
    await expect(heading).toHaveText('Edge 4');
    await page.evaluate(() => window.__ui.helios.behavior.selection.clearSelection());
    await expect(panel.getByText('No nodes selected.')).toBeVisible();
    watch.assertClean();
  });

  test('a picked element that leaves the network is said to be removed, and its fields go', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspector(page);
    await pick(page, 'node', 6);
    await expect(panel.locator('.helios-inspector-grid__heading')).toHaveText('Node 6');
    await page.evaluate(() => window.__ui.helios.network.removeNodes([6]));
    await expect(panel.getByRole('status')).toHaveText('The inspected element was removed.');
    await expect(panel.locator('.helios-inspector-grid__content')).toBeHidden();
    // A node made in its place is not shown for it.
    await page.evaluate(() => window.__ui.helios.network.addNodes(1));
    await frames(page);
    await expect(panel.locator('.helios-inspector-grid__content')).toBeHidden();
    watch.assertClean();
  });

  test('"Edit network" is shown while editable follows the engine, and turns editing on and off', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspector(page);
    const toggle = panel.getByRole('switch', { name: 'Edit network' });
    // The switch comes with an element: with nothing inspected the tab is one line.
    await expect(panel.getByText('No nodes selected.')).toBeVisible();
    await expect(toggle).toBeHidden();
    await page.evaluate(() => window.__ui.helios.behavior.selection.selectNodes([1], { mode: 'replace' }));
    await expect(toggle).toBeVisible();
    expect(await page.evaluate(() => window.__ui.helios.editing())).toBe(false);
    await toggle.click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.editing())).toBe(true);
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.editing())).toBe(false);
    // A host that fixes editable has no switch; the change is patched.
    await page.evaluate(() => { window.__shell.panel('inspect').viewInstance.editable = false; });
    await expect(toggle).toHaveCount(0);
    await page.evaluate(() => { window.__shell.panel('inspect').viewInstance.editable = null; });
    await expect(toggle).toBeVisible();
    watch.assertClean();
  });

  test('read-only from params: no "Edit network"', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspector(page, { params: { editable: false } });
    await expect(panel.locator('.helios-inspector-grid')).toBeVisible();
    await expect(panel.getByRole('switch', { name: 'Edit network' })).toHaveCount(0);
    watch.assertClean();
  });

  test('"Pick on graph" in the phone layout lowers the sheet, and a pick or Escape brings it back', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspector(page, { width: 390, height: 760, layout: 'phone' });
    const sheetSize = () => page.evaluate(() => document.querySelector('.helios-sheet')?.size ?? null);
    const before = await sheetSize();
    expect(before).not.toBe('peek');
    const start = panel.getByRole('button', { name: 'Pick on graph' });
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
    await start.click();
    await expect.poll(sheetSize).toBe('peek');
    await expect(cancel).toBeVisible();
    await expect.poll(() => users(page)).toBe(1);
    await pick(page, 'node', 2);
    await expect.poll(sheetSize).toBe(before);
    await expect(cancel).toBeHidden();
    await expect(panel.locator('.helios-inspector-grid__heading')).toHaveText('Node 2');
    expect(await selected(page)).toEqual({ nodes: [], edges: [] });
    // Escape ends it without a pick.
    await start.click();
    await expect.poll(sheetSize).toBe('peek');
    await page.keyboard.press('Escape');
    await expect.poll(sheetSize).toBe(before);
    await expect(cancel).toBeHidden();
    // "Cancel" ends it too.
    await start.click();
    await expect(cancel).toBeVisible();
    await cancel.click();
    await expect.poll(sheetSize).toBe(before);
    await expect(panel.locator('.helios-inspector-grid__heading')).toHaveText('Node 2');
    watch.assertClean();
  });
});
