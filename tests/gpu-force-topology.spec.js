import { expect, test } from '@playwright/test';

async function captureTopology(page, renderer, disableNative = false) {
  await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&layout=none&nodes=6`);
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready || window.__heliosError);
  return page.evaluate(async ({ rendererName, disableNative }) => {
    const helios = window.__helios;
    const deviceName = rendererName === 'webgl' ? 'webgl2' : rendererName;
    if (!helios || helios.renderer.device.type !== deviceName) return null;
    helios.stopLayout();
    helios.scheduler.stop();
    const { GpuForcePositionDelegate, buildGpuForceAdjacency } = await import('/src/delegates/GpuForcePositionDelegate.js');
    const { AttributeType } = await import('/node_modules/helios-network/dist/helios-network.js');
    const { gl, device: gpu, adapter } = helios.renderer.device;
    const network = await helios.network.constructor.create({ directed: true, initialNodes: 11, initialEdges: 0 });
    if (disableNative) {
      Object.defineProperty(network, '__heliosSupportsForceTopology', { value: false });
    }
    network.removeNodes([7]);
    const edges = network.addEdges([
      [0, 1], [0, 1], [0, 2], [2, 0], [0, 3], [0, 4], [0, 5], [0, 6], [0, 8], [0, 9], [0, 0],
      ...Array.from({ length: 8 }, (_, i) => [1, (i % 5) + 2]),
    ]);
    network.promoteActiveEdgesToRenderEnd([edges[0]]);
    network.defineNodeAttribute('_helios_visuals_position', AttributeType.Float, 3);
    network.defineNodeAttribute('mass', AttributeType.Float);
    network.defineEdgeAttribute('weight', AttributeType.Float);
    network.withBufferAccess(() => {
      const positions = network.getNodeAttributeBuffer('_helios_visuals_position').view;
      for (let i = 0; i < 11; i += 1) {
        positions[i * 3] = (i % 3) * 2;
        positions[i * 3 + 1] = (i >> 1) - 2;
      }
      network.getNodeAttributeBuffer('mass').view.fill(1.5);
      const weights = network.getEdgeAttributeBuffer('weight').view;
      weights.fill(2);
      weights.set([1, 2, 1, 2, 4, 1, 2, 1, 2, 4, 10]);
    });
    const native = network.__heliosSupportsForceTopology === true;
    const queue = gpu?.queue;
    const originalWrite = queue?.writeBuffer;
    const originalGet = gl?.getParameter;
    const originalSubImage = gl?.texSubImage2D;
    const originalImage = gl?.texImage2D;
    const layouts = {};
    try {
      for (const forceModel of ['linear', 'umap']) {
        const umapModel = forceModel === 'umap';
        const context = { network, renderer: helios.renderer, backend: rendererName };
        const expected = network.withBufferAccess(() => {
          const adjacency = buildGpuForceAdjacency({
            nodeCapacity: network.nodeCapacity,
            nodeIndices: network.nodeIndices,
            edgeIndices: network.edgeIndices,
            edgesView: network.edgesView,
            edgeWeightView: network.getEdgeAttributeBuffer('weight').view,
            nodeMassView: network.getNodeAttributeBuffer('mass').view,
            umapModel,
            umapEpochs: 4,
            useLinearScalarInputs: !umapModel,
            nodeMassAttribute: 'mass',
          });
          return {
            'active-ids': [...adjacency.activeIds.slice(0, adjacency.activeCount)],
            'active-mask': [...adjacency.activeMask.slice(0, network.nodeCapacity)],
            'neighbor-starts': [...adjacency.neighborStarts.slice(0, network.nodeCapacity)],
            'neighbor-counts': [...adjacency.neighborCounts.slice(0, network.nodeCapacity)],
            neighbors: [...adjacency.neighbors.slice(0, adjacency.neighborLength)],
            ...(umapModel ? {
              nodeMass: [...adjacency.nodeMass.slice(0, network.nodeCapacity)],
              neighborWeights: [...adjacency.neighborWeights.slice(0, adjacency.neighborLength)],
            } : { 'neighbor-edges': [...adjacency.neighborEdges.slice(0, adjacency.neighborLength)] }),
          };
        }, { nodeIndices: true, edgeIndices: true, edgesView: true });
        const transfers = new Map();
        const textureFormats = new Map();
        let packedTopologyWrites = 0;
        if (gl) {
          gl.getParameter = function (key) {
            return key === gl.MAX_TEXTURE_SIZE ? 32 : originalGet.call(this, key);
          };
          gl.texSubImage2D = function (...args) {
            const [, , x, y, width, height, format, type, values] = args;
            if (ArrayBuffer.isView(values) && (format === gl.RED_INTEGER || format === gl.RED)) {
              const texture = originalGet.call(this, gl.TEXTURE_BINDING_2D);
              const rows = transfers.get(texture) ?? [];
              rows.push({ x, y, width, height, type, values: [...values], wasm: values.buffer === network.module.HEAPU8.buffer });
              transfers.set(texture, rows);
            }
            return originalSubImage.apply(this, args);
          };
          gl.texImage2D = function (...args) {
            const texture = originalGet.call(this, gl.TEXTURE_BINDING_2D);
            textureFormats.set(texture, args[2]);
            return originalImage.apply(this, args);
          };
        }
        if (queue) {
          queue.writeBuffer = function (target, offset, data, byteOffset, byteLength) {
            const label = target.label?.replace('layout:gpu-force:', '');
            const wasm = data === network.module.HEAPU8.buffer;
            if (label === 'node-topology') {
              packedTopologyWrites += 1;
              const fields = ['active-mask', 'neighbor-starts', 'neighbor-counts'];
              const planeBytes = network.nodeCapacity * 4;
              for (const [plane, field] of fields.entries()) {
                const first = Math.max(offset, plane * planeBytes);
                const end = Math.min(offset + byteLength, (plane + 1) * planeBytes);
                if (end <= first) continue;
                const values = new Uint32Array(data, byteOffset + first - offset, (end - first) / 4);
                transfers.set(field, { values: [...values], wasm });
              }
            } else if (Object.hasOwn(expected, label) || (umapModel && label === 'scalar-weights')) {
              const Type = label === 'scalar-weights' ? Float32Array : Uint32Array;
              transfers.set(label, { values: [...new Type(data, byteOffset, byteLength / 4)], wasm });
            }
            return originalWrite.call(this, target, offset, data, byteOffset, byteLength);
          };
        }
        const delegate = new GpuForcePositionDelegate({
          mode: '2d', forceModel, componentForces: 'off', edgeWeightAttribute: 'weight',
          nodeMassAttribute: 'mass', umapHasInitialPositions: true, umapEpochs: 4, maxNeighborsPerNode: 4,
        });
        const layout = { network, getPositionDelegate: () => delegate };
        context.helios = { layout: () => layout };
        const gpuErrors = gpu ? [] : null;
        const recordGPUError = (event) => gpuErrors.push(event.error.message);
        gpu?.addEventListener('uncapturederror', recordGPUError);
        try {
          const changed = delegate.step(context);
          if (gpu) await gpu.queue.onSubmittedWorkDone();
          const backend = delegate._webgpu ?? delegate._webgl?._gpu;
          const positions = await backend.readNodePositionsById(Uint32Array.of(0, 1, 3));
          const expectedGpu = { ...expected };
          if (umapModel && gpu) {
            expectedGpu['scalar-weights'] = [...expectedGpu.nodeMass, ...expectedGpu.neighborWeights];
            delete expectedGpu.nodeMass;
            delete expectedGpu.neighborWeights;
          }
          const actual = {};
          let rowShape = null;
          let scalarR32F = null;
          if (gl) {
            const textureFields = {
              'active-ids': 'activeIdsTexture',
              'active-mask': 'activeMaskTexture',
              'neighbor-starts': 'neighborStartsTexture',
              'neighbor-counts': 'neighborCountsTexture',
              neighbors: 'neighborsTexture',
              'neighbor-edges': 'neighborEdgesTexture',
              nodeMass: 'nodeMassTexture',
              neighborWeights: 'neighborWeightsTexture',
            };
            for (const key of Object.keys(expectedGpu)) {
              const rows = transfers.get(backend[textureFields[key]]) ?? [];
              actual[key] = { values: rows.flatMap(({ values }) => values), wasm: rows.every(({ wasm }) => wasm) };
              if (key === 'neighbors') rowShape = rows.map(({ width, height, x, y }) => [width, height, x, y]);
            }
            if (umapModel) scalarR32F = ['nodeMass', 'neighborWeights']
              .every((key) => textureFormats.get(backend[textureFields[key]]) === gl.R32F);
          } else {
            for (const key of Object.keys(expectedGpu)) actual[key] = transfers.get(key);
          }
          layouts[forceModel] = {
            actual, expected: expectedGpu, rowShape, scalarR32F, changed,
            finite: positions.every(Number.isFinite),
            glError: gl?.getError() ?? null, gpuErrors, packedTopologyWrites,
          };
          if (native && forceModel === 'linear') {
            const graphLayer = helios.renderer.graphLayer;
            const originalDelegate = graphLayer.positionDelegate;
            const originalPrepare = network.__heliosPrepareForceTopology;
            const prepareDepths = [];
            let grownForFilter = false;
            network.__heliosPrepareForceTopology = function (options) {
              prepareDepths.push(this._bufferSessionDepth);
              if (options.nodeSelector && !grownForFilter) {
                this._assertCanAllocate('test force topology heap growth');
                const previousHeap = this.module.HEAPU8.buffer;
                const allocation = this.module._malloc(previousHeap.byteLength);
                this.module._free(allocation);
                grownForFilter = previousHeap !== this.module.HEAPU8.buffer;
              }
              return originalPrepare.call(this, options);
            };
            graphLayer.setPositionDelegate(delegate);
            const extractGeometry = (source) => graphLayer.withSparseGraph(
              source, source.getTopologyVersions(), null, {}, ({ nodes }) => ({
                nodeCount: nodes.count,
                gpuPosition: Boolean(nodes.positionBuffer || nodes.positionTexture),
                depth: network._bufferSessionDepth,
                currentHeap: nodes.indices.buffer === network.module.HEAPU8.buffer,
              }),
            );
            let subset = null;
            try {
              const originalEpoch = delegate.getCompletedEpochs();
              const originalVersion = delegate.version;
              const nodePromotion = network.promoteActiveNodesToRenderEnd([0]);
              const edgePromotion = network.promoteActiveEdgesToRenderEnd([edges[1]]);
              const promoted = extractGeometry(network);
              const promotedPositions = await backend.readNodePositionsById(Uint32Array.of(0, 1, 3));
              const promotion = {
                ...promoted,
                changed: nodePromotion.changed && edgePromotion.changed,
                versionStable: delegate.version === originalVersion,
                positionsStable: promotedPositions.every((value, index) => value === positions[index]),
                prepares: prepareDepths.length,
              };
              network.removeEdges([edges[0]]);
              network.addEdges([[0, 10]]);
              const edited = extractGeometry(network);
              subset = network.filterSubgraph({ nodeSelection: [0, 1, 2, 10], asSelector: true });
              const filtered = helios._createFilteredNetworkProxy({
                baseNetwork: network, nodeSelector: subset.nodes, edgeSelector: subset.edges, version: 1,
              });
              layout.network = filtered;
              const filter = extractGeometry(filtered);
              layouts.pausedEdit = { promotion, edited, filter, prepareDepths, grownForFilter, originalEpoch,
                finalEpoch: delegate.getCompletedEpochs() };
            } finally {
              subset?.nodes.dispose();
              subset?.edges.dispose();
              graphLayer.setPositionDelegate(originalDelegate);
              network.__heliosPrepareForceTopology = originalPrepare;
            }
          }
        } finally {
          gpu?.removeEventListener('uncapturederror', recordGPUError);
          delegate.dispose();
        }
      }
    } finally {
      if (queue) queue.writeBuffer = originalWrite;
      if (gl) {
        gl.getParameter = originalGet;
        gl.texSubImage2D = originalSubImage;
        gl.texImage2D = originalImage;
      }
      network.dispose();
    }
    return { native, layouts, adapter: adapter?.info?.description ?? null };
  }, { rendererName: renderer, disableNative });
}

function expectPackedUploads(result, renderer) {
  for (const model of ['linear', 'umap']) {
    const layout = result.layouts[model];
    expect(layout.changed).toBe(true);
    expect(layout.finite).toBe(true);
    expect(Object.keys(layout.actual)).toEqual(Object.keys(layout.expected));
    for (const [name, expected] of Object.entries(layout.expected)) {
      expect(layout.actual[name].values, `${model} ${name}`).toEqual(expected);
      if (result.native) expect(layout.actual[name].wasm, `${model} ${name} source`).toBe(true);
    }
    if (renderer === 'webgl') {
      expect(layout.glError).toBe(0);
      expect(layout.expected.neighbors.length).toBeGreaterThan(32);
      expect(layout.rowShape).toEqual([[32, 1, 0, 0], [layout.expected.neighbors.length - 32, 1, 0, 1]]);
      if (model === 'umap') expect(layout.scalarR32F).toBe(true);
    } else {
      expect(layout.gpuErrors).toEqual([]);
      expect(layout.packedTopologyWrites).toBe(result.native ? 1 : 3);
    }
  }
  if (result.native) {
    expect(result.layouts.pausedEdit).toEqual({
      promotion: { nodeCount: 10, gpuPosition: true, depth: 1, currentHeap: true,
        changed: true, versionStable: true, positionsStable: true, prepares: 0 },
      edited: { nodeCount: 10, gpuPosition: true, depth: 1, currentHeap: true },
      filter: { nodeCount: 4, gpuPosition: true, depth: 1, currentHeap: true },
      prepareDepths: [0, 0],
      grownForFilter: true,
      originalEpoch: 1,
      finalEpoch: 1,
    });
  }
}

test('force topology WebGL2 uploads preserve edge order and scalar row alignment', async ({ page }) => {
  const result = await captureTopology(page, 'webgl');
  expect(result).not.toBeNull();
  expectPackedUploads(result, 'webgl');
});

test('force topology WebGPU uploads preserve edge order and packed UMAP scalars @webgpu', async ({ page }) => {
  const result = await captureTopology(page, 'webgpu');
  test.skip(!result, 'WebGPU is unavailable');
  expectPackedUploads(result, 'webgpu');
  if (result.native) {
    const compatibility = await captureTopology(page, 'webgpu', true);
    expect(compatibility).not.toBeNull();
    expectPackedUploads(compatibility, 'webgpu');
  }
});

for (const renderer of ['webgl', 'webgpu']) {
  test(`draw-order promotion leaves a running ${renderer} simulation on its original trajectory${renderer === 'webgpu' ? ' @webgpu' : ''}`, async ({ page }) => {
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&mode=2d&layout=none&nodes=128`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const result = await page.evaluate(async () => {
      const h = window.__helios;
      h.stopLayout();
      h.scheduler.stop();
      h.interactionRenderOrder(true);
      const { GpuForcePositionDelegate } = await import('/src/delegates/GpuForcePositionDelegate.js');
      const context = { network: h.network, renderer: h.renderer, deltaMs: 16 };
      const ids = h.network.withBufferAccess(() => h.network.nodeIndices.slice());
      async function run(hover) {
        const delegate = new GpuForcePositionDelegate({
          mode: '2d', componentForces: 'off', sampleCount2D: 4, exactRepulsionThreshold2D: 1,
        });
        try {
          delegate.getGpuPositionResource(context);
          const backend = delegate._webgpu ?? delegate._webgl;
          backend.seed = 17;
          const initial = await delegate.readNodePositions(context, ids);
          for (let tick = 0; tick < 8; tick++) {
            if (hover) h.hoverNodeState(ids[tick], 'HOVER');
            delegate.step(context);
          }
          const positions = await delegate.readNodePositions(context, ids);
          return { positions, moved: positions.some((v, i) => Math.abs(v - initial[i]) > 1e-5) };
        } finally {
          delegate.dispose();
        }
      }
      const control = await run(false);
      const hovered = await run(true);
      const promoted = h.network.withBufferAccess(() => h.network.nodeIndices.at(-1) === ids[7]);
      return { promoted, moved: control.moved,
        maxDifference: Math.max(...hovered.positions.map((v, i) => Math.abs(v - control.positions[i]))) };
    });
    expect(result.moved).toBe(true);
    expect(result.promoted).toBe(true);
    expect(result.maxDifference).toBeLessThan(1e-5);
  });
}
