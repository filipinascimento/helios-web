import { test, expect } from '@playwright/test';
import { AttributeType } from 'helios-network';

for (const renderer of ['webgl', 'webgpu']) {
  test(`partial state uploads match full refresh through filters, colors and shared sources ${renderer === 'webgpu' ? '@webgpu' : 'WebGL'}`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&mode=2d&layout=none&nodes=1024`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const result = await page.evaluate(async (floatType) => {
      const h = window.__helios, layer = h.renderer.graphLayer, device = h.renderer.device;
      const errors = [], samples = [], aliases = [];
      device.device?.addEventListener('uncapturederror', (event) => errors.push(event.error.message));
      h.stopLayout(); h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
      h.labels({ mode: 'off' }); h.supersampling('off'); h.edgeFastRendering(false); h.edgeAdaptiveQualityEnabled(false);
      h.nodeStateStyle(3, { colorMul: [0, 0, 0, 1], colorAdd: [1, 0, 0, 0] });
      h.edgeStateStyle(3, { colorMul: [0, 0, 0, 1], colorAdd: [0, 1, 0, 0] });
      const channel = (scope, name, config) => {
        if (!h.behavior.mappers.setChannelConfig(scope, name, config)) throw new Error(`Mapper unavailable: ${scope}.${name}`);
      };
      const colors = (colormap) => channel('node', 'color', { type: 'colormap', attributes: '$index', domain: [0, 1023], colormap, clamp: true });
      colors('interpolateViridis');
      channel('node', 'size', { type: 'linear', attributes: '$index', domain: [0, 1023], range: [4, 10], clamp: true });
      for (const [name, source] of [['color', 'color'], ['width', 'size'], ['opacity', 'size'], ['endpointSize', 'size']]) {
        channel('edge', name, { type: 'nodeAttribute', nodeAttribute: source, endpoints: 'both' });
      }
      h.edgeWidthBase(0); h.edgeWidthScale(0.2); h.edgeOpacityBase(0); h.edgeOpacityScale(0.04);
      h.network.defineNodeAttribute('range_group', floatType, 1);
      h.network.defineNodeAttribute('range_custom_size', floatType, 1);
      h.network.withBufferAccess(() => {
        const groups = h.network.getNodeAttributeBuffer('range_group').view;
        for (let i = 0; i < groups.length; i++) groups[i] = i;
        h.network.getNodeAttributeBuffer('range_custom_size').view.fill(6);
      });
      h.network.bumpNodeAttributeVersion('range_group'); h.network.bumpNodeAttributeVersion('range_custom_size');
      const frames = async () => {
        for (let i = 0; i < 2; i++) { h.requestRender(); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); }
        await device.device?.queue.onSubmittedWorkDone();
      };
      await frames();
      const target = h.renderer.createFramebuffer(h.layers.canvas.width, h.layers.canvas.height); h.renderer.setRenderTarget(target);
      await frames();
      const full = () => {
        if (device.device) {
          for (const [key, entry] of device.resourceCache.webgpu.buffers) {
            if (key.startsWith('indirect:')) { entry.version = null; entry.byteLength = 0; }
          }
        } else {
          layer._textureContents = new WeakMap();
          for (const key in layer.textureMeta) layer.textureMeta[key] = null;
        }
      };
      const capture = async () => { await frames(); return h.renderer.readPixels(target, { width: target.width, height: target.height }); };
      const counts = { node: 0, edge: 0 };
      let restore;
      if (device.device) {
        const queue = device.device.queue, write = queue.writeBuffer;
        queue.writeBuffer = function (buffer, offset, data, ...rest) {
          for (const scope of ['node', 'edge']) if (buffer === layer[`${scope}BuffersGpu`].states?.buffer) counts[scope] += data.byteLength;
          return write.call(this, buffer, offset, data, ...rest);
        };
        restore = () => { queue.writeBuffer = write; };
      } else {
        const gl = device.gl, bind = gl.bindTexture, upload = gl.texSubImage2D; let bound = null;
        gl.bindTexture = function (kind, texture) { bound = texture; return bind.call(this, kind, texture); };
        gl.texSubImage2D = function (...args) {
          for (const scope of ['node', 'edge']) if (bound === layer[`${scope}Textures`].states) counts[scope] += args[8]?.byteLength ?? 0;
          return upload.apply(this, args);
        };
        restore = () => { gl.bindTexture = bind; gl.texSubImage2D = upload; };
      }
      const phase = async (name, mutate, expectedBytes = null) => {
        counts.node = counts.edge = 0; mutate(); const actual = await capture(), bytes = { ...counts };
        full(); const reference = await capture();
        let changed = 0; for (let i = 0; i < actual.length; i++) changed += Number(actual[i] !== reference[i]);
        samples.push({ name, changed, bytes, expectedBytes });
      };
      try {
        if (device.gl) aliases.push({ name: 'initial', color: layer.nodeTextures.edgeColorSource === layer.nodeTextures.colors,
          width: layer.nodeTextures.edgeWidthSource === layer.nodeTextures.sizes,
          opacity: layer.nodeTextures.edgeOpacitySource === layer.nodeTextures.sizes,
          endpoint: layer.nodeTextures.edgeEndpointSizeSource === layer.nodeTextures.sizes });
        await phase('one row', () => { h.nodeState(7, 8); h.edgeState(7, 8); }, 4);
        await phase('merged adjacent rows', () => { h.nodeState([8, 9], 8); h.edgeState([8, 9], 8); }, 8);
        await phase('separate mutation spans', () => { h.nodeState(20, 8); h.nodeState(22, 8); h.edgeState(20, 8); h.edgeState(22, 8); }, 8);
        await phase('filter', () => h.setGraphFilter({ nodeQuery: 'range_group < 512', scope: 'render' }));
        await phase('filtered state', () => { h.nodeState(31, 8); h.edgeState(31, 8); }, 4);
        await phase('clear filter', () => h.clearGraphFilter());
        await phase('color change', () => colors('interpolateInferno'));
        await phase('custom source detaches', () => channel('edge', 'width', { type: 'nodeAttribute', nodeAttribute: 'range_custom_size', endpoints: 'both' }));
        if (device.gl) aliases.push({ name: 'detached', independent: layer.nodeTextures.edgeWidthSource !== layer.nodeTextures.sizes,
          opacity: layer.nodeTextures.edgeOpacitySource === layer.nodeTextures.sizes });
        await phase('custom source changes', () => {
          h.network.withBufferAccess(() => h.network.getNodeAttributeBuffer('range_custom_size').view.fill(8));
          h.network.bumpNodeAttributeVersion('range_custom_size');
        });
        await phase('unknown direct state update', () => {
          h.network.withBufferAccess(() => h.network.getNodeAttributeBuffer('_helios_visuals_state').view.fill(8));
          h.visuals.bumpNodeAttributes('_helios_visuals_state');
        });
        await phase('all rows', () => {
          h.nodeState(Uint32Array.from({ length: 1024 }, (_, i) => i), 0);
          h.edgeState(Uint32Array.from({ length: h.network.edgeCount }, (_, i) => i), 0);
        });
        await phase('selection promotion', () => { h.nodeState([8, 9], 'SELECTED'); h.edgeState([8, 9], 'SELECTED'); });
        await phase('3D weighted AO', () => {
          h.setCameraPose({ mode: '3d', target: [0, 0, 0], distance: 800 }, { source: 'test', applyState: false });
          h.edgeTransparencyMode('weighted'); h.shadedEnabled(true); h.ambientOcclusionEnabled(true);
          h.nodeState([8, 9], 8); h.edgeState([8, 9], 8);
        });
      } finally {
        restore(); h.renderer.setRenderTarget(null);
        if (device.device) { target.texture.destroy(); target.depthTexture?.destroy(); }
        else { device.gl.deleteFramebuffer(target.handle); device.gl.deleteTexture(target.texture); device.gl.deleteRenderbuffer(target.depth); }
      }
      return { samples, aliases, errors };
    }, AttributeType.Float);
    expect(result.errors).toEqual([]);
    for (const sample of result.samples) {
      expect(sample.changed, JSON.stringify(sample)).toBe(0);
      if (sample.expectedBytes != null) {
        expect(sample.bytes.node, JSON.stringify(sample)).toBe(sample.expectedBytes);
        expect(sample.bytes.edge, JSON.stringify(sample)).toBe(sample.expectedBytes);
      }
    }
    for (const alias of result.aliases) for (const [key, value] of Object.entries(alias)) if (key !== 'name') expect(value, JSON.stringify(alias)).toBe(true);
    await testInfo.attach('attribute-range-parity', { body: JSON.stringify(result), contentType: 'application/json' });
  });
}
