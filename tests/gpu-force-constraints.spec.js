import { expect, test } from '@playwright/test';

for (const renderer of ['webgl', 'webgpu']) {
  const label = renderer === 'webgpu' ? 'WebGPU @webgpu' : 'WebGL2';
  test(label + ' pins and moves nodes while paused, recentering and stepping, then releases at zero velocity', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=' + renderer + '&layout=gpuforce&mode=3d&nodes=64');
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const result = await page.evaluate(async renderer => {
      const h = window.__helios;
      h.stopLayout();
      h.scheduler.stop();
      const layout = h._layout;
      const device = h.renderer.device;
      const errors = [];
      device.device?.addEventListener('uncapturederror', event => errors.push(event.error.message));
      layout.setSettings({ center: [12, -18, 3], outputScale: 2.5, recenter: true, layoutScheduling: 'chunked', layoutChunkNodeCount: 16 });
      const selected = [31, 3];
      const pins = new Map([[3, [17, -85, 28]], [31, [120, -34, 22]]]);
      layout.step(16);
      const backend = renderer === 'webgpu' ? layout.positionDelegate._webgpu : layout.positionDelegate._webgl._gpu;
      const startsWithoutPins = backend.pins == null && layout.positionDelegate._constraintRows == null;
      layout.setNodeConstraints(pins);
      const pinPass = backend.pins;
      let draws = 0, uploads = 0;
      const originalDraw = pinPass.draw.bind(pinPass);
      pinPass.draw = (...args) => { draws++; return originalDraw(...args); };
      const originalUpload = pinPass.upload.bind(pinPass);
      pinPass.upload = (...args) => { uploads++; return originalUpload(...args); };
      const buffer = backend.pins.buffer;
      const read = () => layout.readNodePositions(selected).then(values => Array.from(values));
      const paused = await read();
      pins.set(3, [100, 200, -75]);
      layout.setNodeConstraints(pins, [3]);
      const moved = await read();
      const sameBuffer = buffer === backend.pins.buffer;
      const beforeSteps = { draws, uploads };
      const frames = [];
      for (let i = 0; i < 10; i++) {
        layout.step(16);
        frames.push(await read());
      }
      const duringSteps = { draws: draws - beforeSteps.draws, uploads: uploads - beforeSteps.uploads };
      h.network.addNodes(h.network.nodeCapacity + 1);
      await Promise.resolve();
      layout.step(16);
      const grew = await read();
      layout.setNodeConstraints(new Map());
      const afterUnpin = draws;
      const freed = pinPass.buffer == null && pinPass.uniform == null && pinPass.targets == null &&
        pinPass.group == null && pinPass.vao == null && pinPass.rows == null;
      // All forces are off on the first full step after release. Any previous
      // drag or simulation velocity would move the released coordinates.
      layout.setSettings({ recenter: false, layoutScheduling: 'full', kGravity: 0, kAttraction: 0, kRepulsion: 0,
        componentForces: false, componentHaloStrength: 0, damping: 1, rotationDamping: 0 });
      layout.step(16);
      const released = await read();
      return { device: device.type, paused, moved, sameBuffer, frames, released, startsWithoutPins, grew, freed, duringSteps, drawsAfterUnpin: draws - afterUnpin,
        glError: device.gl?.getError() ?? 0, errors };
    }, renderer);
    expect(result.device).toBe(renderer === 'webgpu' ? 'webgpu' : 'webgl2');
    expect(result.errors).toEqual([]);
    expect(result.glError).toBe(0);
    expect(result.sameBuffer).toBe(true);
    expect(result.startsWithoutPins).toBe(true);
    expect(result.freed).toBe(true);
    expect(result.duringSteps).toEqual({ draws: 10, uploads: 0 });
    expect(result.drawsAfterUnpin).toBe(0);
    expect(result.grew).toEqual(result.moved);
    expect(result.paused).toEqual([120, -34, 22, 17, -85, 28]);
    expect(result.moved).toEqual([120, -34, 22, 100, 200, -75]);
    for (const frame of result.frames) expect(frame).toEqual(result.moved);
    result.released.forEach((value, i) => expect(value).toBeCloseTo(result.moved[i], 3));
  });
}
