import * as visual from '../pipeline/constants.js';
import { NODE_SHAPES, POLYGONS, SHAPE_SCALES } from '../rendering/engine/shaders/nodeContour.js';
import { EDGE_DECORATIONS, EDGE_DECORATION_MASK } from '../rendering/engine/shaders/edgeDecoration.js';
import { appendDepthOrderedEdge, figureNodeDepths } from './vectorDepth.js';
import { edgeRoute, edgeShaft } from './vectorGeometry.js';

const contours = {
  ...POLYGONS,
  square: [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ],
  diamond: [
    [0, 1],
    [1 / Math.sqrt(3), 0],
    [0, -1],
    [-1 / Math.sqrt(3), 0],
  ],
  triangle: [
    [0, 1],
    [Math.sqrt(3) / 2, -0.5],
    [-Math.sqrt(3) / 2, -0.5],
  ],
};
const clamp = (n) => Math.max(0, Math.min(1, n));
const rounded = (n) => Number(n.toFixed(4));

function stateStyle(layer, kind, id, bits, inheritedHover = false) {
  const cap = kind === 'node' ? 'Node' : 'Edge';
  const hovered = layer['hovered' + cap + 'Index'] === id;
  if (hovered && !layer['hovered' + cap + 'IsVirtual']) bits |= layer['hovered' + cap + 'State'];
  const style = {
    size: 1,
    opacity: 1,
    outline: 1,
    mul: [1, 1, 1],
    add: [0, 0, 0],
    hidden: false,
    opaque: Boolean(bits & layer[kind + 'StateForceMaxAlphaMask']),
  };
  function apply(group, i = 0) {
    const scales = layer[kind + group + 'Scale'],
      mul = layer[kind + group + 'ColorMul'],
      add = layer[kind + group + 'ColorAdd'];
    style.size *= scales[i];
    style.opacity *= scales[i + 1];
    style.outline *= scales[i + 2];
    style.hidden ||= scales[i + 3] > 0.5;
    for (let c = 0; c < 3; c++) {
      style.mul[c] *= mul[i + c];
      style.add[c] += add[i + c];
    }
  }
  if (!bits && layer[kind + 'NoStateStyleEnabled']) apply('NoState');
  for (let i = 0; i < layer.stateSlotCount; i++) if (bits & (1 << i)) apply('State', 4 * i);
  if ((hovered && layer['hovered' + cap + 'IsVirtual']) || inheritedHover) {
    apply('Hover');
    style.opaque ||= layer[kind + 'HoverForceMaxAlpha'];
  }
  return style;
}

function paint(color, style, opacity, tint = true) {
  const rgb = [0, 1, 2].map((i) => Math.round(255 * clamp(tint ? color[i] * style.mul[i] + style.add[i] : color[i])));
  return { color: `rgb(${rgb.join(',')})`, opacity: style.opaque ? 1 : rounded(clamp(opacity * style.opacity)) };
}

// The reader and its views exist only inside one guarded WASM access.
function attributeReader(network, kind) {
  const cache = new Map();
  return (name, id, fallback, end = 0) => {
    if (!cache.has(name)) {
      const info = network['get' + kind + 'AttributeInfo'](name);
      cache.set(
        name,
        info && { dimension: info.dimension, view: network['get' + kind + 'AttributeBuffer'](name).view },
      );
    }
    const attr = cache.get(name);
    if (!attr) return fallback;
    const width = Array.isArray(fallback) ? fallback.length : 1;
    const offset = id * attr.dimension + (attr.dimension >= 2 * width ? end * width : 0);
    return width === 1 ? attr.view[offset] : attr.view.subarray(offset, offset + width);
  };
}

function glyph(shape, x, y, radius, attrs) {
  if (shape === 'circle') return `<circle cx="${rounded(x)}" cy="${rounded(y)}" r="${rounded(radius)}" ${attrs}/>`;
  const points = contours[shape].map(([dx, dy]) => `${rounded(x + dx * radius)},${rounded(y - dy * radius)}`);
  return `<polygon points="${points.join(' ')}" ${attrs}/>`;
}

