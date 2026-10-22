import test from 'node:test';
import assert from 'node:assert/strict';
import { DensityLayer } from '../src/rendering/engine/DensityLayer.js';

function fixture(backend) {
  const layer = new DensityLayer();
  const graph = {};
  const info = { view: new Float32Array(9), version: 1 };
  const frame = { network: {}, camera: { mode: '2d', zoom: 1 } };
  const camera = { mode: '2d', viewProjection: new Float32Array(16) };
  const computed = { mode: 'difference', count: 3, positionCount: 3, weightVersion: 1 };
  const viewport = { width: 100, height: 80 };
  const state = { target: {}, positions: {}, group: {}, width: 100, height: 80 };
  const rendered = { targetVersion: 1 };
  graph.getLabelRenderResources = () => ({ positions: { ...rendered, targetResource: state.positions } });
  let draws = 0;
  const gl = new Proxy({ drawArraysInstanced: () => { draws++; } }, {
    get: (object, name) => object[name] ?? (() => {}),
  });
  Object.assign(layer.webgl, { programSplat: {}, nodeIndicesTex: {}, nodeIndicesLayout: { width: 3 } });
  const fbo = {};
  const weights = {};
  const context = { device: {}, commandEncoder: { beginRenderPass: () => ({
    setPipeline() {}, setBindGroup() {}, setVertexBuffer() {}, end() {}, draw() { draws++; },
  }) } };
  layer.webgpuBindingCache.getDefaultView = (texture) => texture;
  const render = () => {
    const positions = layer.splatPositionDependencies(graph, info, state.positions);
    if (backend === 'webgl') {
      return layer.renderWebGLSplatPass(gl, fbo, weights, { width: 3 }, frame, camera, computed,
        state.width, state.height, viewport,
        { texture: state.positions, texWidth: 3, positionCount: 3, dependencies: positions }, state.target);
    }
    const dependencies = layer.splatDependencies(frame, camera, computed, positions, [state.positions],
      state.width, state.height, viewport, layer.resolveSplatBandwidthPx(frame.camera, camera));
    return layer.renderWebGPUSplatPass(context, state.group, state.target, computed, dependencies);
  };
  return { layer, graph, info, frame, camera, computed, viewport, state, rendered, render, draws: () => draws };
}

for (const backend of ['webgl', 'webgpu']) {
  test(`${backend} density composites reuse splats, including independent log-ratio targets`, () => {
    const { layer, computed, state, render, draws } = fixture(backend);
    assert.equal(render(), true);
    for (const change of [{ colormap: 'interpolateViridis' }, { topographic: true }, { weightScale: 100 },
      { logRatioRange: 3, epsilon: 1e-4, maskThreshold: 0.2, logRatioZScore: true },
      { logRatioSupportCorrection: false }]) {
      layer.setConfig(change);
      assert.equal(render(), false);
    }
    assert.equal(draws(), 1);
    computed.mode = 'logRatio';
    const numerator = {};
    const denominator = {};
    for (const target of [numerator, denominator]) { state.target = target; assert.equal(render(), true); }
    for (const target of [numerator, denominator]) { state.target = target; assert.equal(render(), false); }
    assert.equal(draws(), 3);
  });

  test(`${backend} density invalidates every projection, content, resource, and export-size dependency`, () => {
    const f = fixture(backend);
    f.render();
    const changes = [
      () => { f.camera.viewProjection[12] = 5; }, // mutate the same matrix object
      () => { f.computed.weightVersion++; },
      () => { f.computed.count--; },
      () => { f.info.version++; },
      () => { f.info.view = new Float32Array(9); }, // same shape/revision, different heap
      () => { f.info.view = new Float32Array(12).subarray(3); },
      () => { f.frame.network = {}; },
      () => { f.state.positions = {}; },
      () => { f.state.target = {}; }, // replacement at the same size
      () => { f.state.width *= 2; },
      () => { f.state.height *= 2; },
      () => { f.viewport.width *= 2; }, // export logical viewport changes at the same target size
      () => { f.viewport.height *= 2; },
      () => { f.layer.setConfig({ bandwidth: 60 }); },
      () => { f.layer.setConfig({ scaleWithZoom: true }); f.frame.camera.zoom = 2; },
      () => { f.computed.positionCount++; },
    ];
    for (const change of changes) {
      change();
      assert.equal(f.render(), true);
      assert.equal(f.render(), false);
    }
    assert.equal(f.draws(), changes.length + 1);
  });

  test(`${backend} density follows same-buffer delegate updates and rejects unknown/interpolated revisions`, () => {
    const f = fixture(backend);
    f.graph.positionDelegate = { version: 1 };
    assert.equal(f.render(), true);
    assert.equal(f.render(), false);
    f.graph.positionDelegate.version++;
    assert.equal(f.render(), true, 'in-place GPU position update redraws without a buffer swap');
    f.rendered.targetVersion++;
    assert.equal(f.render(), true, 'custom getVersion changes redraw even if delegate.version is unchanged');
    f.graph.positionDelegate = { version: 2 };
    assert.equal(f.render(), true, 'new delegate with the same version redraws');
    delete f.graph.positionDelegate.version;
    assert.equal(f.render(), true);
    const fallback = f.layer.splatPositionDependencies(f.graph, f.info, null, false);
    f.info.version++;
    assert.notDeepEqual(f.layer.splatPositionDependencies(f.graph, f.info, null, false), fallback,
      'a CPU position fallback follows the CPU revision even when a delegate exists');
    assert.equal(f.render(), true);
    f.graph.positionDelegate = null;
    f.info.version = null;
    assert.equal(f.render(), true);
    assert.equal(f.render(), true);
    f.info.version = 1;
    assert.equal(f.render(), true, 'an unknown interval invalidates the previous cache');
    assert.equal(f.render(), false);
    f.graph.positionInterpolation = { enabled: true, factor: 0.1 };
    assert.equal(f.render(), true);
    f.graph.positionInterpolation.factor = 0.5;
    assert.equal(f.render(), true);
    f.graph.positionInterpolation.enabled = false;
    assert.equal(f.render(), true);
    f.computed.weightVersion = undefined;
    assert.equal(f.render(), true);
    assert.equal(f.render(), true);
  });
}
