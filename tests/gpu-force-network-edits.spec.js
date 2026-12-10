import { expect, test } from '@playwright/test';

for (const renderer of ['webgl', 'webgpu']) {
  const backend = renderer === 'webgpu' ? 'WebGPU @webgpu' : 'WebGL2';
  test(`${backend} preserves resident positions and seeds new and recycled layout rows`, async ({ page }) => {
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&layout=gpuforce&mode=2d&nodes=8`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready || window.__heliosError);
    const result = await page.evaluate(async renderer => {
      const helios = window.__helios;
      const network = helios.network;
      const device = helios.renderer.device;
      if (device.type !== (renderer === 'webgpu' ? 'webgpu' : 'webgl2')) {
        throw new Error(`Expected ${renderer}, got ${device.type}`);
      }
      helios.stopLayout();
      helios.scheduler.stop();
      const delegate = helios._layout.getPositionDelegate();
      const context = { helios, network, renderer: helios.renderer, backend: renderer };
      delegate.ensureSynchronized(context);
      // Populate both velocity buffers before recycling an ID.
      delegate.step(context);
      delegate.step(context);
      const gpu = delegate._webgpu ?? delegate._webgl._gpu;
      const simulation = async (kind, id) => {
        if (device.gl) {
          const gl = device.gl;
          const fbo = gl.createFramebuffer();
          const previous = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
          try {
            const textures = kind === 'position' ? gpu.positionTextures : gpu.velocityTextures;
            return textures.map(texture => {
              gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
              const pixel = new Float32Array(4);
              const width = gpu.nodeLayout.width;
              gl.readPixels(id % width, Math.floor(id / width), 1, 1, gl.RGBA, gl.FLOAT, pixel);
              return Array.from(pixel.subarray(0, 3));
            });
          } finally {
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previous);
            gl.deleteFramebuffer(fbo);
          }
        }
        const buffers = kind === 'position' ? [gpu.positionBuffer, gpu.scratchPositionBuffer]
          : [gpu.velocityBuffer, gpu.scratchVelocityBuffer];
        const staging = device.device.createBuffer({ size: 24, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        try {
          const encoder = device.device.createCommandEncoder();
          buffers.forEach((buffer, i) => encoder.copyBufferToBuffer(buffer, id * 12, staging, i * 12, 12));
          device.device.queue.submit([encoder.finish()]);
          await staging.mapAsync(GPUMapMode.READ);
          const values = new Float32Array(staging.getMappedRange());
          return [Array.from(values.subarray(0, 3)), Array.from(values.subarray(3, 6))];
        } finally {
          staging.destroy();
        }
      };
      const positions = async ids => Array.from(await gpu.readNodePositionsById(Uint32Array.from(ids)));
      const seed = (id, point) => network.withBufferAccess(() => {
        network.getNodeAttributeBuffer('_helios_visuals_position').view.set(point, 3 * id);
      });
      const capacity = network.nodeCapacity;
      // Deliberately give the GPU coordinates that cannot be recovered from WASM.
      const resident = new Float32Array(3 * capacity);
      resident.set([431, -53, 0], 0);
      resident.set([-93, 19, 0], 3);
      if (!delegate.writePositionSnapshot(resident, context)) throw new Error('GPU snapshot write failed');
      const before = await positions([0, 1]);
      const moving = await simulation('velocity', 1);
      const existingVelocity = await simulation('velocity', 0);
      network.removeNodes([1]);
      const [recycled] = network.addNodes(1);
      seed(recycled, [27, 82, 0]);
      delegate.ensureSynchronized(context);
      const afterReuse = await positions([0, recycled]);
      const recycledVelocity = await simulation('velocity', recycled);
      const recycledSimulation = await simulation('position', recycled);

      // Grow and recycle in the same batch. The sparse and appended ranges must
      // both be seeded, while the GPU-only coordinates at row zero survive.
      network.removeNodes([2]);
      const added = Array.from(network.addNodes(capacity - network.nodeCount + 4));
      for (const id of added) seed(id, [id + 40, -id - 60, 0]);
      delegate.ensureSynchronized(context);
      const afterGrowth = await positions([0, recycled, ...added]);
      return {
        before, recycled, afterReuse, capacity, newCapacity: network.nodeCapacity, added, afterGrowth,
        moving, existingVelocity, recycledVelocity, recycledSimulation, scale: delegate.options.outputScale,
        grownSimulation: await simulation('position', added.at(-1)),
        grownVelocity: await simulation('velocity', added.at(-1)),
        survivingVelocity: await simulation('velocity', 0),
        glError: device.gl?.getError() ?? 0,
      };
    }, renderer);
    expect(result.before).toEqual([431, -53, 0, -93, 19, 0]);
    expect(result.recycled).toBe(1);
    expect(result.afterReuse).toEqual([431, -53, 0, 27, 82, 0]);
    expect(result.newCapacity).toBeGreaterThan(result.capacity);
    expect(result.added).toContain(2);
    expect(result.afterGrowth).toEqual([431, -53, 0, 27, 82, 0, ...result.added.flatMap(id => [id + 40, -id - 60, 0])]);
    for (const v of result.moving) expect(v.some(component => Math.abs(component) > 1e-6)).toBe(true);
    expect(result.survivingVelocity).toEqual(result.existingVelocity);
    expect(result.recycledVelocity).toEqual([[0, 0, 0], [0, 0, 0]]);
    expect(result.grownVelocity).toEqual(result.recycledVelocity);
    const last = result.added.at(-1);
    for (const [buffers, seed] of [[result.recycledSimulation, [27, 82]], [result.grownSimulation, [last + 40, -last - 60]]]) {
      for (const value of buffers) {
        expect(value[0]).toBeCloseTo(seed[0] / result.scale, 4);
        expect(value[1]).toBeCloseTo(seed[1] / result.scale, 4);
        expect(value[2]).toBe(0);
      }
    }
    expect(result.glError).toBe(0);
  });
}
