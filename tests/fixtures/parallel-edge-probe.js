// Read visible shaft interiors and clear gaps, then pick those same pixels.
export async function probeParallelEdges(mode) {
  const h = window.__helios;
  h.cameraControls({ autoFit: false });
  h.stopCameraTransition();
  h.edgeRouting(mode).nodeSizeBase(22).edgeWidthBase(2);
  const camera = h.renderer.camera;
  camera.rotation.set([0, 0, 0, 1]);
  camera.zoom = 1.5;
  camera.distance = 450;
  camera.setTarget([0, 0, 0]);
  h.enableAttributeTracking('$index', '$index', { resolutionScale: 1, trackDepth: true });
  const { width, height } = h.layers.canvas.getBoundingClientRect();
  const m = camera.getUniforms().viewProjection;
  const w = m[7] * 60 + m[15];
  const row = (1 - (m[5] * 60 + m[13]) / w) * height / 2;
  const scale = m[5] * height / (2 * w);
  const png = await h.exportFigureBlob({ format: 'png', preset: 'custom', width, height,
    transparentBackground: true, supersampling: 1, includeLabels: false, includeLegends: false });
  const bmp = await createImageBitmap(png);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const pixels = ctx.getImageData(0, 0, width, height).data;
  await h.renderAttributeTracking();
  const ids = new Set(), misses = [], gaps = [];
  const signedOffsets = {};
  const pickPoints = {};
  const scanRadius = mode === 'clockwise' ? 45 : 23 * scale;
  let maxDistance = 0;
  for (let x = Math.floor(width / 2) - 10; x <= width / 2 + 10; x += 3) {
    const runs = [];
    for (let y = Math.floor(row - scanRadius); y < row + scanRadius; y++) {
      const alpha = pixels[(y * width + x) * 4 + 3];
      const ink = alpha > 80;
      if (ink !== runs.at(-1)?.ink) runs.push({ ink, y, length: 0 });
      runs.at(-1).length++;
    }
    for (const run of runs) {
      if (run.length < 2) continue;
      const y = run.y + Math.floor(run.length / 2);
      const { edge } = await h.attributeTracker.pick(x + 0.5, y + 0.5);
      if (run.ink) {
        ids.add(edge);
        pickPoints[edge] = [x + 0.5, y + 0.5];
        signedOffsets[edge] = row - y; // Positive points up on the displayed image.
        if (edge < 0) misses.push([x, y]);
        maxDistance = Math.max(maxDistance, Math.abs(y - row));
      } else if (run.length > 3 && edge >= 0) {
        gaps.push([edge, x, y]);
      }
    }
  }
  return { ids: [...ids].sort(), signedOffsets, pickPoints, misses, gaps, maxDistance, backend: h.renderer.device.type };
}

// Measure the actual endpoint writes while repeatedly adding and removing reciprocal edges.
export function probeEndpointUploads() {
  const h = window.__helios, net = h.network, layer = h.renderer.graphLayer, device = h.renderer.device;
  h.stopLayout();
  h.stopCameraTransition();
  const [a, b] = net.withBufferAccess(() => [...net.edgesView.subarray(0, 2)]);
  const [reversed] = net.addEdges([[b, a]]);
  h.edgeRouting('offset');
  h.scheduler.stop();
  const draw = () => h.renderer.render({ network: net, camera: h.renderer.camera, timestamp: performance.now() });
  draw();
  const full = net.withBufferAccess(() => net.__heliosRoutedEndpoints.byteLength);
  const uploads = [];
  let restore;
  if (device.type === 'webgpu') {
    const queue = device.device.queue, write = queue.writeBuffer;
    queue.writeBuffer = function (target, offset, view, ...args) {
      if (target === layer.edgeBuffersGpu.endpoints.buffer) uploads.push(view.byteLength);
      return write.call(this, target, offset, view, ...args);
    };
    restore = () => { queue.writeBuffer = write; };
  } else {
    const gl = device.gl, upload = gl.texSubImage2D;
    gl.texSubImage2D = function (...args) {
      if (gl.getParameter(gl.TEXTURE_BINDING_2D) === layer.edgeTextures.endpoints) uploads.push(args[4] * args[5] * 8);
      return upload.apply(this, args);
    };
    restore = () => { gl.texSubImage2D = upload; };
  }
  try {
    const bytes = [];
    for (let i = 0; i < 5; i++) {
      const ids = net.addEdges([[a,b], [b,a]]);
      draw();
      bytes.push(uploads.splice(0).reduce((sum, n) => sum + n, 0));
      net.removeEdges(ids);
      draw();
      bytes.push(uploads.splice(0).reduce((sum, n) => sum + n, 0));
    }
    draw();
    const idle = uploads.length;
    // Pick reciprocal partners across the graph so their lane words reside on many pages.
    const scattered = net.withBufferAccess(() => {
      const edges = net.edgesView, ids = net.edgeIndices;
      return Array.from({ length: 1024 }, (_, i) => {
        const j = 2 * ids[(i * 977) % ids.length];
        return [edges[j + 1], edges[j]];
      });
    }, { edgeIndices: true });
    const batch = net.addEdges(scattered);
    draw();
    const batchUploads = uploads.splice(0);
    net.removeEdges(batch);
    draw();
    h.edgeRouting('off');
    net.removeEdges([reversed]);
    draw();
    return { full, bytes, idle, batchCalls: batchUploads.length, released: !net.__heliosEdgeLaneSnapshot };
  } finally { restore(); }
}