function projection(camera) {
  const { viewProjection: m, up, viewport, view } = camera.getUniforms();
  const project = (x, y, z) => {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    const clip = (i) => m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12];
    const ndc = (i) => clip(i) / w;
    return {
      x: ((ndc(0) + 1) * viewport.width) / 2,
      y: ((1 - ndc(1)) * viewport.height) / 2,
      z: ndc(2),
      clipZ: clip(2),
      w,
    };
  };
  return {
    zoom: Math.max(0.001, Math.abs(view[0])),
    at(x, y, z) {
      const p = project(x, y, z),
        q = project(x + up[0], y + up[1], z + up[2]);
      p.pixel = Math.hypot(q.x - p.x, q.y - p.y);
      return p;
    },
  };
}

function writeGraph(network, layer, camera, positions, options) {
  const config = network.__heliosVisualConfig;
  const nodeAttr = attributeReader(network, 'Node'),
    edgeAttr = attributeReader(network, 'Edge');
  const nodeValue = (channel, name, id, fallback) =>
    config?.node?.[channel]?.mode === 'uniform' ? config.node[channel].value : nodeAttr(name, id, fallback);
  const project = projection(camera);
  const semantic = camera.mode === '2d' ? project.zoom ** -layer.semanticZoomExponent : 1;
  const nodes = new Map(),
    nodeElements = [],
    edges = [],
    defs = [];
  const interpolation = layer.getPositionInterpolationState();
  const previous = interpolation?.enabled && interpolation.factor < 1 ? interpolation.sourceView : null;
  for (const id of network.nodeIndices) {
    const world = [0, 1, 2].map((axis) => {
      const index = 3 * id + axis,
        to = positions[index];
      return previous && index < previous.length ? previous[index] + (to - previous[index]) * interpolation.factor : to;
    });
    if (!world.every(Number.isFinite)) continue;
    const p = project.at(...world);
    p.world = world;
    const bits = nodeAttr(visual.NODE_STATE_ATTRIBUTE, id, 0);
    const style = stateStyle(layer, 'node', id, bits);
    const size = nodeValue('size', visual.NODE_SIZE_ATTRIBUTE, id, visual.DEFAULT_NODE_SIZE);
    Object.assign(p, { bits, style, size, unit: semantic * p.pixel });
    nodes.set(id, p);
    if (style.hidden || !(p.w > 0) || p.z < -1 || p.z > 1) continue;
    const shapeMode =
      config?.node?.shape?.mode === 'buffer' ? 'mapped' : (config?.node?.shape?.value ?? layer.nodeShape);
    const shape =
      shapeMode === 'mapped'
        ? (NODE_SHAPES[nodeAttr(visual.NODE_RENDER_STYLE_ATTRIBUTE, id, 0) & visual.NODE_SHAPE_MASK] ?? 'circle')
        : shapeMode === 'by-id'
          ? NODE_SHAPES[id % NODE_SHAPES.length]
          : shapeMode;
    const color = nodeValue('color', visual.NODE_COLOR_ATTRIBUTE, id, visual.DEFAULT_NODE_COLOR);
    const nodePaint = (c, tint) => {
      const { color, opacity } = paint(c, style, clamp(layer.nodeOpacityBase + layer.nodeOpacityScale * c[3]), tint);
      return `fill="${color}" fill-opacity="${opacity}"`;
    };
    const diameter = Math.max(0, (layer.nodeSizeBase + layer.nodeSizeScale * size) * style.size);
    const rawOutline =
      layer.nodeOutlineUseAttributes || config?.node?.outline?.mode === 'uniform'
        ? nodeValue('outline', visual.NODE_OUTLINE_WIDTH_ATTRIBUTE, id, 0)
        : 0;
    const outline = Math.max(
      0,
      (layer.nodeOutlineWidthBase + layer.nodeOutlineWidthScale * rawOutline) * style.outline,
    );
    const unit = (p.unit * SHAPE_SCALES[shape]) / 2;
    let geometry = glyph(shape, p.x, p.y, diameter * unit, nodePaint(color, true));
    if (outline > 0) {
      const oc =
        layer.nodeOutlineUseAttributes || config?.node?.outlineColor?.mode === 'uniform'
          ? nodeValue('outlineColor', visual.NODE_OUTLINE_COLOR_ATTRIBUTE, id, layer.nodeOutlineColor)
          : layer.nodeOutlineColor;
      // Knock out the interior so a translucent fill does not composite over the outline.
      const outer = (diameter + outline) * unit,
        inner = diameter * unit;
      const ring = (r) => {
        if (shape === 'circle') return `M${p.x - r},${p.y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
        return (
          'M' +
          contours[shape].map(([dx, dy]) => [rounded(p.x + dx * r), rounded(p.y - dy * r)].join(',')).join('L') +
          'Z'
        );
      };
      geometry += `<path d="${ring(outer)} ${ring(inner)}" fill-rule="evenodd" ${nodePaint(oc, false)}/>`;
    }
    nodeElements.push({ z: p.z, xml: `<g id="node-${id}" data-node-id="${id}">${geometry}</g>` });
  }
  const packed = layer.edgeLaneBase ? (network.__heliosBaseNetwork ?? network).__heliosRoutedEndpoints : null;
  const lanes =
    layer.edgeLaneBase && packed
      ? new Float32Array(
          packed.buffer,
          packed.byteOffset + 8 * layer.edgeLaneBase,
          packed.length - 2 * layer.edgeLaneBase,
        )
      : null;
  const endpoints = network.edgesView;
  const depths = camera.mode === '3d' ? figureNodeDepths(nodeElements) : null;
  const multipleEdges = network.edgeCount > 1;
  for (const id of layer.shouldRenderEdges() ? network.edgeIndices : []) {
    const source = endpoints[id * 2],
      target = endpoints[id * 2 + 1];
    const from = nodes.get(source),
      to = nodes.get(target);
    if (!from || !to) continue;
    // Intersect the segment with both camera depth planes before perspective division.
    let start = 0,
      end = 1;
    for (const sign of [-1, 1]) {
      const s = from.w + sign * from.clipZ,
        t = to.w + sign * to.clipZ;
      if (s < 0 && t < 0) {
        end = -1;
        break;
      }
      if (s < 0) start = Math.max(start, s / (s - t));
      if (t < 0) end = Math.min(end, s / (s - t));
    }
    if (end <= start) continue;
    const projected = (t, original) => {
      if (t === 0 || t === 1) return original;
      const p = project.at(...from.world.map((value, i) => value + (to.world[i] - value) * t));
      return { ...original, ...p, unit: semantic * p.pixel };
    };
    const a = projected(start, from),
      b = projected(end, to);
    const rawState = edgeAttr(visual.EDGE_STATE_ATTRIBUTE, id, 0);
    const deco = config?.edge?.decoration?.value ?? layer.edgeDecoration;
    const code =
      deco === 'state-bits' ? (rawState >>> 28) & 3 : deco === 'by-id' ? id & 3 : EDGE_DECORATIONS.indexOf(deco);
    let bits = deco === 'state-bits' ? rawState & ~EDGE_DECORATION_MASK : rawState;
    if (layer.propagateSelectedNodesToEdges) {
      if (layer.selectedEdgeDirection !== 'incoming') bits |= a.bits & 2;
      if (layer.selectedEdgeDirection !== 'outgoing') bits |= b.bits & 2;
    }
    const hover =
      layer.propagateHoveredNodeToEdges && (source === layer.hoveredNodeIndex || target === layer.hoveredNodeIndex);
    if (hover && !layer.hoveredNodeIsVirtual) bits |= 4;
    const style = stateStyle(layer, 'edge', id, bits, hover && layer.hoveredNodeIsVirtual);
    if (style.hidden) continue;
    const pair = (key, name, fallback) => {
      const channel = config?.edge?.[key];
      if (channel?.mode === 'uniform') return channel.value;
      return [0, 1].map((end) => {
        if (channel?.source !== 'node') return edgeAttr(name, id, fallback, end);
        const atSource = channel.endpoints === 'source' || (channel.endpoints !== 'destination' && end === 0);
        const nodeId = atSource ? source : target;
        if (channel.nodeAttribute === visual.NODE_COLOR_ATTRIBUTE)
          return nodeValue('color', channel.nodeAttribute, nodeId, visual.DEFAULT_NODE_COLOR);
        if (channel.nodeAttribute === visual.NODE_SIZE_ATTRIBUTE) return nodes.get(nodeId).size;
        return nodeAttr(channel.nodeAttribute, nodeId, fallback);
      });
    };
    const sizes = pair('endpointSize', visual.EDGE_ENDPOINTS_SIZE_ATTRIBUTE, visual.DEFAULT_NODE_SIZE);
    const radii = [a, b].map(
      (p, end) => (Math.max(0, layer.nodeSizeBase + layer.nodeSizeScale * sizes[end]) * p.style.size * p.unit) / 2,
    );
    const rawWidths = pair('width', visual.EDGE_WIDTH_ATTRIBUTE, visual.DEFAULT_EDGE_WIDTH);
    const widths = [a, b].map((p, end) =>
      Math.min(
        layer.edgeWidthClampToNodeDiameter ? 2 * radii[end] : Infinity,
        Math.max(0, layer.edgeWidthBase + layer.edgeWidthScale * rawWidths[end]) * style.size * p.unit,
      ),
    );
    const trimRadii = [start === 0 ? radii[0] : 0, end === 1 ? radii[1] : 0];
    const route = edgeRoute(
      a,
      b,
      trimRadii,
      widths,
      lanes?.[id] ?? 0,
      source === target,
      Boolean(code & 2) && end === 1,
      layer,
    );
    if (!route) continue;
    const colors = pair('color', visual.EDGE_COLOR_ATTRIBUTE, visual.DEFAULT_EDGE_COLOR);
    const opacities = pair('opacity', visual.EDGE_OPACITY_ATTRIBUTE, visual.DEFAULT_EDGE_OPACITY);
    const paints = colors.map((c, end) =>
      paint(c, style, c[3] * clamp(layer.edgeOpacityBase + layer.edgeOpacityScale * opacities[end])),
    );
    let stroke = paints[0];
    if (paints[0].color !== paints[1].color || paints[0].opacity !== paints[1].opacity) {
      const axis =
        source === target
          ? ''
          : `gradientUnits="userSpaceOnUse" x1="${rounded(a.x)}" y1="${rounded(a.y)}" x2="${rounded(b.x)}" y2="${rounded(b.y)}"`;
      const stops = paints.map((p, i) => `<stop offset="${i}" stop-color="${p.color}" stop-opacity="${p.opacity}"/>`);
      defs.push(`<linearGradient id="edge-paint-${id}" ${axis}>${stops.join('')}</linearGradient>`);
      stroke = { color: `url(#edge-paint-${id})`, opacity: 1 };
    }
    const shaft = edgeShaft(route, widths, stroke, Boolean(code & 1));
    const head = route.head
      ? `<path data-arrowhead="${layer.edgeArrowHead}" d="${route.head}" fill="${paints[1].color}" fill-opacity="${paints[1].opacity}"/>`
      : '';
    const xml = `<g id="edge-${id}" data-edge-id="${id}">${shaft}${head}</g>`;
    if (depths) appendDepthOrderedEdge(edges, defs, id, xml, a, b, options.previewRect, depths, multipleEdges);
    else edges.push({ xml });
  }
  const elements = edges.concat(nodeElements);
  if (camera.mode === '3d') elements.sort((a, b) => b.z - a.z);
  const rect = options.previewRect;
  return `<defs>${defs.join('')}</defs><svg width="${options.width}" height="${options.height}" viewBox="${rect.x} ${rect.y} ${rect.width} ${rect.height}">${elements.map((entry) => entry.xml).join('')}</svg>`;
}

/** Serialize live graph data exclusively on an explicit vector export or its preview. */
export async function renderVectorGraph(helios, frame, options) {
  const network = frame.network ?? helios._getRenderNetwork();
  const layer = helios.renderer.graphLayer;
  layer.prepareEdgeRouting(network);
  const delegated = helios._positionsConfig?.source === 'delegate';
  const positions = delegated ? await helios.snapshotDelegatePositions({ reason: 'vector-export' }) : null;
  if (delegated && !positions) throw new Error('The current layout did not provide positions for SVG export.');
  return network.withBufferAccess(() =>
    writeGraph(
      network,
      layer,
      frame.camera ?? helios.renderer.camera,
      positions ?? network.getNodeAttributeBuffer(visual.NODE_POSITION_ATTRIBUTE).view,
      options,
    ),
  );
}
