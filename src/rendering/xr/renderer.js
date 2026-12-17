import { AttributeTracker } from '../AttributeTracker.js';
import { mat4Multiply, mat4Perspective } from '../Camera.js';
import { captureFraming, graphCamera } from './camera.js';

// The only XR geometry is the pointing ray. Graph geometry, materials,
// blending and effects belong to the live Helios renderer.
function controllerRays(device) {
  const { gl } = device;
  const program = device.createProgram(`#version 300 es
    uniform mat4 lens;
    uniform vec3 origin, direction;
    void main() {
      gl_Position = lens * vec4(origin + direction * float(gl_VertexID) * 8., 1.);
    }`, `#version 300 es
    precision highp float;
    out vec4 color;
    void main() { color = vec4(.05, .65, .95, 1.); }`);
  const lens = gl.getUniformLocation(program, 'lens');
  const origin = gl.getUniformLocation(program, 'origin');
  const direction = gl.getUniformLocation(program, 'direction');
  return {
    draw(eye, rays) {
      if (!rays.length) return;
      gl.useProgram(program);
      gl.uniformMatrix4fv(lens, false, mat4Multiply(new Float32Array(16), eye.projectionMatrix, eye.transform.inverse.matrix));
      for (const ray of rays) {
        gl.uniform3fv(origin, ray.origin);
        gl.uniform3fv(direction, ray.direction);
        gl.drawArrays(gl.LINES, 0, 2);
      }
    },
    destroy() { gl.deleteProgram(program); },
  };
}

// XRWebGLLayer consumes WebGL. When Helios is running WebGPU, give the
// existing GPUDevice an eye-sized canvas texture and transfer the completed
// image to the compositor. No graph attributes or positions cross devices.
function webgpuSurface(device, gl) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgpu');
  context.configure({
    device: device.device, format: device.format, alphaMode: 'premultiplied',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING,
  });
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  let depthTexture;
  return {
    target(width, height) {
      if (!depthTexture || canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        depthTexture?.destroy();
        depthTexture = device.device.createTexture({
          size: [width, height], format: device.depthFormat, usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      return { type: 'webgpu', width, height, depthTexture, texture: context.getCurrentTexture() };
    },
    transfer() {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      return { texture };
    },
    destroy() {
      gl.deleteTexture(texture);
      depthTexture?.destroy();
      context.unconfigure();
    },
  };
}

export function createPresentation(helios, output, layer, mode, signal) {
  const { renderer } = helios;
  const { device } = renderer;
  const { gl } = output;
  const webgpu = device.type === 'webgpu';
  const framing = captureFraming(renderer.camera);
  const pointers = controllerRays(output);
  const surface = webgpu ? webgpuSurface(device, gl) : null;
  const tracker = new AttributeTracker(renderer);
  const size = { width: 65, height: 65, devicePixelRatio: 1 };
  tracker.resize(size);
  tracker.enable('$index', '$index', { resolutionScale: 1, trackDepth: helios._picking.options.trackDepth });
  const pickLens = mat4Perspective(new Float32Array(16), 0.1, 1, 0.02, 50);

  async function select(inverse, pose) {
    const network = helios._getRenderNetwork();
    const version = network.getTopologyVersions();
    const camera = graphCamera(framing, pose, inverse, pickLens, size, webgpu);
    // Solid edge picking expands the shaft in clip space. Keep w in
    // metres so large graph coordinates cannot shrink it below a pixel.
    const matrix = camera.viewProjectionMatrix;
    for (let i = 0; i < 16; i++) matrix[i] *= framing.unit * pose.scale;
    await tracker.render({ network, camera }, true);
    if (signal.aborted) return;
    const picked = await tracker.pick(32, 32);
    if (signal.aborted || renderer !== helios.renderer || network !== helios._getRenderNetwork()) return;
    const current = network.getTopologyVersions();
    if (current.node !== version.node || current.edge !== version.edge) return;
    if (!renderer.graphLayer.shouldRenderEdges()) picked.edge = -1;
    const hit = helios._resolvePrimaryHit(picked, true);
    if (hit?.kind) helios.behavior.selection.toggleSelection(hit.kind, hit.index);
  }

  function draw(views, pose, timestamp) {
    if (helios.renderer !== renderer) throw new Error('The renderer changed. Reopen the immersive view.');
    helios._updateEdgeAdaptiveQualityBeforeRender(timestamp);
    const start = performance.now();
    const network = helios._getRenderNetwork();
    const background = mode === 'immersive-ar' ? [0, 0, 0, 0] : renderer.clearColor;
    // All WebGL views share one color/depth buffer. Clear it only on
    // the first view. The XR framebuffer is valid only inside this frame.
    const framebuffer = layer.framebuffer;
    const stereo = webgpu ? null : {
      type: 'webgl2', handle: framebuffer, width: layer.framebufferWidth, height: layer.framebufferHeight,
      loadOp: 'clear',
    };
    for (const eye of views) {
      const rect = layer.getViewport(eye);
      const { width, height } = rect;
      const viewport = { width, height, devicePixelRatio: 1 };
      const camera = graphCamera(framing, pose, eye.transform.inverse.matrix, eye.projectionMatrix, viewport, webgpu);
      const target = webgpu ? surface.target(width, height) : stereo;
      renderer.renderToTarget({ network, camera, timestamp }, target, viewport, background, webgpu ? null : rect);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      if (webgpu) {
        output.presentFramebuffer(surface.transfer(), rect, framebuffer);
      } else {
        stereo.loadOp = 'load';
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.viewport(rect.x, rect.y, width, height);
      }
      pointers.draw(eye, pose.rays);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.useProgram(null);
    }
    helios._updateEdgeAdaptiveQualityAfterRender(performance.now() - start, timestamp);
  }

  return {
    select, draw,
    destroy() {
      tracker.destroy();
      surface?.destroy();
      pointers.destroy();
    },
  };
}
