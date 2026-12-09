import { test, expect } from '@playwright/test';

const DEFAULT_URL = '/?session=0';

test.describe('WebGPU label candidate reducer @webgpu', () => {
  test('generated WGSL compiles every production entry point on a real adapter', async ({ page }) => {
    await page.goto('/tests/fixtures/blank.html');

    const result = await page.evaluate(async () => {
      const adapter = await navigator.gpu?.requestAdapter?.();
      if (!adapter) return { supported: false, errors: [], pipelineError: null };
      const device = await adapter.requestDevice();
      try {
        const { WEBGPU_LABEL_CANDIDATE_SHADERS } = await import(
          '/src/labels/webgpuLabelCandidateShader.js'
        );
        const scoreModule = device.createShaderModule({
          label: 'test:labels:candidates:score-shader',
          code: WEBGPU_LABEL_CANDIDATE_SHADERS.score,
        });
        const emitModule = device.createShaderModule({
          label: 'test:labels:candidates:emit-shader',
          code: WEBGPU_LABEL_CANDIDATE_SHADERS.emit,
        });
        const modules = [
          ['score', scoreModule],
          ['emit', emitModule],
        ];
        const errors = [];
        for (const [name, module] of modules) {
          const info = await module.getCompilationInfo();
          for (const message of info.messages) {
            if (message.type !== 'error') continue;
            errors.push(`${name}:${message.lineNum}:${message.linePos} ${message.message}`);
          }
        }

        let pipelineError = null;
        if (errors.length === 0) {
          try {
            await Promise.all([
              device.createComputePipelineAsync({
                label: 'test:labels:candidates:score-pipeline',
                layout: 'auto',
                compute: { module: scoreModule, entryPoint: 'scorePass' },
              }),
              device.createComputePipelineAsync({
                label: 'test:labels:candidates:id-pipeline',
                layout: 'auto',
                compute: { module: scoreModule, entryPoint: 'idPass' },
              }),
              device.createComputePipelineAsync({
                label: 'test:labels:candidates:emit-pipeline',
                layout: 'auto',
                compute: { module: emitModule, entryPoint: 'emitPass' },
              }),
            ]);
          } catch (error) {
            pipelineError = String(error?.message ?? error);
          }
        }
        return { supported: true, errors, pipelineError };
      } finally {
        device.destroy();
      }
    });

    test.skip(!result.supported, 'A real WebGPU adapter is unavailable');
    expect(result.errors).toEqual([]);
    expect(result.pipelineError).toBeNull();
  });

  test('standalone demo with automatic labels produces bounded nonzero GPU candidates', async ({ page }) => {
    test.setTimeout(60_000);
    const gpuMessages = [];
    page.on('console', (message) => {
      const text = message.text();
      if (/WGSL|labels:candidates|Invalid (?:ShaderModule|ComputePipeline|CommandBuffer)/i.test(text)) {
        gpuMessages.push(text);
      }
    });

    await page.goto(DEFAULT_URL);
    await page.waitForFunction(() => Boolean(
      window.__helios?.ready
      && window.__helios?.behavior?.labels?.getDiagnostics,
    ));
    await page.evaluate(async () => {
      await window.__helios.ready;
      window.__helios.labels({ mode: 'auto' });
    });
    await page.waitForFunction(() => {
      const diagnostics = window.__helios.behavior.labels.getDiagnostics();
      const hasVisibleLabel = Array.from(
        document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text[data-node-id]'),
      ).some((element) => {
        const style = getComputedStyle(element);
        return style.display !== 'none'
          && style.visibility !== 'hidden'
          && Number(style.opacity || element.getAttribute('opacity') || 1) > 0.05;
      });
      return diagnostics.async?.reducerBackend === 'webgpu'
        && Number(diagnostics.lastTick?.candidateCount ?? 0) > 0
        && Number(diagnostics.target?.count ?? 0) > 0
        && hasVisibleLabel;
    }, undefined, { timeout: 30_000 });

    const probe = await page.evaluate(() => {
      const diagnostics = window.__helios.behavior.labels.getDiagnostics();
      const visibleLabelCount = Array.from(
        document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text[data-node-id]'),
      ).filter((element) => {
        const style = getComputedStyle(element);
        return style.display !== 'none'
          && style.visibility !== 'hidden'
          && Number(style.opacity || element.getAttribute('opacity') || 1) > 0.05;
      }).length;
      return {
        backend: diagnostics.async?.reducerBackend ?? null,
        failureReason: diagnostics.async?.failureReason ?? null,
        candidateCount: Number(diagnostics.lastTick?.candidateCount ?? 0),
        maxReducedCandidates: Number(diagnostics.lastTick?.maxReducedCandidates ?? 0),
        targetCount: Number(diagnostics.target?.count ?? 0),
        visibleLabelCount,
      };
    });

    expect(probe.backend).toBe('webgpu');
    expect(probe.failureReason).toBeNull();
    expect(probe.candidateCount).toBeGreaterThan(0);
    expect(probe.candidateCount).toBeLessThanOrEqual(probe.maxReducedCandidates);
    expect(probe.targetCount).toBeGreaterThan(0);
    expect(probe.visibleLabelCount).toBeGreaterThan(0);
    expect(gpuMessages).toEqual([]);
  });
});

