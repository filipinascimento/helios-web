import { selectedEndpointExpression } from './selectedEndpoint.js';
import { usesCurveCoverage, edgeRoutingArguments, edgeQuadFunction, edgeCoverageFunction, edgeStyleExpression, splitEdgeStyleBits } from './edgeDecoration.js';
import { nodeVertexRadius, nodeRenderStyleDeclaration, usesShapeIndex, assignNodeShapeIndex, nodeContourDistance, nodeContourFunction } from './nodeContour.js';

export function createAttributeWebGPUSources(options = {}) {
  const nodeOptions = options?.node && typeof options.node === 'object' ? options.node : {};
  const edgeOptions = options?.edge && typeof options.edge === 'object' ? options.edge : {};
  const encodedOutputMode = options?.encodedOutputMode === 'uint32' ? 'uint32' : 'rgba8';
  const encodedInputMode = options?.encodedInputMode === 'uint32' ? 'uint32' : 'u8x4';
  const useUintTarget = encodedOutputMode === 'uint32';
  const useUintInput = encodedInputMode === 'uint32';

  const useNodeSizeBuffer = nodeOptions.size !== 'uniform';
  const useNodeOutlineBuffer = nodeOptions.outline !== 'uniform';
  const useNodeEncodedBuffer = nodeOptions.encoded !== 'none';
  const nodeIndexEncodedRaw = nodeOptions.indexEncodedRaw === true;
  const useEdgeWidthBuffer = edgeOptions.width !== 'uniform';
  const useEdgeEndpointSizeBuffer = edgeOptions.endpointSize !== 'uniform';
  const edgeIndexEncodedRaw = edgeOptions.indexEncodedRaw === true;

  const NODE_ENCODED_INPUT_DECL = useNodeEncodedBuffer
    ? (useUintInput ? '@location(3) encoded : u32,' : '@location(3) encoded : vec4<u32>,')
    : '';
  const EDGE_ENCODED_INPUT_DECL = useUintInput ? 'u32' : 'vec4<u32>';
  const NODE_ENCODED_ASSIGN = useNodeEncodedBuffer
    ? (useUintInput
      ? `output.encoded = input.encoded${nodeIndexEncodedRaw ? ' + 1u' : ''};`
      : 'output.encoded = input.encoded;')
    : '/* no encoded: occlusion pass */';
  const EDGE_ENCODED_ASSIGN = useUintInput
    ? `output.encoded = input.encoded${edgeIndexEncodedRaw ? ' + 1u' : ''};`
    : 'output.encoded = input.encoded;';
  const NODE_ENCODED_VARYING_DECL = useNodeEncodedBuffer
    ? (useUintInput
      ? '@location(6) @interpolate(flat) encoded : u32,'
      : '@location(6) @interpolate(flat) encoded : vec4<u32>,')
    : '';
  const EDGE_ENCODED_VARYING_DECL = useUintInput ? 'u32' : 'vec4<u32>';
  const NODE_FRAGMENT_COLOR_TYPE = useUintTarget ? 'u32' : 'vec4<f32>';
  const NODE_FRAGMENT_ENCODED_EXPR = useNodeEncodedBuffer
    ? (
      useUintTarget
        ? (
          useUintInput
            ? 'output.color = input.encoded;'
            : 'output.color = input.encoded.x | (input.encoded.y << 8u) | (input.encoded.z << 16u) | (input.encoded.w << 24u);'
        )
        : (
          useUintInput
            ? 'output.color = vec4<f32>(f32(input.encoded & 255u), f32((input.encoded >> 8u) & 255u), f32((input.encoded >> 16u) & 255u), f32((input.encoded >> 24u) & 255u)) / vec4<f32>(255.0);'
            : 'output.color = vec4<f32>(vec4<f32>(input.encoded) / vec4<f32>(255.0));'
        )
    )
    : (useUintTarget ? 'output.color = 0u;' : 'output.color = vec4<f32>(0.0, 0.0, 0.0, 0.0);');
  const EDGE_FRAGMENT_ENCODED_EXPR = useUintTarget
    ? (
      useUintInput
        ? 'return input.encoded;'
        : 'return input.encoded.x | (input.encoded.y << 8u) | (input.encoded.z << 16u) | (input.encoded.w << 24u);'
    )
    : (
      useUintInput
        ? 'return vec4<f32>(f32(input.encoded & 255u), f32((input.encoded >> 8u) & 255u), f32((input.encoded >> 16u) & 255u), f32((input.encoded >> 24u) & 255u)) / vec4<f32>(255.0);'
        : 'return vec4<f32>(vec4<f32>(input.encoded) / vec4<f32>(255.0));'
    );

  const NODE_VERTEX_INPUT = `
struct VertexInput {
  @location(0) corner : vec2<f32>,
  @location(1) position : vec3<f32>,
  ${useNodeSizeBuffer ? '@location(2) size : f32,' : ''}
  ${usesShapeIndex(nodeOptions.shape) ? '@location(5) nodeId : u32,' : ''}
  ${NODE_ENCODED_INPUT_DECL}
  ${useNodeOutlineBuffer ? '@location(4) outline : f32,' : ''}
};
`;

  const NODE_SIZE_RAW_EXPR = useNodeSizeBuffer ? 'input.size' : 'globals.nodeRaw.x';
  const NODE_OUTLINE_RAW_EXPR = useNodeOutlineBuffer ? 'input.outline' : 'globals.nodeRaw.y';

  const EDGE_VERTEX_INPUT = `
struct EdgeVertexInput {
  @location(0) start : vec3<f32>,
  @location(1) end : vec3<f32>,
  ${useEdgeEndpointSizeBuffer ? '@location(3) endpointSize : vec2<f32>,' : ''}
  @location(4) encoded : ${EDGE_ENCODED_INPUT_DECL},
};
`;

  const EDGE_QUAD_VERTEX_INPUT = `
struct EdgeQuadVertexInput {
  @location(0) corner : vec2<f32>,
  @location(1) start : vec3<f32>,
  @location(2) end : vec3<f32>,
  ${useEdgeWidthBuffer ? '@location(3) width : vec2<f32>,' : ''}
  ${useEdgeEndpointSizeBuffer ? '@location(4) endpointSize : vec2<f32>,' : ''}
  @location(5) encoded : ${EDGE_ENCODED_INPUT_DECL},
};
`;

  const EDGE_WIDTH_PAIR_EXPR = useEdgeWidthBuffer ? 'input.width' : 'globals.edgeWidthRaw';
  const EDGE_ENDPOINT_SIZE_PAIR_EXPR = useEdgeEndpointSizeBuffer ? 'input.endpointSize' : 'globals.edgeEndpointSizeRaw';

  const NODE_WGSL = /* wgsl */ `
${nodeRenderStyleDeclaration(nodeOptions.shape, true)}
${nodeContourFunction(nodeOptions.shape, 'wgsl')}
struct Camera {
  viewProjection: mat4x4<f32>,
  view: mat4x4<f32>,
  position: vec4<f32>,
  up: vec4<f32>,
  right: vec4<f32>,
  viewport: vec4<f32>,
};

struct Globals {
  nodeOpacity: vec2<f32>,
  nodeSize: vec2<f32>,
  nodeOutline: vec2<f32>,
  edgeOpacity: vec2<f32>,
  edgeWidth: vec2<f32>,
  nodeRaw: vec2<f32>, // x=nodeSizeRaw y=nodeOutlineRaw
  nodeOutlineColor: vec4<f32>,
  edgeTrim: f32,
  _pad0: f32,
  edgeWidthRaw: vec2<f32>,
  edgeEndpointSizeRaw: vec2<f32>,
  arrowConfig: vec2<f32>,
};

fn semanticZoomScale(camera : Camera, globals : Globals) -> f32 {
  let is2D = camera.position.w > 0.5;
  if (!is2D) {
    return 1.0;
  }
  let exponent = globals._pad0;
  if (exponent <= 0.0 || exponent != exponent) {
    return 1.0;
  }
  let zoom2D = max(abs(camera.view[0][0]), 1e-3);
  if (exponent == 1.0) {
    return 1.0 / zoom2D;
  }
  return 1.0 / pow(zoom2D, exponent);
}

${NODE_VERTEX_INPUT}

struct VertexOutput {
  @builtin(position) position : vec4<f32>,
  ${usesShapeIndex(nodeOptions.shape) ? '@location(10) @interpolate(flat) shapeIndex : u32,' : ''}
  @location(0) local : vec2<f32>,
  @location(1) centerWorld : vec3<f32>,
  @location(2) rightWorld : vec3<f32>,
  @location(3) upWorld : vec3<f32>,
  @location(4) viewDir : vec3<f32>,
  @location(5) radius : f32,
  ${NODE_ENCODED_VARYING_DECL}
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<uniform> globals : Globals;

@vertex
fn nodeVertex(input : VertexInput) -> VertexOutput {
  let semanticScale = semanticZoomScale(camera, globals);
  let baseSize = globals.nodeSize.x + globals.nodeSize.y * ${NODE_SIZE_RAW_EXPR};
  let outlineWidth = max(0.0, globals.nodeOutline.x + globals.nodeOutline.y * ${NODE_OUTLINE_RAW_EXPR});
  let fullSize = max(0.0, baseSize + outlineWidth) * semanticScale;
  ${nodeVertexRadius(nodeOptions.shape, 'fullSize', 'input.nodeId', true)}
  var right = camera.right.xyz;
  var up = camera.up.xyz;
  var viewDir = vec3<f32>(0.0, 0.0, 1.0);
  let is2D = camera.position.w > 0.5;
  if (is2D) {
    right = normalize(right);
    up = normalize(up);
  } else {
    viewDir = camera.position.xyz - input.position;
    let viewLen = length(viewDir);
    if (viewLen > 1e-5) {
      viewDir = viewDir / vec3<f32>(viewLen);
    } else {
      viewDir = vec3<f32>(0.0, 0.0, 1.0);
    }
    right = camera.right.xyz - viewDir * dot(camera.right.xyz, viewDir);
    let rightLen = length(right);
    if (rightLen > 1e-5) {
      right = right / vec3<f32>(rightLen);
    } else {
      right = normalize(cross(camera.up.xyz, viewDir));
    }
    up = normalize(cross(viewDir, right));
  }
  let offset = right * input.corner.x + up * input.corner.y;
  var output : VertexOutput;
  output.position = camera.viewProjection * vec4<f32>(input.position + offset * radius, 1.0);
  ${assignNodeShapeIndex(nodeOptions.shape, 'output.shapeIndex')}
  output.local = input.corner;
  output.centerWorld = input.position;
  output.rightWorld = right;
  output.upWorld = up;
  output.viewDir = viewDir;
  output.radius = radius;
  ${NODE_ENCODED_ASSIGN}
  return output;
}

struct FragmentOutput {
  @location(0) color : ${NODE_FRAGMENT_COLOR_TYPE},
  @builtin(frag_depth) depth : f32,
};

struct DepthFragmentOutput {
  @location(0) color : vec4<f32>,
  @builtin(frag_depth) depth : f32,
};

fn packDepthToRGBA(v : f32) -> vec4<f32> {
  let bitShift = vec4<f32>(256.0 * 256.0 * 256.0, 256.0 * 256.0, 256.0, 1.0);
  let bitMask = vec4<f32>(0.0, 1.0 / 256.0, 1.0 / 256.0, 1.0 / 256.0);
  var res = fract(v * bitShift);
  res = res - res.xxyz * bitMask;
  return res;
}

@fragment
fn nodeFragment(input : VertexOutput) -> FragmentOutput {
  var output : FragmentOutput;
  let dist = ${nodeContourDistance(nodeOptions.shape, 'input.local', 'input.shapeIndex')};
  if (dist > 1.0) {
    discard;
  }
  ${(nodeOptions.shape ?? 'circle') === 'circle' ? `let is2D = camera.position.w > 0.5;
  if (!is2D) {
    let radius = input.radius;
    let xyLenSq = dot(input.local * radius, input.local * radius);
    let zOffset = sqrt(max(radius * radius - xyLenSq, 0.0));
    let worldPos = input.centerWorld
      + (input.rightWorld * input.local.x + input.upWorld * input.local.y) * radius
      + normalize(input.viewDir) * zOffset;
    let clip = camera.viewProjection * vec4<f32>(worldPos, 1.0);
    let depth = clip.z / clip.w;
    output.depth = depth * 0.5 + 0.5;
  } else {
    output.depth = input.position.z / input.position.w;
  }` : 'output.depth = input.position.z;'}
  ${NODE_FRAGMENT_ENCODED_EXPR}
  return output;
}

@fragment
fn nodeDepthFragment(input : VertexOutput) -> DepthFragmentOutput {
  var output : DepthFragmentOutput;
  let dist = ${nodeContourDistance(nodeOptions.shape, 'input.local', 'input.shapeIndex')};
  if (dist > 1.0) {
    discard;
  }
  ${(nodeOptions.shape ?? 'circle') === 'circle' ? `let is2D = camera.position.w > 0.5;
  if (!is2D) {
    let radius = input.radius;
    let xyLenSq = dot(input.local * radius, input.local * radius);
    let zOffset = sqrt(max(radius * radius - xyLenSq, 0.0));
    let worldPos = input.centerWorld
      + (input.rightWorld * input.local.x + input.upWorld * input.local.y) * radius
      + normalize(input.viewDir) * zOffset;
    let clip = camera.viewProjection * vec4<f32>(worldPos, 1.0);
    let depth = clip.z / clip.w;
    output.depth = depth * 0.5 + 0.5;
  } else {
    output.depth = input.position.z / input.position.w;
  }` : 'output.depth = input.position.z;'}
  output.color = packDepthToRGBA(output.depth);
  return output;
}
`;

  const EDGE_WGSL = /* wgsl */ `
struct Camera {
  viewProjection: mat4x4<f32>,
  view: mat4x4<f32>,
  position: vec4<f32>,
  up: vec4<f32>,
  right: vec4<f32>,
  viewport: vec4<f32>,
};

struct Globals {
  nodeOpacity: vec2<f32>,
  nodeSize: vec2<f32>,
  nodeOutline: vec2<f32>,
  edgeOpacity: vec2<f32>,
  edgeWidth: vec2<f32>,
  nodeRaw: vec2<f32>,
  nodeOutlineColor: vec4<f32>,
  edgeTrim: f32,
  _pad0: f32,
  edgeWidthRaw: vec2<f32>,
  edgeEndpointSizeRaw: vec2<f32>,
  arrowConfig: vec2<f32>,
};

fn semanticZoomScale(camera : Camera, globals : Globals) -> f32 {
  let is2D = camera.position.w > 0.5;
  if (!is2D) {
    return 1.0;
  }
  let exponent = globals._pad0;
  if (exponent <= 0.0 || exponent != exponent) {
    return 1.0;
  }
  let zoom2D = max(abs(camera.view[0][0]), 1e-3);
  if (exponent == 1.0) {
    return 1.0 / zoom2D;
  }
  return 1.0 / pow(zoom2D, exponent);
}

${EDGE_VERTEX_INPUT}

${EDGE_QUAD_VERTEX_INPUT}

fn packDepthToRGBA(v : f32) -> vec4<f32> {
  let bitShift = vec4<f32>(256.0 * 256.0 * 256.0, 256.0 * 256.0, 256.0, 1.0);
  let bitMask = vec4<f32>(0.0, 1.0 / 256.0, 1.0 / 256.0, 1.0 / 256.0);
  var res = fract(v * bitShift);
  res = res - res.xxyz * bitMask;
  return res;
}

struct EdgeVertexOutput {
  @builtin(position) position : vec4<f32>,
  @location(0) @interpolate(flat) encoded : ${EDGE_ENCODED_VARYING_DECL},
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<uniform> globals : Globals;

@vertex
fn edgeVertex(input : EdgeVertexInput, @builtin(vertex_index) vertexIndex : u32) -> EdgeVertexOutput {
  var output : EdgeVertexOutput;
  let dir = input.end - input.start;
  let dirLen = max(length(dir), 1e-5);
  let dirN = dir / vec3<f32>(dirLen);
  let endpointSizePair = ${EDGE_ENDPOINT_SIZE_PAIR_EXPR};
  let semanticScale = semanticZoomScale(camera, globals);
  let startRadius = max(globals.nodeSize.x + globals.nodeSize.y * endpointSizePair.x, 0.0) * 0.5 * semanticScale;
  let endRadius = max(globals.nodeSize.x + globals.nodeSize.y * endpointSizePair.y, 0.0) * 0.5 * semanticScale;
  let trimStart = startRadius * globals.edgeTrim;
  let trimEnd = endRadius * globals.edgeTrim;
  let startPos = input.start + dirN * trimStart;
  let endPos = input.end - dirN * trimEnd;
  let isEnd = (vertexIndex & 1u) == 1u;
  let pos = select(startPos, endPos, isEnd);
  output.position = camera.viewProjection * vec4<f32>(pos, 1.0);
  ${EDGE_ENCODED_ASSIGN}
  return output;
}

@vertex
fn edgeQuadVertex(input : EdgeQuadVertexInput) -> EdgeVertexOutput {
  var output : EdgeVertexOutput;
  let dir = input.end - input.start;
  let dirLenWorld = max(length(dir), 1e-5);
  let dirN = dir / vec3<f32>(dirLenWorld);
  let endpointSizePair = ${EDGE_ENDPOINT_SIZE_PAIR_EXPR};
  let semanticScale = semanticZoomScale(camera, globals);
  let startRadius = max(globals.nodeSize.x + globals.nodeSize.y * endpointSizePair.x, 0.0) * 0.5 * semanticScale;
  let endRadius = max(globals.nodeSize.x + globals.nodeSize.y * endpointSizePair.y, 0.0) * 0.5 * semanticScale;
  let trimStart = startRadius * globals.edgeTrim;
  let trimEnd = endRadius * globals.edgeTrim;
  let startPos = input.start + dirN * trimStart;
  let endPos = input.end - dirN * trimEnd;
  let segmentMix = clamp(input.corner.x, 0.0, 1.0);
  let widthPair = ${EDGE_WIDTH_PAIR_EXPR};
  let width = max(globals.edgeWidth.x + globals.edgeWidth.y * mix(widthPair.x, widthPair.y, segmentMix), 0.0) * semanticScale;
  let clipStart = camera.viewProjection * vec4<f32>(startPos, 1.0);
  let clipEnd = camera.viewProjection * vec4<f32>(endPos, 1.0);
  let ndcStart = clipStart.xy / clipStart.w;
  let ndcEnd = clipEnd.xy / clipEnd.w;
  let ndcDir = ndcEnd - ndcStart;
  let dirLen = max(length(ndcDir), 1e-5);
  let perp = vec2<f32>(-ndcDir.y, ndcDir.x) / dirLen;
  let halfWidth = max(width, 1e-3) * 0.5;
  let pixelToNdc = vec2<f32>(2.0 / max(camera.viewport.x, 1.0), 2.0 / max(camera.viewport.y, 1.0));
  let offsetNdc = perp * halfWidth * pixelToNdc;
  var clipPos = mix(clipStart, clipEnd, segmentMix);
  let offsetXY = offsetNdc * input.corner.y * 1.5;
  clipPos = vec4<f32>(clipPos.xy + offsetXY, clipPos.z, clipPos.w);
  output.position = clipPos;
  ${EDGE_ENCODED_ASSIGN}
  return output;
}

@fragment
fn edgeFragment(input : EdgeVertexOutput) -> @location(0) ${useUintTarget ? 'u32' : 'vec4<f32>'} {
  ${EDGE_FRAGMENT_ENCODED_EXPR}
}

@fragment
fn edgeDepthFragment(input : EdgeVertexOutput) -> @location(0) vec4<f32> {
  return packDepthToRGBA(input.position.z / input.position.w);
}
`;

  return { nodeWGSL: NODE_WGSL, edgeWGSL: EDGE_WGSL };
}

