import { expect, test } from '@playwright/test';

for (const renderer of ['webgl', 'webgpu']) {
  test(`${renderer === 'webgpu' ? '@webgpu ' : ''}selected edge direction matches drawn and picked reciprocal edges`, async ({ page }) => {
    await page.goto(`/?dataset=parallel-edges&renderer=${renderer}&mode=2d&session=0&routing=offset`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready && !window.__helios._pendingFrameNetwork);
    await page.evaluate(() => {
      const h = window.__helios;
      h.network.removeEdges([1, 3, 4, 5, 6, 7]);
      h.edgeMapper.channel('decoration').constant('solid').done();
      h._applyMappersSafely();
      h.interactionRenderOrder(true);
      h.behavior.selection.selectNodes([0]);
      // Hide inherited selection so the remaining visible and pickable IDs are unambiguous.
      h.edgeStateStyle('SELECTED', { discard: true });
    });
    const probe = () => page.evaluate(async () => {
      const { probeParallelEdges } = await import('/tests/fixtures/parallel-edge-probe.js');
      return probeParallelEdges('offset');
    });
    // "Direction" in the fold "Connected edges" of the Interaction styles tab of the Inspector panel
    // (0.12: "Selected edge direction" of the Selection panel).
    await page.evaluate(async () => {
      await window.__heliosUI.ready;
      window.__heliosUI.open('inspect', { tab: 'states' });
    });
    const inspect = page.locator('helios-panel[panel-id="inspect"]').first();
    await inspect.getByText('Connected edges', { exact: true }).click();
    const selection = inspect.getByRole('combobox', { name: 'Direction', exact: true });
    // The options of the select are named, not keyed: "Outgoing", "Incoming", "Both".
    const directionLabel = direction => direction[0].toUpperCase() + direction.slice(1);
    await expect(selection).toHaveValue(directionLabel('both'));
    // Keep node size and geometry constant while recording each edge's pick coordinates.
    // With "On selection" off the row is hidden and keeps its value (0.12 disabled the select).
    await page.evaluate(() => { window.__helios.behavior.selection.update({ selectedConnectedEdges: false }); });
    await expect(selection).toBeHidden();
    const baseline = await probe();
    expect(baseline.ids).toEqual([0, 2]);
    await page.evaluate(() => { window.__helios.behavior.selection.update({ selectedConnectedEdges: true }); });
    await expect(selection).toBeVisible();
    await expect(selection).toHaveValue(directionLabel('both'));
    for (const [direction, visible] of [['outgoing', [2]], ['incoming', [0]], ['both', []]]) {
      await selection.selectOption({ label: directionLabel(direction) }, { force: true });
      const result = await probe();
      expect(result.ids, direction).toEqual(visible);
      expect(result.misses, direction).toEqual([]);
      expect(result.gaps, direction).toEqual([]);
      if (direction !== 'both') {
        const last = await page.evaluate(() => {
          const n = window.__helios.network;
          return n.withBufferAccess(() => n.edgeIndices.at(-1), { edgeIndices: true });
        });
        expect(last).toBe(direction === 'outgoing' ? 0 : 2);
      }
      const picked = await page.evaluate(async points => {
        const tracker = window.__helios.attributeTracker;
        return Promise.all(points.map(async xy => (await tracker.pick(...xy)).edge));
      }, [baseline.pickPoints[0], baseline.pickPoints[2]]);
      expect(picked).toEqual([0, 2].map(id => visible.includes(id) ? id : -1));
    }
    await selection.selectOption({ label: directionLabel('outgoing') }, { force: true });
    await page.evaluate(() => { window.__helios.behavior.selection.selectEdges([2]); });
    expect((await probe()).ids).toEqual([]);
    await page.evaluate(() => {
      const s = window.__helios.behavior.selection;
      s.selectEdges([], { mode: 'replace' });
      s.selectNodes([0, 1], { mode: 'replace' });
    });
    expect((await probe()).ids).toEqual([]);
  });
}

for (const renderer of ['webgl', 'webgpu']) {
  test(`${renderer === 'webgpu' ? '@webgpu ' : ''}fast lines and nodes respect hover and no-state discard in picking`, async ({ page }) => {
    await page.goto(`/?dataset=edge-styles&renderer=${renderer}&mode=2d&session=0`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready && !window.__helios._pendingFrameNetwork);
    const values = await page.evaluate(async () => {
      const h = window.__helios;
      h.edgeMapper.channel('decoration').constant('solid').done();
      h._applyMappersSafely();
      h.edgeFastRendering(true).edgeAdaptiveQuality({ enabled: false });
      h.cameraControls({ autoFit: false });
      h.stopCameraTransition();
      const camera = h.renderer.camera;
      camera.zoom = 1;
      camera.setTarget([0, 0, 0]);
      h.enableAttributeTracking('$index', '$index', { resolutionScale: 1, trackDepth: true });
      await h.renderAttributeTracking();
      const { width, height } = h.layers.canvas.getBoundingClientRect();
      const m = camera.getUniforms().viewProjection;
      const project = (x, y) => {
        const w = x * m[3] + y * m[7] + m[15];
        return [Math.floor((1 + (x * m[0] + y * m[4] + m[12]) / w) * width / 2) + 0.5,
          Math.floor((1 - (x * m[1] + y * m[5] + m[13]) / w) * height / 2) + 0.5];
      };
      const node = project(-100, 60);
      const edge = project(0, 60);
      const pixel = 1 / h.attributeTracker.size.devicePixelRatio;
      for (const dy of [0, -pixel, pixel, -2 * pixel, 2 * pixel]) {
        if ((await h.attributeTracker.pick(edge[0], edge[1] + dy)).edge === 0) {
          edge[1] += dy;
          break;
        }
      }
      const sample = async () => {
        await h.renderAttributeTracking();
        return [(await h.attributeTracker.pick(...node)).node, (await h.attributeTracker.pick(...edge)).edge];
      };
      const base = await sample();
      h.nodeHoverStyle({ discard: true });
      h.edgeHoverStyle({ discard: true });
      h.hoverNodeState(0, 'HOVER');
      h.hoverEdgeState(0, 'HOVER');
      const hover = await sample();
      h.hoverNodeState(null, 0);
      h.hoverEdgeState(null, 0);
      const restored = await sample();
      h.nodeNoStateStyle({ discard: true });
      h.edgeNoStateStyle({ discard: true });
      return { base, hover, restored, noState: await sample(), mode: h.renderer.graphLayer.getEffectiveEdgeRenderingMode() };
    });
    expect(values).toEqual({ base: [0, 0], hover: [-1, -1], restored: [0, 0], noState: [-1, -1], mode: 'line' });
  });
}