test('GPU candidate selection rejects depth clip planes and returns interpolated world samples @webgpu', async ({ page }) => {
  await page.goto('/tests/fixtures/blank.html');
  const result = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    const { WebGpuLabelCandidateReducer } = await import('/src/labels/WebGpuLabelCandidateReducer.js');
    const buffer = values => {
      const b = device.createBuffer({ size: values.byteLength, usage: GPUBufferUsage.STORAGE, mappedAtCreation: true });
      new Uint8Array(b.getMappedRange()).set(new Uint8Array(values.buffer)); b.unmap(); return b;
    };
    const ids = buffer(Uint32Array.of(0, 1, 2));
    const positions = buffer(Float32Array.of(-0.5, 0, -2, -0.125, 0.25, 0.5, 0.5, 0, 2));
    const source = buffer(Float32Array.of(-0.5, 0, -2, -0.375, -0.25, -0.5, 0.5, 0, 2));
    const identity = new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
    const reducer = new WebGpuLabelCandidateReducer(device);
    try {
      const reduction = await reducer.reduce({ identityEpoch: 1, renderResources: {
        backend: 'webgpu', backendGeneration: 1, resourceGeneration: 1, frameRevision: 1,
        activeCount: 3, nodeCapacity: 3,
        addressing: { activeIds: 'instance-index-to-node-id', nodeResources: 'node-id' },
        activeIds: { resource: ids, resourceType: 'storage-buffer', count: 3, version: 1, topologyVersion: 1,
          meta: { count: 3, components: 1, byteLength: 12, topologyVersion: 1 } },
        positions: { targetResource: positions, targetResourceType: 'storage-buffer', targetVersion: 1,
          targetMeta: { count: 3, components: 3, byteLength: 36, topologyVersion: 1 },
          sourceResource: source, sourceVersion: 1, sourceMeta: { count: 3, components: 3, byteLength: 36 }, interpolationEnabled: true, interpolationFactor: 0.5 },
        sizes: { mode: 'uniform', resource: null, uniformValue: 0.02, version: 1 },
        outlines: { mode: 'uniform', resource: null, uniformValue: 0, version: 1 },
        states: { mode: 'none', resource: null, version: null },
        visualStyle: { revision: 1, nodeSizeBase: 0, nodeSizeScale: 1, outlineWidthBase: 0, outlineWidthScale: 0,
          semanticZoomExponent: 0, stateSlotCount: 0, noStateScale: new Float32Array([1,1,1,0]), stateScale: new Float32Array(0) },
        styleRevision: 1, viewport: { width: 800, height: 600, devicePixelRatio: 1 },
        camera: { mode: '3d', projectionType: 'orthographic', viewProjection: identity, view: identity, right: new Float32Array([1,0,0]) },
      }});
      return { ids: Array.from(reduction.canonicalCandidates.ids),
        world: reduction.canonicalCandidates.payloads.map(p => [p.worldX, p.worldY, p.worldZ]) };
    } finally { reducer.destroy(); ids.destroy(); positions.destroy(); source.destroy(); device.destroy(); }
  });
  test.skip(result == null, 'WebGPU unavailable');
  expect(result).toEqual({ ids: [1], world: [[-0.25, 0, 0]] });
});
