// Browser-only numerical oracle. The reference uses the pre-step-6 dual-target
// equations independently; no reference path is shipped by the renderer.
import { createGraphWebGLSources } from '../../src/rendering/engine/shaders/graphWebGL.js';
import { createGraphWebGPUSources } from '../../src/rendering/engine/shaders/graphWebGPU.js';
import { EDGE_WEIGHTED_RESOLVE_WGSL, createEdgeWeightedResolveTonemapWGSL } from '../../src/rendering/engine/shaders/graphWebGPUBase.js';

const samples = [[], [[1, 0, 0, 0]], [[1, 0.5, 0.25, 0.00001]],
  [[1, 0, 0, 0.125], [0, 0, 1, 0.25]], [[1, 0, 0, 0.75], [0, 0, 1, 0.75]],
  [[0.25, 0.5, 1, 1000], [1, 0, 0, 1], [0, 1, 0, 0.03125]]];
const background = [0.0625, 0.125, 0.25, 0.5];
const quad = new Float32Array([-1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1, 1, 1, 1, 1]);

export async function weightedAlphaOracle(backend) {
  return backend === 'webgpu' ? webgpu() : webgl();
}

async function webgpu() {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error('Native WebGPU adapter required by weighted alpha oracle');
  const device = await adapter.requestDevice();
  const errors = [];
  device.addEventListener('uncapturederror', (event) => errors.push(event.error.message));
  const additive = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
  const composite = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
  const texture = (format) => device.createTexture({ size: [1, 1], format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC });
  const actual = texture('rgba16float'); const reference = texture('rgba16float'); const weight = texture('r16float');
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  const vertexBuffer = device.createBuffer({ size: quad.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(vertexBuffer, 0, quad);
  const fragment = createGraphWebGPUSources().EDGE_WEIGHTED_WGSL.split('@fragment\nfn edgeWeightedFragment')[1];
  const actualFragment = '@fragment\nfn edgeWeightedFragment' + fragment;
  const referenceFragment = `struct ReferenceOutput { @location(0) color: vec4<f32>, @location(1) weight: vec4<f32> };
    @fragment fn edgeWeightedFragment(input: EdgeVertexOutput) -> ReferenceOutput {
      if (input.discardFlag == 1u) { discard; }
      var o: ReferenceOutput;
      o.color = vec4<f32>(input.color.rgb * input.weight, input.weight);
      o.weight = vec4<f32>(input.weight, 0.0, 0.0, 0.0); return o;
    }`;
  const resolveSources = [EDGE_WEIGHTED_RESOLVE_WGSL, createEdgeWeightedResolveTonemapWGSL({ boost: false }), createEdgeWeightedResolveTonemapWGSL({ boost: true })];
  const results = [];
  for (const entries of samples) {
    const values = (entries.length ? entries : [[0, 0, 0, 0]]).map((v) => `vec4<f32>(${v.map((x) => Number(x).toFixed(8)).join(',')})`).join(',');
    const vertex = `struct EdgeVertexOutput { @builtin(position) position: vec4<f32>, @location(0) color: vec4<f32>,
      @location(1) weight: f32, @location(2) @interpolate(flat) discardFlag: u32 };
      @vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> EdgeVertexOutput {
        let p = array<vec2<f32>,3>(vec2<f32>(-1,-1),vec2<f32>(3,-1),vec2<f32>(-1,3));
        let data = array<vec4<f32>,${Math.max(1, entries.length)}>(${values});
        var o: EdgeVertexOutput; o.position=vec4<f32>(p[v],0,1); o.color=vec4<f32>(data[i].rgb,1);
        o.weight=data[i].a; o.discardFlag=0u; return o;
      }`;
    const encoder = device.createCommandEncoder();
    for (const legacy of [false, true]) {
      const module = device.createShaderModule({ code: vertex + (legacy ? referenceFragment : actualFragment) });
      const targets = legacy ? [reference, weight] : [actual];
      const pipeline = device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'edgeWeightedFragment', targets: targets.map((t) => ({ format: t.format, blend: additive })) } });
      const pass = encoder.beginRenderPass({ colorAttachments: targets.map((t) => ({ view: t.createView(),
        clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' })) });
      pass.setPipeline(pipeline); pass.draw(3, entries.length); pass.end();
    }
    const buffers = [];
    const capture = (t, bytes) => {
      const b = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      encoder.copyTextureToBuffer({ texture: t }, { buffer: b, bytesPerRow: 256 }, [1, 1]); buffers.push({ b, bytes });
    };
    capture(actual, 8); capture(reference, 8); capture(weight, 2);
    const outputs = [];
    for (const sampleCount of [1, 4]) for (const code of resolveSources) for (const legacy of [false, true]) {
      // Only the source of the denominator changes; all backend-specific tonemap
      // and premultiplication formulas remain the production shaders' formulas.
      const source = legacy ? code.replace('let weight = accum.a;', 'let weight = textureSample(weightTexture, textureSampler, uvFlipped).r;')
        + '\n@group(0) @binding(2) var weightTexture: texture_2d<f32>;' : code;
      const module = device.createShaderModule({ code: source });
      const pipeline = device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: 16,
        attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32x2' }] }] },
        fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', blend: composite }] }, primitive: { topology: 'triangle-strip' }, multisample: { count: sampleCount } });
      const target = texture('rgba8unorm'); outputs.push(target);
      const multisampled = sampleCount > 1 ? device.createTexture({ size: [1, 1], format: 'rgba8unorm', sampleCount, usage: GPUTextureUsage.RENDER_ATTACHMENT }) : null;
      if (multisampled) outputs.push(multisampled);
      const bindings = [{ binding: 0, resource: sampler }, { binding: 1, resource: (legacy ? reference : actual).createView() }];
      if (legacy) bindings.push({ binding: 2, resource: weight.createView() });
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: (multisampled ?? target).createView(), ...(multisampled ? { resolveTarget: target.createView() } : {}), clearValue: background, loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipeline); pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: bindings }));
      pass.setVertexBuffer(0, vertexBuffer); pass.draw(4); pass.end(); capture(target, 4);
    }
    device.queue.submit([encoder.finish()]);
    const data = await Promise.all(buffers.map(async ({ b, bytes }) => { await b.mapAsync(GPUMapMode.READ);
      const result = Array.from(new Uint8Array(b.getMappedRange()).slice(0, bytes)); b.unmap(); b.destroy(); return result; }));
    results.push({ entries, accumulation: data.slice(0, 3), resolved: data.slice(3) });
    outputs.forEach((t) => t.destroy());
  }
  await device.queue.onSubmittedWorkDone();
  actual.destroy(); reference.destroy(); weight.destroy(); vertexBuffer.destroy(); device.destroy();
  return { results, errors, halfFloat: true };
}

