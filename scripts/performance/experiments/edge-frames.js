// Benchmark-only prototype. Copied into an isolated candidate snapshot, never
// imported by the production entry point. Geometry remains entirely on the GPU.
function bodyRange(code, name) {
  const start = code.indexOf(`fn ${name}(`);
  if (start < 0) throw new Error(`Missing ${name}`);
  const open = code.indexOf('{', start); let depth = 1, end = open + 1;
  while (depth && end < code.length) { if (code[end] === '{') depth++; if (code[end] === '}') depth--; end++; }
  if (depth) throw new Error(`Unclosed ${name}`);
  return { start: open + 1, end: end - 1, text: code.slice(open + 1, end - 1) };
}

export function edgeFrameShaders(code) {
  const quad = bodyRange(code, 'edgeQuadVertex');
  const visual = quad.text.indexOf('  var colorStart =');
  if (visual < 0) throw new Error('Missing edge visual boundary');
  const prefix = quad.text.slice(0, visual).replaceAll('input.instance', 'slot');
  const hasRadius = prefix.includes('let startRadius =');
  const declaration = 'struct ExperimentFrames { data: array<vec4<f32>> };\n';
  const compute = code + '\n' + declaration + `
@group(1) @binding(0) var<storage, read_write> experimentFrames: ExperimentFrames;
@compute @workgroup_size(64)
fn prepareEdgeFrames(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(num_workgroups) groups: vec3<u32>) {
  let slot = gid.x + gid.y * groups.x * 64u;
  if (slot >= arrayLength(&experimentFrames.data) / 3u) { return; }
${prefix}
  experimentFrames.data[slot * 3u] = vec4<f32>(startPos, ${hasRadius ? 'startRadius' : '0.0'});
  experimentFrames.data[slot * 3u + 1u] = vec4<f32>(endPos, ${hasRadius ? 'endRadius' : '0.0'});
  experimentFrames.data[slot * 3u + 2u] = vec4<f32>(dir, semanticScale);
}`;
  let draw = code;
  for (const name of ['edgeVertex', 'edgeQuadVertex']) {
    const r = bodyRange(draw, name), b = r.text;
    const positions = b.indexOf('  let sourceBase =');
    let state = b.indexOf('  var state =');
    if (state < 0) state = b.indexOf('  let forceMaxAlpha =');
    const geometry = b.indexOf('\n  var endpointSize =') >= 0 ? b.indexOf('\n  var endpointSize =') : b.indexOf('\n  let dirRaw =');
    const end = name === 'edgeQuadVertex' ? b.indexOf('  var colorStart =') : b.indexOf('  var position =');
    // Fast line shaders have no trim setup; their position boundary is also the
    // geometry boundary. Cached endpoints remain the original endpoints there.
    const from = geometry >= 0 && geometry < end ? geometry : end;
    if (positions < 0 || state < positions || end < state) throw new Error(`Unsupported ${name} shape`);
    const slot = name === 'edgeQuadVertex' ? 'input.instance' : 'edgeSlot';
    const reads = `\n  let cachedStart = experimentFrames.data[${slot} * 3u];
  let cachedEnd = experimentFrames.data[${slot} * 3u + 1u];
  let cachedDirection = experimentFrames.data[${slot} * 3u + 2u];
  var startPos = cachedStart.xyz;
  var endPos = cachedEnd.xyz;
  let startRadius = cachedStart.w;
  let endRadius = cachedEnd.w;
  let dir = cachedDirection.xyz;
  let semanticScale = cachedDirection.w;\n`;
    draw = draw.slice(0, r.start) + b.slice(0, positions) + b.slice(state, from) + reads + b.slice(end) + draw.slice(r.end);
  }
  return { compute, draw: declaration + '@group(1) @binding(0) var<storage, read> experimentFrames: ExperimentFrames;\n' + draw };
}

export class EdgeFrameCache {
  constructor(device) {
    this.device = device; this.pipelines = new Map(); this.capacity = 0; this.bytes = 0;
    this.readLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }] });
    this.writeLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }] });
  }
  register(layer, indices, variant, code) {
    const key = layer.getEdgeVariantKey(indices, variant), shader = edgeFrameShaders(code);
    if (!this.pipelines.has(key)) {
      const info = layer.resolveEdgeBindings(indices, variant);
      const storageCount = info.specs.filter(x => x.type !== 'uniform').length + 1;
      if (storageCount > this.device.limits.maxStorageBuffersPerShaderStage) throw new Error(`Edge-frame experiment needs ${storageCount} storage bindings; device has ${this.device.limits.maxStorageBuffersPerShaderStage}`);
      const module = this.device.createShaderModule({ label: 'experiment:edge-frames', code: shader.compute });
      this.pipelines.set(key, this.device.createComputePipeline({ layout: this.device.createPipelineLayout({ bindGroupLayouts: [info.layout, this.writeLayout] }), compute: { module, entryPoint: 'prepareEdgeFrames' } }));
    }
    return shader.draw;
  }
  prepare(layer, indices, variant, count) {
    const bytes = count * 48;
    if (bytes > this.device.limits.maxStorageBufferBindingSize) throw new Error('Edge-frame experiment exceeds storage binding limit');
    if (this.capacity < bytes) {
      this.buffer?.destroy(); this.buffer = this.device.createBuffer({ label: 'experiment:edge-frame-storage', size: bytes, usage: GPUBufferUsage.STORAGE }); this.capacity = bytes; this.bytes = 0;
    }
    if (this.bytes !== bytes) {
      this.bytes = bytes;
      const entries = [{ binding: 0, resource: { buffer: this.buffer, size: bytes } }];
      this.readGroup = this.device.createBindGroup({ layout: this.readLayout, entries });
      this.writeGroup = this.device.createBindGroup({ layout: this.writeLayout, entries });
    }
    const encoder = this.device.createCommandEncoder({ label: 'experiment:edge-frames' });
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipelines.get(layer.getEdgeVariantKey(indices, variant)));
    pass.setBindGroup(0, layer.edgeBindGroup); pass.setBindGroup(1, this.writeGroup);
    const groups = Math.ceil(count / 64), x = Math.min(groups, this.device.limits.maxComputeWorkgroupsPerDimension);
    pass.dispatchWorkgroups(x, Math.ceil(groups / x)); pass.end();
    this.device.queue.submit([encoder.finish()]);
  }
  destroy() { this.buffer?.destroy(); this.pipelines.clear(); }
}
