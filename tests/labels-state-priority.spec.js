import { test, expect } from '@playwright/test';

const baseIds = page => page.locator('.helios-label-layer text[data-node-id]').evaluateAll(
  nodes => nodes.map(node => Number(node.dataset.nodeId)).sort((a, b) => a - b),
);
for (const mode of ['2d', '3d']) {
  test(`${mode} real WS labels prefer selected then highlighted then ordinary nodes`, async ({ page }, testInfo) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(process.env.HELIOS_LABEL_TEST_URL ?? '/?session=0&nodes=10000');
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    expect(await page.evaluate(() => window.__HELIOS_SYNTHETIC_DATASET__?.model)).toBe('watts-strogatz');
    if (process.env.HELIOS_REQUIRE_WEBGPU === '1') {
      expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe('webgpu');
    } else if (process.env.HELIOS_LABEL_TEST_URL?.includes('renderer=webgl')) {
      expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe('webgl2');
    }
    await page.evaluate(async mode => {
      const h = window.__helios;
      h.labels({ mode: 'auto' });
      h.stopLayout('state-priority-test');
      h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
      await h.setMode(mode, { animate: false });
      h.behavior.selection.clearSelection();
      // Preference must work even when state styling makes the node SMALLER.
      h.nodeStateStyle('SELECTED', { sizeMul: 0.5, outlineWidthMul: 1 });
      h.nodeStateStyle('HIGHLIGHTED', { sizeMul: 0.75, outlineWidthMul: 1 });
    }, mode);
    await expect.poll(async () => (await baseIds(page)).length).toBeGreaterThan(20);
    const candidates = await baseIds(page);
    const selected = candidates.at(-1);
    const highlighted = candidates.at(-2);
    await page.evaluate(({ selected, highlighted }) => {
      const h = window.__helios;
      h.nodeState([highlighted, selected], 'HIGHLIGHTED', { mode: 'add' });
      h.behavior.selection.setNodeSelected(selected, true);
      h.labels({ maxVisible: 1 });
    }, { selected, highlighted });
    await expect.poll(() => baseIds(page), { timeout: 12000 }).toEqual([selected]);
    const selectedTarget = await page.evaluate(() => window.__helios.behavior.labels._system._target.entries[0]);
    expect(selectedTarget.semanticBand).toBe(2);
    if (process.env.HELIOS_REQUIRE_WEBGPU === '1') {
      expect(await page.evaluate(() => window.__helios.behavior.labels._system._lastReducerBackend)).toBe('webgpu');
      expect(await page.evaluate(() => window.__helios.behavior.labels._system._gpuReducerFailed)).toBe(false);
    }
    await page.screenshot({ path: testInfo.outputPath(`priority-selected-${mode}.png`) });

    // The old resident must lose its selection priority without camera motion.
    await page.evaluate(id => {
      const h = window.__helios;
      h.behavior.selection.setNodeSelected(id, false);
      h.nodeState([id], 'HIGHLIGHTED', { mode: 'remove' });
    }, selected);
    await expect.poll(() => baseIds(page), { timeout: 12000 }).toEqual([highlighted]);
    expect(await page.evaluate(() => window.__helios.behavior.labels._system._target.entries[0].semanticBand)).toBe(1);

    // A new selected node displaces a settled highlighted resident.
    await page.evaluate(id => window.__helios.behavior.selection.setNodeSelected(id, true), selected);
    await expect.poll(() => baseIds(page), { timeout: 12000 }).toEqual([selected]);
    await page.evaluate(({ selected, highlighted }) => {
      const h = window.__helios;
      h.behavior.selection.setNodeSelected(selected, false);
      h.nodeState([highlighted], 'HIGHLIGHTED', { mode: 'remove' });
    }, { selected, highlighted });
    await expect.poll(async () => (await baseIds(page)).length).toBe(1);
    await expect.poll(() => page.evaluate(() => window.__helios.behavior.labels._system._target.entries[0]?.semanticBand)).toBe(0);
  });
}
