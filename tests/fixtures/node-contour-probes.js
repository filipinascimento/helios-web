export async function probeNodeContours(id, shapes = ['square', 'diamond', 'triangle', 'cross', 'star', 'wye', 'circle']) {
  const h = window.__helios;
  h.stopCameraTransition();
  h.nodeSizeBase(60);
  const point = h.network.withBufferAccess(() => {
    const pos = h.network.getNodeAttributeBuffer('_helios_visuals_position').view;
    const m = h.renderer.camera.getUniforms().viewProjection;
    const rect = document.querySelector('canvas').getBoundingClientRect();
    const [x, y, z] = pos.subarray(id * 3, id * 3 + 3);
    const clip = (row) => m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row];
    return [(1 + clip(0) / clip(3)) * rect.width / 2, (1 - clip(1) / clip(3)) * rect.height / 2];
  });
  const pick = async (dx, dy) => (await h.pickAttributesAt(point[0] + dx, point[1] + dy)).node;
  h.nodeShape('square');
  await h.renderAttributeTracking();
  let radius = 0;
  while (radius < 120 && await pick(radius, 0) === id) radius += 2;
  const inset = Math.floor(radius * 0.78);
  const probes = {};
  for (const shape of shapes) {
    h.nodeShape(shape);
    await h.renderAttributeTracking();
    const rect = document.querySelector('canvas').getBoundingClientRect();
    const png = await h.exportFigureBlob({
      format: 'png', width: rect.width, height: rect.height, preset: 'custom', supersampling: 1,
      includeLabels: false, includeLegends: false, transparentBackground: true,
    });
    const bitmap = await createImageBitmap(png);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const alpha = (dx, dy) => ctx.getImageData(point[0] + dx, point[1] + dy, 1, 1).data[3];
    const vertical = Math.floor(radius * 0.7);
    probes[shape] = {
      center: await pick(0, 0),
      corner: await pick(inset, inset),
      top: await pick(0, -vertical),
      bottom: await pick(0, vertical),
      centerAlpha: alpha(0, 0),
      cornerAlpha: alpha(inset, inset),
      topAlpha: alpha(0, -vertical),
      bottomAlpha: alpha(0, vertical),
    };
  }
  return { radius, probes };
}
