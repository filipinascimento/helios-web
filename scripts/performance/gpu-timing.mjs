// Benchmark-only instrumentation. No query allocation, readback, or timing
// wrapper is included in the library. Results are read after the timed window.
import { summarize } from './core.mjs';

export function weightedGpuTiming(device, layer, frameCapacity) {
  const raw = { accumulation: [], resolve: [] };
  const unavailable = (reason) => ({ async finish() { return { supported: false, reason }; } });
  const summary = () => ({ supported: true, raw,
    metrics: Object.fromEntries(Object.entries(raw).map(([name, values]) => [name, values.length ? summarize(values) : null])) });
  if (device.device) {
    const gpu = device.device;
    if (!gpu.features.has('timestamp-query')) return unavailable('timestamp-query unavailable');
    const capacity = frameCapacity * 4;
    if (capacity > 8192) throw new RangeError('GPU timing supports at most 2048 measured frames');
    const querySet = gpu.createQuerySet({ type: 'timestamp', count: capacity });
    const bufferSize = Math.ceil(capacity * 8 / 256) * 256;
    const resolve = gpu.createBuffer({ size: bufferSize, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    const readback = gpu.createBuffer({ size: bufferSize, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const begin = GPUCommandEncoder.prototype.beginRenderPass;
    const render = layer.renderWeighted;
    let active = false;
    let count = 0;
    const roles = [];
    layer.renderWeighted = function (...args) {
      active = true;
      try { return render.apply(this, args); } finally { active = false; }
    };
    GPUCommandEncoder.prototype.beginRenderPass = function (descriptor) {
      if (!active) return begin.call(this, descriptor);
      if (count + 2 > capacity) throw new Error('GPU timing capacity exceeded');
      roles.push(descriptor.colorAttachments[0].loadOp === 'clear' ? 'accumulation' : 'resolve');
      const result = begin.call(this, { ...descriptor, timestampWrites: { querySet,
        beginningOfPassWriteIndex: count, endOfPassWriteIndex: count + 1 } });
      count += 2;
      return result;
    };
    return { async finish() {
      layer.renderWeighted = render;
      GPUCommandEncoder.prototype.beginRenderPass = begin;
      try {
        if (!count) return { supported: true, raw, metrics: {}, reason: 'No weighted passes' };
        const encoder = gpu.createCommandEncoder();
        encoder.resolveQuerySet(querySet, 0, count, resolve, 0);
        encoder.copyBufferToBuffer(resolve, 0, readback, 0, count * 8);
        gpu.queue.submit([encoder.finish()]);
        await readback.mapAsync(GPUMapMode.READ);
        const values = new BigUint64Array(readback.getMappedRange());
        for (let i = 0; i < count; i += 2) {
          const duration = Number(values[i + 1] - values[i]) / 1e6;
          if (!Number.isFinite(duration) || duration < 0) throw new Error('Invalid GPU timestamp interval');
          raw[roles[i / 2]].push(duration);
        }
        readback.unmap();
        return summary();
      } finally { querySet.destroy(); resolve.destroy(); readback.destroy(); }
    } };
  }
  const gl = device.gl;
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return unavailable('EXT_disjoint_timer_query_webgl2 unavailable');
  const render = layer.render;
  const bind = gl.bindFramebuffer;
  const use = gl.useProgram;
  const draw = gl.drawArrays;
  const queries = [];
  let active = false;
  let current = null;
  const end = () => { if (current) { gl.endQuery(ext.TIME_ELAPSED_EXT); current = null; } };
  const start = (role) => {
    if (queries.length >= frameCapacity * 2) throw new Error('GPU timing capacity exceeded');
    const query = gl.createQuery(); queries.push({ query, role }); current = role; gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
  };
  layer.render = function (...args) { active = true; try { return render.apply(this, args); } finally { end(); active = false; } };
  gl.bindFramebuffer = function (target, framebuffer) {
    if (active && current === 'accumulation' && framebuffer !== layer.weightedFramebuffer) end();
    const result = bind.call(this, target, framebuffer);
    if (active && framebuffer && framebuffer === layer.weightedFramebuffer && !current) start('accumulation');
    return result;
  };
  gl.useProgram = function (program) {
    const result = use.call(this, program);
    if (active && program && [layer.edgeResolveProgram, layer.edgeResolveTonemapProgram, layer.edgeResolveBoostProgram].includes(program)) {
      end(); start('resolve');
    }
    return result;
  };
  gl.drawArrays = function (...args) { const result = draw.apply(this, args); if (current === 'resolve') end(); return result; };
  return { async finish() {
    layer.render = render; gl.bindFramebuffer = bind; gl.useProgram = use; gl.drawArrays = draw;
    try {
      const deadline = performance.now() + 10000;
      while (queries.some(({ query }) => !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE))) {
        if (performance.now() > deadline) throw new Error('GPU timer query did not complete');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) return { supported: false, reason: 'Disjoint GPU clock; results discarded' };
      for (const { query, role } of queries) raw[role].push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
      return summary();
    } finally { for (const { query } of queries) gl.deleteQuery(query); }
  } };
}
