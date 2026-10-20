import { BufferIdentity } from './BufferIdentity.js';

export class WebGLResourceCache {
  constructor() {
    this.bufferIdentity = new BufferIdentity();
    this.buffers = new Map();
    this.programs = new Map();
  }

  ensureBuffer(gl, key) {
    if (!gl) return null;
    const existing = this.buffers.get(key);
    if (existing?.buffer) return existing.buffer;
    const buffer = gl.createBuffer();
    const entry = existing && typeof existing === 'object' ? existing : {};
    entry.buffer = buffer;
    entry.byteLength = 0;
    entry.version = null;
    entry.topologyVersion = null;
    entry.count = null;
    entry.viewBufferId = null;
    entry.viewByteOffset = null;
    this.buffers.set(key, entry);
    return buffer;
  }

  uploadArrayBuffer(gl, key, typedArray, meta = {}) {
    if (!gl || !typedArray) return null;
    const buffer = this.ensureBuffer(gl, key);
    if (!buffer) return null;

    const byteLength = typedArray.byteLength ?? 0;
    const entry = this.buffers.get(key);
    if (!byteLength) {
      entry.byteLength = 0;
      return buffer;
    }

    const version = meta.version ?? null;
    const topologyVersion = meta.topologyVersion ?? null;
    const count = meta.count ?? null;
    const viewBufferId = meta.trackViewIdentity ? this.bufferIdentity.get(typedArray.buffer) : null;
    const viewByteOffset = meta.trackViewIdentity ? typedArray.byteOffset : null;

    const sameBytes = entry?.byteLength === byteLength;
    const sameVersion = version != null && entry?.version === version;
    const sameTopo = topologyVersion == null || entry?.topologyVersion === topologyVersion;
    const sameCount = count == null || entry?.count === count;
    const sameView = viewBufferId == null
      || (entry?.viewBufferId === viewBufferId && entry?.viewByteOffset === viewByteOffset);

    if (sameBytes && sameVersion && sameTopo && sameCount && sameView) {
      return buffer;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, typedArray, gl.DYNAMIC_DRAW);

    entry.byteLength = byteLength;
    entry.version = version;
    entry.topologyVersion = topologyVersion;
    entry.count = count;
    entry.viewBufferId = viewBufferId;
    entry.viewByteOffset = viewByteOffset;
    this.buffers.set(key, entry);
    return buffer;
  }

  getOrCreateProgram(key, factory) {
    if (this.programs.has(key)) return this.programs.get(key);
    const created = factory();
    this.programs.set(key, created);
    return created;
  }

  destroy(gl) {
    if (!gl) return;
    for (const entry of this.buffers.values()) {
      if (entry?.buffer) gl.deleteBuffer(entry.buffer);
    }
    for (const entry of this.programs.values()) {
      if (entry?.program) gl.deleteProgram(entry.program);
    }
    this.buffers.clear();
    this.programs.clear();
    this.bufferIdentity = new BufferIdentity();
  }
}
