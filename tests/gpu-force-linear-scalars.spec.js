import { test, expect } from '@playwright/test';

async function compareWeightedPositions(page, renderer) {
  await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&layout=static&nodes=8`);
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready || window.__heliosError);
  const supported = await page.evaluate((kind) => {
    const device = window.__helios?.renderer?.device;
    return kind === 'webgpu' ? Boolean(device?.device) : Boolean(device?.gl);
  }, renderer);
  test.skip(!supported, `${renderer} unavailable`);

  return page.evaluate(async (kind) => {
    const { GpuForcePositionDelegate } = await import('/src/delegates/GpuForcePositionDelegate.js');
    const helios = window.__helios;
    helios.stopLayout();
    helios.scheduler.stop();
    const device = helios.renderer.device;
    const activeIds = new Uint32Array([0, 1, 3, 4, 5]);
    const seedPositions = new Float32Array([
      -5, 0, 1,
      4, 3, -2,
      999, -998, 997,
      20, 5, -3,
      26, -4, -8,
      -25, 14, 7,
    ]);
    const network = {
      nodeCapacity: 6,
      nodeIndices: activeIds,
      edgeIndices: new Uint32Array(0),
      edgesView: new Uint32Array(0),
      withBufferAccess: (read) => read(),
      getNodeAttributeBuffer: () => ({ view: seedPositions }),
    };
    const topology = {
      nodeCapacity: 6,
      edgeCapacity: 6,
      activeCount: activeIds.length,
      activeIds,
      activeMask: new Uint32Array([1, 1, 0, 1, 1, 1]),
      neighborStarts: new Uint32Array([0, 3, 5, 5, 8, 10]),
      neighborCounts: new Uint32Array([3, 2, 0, 3, 2, 2]),
      neighbors: new Uint32Array([1, 5, 3, 0, 3, 1, 4, 0, 3, 5, 4, 0]),
      neighborEdges: new Uint32Array([0, 4, 5, 0, 1, 1, 2, 5, 2, 3, 3, 4]),
      neighborLength: 12,
      packedPositions: seedPositions,
      linearScalarInputs: true,
      linearHasEdgeWeights: true,
      forceNormalizationType: 'strength',
    };
    const options = {
      mode: '3d', center: [0, 0, 0], outputScale: 1, recenter: false,
      forceNormalizationType: 'strength', linearScalarInputs: true, hasEdgeWeights: true,
      kGravity: 0, kRepulsion: 0, kAttraction: 0.9, minDistance: 0.02, linkDistance: 1,
      damping: 0.5, maxStep: 100, eta: 0.2,
    };
    const rawNode = [Infinity, NaN, 10, 5, -Infinity, 4];
    const rawEdge = [NaN, Infinity, -Infinity, 2, 0.75, -3];
    const editedEdge = [2, 1, 1, NaN, 0.75, -3];
    const finiteF32 = (values) => Float32Array.from(values, (value) => Number.isFinite(value) ? value : 0);
    const createBackend = () => {
      const delegate = new GpuForcePositionDelegate({ mode: '3d', componentForces: 'off' });
      delegate.onAttach({ network, backend: kind, device: device.device, gl: device.gl });
      return { delegate, backend: delegate._webgpu ?? delegate._webgl };
    };
    const probe = async (Type) => {
      const left = createBackend();
      const right = createBackend();
      try {
        left.backend.syncTopology({ ...topology, nodeStrength: new Type(rawNode), edgeWeightValues: new Type(rawEdge) });
        right.backend.syncTopology({ ...topology, nodeStrength: finiteF32(rawNode), edgeWeightValues: finiteF32(rawEdge) });
        if (!left.backend.step(options) || !right.backend.step(options)) throw new Error('weighted step did not submit');
        const firstRaw = await left.backend.readPositionSnapshot();
        const firstClean = await right.backend.readPositionSnapshot();
        if (!firstRaw || !firstClean) throw new Error('weighted positions were unavailable');

        left.backend.syncTopology({ ...topology, nodeStrength: new Type(0), edgeWeightValues: new Type(editedEdge) }, { preserveDynamicState: true });
        right.backend.syncTopology({ ...topology, nodeStrength: new Float32Array(6), edgeWeightValues: finiteF32(editedEdge) }, { preserveDynamicState: true });
        if (!left.backend.step(options) || !right.backend.step(options)) throw new Error('edited weighted step did not submit');
        const editedRaw = await left.backend.readPositionSnapshot();
        const editedClean = await right.backend.readPositionSnapshot();
        return [firstRaw, firstClean, editedRaw, editedClean].map((positions) => Array.from(positions));
      } finally {
        left.delegate.dispose();
        right.delegate.dispose();
      }
    };

    device.device?.pushErrorScope('validation');
    const probes = [await probe(Float32Array), await probe(Float64Array)];
    const error = await device.device?.popErrorScope();
    return { probes, validation: error?.message, glError: device.gl?.getError() ?? 0 };
  }, renderer);
}

function expectScalarParity(result) {
  expect(result.validation).toBeUndefined();
  expect(result.glError).toBe(0);
  for (const [firstRaw, firstClean, editedRaw, editedClean] of result.probes) {
    expect(firstRaw.every(Number.isFinite)).toBe(true);
    expect(editedRaw.every(Number.isFinite)).toBe(true);
    expect(firstRaw).toEqual(firstClean);
    expect(editedRaw).toEqual(editedClean);
    expect(firstRaw.slice(6, 9)).toEqual([999, -998, 997]);
    expect(editedRaw.slice(6, 9)).toEqual([999, -998, 997]);
    expect(editedRaw).not.toEqual(firstRaw);
  }
}

test('WebGL2 weighted layout preserves finite scalar semantics across attribute edits', async ({ page }) => {
  expectScalarParity(await compareWeightedPositions(page, 'webgl'));
});

test('WebGPU weighted layout preserves finite scalar semantics across attribute edits @webgpu', async ({ page }) => {
  expectScalarParity(await compareWeightedPositions(page, 'webgpu'));
});
