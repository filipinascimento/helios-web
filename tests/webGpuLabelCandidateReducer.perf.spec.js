import { expect, test } from '@playwright/test';

const ENABLED = process.env.HELIOS_WEBGPU_LABEL_PERF === '1';
const SUPPORTED_COUNTS = Object.freeze([10_000, 100_000, 1_000_000]);

function boundedInteger(name, fallback, minimum, maximum) {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name} must be an integer in [${minimum}, ${maximum}]`);
  }
  return value;
}

function parseCounts() {
  const raw = process.env.HELIOS_WEBGPU_LABEL_PERF_COUNTS;
  if (!raw) return [...SUPPORTED_COUNTS];
  const values = raw.split(',').map((entry) => Number(entry.trim())).filter(Number.isFinite);
  if (values.length === 0 || values.some((value) => !SUPPORTED_COUNTS.includes(value))) {
    throw new RangeError(
      `HELIOS_WEBGPU_LABEL_PERF_COUNTS must contain only ${SUPPORTED_COUNTS.join(',')}`,
    );
  }
  return [...new Set(values)];
}

const CONFIG = Object.freeze({
  counts: parseCounts(),
  warmups: boundedInteger('HELIOS_WEBGPU_LABEL_PERF_WARMUPS', 2, 0, 20),
  runs: boundedInteger('HELIOS_WEBGPU_LABEL_PERF_RUNS', 5, 1, 50),
  viewport: Object.freeze({ width: 1920, height: 1080, devicePixelRatio: 1 }),
  reducer: Object.freeze({
    tileSizePx: 48,
    globalReservoirSize: 480,
    maxReducedCandidates: 2880,
    minScreenRadiusPx: 0,
  }),
});

test.describe('real WebGPU label reducer latency benchmark @webgpu', () => {
  test.skip(
    !ENABLED,
    'Set HELIOS_WEBGPU_LABEL_PERF=1 to run the opt-in real-WebGPU label reducer benchmark.',
  );

  test('reports bounded steady-state end-to-end reduction latency', async ({ page }, testInfo) => {
    test.setTimeout(15 * 60_000);
    await page.goto('/tests/fixtures/blank.html');

    const report = await page.evaluate(async (config) => {
      const round = (value, digits = 3) => {
        const factor = 10 ** digits;
        return Math.round(value * factor) / factor;
      };
      const percentile = (values, fraction) => {
        const sorted = [...values].sort((left, right) => left - right);
        const index = Math.min(
          sorted.length - 1,
          Math.max(0, Math.ceil(sorted.length * fraction) - 1),
        );
        return sorted[index];
      };
      const summarize = (values) => ({
        minMs: round(Math.min(...values)),
        p50Ms: round(percentile(values, 0.5)),
        p95Ms: round(percentile(values, 0.95)),
        meanMs: round(values.reduce((total, value) => total + value, 0) / values.length),
        maxMs: round(Math.max(...values)),
      });
      const mix32 = (input) => {
        let value = input >>> 0;
        value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
        value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
        return (value ^ (value >>> 16)) >>> 0;
      };
      const hashIds = (ids) => {
        let hash = 2166136261;
        for (let index = 0; index < ids.length; index += 1) {
          hash = Math.imul(hash ^ (Number(ids[index]) >>> 0), 16777619) >>> 0;
        }
        return hash.toString(16).padStart(8, '0');
      };

      if (!navigator.gpu) return { supported: false, reason: 'navigator.gpu unavailable' };
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) return { supported: false, reason: 'WebGPU adapter unavailable' };
      let device;
      try {
        device = await adapter.requestDevice();
      } catch (error) {
        return { supported: false, reason: String(error?.message ?? error) };
      }

      const adapterInfo = adapter.info ?? {};
      const uncapturedErrors = [];
      device.addEventListener?.('uncapturederror', (event) => {
        uncapturedErrors.push(String(event?.error?.message ?? event?.error ?? 'unknown WebGPU error'));
      });

      const {
        ABSOLUTE_MAX_WEBGPU_LABEL_CANDIDATES,
        WebGpuLabelCandidateReducer,
        resolveWebGpuLabelReductionPlan,
      } = await import('/src/labels/WebGpuLabelCandidateReducer.js');
      const {
        WEBGPU_LABEL_OUTPUT_HEADER_BYTES,
        WEBGPU_LABEL_OUTPUT_STRIDE_BYTES,
      } = await import('/src/labels/webgpuLabelCandidateShader.js');
      const absoluteReadbackCapBytes = WEBGPU_LABEL_OUTPUT_HEADER_BYTES
        + ABSOLUTE_MAX_WEBGPU_LABEL_CANDIDATES * WEBGPU_LABEL_OUTPUT_STRIDE_BYTES;
      const reductionPlan = resolveWebGpuLabelReductionPlan({
        ...config.reducer,
        viewport: config.viewport,
      });
      const reducer = new WebGpuLabelCandidateReducer(device, config.reducer);
      const cases = [];
      device.pushErrorScope('validation');

      const createSyntheticResources = (count, generation) => {
        const started = performance.now();
        const activeIds = device.createBuffer({
          label: `labels:perf:active-ids:${count}`,
          size: count * Uint32Array.BYTES_PER_ELEMENT,
          usage: GPUBufferUsage.STORAGE,
          mappedAtCreation: true,
        });
        const positions = device.createBuffer({
          label: `labels:perf:positions:${count}`,
          size: count * 3 * Float32Array.BYTES_PER_ELEMENT,
          usage: GPUBufferUsage.STORAGE,
          mappedAtCreation: true,
        });
        const idView = new Uint32Array(activeIds.getMappedRange());
        const positionView = new Float32Array(positions.getMappedRange());
        for (let id = 0; id < count; id += 1) {
          const xHash = mix32(id + 1);
          const yHash = mix32(xHash ^ 0x9e3779b9);
          idView[id] = id;
          const offset = id * 3;
          positionView[offset] = (xHash / 0x1_0000_0000) * 1.9 - 0.95;
          positionView[offset + 1] = (yHash / 0x1_0000_0000) * 1.9 - 0.95;
          positionView[offset + 2] = 0;
        }
        activeIds.unmap();
        positions.unmap();

        const identity = new Float32Array([
          1, 0, 0, 0,
          0, 1, 0, 0,
          0, 0, 1, 0,
          0, 0, 0, 1,
        ]);
        return {
          activeIdsBuffer: activeIds,
          positionsBuffer: positions,
          setupElapsedMs: performance.now() - started,
          inputBufferBytes: count * 16,
          renderResources: {
            backend: 'webgpu',
            backendGeneration: 1,
            resourceGeneration: generation,
            frameRevision: generation,
            activeCount: count,
            nodeCapacity: count,
            addressing: {
              activeIds: 'instance-index-to-node-id',
              nodeResources: 'node-id',
            },
            activeIds: {
              resource: activeIds,
              resourceType: 'storage-buffer',
              count,
              version: generation,
              topologyVersion: 1,
              meta: { count, components: 1, byteLength: count * 4, topologyVersion: 1 },
            },
            positions: {
              targetResource: positions,
              targetResourceType: 'storage-buffer',
              targetVersion: generation,
              targetMeta: { count, components: 3, byteLength: count * 12, topologyVersion: 1 },
              sourceResource: null,
              sourceVersion: null,
              sourceMeta: null,
              interpolationEnabled: false,
              interpolationFactor: 1,
            },
            sizes: { mode: 'uniform', resource: null, uniformValue: 0.01, version: 1 },
            outlines: { mode: 'uniform', resource: null, uniformValue: 0, version: 1 },
            states: { mode: 'none', resource: null, version: null },
            visualStyle: {
              revision: 1,
              nodeSizeBase: 0,
              nodeSizeScale: 1,
              outlineWidthBase: 0,
              outlineWidthScale: 0,
              semanticZoomExponent: 0,
              stateSlotCount: 0,
              noStateScale: new Float32Array([1, 1, 1, 0]),
              stateScale: new Float32Array(0),
            },
            styleRevision: 1,
            viewport: { ...config.viewport },
            camera: {
              mode: '3d',
              projectionType: 'orthographic',
              viewProjection: identity,
              view: identity,
              right: new Float32Array([1, 0, 0]),
            },
          },
        };
      };

      try {
        for (let caseIndex = 0; caseIndex < config.counts.length; caseIndex += 1) {
          const nodeCount = config.counts[caseIndex];
          const resources = createSyntheticResources(nodeCount, caseIndex + 1);
          try {
            for (let warmup = 0; warmup < config.warmups; warmup += 1) {
              await reducer.reduce({
                renderResources: resources.renderResources,
                identityEpoch: 1,
                config: config.reducer,
              });
            }

            const samplesMs = [];
            let stableOutputHash = null;
            let stableCandidateCount = null;
            let metrics = null;
            for (let run = 0; run < config.runs; run += 1) {
              const started = performance.now();
              const reduction = await reducer.reduce({
                renderResources: resources.renderResources,
                identityEpoch: 1,
                snapshotToken: { identityEpoch: 1, requestId: run + 1 },
                config: config.reducer,
              });
              const elapsedMs = performance.now() - started;
              samplesMs.push(elapsedMs);
              metrics = reduction.reductionMetrics;
              const outputHash = hashIds(reduction.canonicalCandidates.ids);
              if (stableOutputHash == null) stableOutputHash = outputHash;
              if (stableCandidateCount == null) stableCandidateCount = reduction.canonicalCandidates.count;
              if (outputHash !== stableOutputHash) throw new Error('Reducer output ID hash changed between runs');
              if (reduction.canonicalCandidates.count !== stableCandidateCount) {
                throw new Error('Reducer candidate count changed between runs');
              }
              if (metrics.scannedCount !== nodeCount) throw new Error('Reducer scanned-count mismatch');
              if (metrics.candidateCount !== reduction.canonicalCandidates.count) {
                throw new Error('Reducer candidate-count metric mismatch');
              }
              if (metrics.candidateCount <= 0 || metrics.candidateCount > reductionPlan.outputCapacity) {
                throw new Error('Reducer output violated the planned bounded capacity');
              }
              if (
                metrics.readbackBytes !== reductionPlan.readbackBytes
                || metrics.readbackBytes > absoluteReadbackCapBytes
              ) {
                throw new Error('Reducer readback violated the planned/absolute byte cap');
              }
            }

            cases.push({
              nodeCount,
              warmups: config.warmups,
              runs: config.runs,
              setupElapsedMs: round(resources.setupElapsedMs),
              inputBufferBytes: resources.inputBufferBytes,
              endToEndReduceLatency: {
                definition: config.warmups > 0
                  ? 'performance.now around await productionReducer.reduce; includes command encoding, submission, compact map/readback, decode, dedupe, and stable sort; excludes synthetic buffer setup and warmed pipeline compilation'
                  : 'performance.now around await productionReducer.reduce; includes command encoding, submission, compact map/readback, decode, dedupe, stable sort, and first-run pipeline compilation; excludes synthetic buffer setup',
                samplesMs: samplesMs.map((value) => round(value)),
                ...summarize(samplesMs),
              },
              output: {
                candidateCount: metrics.candidateCount,
                rawSlotWinnerCount: metrics.rawSlotWinnerCount,
                duplicateMergeCount: metrics.duplicateMergeCount,
                outputIdHash: stableOutputHash,
                outputCapacity: reductionPlan.outputCapacity,
                maxReducedCandidates: metrics.maxReducedCandidates,
              },
              bounds: {
                readbackBytes: metrics.readbackBytes,
                plannedReadbackBytes: reductionPlan.readbackBytes,
                absoluteReadbackCapBytes,
                tileCountPerGrid: metrics.tileCountPerGrid,
                globalReservoirSize: metrics.globalReservoirSize,
                storageBuffersPerPass: metrics.storageBuffersPerPass,
                inFlightLimit: metrics.inFlightLimit,
              },
            });
          } finally {
            resources.activeIdsBuffer.destroy();
            resources.positionsBuffer.destroy();
          }
        }
        const validationError = await device.popErrorScope();
        if (validationError) throw new Error(`WebGPU validation: ${validationError.message}`);
        if (uncapturedErrors.length) throw new Error(uncapturedErrors.join('\n'));
        return {
          supported: true,
          benchmark: 'production WebGpuLabelCandidateReducer steady-state latency',
          adapter: {
            vendor: adapterInfo.vendor ?? null,
            architecture: adapterInfo.architecture ?? null,
            device: adapterInfo.device ?? null,
            description: adapterInfo.description ?? null,
          },
          deviceLimits: {
            maxBufferSize: Number(device.limits.maxBufferSize),
            maxStorageBufferBindingSize: Number(device.limits.maxStorageBufferBindingSize),
            maxComputeWorkgroupsPerDimension: Number(device.limits.maxComputeWorkgroupsPerDimension),
          },
          config,
          reductionPlan: {
            tileSizePx: reductionPlan.tileSizePx,
            tilesX: reductionPlan.tilesX,
            tilesY: reductionPlan.tilesY,
            tileCellCount: reductionPlan.tileCellCount,
            globalReservoirSize: reductionPlan.globalReservoirSize,
            totalSlots: reductionPlan.totalSlots,
            outputCapacity: reductionPlan.outputCapacity,
            readbackBytes: reductionPlan.readbackBytes,
            absoluteReadbackCapBytes,
          },
          cases,
        };
      } finally {
        reducer.destroy();
        device.destroy();
      }
    }, CONFIG);

    test.skip(!report.supported, report.reason ?? 'A real WebGPU adapter is unavailable');
    expect(report.cases).toHaveLength(CONFIG.counts.length);
    for (const entry of report.cases) {
      expect(entry.endToEndReduceLatency.samplesMs).toHaveLength(CONFIG.runs);
      expect(entry.endToEndReduceLatency.p50Ms).toBeGreaterThanOrEqual(0);
      expect(entry.endToEndReduceLatency.p95Ms).toBeGreaterThanOrEqual(
        entry.endToEndReduceLatency.p50Ms,
      );
      expect(entry.output.candidateCount).toBeGreaterThan(0);
      expect(entry.output.candidateCount).toBeLessThanOrEqual(entry.output.outputCapacity);
      expect(entry.bounds.readbackBytes).toBe(entry.bounds.plannedReadbackBytes);
      expect(entry.bounds.readbackBytes).toBeLessThanOrEqual(
        entry.bounds.absoluteReadbackCapBytes,
      );
    }

    console.log(`[webgpu-label-perf] ${JSON.stringify(report)}`);
    await testInfo.attach('webgpu-label-candidate-reducer-performance', {
      body: Buffer.from(`${JSON.stringify(report, null, 2)}\n`),
      contentType: 'application/json',
    });
  });
});
