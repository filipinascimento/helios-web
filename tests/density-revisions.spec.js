import { test, expect } from '@playwright/test';
import { AttributeType } from 'helios-network';

async function exerciseDensity(page, renderer) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&mode=3d&layout=none&nodes=128`);
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const result = await page.evaluate(async (floatType) => {
    const h = window.__helios;
    const layer = h._densityLayer;
    const network = h.network;
    const property = 'density_test_weight';
    network.defineNodeAttribute(property, floatType, 1);
    network.withBufferAccess(() => { network.getNodeAttributeBuffer(property).view.fill(1); });
    network.bumpNodeAttributeVersion(property);
    const gpuErrors = [];
    h.renderer.device.device?.addEventListener('uncapturederror', (event) => gpuErrors.push(event.error.message));
    h.edgeTransparencyMode('weighted');
    h.shadedEnabled(true);
    h.ambientOcclusionEnabled(true);
    h.density({ enabled: true, property, qualityScale: 1 });
    const frames = async (count = 3) => {
      for (let i = 0; i < count; i++) {
        h.requestRender();
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      }
      await h.renderer.device.device?.queue.onSubmittedWorkDone();
    };
    const compute = layer.computeWeightsUnsafe;
    let last = null;
    let calls = 0;
    layer.computeWeightsUnsafe = function (...args) {
      const data = compute.apply(this, args);
      calls++;
      last = { revision: data.weightVersion, count: data.count,
        ids: Array.from(data.nodeIndices ?? []), weights: Array.from(data.weights ?? []),
        numerator: Array.from(data.numeratorWeights ?? []), domain: data.valueDomain };
      return data;
    };
    await frames();
    const initial = last.revision;
    const beforeCalls = calls;
    for (let i = 0; i < 6; i++) {
      h.setCameraPose({ mode: '3d', distance: 850 + i * 10 }, { source: 'test', applyState: false });
      await frames(1);
    }
    const camera = { revision: last.revision, calls: calls - beforeCalls };
    network.withBufferAccess(() => {
      network.getNodeAttributeBuffer('_helios_visuals_position').view[0] += 5;
    });
    h.visuals.bumpNodeAttributes('_helios_visuals_position');
    h.visuals.markPositionsDirty();
    h.scheduler.requestGeometry();
    await frames();
    const positions = last.revision;
    network.withBufferAccess(() => { network.getNodeAttributeBuffer(property).view[0] = 80; });
    network.bumpNodeAttributeVersion(property);
    await frames();
    const propertyChanged = last;
    h.behavior.selection.selectNodes([3], { mode: 'replace' });
    await frames();
    const selected = last;
    h.behavior.selection.selectNodes([5], { mode: 'replace' });
    await frames();
    const selectedAgain = last;
    h.behavior.selection.selectNodes([], { mode: 'replace' });
    await frames();
    h.density({ compareProperty: 'Uniform', comparisonMode: 'logRatio' });
    await frames();
    const ratio = last;
    h.density({ logRatioRange: 5, logRatioColormap: 'interpolateRdBu',
      topographic: true, epsilon: 1e-5, logRatioZScore: true, logRatioSupportCorrection: false });
    await frames();
    const style = last;
    h.density({ comparisonMode: 'difference', compareProperty: 'None', interactionFilter: 'off' });
    // Force a nontrivial filter without depending on the fixture's size pattern.
    h.setGraphFilter({ nodeQuery: `${property} > 40`, scope: 'render' });
    await frames();
    const filtered = last;
    h.clearGraphFilter();
    await frames();
    const cleared = last;
    network.promoteActiveNodesToRenderEnd([0]);
    await frames();
    const reordered = last;
    h.density({ property: 'Degree' });
    await frames();
    const degreeBefore = last.revision;
    network.addEdges(new Uint32Array([0, 127]));
    h.scheduler.requestGeometry();
    await frames();
    const degreeAfter = last.revision;
    const blob = await h.exportFigureBlob({ format: 'png', width: 320, height: 240, scale: 1 });
    await frames();
    const beforeStable = last.revision;
    await frames(6);
    return { backend: h.renderer.device.type, initial, camera, positions, propertyChanged,
      selected, selectedAgain, ratio, style, filtered, cleared, reordered,
      degreeBefore, degreeAfter, beforeStable, stable: last.revision, exportBytes: blob.size, gpuErrors };
  }, AttributeType.Float);
  expect(result.backend).toBe(renderer === 'webgpu' ? 'webgpu' : 'webgl2');
  expect(result.camera.calls).toBeGreaterThanOrEqual(6);
  expect(result.camera.revision).toBe(result.initial);
  expect(result.positions).toBe(result.initial);
  expect(result.propertyChanged.revision).toBeGreaterThan(result.initial);
  expect(result.propertyChanged.weights[0]).toBeGreaterThan(result.propertyChanged.weights[1]);
  expect(result.selected.ids).toEqual([3]);
  expect(result.selectedAgain.ids).toEqual([5]);
  expect(result.selectedAgain.revision).toBeGreaterThan(result.selected.revision);
  expect(result.ratio.numerator.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  expect(result.style.revision).toBe(result.ratio.revision);
  expect(result.style.domain).toEqual([-5, 5]);
  expect(result.filtered.ids).toEqual([0]);
  expect(result.cleared.count).toBe(128);
  expect(result.reordered.ids.at(-1)).toBe(0);
  expect(result.reordered.revision).toBeGreaterThan(result.cleared.revision);
  expect(result.degreeAfter).toBeGreaterThan(result.degreeBefore);
  expect(result.stable).toBe(result.beforeStable);
  expect(result.exportBytes).toBeGreaterThan(1000);
  expect(result.gpuErrors).toEqual([]);
  expect(errors).toEqual([]);
}

test('density revisions preserve live changes and exports in WebGL', async ({ page }) => {
  test.setTimeout(90_000);
  await exerciseDensity(page, 'webgl');
});

test('density revisions preserve live changes and exports @webgpu', async ({ page }) => {
  test.setTimeout(90_000);
  await exerciseDensity(page, 'webgpu');
});

test('GPU force layout moves positions without rebuilding density weights @webgpu', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/tests/fixtures/demo.html?renderer=webgpu&mode=3d&layout=gpuforce&nodes=128');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const result = await page.evaluate(async () => {
    const h = window.__helios;
    h.edgeTransparencyMode('weighted'); h.shadedEnabled(true); h.ambientOcclusionEnabled(true);
    h.density({ enabled: true, property: 'Degree' });
    h.labels({ mode: 'auto', source: '$index', maxVisible: 24, minScreenRadiusPx: 0 });
    const layer = h._densityLayer;
    const compute = layer.computeWeightsUnsafe;
    const versions = [];
    const buffers = new Set();
    const positionVersions = new Set();
    const splatVersions = new Set();
    const splat = layer.renderWebGPUSplatPass;
    layer.renderWebGPUSplatPass = function (...args) {
      const result = splat.apply(this, args);
      if (result !== false) splatVersions.add(h.renderer.graphLayer.positionDelegate?.version);
      return result;
    };
    const gpuErrors = [];
    h.renderer.device.device.addEventListener('uncapturederror', (event) => gpuErrors.push(event.error.message));
    let layoutSteps = 0;
    layer.computeWeightsUnsafe = function (...args) {
      const computed = compute.apply(this, args);
      versions.push(computed.weightVersion);
      buffers.add(h.renderer.graphLayer.getSharedSparseResources()?.buffers?.['indirect:node:positions']?.buffer);
      positionVersions.add(h.renderer.graphLayer.positionDelegate?.version);
      return computed;
    };
    const layout = h.layout();
    const step = layout.step;
    layout.step = function (...args) { layoutSteps++; return step.apply(this, args); };
    h.startLayout();
    layout.reheat();
    const start = performance.now();
    while (versions.length < 30 && performance.now() - start < 10000) {
      h.requestRender();
      await new Promise(requestAnimationFrame);
    }
    h.stopLayout();
    await h.renderer.device.device.queue.onSubmittedWorkDone();
    return { versions, buffers: buffers.size, positionVersions: positionVersions.size, splatVersions: splatVersions.size, layoutSteps, gpuErrors,
      delegate: Boolean(h.renderer.graphLayer.positionDelegate), weighted: h.renderer.graphLayer.weightedSupported,
      labelBackend: h.getBehavior('labels').getDiagnostics({ includeHistory: false })?.async?.reducerBackend };
  });
  expect(result.delegate).toBe(true);
  expect(result.weighted).toBe(true);
  expect(result.layoutSteps).toBeGreaterThan(0);
  expect(result.versions.length).toBeGreaterThanOrEqual(30);
  expect(new Set(result.versions).size).toBe(1);
  expect(result.buffers).toBeGreaterThan(0);
  expect(result.positionVersions).toBeGreaterThan(1);
  expect(result.splatVersions).toBe(result.positionVersions);
  expect(result.labelBackend).toBe('webgpu');
  expect(result.gpuErrors).toEqual([]);
});