function webgl() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl || !gl.getExtension('EXT_color_buffer_float') || !gl.getExtension('EXT_float_blend')) throw new Error('WebGL float blending required');
  const sources = createGraphWebGLSources();
  const program = (vs, fs) => {
    const compile = (type, code) => { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); const v = compile(gl.VERTEX_SHADER, vs); const f = compile(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p); gl.deleteShader(v); gl.deleteShader(f);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p;
  };
  const target = (count, floating = true) => {
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const textures = Array.from({ length: count }, (_, i) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, floating ? gl.RGBA16F : gl.RGBA8, 1, 1, 0, gl.RGBA, floating ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); return t; });
    gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Oracle FBO incomplete');
    return { fbo, textures };
  };
  const actual = target(1); const reference = target(2); const output = target(1, false);
  const vs = `#version 300 es
    precision highp float;
    uniform vec4 samples[6]; out vec4 v_color; out float v_weight; flat out uint v_discardFlag;
    void main() { vec2 p[3]=vec2[3](vec2(-1,-1),vec2(3,-1),vec2(-1,3)); gl_Position=vec4(p[gl_VertexID],0,1);
      vec4 s=samples[gl_InstanceID]; v_color=vec4(s.rgb,1); v_weight=s.a; v_discardFlag=0u; }`;
  const legacyFragment = `#version 300 es
    precision highp float; in vec4 v_color; in float v_weight; flat in uint v_discardFlag;
    layout(location=0) out vec4 color; layout(location=1) out vec4 weight;
    void main() { if(v_discardFlag != 0u) discard; color=vec4(v_color.rgb*v_weight,v_weight); weight=vec4(v_weight,0,0,0); }`;
  const accumPrograms = [program(vs, sources.EDGE_WEIGHTED_FRAGMENT_SOURCE), program(vs, legacyFragment)];
  const resolveVS = `#version 300 es
    out vec2 v_uv; void main(){vec2 p[3]=vec2[3](vec2(-1,-1),vec2(3,-1),vec2(-1,3));
    gl_Position=vec4(p[gl_VertexID],0,1); v_uv=p[gl_VertexID]*0.5+0.5;}`;
  const resolvePrograms = [sources.EDGE_RESOLVE_FRAGMENT_SOURCE, sources.EDGE_RESOLVE_TONEMAP_FRAGMENT_SOURCE, sources.EDGE_RESOLVE_BOOST_FRAGMENT_SOURCE]
    .flatMap((code) => [program(resolveVS, code), program(resolveVS, code.replace('float weight = accum.a;', 'float weight = texture(u_weightAccum, v_uv).r;')
      .replace('uniform sampler2D u_colorAccum;', 'uniform sampler2D u_colorAccum;\nuniform sampler2D u_weightAccum;'))]);
  gl.viewport(0, 0, 1, 1); gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD);
  const results = [];
  for (const entries of samples) {
    const accumulation = [];
    for (const [i, t] of [actual, reference].entries()) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      t.textures.forEach((_, j) => gl.clearBufferfv(gl.COLOR, j, new Float32Array(4)));
      gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(accumPrograms[i]);
      if (entries.length) gl.uniform4fv(gl.getUniformLocation(accumPrograms[i], 'samples'), entries.flat());
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, entries.length);
      t.textures.forEach((_, j) => { gl.readBuffer(gl.COLOR_ATTACHMENT0 + j); const data = new Float32Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, data); accumulation.push(Array.from(data)); });
    }
    const resolved = [];
    for (const [i, p] of resolvePrograms.entries()) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, output.fbo); gl.clearBufferfv(gl.COLOR, 0, new Float32Array(background));
      gl.useProgram(p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, (i % 2 ? reference : actual).textures[0]);
      gl.uniform1i(gl.getUniformLocation(p, 'u_colorAccum'), 0);
      if (i % 2) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, reference.textures[1]); gl.uniform1i(gl.getUniformLocation(p, 'u_weightAccum'), 1); }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readBuffer(gl.COLOR_ATTACHMENT0); const pixels = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels); resolved.push(Array.from(pixels));
    }
    results.push({ entries, accumulation, resolved });
  }
  const error = gl.getError();
  [...accumPrograms, ...resolvePrograms].forEach((p) => gl.deleteProgram(p));
  [actual, reference, output].forEach((t) => { gl.deleteFramebuffer(t.fbo); t.textures.forEach((texture) => gl.deleteTexture(texture)); });
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return { results, errors: error ? [error] : [], halfFloat: false };
}
