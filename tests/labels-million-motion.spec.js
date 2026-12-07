import { test, expect } from '@playwright/test';

// Explicit capacity regression: run serially on native WebGPU, without other
// GPU workloads. Ordinary CI still covers the underlying stale-sample rules
// deterministically in labelSystemOrchestration.test.js.
for (const running of [true, false]) {
test(`million-node labels retain visible coverage after zoom and rotation, layout ${running ? 'running' : 'stopped'} @webgpu`, async ({ page }, testInfo) => {
  test.skip(process.env.HELIOS_LABEL_MILLION !== '1', 'Opt in to the million-node native GPU workload');
  test.setTimeout(180_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1700, height: 1000 });
  await page.goto(process.env.HELIOS_LABEL_TEST_URL ?? '/?session=0&nodes=1000000&seed=1');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready, null, { timeout: 120_000 });
  await page.evaluate(() => { window.__helios.labels({ mode: 'auto' }); });
  expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe('webgpu');
  await page.evaluate(() => {
    const h = window.__helios;
    h.behavior.layout.pauseOnInteraction(false);
    h.layout().setSettings({ autoStopAtAlphaMin: false });
    h.startLayout(); h.layout().reheat();
  });
  await page.waitForTimeout(5000);
  await page.evaluate(running => {
    window.__helios.cameraControls({ autoFit: false });
    if (!running) window.__helios.stopLayout('test-stopped');
  }, running);
  const bounds = await page.locator('canvas.helios-layer-canvas3d').boundingBox();
  const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  for (let i = 0; i < 16; i++) { await page.mouse.wheel(0, -80); await page.waitForTimeout(70); }
  await page.waitForTimeout(2500);
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 80); await page.waitForTimeout(70); }
  await page.waitForTimeout(500);
  await page.mouse.down();
  for (let i = 1; i <= 24; i++) {
    await page.mouse.move(x + i * 5, y + 20 * Math.sin(i * 0.1));
    await page.waitForTimeout(45);
  }
  await page.mouse.up(); await page.mouse.move(50, 50);
  const samples = [];
  // No more input: repair must continue while the layout is running.
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(1000);
    samples.push(await page.evaluate(() => {
      const h = window.__helios, s = h.behavior.labels._system;
      const d = s.getDiagnostics({ includeHistory: false });
      const viewport = h.layers.canvas.getBoundingClientRect();
      const visible = [...document.querySelectorAll('.helios-label-layer text[data-node-id]')]
        .filter(node => Number(getComputedStyle(node).opacity) > 0.5)
        .map(node => { const r = node.getBoundingClientRect(); return { x: r.x - viewport.x, y: r.y - viewport.y, w: r.width, h: r.height }; })
        .filter(r => r.x + r.w > 0 && r.y + r.h > 0 && r.x < viewport.width && r.y < viewport.height);
      const center = visible.filter(r => r.x >= 320 && r.x < viewport.width - 320);
      const cell = value => Math.max(0, Math.min(3, Math.floor(value * 4)));
      const occupiedCells = new Set(center.map(r => `${cell((r.x - 320) / (viewport.width - 640))},${cell(r.y / viewport.height)}`));
      return { visible: visible.length, cells: occupiedCells.size,
        coverage: 1 - d.transition.targetOnlyCount / Math.max(1, d.target.count),
        changes: d.totals.changes, layout: h.scheduler.getLayoutState(),
        backend: d.async.reducerBackend, tracking: d.tracking };
    }));
  }
  const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const tail = samples.slice(-4);
  const metrics = { visible: median(tail.map(x => x.visible)), cells: median(tail.map(x => x.cells)),
    coverage: median(tail.map(x => x.coverage)), autonomousChanges: samples.at(-1).changes - samples[0].changes };
  await testInfo.attach('million-motion', { body: JSON.stringify({ metrics, samples, errors }), contentType: 'application/json' });
  await testInfo.attach('running-after', { body: await page.screenshot(), contentType: 'image/png' });
  console.log('LABEL_MILLION_MOTION', JSON.stringify({ running, ...metrics }));
  expect(errors).toEqual([]);
  expect(samples.every(x => x.layout === (running ? 'running' : 'stopped') && x.backend === 'webgpu')).toBe(true);
  expect(metrics.visible).toBeGreaterThanOrEqual(60);
  expect(metrics.cells).toBeGreaterThanOrEqual(8);
  expect(metrics.coverage).toBeGreaterThan(0.05);
  if (running) expect(metrics.autonomousChanges).toBeGreaterThan(10);
  await page.evaluate(() => window.__helios.stopLayout('test-complete'));
});
}
