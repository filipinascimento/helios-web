import { WebGpuLabelCandidateReducer } from './WebGpuLabelCandidateReducer.js';
import {
  INDEX_DEPTH_PRIORITY_SHADERS,
  INDEX_DEPTH_RASTER_SHADER,
  INDEX_DEPTH_REDUCTION_SHADER,
} from './webgpuIndexDepthLabelShader.js';

/** Experimental, explicitly instantiated backend; not selected by LabelSystem. */
export class WebGpuIndexDepthLabelCandidateReducer extends WebGpuLabelCandidateReducer {
  constructor(device, options = {}) {
    super(device, options);
    const width = Number(options.imageWidth ?? 256);
    if (!Number.isInteger(width) || width < 32 || width > 2048) {
      throw new RangeError('Index/depth imageWidth must be an integer from 32 to 2048');
    }
    this.imageWidth = width;
    this._indexPipelines = null;
    this._indexPipelinePromise = null;
    this._rasterPipelines = new Map();
    this._targets = null;
    this._lastIndexMetrics = {};
  }

  _getShaderSources() { return INDEX_DEPTH_PRIORITY_SHADERS; }

  _getBackendMetrics() { return this._lastIndexMetrics; }

  async _reduce(request) {
    const resources = request.renderResources ?? request.resources;
    if (resources?.activeCount > 0) {
      await this._ensurePipelines();
      await this._ensureIndexPipelines();
      await this._ensureRasterPipeline(resources.camera?.mode === '2d');
    }
    return super._reduce(request);
  }

