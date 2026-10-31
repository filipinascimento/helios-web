import { test, expect } from '@playwright/test';
import { AttributeType } from 'helios-network';

test('batched picking preserves exact IDs, depths, filters, modes and overlapping requests @webgpu', async ({ page }, testInfo) => {
  await page.goto('/tests/fixtures/standalone-pick.html?renderer=webgpu');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const result = await page.evaluate(async (uintType) => {
    const h = window.__helios, device = h.renderer.device, gpu = device.device;
    const errors = [];
    gpu.addEventListener('uncapturederror', (event) => errors.push(event.error.message));
    h.stopLayout(); h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
    h.scheduler.stop();
    h.network.defineNodeAttribute('pick_value', uintType, 1);
    h.network.withBufferAccess(() => h.network.getNodeAttributeBuffer('pick_value').view.set([33554433, 4000000000]));
    h.network.bumpNodeAttributeVersion('pick_value');
    const tracker = h.attributeTracker;
    const depth = (p, i) => p[i] / 255 / 16777216 + p[i + 1] / 255 / 65536 + p[i + 2] / 255 / 256 + p[i + 3] / 255;
    const phases = [];
    const check = async (name) => {
      await h.renderAttributeTracking();
      const targets = tracker.lastTargets;
      const snapshots = {};
      for (const key of ['node', 'edge']) for (const isDepth of [false, true]) {
        const target = isDepth ? tracker.webgpu.depthTargets[key] : targets[key];
        if (target?.texture) snapshots[key + (isDepth ? 'Depth' : '')] = await device.readPixels(target, { width: target.width, height: target.height });
      }
      const { width, height } = targets.node;
      const points = [[0, 0], [width - 1, height - 1], [Math.floor(width / 2), Math.floor(height / 2)]];
      for (const key of ['node', 'edge']) {
        const bytes = snapshots[key], seen = new Set();
        const values = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        for (let i = 0; i < bytes.length; i += 4) {
          const value = values.getUint32(i, true);
          if (value && !seen.has(value)) { seen.add(value); points.push([(i / 4) % width, Math.floor(i / 4 / width)]); }
        }
      }
      const factor = (tracker.size.devicePixelRatio ?? 1) * tracker.options.resolutionScale;
      const expected = points.map(([x, y]) => {
        const offset = (y * width + x) * 4, sample = {};
        for (const key of ['node', 'edge']) {
          const bytes = snapshots[key];
          const value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
          sample[key] = value === 0 ? -1 : value - 1;
          sample[key + 'Depth'] = tracker.options.trackDepth ? depth(snapshots[key + 'Depth'], offset) : null;
        }
        return sample;
      });
      const actual = await Promise.all(Array.from({ length: 3 }, () => points).flat().map(([x, y]) => tracker.pick((x + 0.1) / factor, (y + 0.1) / factor)));
      phases.push({ name, expected, actual, width, height });
    };
    await check('2d-indices');
    h.enableAttributeTracking('pick_value', '$index', { resolutionScale: 1, trackDepth: true, autoUpdate: false });
    await check('uint-above-float-precision');
    h.setGraphFilter({ nodeQuery: 'pick_value < 100000000', scope: 'render' });
    await check('filtered');
    h.clearGraphFilter();
    h.setCameraPose({ mode: '3d', target: [0, 0, 0], distance: 500 }, { source: 'test', applyState: false });
    await check('3d-restored');
    const size = { width: 360, height: 260, devicePixelRatio: 2 };
    h.renderer.resize(size); tracker.resize(size);
    h.enableAttributeTracking('$index', '$index', { resolutionScale: 0.5, trackDepth: true, autoUpdate: false });
    await check('resized-dpr');
    await h.renderAttributeTracking();
    let allocations = 0, groups = 0, maps = 0, submits = 0;
    const createBuffer = gpu.createBuffer, createBindGroup = gpu.createBindGroup;
    const mapAsync = GPUBuffer.prototype.mapAsync, submit = gpu.queue.submit;
    gpu.createBuffer = function (...args) { allocations++; return createBuffer.apply(this, args); };
    gpu.createBindGroup = function (...args) { groups++; return createBindGroup.apply(this, args); };
    GPUBuffer.prototype.mapAsync = function (...args) { maps++; return mapAsync.apply(this, args); };
    gpu.queue.submit = function (...args) { submits++; return submit.apply(this, args); };
    try {
      for (let i = 0; i < 8; i++) { await h.renderAttributeTracking(); await tracker.pick(0, 0); }
    } finally {
      gpu.createBuffer = createBuffer; gpu.createBindGroup = createBindGroup;
      GPUBuffer.prototype.mapAsync = mapAsync; gpu.queue.submit = submit;
    }
    await gpu.queue.onSubmittedWorkDone();
    return { phases, counts: { allocations, groups, maps, submits }, errors };
  }, AttributeType.UnsignedInteger);
  for (const phase of result.phases) {
    expect(phase.actual).toEqual([...phase.expected, ...phase.expected, ...phase.expected]);
  }
  const integerPhase = result.phases.find((p) => p.name === 'uint-above-float-precision');
  expect(integerPhase.actual.map((p) => p.node)).toEqual(expect.arrayContaining([33554433, 4000000000]));
  const filtered = result.phases.find((p) => p.name === 'filtered');
  expect(filtered.actual.every((p) => p.node === -1 || p.node === 33554433)).toBe(true);
  if (process.env.HELIOS_PICKING_BASELINE !== '1') {
    expect(result.counts).toEqual({ allocations: 0, groups: 0, maps: 8, submits: 16 });
  }
  expect(result.errors).toEqual([]);
  await testInfo.attach('picking-oracle', { body: JSON.stringify(result), contentType: 'application/json' });
});

