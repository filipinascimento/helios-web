// Four small retained buffers cover overlapping pointer reads. An in-flight
// buffer is never reused; excess concurrent requests own transient buffers so
// their texture snapshots are copied immediately, without dropping clicks.
export class WebGPUReadbackPool {
  constructor(device) {
    this.device = device;
    this.free = [];
    this.live = new Set();
    this.destroyed = false;
    device.lost?.then?.(() => this.destroy());
  }

  destroyBuffer(entry) {
    if (!this.live.delete(entry)) return;
    entry.buffer.destroy();
  }

  destroy() {
    this.destroyed = true;
    for (const entry of this.live) this.destroyBuffer(entry);
    this.free.length = 0;
  }

  async read(requests) {
    if (this.destroyed) throw new Error('WebGPU readback pool is disposed');
    if (!requests.length) return [];
    let size = 0;
    const regions = requests.map(({ texture, x = 0, y = 0, width, height }) => {
      const bytesPerRow = Math.ceil(width * 4 / 256) * 256;
      const region = { texture, x, y, width, height, bytesPerRow, offset: size };
      size += bytesPerRow * height;
      return region;
    });
    const small = size <= 1024;
    const entry = (small && this.free.pop()) || {
      buffer: this.device.createBuffer({
        label: 'Helios pixel readback',
        size: small ? 1024 : size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      }),
    };
    this.live.add(entry);
    let mapped = false;
    let complete = false;
    try {
      const encoder = this.device.createCommandEncoder();
      for (const region of regions) {
        encoder.copyTextureToBuffer(
          { texture: region.texture, origin: { x: region.x, y: region.y, z: 0 } },
          { buffer: entry.buffer, offset: region.offset, bytesPerRow: region.bytesPerRow },
          { width: region.width, height: region.height, depthOrArrayLayers: 1 },
        );
      }
      // Submit all requested snapshots before the first asynchronous boundary.
      this.device.queue.submit([encoder.finish()]);
      await entry.buffer.mapAsync(GPUMapMode.READ, 0, size);
      mapped = true;
      const bytes = new Uint8Array(entry.buffer.getMappedRange(0, size));
      const result = regions.map((region) => {
        const pixels = new Uint8Array(region.width * region.height * 4);
        for (let row = 0; row < region.height; row += 1) {
          const start = region.offset + row * region.bytesPerRow;
          pixels.set(bytes.subarray(start, start + region.width * 4), row * region.width * 4);
        }
        return pixels;
      });
      complete = true;
      return result;
    } finally {
      if (mapped && this.live.has(entry)) entry.buffer.unmap();
      if (complete && small && !this.destroyed && this.free.length < 4) {
        this.free.push(entry);
      } else {
        this.destroyBuffer(entry);
      }
    }
  }
}
