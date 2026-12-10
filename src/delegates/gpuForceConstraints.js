// Each held node contributes one 16-byte record to a separate scatter pass.
// Logical IDs remain integers even when a graph has more than 2^24 slots.
// The regular force, recenter and output shaders never bind this data.
function samePair(left, right, a, b) {
  return (left === a && right === b) || (left === b && right === a);
}

function finiteCoordinate(value) {
  return Number.isFinite(value) && Number.isFinite(Math.fround(value));
}

export class ForceConstraintRows {
  update(pins, changedIds) {
    // Maps supplied by an iframe or another realm have a different prototype.
    if (!Number.isSafeInteger(pins?.size) || typeof pins.get !== 'function' || typeof pins.keys !== 'function' ||
        typeof pins.has !== 'function') throw new TypeError('Node constraints must be a Map');
    const sameMembership = pins === this.pins && this.slots.size === pins.size;
    let ids = sameMembership && changedIds != null ? Array.from(changedIds) : null;
    if (ids && !ids.every(id => this.slots.has(id) && pins.has(id))) ids = null;
    // Keep only the public targets and the ID-to-row index. Upload staging is
    // short-lived; a pointer move packages only the changed rows.
    const slots = ids ? this.slots : new Map();
    const upload = this.pack(pins, slots, ids);
    this.pins = pins;
    this.slots = slots;
    this.count = pins.size;
    this.version = (this.version ?? 0) + 1;
    return upload;
  }

  pack(pins = this.pins, slots = this.slots, ids = null) {
    const data = new Uint32Array((ids?.length ?? pins.size) * 4);
    const xyz = new Float32Array(data.buffer);
    const spans = [];
    let first = pins.size, end = 0;
    let i = 0;
    for (const id of ids ?? pins.keys()) {
      const v = pins.get(id);
      if (!Number.isSafeInteger(id) || id < 0 || id >= 0xffffffff || v?.length !== 3 ||
          !finiteCoordinate(v[0]) || !finiteCoordinate(v[1]) || !finiteCoordinate(v[2])) {
        throw new TypeError('A constraint requires a node ID and three finite float coordinates');
      }
      data[4 * i] = id;
      xyz.set(v, 4 * i + 1);
      if (ids) {
        const dest = slots.get(id);
        first = Math.min(first, dest);
        end = Math.max(end, dest + 1);
        const last = spans[spans.length - 1];
        if (last && last.dest + last.count === dest) last.count++;
        else spans.push({ source: i, dest, count: 1 });
      } else slots.set(id, i);
      i++;
    }
    if (!ids) spans.push({ source: 0, dest: 0, count: pins.size });
    return { data, spans, full: !ids, first: ids ? first : 0, end: ids ? end : pins.size };
  }
}

const scatterShader = `
struct Pin { id: u32, x: f32, y: f32, z: f32 }
struct Transform { center: vec3<f32>, inverseScale: f32, first: u32, end: u32 }
@group(0) @binding(0) var<storage,read> pins: array<Pin>;
@group(0) @binding(1) var<storage,read_write> positionA: array<f32>;
@group(0) @binding(2) var<storage,read_write> positionB: array<f32>;
@group(0) @binding(3) var<storage,read_write> velocityA: array<f32>;
@group(0) @binding(4) var<storage,read_write> velocityB: array<f32>;
@group(0) @binding(5) var<storage,read_write> outputPositions: array<f32>;
@group(0) @binding(6) var<uniform> transform: Transform;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(num_workgroups) grid: vec3<u32>) {
  let row = transform.first + gid.x + gid.y * grid.x * 64u;
  if (row >= transform.end) { return; }
  let pin = pins[row];
  if (pin.id >= arrayLength(&outputPositions) / 3u) { return; }
  let display = vec3<f32>(pin.x, pin.y, pin.z);
  let sim = transform.center + (display - transform.center) * transform.inverseScale;
  for (var axis = 0u; axis < 3u; axis++) {
    let i = pin.id * 3u + axis;
    positionA[i] = sim[axis];
    positionB[i] = sim[axis];
    velocityA[i] = 0.0;
    velocityB[i] = 0.0;
    outputPositions[i] = display[axis];
  }
}`;

export class WebGPUForceConstraints {
  constructor(device) {
    this.device = device;
    this.pipeline = device.createComputePipeline({
      label: 'layout:gpu-force:pin', layout: 'auto',
      compute: { module: device.createShaderModule({ code: scatterShader }), entryPoint: 'main' },
    });
    this.transform = new Float32Array(8);
    this.transform.fill(NaN);
    this.span = new Uint32Array(this.transform.buffer, 16, 2);
  }