  async _ensureIndexPipelines() {
    if (this._indexPipelines) return this._indexPipelines;
    if (this._indexPipelinePromise) return this._indexPipelinePromise;
    const gpu = this.device;
    const rasterLayout = gpu.createBindGroupLayout({ entries: [
      ...Array.from({ length: 8 }, (_, binding) => ({ binding,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: binding === 0 ? 'uniform' : 'read-only-storage' } })),
      { binding: 8, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    ] });
    const imageLayout = gpu.createBindGroupLayout({ entries: [
      ...Array.from({ length: 9 }, (_, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE,
        buffer: { type: binding === 0 ? 'uniform' : binding === 8 ? 'storage' : 'read-only-storage' } })),
      { binding: 9, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'uint' } },
      { binding: 10, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'depth' } },
    ] });
    const module = gpu.createShaderModule({ label: 'labels:index-depth:reduce', code: INDEX_DEPTH_REDUCTION_SHADER });
    const layout = gpu.createPipelineLayout({ bindGroupLayouts: [imageLayout] });
    this._indexPipelinePromise = Promise.all(['imageScore', 'imageId'].map(entryPoint => gpu.createComputePipelineAsync({
      label: `labels:index-depth:${entryPoint}`, layout, compute: { module, entryPoint },
    }))).then(([score, id]) => {
      if (this._destroyed) throw new Error('Index/depth reducer destroyed during compilation');
      this._indexPipelines = { rasterLayout, imageLayout, score, id };
      return this._indexPipelines;
    }).finally(() => { this._indexPipelinePromise = null; });
    return this._indexPipelinePromise;
  }

  async _ensureRasterPipeline(is2d) {
    if (this._rasterPipelines.has(is2d)) return;
    const gpu = this.device;
    const module = gpu.createShaderModule({ label: 'labels:index-depth:raster', code: INDEX_DEPTH_RASTER_SHADER });
    const pipeline = await gpu.createRenderPipelineAsync({
      label: `labels:index-depth:raster-${is2d ? '2d' : '3d'}`,
      layout: gpu.createPipelineLayout({ bindGroupLayouts: [this._indexPipelines.rasterLayout] }),
      vertex: { module, entryPoint: 'indexVertex' },
      fragment: { module, entryPoint: 'indexFragment', targets: [{ format: 'r32uint' }] },
      primitive: { topology: 'triangle-strip', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: !is2d, depthCompare: is2d ? 'always' : 'less-equal' },
    });
    if (this._destroyed) throw new Error('Index/depth reducer destroyed during compilation');
    this._rasterPipelines.set(is2d, pipeline);
  }

  _ensureTargets(viewport) {
    const width = this.imageWidth;
    const height = Math.max(1, Math.round(width * viewport.height / viewport.width));
    const limit = this.device.limits.maxTextureDimension2D;
    if (width > limit || height > limit) throw new RangeError('Index/depth extent exceeds device limit');
    if (this._targets?.width === width && this._targets?.height === height) return this._targets;
    this._destroyTargets();
    const make = format => this.device.createTexture({
      label: `labels:index-depth:${format}`, size: [width, height], format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const index = make('r32uint');
    let depth;
    try { depth = make('depth32float'); } catch (error) { index.destroy(); throw error; }
    this._targets = { width, height, index, depth, indexView: index.createView(), depthView: depth.createView() };
    return this._targets;
  }

  _encodeReduction(encoder, context) {
    const { resources, options, plan, dispatch, buffers, inputBuffers, scoreBindGroup, emitBindGroup } = context;
    const is2d = resources.camera.mode === '2d';
    const target = this._ensureTargets(plan.viewport);
    const cameraBuffer = this._ensureBuffer('index-camera', 32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const camera = new Float32Array(8);
    camera.set(resources.camera.up ?? [0, 1, 0], 0);
    camera.set(resources.camera.position ?? [0, 0, 1], 4);
    camera[7] = is2d ? 1 : 0;
    this.device.queue.writeBuffer(cameraBuffer, 0, camera);
    const rasterBindings = this.device.createBindGroup({ layout: this._indexPipelines.rasterLayout,
      entries: [...inputBuffers, cameraBuffer].map((buffer, binding) => ({ binding, resource: { buffer } })) });
    const imageBindings = this.device.createBindGroup({ layout: this._indexPipelines.imageLayout, entries: [
      ...[...inputBuffers, buffers.slots].map((buffer, binding) => ({ binding, resource: { buffer } })),
      { binding: 9, resource: target.indexView }, { binding: 10, resource: target.depthView },
    ] });
    const raster = encoder.beginRenderPass({ label: 'labels:index-depth:raster',
      colorAttachments: [{ view: target.indexView, clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: target.depthView, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    raster.setPipeline(this._rasterPipelines.get(is2d));
    raster.setBindGroup(0, rasterBindings);
    raster.draw(4, resources.activeCount);
    raster.end();
    const run = (label, pipeline, bindings, x, y = 1) => {
      const pass = encoder.beginComputePass({ label });
      pass.setPipeline(pipeline); pass.setBindGroup(0, bindings); pass.dispatchWorkgroups(x, y); pass.end();
    };
    const priority = (options.statePriority === true && !!resources.states?.resource)
      || (options.statePriority !== true && inputBuffers[6] !== buffers.dummy);
    const x = Math.ceil(target.width / 8), y = Math.ceil(target.height / 8);
    run('labels:index-depth:score', this._indexPipelines.score, imageBindings, x, y);
    if (priority) run('labels:index-depth:priority-score', this._pipelines.score, scoreBindGroup, dispatch.x, dispatch.y);
    run('labels:index-depth:id', this._indexPipelines.id, imageBindings, x, y);
    if (priority) run('labels:index-depth:priority-id', this._pipelines.id, scoreBindGroup, dispatch.x, dispatch.y);
    run('labels:index-depth:emit', this._pipelines.emit, emitBindGroup, Math.ceil(plan.totalSlots / 64));
    this._lastIndexMetrics = {
      backend: 'webgpu-index-depth', visibilitySource: is2d ? 'coarse-render-order' : 'coarse-nearest-spherical-depth',
      imageWidth: target.width, imageHeight: target.height, imageBytes: target.width * target.height * 8,
      rasterInstances: resources.activeCount, rasterVerticesPerInstance: 4,
      priorityScanPasses: priority ? 2 : 0, imageComputePasses: 2, fullImageReadbackBytes: 0,
      transparencyVisibility: 'nearest-surface-experiment',
    };
  }

  _destroyTargets() {
    this._targets?.index.destroy(); this._targets?.depth.destroy(); this._targets = null;
  }

  destroy() {
    this._destroyTargets();
    this._indexPipelines = null;
    this._rasterPipelines.clear();
    super.destroy();
  }
}
