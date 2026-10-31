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
    Object.assign(raw, { mainPass: [], aoPrepass: [], aoCompute: [], aoBlurHorizontal: [], aoBlurVertical: [], aoComposite: [] });
    // A fixed, bounded query set also accommodates label-driven extra renders.
    const capacity = 4096;
    if (frameCapacity > 2048) throw new RangeError('GPU timing supports at most 2048 requested frames');
    const querySet = gpu.createQuerySet({ type: 'timestamp', count: capacity });
    const bufferSize = capacity * 8;
    const resolve = gpu.createBuffer({ size: bufferSize, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    const readback = gpu.createBuffer({ size: bufferSize, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const beginRender = GPUCommandEncoder.prototype.beginRenderPass;
    const beginCompute = GPUCommandEncoder.prototype.beginComputePass;
    const renderWeighted = layer.renderWeighted, beginFrame = device.beginFrame;
    const ao = layer.ambientOcclusion, renderAO = ao?.render;
    let weightedActive = false, aoActive = false, mainActive = false, computeIndex = 0, count = 0;
    const roles = [];
    const timed = (encoder, begin, descriptor, role) => {
      if (!role) return begin.call(encoder, descriptor);
      if (count + 2 > capacity) throw new Error('GPU timing query capacity exceeded; no partial timing result is reported');
      roles.push(role);
      const result = begin.call(encoder, { ...descriptor, timestampWrites: { querySet,
        beginningOfPassWriteIndex: count, endOfPassWriteIndex: count + 1 } });
      count += 2;
      return result;
    };
    layer.renderWeighted = function (...args) {
      weightedActive = true;
      try { return renderWeighted.apply(this, args); } finally { weightedActive = false; }
    };
    device.beginFrame = function (...args) {
      mainActive = true;
      try { return beginFrame.apply(this, args); } finally { mainActive = false; }
    };
    if (ao) ao.render = function (...args) {
      aoActive = true; computeIndex = 0;
      try { return renderAO.apply(this, args); } finally { aoActive = false; }
    };
    GPUCommandEncoder.prototype.beginRenderPass = function (descriptor) {
      const role = weightedActive ? (descriptor.colorAttachments[0].loadOp === 'clear' ? 'accumulation' : 'resolve')
        : aoActive ? (descriptor.depthStencilAttachment?.depthLoadOp === 'clear' ? 'aoPrepass' : 'aoComposite')
          : mainActive ? 'mainPass' : null;
      return timed(this, beginRender, descriptor, role);
    };
    GPUCommandEncoder.prototype.beginComputePass = function (descriptor = {}) {
      const role = aoActive ? ['aoCompute', 'aoBlurHorizontal', 'aoBlurVertical'][computeIndex++] : null;
      return timed(this, beginCompute, descriptor, role);
    };
    return { async finish() {
      layer.renderWeighted = renderWeighted; device.beginFrame = beginFrame;
      if (ao) ao.render = renderAO;
      GPUCommandEncoder.prototype.beginRenderPass = beginRender;
      GPUCommandEncoder.prototype.beginComputePass = beginCompute;
      try {
        if (!count) return { supported: true, raw, metrics: {}, reason: 'No measured GPU passes' };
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
  const drawInstanced = gl.drawArraysInstanced, bindVertexArray = gl.bindVertexArray;
  raw.nodes = [];
  let boundVertexArray = null;
  const queries = [];
  let active = false;
  let current = null;
  const end = () => { if (current) { gl.endQuery(ext.TIME_ELAPSED_EXT); current = null; } };
  const start = (role) => {
    if (queries.length >= frameCapacity * 4) throw new Error('GPU timing capacity exceeded');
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
  gl.bindVertexArray = function (vao) { boundVertexArray = vao; return bindVertexArray.call(this, vao); };
  gl.drawArraysInstanced = function (...args) {
    const measureNode = active && !current && boundVertexArray === layer.nodeVao;
    if (measureNode) start('nodes');
    try { return drawInstanced.apply(this, args); } finally { if (measureNode) end(); }
  };
  gl.drawArrays = function (...args) { const result = draw.apply(this, args); if (current === 'resolve') end(); return result; };
  return { async finish() {
    layer.render = render; gl.bindFramebuffer = bind; gl.useProgram = use; gl.drawArrays = draw;
    gl.drawArraysInstanced = drawInstanced; gl.bindVertexArray = bindVertexArray;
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
