import { mat4Multiply } from '../Camera.js';

export const PLACEMENT = 3;

// A desktop close-up can put the viewer inside the graph. Measure the live
// layout once at entry. Sample contiguous runs so even a very large layout
// needs only a bounded sparse readback, never a per-frame CPU copy.
export async function initialFraming(helios) {
  const { camera } = helios.renderer;
  if (camera.mode === '2d') return captureFraming(camera);
  const network = helios._getRenderNetwork();
  const ids = helios._withRenderNetworkBufferAccess(network, () => {
    const active = network.nodeIndices;
    if (active.length <= 1024) return Uint32Array.from(active);
    const sample = new Uint32Array(1024);
    for (let i = 0; i < 64; i++) {
      const start = Math.floor((active.length - 16) * i / 63);
      for (let j = 0; j < 16; j++) sample[i * 16 + j] = active[start + j];
    }
    return sample;
  });
  const positions = ids.length ? (await helios.snapshotNodePositions(ids)).positions : null;
  return captureFraming(camera, positions);
}

// Anchor the current desktop framing once. The network and its position
// delegate stay live. Only the camera changes as the viewer moves.
export function captureFraming(camera, positions) {
  const { mode, view, viewport } = camera.getUniforms();
  const basis = new Float32Array(view);
  if (mode === '2d') {
    const zoom = view[0];
    basis[0] = basis[5] = 1;
    basis[12] /= zoom;
    basis[13] /= zoom;
    return { mode, basis, unit: 0.75 * PLACEMENT * zoom / viewport.height, flatView: new Float32Array(view) };
  }
  // Remove the orbit distance, retaining orientation, pan and target.
  basis[14] += camera.distance;
  let distance = camera.distance;
  if (positions?.length) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const v = positions[i + j];
        if (!Number.isFinite(v)) continue;
        min[j] = Math.min(min[j], v);
        max[j] = Math.max(max[j], v);
      }
    }
    const center = min.map((v, i) => (v + max[i]) / 2);
    const offset = center.map((_, i) =>
      basis[i] * center[0] + basis[4 + i] * center[1] + basis[8 + i] * center[2] + basis[12 + i]);
    const radius = Math.hypot(...max.map((v, i) => v - center[i]));
    // Leave room to turn the network. Keep the current framing if it fits.
    if (Math.hypot(...offset) + radius > distance * 0.45) {
      for (let i = 0; i < 3; i++) basis[12 + i] -= offset[i];
      distance = Math.max(distance, radius / 0.45);
    }
  }
  return { mode, basis, unit: PLACEMENT / distance };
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
