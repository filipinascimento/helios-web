import { NODE_RENDER_STYLE_ATTRIBUTE } from '../../pipeline/constants.js';
import { attributeUploadRanges, observeAttributeRange } from './AttributeUploadRanges.js';
import { WebGPUResourceCache } from './WebGPUResourceCache.js';

const layouts = new WeakMap();

function styleLayout(device) {
  let layout = layouts.get(device);
  if (!layout) {
    layout = device.createBindGroupLayout({ label: 'Node render style', entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    ] });
    layouts.set(device, layout);
  }
  return layout;
}

// Only mapped node pipelines declare group 1.
export function nodeRenderStyleLayouts(device, base, shape) {
  return shape === 'mapped' ? [base, styleLayout(device)] : [base];
}

export class NodeRenderStyle {
  constructor(device) {
    this.gpu = device.type === 'webgpu' ? device.device : null;
    this.gl = device.gl;
    if (this.gpu) this.cache = new WebGPUResourceCache();
    else this.maxWidth = this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE);
  }

  update(network) {
    // Filters preserve attribute rows at their original sparse node IDs.
    network = network.__heliosBaseNetwork ?? network;
    const version = network.getNodeAttributeVersion(NODE_RENDER_STYLE_ATTRIBUTE);
    const capacity = network.nodeCapacity;
    if (this.network === network && this.version === version && this.capacity === capacity) return;
    network.withBufferAccess(() => {
      const view = network.getNodeAttributeBuffer(NODE_RENDER_STYLE_ATTRIBUTE).view;
      const changes = observeAttributeRange(network, 'node', NODE_RENDER_STYLE_ATTRIBUTE, version);
      if (this.gpu) {
        this.uploadBuffer(view, network, version, changes);
        return;
      }
      const width = Math.min(this.maxWidth, Math.max(1, view.length));
      const height = Math.max(1, Math.ceil(view.length / width));
      if (height > this.maxWidth) throw new RangeError('Node render style exceeds the device texture capacity.');
      const resized = !this.texture || width !== this.width || height !== this.height;
      if (resized) this.resize(width, height);
      const ranges = !resized && this.network === network
        ? attributeUploadRanges(changes, this.version, version, 1, view.length) : null;
      const upload = () => {
        if (ranges) {
          for (const { start, count } of ranges) this.upload(view, start, count);
        } else {
          this.upload(view, 0, view.length);
        }
      };
      this.withUnpackState(upload);
    });
    this.network = network;
    this.version = version;
    this.capacity = capacity;
  }

  // Integer shape codes use consecutive rows in stable ID order. Preserve
  // unpack settings supplied by an embedding application's shared GL context.
  withUnpackState(upload) {
    const gl = this.gl;
    const parameters = [gl.UNPACK_ALIGNMENT, gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_PIXELS,
      gl.UNPACK_SKIP_ROWS, gl.UNPACK_FLIP_Y_WEBGL];
    const required = [4, 0, 0, 0, false];
    const previous = parameters.map(name => gl.getParameter(name));
    this.bindGL();
    try {
      parameters.forEach((name, i) => {
        if (previous[i] !== required[i]) gl.pixelStorei(name, required[i]);
      });
      upload();
    } finally {
      parameters.forEach((name, i) => {
        if (previous[i] !== required[i]) gl.pixelStorei(name, previous[i]);
      });
    }
  }

  uploadBuffer(view, network, version, changes) {
    const gpu = this.gpu;
    if (Math.max(256, Math.ceil(view.byteLength / 256) * 256) > gpu.limits.maxStorageBufferBindingSize) {
      throw new RangeError('Node render style exceeds maxStorageBufferBindingSize.');
    }
    const buffer = this.cache.uploadBuffer(gpu, gpu.queue, 'nodeRenderStyle', view, {
      version, topologyVersion: network, count: view.length, trackViewIdentity: true, attributeChange: changes,
    }, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    if (buffer !== this.buffer) {
      this.group = gpu.createBindGroup({
        layout: styleLayout(gpu),
        entries: [{ binding: 0, resource: { buffer } }],
      });
      this.buffer = buffer;
    }
  }

  bindGPU(pass) {
    pass.setBindGroup(1, this.group);
  }

  bindGL() {
    this.gl.activeTexture(this.gl.TEXTURE0 + 7);
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture);
  }

  resize(width, height) {
    this.destroy();
    this.width = width;
    this.height = height;
    const gl = this.gl;
    this.texture = gl.createTexture();
    this.bindGL();
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32UI, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  // Split only at row boundaries. WebGL consumes the WASM view with an offset.
  upload(view, start, count) {
    while (count > 0) {
      const x = start % this.width;
      const y = Math.floor(start / this.width);
      const width = Math.min(this.width - x, count);
      const height = x === 0 && width === this.width ? Math.floor(count / width) : 1;
      const gl = this.gl;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, height, gl.RED_INTEGER, gl.UNSIGNED_INT, view, start);
      start += width * height;
      count -= width * height;
    }
  }

  destroy() {
    if (this.texture) this.gl.deleteTexture(this.texture);
    this.cache?.destroy();
    this.buffer = null;
    this.texture = null;
    this.group = null;
    this.network = null;
  }
}