  upload(rows, update) {
    this.count = rows.count;
    if (!this.count) {
      this.buffer?.destroy();
      this.buffer = null;
      this.rows = null;
      this.bound = null;
      this.group = null;
      this.uniform?.destroy();
      this.uniform = null;
      this.transform.fill(NaN);
      return;
    }
    if (this.version === rows.version && this.rows === rows) return;
    if (!this.buffer || this.buffer.size < this.count * 16) {
      this.buffer?.destroy();
      this.buffer = this.device.createBuffer({ label: 'layout:gpu-force:pins', size: this.count * 16,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      if (!update?.full) update = null;
    }
    this.uniform ??= this.device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const { data, spans } = update ?? rows.pack();
    for (const { source, dest, count } of spans) {
      this.device.queue.writeBuffer(this.buffer, dest * 16, data.buffer, source * 16, count * 16);
    }
    this.rows = rows;
    this.version = rows.version;
  }

  draw(backend, center, scale, encoder, update) {
    if (!this.count) return;
    if (!backend.outputPositionBuffer || !backend.positionBuffer || !backend.scratchPositionBuffer ||
        !backend.velocityBuffer || !backend.scratchVelocityBuffer) {
      throw new Error('WebGPU node constraints require initialized position and velocity buffers');
    }
    const inv = Math.fround(1 / scale);
    const changedTransform = this.transform[3] !== inv || center.some((v, i) => this.transform[i] !== Math.fround(v));
    const first = changedTransform ? 0 : (update?.first ?? 0);
    const end = changedTransform ? this.count : (update?.end ?? this.count);
    if (end <= first) return;
    if (changedTransform || this.span[0] !== first || this.span[1] !== end) {
      this.transform.set(center);
      this.transform[3] = inv;
      this.span[0] = first;
      this.span[1] = end;
      this.device.queue.writeBuffer(this.uniform, 0, this.transform);
    }
    const previous = this.bound;
    // Both ping-pong buffers receive identical values. A swap can reuse the bindings.
    if (!previous || previous[0] !== this.buffer || this.boundCount !== this.count ||
        previous[5] !== backend.outputPositionBuffer ||
        !samePair(previous[1], previous[2], backend.positionBuffer, backend.scratchPositionBuffer) ||
        !samePair(previous[3], previous[4], backend.velocityBuffer, backend.scratchVelocityBuffer)) {
      this.bound = [this.buffer, backend.positionBuffer, backend.scratchPositionBuffer, backend.velocityBuffer,
        backend.scratchVelocityBuffer, backend.outputPositionBuffer, this.uniform];
      this.boundCount = this.count;
      this.group = this.device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: this.bound.map((buffer, binding) => ({
          binding, resource: binding === 0 ? { buffer, size: this.count * 16 } : { buffer },
        })),
      });
    }
    const command = encoder ?? this.device.createCommandEncoder();
    const pass = command.beginComputePass({ label: 'layout:gpu-force:pin' });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    const groups = Math.ceil((end - first) / 64);
    const x = Math.min(groups, this.device.limits.maxComputeWorkgroupsPerDimension);
    pass.dispatchWorkgroups(x, Math.ceil(groups / x));
    pass.end();
    if (!encoder) this.device.queue.submit([command.finish()]);
  }

  dispose() {
    this.buffer?.destroy();
    this.uniform?.destroy();
  }
}

const scatterVertex = `#version 300 es
layout(location=0) in uint nodeId;
layout(location=1) in vec3 position;
uniform uvec2 extent;
uniform vec3 center;
uniform float inverseScale;
out vec3 simulation;
out vec3 displayed;
void main() {
  vec2 pixel = vec2(nodeId % extent.x, nodeId / extent.x) + 0.5;
  gl_Position = vec4(2.0 * pixel / vec2(extent) - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  simulation = center + (position - center) * inverseScale;
  displayed = position;
}`;
const scatterFragment = `#version 300 es
precision highp float;
in vec3 simulation;
in vec3 displayed;
layout(location=0) out vec4 p;
layout(location=1) out vec4 v;
layout(location=2) out vec4 o;
void main() { p=vec4(simulation,1.0); v=vec4(0.0); o=vec4(displayed,1.0); }`;

