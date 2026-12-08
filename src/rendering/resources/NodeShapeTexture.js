import { NODE_SHAPE_ATTRIBUTE } from '../../pipeline/constants.js';
import { attributeUploadRanges, observeAttributeRange } from './AttributeUploadRanges.js';

const layouts = new WeakMap();

function shapeLayout(device) {
  let layout = layouts.get(device);
  if (!layout) {
    layout = device.createBindGroupLayout({ label: 'Mapped node shapes', entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, texture: { sampleType: 'uint' } },
    ] });
    layouts.set(device, layout);
  }
  return layout;
}

// Only mapped node pipelines declare group 1.
export function nodeShapeLayouts(device, base, shape) {
  return shape === 'mapped' ? [base, shapeLayout(device)] : [base];
}

export class NodeShapeTexture {
  constructor(device) {
    this.gpu = device.type === 'webgpu' ? device.device : null;
    this.gl = device.gl;
    this.maxWidth = this.gpu?.limits.maxTextureDimension2D ?? this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE);
  }

  update(network) {
    // Filters preserve attribute rows at their original sparse node IDs.
    network = network.__heliosBaseNetwork ?? network;
    const version = network.getNodeAttributeVersion(NODE_SHAPE_ATTRIBUTE);
    const capacity = network.nodeCapacity;
    if (this.network === network && this.version === version && this.capacity === capacity) return;
    network.withBufferAccess(() => {
      const view = network.getNodeAttributeBuffer(NODE_SHAPE_ATTRIBUTE).view;
      const width = Math.min(this.maxWidth, Math.max(1, view.length));
      const height = Math.max(1, Math.ceil(view.length / width));
      if (height > this.maxWidth) throw new RangeError('Node shapes exceed the device texture capacity.');
      const resized = !this.texture || width !== this.width || height !== this.height;
      if (resized) this.resize(width, height);
      const changes = observeAttributeRange(network, 'node', NODE_SHAPE_ATTRIBUTE, version);
      const ranges = !resized && this.network === network
        ? attributeUploadRanges(changes, this.version, version, 1, view.length) : null;
      const upload = () => {
        if (ranges) {
          for (const { start, count } of ranges) this.upload(view, start, count);
        } else {
          this.upload(view, 0, view.length);
        }
      };
      if (this.gl) this.withUnpackState(upload);
      else upload();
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
    const { gpu, gl } = this;
    if (gpu) {
      this.texture = gpu.createTexture({ label: 'Node shapes', size: [width, height], format: 'r32uint',
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING });
      this.group = gpu.createBindGroup({ layout: shapeLayout(gpu),
        entries: [{ binding: 0, resource: this.texture.createView() }] });
    } else {
      this.texture = gl.createTexture();
      this.bindGL();
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32UI, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
  }

  // Split only at row boundaries. Both APIs consume the WASM view with an offset.
  upload(view, start, count) {
    while (count > 0) {
      const x = start % this.width;
      const y = Math.floor(start / this.width);
      const width = Math.min(this.width - x, count);
      const height = x === 0 && width === this.width ? Math.floor(count / width) : 1;
      if (this.gpu) {
        this.gpu.queue.writeTexture({ texture: this.texture, origin: [x, y] }, view,
          { offset: start * 4, bytesPerRow: width * 4 }, [width, height]);
      } else {
        const gl = this.gl;
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, height, gl.RED_INTEGER, gl.UNSIGNED_INT, view, start);
      }
      start += width * height;
      count -= width * height;
    }
  }

  destroy() {
    if (this.texture) {
      if (this.gpu) this.texture.destroy();
      else this.gl.deleteTexture(this.texture);
    }
    this.texture = null;
    this.group = null;
    this.network = null;
  }
}
