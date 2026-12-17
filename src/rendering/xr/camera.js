import { mat4Multiply } from '../Camera.js';

export const PLACEMENT = 1.35;

// Anchor the current desktop framing once. The network and its position
// delegate stay live. Only the camera changes as the viewer moves.
export function captureFraming(camera) {
  const { mode, view, viewport } = camera.getUniforms();
  const basis = new Float32Array(view);
  if (mode === '2d') {
    const zoom = view[0];
    basis[0] = basis[5] = 1;
    basis[12] /= zoom;
    basis[13] /= zoom;
    return { mode, basis, unit: zoom / viewport.height, flatView: new Float32Array(view) };
  }
  // Remove the orbit distance, retaining orientation, pan and target.
  basis[14] += camera.distance;
  return { mode, basis, unit: PLACEMENT / camera.distance };
}

// Convert metres into graph units in the camera, never in a position buffer.
// The usual shaders therefore see precisely the normal sizes, widths and
// state multipliers. The same transform also aims Helios's ID pass.
export function graphCamera(framing, pose, inverse, lens, viewport, webgpu) {
  const { mode, basis, unit, flatView } = framing;
  const metres = unit * pose.scale;
  const view = mat4Multiply(new Float32Array(16), inverse, pose.model);
  for (let i = 12; i < 15; i++) view[i] /= metres;
  mat4Multiply(view, view, basis);
  const projection = new Float32Array(lens);
  projection[14] /= metres;
  // WebXR supplies OpenGL clip depth. WebGPU clips to [0, w].
  if (webgpu) {
    for (let i = 2; i < 16; i += 4) projection[i] = (projection[i] + projection[i + 1]) / 2;
  }
  const viewProjection = mat4Multiply(new Float32Array(16), projection, view);
  const position = [0, 4, 8].map(i => -(view[i] * view[12] + view[i + 1] * view[13] + view[i + 2] * view[14]));
  // In 2D keep the desktop semantic zoom and glyph basis. Rotate the entire
  // plane, including its glyphs, without revealing stored 3D coordinates.
  if (flatView) viewProjection.fill(0, 8, 12);
  const uniforms = {
    mode, view: flatView ?? view, projection, viewProjection, position, viewport,
    projectionType: 'perspective',
    right: flatView ? [1, 0, 0] : [view[0], view[4], view[8]],
    up: flatView ? [0, 1, 0] : [view[1], view[5], view[9]],
  };
  return {
    mode, projection: 'perspective', viewport, viewProjectionMatrix: viewProjection,
    getUniforms: () => uniforms,
  };
}