export class WebGLForceConstraints {
  constructor(gl, compile) {
    this.gl = gl;
    this.program = compile(gl, scatterVertex, scatterFragment);
    this.extent = gl.getUniformLocation(this.program, 'extent');
    this.center = gl.getUniformLocation(this.program, 'center');
    this.scale = gl.getUniformLocation(this.program, 'inverseScale');
    this.vao = null;
  }

  upload(rows, update) {
    const gl = this.gl;
    this.count = rows.count;
    if (!this.count) {
      if (this.buffer) gl.deleteBuffer(this.buffer);
      this.buffer = null;
      // The VAO retains buffer bindings even after deleteBuffer.
      gl.deleteVertexArray(this.vao);
      this.vao = null;
      this.rows = null;
      this.previousCenter = null;
      this._clearFramebuffers();
      return;
    }
    if (this.version === rows.version && this.rows === rows) return;
    const previous = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
    const vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
    try {
      if (!this.buffer) {
        this.buffer = gl.createBuffer();
        this.vao = gl.createVertexArray();
        if (!this.buffer || !this.vao) throw new Error('Unable to allocate WebGL2 node constraint storage');
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 16, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 16, 4);
        if (!update?.full) update = null;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      const { data, spans, full } = update ?? rows.pack();
      if (full) gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      else for (const { source, dest, count } of spans) {
        gl.bufferSubData(gl.ARRAY_BUFFER, dest * 16, data, source * 4, count * 4);
      }
      this.rows = rows;
      this.version = rows.version;
    } finally {
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, previous);
    }
  }

  _clearFramebuffers() {
    for (const entry of this.targets ?? []) this.gl.deleteFramebuffer(entry.framebuffer);
    this.targets = null;
  }

  // Cache attachments across steps. Both ping-pong pairs and the shared output
  // can change when the topology grows, independently of the target positions.
  _framebuffer(backend, index) {
    const gl = this.gl;
    const position = backend.positionTextures[index];
    const velocity = backend.velocityTextures[index];
    const output = backend.outputPositionTexture;
    if (!position || !velocity || !output) {
      throw new Error('WebGL2 node constraints require initialized position and velocity textures');
    }
    this.targets ??= [];
    let target = this.targets[index];
    if (target && target.position === position && target.velocity === velocity && target.output === output) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      return;
    }
    const framebuffer = target?.framebuffer ?? gl.createFramebuffer();
    if (!framebuffer) throw new Error('Unable to create WebGL2 node constraint framebuffer');
    this.targets[index] = { framebuffer, position, velocity, output };
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, position, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, velocity, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, output, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      this._clearFramebuffers();
      throw new Error('WebGL2 node constraint framebuffer is incomplete');
    }
  }

  draw(backend, center, scale, update, withinLayoutStep = false) {
    if (!this.count) return;
    const gl = this.gl;
    const sameTransform = this.previousScale === scale && this.previousCenter?.every((v, i) => v === center[i]);
    const first = sameTransform ? (update?.first ?? 0) : 0;
    const end = sameTransform ? (update?.end ?? this.count) : this.count;
    if (end <= first) return;
    // A step already owns the context and restores it after this final pass.
    // Standalone edits may run between renders and must restore caller state.
    const state = withinLayoutStep ? null : backend._saveState();
    const scissor = !withinLayoutStep && gl.isEnabled(gl.SCISSOR_TEST);
    const colorMask = !withinLayoutStep && gl.getParameter(gl.COLOR_WRITEMASK);
    try {
      if (state) {
        gl.disable(gl.SCISSOR_TEST);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.colorMask(true, true, true, true);
      }
      gl.useProgram(this.program);
      gl.bindVertexArray(this.vao);
      const { width, height } = backend.nodeLayout;
      gl.viewport(0, 0, width, height);
      if (width !== this.width || height !== this.height) {
        this.width = width;
        this.height = height;
        gl.uniform2ui(this.extent, width, height);
      }
      if (!sameTransform) {
        this.previousScale = scale;
        this.previousCenter = Array.from(center);
        gl.uniform3fv(this.center, center);
        gl.uniform1f(this.scale, 1 / scale);
      }
      for (let i = 0; i < 2; i++) {
        this._framebuffer(backend, i);
        gl.drawArrays(gl.POINTS, first, end - first);
      }
    } finally {
      if (state) {
        if (scissor) gl.enable(gl.SCISSOR_TEST);
        gl.colorMask(...colorMask);
        backend._restoreState(state);
      }
    }
  }

  dispose() {
    const gl = this.gl;
    this._clearFramebuffers();
    if (this.buffer) gl.deleteBuffer(this.buffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }
}
