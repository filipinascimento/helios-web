import { test, expect } from '@playwright/test';

const lines = page => page.locator('.helios-label-layer text[data-node-id]').evaluateAll(nodes =>
  nodes.map(node => ({ id: Number(node.dataset.nodeId), lines: Array.from(node.querySelectorAll('tspan'), span => span.textContent) })),
);
for (const mode of ['2d', '3d']) {
  test(`${mode} multiline labels respond to the actual character and row controls`, async ({ page }, testInfo) => {
    test.setTimeout(60000);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(process.env.HELIOS_LABEL_TEST_URL ?? '/?session=0&nodes=10000');
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    expect(await page.evaluate(() => window.__HELIOS_SYNTHETIC_DATASET__?.model)).toBe('watts-strogatz');
    if (process.env.HELIOS_REQUIRE_WEBGPU === '1') expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe('webgpu');
    else if (process.env.HELIOS_LABEL_TEST_URL?.includes('renderer=webgl')) expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe('webgl2');
    await page.evaluate(async mode => {
      const h = window.__helios;
      h.labels({ mode: 'auto' });
      h.stopLayout('multiline-test');
      h.cameraControls({ autoFit: false });
      await h.setMode(mode, { animate: false });
    }, mode);
    await expect.poll(async () => (await lines(page)).length).toBeGreaterThan(20);
    await page.locator('helios-panel[heading="Scene"]').getByRole('button', { name: 'Labels', exact: true }).click();
    const setRow = async (title, value) => {
      const input = page.locator(`.helios-ui-row:has(.helios-ui-label__title:has-text("${title}"))`).first().locator('input[type="number"]').first();
      await input.fill(String(value));
      await input.dispatchEvent('change');
    };
    await setRow('Max Rows', 2);
    await setRow('Max Chars', 2);
    expect(await page.evaluate(() => window.__helios.behavior.labels.maxChars())).toBe(2);
    await expect.poll(async () => {
      const all = await lines(page);
      return all.length > 20 && all.every(entry => JSON.stringify(entry.lines) === '["no","d…"]');
    }, { timeout: 6000 }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`two-character-rows-${mode}.png`) });
    await setRow('Max Rows', 1);
    await expect.poll(async () => {
      const all = await lines(page);
      return all.length > 20 && all.every(entry => JSON.stringify(entry.lines) === '["n…"]');
    }).toBe(true);
    await setRow('Max Chars', 45);
    await setRow('Max Rows', 2);
    await expect.poll(async () => {
      const all = await lines(page);
      return all.length > 20 && all.every(entry => entry.lines.length === 1 && entry.lines[0] === `node-${entry.id}`);
    }, { timeout: 6000 }).toBe(true);
    await page.evaluate(() => { window.__helios.labels({ source: () => 'First\nSecond\nThird', maxChars: 0, maxRows: 2 }); });
    await expect.poll(async () => {
      const all = await lines(page);
      return all.length > 10 && all.every(entry => JSON.stringify(entry.lines) === '["First","Second…"]');
    }).toBe(true);
  });
}
