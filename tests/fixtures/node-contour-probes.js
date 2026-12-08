export async function probeNodeContours(id, shapes = ['square', 'diamond', 'triangle', 'cross', 'star', 'wye', 'circle'], mappedShape = 'square') {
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
  h.edgeOpacityBase(0).edgeOpacityScale(0);
  if (shapes.includes('mapped')) h.nodeMapper.channel('shape').constant('circle').done();
  else h.nodeShape('circle');
  h._applyMappersSafely();
  await h.renderAttributeTracking();
  let radius = 0;
  while (radius < 120 && await pick(radius, 0) === id) radius += 2;

  const probes = {};
  for (const shape of shapes) {
    if (shape === 'mapped') {
      h.nodeMapper.channel('shape').from('$index').categorical([0, 1], [mappedShape, 'circle']).done();
      h._applyMappersSafely();
      h.network.withBufferAccess(() => {
        const words = h.network.getNodeAttributeBuffer('_helios_visuals_render_style').view;
        words[id] |= 0xc0000000;
      });
      h.network.bumpNodeAttributeVersion('_helios_visuals_render_style');
    } else h.nodeShape(shape);
    h._applyMappersSafely();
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
    // Probe inside/outside each outline at equivalent local glyph coordinates.
    const extent = {
      diamond: 1.65, triangle: 1.56, cross: 1.19, star: 1.42, wye: 1.31, square: 0.886,
    };
    const r = radius * (extent[shape] ?? 1);
    const inset = Math.floor(r * 0.78);
    const vertical = Math.floor(r * 0.7);
    const half = Math.ceil(radius * 1.8);
    const pixels = ctx.getImageData(Math.floor(point[0]) - half, Math.floor(point[1]) - half, half * 2, half * 2).data;
    let area = 0;
    for (let i = 3; i < pixels.length; i += 4) area += pixels[i] / 255;
    probes[shape] = {
      area,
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
