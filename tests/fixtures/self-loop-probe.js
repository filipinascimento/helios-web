// Compare exported ink and edge IDs at the centers of visible scanline runs.
export async function probeSelfLoops() {
  const h = window.__helios;
  h.cameraControls({ autoFit: false });
  h.stopCameraTransition();
  h.network.removeEdges([0, 1, 2, 3, 4, 5, 6, 7]);
  h.edgeRouting('off').nodeOpacityBase(0).nodeOpacityScale(0);
  h.edgeOpacityBase(1).edgeOpacityScale(0);
  h.edgeWidthBase(4).edgeWidthScale(0).nodeSizeBase(24).nodeSizeScale(0);
  const camera = h.renderer.camera;
  camera.rotation.set([0, 0, 0, 1]);
  camera.zoom = 1.5;
  camera.distance = 450;
  camera.setTarget([-100, 60, 0]);
  h.enableAttributeTracking('$index', '$index', { resolutionScale: 1, trackDepth: true });
  const { width, height } = h.layers.canvas.getBoundingClientRect();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const hitPoints = new Map();
  const scan = async () => {
    const blob = await h.exportFigureBlob({ format: 'png', preset: 'custom', width, height,
      transparentBackground: true, supersampling: 1, includeLabels: false, includeLegends: false });
    const bmp = await createImageBitmap(blob);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const pixels = ctx.getImageData(0, 0, width, height).data;
    await h.renderAttributeTracking();
    const ids = new Set();
    let ink = 0, missed = 0;
    for (let y = 1; y < height; y += 4) {
      let start = -1;
      for (let x = 0; x < width; x++) {
        if (pixels[(y * width + x) * 4 + 3] >= 245) {
          ink++;
          if (start < 0) start = x;
        } else if (start >= 0) {
          if (x - start >= 3) {
            const point = [Math.floor((start + x - 1) / 2) + 0.5, y + 0.5];
            // The export resolves multisampled coverage while picking uses one sample.
            // Probe stroke interiors with a full pixel of vertical clearance as well.
            const center = Math.floor(point[0]);
            if ([y-1, y+1].some(row => pixels[(row * width + center) * 4 + 3] < 245)) {
              start = -1;
              continue;
            }
            const hit = await h.attributeTracker.pick(...point);
            if (hit.edge >= 0) {
              ids.add(hit.edge);
              hitPoints.set(hit.edge, point);
            }
            else missed++;
          }
          start = -1;
        }
      }
    }
    return { mode: h.renderer.graphLayer.activeLoopMode, ids: [...ids].sort((a,b) => a-b), ink, missed };
  };
  const ranked = await scan();
  h.setGraphFilter({ edgeQuery: 'weight > 1.9', scope: 'render' });
  const filtered = await scan();
  h.clearGraphFilter();
  h.edgeSelfLoops(false);
  const off = await scan();
  const hiddenHits = [];
  for (const point of hitPoints.values()) hiddenHits.push((await h.attributeTracker.pick(...point)).edge);
  h.edgeSelfLoops(true);
  h.network.removeEdges([8]);
  const single = await scan();
  h.edgeMapper.channel('decoration').constant('solid').done();
  h._applyMappersSafely();
  const solid = await scan();
  h.network.removeEdges([9]);
  const empty = await scan();
  return { backend: h.renderer.device.type, ranked, filtered, off, hiddenHits, single, solid, empty };
}
