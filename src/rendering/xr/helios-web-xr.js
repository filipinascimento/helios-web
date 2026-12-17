import { snapshotGraph } from './snapshot.js';
import { createRenderer } from './renderer.js';
import { createControls } from './controls.js';

// This canvas belongs only to the immersive session. In particular, never make
// the main WebGL context XR compatible (that can cause context loss).
export async function present(helios, session, mode, signal) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, depth: true, xrCompatible: true });
  if (!gl) throw new Error('WebXR requires an XR-compatible WebGL 2 context.');
  try {
    await gl.makeXRCompatible();
    if (signal.aborted) return;
    const layer = new XRWebGLLayer(session, gl, { alpha: true, depth: true });
    session.updateRenderState({ baseLayer: layer, depthNear: 0.02, depthFar: 50 });
    const [space, graph] = await Promise.all([
      session.requestReferenceSpace('local'), snapshotGraph(helios),
    ]);
    if (signal.aborted) return;
    const draw = createRenderer(gl, layer, graph, mode);
    await new Promise((resolve, reject) => {
      const controls = createControls(session, space, graph, signal, reject);
      canvas.addEventListener('webglcontextlost', () => reject(new Error('WebXR graphics context lost.')), { signal });
      let handle;
      const render = (time, frame) => {
        if (signal.aborted) return;
        try {
          const viewer = frame.getViewerPose(space);
          if (viewer) draw(viewer.views, controls.update(frame, viewer, time));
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
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
