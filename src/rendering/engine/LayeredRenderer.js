import { GraphLayerWebGL } from './GraphLayerWebGL.js';
import { GraphLayerWebGPU } from './GraphLayerWebGPU.js';
import { WebGL2Device } from './WebGL2Device.js';
import { WebGPUDevice } from './WebGPUDevice.js';
import { Camera } from '../Camera.js';
import { getWindowDevicePixelRatio, resolveEffectiveDevicePixelRatio } from '../qualityOptions.js';

function isDebugWebGLRenderEnabled() {
  if (globalThis.__HELIOS_DEBUG_WEBGL_RENDER === true) return true;
  try {
    const search = globalThis.location?.search ?? '';
    return search.includes('debugWebGLRender=1');
  } catch (_) {
    return false;
  }
}

function debugWebGLRender(message, detail) {
  if (!isDebugWebGLRenderEnabled()) return;
  console.warn(`[Helios][WebGLRender] ${message}`, detail);
}

/**
 * High-level orchestrator that owns the underlying graphics device (WebGL2 or
 * WebGPU) and a set of render layers. Layers can be provided by the developer
 * to draw arbitrary accelerated content alongside the default network layer.
 */
export class LayeredRenderer {
  constructor(canvas, options = {}) {
    const pixelRatio = resolveEffectiveDevicePixelRatio(getWindowDevicePixelRatio(), options);
    this.canvas = canvas;
    this.options = options;
    this.clearColor = options.clearColor ?? [0.01, 0.01, 0.02, 1];
    this.layers = [];
    this.device = null;
    this.size = { width: 1, height: 1, devicePixelRatio: pixelRatio };
    this.renderTarget = null;
    this.presentRect = null;
    this.camera = options.camera ?? new Camera(canvas, { ...options, viewport: this.size, target: null });

    // Default graph drawing layer will be created once a device is chosen.
    this.graphLayer = null;
  }

  /**
   * Chooses the best available device (WebGPU preferred) and initializes all
   * registered layers.
   */
  async initialize() {
    if (this.device) return;
    const { forceWebGL, forceWebGPU } = this.options;
    const adapter = forceWebGL ? null : await WebGPUDevice.requestAdapter(this.options);
    if (forceWebGPU && !adapter) throw new Error('WebGPU was requested but no GPU adapter is available.');
    const device = adapter
      ? new WebGPUDevice(this.canvas, this.options)
      : new WebGL2Device(this.canvas, this.options);
    if (adapter) await device.initialize(adapter);
    else await device.initialize();
    this.device = device;
    this.device.resize(this.size);
    if (this.camera && this.size) {
      this.camera.setTarget([0, 0, 0]);
    }
    this.ensureGraphLayer();
    for (const layer of this.layers) {
      layer.initialize?.(this.device, this.size);
    }
  }

  /**
   * Adds a custom render layer. If the renderer is already initialized, the
   * layer will be initialized immediately.
   * @param {object} layer
   * @param {object} [options]
   */
  addLayer(layer, options = {}) {
    if (options.before) {
      const index = this.layers.findIndex((entry) => entry === options.before || entry?.name === options.before);
      if (index >= 0) {
        this.layers.splice(index, 0, layer);
      } else {
        this.layers.push(layer);
      }
    } else {
      this.layers.push(layer);
    }
    if (this.device) {
      layer.initialize?.(this.device, this.size);
    }
  }

  removeLayer(layerOrName) {
    const index = this.layers.findIndex(
      (entry) => entry === layerOrName || entry?.name === layerOrName || entry?.id === layerOrName,
    );
    if (index >= 0) {
      const [removed] = this.layers.splice(index, 1);
      removed?.destroy?.();
    }
  }

  setRenderTarget(framebuffer) {
    this.renderTarget = framebuffer;
  }

  /**
   * Presents a framebuffer onto the default canvas. When a rect is provided,
   * the framebuffer is drawn into that viewport without scaling the canvas
   * size.
   * @param {import('./types').FramebufferTarget} framebuffer
   * @param {{ x: number, y: number, width: number, height: number }} [rect]
   */
  presentFramebuffer(framebuffer, rect) {
    this.presentRect = rect ?? null;
    this.device?.presentFramebuffer(framebuffer, rect);
  }

  setEdgeRenderingMode(mode) {
    this.options.edgeRendering = mode;
    this.graphLayer?.setEdgeRenderingMode?.(mode);
  }

  setEdgeTransparencyMode(mode) {
    this.options.transparencyModeEdges = mode;
    this.graphLayer?.setEdgeTransparencyMode?.(mode);
  }

  /**
   * Allocates an off-screen framebuffer that can be used as a render target.
   * @param {number} width
   * @param {number} height
   */
  createFramebuffer(width, height) {
    if (!this.device) {
      throw new Error('Renderer not initialized. Call initialize() first.');
    }
    return this.device.createFramebuffer(width, height);
  }

