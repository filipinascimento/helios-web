import { expect, test } from '@playwright/test';

for (const routing of ['off', 'offset', 'curved', 'clockwise', 'self-loops']) {
  test(`@webgpu fully mapped channels with ${routing} routing fit within ten slots`, async ({ page }) => {
    await page.goto('/?renderer=webgpu&dataset=parallel-edges&mode=2d');
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const result = await page.evaluate(async routing => {
      const { drawFullyMappedEdges } = await import('/tests/fixtures/mapped-edge-bindings.js');
      return drawFullyMappedEdges(window.__helios.renderer.graphLayer, routing === 'self-loops' ? 'off' : routing, routing === 'self-loops');
    }, routing);
    expect(result.nodeCount).toBe(9);
    expect(result.counts).toEqual(Array(16).fill(10));
    expect(result.limit).toBeGreaterThanOrEqual(10);
  });

  test(`WebGL2 binds all fully mapped channels with ${routing} routing`, async ({ page }) => {
    await page.goto(`/?renderer=webgl&dataset=parallel-edges&mode=2d&loops=${Number(routing === 'self-loops')}`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const counts = await page.evaluate(async routing => {
      const { drawFullyMappedWebGLEdges } = await import('/tests/fixtures/mapped-edge-bindings.js');
      return drawFullyMappedWebGLEdges(window.__helios, routing === 'self-loops' ? 'off' : routing);
    }, routing);
    expect(counts).toHaveLength(16);
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(8);
  });
}

for (const renderer of ['webgl', 'webgpu']) {
  test(`${renderer === 'webgpu' ? '@webgpu ' : ''}edge shaders follow edits to node-owned attributes`, async ({ page }) => {
    await page.goto(`/?dataset=edge-styles&mode=2d&session=0&renderer=${renderer}`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const samples = await page.evaluate(async () => {
      const h = window.__helios;
      const net = h.network;
      const float = net.getNodeAttributeInfo('_helios_visuals_position').type;
      net.defineNodeAttribute('endpointColor', float, 4);
      net.defineNodeAttribute('endpointFactor', float, 1);
      net.withBufferAccess(() => net.getNodeAttributeBuffer('endpointFactor').view.fill(1));
      const copies = [];
      net.defineNodeToEdgeAttribute = net._copyNodeToEdgeAttribute = (...args) => {
        copies.push(args);
        throw new Error('Unexpected node-to-edge copy');
      };
      h.edgeMapper.channel('color').nodeAttribute('endpointColor', 'source').done();
      for (const name of ['width', 'opacity', 'endpointSize']) {
        h.edgeMapper.channel(name).nodeAttribute('endpointFactor', 'both').done();
      }
      h.nodeOpacityBase(0).nodeOpacityScale(0).edgeWidthBase(4).edgeOpacityBase(1);
      h._applyMappersSafely();
      const sample = async color => {
        net.withBufferAccess(() => {
          const buffer = net.getNodeAttributeBuffer('endpointColor');
          for (const id of net.nodeIndices) buffer.view.set(color, id * 4);
          buffer.bumpVersion();
        });
        const blob = await h.exportFigureBlob({ format: 'png', preset: 'custom', width: 400, height: 300,
          transparentBackground: true, includeLabels: false, includeLegends: false });
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let red = 0;
        let blue = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          if (data[i] > data[i + 2] + 64) red += 1;
          if (data[i + 2] > data[i] + 64) blue += 1;
        }
        return { red, blue };
      };
      return { first: await sample([1, 0, 0, 1]), second: await sample([0, 0, 1, 1]),
        copies, registrations: net.getNodeToEdgePassthroughs() };
    });
    expect(samples.first.red).toBeGreaterThan(100);
    expect(samples.second.blue).toBeGreaterThan(100);
    expect(samples.first.blue).toBe(0);
    expect(samples.second.red).toBe(0);
    expect(samples.copies).toEqual([]);
    expect(samples.registrations).toEqual([]);
  });
}
