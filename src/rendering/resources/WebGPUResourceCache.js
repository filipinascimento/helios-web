import { attributeUploadRanges } from './AttributeUploadRanges.js';
import { BufferIdentity } from './BufferIdentity.js';

export class WebGPUResourceCache {
  constructor() {
    this.bufferIdentity = new BufferIdentity();
    this.buffers = new Map();
    this.shaderModules = new Map();
    this.pipelines = new Map();
  }

  ensureBuffer(device, key, requiredBytes, usage, label = 'buffer') {
    if (!device) return null;
    const aligned = Math.max(256, Math.ceil((requiredBytes ?? 0) / 256) * 256);
    const existing = this.buffers.get(key);
    if (existing?.buffer && existing.size >= aligned && existing.usage === usage) {
      return existing;
    }
    existing?.buffer?.destroy?.();
    const buffer = device.createBuffer({ size: aligned, usage, label: `${label}:${key}` });
    const entry = {
      buffer,
      size: aligned,
      usage,
      byteLength: 0,
      version: null,
      topologyVersion: null,
      count: null,
      viewBufferId: null,
      viewByteOffset: null,
    };
    this.buffers.set(key, entry);
    return entry;
  }

  uploadBuffer(device, queue, key, typedArray, meta = {}, usage) {
    if (!device || !queue || !typedArray) return null;
    const byteLength = typedArray.byteLength ?? 0;
    const entry = this.ensureBuffer(device, key, byteLength, usage, meta.label ?? 'storage');
    if (!entry) return null;
    if (!byteLength) {
      entry.byteLength = 0;
      return entry.buffer;
    }

    const version = meta.version ?? null;
    const topologyVersion = meta.topologyVersion ?? null;
    const count = meta.count ?? null;
    const viewBufferId = meta.trackViewIdentity ? this.bufferIdentity.get(typedArray.buffer) : null;
    const viewByteOffset = meta.trackViewIdentity ? typedArray.byteOffset : null;

    const sameBytes = entry.byteLength === byteLength;
    const sameVersion = version != null && entry.version === version;
    const sameTopo = topologyVersion == null || entry.topologyVersion === topologyVersion;
    const sameCount = count == null || entry.count === count;
    const sameView = viewBufferId == null
      || (entry.viewBufferId === viewBufferId && entry.viewByteOffset === viewByteOffset);

    if (sameBytes && sameVersion && sameTopo && sameCount && sameView) {
      return entry.buffer;
    }

    const ranges = sameBytes && sameTopo && sameCount && sameView && entry.byteLength > 0
      ? attributeUploadRanges(meta.attributeChange, entry.version, version, meta.components ?? 1, typedArray.length)
      : null;
    if (ranges) {
      const bytes = typedArray.BYTES_PER_ELEMENT;
      if (ranges.every(({ start, count }) => (start * bytes) % 4 === 0 && (count * bytes) % 4 === 0)) {
        for (const { start, count } of ranges) queue.writeBuffer(entry.buffer, start * bytes, typedArray.subarray(start, start + count));
        Object.assign(entry, { byteLength, version, topologyVersion, count, viewBufferId, viewByteOffset });
        return entry.buffer;
      }
    }

    const dirtyRange = meta.dirtyRange ?? null;
    if (
      dirtyRange
      && sameBytes
      && sameTopo
      && sameCount
      && sameView
      && entry.byteLength > 0
      && Number.isFinite(Number(dirtyRange.start))
      && Number.isFinite(Number(dirtyRange.count))
      && Number(dirtyRange.count) > 0
    ) {
      const elementSize = typedArray.BYTES_PER_ELEMENT || 1;
      const start = Math.max(0, Math.floor(Number(dirtyRange.start)));
      const count = Math.max(0, Math.floor(Number(dirtyRange.count)));
      const end = Math.min(typedArray.length ?? 0, start + count);
      if (end > start) {
        queue.writeBuffer(entry.buffer, start * elementSize, typedArray.subarray(start, end));
        entry.byteLength = byteLength;
        entry.version = version;
        entry.topologyVersion = topologyVersion;
        entry.count = meta.count ?? entry.count;
        entry.viewBufferId = viewBufferId;
        entry.viewByteOffset = viewByteOffset;
        this.buffers.set(key, entry);
        return entry.buffer;
      }
    }

    queue.writeBuffer(entry.buffer, 0, typedArray);
    entry.byteLength = byteLength;
    entry.version = version;
    entry.topologyVersion = topologyVersion;
    entry.count = count;
    entry.viewBufferId = viewBufferId;
    entry.viewByteOffset = viewByteOffset;
    this.buffers.set(key, entry);
    return entry.buffer;
  }

  getOrCreateShaderModule(device, key, code) {
    if (this.shaderModules.has(key)) return this.shaderModules.get(key);
    const module = device.createShaderModule({ code });
    this.shaderModules.set(key, module);
    return module;
  }

  getOrCreatePipeline(key, factory) {
    if (this.pipelines.has(key)) return this.pipelines.get(key);
    const pipeline = factory();
    this.pipelines.set(key, pipeline);
    return pipeline;
  }

  destroy() {
    for (const entry of this.buffers.values()) {
      entry?.buffer?.destroy?.();
    }
    this.buffers.clear();
    this.shaderModules.clear();
    this.pipelines.clear();
    this.bufferIdentity = new BufferIdentity();
  }
}