  /**
   * Returns a Float32Array in clip space (-1..1) for the supplied world-space
   * pixel coordinates. Useful for recovering transformed vectors without
   * re-deriving math inside layers.
   * @param {[number, number]} vector
   * @returns {[number, number]}
   */
  projectToClip(vector) {
    const [x, y] = vector;
    const clipX = (x / this.size.width) * 2 - 1;
    const clipY = (y / this.size.height) * -2 + 1;
    return [clipX, clipY];
  }

  /**
   * Converts clip-space coordinates back to pixel space.
   * @param {[number, number]} vector
   * @returns {[number, number]}
   */
  unprojectFromClip(vector) {
    const [x, y] = vector;
    const worldX = ((x + 1) * 0.5) * this.size.width;
    const worldY = ((-y + 1) * 0.5) * this.size.height;
    return [worldX, worldY];
  }

  resize(size) {
    this.size = size;
    this.camera?.setViewport(size);
    if (this.camera && size?.width && size?.height) {
      this.camera.setTarget([0, 0, 0]);
    }
    this.device?.resize(size);
    for (const layer of this.layers) {
      layer.resize?.(size, this.device);
    }
  }

  /**
   * Captures pixels from a framebuffer. Falls back to the default canvas when
   * no target is supplied.
   */
  async readPixels(framebuffer, rect) {
    if (!this.device) return null;
    return this.device.readPixels(framebuffer, rect);
  }

  /**
   * Main render entry point. Each layer receives a per-frame context so
   * additional accelerated content can be drawn.
   */
  render(frame) {
    this.renderToTarget(frame, this.renderTarget, this.size, this.clearColor, this.presentRect);
    this.presentRect = null;
  }

  // A camera pass can have its own destination and viewport without changing
  // the canvas, its camera, or the pending presentation of a desktop frame.
  renderToTarget(frame, target, size, clearColor, rect = null) {
    if (!this.device) return;
    const renderPayload = frame ? { ...frame, camera: frame.camera ?? this.camera } : { camera: this.camera };
    debugWebGLRender('renderer:frame:start', {
      device: this.device?.type ?? null,
      renderTarget: target,
      presentRect: rect,
      size,
      layerCount: this.layers.length,
      networkNodeCount: renderPayload?.network?.nodeCount ?? null,
      networkEdgeCount: renderPayload?.network?.edgeCount ?? null,
    });
    const context = this.device.beginFrame(target, clearColor, rect);
    for (const layer of this.layers) {
      debugWebGLRender('renderer:layer:before', {
        layer: layer?.name ?? layer?.id ?? layer?.constructor?.name ?? 'unknown',
        contextType: context?.type ?? null,
      });
      const layerStart = performance.now();
      layer.render?.(context, renderPayload, size);
      if (layer && Object.prototype.hasOwnProperty.call(layer, 'lastRenderDurationMs')) {
        layer.lastRenderDurationMs = performance.now() - layerStart;
      }
      debugWebGLRender('renderer:layer:after', {
        layer: layer?.name ?? layer?.id ?? layer?.constructor?.name ?? 'unknown',
      });
    }
    this.device.endFrame(context);
    debugWebGLRender('renderer:frame:end', {
      device: this.device?.type ?? null,
    });
  }

  destroy() {
    // The programs of the layers and of the device are about to be deleted, and a program that is current stays
    // current after it is deleted. The context outlives this renderer when a network is replaced, and code that
    // shares it and puts the binding back (the GPU layouts do, around their own passes) would use a deleted program.
    this.device?.gl?.useProgram?.(null);
    for (const layer of this.layers) {
      layer.destroy?.();
    }
    this.device?.destroy?.();
    this.camera?.destroy?.();
  }

  ensureGraphLayer() {
    if (this.graphLayer) return;
    const options = {
      edgeRendering: this.options.edgeRendering,
      transparencyModeEdges: this.options.transparencyModeEdges,
      nodeOutlineColor: this.options.nodeOutlineColor,
      edgeEndpointTrim: this.options.edgeEndpointTrim,
      nodeBlendWithEdges: this.options.nodeBlendWithEdges,
      edgeDepthWrite: this.options.edgeDepthWrite,
      edgeFastRendering: this.options.edgeFastRendering,
      ambientOcclusionEnabled: this.options.ambientOcclusionEnabled,
      ambientOcclusionNodes: this.options.ambientOcclusionNodes,
      ambientOcclusionEdges: this.options.ambientOcclusionEdges,
      ambientOcclusionStrength: this.options.ambientOcclusionStrength,
      ambientOcclusionRadius: this.options.ambientOcclusionRadius,
      ambientOcclusionBias: this.options.ambientOcclusionBias,
      ambientOcclusionMode: this.options.ambientOcclusionMode,
      ambientOcclusionIntensityScale: this.options.ambientOcclusionIntensityScale,
      ambientOcclusionIntensityShift: this.options.ambientOcclusionIntensityShift,
      stateSlots: this.options.stateSlots,
    };
    if (this.device?.type === 'webgpu') {
      this.graphLayer = new GraphLayerWebGPU(options);
    } else {
      this.graphLayer = new GraphLayerWebGL(options);
    }
    // Keep the graph layer first to match previous ordering.
    this.layers.unshift(this.graphLayer);
  }
}

export default LayeredRenderer;
