import { test, expect } from '@playwright/test';

for (const mode of ['2d', '3d']) {
  test(`small WS ${mode} uses fresh bounded layout tracking @webgpu`, async ({ page }, testInfo) => {
    test.setTimeout(45_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/?session=0&nodes=1000&renderer=webgpu');
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    await page.evaluate(() => { window.__helios.labels({ mode: 'auto' }); });
    expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe('webgpu');
    expect(await page.evaluate(() => window.__HELIOS_SYNTHETIC_DATASET__?.model)).toBe('watts-strogatz');
    await page.evaluate(async mode => {
      const h = window.__helios;
      await h.setMode(mode, { animate: false });
      h.cameraControls({ autoFit: false });
      h.layout().setSettings({ autoStopAtAlphaMin: false });
      h.startLayout();
      h.layout().reheat();
    }, mode);
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const h = window.__helios;
      const s = h.behavior.labels._system;
      const o = s.observer;
      const audit = window.__trackingAudit = { reads: [], ages: [], inFlight: 0, maxInFlight: 0 };
      const read = o.host.readRenderedPositionsById.bind(o.host);
      o.host.readRenderedPositionsById = async (ids, options) => {
        if (options?.priority !== 'display-tracking') return read(ids, options);
        audit.maxInFlight = Math.max(audit.maxInFlight, ++audit.inFlight);
        try {
          const result = await read(ids, options);
          audit.reads.push({ count: ids.length, options, valid: !!result?.positions, reason: result?.reason });
          return result;
        } finally { audit.inFlight--; }
      };
      const render = s.renderer.render;
      s.renderer.render = function (...args) {
        const result = render.apply(this, args);
        const now = h.scheduler.now();
        for (const state of s.transitionManager.displayedState) {
          if (state.state === 'exiting') continue;
          const world = o._worldById.get(Number(state.id));
          if (Number.isFinite(world?.sampledAt)) audit.ages.push(Math.max(0, now - world.sampledAt));
        }
        return result;
      };
    });
    await page.waitForTimeout(2500);
    const audit = await page.evaluate(() => {
      window.__helios.stopLayout();
      return { ...window.__trackingAudit, diagnostics: window.__helios.behavior.labels._system.observer.getDiagnostics() };
    });
    audit.ages.sort((a, b) => a - b);
    const p95 = audit.ages[Math.floor(audit.ages.length * 0.95)];
    await testInfo.attach('tracking-summary', { body: JSON.stringify({
      mode, reads: audit.reads.length, sampleAgeP95: p95,
      maxInFlight: audit.maxInFlight, diagnostics: audit.diagnostics, invalid: audit.reads.filter(read => !read.valid),
    }, null, 2), contentType: 'application/json' });
    console.log('SMALL_WS_TRACKING', JSON.stringify({ mode, p95, reads: audit.reads.length, invalid: audit.reads.filter(read => !read.valid) }));
    expect(errors).toEqual([]);
    expect(audit.diagnostics.sampleIntervalMs).toBe(8);
    expect(audit.diagnostics.readbackMode).toBe('fresh');
    expect(audit.maxInFlight).toBe(1);
    expect(audit.reads.length).toBeGreaterThan(20);
    expect(audit.ages.length).toBeGreaterThan(100);
    expect(p95).toBeLessThan(200);
    for (const read of audit.reads) {
      expect(read.valid).toBe(true);
      expect(read.count).toBeLessThanOrEqual(audit.diagnostics.maxTrackedObservations);
      expect(read.count).toBeLessThan(1000);
      expect(read.options.preferCached).toBe(false);
      expect(read.options.deferReadback).toBe(false);
      expect(read.options.allowStaleVersion).toBe(false);
    }
  });
}