export function createAttributeWebGPUTrackSources(options = {}) {
  const TRACK_STATE_SLOTS = 32;
  const node = options?.node && typeof options.node === 'object' ? options.node : {};
  const edge = options?.edge && typeof options.edge === 'object' ? options.edge : {};
  const encodedOutputMode = options?.encodedOutputMode === 'uint32' ? 'uint32' : 'rgba8';
  const useUintTarget = encodedOutputMode === 'uint32';

  const nodeUseSizeBuffer = node.size !== 'uniform';
  const nodeUseOutlineBuffer = node.outline !== 'uniform';
  const nodeUseStateBuffer = node.stateBuffer === true;
  const nodeTrackedMode = node.trackedMode === 'int'
    ? 'int'
    : (node.trackedMode === 'uint' ? 'uint' : 'index');

  const edgeUseWidthBuffer = edge.width !== 'uniform';
  const edgeUseEndpointSizeBuffer = edge.endpointSize !== 'uniform';
  const edgeUseNodeStateBuffer = edge.nodeStateBuffer === true;
  const edgeUseStateBuffer = edge.stateBuffer === true;
  const edgeWidthSource = edge.widthSource === 'node' ? 'node' : 'edge';
  const edgeEndpointSizeSource = edge.endpointSizeSource === 'node' ? 'node' : 'edge';
  const edgeWidthEndpoints = Number.isFinite(edge.widthEndpointsMode) ? Number(edge.widthEndpointsMode) : 0;
  const edgeEndpointSizeEndpoints = Number.isFinite(edge.endpointSizeEndpointsMode)
    ? Number(edge.endpointSizeEndpointsMode)
    : 0;
  const edgeTrackedMode = edge.trackedMode === 'int'
    ? 'int'
    : (edge.trackedMode === 'uint' ? 'uint' : 'index');

  const NODE_TRACKED_EXPR = nodeTrackedMode === 'int'
    ? 'bitcast<u32>(nodeTrackedInt.data[nodeId] + 1)'
    : (nodeTrackedMode === 'uint' ? '(nodeTrackedUint.data[nodeId] + 1u)' : '(nodeId + 1u)');
  const EDGE_TRACKED_EXPR = edgeTrackedMode === 'int'
    ? 'bitcast<u32>(edgeTrackedInt.data[edgeId] + 1)'
    : (edgeTrackedMode === 'uint' ? '(edgeTrackedUint.data[edgeId] + 1u)' : '(edgeId + 1u)');

  const NODE_SIZE_EXPR = nodeUseSizeBuffer ? 'nodeSizes.data[nodeId]' : 'globals.nodeRaw.x';
  const NODE_OUTLINE_EXPR = nodeUseOutlineBuffer ? 'nodeOutlineWidths.data[nodeId]' : 'globals.nodeRaw.y';

  const EDGE_WIDTH_PAIR_EXPR = !edgeUseWidthBuffer
    ? 'globals.edgeWidthRaw'
    : (edgeWidthSource === 'node'
      ? `selectNodePair(nodeWidthSource.data[sourceId], nodeWidthSource.data[targetId], ${edgeWidthEndpoints}u)`
      : 'edgeWidths.data[edgeId]');
  const EDGE_ENDPOINT_SIZE_PAIR_EXPR = !edgeUseEndpointSizeBuffer
    ? 'globals.edgeEndpointSizeRaw'
    : (edgeEndpointSizeSource === 'node'
      ? `selectNodePair(nodeEndpointSizeSource.data[sourceId], nodeEndpointSizeSource.data[targetId], ${edgeEndpointSizeEndpoints}u)`
      : 'edgeEndpointSizes.data[edgeId]');

  const ENCODE_OUT_FN = useUintTarget
    ? 'return encoded;'
    : 'return vec4<f32>(f32(encoded & 255u), f32((encoded >> 8u) & 255u), f32((encoded >> 16u) & 255u), f32((encoded >> 24u) & 255u)) / vec4<f32>(255.0);';

  const NODE_COLOR_TYPE = useUintTarget ? 'u32' : 'vec4<f32>';
  const EDGE_COLOR_TYPE = NODE_COLOR_TYPE;

  const COMMON = /* wgsl */ `
struct Camera {
  viewProjection: mat4x4<f32>,
  view: mat4x4<f32>,
  position: vec4<f32>,
  up: vec4<f32>,
  right: vec4<f32>,
  viewport: vec4<f32>,
};

struct Globals {
  nodeOpacity: vec2<f32>,
  nodeSize: vec2<f32>,
  nodeOutline: vec2<f32>,
  edgeOpacity: vec2<f32>,
  edgeWidth: vec2<f32>,
  nodeRaw: vec2<f32>,
  nodeOutlineColor: vec4<f32>,
  edgeTrim: f32,
  _pad0: f32,
  edgeWidthRaw: vec2<f32>,
  edgeEndpointSizeRaw: vec2<f32>,
  arrowConfig: vec2<f32>,
};

struct TrackConfig {
  hoverNode: vec4<u32>, // x=index y=state z=isVirtual
  hoverEdge: vec4<u32>, // x=index y=state z=propHovered w=propSelected
  stateMeta: vec4<u32>, // x=hasNodeStates y=hasEdgeStates z=stateSlotCount w=edgeHoverIsVirtual
  nodeNoStateScale: vec4<f32>,
  edgeNoStateScale: vec4<f32>,
  nodeStateScale: array<vec4<f32>, ${TRACK_STATE_SLOTS}>,
  edgeStateScale: array<vec4<f32>, ${TRACK_STATE_SLOTS}>,
  discardStyle: vec4<u32>, // node and edge state masks, then virtual hover discard flags
};

struct U32Data { data: array<u32>, };
struct I32Data { data: array<i32>, };
struct F32Data { data: array<f32>, };
struct U32PairData { data: array<vec2<u32>>, };
struct F32PairData { data: array<vec2<f32>>, };

fn packDepthToRGBA(v : f32) -> vec4<f32> {
  let bitShift = vec4<f32>(256.0 * 256.0 * 256.0, 256.0 * 256.0, 256.0, 1.0);
  let bitMask = vec4<f32>(0.0, 1.0 / 256.0, 1.0 / 256.0, 1.0 / 256.0);
  var res = fract(v * bitShift);
  res = res - res.xxyz * bitMask;
  return res;
}

fn selectNodePair(sourceValue: f32, targetValue: f32, endpoints: u32) -> vec2<f32> {
  if (endpoints == 0u) {
    return vec2<f32>(sourceValue, targetValue);
  }
  if (endpoints == 1u) {
    return vec2<f32>(sourceValue, sourceValue);
  }
  return vec2<f32>(targetValue, targetValue);
}

fn semanticZoomScale(camera : Camera, globals : Globals) -> f32 {
  let is2D = camera.position.w > 0.5;
  if (!is2D) {
    return 1.0;
  }
  let exponent = globals._pad0;
  if (exponent <= 0.0 || exponent != exponent) {
    return 1.0;
  }
  let zoom2D = max(abs(camera.view[0][0]), 1e-3);
  if (exponent == 1.0) {
    return 1.0 / zoom2D;
  }
  return 1.0 / pow(zoom2D, exponent);
}
`;

  const nodeWGSL = /* wgsl */ `
${nodeRenderStyleDeclaration(node.shape, true)}
${nodeContourFunction(node.shape, 'wgsl')}
${COMMON}

struct NodeVertexInput {
  @location(0) corner : vec2<f32>,
  @builtin(instance_index) instance : u32,
};

struct NodeVertexOutput {
  @builtin(position) position : vec4<f32>,
  ${usesShapeIndex(node.shape) ? '@location(10) @interpolate(flat) shapeIndex : u32,' : ''}
  @location(0) local : vec2<f32>,
  @location(1) centerWorld : vec3<f32>,
  @location(2) rightWorld : vec3<f32>,
  @location(3) upWorld : vec3<f32>,
  @location(4) viewDir : vec3<f32>,
  @location(5) radius : f32,
  @location(6) @interpolate(flat) encoded : u32,
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<uniform> globals : Globals;
@group(0) @binding(2) var<storage, read> nodeIndices : U32Data;
@group(0) @binding(3) var<storage, read> nodePositions : F32Data;
${nodeUseSizeBuffer ? '@group(0) @binding(4) var<storage, read> nodeSizes : F32Data;' : ''}
${nodeUseOutlineBuffer ? '@group(0) @binding(5) var<storage, read> nodeOutlineWidths : F32Data;' : ''}
${nodeTrackedMode === 'int' ? '@group(0) @binding(6) var<storage, read> nodeTrackedInt : I32Data;' : ''}
${nodeTrackedMode === 'uint' ? '@group(0) @binding(7) var<storage, read> nodeTrackedUint : U32Data;' : ''}
${nodeUseStateBuffer ? '@group(0) @binding(8) var<storage, read> nodeStates : U32Data;' : ''}
@group(0) @binding(9) var<uniform> track : TrackConfig;

@vertex
fn nodeVertex(input : NodeVertexInput) -> NodeVertexOutput {
  let nodeId = nodeIndices.data[input.instance];
  let base = nodeId * 3u;
  let position = vec3<f32>(
    nodePositions.data[base + 0u],
    nodePositions.data[base + 1u],
    nodePositions.data[base + 2u],
  );
  var state = 0u;
  ${nodeUseStateBuffer ? `
  if (track.stateMeta.x == 1u) {
    state = nodeStates.data[nodeId];
  }` : ''}
  if (track.hoverNode.z == 0u && track.hoverNode.x != 0xffffffffu && nodeId == track.hoverNode.x) {
    state = state | track.hoverNode.y;
  }
  ${node.discard ? `if ((state & track.discardStyle.x) != 0u || (state == 0u && track.nodeNoStateScale.w > 0.5)
    || (track.discardStyle.z != 0u && track.hoverNode.z != 0u && track.hoverNode.x == nodeId)) {
    var hidden: NodeVertexOutput; hidden.position = vec4<f32>(2.0, 2.0, 2.0, 1.0); return hidden;
  }` : ''}
  var sizeMul = 1.0;
  var outlineMul = 1.0;
  if (state == 0u) {
    sizeMul = sizeMul * track.nodeNoStateScale.x;
    outlineMul = outlineMul * track.nodeNoStateScale.z;
  } else {
    for (var i = 0u; i < ${TRACK_STATE_SLOTS}u; i = i + 1u) {
      if (i >= track.stateMeta.z) {
        break;
      }
      if (((state >> i) & 1u) == 1u) {
        let scale = track.nodeStateScale[i];
        sizeMul = sizeMul * scale.x;
        outlineMul = outlineMul * scale.z;
      }
    }
  }
  let rawSize = ${NODE_SIZE_EXPR};
  let rawOutline = ${NODE_OUTLINE_EXPR};
  let semanticScale = semanticZoomScale(camera, globals);
  let outlineWidth = max(0.0, (globals.nodeOutline.x + globals.nodeOutline.y * rawOutline) * outlineMul);
  let fullSize = max(0.0, (globals.nodeSize.x + globals.nodeSize.y * rawSize) * sizeMul + outlineWidth) * semanticScale;
  ${nodeVertexRadius(node.shape, 'fullSize', 'nodeId', true)}

  var right = camera.right.xyz;
  var up = camera.up.xyz;
  var viewDir = vec3<f32>(0.0, 0.0, 1.0);
  let is2D = camera.position.w > 0.5;
  if (is2D) {
    right = normalize(right);
    up = normalize(up);
  } else {
    viewDir = camera.position.xyz - position;
    let viewLen = length(viewDir);
    if (viewLen > 1e-5) {
      viewDir = viewDir / vec3<f32>(viewLen);
    } else {
      viewDir = vec3<f32>(0.0, 0.0, 1.0);
    }
    right = camera.right.xyz - viewDir * dot(camera.right.xyz, viewDir);
    let rightLen = length(right);
    if (rightLen > 1e-5) {
      right = right / vec3<f32>(rightLen);
    } else {
      right = normalize(cross(camera.up.xyz, viewDir));
    }
    up = normalize(cross(viewDir, right));
  }

  let offset = right * input.corner.x + up * input.corner.y;
  var output : NodeVertexOutput;
  output.position = camera.viewProjection * vec4<f32>(position + offset * radius, 1.0);
  ${assignNodeShapeIndex(node.shape, 'output.shapeIndex')}
  output.local = input.corner;
  output.centerWorld = position;
  output.rightWorld = right;
  output.upWorld = up;
  output.viewDir = viewDir;
  output.radius = radius;
  output.encoded = ${NODE_TRACKED_EXPR};
  return output;
}

struct NodeFragmentOutput {
  @location(0) color : ${NODE_COLOR_TYPE},
  @builtin(frag_depth) depth : f32,
};

struct NodeDepthFragmentOutput {
  @location(0) color : vec4<f32>,
  @builtin(frag_depth) depth : f32,
};

@fragment
fn nodeFragment(input : NodeVertexOutput) -> NodeFragmentOutput {
  var output : NodeFragmentOutput;
  let dist = ${nodeContourDistance(node.shape, 'input.local', 'input.shapeIndex')};
  if (dist > 1.0) {
    discard;
  }
  ${(node.shape ?? 'circle') === 'circle' ? `let is2D = camera.position.w > 0.5;
  if (!is2D) {
    let radius = input.radius;
    let xyLenSq = dot(input.local * radius, input.local * radius);
    let zOffset = sqrt(max(radius * radius - xyLenSq, 0.0));
    let worldPos = input.centerWorld
      + (input.rightWorld * input.local.x + input.upWorld * input.local.y) * radius
      + normalize(input.viewDir) * zOffset;
    let clip = camera.viewProjection * vec4<f32>(worldPos, 1.0);
    output.depth = clip.z / clip.w * 0.5 + 0.5;
  } else {
    output.depth = input.position.z / input.position.w;
  }` : 'output.depth = input.position.z;'}
  let encoded = input.encoded;
  ${useUintTarget ? 'output.color = encoded;' : 'output.color = vec4<f32>(f32(encoded & 255u), f32((encoded >> 8u) & 255u), f32((encoded >> 16u) & 255u), f32((encoded >> 24u) & 255u)) / vec4<f32>(255.0);'}
  return output;
}

@fragment
fn nodeOcclusionFragment(input : NodeVertexOutput) -> NodeFragmentOutput {
  var output : NodeFragmentOutput;
  let dist = ${nodeContourDistance(node.shape, 'input.local', 'input.shapeIndex')};
  if (dist > 1.0) {
    discard;
  }
  ${(node.shape ?? 'circle') === 'circle' ? `let is2D = camera.position.w > 0.5;
  if (!is2D) {
    let radius = input.radius;
    let xyLenSq = dot(input.local * radius, input.local * radius);
    let zOffset = sqrt(max(radius * radius - xyLenSq, 0.0));
    let worldPos = input.centerWorld
      + (input.rightWorld * input.local.x + input.upWorld * input.local.y) * radius
      + normalize(input.viewDir) * zOffset;
    let clip = camera.viewProjection * vec4<f32>(worldPos, 1.0);
    output.depth = clip.z / clip.w * 0.5 + 0.5;
  } else {
    output.depth = input.position.z / input.position.w;
  }` : 'output.depth = input.position.z;'}
  ${useUintTarget ? 'output.color = 0u;' : 'output.color = vec4<f32>(0.0, 0.0, 0.0, 0.0);'}
  return output;
}

@fragment
fn nodeDepthFragment(input : NodeVertexOutput) -> NodeDepthFragmentOutput {
  var output : NodeDepthFragmentOutput;
  let dist = ${nodeContourDistance(node.shape, 'input.local', 'input.shapeIndex')};
  if (dist > 1.0) {
    discard;
  }
  ${(node.shape ?? 'circle') === 'circle' ? `let is2D = camera.position.w > 0.5;
  if (!is2D) {
    let radius = input.radius;
    let xyLenSq = dot(input.local * radius, input.local * radius);
    let zOffset = sqrt(max(radius * radius - xyLenSq, 0.0));
    let worldPos = input.centerWorld
      + (input.rightWorld * input.local.x + input.upWorld * input.local.y) * radius
      + normalize(input.viewDir) * zOffset;
    let clip = camera.viewProjection * vec4<f32>(worldPos, 1.0);
    output.depth = clip.z / clip.w * 0.5 + 0.5;
  } else {
    output.depth = input.position.z / input.position.w;
  }` : 'output.depth = input.position.z;'}
  output.color = packDepthToRGBA(output.depth);
  return output;
}
`;

  const loopMode = edge.loopMode;
  const routing = edge.routing ?? 'off';
  const routed = routing !== 'off';
  const curved = (usesCurveCoverage(routing) || loopMode);
  const decorated = Boolean(loopMode) || routed || (edge.decoration ?? 'solid') !== 'solid';
  const endpointState = `var sourceState = 0u;
  var targetState = 0u;
  ${edgeUseNodeStateBuffer ? `
  if (track.stateMeta.x == 1u) {
    sourceState = nodeStates.data[sourceId];
    targetState = nodeStates.data[targetId];
  }` : ''}
  if (track.hoverNode.z == 0u && track.hoverNode.x != 0xffffffffu) {
    if (sourceId == track.hoverNode.x) {
      sourceState = sourceState | track.hoverNode.y;
    }
    if (targetId == track.hoverNode.x) {
      targetState = targetState | track.hoverNode.y;
    }
  }`;
  const edgeState = `var state = 0u;
  ${edgeUseStateBuffer ? `
  if (track.stateMeta.y == 1u) {
    state = edgeStates.data[edgeId];
  }` : ''}
  ${splitEdgeStyleBits(edge.decoration, true)}
  if (track.stateMeta.w == 0u && track.hoverEdge.x != 0xffffffffu && edgeId == track.hoverEdge.x) {
    state = state | track.hoverEdge.y;
  }
  if (track.hoverNode.z == 0u && track.hoverEdge.z == 1u && track.hoverNode.x != 0xffffffffu && (sourceId == track.hoverNode.x || targetId == track.hoverNode.x)) {
    state = state | 4u;
  }
  if (track.hoverEdge.w == 1u && (${selectedEndpointExpression(edge.selectedEdgeDirection, 'sourceState', 'targetState')} & 2u) != 0u) {
    state = state | 2u;
  }
  ${edge.discard ? `let virtualHover = (track.stateMeta.w != 0u && track.hoverEdge.x == edgeId)
    || (track.hoverNode.z != 0u && track.hoverEdge.z == 1u && (sourceId == track.hoverNode.x || targetId == track.hoverNode.x));
  if ((state & track.discardStyle.y) != 0u || (state == 0u && track.edgeNoStateScale.w > 0.5) || (track.discardStyle.w != 0u && virtualHover)) {
    var hidden: EdgeLineVertexOutput; hidden.position = vec4<f32>(2.0, 2.0, 2.0, 1.0); return hidden;
  }` : ''}`;

  const edgeWGSL = /* wgsl */ `
${COMMON}

${decorated ? edgeQuadFunction(true, routing, loopMode) + edgeCoverageFunction(true, routing, loopMode) : ''}
struct EdgeLineVertexOutput {
  ${decorated ? '@location(1) decoLocal: vec4<f32>,' : ''}
  ${curved ? '@location(2) curve: vec4<f32>,' : ''}
  @builtin(position) position : vec4<f32>,
  @location(0) @interpolate(flat) encoded : u32,
};

struct EdgeQuadInput {
  @location(0) corner : vec2<f32>,
  @builtin(instance_index) instance : u32,
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<uniform> globals : Globals;
@group(0) @binding(2) var<storage, read> edgeIndices : U32Data;
@group(0) @binding(3) var<storage, read> edgeEndpoints : U32PairData;
@group(0) @binding(4) var<storage, read> nodePositions : F32Data;
${edgeUseWidthBuffer && edgeWidthSource === 'edge' ? '@group(0) @binding(5) var<storage, read> edgeWidths : F32PairData;' : ''}
${edgeUseEndpointSizeBuffer && edgeEndpointSizeSource === 'edge' ? '@group(0) @binding(6) var<storage, read> edgeEndpointSizes : F32PairData;' : ''}
${edgeUseWidthBuffer && edgeWidthSource === 'node' ? '@group(0) @binding(7) var<storage, read> nodeWidthSource : F32Data;' : ''}
${edgeUseEndpointSizeBuffer && edgeEndpointSizeSource === 'node' ? '@group(0) @binding(8) var<storage, read> nodeEndpointSizeSource : F32Data;' : ''}
${edgeTrackedMode === 'int' ? '@group(0) @binding(9) var<storage, read> edgeTrackedInt : I32Data;' : ''}
${edgeTrackedMode === 'uint' ? '@group(0) @binding(10) var<storage, read> edgeTrackedUint : U32Data;' : ''}
${edgeUseNodeStateBuffer ? '@group(0) @binding(11) var<storage, read> nodeStates : U32Data;' : ''}
${edgeUseStateBuffer ? '@group(0) @binding(12) var<storage, read> edgeStates : U32Data;' : ''}
@group(0) @binding(13) var<uniform> track : TrackConfig;

fn edgeEncoded(edgeId: u32) -> u32 {
  return ${EDGE_TRACKED_EXPR};
}

fn loadPos(nodeId: u32) -> vec3<f32> {
  let base = nodeId * 3u;
  return vec3<f32>(
    nodePositions.data[base + 0u],
    nodePositions.data[base + 1u],
    nodePositions.data[base + 2u],
  );
}

fn edgeWidthPair(edgeId: u32, sourceId: u32, targetId: u32) -> vec2<f32> {
  return ${EDGE_WIDTH_PAIR_EXPR};
}

fn edgeEndpointSizePair(edgeId: u32, sourceId: u32, targetId: u32) -> vec2<f32> {
  return ${EDGE_ENDPOINT_SIZE_PAIR_EXPR};
}

@vertex
fn edgeVertex(@builtin(vertex_index) vertexIndex : u32, @builtin(instance_index) instance : u32) -> EdgeLineVertexOutput {
  let edgeId = edgeIndices.data[instance];
  let endpoints = edgeEndpoints.data[edgeId];
  let sourceId = endpoints.x;
  let targetId = endpoints.y;
  ${edge.discard ? endpointState + '\n' + edgeState : ''}
  let sourcePos = loadPos(sourceId);
  let targetPos = loadPos(targetId);
  let dirRaw = targetPos - sourcePos;
  let dirLen = max(length(dirRaw), 1e-5);
  let dir = dirRaw / vec3<f32>(dirLen);
  let endpointPair = edgeEndpointSizePair(edgeId, sourceId, targetId);
  let semanticScale = semanticZoomScale(camera, globals);
  let startRadius = max(globals.nodeSize.x + globals.nodeSize.y * endpointPair.x, 0.0) * 0.5 * semanticScale;
  let endRadius = max(globals.nodeSize.x + globals.nodeSize.y * endpointPair.y, 0.0) * 0.5 * semanticScale;
  let trimStart = startRadius * globals.edgeTrim;
  let trimEnd = endRadius * globals.edgeTrim;
  let startPos = sourcePos + dir * trimStart;
  let endPos = targetPos - dir * trimEnd;
  let pos = select(startPos, endPos, (vertexIndex & 1u) == 1u);
  var output : EdgeLineVertexOutput;
  output.position = camera.viewProjection * vec4<f32>(pos, 1.0);
  output.encoded = edgeEncoded(edgeId);
  return output;
}

@vertex
fn edgeQuadVertex(input : EdgeQuadInput) -> EdgeLineVertexOutput {
  let edgeId = edgeIndices.data[input.instance];
  let endpoints = edgeEndpoints.data[edgeId];
  let sourceId = endpoints.x;
  let targetId = endpoints.y;
  let sourcePos = loadPos(sourceId);
  let targetPos = loadPos(targetId);
  let dirRaw = targetPos - sourcePos;
  let dirLenWorld = max(length(dirRaw), 1e-5);
  let dir = dirRaw / vec3<f32>(dirLenWorld);
  ${endpointState}
  let endpointPair = edgeEndpointSizePair(edgeId, sourceId, targetId);
  let semanticScale = semanticZoomScale(camera, globals);
  var startSizeMul = 1.0;
  var endSizeMul = 1.0;
  if (sourceState == 0u) {
    startSizeMul = startSizeMul * track.nodeNoStateScale.x;
  } else {
    for (var i = 0u; i < ${TRACK_STATE_SLOTS}u; i = i + 1u) {
      if (i >= track.stateMeta.z) {
        break;
      }
      if (((sourceState >> i) & 1u) == 1u) {
        startSizeMul = startSizeMul * track.nodeStateScale[i].x;
      }
    }
  }
  if (targetState == 0u) {
    endSizeMul = endSizeMul * track.nodeNoStateScale.x;
  } else {
    for (var i = 0u; i < ${TRACK_STATE_SLOTS}u; i = i + 1u) {
      if (i >= track.stateMeta.z) {
        break;
      }
      if (((targetState >> i) & 1u) == 1u) {
        endSizeMul = endSizeMul * track.nodeStateScale[i].x;
      }
    }
  }
  let startRadius = max((globals.nodeSize.x + globals.nodeSize.y * endpointPair.x) * startSizeMul, 0.0) * 0.5 * semanticScale;
  let endRadius = max((globals.nodeSize.x + globals.nodeSize.y * endpointPair.y) * endSizeMul, 0.0) * 0.5 * semanticScale;
  let trimStart = startRadius * globals.edgeTrim;
  let trimEnd = endRadius * globals.edgeTrim;
  let startPos = sourcePos + dir * trimStart;
  let endPos = targetPos - dir * trimEnd;
  let segmentMix = clamp(input.corner.x, 0.0, 1.0);
  let widthPair = edgeWidthPair(edgeId, sourceId, targetId);
  ${edgeState}
  var widthMul = 1.0;
  if (state == 0u) {
    widthMul = widthMul * track.edgeNoStateScale.x;
  } else {
    for (var i = 0u; i < ${TRACK_STATE_SLOTS}u; i = i + 1u) {
      if (i >= track.stateMeta.z) {
        break;
      }
      if (((state >> i) & 1u) == 1u) {
        widthMul = widthMul * track.edgeStateScale[i].x;
      }
    }
  }
  let width = max((globals.edgeWidth.x + globals.edgeWidth.y * mix(widthPair.x, widthPair.y, segmentMix)) * widthMul, 0.0) * semanticScale;
  let clipStart = camera.viewProjection * vec4<f32>(startPos, 1.0);
  let clipEnd = camera.viewProjection * vec4<f32>(endPos, 1.0);
  let ndcStart = clipStart.xy / clipStart.w;
  let ndcEnd = clipEnd.xy / clipEnd.w;
  let ndcDir = ndcEnd - ndcStart;
  let dirLen = max(length(ndcDir), 1e-5);
  let perp = vec2<f32>(-ndcDir.y, ndcDir.x) / dirLen;
  let halfWidth = max(width, 1e-3) * 0.5;
  let pixelToNdc = vec2<f32>(2.0 / max(camera.viewport.x, 1.0), 2.0 / max(camera.viewport.y, 1.0));
  let offsetNdc = perp * halfWidth * pixelToNdc;
  var clipPos = mix(clipStart, clipEnd, segmentMix);
  clipPos = vec4<f32>(clipPos.xy + offsetNdc * input.corner.y * 1.5, clipPos.z, clipPos.w);
  var output : EdgeLineVertexOutput;
  ${decorated ? `let style = ${edgeStyleExpression(edge.decoration, 'edgeId')};
  let trims = vec2<f32>(startRadius * globals.edgeTrim, select(endRadius * globals.edgeTrim, endRadius, (style & 2u) != 0u));
  var widths = max(vec2<f32>(globals.edgeWidth.x) + globals.edgeWidth.y * widthPair, vec2<f32>(0.0)) * widthMul * semanticScale;
  ${edge.widthClamp ? 'widths = min(widths, vec2<f32>(startRadius, endRadius) * 2.0);' : ''}
  let quad = decoratedQuad(camera.viewProjection * vec4<f32>(sourcePos, 1.0), camera.viewProjection * vec4<f32>(targetPos, 1.0),
    camera.viewProjection * vec4<f32>(normalize(camera.up.xyz), 0.0), camera.viewport.xy / max(camera.up.w, 1e-6), input.corner, widths, trims, style, globals.arrowConfig${edgeRoutingArguments(routing, true, 'edgeId', 'vec2<f32>(startRadius, endRadius)', 'track.hoverNode.w', loopMode)});
  output.position = quad.clip;
  output.decoLocal = quad.local;
  ${curved ? 'output.curve = quad.curve;' : ''}` : 'output.position = clipPos;'}
  output.encoded = edgeEncoded(edgeId);
  return output;
}

@fragment
fn edgeFragment(input : EdgeLineVertexOutput) -> @location(0) ${EDGE_COLOR_TYPE} {
  ${decorated ? `if (!edgeCovered(input.decoLocal${curved ? ', input.curve' : ''})) { discard; }` : ''}
  let encoded = input.encoded;
  ${ENCODE_OUT_FN}
}

@fragment
fn edgeDepthFragment(input : EdgeLineVertexOutput) -> @location(0) vec4<f32> {
  ${decorated ? `if (!edgeCovered(input.decoLocal${curved ? ', input.curve' : ''})) { discard; }` : ''}
  return packDepthToRGBA(input.position.z / input.position.w);
}
`;

  return { nodeWGSL, edgeWGSL };
}

const DEFAULT_SOURCES = createAttributeWebGPUSources();
export const NODE_ATTRIBUTE_WGSL = DEFAULT_SOURCES.nodeWGSL;
export const EDGE_ATTRIBUTE_WGSL = DEFAULT_SOURCES.edgeWGSL;
