import { test, expect } from '@playwright/test';

async function openFixture(page) {
  await page.goto('/tests/fixtures/demo.html?renderer=webgpu&layout=static&nodes=16');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready || window.__heliosError);
  test.skip(await page.evaluate(() => window.__HELIOS_DIAGNOSTICS__?.renderer !== 'webgpu'), 'WebGPU unavailable');
}

test('parallel GPU recenter matches the single-workgroup solver on sparse sweeps @webgpu', async ({ page }) => {
  await openFixture(page);
  const result = await page.evaluate(async () => {
    const { GpuForcePositionDelegate } = await import('/src/delegates/GpuForcePositionDelegate.js');
    const { correctionParity } = await import('/tests/helpers/gpuForceRecenter.js');
    const device = window.__helios.renderer.device.device;
    device.pushErrorScope('validation');
    const cases = await correctionParity(GpuForcePositionDelegate, device);
    const error = await device.popErrorScope();
    return { cases, error: error?.message };
  });
  expect(result.error).toBeUndefined();
  expect(result.cases).toHaveLength(12);
});

test('GPU solver publishes ordered sweeps through a stable position buffer @webgpu', async ({ page }) => {
  await openFixture(page);
  const result = await page.evaluate(async () => {
    const { GpuForcePositionDelegate } = await import('/src/delegates/GpuForcePositionDelegate.js');
    const { publicationOrder } = await import('/tests/helpers/gpuForceRecenter.js');
    const device = window.__helios.renderer.device.device;
    device.pushErrorScope('validation');
    const valid = await publicationOrder(GpuForcePositionDelegate, device);
    const error = await device.popErrorScope();
    return { valid, error: error?.message };
  });
  expect(result.error).toBeUndefined();
  expect(result.valid).toBe(true);
});

test('labels and picking follow successive GPU layout publications @webgpu', async ({ page }) => {
  await openFixture(page);
  const start = await page.evaluate(async () => {
    const { GpuForceLayout } = await import('/src/layouts/GpuForceLayout.js');
    const helios = window.__helios;
    const layout = new GpuForceLayout(helios.network, helios.visuals, {
      mode: '2d', componentForces: 'off', recenter: false, layoutScheduling: 'full',
      outputScale: 1, maxStep: 100, kRepulsion: 0, kAttraction: 0, kGravity: 0, damping: 1,
    });
    helios.layout(layout);
    helios.stopLayout();
    helios.cameraControls({ autoFit: false, orbit: false, followTarget: false });
    helios.setCameraPose({ mode: '2d', zoom: 1, pan2D: [0, 0, 0] }, { applyState: false });
    helios.interpolation({ enabled: true, durationMode: 'fixed', durationMs: 80 });
    const delegate = layout.getPositionDelegate();
    const context = { network: helios.network, backend: 'webgpu', device: helios.renderer.device.device };
    const published = delegate.getWebGPUPositionBuffer(context).buffer;
    const backend = delegate._webgpu;
    const positions = new Float32Array(backend.nodeCapacity * 3);
    positions[0] = -64;
    for (let id = 1; id < backend.nodeCapacity; id += 1) {
      positions[id * 3] = 150 + 12 * id;
      positions[id * 3 + 1] = 70;
    }
    if (!delegate.writePositionSnapshot(positions, context)) throw new Error('could not seed layout positions');
    backend.device.queue.writeBuffer(backend.velocityBuffer, 0, new Float32Array([32, 0, 0]));
    helios.labels({ enabled: true, mode: 'auto', selectionMode: 'ranked', maxVisible: 16, minScreenRadiusPx: 0,
      source: (id) => id === 0 ? 'Moving node' : null });
    helios.requestRender();
    window.advanceGpuConsumerTest = async () => {
      if (!layout.step(16)) throw new Error('could not advance layout');
      await backend.device.queue.onSubmittedWorkDone();
      const buffer = delegate.getWebGPUPositionBuffer(context).buffer;
      const point = await backend.readNodePositionsById(new Uint32Array([0]));
      return { sameBuffer: buffer === published, point: Array.from(point) };
    };
    return helios.layers.canvas.clientWidth * 0.5 - 64;
  });
  const anchor = page.locator('.helios-label-layer text[data-node-id="0"]');
  const waitForAnchor = (x) => expect.poll(async () => {
    const value = await anchor.getAttribute('data-anchor-x', { timeout: 1000 }).catch(() => null);
    return value == null ? Infinity : Math.abs(Number(value) - x);
  }, { timeout: 5000 }).toBeLessThan(2);
  await waitForAnchor(start);
  for (let epoch = 1; epoch <= 2; epoch += 1) {
    const result = await page.evaluate(() => window.advanceGpuConsumerTest());
    expect(result.sameBuffer).toBe(true);
    expect(result.point).toEqual([-64 + 32 * epoch, 0, 0]);
    const x = start + 32 * epoch;
    await waitForAnchor(x);
    const pick = await page.evaluate(async (x) => {
      const helios = window.__helios;
      return helios.pickAttributesAt(x, helios.layers.canvas.clientHeight * 0.5);
    }, x);
    expect(pick.node).toBe(0);
  }
});