test('overlapping DOM clicks each emit the correct node result @webgpu', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/tests/fixtures/standalone-pick.html?renderer=webgpu');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const result = await page.evaluate(async () => {
    const h = window.__helios, device = h.renderer.device;
    h.stopLayout(); h.cameraControls({ autoFit: false, orbit: false, followTarget: false }); h.scheduler.stop();
    h.disableEdgePicking();
    h.enableNodePicking({ hoverEnabled: false, clickRequiresStationary: false, trackDepth: true, resolutionScale: 1 });
    await h._ensureIndexPickingTargets();
    const tracker = h.indexPickingTracker, target = tracker.lastTargets.node;
    const pixels = await device.readPixels(target, { width: target.width, height: target.height });
    const values = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength), points = new Map();
    const factor = (tracker.size.devicePixelRatio ?? 1) * tracker.options.resolutionScale;
    const canvas = h._getInteractionCanvas(), rect = canvas.getBoundingClientRect();
    for (let i = 0; i < pixels.length; i += 4) {
      const value = values.getUint32(i, true);
      if (value && !points.has(value - 1)) points.set(value - 1, {
        clientX: rect.left + ((i / 4) % target.width + 0.1) / factor,
        clientY: rect.top + (Math.floor(i / 4 / target.width) + 0.1) / factor,
      });
    }
    if (points.size !== 2) throw new Error(`Expected both nodes in click oracle, got ${points.size}`);
    const clicks = [];
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Only ${clicks.length}/12 click results completed`)), 5000);
      const off = h.on('node:click', (event) => {
        clicks.push(event.detail.index);
        if (clicks.length === 12) { clearTimeout(timer); off(); resolve(); }
      });
      for (let i = 0; i < 6; i++) for (const point of points.values()) {
        canvas.dispatchEvent(new MouseEvent('click', { ...point, button: 0, bubbles: true }));
      }
    });
    return clicks.sort();
  });
  expect(result).toEqual([...Array(6).fill(0), ...Array(6).fill(1)]);
  expect(errors).toEqual([]);
});
