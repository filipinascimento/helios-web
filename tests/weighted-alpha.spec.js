import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import { AttributeType } from 'helios-network';

for (const renderer of ['webgl', 'webgpu']) {
  const tag = renderer === 'webgpu' ? '@webgpu' : 'WebGL';
  test(`weighted alpha matches independent dual-target accumulation and resolve ${tag}`, async ({ page }) => {
    await page.goto('/tests/fixtures/blank.html');
    const result = await page.evaluate(async (renderer) => {
      const { weightedAlphaOracle } = await import('/tests/helpers/weighted-alpha-oracle.js');
      return weightedAlphaOracle(renderer);
    }, renderer);
    expect(result.errors).toEqual([]);
    for (const sample of result.results) {
      const [actual, reference, weight] = sample.accumulation;
      expect(actual, `RGBA16F accumulation for ${JSON.stringify(sample.entries)}`).toEqual(reference);
      expect(result.halfFloat ? actual.slice(6, 8) : actual.slice(3, 4))
        .toEqual(result.halfFloat ? weight : weight.slice(0, 1));
      for (let i = 0; i < sample.resolved.length; i += 2) {
        expect(sample.resolved[i], `resolve ${i / 2}, weights ${sample.entries.map((s) => s[3])}`).toEqual(sample.resolved[i + 1]);
      }
    }
    // A nontrivial high-weight case must remain above one before resolving.
    const last = result.results.at(-1).accumulation[0];
    if (!result.halfFloat) expect(last[3]).toBeGreaterThan(1000);
    else expect((last[6] | (last[7] << 8)) & 0x7fff).toBeGreaterThan(0x3c00);
  });

  test(`weighted rendering survives filter and color changes, modes, resize and export ${tag}`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width: 480, height: 360 });
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&mode=3d&layout=none&nodes=128`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const backend = await page.evaluate(async (floatType) => {
      const h = window.__helios;
      window.__weightedErrors = [];
      h.renderer.device.device?.addEventListener('uncapturederror', (event) => window.__weightedErrors.push(event.error.message));
      h.stopLayout('weighted-test');
      h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
      h.labels({ mode: 'off' }); h.supersampling('off');
      h.edgeFastRendering(false); h.edgeAdaptiveQualityEnabled(false); h.edgeOpacityBase(0.35); h.edgeOpacityScale(0);
      h.renderer.setEdgeRenderingMode('quad');
      h.network.defineNodeAttribute('weighted_test_group', floatType, 1);
      h.network.defineEdgeAttribute('weighted_test_group', floatType, 1);
      h.network.withBufferAccess(() => {
        const nodes = h.network.getNodeAttributeBuffer('weighted_test_group').view;
        const edges = h.network.getEdgeAttributeBuffer('weighted_test_group').view;
        for (let i = 0; i < nodes.length; i++) nodes[i] = i;
        for (let i = 0; i < edges.length; i++) edges[i] = i;
      });
      h.network.bumpNodeAttributeVersion('weighted_test_group'); h.network.bumpEdgeAttributeVersion('weighted_test_group');
      window.__weightedFrames = async () => {
        for (let i = 0; i < 3; i++) { h.requestRender(); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); }
        await h.renderer.device.device?.queue.onSubmittedWorkDone();
      };
      window.__weightedColor = (changed, modes = ['node', 'edge']) => {
        for (const mode of modes) {
          if (!h.behavior.mappers.setChannelConfig(mode, 'color', { type: 'colormap', attributes: '$index',
            domain: [0, 127], colormap: changed ? 'interpolateViridis' : 'interpolateInferno', alpha: 0.8, clamp: true })) {
            throw new Error(`Failed to change ${mode} color through the public mapper API`);
          }
        }
      };
      window.__weightedColor(false);
      await window.__weightedFrames();
      window.__weightedTarget = h.renderer.createFramebuffer(h.layers.canvas.width, h.layers.canvas.height);
      h.renderer.setRenderTarget(window.__weightedTarget);
      await window.__weightedFrames();
      return h.renderer.device.type;
    }, AttributeType.Float);
    expect(backend).toBe(renderer === 'webgpu' ? 'webgpu' : 'webgl2');
    const snapshots = [];
    const snapshot = async (name) => {
      const result = await page.evaluate(async () => {
        const h = window.__helios, target = window.__weightedTarget;
        const pixels = await h.renderer.readPixels(target, { x: 0, y: 0, width: target.width, height: target.height });
        const encoded = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result.split(',')[1]); r.readAsDataURL(new Blob([pixels])); });
        return { encoded, width: target.width, height: target.height, bgra: h.renderer.device.format?.startsWith('bgra'),
          supported: h.renderer.graphLayer.weightedSupported, filter: h.getGraphFilter() };
      });
      const data = Buffer.from(result.encoded, 'base64');
      if (result.bgra) for (let i = 0; i < data.length; i += 4) [data[i], data[i + 2]] = [data[i + 2], data[i]];
      const hash = createHash('sha256').update(data).digest('hex');
      snapshots.push({ name, hash, width: result.width, height: result.height, filter: result.filter });
      if (process.env.HELIOS_WEIGHTED_SNAPSHOTS) {
        const dir = path.resolve(process.env.HELIOS_WEIGHTED_SNAPSHOTS, renderer);
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, `${name}.png`), PNG.sync.write({ width: result.width, height: result.height, data }));
      }
      expect(result.supported).toBe(true);
      return { ...result, hash };
    };
    for (const mode of ['2d', '3d']) for (const geometry of ['line', 'quad']) {
      for (const transparency of ['weighted', 'additive-normalized', 'additive-tonemapped', 'additive-normalized-bright']) {
        const prefix = `${mode}-${geometry}-${transparency}`;
        await page.evaluate(async ({ mode, geometry, transparency }) => {
          const h = window.__helios;
          h.setCameraPose({ mode, target: [0, 0, 0], distance: 800, zoom: 1 }, { source: 'test', applyState: false });
          h.renderer.setEdgeRenderingMode(geometry); h.edgeTransparencyMode(transparency);
          await window.__weightedFrames();
        }, { mode, geometry, transparency });
        const original = await snapshot(`${prefix}-original`);
        await page.evaluate(async () => { window.__weightedColor(true); await window.__weightedFrames(); });
        const colored = await snapshot(`${prefix}-color`);
        expect(colored.hash).not.toBe(original.hash);
        await page.evaluate(async () => { window.__helios.setGraphFilter({ nodeQuery: 'weighted_test_group < 64', edgeQuery: 'weighted_test_group < 48', scope: 'render' }); await window.__weightedFrames(); });
        const filtered = await snapshot(`${prefix}-filtered`);
        expect(filtered.filter.nodeCount).toBeLessThan(filtered.filter.baseNodeCount);
        expect(filtered.filter.edgeCount).toBeLessThan(filtered.filter.baseEdgeCount);
        expect(filtered.hash).not.toBe(colored.hash);
        await page.evaluate(async () => { window.__helios.setGraphFilter({ nodeQuery: 'weighted_test_group < 0', scope: 'render' }); await window.__weightedFrames(); });
        const empty = await snapshot(`${prefix}-empty`);
        expect(empty.filter.nodeCount).toBe(0); expect(empty.filter.edgeCount).toBe(0);
        expect(empty.hash).not.toBe(filtered.hash);
        await page.evaluate(async () => { window.__helios.clearGraphFilter(); window.__weightedColor(false); await window.__weightedFrames(); });
        expect((await snapshot(`${prefix}-restored`)).hash).toBe(original.hash);
      }
    }
    const separateOriginal = await snapshot('separate-color-original');
    await page.evaluate(async () => { window.__weightedColor(true, ['edge']); await window.__weightedFrames(); });
    expect((await snapshot('edge-color-only')).hash).not.toBe(separateOriginal.hash);
    await page.evaluate(async () => { window.__weightedColor(false, ['edge']); window.__weightedColor(true, ['node']); await window.__weightedFrames(); });
    expect((await snapshot('node-color-only')).hash).not.toBe(separateOriginal.hash);
    await page.evaluate(async () => {
      window.__weightedColor(false); window.__helios.setGraphFilter({ edgeQuery: 'weighted_test_group < 0', scope: 'render' });
      await window.__weightedFrames();
    });
    const noEdges = await snapshot('empty-edges-only');
    expect(noEdges.filter.nodeCount).toBe(noEdges.filter.baseNodeCount); expect(noEdges.filter.edgeCount).toBe(0);
    expect(noEdges.hash).not.toBe(separateOriginal.hash);
    await page.evaluate(async () => { window.__helios.clearGraphFilter(); await window.__weightedFrames(); });
    expect((await snapshot('edges-restored')).hash).toBe(separateOriginal.hash);
    await page.evaluate(async () => {
      const h = window.__helios;
      h.edgeTransparencyMode('alpha'); await window.__weightedFrames();
    });
    await snapshot('alpha-mode-switch');
    await page.evaluate(async () => {
      const h = window.__helios;
      h.edgeTransparencyMode('weighted'); h.nodeBlendWithEdges(true); h.shadedEnabled(true); h.ambientOcclusionEnabled(true);
      h.density({ enabled: true, property: 'Degree' }); h.labels({ mode: 'auto', maxVisible: 24 });
      h.edgeStateStyle('SELECTED', { forceMaxAlpha: true }); h.behavior.selection.selectEdges([3], { mode: 'replace' });
      h.behavior.selection.selectNodes([3], { mode: 'replace' }); await window.__weightedFrames();
    });
    await snapshot('advanced-selected');
    await page.waitForFunction(() => document.querySelectorAll('.helios-label-layer text[data-node-id]').length > 0);
    const final = await page.evaluate(async () => {
      const h = window.__helios;
      const blob = await h.exportFigureBlob({ format: 'png', width: 320, height: 240, supersampling: 2, transparentBackground: true, alphaMode: 'straight', includeLabels: true });
      const encodedPng = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result.split(',')[1]); r.readAsDataURL(blob); });
      const target = window.__weightedTarget;
      h.renderer.setRenderTarget(null);
      if (target.type === 'webgpu') { target.texture.destroy(); target.depthTexture?.destroy(); }
      else { const gl = h.renderer.device.gl; gl.deleteFramebuffer(target.handle); gl.deleteTexture(target.texture); gl.deleteRenderbuffer(target.depth); }
      h.supersampling('2x'); await window.__weightedFrames(); h.supersampling('off'); await window.__weightedFrames();
      return { bytes: blob.size, encodedPng, errors: window.__weightedErrors, labels: document.querySelectorAll('.helios-label-layer text[data-node-id]').length };
    });
    await page.setViewportSize({ width: 640, height: 420 });
    await page.evaluate(() => window.__weightedFrames());
    const exported = PNG.sync.read(Buffer.from(final.encodedPng, 'base64'));
    expect(exported.width).toBe(320); expect(exported.height).toBe(240);
    const alphas = exported.data.filter((_, index) => index % 4 === 3);
    expect(alphas.some((value) => value < 255)).toBe(true);
    expect(alphas.some((value) => value > 0)).toBe(true);
    expect(final.bytes).toBeGreaterThan(1000); expect(final.labels).toBeGreaterThan(0);
    expect(final.errors).toEqual([]); expect(errors).toEqual([]);
    await testInfo.attach('weighted-alpha-snapshots', { body: JSON.stringify(snapshots), contentType: 'application/json' });
    if (process.env.HELIOS_WEIGHTED_SNAPSHOTS) await fs.writeFile(path.resolve(process.env.HELIOS_WEIGHTED_SNAPSHOTS, `${renderer}.json`), JSON.stringify(snapshots, null, 2));
  });
}
