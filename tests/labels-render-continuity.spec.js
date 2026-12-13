import { test, expect } from '@playwright/test';

// Audit the rendered SVG against the newest sampled world position projected
// with the current camera, rather than inferring visual stability from IDs.
async function installVisualAudit(page) {
  await page.evaluate(() => {
    const h = window.__helios;
    const s = h.behavior.labels._system;
    const audit = window.__labelVisualAudit = {
      phase: 'initial', frames: 0, compared: 0, laggedCompared: 0,
      maxAnchorError: 0, unsafeObserved: 0, unsafeRendered: 0,
      violations: [], phases: {},
    };
    const render = s.renderer.render;
    s.renderer.render = function (...args) {
      const result = render.apply(this, args);
      const c = h.renderer.camera;
      const m = c.viewProjectionMatrix;
      const { width, height } = c.viewport;
      const phase = audit.phases[audit.phase] ??= { frames: 0, compared: 0, maxAnchorError: 0 };
      audit.frames++; phase.frames++;
      const nodes = new Map(Array.from(this.group.querySelectorAll('[data-node-id]'), n => [Number(n.dataset.nodeId), n]));
      for (const state of s.transitionManager.displayedState) {
        const world = s.observer._worldById.get(state.id);
        if (!world) continue;
        const { x, y, z } = world;
        const cx = m[0]*x+m[4]*y+m[8]*z+m[12];
        const cy = m[1]*x+m[5]*y+m[9]*z+m[13];
        const cz = m[2]*x+m[6]*y+m[10]*z+m[14];
        const cw = m[3]*x+m[7]*y+m[11]*z+m[15];
        const node = nodes.get(state.id);
        const visible = node && Number(node.style.opacity) > 0.05;
        const unsafe = cw <= 1e-6 || cz < -cw || cz > cw;
        if (unsafe) {
          audit.unsafeObserved++;
          if (visible) audit.unsafeRendered++;
          continue;
        }
        if (!visible) continue;
        const expectedX = (cx / cw * 0.5 + 0.5) * width;
        const expectedY = (0.5 - cy / cw * 0.5) * height;
        const error = Math.hypot(Number(node.dataset.anchorX)-expectedX, Number(node.dataset.anchorY)-expectedY);
        audit.compared++; phase.compared++;
        if (performance.now() - world.sampledAt > 160) audit.laggedCompared++;
        audit.maxAnchorError = Math.max(audit.maxAnchorError, error);
        phase.maxAnchorError = Math.max(phase.maxAnchorError, error);
        if (error > 1 && audit.violations.length < 12) audit.violations.push({ phase: audit.phase, id: state.id, error });
      }
      return result;
    };
  });
}

for (const mode of ['3d', '2d']) {
  test(`real WS ${mode} labels stay attached through window/panel resize and running layout @webgpu`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.HELIOS_LABEL_TEST_URL ?? '/?session=0&interface=studio&documents=0');
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    await page.evaluate(() => { window.__helios.labels({ mode: 'auto' }); });
    // A docked panel whose dock the test resizes: the Labels tab of Mapping & style.
    await page.evaluate(async () => {
      await window.__heliosUI.ready;
      window.__heliosUI.open('mapping', { tab: 'labels' });
    });
    await expect(page.locator('helios-panel[panel-id="mapping"]').first()).toBeVisible();
    await page.evaluate(async mode => { await window.__helios.setMode(mode, { animate: false }); }, mode);
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => window.__HELIOS_SYNTHETIC_DATASET__?.model)).toBe('watts-strogatz');
    if (process.env.HELIOS_REQUIRE_WEBGPU === '1') {
      expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe('webgpu');
    }
    await installVisualAudit(page);
    await page.evaluate(() => { window.__labelVisualAudit.phase = 'window-resize'; });
    for (let i = 0; i < 24; i++) {
      await page.setViewportSize({ width: Math.round(1280 + 120*Math.sin(i*0.22)), height: Math.round(720 + 60*Math.sin(i*0.2)) });
      await page.waitForTimeout(40);
    }
    await page.evaluate(() => { window.__labelVisualAudit.phase = 'panel-resize'; });
    const handle = page.getByRole('separator', { name: /^Resize (left|right) dock$/ }).filter({ visible: true }).first();
    const box = await handle.boundingBox();
    expect(box).not.toBeNull();
    const dockedPanel = page.locator('helios-panel[panel-id="mapping"]').first();
    const panelBefore = await dockedPanel.evaluate(n => n.getBoundingClientRect().width);
    await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
    await page.mouse.down();
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(box.x + box.width/2 + i*4, box.y + box.height/2);
      await page.waitForTimeout(40);
    }
    await page.mouse.up();
    const panelAfter = await dockedPanel.evaluate(n => n.getBoundingClientRect().width);
    expect(Math.abs(panelAfter - panelBefore)).toBeGreaterThan(20);
    await page.evaluate(() => { window.__labelVisualAudit.phase = 'layout-motion'; window.__helios.startLayout(); });
    const canvas = await page.locator('canvas.helios-layer-canvas3d').first().boundingBox();
    await page.mouse.move(canvas.x + canvas.width*0.6, canvas.y + canvas.height*0.55);
    await page.mouse.down();
    for (let i = 1; i <= 48; i++) {
      await page.mouse.move(canvas.x + canvas.width*0.6 + 130*Math.sin(i*0.1), canvas.y + canvas.height*0.55 + 45*Math.sin(i*0.13));
      await page.waitForTimeout(45);
    }
    await page.mouse.up();
    if (mode === '3d') {
      await page.evaluate(() => {
        const h = window.__helios;
        window.__labelVisualAudit.phase = 'camera-crossing';
        h.setCameraPose({ distance: h.renderer.camera.distance*0.1 }, { source: 'interaction' });
      });
      await page.waitForTimeout(2000);
    }
    const audit = await page.evaluate(() => window.__labelVisualAudit);
    console.log('LABEL_VISUAL_AUDIT', JSON.stringify({ mode, ...audit }));
    await testInfo.attach(`render-audit-${mode}.json`, { body: JSON.stringify(audit, null, 2), contentType: 'application/json' });
    expect(errors).toEqual([]);
    expect(audit.frames).toBeGreaterThan(60);
    expect(audit.compared).toBeGreaterThan(1000);
    expect(audit.maxAnchorError, JSON.stringify(audit)).toBeLessThan(1);
    expect(audit.unsafeRendered, JSON.stringify(audit)).toBe(0);
    for (const phase of ['window-resize', 'panel-resize', 'layout-motion']) {
      expect(audit.phases[phase].compared, phase).toBeGreaterThan(100);
    }
    if (mode === '3d') expect(audit.unsafeObserved).toBeGreaterThan(0);
  });
}
