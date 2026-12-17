import { WebGL2Device } from '../engine/WebGL2Device.js';
import { createPresentation } from './renderer.js';
import { initialFraming } from './camera.js';
import { createControls } from './controls.js';

export async function present(helios, session, mode, signal) {
  const { device } = helios.renderer;
  const webgpu = device.type === 'webgpu';
  const output = webgpu ? new WebGL2Device(document.createElement('canvas'), {
    webglContextAttributes: { alpha: true, xrCompatible: true },
  }) : device;
  let presentation;
  try {
    if (webgpu) await output.initialize();
    await output.gl.makeXRCompatible();
    if (signal.aborted) return;
    const layer = new XRWebGLLayer(session, output.gl, { alpha: true, depth: !webgpu, ignoreDepthValues: true });
    session.updateRenderState({ baseLayer: layer, depthNear: 0.02, depthFar: 50 });
    const space = await session.requestReferenceSpace('local');
    if (signal.aborted) return;
    const framing = await initialFraming(helios);
    if (signal.aborted) return;
    presentation = createPresentation(helios, output, layer, mode, signal, framing);
    const advance = helios.scheduler.useExternalFrames(signal);
    await new Promise((resolve, reject) => {
      const controls = createControls(session, space, presentation.select, signal, reject);
      output.canvas.addEventListener('webglcontextlost', () => reject(new Error('WebXR graphics context lost.')), { signal });
      let handle;
      const render = (time, frame) => {
        if (signal.aborted) return;
        try {
          advance(time);
          const viewer = frame.getViewerPose(space);
          if (viewer) presentation.draw(viewer.views, controls.update(frame, viewer, time), time);
          handle = session.requestAnimationFrame(render);
        } catch (error) {
          reject(error);
        }
      };
      signal.addEventListener('abort', () => {
        session.cancelAnimationFrame(handle);
        resolve();
      }, { once: true });
      handle = session.requestAnimationFrame(render);
    });
  } finally {
    presentation?.destroy();
    if (webgpu) output.destroy();
  }
}
