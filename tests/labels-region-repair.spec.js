import { test, expect } from '@playwright/test';
import { installLabelOverlapAudit } from './helpers/labelOverlapAudit.js';

// The previous continuity tests could pass with the entire original label set
// frozen in a dense region. This acceptance test measures visible text overlap
// and adoption of the current target while the layout remains running.
test('running WS rotation repairs crowded labels and adopts the current field @webgpu', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (process.env.HELIOS_LABEL_BASELINE_SOURCE) {
    await page.route('**/src/labels/LabelSystem.js*', route => route.fulfill({
      contentType: 'text/javascript', path: process.env.HELIOS_LABEL_BASELINE_SOURCE,
    }));
  }
  await page.setViewportSize({ width: 1700, height: 1000 });
  await page.goto(process.env.HELIOS_LABEL_TEST_URL ?? '/?session=0&nodes=10000');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(() => { window.__helios.labels({ mode: 'auto' }); });
  expect(await page.evaluate(() => window.__HELIOS_SYNTHETIC_DATASET__?.model)).toBe('watts-strogatz');
  if (process.env.HELIOS_REQUIRE_WEBGPU === '1') {
    expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe('webgpu');
  }
  await page.evaluate(() => {
    const h = window.__helios;
    h.layout().setSettings({ autoStopAtAlphaMin: false });
    h.startLayout();
    h.layout().reheat();
  });
  await page.waitForTimeout(5000);
  await page.evaluate(() => window.__helios.cameraControls({ autoFit: false }));
  await installLabelOverlapAudit(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.audit.phase = 'rotate'; });
  const canvas = await page.locator('canvas.helios-layer-canvas3d').boundingBox();
  const x = canvas.x + canvas.width / 2, y = canvas.y + canvas.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 70; i++) {
    await page.mouse.move(x + i * 5, y + 60 * Math.sin(i * 0.04));
    await page.waitForTimeout(40);
  }
  // Hold the pointer: improvements must not depend on mouse-up.
  await page.evaluate(() => { window.audit.phase = 'held'; });
  await page.waitForTimeout(1500);
  await page.mouse.up();
  await page.evaluate(() => { window.audit.phase = 'running-after'; });
  await page.waitForTimeout(3000);
  const data = await page.evaluate(() => ({ ...window.audit, layout: window.__helios.scheduler.getLayoutState() }));
  const finalFrames = data.frames.filter(frame => frame.phase === 'running-after'
    && frame.at > data.frames.at(-1).at - 1000);
  const held = data.frames.filter(frame => frame.phase === 'held');
  const p95 = values => values.sort((a, b) => a - b)[Math.floor(values.length * 0.95)];
  const metrics = {
    finalOverlapP95: p95(finalFrames.map(frame => frame.overlaps)),
    finalTargetCoverage: finalFrames.at(-1).coverage,
    heldChanges: held.at(-1).changes - held[0].changes,
    rotationChanges: held.at(-1).changes - data.frames[0].changes,
    finalVisible: finalFrames.at(-1).ids.length,
    layout: data.layout,
  };
  console.log('LABEL_REGION_REPAIR', JSON.stringify(metrics));
  await testInfo.attach('overlap-trace', { body: JSON.stringify({ metrics, ...data }), contentType: 'application/json' });
  await testInfo.attach('running-after', { body: await page.screenshot(), contentType: 'image/png' });
  expect(errors).toEqual([]);
  expect(data.layout).toBe('running');
  expect(metrics.finalVisible).toBeGreaterThan(30);
  expect(metrics.rotationChanges).toBeGreaterThan(10);
  expect(metrics.heldChanges).toBeGreaterThan(0);
  // Retention intentionally permits a noncanonical subset. Require actual
  // current-field adoption, not an arbitrary percentage of exact target IDs.
  expect(metrics.finalTargetCoverage).toBeGreaterThan(0);
  expect(metrics.finalOverlapP95).toBeLessThanOrEqual(12);
});
