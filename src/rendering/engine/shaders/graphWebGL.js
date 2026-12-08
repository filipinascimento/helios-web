import { selectedEndpointExpression } from './selectedEndpoint.js';
import { usesCurveCoverage, usesEdgeLanes, edgeRoutingArguments, edgeCoverageFunction, edgeQuadFunction, edgeStyleExpression, splitEdgeStyleBits } from './edgeDecoration.js';
import { nodeVertexRadius, nodeRenderStyleDeclaration, usesShapeIndex, assignNodeShapeIndex, nodeContourDistance, nodeContourFunction } from './nodeContour.js';

function resolveNodeOptions(options = {}) {
  const node = options?.node && typeof options.node === 'object' ? options.node : {};
  const mode = (value) => (value === 'uniform' ? 'uniform' : 'buffer');
  return {
    shape: node.shape ?? 'circle',
    color: mode(node.color),
    size: mode(node.size),
    outline: mode(node.outline),
    outlineColor: mode(node.outlineColor),
    shading: node.shading === true,
    cameraMode: node.cameraMode ?? 'dynamic',
  };
}

function resolveEdgeOptions(options = {}) {
  const edge = options?.edge && typeof options.edge === 'object' ? options.edge : {};
  const channel = (entry, fallbackSource = 'edge') => ({
    mode: entry?.mode === 'uniform' ? 'uniform' : 'buffer',
    source: entry?.source === 'node' ? 'node' : fallbackSource,
    endpoints: (entry?.endpoints === 'source' || entry?.endpoints === 'from')
      ? 'source'
      : ((entry?.endpoints === 'destination' || entry?.endpoints === 'target' || entry?.endpoints === 'to')
        ? 'destination'
        : 'both'),
  });
  return {
    decoration: edge.decoration ?? 'solid',
    routing: edge.routing ?? 'off',
    loopMode: edge.loopMode,
    color: channel(edge.color, 'edge'),
    width: channel(edge.width, 'edge'),
    opacity: channel(edge.opacity, 'edge'),
    endpointSize: channel(edge.endpointSize, 'edge'),
    shading: edge.shading === true,
    fastPath: edge.fastPath === true,
    cameraMode: edge.cameraMode === '2d' ? '2d' : (edge.cameraMode === '3d' ? '3d' : 'dynamic'),
    semanticZoom: edge.semanticZoom !== false,
    trim: edge.trim !== false,
    widthClampToNodeDiameter: edge.widthClampToNodeDiameter !== false,
    edgeState: edge.edgeState !== false,
    endpointState: edge.endpointState !== false,
    propagateHoveredNodeToEdges: edge.propagateHoveredNodeToEdges === true,
    propagateSelectedNodesToEdges: edge.propagateSelectedNodesToEdges === true,
    selectedEdgeDirection: edge.selectedEdgeDirection,
  };
}

const PACK_DEPTH_GLSL = /* glsl */ `
vec4 packDepthToRGBA(const in float v) {
  const vec4 bitShift = vec4(256.0 * 256.0 * 256.0, 256.0 * 256.0, 256.0, 1.0);
  const vec4 bitMask = vec4(0.0, 1.0 / 256.0, 1.0 / 256.0, 1.0 / 256.0);
  vec4 res = fract(v * bitShift);
  res -= res.xxyz * bitMask;
  return res;
}`;

export function createGraphWebGLSources(options = {}) {
  const node = resolveNodeOptions(options);
  const edge = resolveEdgeOptions(options);
  const stateSlots = Math.max(1, Math.min(32, Number(options?.stateSlots) || 4));
  const forceVisibilityBoost = 1000.0;

  const nodeIs2D = node.cameraMode === '2d';
  const nodeColorBuffer = node.color !== 'uniform';
  const nodeSizeBuffer = node.size !== 'uniform';
  const nodeOutlineBuffer = node.outline !== 'uniform';
  const nodeOutlineColorBuffer = node.outlineColor !== 'uniform';

  const edgeColorSourceNode = edge.color.source === 'node';
  const edgeWidthSourceNode = edge.width.source === 'node';
  const edgeOpacitySourceNode = edge.opacity.source === 'node';
  const edgeEndpointSizeSourceNode = edge.endpointSize.source === 'node';
  const edgeColorBuffer = edge.color.mode !== 'uniform' && !edgeColorSourceNode;
  const edgeWidthBuffer = edge.width.mode !== 'uniform' && !edgeWidthSourceNode;
  const edgeOpacityBuffer = edge.opacity.mode !== 'uniform' && !edgeOpacitySourceNode;
  const edgeEndpointSizeBuffer = edge.endpointSize.mode !== 'uniform' && !edgeEndpointSizeSourceNode;

  const edgeColorEndpoints = edge.color.endpoints === 'source' ? 1 : (edge.color.endpoints === 'destination' ? 2 : 0);
  const edgeWidthEndpoints = edge.width.endpoints === 'source' ? 1 : (edge.width.endpoints === 'destination' ? 2 : 0);
  const edgeOpacityEndpoints = edge.opacity.endpoints === 'source' ? 1 : (edge.opacity.endpoints === 'destination' ? 2 : 0);
  const edgeEndpointSizeEndpoints = edge.endpointSize.endpoints === 'source'
    ? 1
    : (edge.endpointSize.endpoints === 'destination' ? 2 : 0);
  const loopMode = edge.loopMode;
  const routing = edge.routing;
  const decorated = Boolean(loopMode) || routing !== 'off' || edge.decoration !== 'solid';
  const fastEdgePath = edge.fastPath === true;
  const billboard = node.shape !== 'circle';
  const nodeShadingEnabled = node.shading === true;
  const edgeShadingEnabled = !fastEdgePath && edge.shading === true;
  const edgeCameraMode = edge.cameraMode;
  const edgeSemanticZoomEnabled = !fastEdgePath && edge.semanticZoom === true;
  const edgeTrimEnabled = !fastEdgePath && edge.trim === true;
  const edgeWidthClampToNodeDiameter = !fastEdgePath && edge.widthClampToNodeDiameter === true;
  const edgeEndpointGeometryEnabled = edgeTrimEnabled || edgeWidthClampToNodeDiameter;
  const edgeStateEnabled = !fastEdgePath && edge.edgeState === true;
  const edgeEndpointStateEnabled = !fastEdgePath
    && (edge.endpointState === true || edge.propagateSelectedNodesToEdges === true)
    && (edgeEndpointGeometryEnabled || edge.propagateSelectedNodesToEdges === true);

  const nodeColorDecl = nodeColorBuffer
    ? `
uniform sampler2D u_nodeColors;
uniform int u_hasNodeColors;`
    : '';
  const nodeSizeDecl = nodeSizeBuffer
    ? `
uniform sampler2D u_nodeSizes;
uniform int u_hasNodeSizes;`
    : '';
  const nodeOutlineDecl = nodeOutlineBuffer
    ? `
uniform sampler2D u_nodeOutlineWidths;
uniform int u_hasNodeOutlineWidths;`
    : '';
  const nodeOutlineColorDecl = nodeOutlineColorBuffer
    ? `
uniform sampler2D u_nodeOutlineColors;
uniform int u_hasNodeOutlineColors;`
    : '';

const nodeFetchColor = nodeColorBuffer
    ? `
vec4 fetchNodeColor(uint id) {
  if (u_hasNodeColors == 0) return u_defaultNodeColor;
  return texelFetch(u_nodeColors, textureCoord(u_nodeColors, id), 0);
}`
    : `
vec4 fetchNodeColor(uint id) {
  return u_defaultNodeColor;
}`;

  const nodeFetchSize = nodeSizeBuffer
    ? `
float fetchNodeSize(uint id) {
  if (u_hasNodeSizes == 0) return u_defaultNodeSize;
  return texelFetch(u_nodeSizes, textureCoord(u_nodeSizes, id), 0).x;
}`
    : `
float fetchNodeSize(uint id) {
  return u_defaultNodeSize;
}`;

  const nodeFetchOutline = nodeOutlineBuffer
    ? `
float fetchNodeOutlineWidth(uint id) {
  if (u_hasNodeOutlineWidths == 0) return u_nodeOutline;
  return texelFetch(u_nodeOutlineWidths, textureCoord(u_nodeOutlineWidths, id), 0).x;
}`
    : `
float fetchNodeOutlineWidth(uint id) {
  return u_nodeOutline;
}`;

  const nodeFetchOutlineColor = nodeOutlineColorBuffer
    ? `
vec4 fetchNodeOutlineColor(uint id) {
  if (u_hasNodeOutlineColors == 0) return u_outlineColor;
  return texelFetch(u_nodeOutlineColors, textureCoord(u_nodeOutlineColors, id), 0);
}`
    : `
vec4 fetchNodeOutlineColor(uint id) {
  return u_outlineColor;
}`;

  const nodeFetchState = `
uint fetchNodeState(uint id) {
  if (u_hasNodeStates == 0) return 0u;
  return texelFetch(u_nodeStates, textureCoord(u_nodeStates, id), 0).x;
}`;

  const edgeColorDecl = edgeColorBuffer
    ? `
uniform sampler2D u_edgeColors;
uniform int u_hasEdgeColors;`
    : '';
  const edgeOpacityDecl = edgeOpacityBuffer
    ? `
uniform sampler2D u_edgeOpacities;
uniform int u_hasEdgeOpacities;`
    : '';
  const edgeWidthDecl = edgeWidthBuffer
    ? `
uniform sampler2D u_edgeWidths;
uniform int u_hasEdgeWidths;`
    : '';
  const edgeEndpointSizeDecl = edgeEndpointSizeBuffer
    ? `
uniform sampler2D u_edgeEndpointSizes;
uniform int u_hasEdgeEndpointSizes;`
    : '';

  const edgeFetchColor = edgeColorBuffer
    ? `
vec4 fetchEdgeColor(uint id, bool target) {
  if (u_hasEdgeColors == 0) return target ? u_defaultEdgeColorEnd : u_defaultEdgeColorStart;
  int offset = int(id) * 2 + (target ? 1 : 0);
  return texelFetch(u_edgeColors, textureCoord(u_edgeColors, uint(offset)), 0);
}`
    : `
vec4 fetchEdgeColor(uint id, bool target) {
  return target ? u_defaultEdgeColorEnd : u_defaultEdgeColorStart;
}`;

  const edgeFetchOpacity = edgeOpacityBuffer
    ? `
vec2 fetchEdgeOpacityPair(uint edgeId) {
  if (u_hasEdgeOpacities == 0) return u_defaultEdgeOpacity;
  return texelFetch(u_edgeOpacities, textureCoord(u_edgeOpacities, edgeId), 0).xy;
}`
    : `
vec2 fetchEdgeOpacityPair(uint edgeId) {
  return u_defaultEdgeOpacity;
}`;

  const edgeFetchWidth = edgeWidthBuffer
    ? `
vec2 fetchEdgeWidthPair(uint edgeId) {
  if (u_hasEdgeWidths == 0) return u_defaultEdgeWidth;
  return texelFetch(u_edgeWidths, textureCoord(u_edgeWidths, edgeId), 0).xy;
}`
    : `
vec2 fetchEdgeWidthPair(uint edgeId) {
  return u_defaultEdgeWidth;
}`;

  const edgeFetchEndpointSize = edgeEndpointSizeBuffer
    ? `
vec2 fetchEdgeEndpointSizePair(uint edgeId) {
  if (u_hasEdgeEndpointSizes == 0) return u_defaultEdgeEndpointSize;
  return texelFetch(u_edgeEndpointSizes, textureCoord(u_edgeEndpointSizes, edgeId), 0).xy;
}`
    : `
vec2 fetchEdgeEndpointSizePair(uint edgeId) {
  return u_defaultEdgeEndpointSize;
}`;

  const edgeColorNodeBlock = edgeColorSourceNode
    ? `
  vec4 nodeSourceColor = fetchNodeColor(sourceId);
  vec4 nodeTargetColor = fetchNodeColor(targetId);
  if (${edgeColorEndpoints} == 1) {
    sourceColor = nodeSourceColor;
    targetColor = nodeSourceColor;
  } else if (${edgeColorEndpoints} == 2) {
    sourceColor = nodeTargetColor;
    targetColor = nodeTargetColor;
  } else {
    sourceColor = nodeSourceColor;
    targetColor = nodeTargetColor;
  }`
    : '';

  const TEXTURE_INDEX_HELPERS = `
ivec2 textureCoord(sampler2D tex, uint index) {
  ivec2 size = textureSize(tex, 0);
  int width = max(size.x, 1);
  int i = int(index);
  return ivec2(i % width, i / width);
}

ivec2 textureCoord(usampler2D tex, uint index) {
  ivec2 size = textureSize(tex, 0);
  int width = max(size.x, 1);
  int i = int(index);
  return ivec2(i % width, i / width);
}`;

  const edgeStateUniformDecl = edgeStateEnabled
    ? `
uniform usampler2D u_edgeStates;
uniform int u_hasEdgeStates;
uniform uint u_hoverEdgeIndex;
uniform uint u_hoverEdgeState;
uniform uint u_hoverEdgeIsVirtual;
${edge.propagateHoveredNodeToEdges ? 'uniform uint u_hoverNodeIndex;\nuniform uint u_hoverNodeIsVirtual;\n' : ''}uniform uint u_edgeStateForceMaxAlphaMask;
uniform vec4 u_edgeHoverScale;
uniform vec4 u_edgeHoverColorMul;
uniform vec4 u_edgeHoverColorAdd;
uniform vec4 u_edgeNoStateScale;
uniform vec4 u_edgeNoStateColorMul;
uniform vec4 u_edgeNoStateColorAdd;
uniform vec4 u_edgeStateScale[${stateSlots}];
uniform vec4 u_edgeStateColorMul[${stateSlots}];
uniform vec4 u_edgeStateColorAdd[${stateSlots}];`
    : '';

  const edgeStateFetch = edgeStateEnabled
    ? `
uint fetchEdgeState(uint id) {
  if (u_hasEdgeStates == 0) return 0u;
  return texelFetch(u_edgeStates, textureCoord(u_edgeStates, id), 0).x;
}`
    : '';

  const edgeLineStateBlock = edgeStateEnabled
    ? `
  uint state = fetchEdgeState(a_edgeId);
  ${splitEdgeStyleBits(edge.decoration, false)}
  uvec2 endpointStatePair = ${edgeEndpointStateEnabled ? 'fetchEdgeEndpointStatePair(sourceId, targetId)' : 'uvec2(0u, 0u)'};
  if (u_hoverEdgeIndex != 4294967295u && a_edgeId == u_hoverEdgeIndex) {
    if (u_hoverEdgeIsVirtual == 0u) state |= u_hoverEdgeState;
  }
  ${edge.propagateHoveredNodeToEdges
    ? `
  if (u_hoverNodeIndex != 4294967295u && (sourceId == u_hoverNodeIndex || targetId == u_hoverNodeIndex)) {
    if (u_hoverNodeIsVirtual == 0u) state |= 4u;
  }`
    : ''}
  ${edge.propagateSelectedNodesToEdges
    ? `
  if ((${selectedEndpointExpression(edge.selectedEdgeDirection)} & 2u) != 0u) {
    state |= 2u;
  }`
    : ''}
  bool forceMaxAlpha = (state & u_edgeStateForceMaxAlphaMask) != 0u;
  float opacityMul = 1.0;
  vec3 rgbMul = vec3(1.0);
  vec3 rgbAdd = vec3(0.0);
  uint discardFlag = 0u;
  bool virtualHover = (u_hoverEdgeIndex != 4294967295u && a_edgeId == u_hoverEdgeIndex && u_hoverEdgeIsVirtual != 0u)${edge.propagateHoveredNodeToEdges ? ' || (u_hoverNodeIndex != 4294967295u && (sourceId == u_hoverNodeIndex || targetId == u_hoverNodeIndex) && u_hoverNodeIsVirtual != 0u)' : ''};
  if (state == 0u) {
    vec4 scale = u_edgeNoStateScale;
    opacityMul *= scale.y;
    rgbMul *= u_edgeNoStateColorMul.rgb;
    rgbAdd += u_edgeNoStateColorAdd.rgb;
    discardFlag = uint(scale.w > 0.5);
  } else {
    for (int i = 0; i < ${stateSlots}; i += 1) {
      float enabled = float((state >> uint(i)) & 1u);
      vec4 scale = u_edgeStateScale[i];
      opacityMul *= mix(1.0, scale.y, enabled);
      rgbMul *= mix(vec3(1.0), u_edgeStateColorMul[i].rgb, enabled);
      rgbAdd += u_edgeStateColorAdd[i].rgb * enabled;
      discardFlag |= uint((scale.w > 0.5) && (enabled > 0.5));
    }
  }
  if (virtualHover) {
    vec4 scale = u_edgeHoverScale;
    opacityMul *= scale.y;
    rgbMul *= u_edgeHoverColorMul.rgb;
    rgbAdd += u_edgeHoverColorAdd.rgb;
    discardFlag |= uint(scale.w > 0.5);
    forceMaxAlpha = forceMaxAlpha || (u_edgeHoverColorMul.a > 1.5);
  }`
    : `
  bool forceMaxAlpha = false;
  float opacityMul = 1.0;
  vec3 rgbMul = vec3(1.0);
  vec3 rgbAdd = vec3(0.0);
  uint discardFlag = 0u;`;

  const edgeQuadStateBlock = edgeStateEnabled
    ? `
  uint state = fetchEdgeState(a_edgeId);
  ${splitEdgeStyleBits(edge.decoration, false)}
  uvec2 endpointStatePair = ${edgeEndpointStateEnabled ? 'fetchEdgeEndpointStatePair(sourceId, targetId)' : 'uvec2(0u, 0u)'};
  if (u_hoverEdgeIndex != 4294967295u && a_edgeId == u_hoverEdgeIndex) {
    if (u_hoverEdgeIsVirtual == 0u) state |= u_hoverEdgeState;
  }
  ${edge.propagateHoveredNodeToEdges
    ? `
  if (u_hoverNodeIndex != 4294967295u && (sourceId == u_hoverNodeIndex || targetId == u_hoverNodeIndex)) {
    if (u_hoverNodeIsVirtual == 0u) state |= 4u;
  }`
    : ''}
  ${edge.propagateSelectedNodesToEdges
    ? `
  if ((${selectedEndpointExpression(edge.selectedEdgeDirection)} & 2u) != 0u) {
    state |= 2u;
  }`
    : ''}
  bool forceMaxAlpha = (state & u_edgeStateForceMaxAlphaMask) != 0u;
  float widthMul = 1.0;
  float opacityMul = 1.0;
  vec3 rgbMul = vec3(1.0);
  vec3 rgbAdd = vec3(0.0);
  uint discardFlag = 0u;
  bool virtualHover = (u_hoverEdgeIndex != 4294967295u && a_edgeId == u_hoverEdgeIndex && u_hoverEdgeIsVirtual != 0u)${edge.propagateHoveredNodeToEdges ? ' || (u_hoverNodeIndex != 4294967295u && (sourceId == u_hoverNodeIndex || targetId == u_hoverNodeIndex) && u_hoverNodeIsVirtual != 0u)' : ''};
  if (state == 0u) {
    vec4 scale = u_edgeNoStateScale;
    widthMul *= scale.x;
    opacityMul *= scale.y;
    rgbMul *= u_edgeNoStateColorMul.rgb;
    rgbAdd += u_edgeNoStateColorAdd.rgb;
    discardFlag = uint(scale.w > 0.5);
  } else {
    for (int i = 0; i < ${stateSlots}; i += 1) {
      float enabled = float((state >> uint(i)) & 1u);
      vec4 scale = u_edgeStateScale[i];
      widthMul *= mix(1.0, scale.x, enabled);
      opacityMul *= mix(1.0, scale.y, enabled);
      rgbMul *= mix(vec3(1.0), u_edgeStateColorMul[i].rgb, enabled);
      rgbAdd += u_edgeStateColorAdd[i].rgb * enabled;
      discardFlag |= uint((scale.w > 0.5) && (enabled > 0.5));
    }
  }
  if (virtualHover) {
    vec4 scale = u_edgeHoverScale;
    widthMul *= scale.x;
    opacityMul *= scale.y;
    rgbMul *= u_edgeHoverColorMul.rgb;
    rgbAdd += u_edgeHoverColorAdd.rgb;
    discardFlag |= uint(scale.w > 0.5);
    forceMaxAlpha = forceMaxAlpha || (u_edgeHoverColorMul.a > 1.5);
  }`
    : `
  bool forceMaxAlpha = false;
  float widthMul = 1.0;
  float opacityMul = 1.0;
  vec3 rgbMul = vec3(1.0);
  vec3 rgbAdd = vec3(0.0);
  uint discardFlag = 0u;`;

  const edgeEndpointStateUniformDecl = edgeEndpointStateEnabled
    ? `
	uniform usampler2D u_nodeStates;
	uniform int u_hasNodeStates;
	uniform vec4 u_nodeNoStateScale;
	uniform vec4 u_nodeStateScale[${stateSlots}];`
    : '';

  const edgeEndpointStateFetch = edgeEndpointStateEnabled
    ? `
	${nodeFetchState}

	uvec2 fetchEdgeEndpointStatePair(uint sourceId, uint targetId) {
	  return uvec2(fetchNodeState(sourceId), fetchNodeState(targetId));
	}`
    : '';

  const edgeEndpointGeometryBlock = edgeEndpointGeometryEnabled
    ? `
	  uvec2 trimEndpointStatePair = ${edgeEndpointStateEnabled ? 'fetchEdgeEndpointStatePair(sourceId, targetId)' : 'uvec2(0u, 0u)'};
  float startSizeMul = 1.0;
  float endSizeMul = 1.0;
  ${edgeEndpointStateEnabled
    ? `
  if (trimEndpointStatePair.x == 0u) {
    startSizeMul *= u_nodeNoStateScale.x;
  } else {
    for (int i = 0; i < ${stateSlots}; i += 1) {
      float enabledStart = float((trimEndpointStatePair.x >> uint(i)) & 1u);
      float slotMul = u_nodeStateScale[i].x;
      startSizeMul *= mix(1.0, slotMul, enabledStart);
    }
  }
  if (trimEndpointStatePair.y == 0u) {
    endSizeMul *= u_nodeNoStateScale.x;
  } else {
    for (int i = 0; i < ${stateSlots}; i += 1) {
      float enabledEnd = float((trimEndpointStatePair.y >> uint(i)) & 1u);
      float slotMul = u_nodeStateScale[i].x;
      endSizeMul *= mix(1.0, slotMul, enabledEnd);
    }
  }`
    : ''}

  vec2 endpointSizePair = ${edgeEndpointSizeSourceNode
    ? `resolveNodePair(
      u_nodeEndpointSizeSource,
      sourceId,
      targetId,
      u_hasNodeEndpointSizeSource,
      ${edgeEndpointSizeEndpoints},
      u_defaultNodeEndpointSizeSource
    )`
    : 'fetchEdgeEndpointSizePair(a_edgeId)'};
  float semanticScale = ${(!edgeSemanticZoomEnabled || edgeCameraMode === '3d')
    ? '1.0'
    : (edgeCameraMode === '2d'
      ? '((u_semanticZoomExponent > 0.0) ? (1.0 / pow(max(u_zoom2D, 1e-3), u_semanticZoomExponent)) : 1.0)'
      : '((u_is2D == 1 && u_semanticZoomExponent > 0.0) ? (1.0 / pow(max(u_zoom2D, 1e-3), u_semanticZoomExponent)) : 1.0)')};
  float startRadius = max((u_nodeSizeBase + u_nodeSizeScale * endpointSizePair.x) * startSizeMul, 0.0) * 0.5 * semanticScale;
  float endRadius = max((u_nodeSizeBase + u_nodeSizeScale * endpointSizePair.y) * endSizeMul, 0.0) * 0.5 * semanticScale;
  ${edgeTrimEnabled
    ? `
  float trimStart = startRadius * u_edgeEndpointTrim;
  float trimEnd = endRadius * u_edgeEndpointTrim;
  vec3 startPos = sourcePos + dirN * trimStart;
  vec3 endPos = targetPos - dirN * trimEnd;
`
    : `
  vec3 startPos = sourcePos;
  vec3 endPos = targetPos;
`}
`
    : `
  float semanticScale = ${(!edgeSemanticZoomEnabled || edgeCameraMode === '3d')
    ? '1.0'
    : (edgeCameraMode === '2d'
      ? '((u_semanticZoomExponent > 0.0) ? (1.0 / pow(max(u_zoom2D, 1e-3), u_semanticZoomExponent)) : 1.0)'
      : '((u_is2D == 1 && u_semanticZoomExponent > 0.0) ? (1.0 / pow(max(u_zoom2D, 1e-3), u_semanticZoomExponent)) : 1.0)')};
  vec3 startPos = sourcePos;
  vec3 endPos = targetPos;
`;

  const edgeQuadWidthClampBlock = edgeWidthClampToNodeDiameter
    ? `
  float maxSegmentWidth = max(mix(startRadius, endRadius, segmentMix) * 2.0, 0.0);
  width = min(max(width, 0.0), maxSegmentWidth);`
    : '';

  const edgeQuadWidthDirBlock = edgeCameraMode === '2d'
    ? `
  vec3 widthDir = normalize(vec3(-dirN.y, dirN.x, 0.0));`
    : (edgeCameraMode === '3d'
      ? `
  vec3 viewDir = u_cameraPosition - centerPos;
  float viewDirLen = length(viewDir);
  viewDir = viewDirLen > 1e-5 ? (viewDir / viewDirLen) : vec3(0.0, 0.0, 1.0);
  vec3 widthDir = cross(viewDir, dirN);
  float widthDirLen = length(widthDir);
  if (widthDirLen <= 1e-5) {
    vec3 cameraUp = normalize(u_cameraUp);
    widthDir = cross(cameraUp, dirN);
    widthDirLen = length(widthDir);
  }
  if (widthDirLen <= 1e-5) {
    vec3 cameraRight = normalize(u_cameraRight);
    widthDir = cross(dirN, cameraRight);
    widthDirLen = length(widthDir);
  }
  widthDir = widthDirLen > 1e-5 ? (widthDir / widthDirLen) : vec3(0.0, 1.0, 0.0);`
      : `
  vec3 widthDir;
  if (u_is2D == 1) {
    widthDir = normalize(vec3(-dirN.y, dirN.x, 0.0));
  } else {
    vec3 viewDir = u_cameraPosition - centerPos;
    float viewDirLen = length(viewDir);
    viewDir = viewDirLen > 1e-5 ? (viewDir / viewDirLen) : vec3(0.0, 0.0, 1.0);
    widthDir = cross(viewDir, dirN);
    float widthDirLen = length(widthDir);
    if (widthDirLen <= 1e-5) {
      vec3 cameraUp = normalize(u_cameraUp);
      widthDir = cross(cameraUp, dirN);
      widthDirLen = length(widthDir);
    }
    if (widthDirLen <= 1e-5) {
      vec3 cameraRight = normalize(u_cameraRight);
      widthDir = cross(dirN, cameraRight);
      widthDirLen = length(widthDir);
    }
    widthDir = widthDirLen > 1e-5 ? (widthDir / widthDirLen) : vec3(0.0, 1.0, 0.0);
  }`);

  const shadedUniformDecl = `
uniform vec3 u_shadedLightDirection;
uniform vec3 u_shadedLightColor;
uniform vec3 u_shadedAmbientTopColor;
uniform vec3 u_shadedAmbientBottomColor;
uniform vec3 u_shadedSpecularColor;
uniform vec4 u_shadedParams;`;

  const nodeShadingHelper = nodeShadingEnabled
    ? `
vec3 applyNodeShading(vec3 baseColor, vec2 local) {
  float lensqr = dot(local, local);
  vec3 normal = normalize(vec3(local.xy, sqrt(max(1.0 - lensqr, 0.0))));
  vec3 lightDir = normalize(u_shadedLightDirection);
  vec3 ambient = mix(u_shadedAmbientBottomColor, u_shadedAmbientTopColor, normal.z * 0.5 + 0.5) * u_shadedParams.w;
  float diffuse = max(dot(lightDir, normal), 0.0);
  vec3 reflection = reflect(-lightDir, normal);
  float specular = pow(max(dot(vec3(0.0, 0.0, 1.0), reflection), 0.0), max(u_shadedParams.y, 1.0)) * u_shadedParams.x;
  vec3 shaded = baseColor * (ambient + u_shadedLightColor * (diffuse * u_shadedParams.z)) + u_shadedSpecularColor * specular;
  return clamp(shaded, 0.0, 1.0);
}`
    : '';

  const edgeShadingHelper = edgeShadingEnabled
    ? `
vec3 applyEdgeShading(vec3 baseColor, float edgeYInput, vec2 shadeBasis) {
  float edgeY = clamp(edgeYInput, -1.0, 1.0);
  vec2 basis = shadeBasis;
  float basisLen = length(basis);
  basis = basisLen > 1e-5 ? (basis / basisLen) : vec2(0.0, 1.0);
  vec3 normal = normalize(vec3(basis * edgeY, sqrt(max(1.0 - edgeY * edgeY, 0.0))));
  vec3 lightDir = normalize(u_shadedLightDirection);
  vec3 ambient = mix(u_shadedAmbientBottomColor, u_shadedAmbientTopColor, normal.z * 0.5 + 0.5) * u_shadedParams.w;
  float diffuse = max(dot(lightDir, normal), 0.0);
  vec3 reflection = reflect(-lightDir, normal);
  float specular = pow(max(dot(vec3(0.0, 0.0, 1.0), reflection), 0.0), max(u_shadedParams.y, 1.0)) * u_shadedParams.x;
  vec3 shaded = baseColor * (ambient + u_shadedLightColor * (diffuse * u_shadedParams.z)) + u_shadedSpecularColor * specular;
  return clamp(shaded, 0.0, 1.0);
}`
    : '';

  const NODE_VERTEX_SOURCE = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

layout (location = 0) in vec2 a_corner;
layout (location = 1) in uint a_nodeId;

uniform mat4 u_viewProjection;
uniform sampler2D u_nodePositions;${nodeColorDecl}${nodeSizeDecl}${nodeOutlineDecl}${nodeOutlineColorDecl}
uniform sampler2D u_nodePositionsFrom;
uniform float u_nodeInterpolationFactor;
uniform int u_nodeInterpolationEnabled;
uniform vec3 u_cameraPosition;
uniform vec3 u_cameraUp;
uniform vec3 u_cameraRight;
uniform int u_is2D;
uniform float u_zoom2D;
uniform float u_semanticZoomExponent;
uniform vec4 u_defaultNodeColor;
uniform float u_defaultNodeSize;
uniform float u_nodeOpacityBase;
uniform float u_nodeOpacityScale;
uniform float u_nodeSizeBase;
uniform float u_nodeSizeScale;
uniform float u_nodeOutline;
uniform float u_outlineWidthBase;
uniform float u_outlineWidthScale;
uniform vec4 u_outlineColor;
uniform usampler2D u_nodeStates;
uniform int u_hasNodeStates;
uniform uint u_hoverNodeIndex;
uniform uint u_hoverNodeState;
uniform uint u_hoverNodeIsVirtual;
uniform uint u_nodeStateForceMaxAlphaMask;
uniform vec4 u_nodeHoverScale;
uniform vec4 u_nodeHoverColorMul;
uniform vec4 u_nodeHoverColorAdd;
uniform vec4 u_nodeNoStateScale;
uniform vec4 u_nodeNoStateColorMul;
uniform vec4 u_nodeNoStateColorAdd;
uniform vec4 u_nodeStateScale[${stateSlots}];
uniform vec4 u_nodeStateColorMul[${stateSlots}];
uniform vec4 u_nodeStateColorAdd[${stateSlots}];

out vec4 v_color;
${nodeRenderStyleDeclaration(node.shape, false)}
${usesShapeIndex(node.shape) ? 'flat out highp uint v_shapeIndex;' : ''}
out vec2 v_local;
out vec4 v_outlineColor;
out float v_outlineThreshold;
${nodeIs2D ? '' : `out vec3 v_centerWorld;
out vec3 v_rightWorld;
out vec3 v_upWorld;
out vec3 v_viewDir;
out float v_radius;`}
flat out uint v_discardFlag;
${TEXTURE_INDEX_HELPERS}

vec3 fetchNodePos(uint id) {
  vec3 toPos = texelFetch(u_nodePositions, textureCoord(u_nodePositions, id), 0).xyz;
  if (u_nodeInterpolationEnabled == 0) return toPos;
  vec3 fromPos = texelFetch(u_nodePositionsFrom, textureCoord(u_nodePositionsFrom, id), 0).xyz;
  float t = clamp(u_nodeInterpolationFactor, 0.0, 1.0);
  return mix(fromPos, toPos, t);
}
${nodeFetchColor}
${nodeFetchSize}
${nodeFetchOutline}
${nodeFetchOutlineColor}
${nodeFetchState}

void main() {
  uint state = fetchNodeState(a_nodeId);
  if (u_hoverNodeIndex != 4294967295u && a_nodeId == u_hoverNodeIndex) {
    if (u_hoverNodeIsVirtual == 0u) state |= u_hoverNodeState;
  }
  bool forceMaxAlpha = (state & u_nodeStateForceMaxAlphaMask) != 0u;
  float sizeMul = 1.0;
  float opacityMul = 1.0;
  float outlineMul = 1.0;
  vec3 rgbMul = vec3(1.0);
  vec3 rgbAdd = vec3(0.0);
  uint discardFlag = 0u;
  bool virtualHover = u_hoverNodeIndex != 4294967295u && a_nodeId == u_hoverNodeIndex && u_hoverNodeIsVirtual != 0u;
  if (state == 0u) {
    vec4 scale = u_nodeNoStateScale;
    sizeMul *= scale.x;
    opacityMul *= scale.y;
    outlineMul *= scale.z;
    rgbMul *= u_nodeNoStateColorMul.rgb;
    rgbAdd += u_nodeNoStateColorAdd.rgb;
    discardFlag = uint(scale.w > 0.5);
  } else {
    for (int i = 0; i < ${stateSlots}; i += 1) {
      float enabled = float((state >> uint(i)) & 1u);
      vec4 scale = u_nodeStateScale[i];
      sizeMul *= mix(1.0, scale.x, enabled);
      opacityMul *= mix(1.0, scale.y, enabled);
      outlineMul *= mix(1.0, scale.z, enabled);
      rgbMul *= mix(vec3(1.0), u_nodeStateColorMul[i].rgb, enabled);
      rgbAdd += u_nodeStateColorAdd[i].rgb * enabled;
      discardFlag |= uint((scale.w > 0.5) && (enabled > 0.5));
    }
  }
  if (virtualHover) {
    vec4 scale = u_nodeHoverScale;
    sizeMul *= scale.x;
    opacityMul *= scale.y;
    outlineMul *= scale.z;
    rgbMul *= u_nodeHoverColorMul.rgb;
    rgbAdd += u_nodeHoverColorAdd.rgb;
    discardFlag |= uint(scale.w > 0.5);
    forceMaxAlpha = forceMaxAlpha || (u_nodeHoverColorMul.a > 1.5);
  }
  v_discardFlag = discardFlag;
  if (discardFlag != 0u) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  vec3 position = fetchNodePos(a_nodeId);
  float semanticScale = (u_is2D == 1 && u_semanticZoomExponent > 0.0)
    ? (1.0 / pow(max(u_zoom2D, 1e-3), u_semanticZoomExponent))
    : 1.0;
  float rawSize = fetchNodeSize(a_nodeId);
  float baseSize = (u_nodeSizeBase + u_nodeSizeScale * rawSize) * sizeMul;
  float rawOutline = fetchNodeOutlineWidth(a_nodeId);
  float outlineWidth = max(0.0, (u_outlineWidthBase + u_outlineWidthScale * rawOutline) * outlineMul);
  float fullSize = max(0.0, baseSize + outlineWidth) * semanticScale;
  float semanticOutlineWidth = outlineWidth * semanticScale;
  ${nodeVertexRadius(node.shape, 'fullSize', 'a_nodeId', false)}

  ${nodeIs2D ? `vec3 right = normalize(u_cameraRight);
  vec3 up = normalize(u_cameraUp);` : `vec3 right = u_cameraRight;
  vec3 up = u_cameraUp;
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  if (u_is2D == 1) {
    right = normalize(right);
    up = normalize(up);
  } else {
    viewDir = u_cameraPosition - position;
    float viewLen = length(viewDir);
    viewDir = viewLen > 1e-5 ? viewDir / viewLen : vec3(0.0, 0.0, 1.0);
    right = u_cameraRight - viewDir * dot(u_cameraRight, viewDir);
    float rightLen = length(right);
    right = rightLen > 1e-5 ? right / rightLen : normalize(cross(u_cameraUp, viewDir));
    up = normalize(cross(viewDir, right));
  }`}
  vec3 world = position + (right * a_corner.x + up * a_corner.y) * radius;
  gl_Position = u_viewProjection * vec4(world, 1.0);

  vec4 baseColor = fetchNodeColor(a_nodeId);
  vec3 rgb = clamp(baseColor.rgb * rgbMul + rgbAdd, 0.0, 1.0);
  float alpha = clamp(u_nodeOpacityBase + u_nodeOpacityScale * baseColor.a, 0.0, 1.0) * opacityMul;
  v_color = vec4(rgb, forceMaxAlpha ? 1.0 : clamp(alpha, 0.0, 1.0));

  vec4 outlineColorIn = fetchNodeOutlineColor(a_nodeId);
  float outlineAlpha = clamp(u_nodeOpacityBase + u_nodeOpacityScale * outlineColorIn.a, 0.0, 1.0) * opacityMul;
  v_outlineColor = vec4(outlineColorIn.rgb, forceMaxAlpha ? 1.0 : clamp(outlineAlpha, 0.0, 1.0));
  v_outlineThreshold = semanticOutlineWidth / max(fullSize, 1e-5);
  ${assignNodeShapeIndex(node.shape, 'v_shapeIndex')}
  v_local = a_corner;
  ${nodeIs2D ? '' : `v_centerWorld = position;
  v_rightWorld = right;
  v_upWorld = up;
  v_viewDir = viewDir;
  v_radius = radius;`}
}
`;

  const shadeLocal = billboard ? 'vec2(0.0)' : 'v_local';
  const NODE_FRAGMENT_SOURCE = `#version 300 es
precision highp float;
precision highp int;

in vec4 v_color;
${nodeContourFunction(node.shape, 'glsl')}
${usesShapeIndex(node.shape) ? 'flat in highp uint v_shapeIndex;' : ''}
in vec2 v_local;
in vec4 v_outlineColor;
in float v_outlineThreshold;
${nodeIs2D ? '' : `in vec3 v_centerWorld;
in vec3 v_rightWorld;
in vec3 v_upWorld;
in vec3 v_viewDir;
in float v_radius;`}
flat in uint v_discardFlag;

uniform mat4 u_viewProjection;
uniform int u_is2D;
${nodeShadingEnabled ? shadedUniformDecl : ''}
${nodeShadingHelper}

out vec4 fragColor;

void main() {
  if (v_discardFlag != 0u) {
    discard;
  }
  float dist = ${nodeContourDistance(node.shape, 'v_local', 'v_shapeIndex')};
  ${billboard ? 'float aa = max(fwidth(dist), 1e-5);' : ''}
  if (dist > 1.0) {
    discard;
  }
  if (v_outlineThreshold > 0.0 && dist > (1.0 - v_outlineThreshold)) {
    fragColor = v_outlineColor;
  } else {
    fragColor = ${nodeShadingEnabled ? `vec4(applyNodeShading(v_color.rgb, ${shadeLocal}), v_color.a)` : 'v_color'};
  }
  ${billboard ? 'fragColor.a *= clamp(0.5 + (1.0 - dist) / aa, 0.0, 1.0);' : ''}
  ${nodeIs2D || billboard ? '' : `if (u_is2D == 0) {
    float radius = v_radius;
    float xyLenSq = dot(v_local * radius, v_local * radius);
    float zOffset = sqrt(max(radius * radius - xyLenSq, 0.0));
    vec3 worldPos = v_centerWorld
      + (v_rightWorld * v_local.x + v_upWorld * v_local.y) * radius
      + normalize(v_viewDir) * zOffset;
    vec4 clip = u_viewProjection * vec4(worldPos, 1.0);
    float depth = clip.z / clip.w;
    gl_FragDepth = depth * 0.5 + 0.5;
  }`}
}
`;

  const NODE_DEPTH_FRAGMENT_SOURCE = `#version 300 es
precision highp float;
precision highp int;
${PACK_DEPTH_GLSL}

${nodeContourFunction(node.shape, 'glsl')}
${usesShapeIndex(node.shape) ? 'flat in highp uint v_shapeIndex;' : ''}
in vec2 v_local;
${nodeIs2D ? '' : `in vec3 v_centerWorld;
in vec3 v_rightWorld;
in vec3 v_upWorld;
in vec3 v_viewDir;
in float v_radius;`}
flat in uint v_discardFlag;

uniform mat4 u_viewProjection;
uniform int u_is2D;

out vec4 fragColor;

void main() {
  if (v_discardFlag != 0u) {
    discard;
  }
  float dist = ${nodeContourDistance(node.shape, 'v_local', 'v_shapeIndex')};
  if (dist > 1.0) {
    discard;
  }
  ${nodeIs2D || billboard ? 'fragColor = packDepthToRGBA(gl_FragCoord.z);' : `if (u_is2D == 0) {
    float radius = v_radius;
    float xyLenSq = dot(v_local * radius, v_local * radius);
    float zOffset = sqrt(max(radius * radius - xyLenSq, 0.0));
    vec3 worldPos = v_centerWorld
      + (v_rightWorld * v_local.x + v_upWorld * v_local.y) * radius
      + normalize(v_viewDir) * zOffset;
    vec4 clip = u_viewProjection * vec4(worldPos, 1.0);
    float depth = clip.z / clip.w;
    gl_FragDepth = depth * 0.5 + 0.5;
  }
  fragColor = packDepthToRGBA(gl_FragCoord.z);`}
}
`;

  const EDGE_VERTEX_SOURCE = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

layout (location = 0) in uint a_edgeId;

uniform mat4 u_viewProjection;
uniform sampler2D u_nodePositions;
uniform sampler2D u_nodePositionsFrom;
uniform float u_nodeInterpolationFactor;
uniform int u_nodeInterpolationEnabled;
${edgeColorSourceNode ? 'uniform sampler2D u_nodeEdgeColors;\nuniform int u_hasNodeColors;' : ''}
${edgeOpacitySourceNode ? 'uniform sampler2D u_nodeOpacitySource;\nuniform int u_hasNodeOpacitySource;' : ''}${edgeColorDecl}${edgeOpacityDecl}
uniform usampler2D u_edgeEndpoints;
${edgeStateUniformDecl}
${edgeEndpointStateUniformDecl}
uniform vec4 u_defaultNodeEdgeColor;
uniform vec4 u_defaultEdgeColorStart;
uniform vec4 u_defaultEdgeColorEnd;
uniform vec2 u_defaultEdgeOpacity;
uniform vec2 u_defaultNodeOpacitySource;
uniform float u_edgeOpacityBase;
uniform float u_edgeOpacityScale;

out vec4 v_color;
out float v_weight;
flat out uint v_discardFlag;
${edgeShadingEnabled ? 'out vec2 v_edgeLocal;\nout vec2 v_edgeShadeBasis;\nflat out uint v_edgeShadeEnabled;' : ''}
${TEXTURE_INDEX_HELPERS}

vec3 fetchNodePos(uint id) {
  vec3 toPos = texelFetch(u_nodePositions, textureCoord(u_nodePositions, id), 0).xyz;
  if (u_nodeInterpolationEnabled == 0) return toPos;
  vec3 fromPos = texelFetch(u_nodePositionsFrom, textureCoord(u_nodePositionsFrom, id), 0).xyz;
  float t = clamp(u_nodeInterpolationFactor, 0.0, 1.0);
  return mix(fromPos, toPos, t);
}

${edgeStateFetch}
${edgeEndpointStateFetch}

${edgeColorSourceNode ? `
vec4 fetchNodeColor(uint id) {
  if (u_hasNodeColors == 0) return u_defaultNodeEdgeColor;
  return texelFetch(u_nodeEdgeColors, textureCoord(u_nodeEdgeColors, id), 0);
}` : ''}

${edgeFetchColor}

${edgeOpacitySourceNode ? `
float fetchNodeOpacity(uint id, float fallbackValue) {
  if (u_hasNodeOpacitySource == 0) return fallbackValue;
  return texelFetch(u_nodeOpacitySource, textureCoord(u_nodeOpacitySource, id), 0).x;
}

vec2 resolveNodeOpacityPair(uint sourceId, uint targetId, int endpointsMode, vec2 fallbackPair) {
  float sourceValue = fetchNodeOpacity(sourceId, fallbackPair.x);
  float targetValue = fetchNodeOpacity(targetId, fallbackPair.y);
  if (endpointsMode == 1) return vec2(sourceValue, sourceValue);
  if (endpointsMode == 2) return vec2(targetValue, targetValue);
  return vec2(sourceValue, targetValue);
}` : ''}

${edgeFetchOpacity}

void main() {
  uvec2 endpoints = texelFetch(u_edgeEndpoints, textureCoord(u_edgeEndpoints, a_edgeId), 0).xy;
  uint sourceId = endpoints.x;
  uint targetId = endpoints.y;
${edgeLineStateBlock}
  if (discardFlag != 0u) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  uint nodeId = (gl_VertexID & 1) == 0 ? sourceId : targetId;
  vec3 pos = fetchNodePos(nodeId);
  gl_Position = u_viewProjection * vec4(pos, 1.0);

  vec4 sourceColor = fetchEdgeColor(a_edgeId, false);
  vec4 targetColor = fetchEdgeColor(a_edgeId, true);
${edgeColorNodeBlock}
  bool isTarget = (gl_VertexID & 1) == 1;
  vec4 baseColor = isTarget ? targetColor : sourceColor;
  vec2 opacityPair = ${edgeOpacitySourceNode
    ? `resolveNodeOpacityPair(sourceId, targetId, ${edgeOpacityEndpoints}, u_defaultNodeOpacitySource)`
    : 'fetchEdgeOpacityPair(a_edgeId)'};
  float rawOpacity = isTarget ? opacityPair.y : opacityPair.x;
  float opacity = clamp(u_edgeOpacityBase + u_edgeOpacityScale * rawOpacity, 0.0, 1.0);
  vec3 rgb = clamp(baseColor.rgb * rgbMul + rgbAdd, 0.0, 1.0);
  float weight = max(baseColor.a * opacity * opacityMul, 0.0);
  float alpha = clamp(weight, 0.0, 1.0);
  v_color = vec4(rgb, forceMaxAlpha ? 1.0 : alpha);
  v_weight = forceMaxAlpha ? max(weight, ${forceVisibilityBoost.toFixed(1)}) : weight;
  v_discardFlag = discardFlag;
  ${edgeShadingEnabled ? 'v_edgeLocal = vec2(0.0);\n  v_edgeShadeBasis = vec2(0.0, 1.0);\n  v_edgeShadeEnabled = 0u;' : ''}
}
`;

  const EDGE_QUAD_VERTEX_SOURCE = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

layout (location = 0) in vec2 a_corner;
layout (location = 1) in uint a_edgeId;

uniform mat4 u_viewProjection;
uniform vec3 u_cameraPosition;
uniform vec3 u_cameraUp;
uniform vec3 u_cameraRight;
uniform int u_is2D;
uniform vec2 u_viewport;
uniform sampler2D u_nodePositions;
uniform sampler2D u_nodePositionsFrom;
uniform float u_nodeInterpolationFactor;
uniform int u_nodeInterpolationEnabled;
${edgeColorSourceNode ? 'uniform sampler2D u_nodeEdgeColors;\nuniform int u_hasNodeColors;' : ''}
${edgeWidthSourceNode ? 'uniform sampler2D u_nodeWidthSource;\nuniform int u_hasNodeWidthSource;' : ''}
${edgeOpacitySourceNode ? 'uniform sampler2D u_nodeOpacitySource;\nuniform int u_hasNodeOpacitySource;' : ''}
${edgeEndpointSizeSourceNode ? 'uniform sampler2D u_nodeEndpointSizeSource;\nuniform int u_hasNodeEndpointSizeSource;' : ''}${edgeColorDecl}${edgeWidthDecl}${edgeOpacityDecl}${edgeEndpointSizeDecl}
uniform usampler2D u_edgeEndpoints;
${edgeStateUniformDecl}
${edgeEndpointStateUniformDecl}
uniform vec4 u_defaultNodeEdgeColor;
uniform vec4 u_defaultEdgeColorStart;
uniform vec4 u_defaultEdgeColorEnd;
uniform vec2 u_defaultEdgeWidth;
uniform vec2 u_defaultNodeWidthSource;
uniform vec2 u_defaultEdgeOpacity;
uniform vec2 u_defaultNodeOpacitySource;
uniform vec2 u_defaultEdgeEndpointSize;
uniform vec2 u_defaultNodeEndpointSizeSource;
uniform float u_edgeWidthBase;
uniform float u_edgeWidthScale;
uniform float u_edgeOpacityBase;
uniform float u_edgeOpacityScale;
uniform float u_nodeSizeBase;
uniform float u_nodeSizeScale;
uniform float u_edgeEndpointTrim;
uniform float u_zoom2D;
uniform float u_semanticZoomExponent;

out vec4 v_color;
out float v_weight;
flat out uint v_discardFlag;
${edgeShadingEnabled ? 'out vec2 v_edgeLocal;\nout vec2 v_edgeShadeBasis;\nflat out uint v_edgeShadeEnabled;' : ''}
${TEXTURE_INDEX_HELPERS}

vec3 fetchNodePos(uint id) {
  vec3 toPos = texelFetch(u_nodePositions, textureCoord(u_nodePositions, id), 0).xyz;
  if (u_nodeInterpolationEnabled == 0) return toPos;
  vec3 fromPos = texelFetch(u_nodePositionsFrom, textureCoord(u_nodePositionsFrom, id), 0).xyz;
  float t = clamp(u_nodeInterpolationFactor, 0.0, 1.0);
  return mix(fromPos, toPos, t);
}

${edgeStateFetch}
${edgeEndpointStateFetch}

${edgeColorSourceNode ? `
vec4 fetchNodeColor(uint id) {
  if (u_hasNodeColors == 0) return u_defaultNodeEdgeColor;
  return texelFetch(u_nodeEdgeColors, textureCoord(u_nodeEdgeColors, id), 0);
}` : ''}

${edgeFetchColor}

${edgeWidthSourceNode || edgeOpacitySourceNode || edgeEndpointSizeSourceNode ? `
float fetchNodeScalar(sampler2D sourceTex, uint nodeId, int hasSource, float fallbackValue) {
  if (hasSource == 0) return fallbackValue;
  return texelFetch(sourceTex, textureCoord(sourceTex, nodeId), 0).x;
}

vec2 resolveNodePair(
  sampler2D sourceTex,
  uint sourceId,
  uint targetId,
  int hasSource,
  int endpointsMode,
  vec2 fallbackPair
) {
  float sourceValue = fetchNodeScalar(sourceTex, sourceId, hasSource, fallbackPair.x);
  float targetValue = fetchNodeScalar(sourceTex, targetId, hasSource, fallbackPair.y);
  if (endpointsMode == 1) return vec2(sourceValue, sourceValue);
  if (endpointsMode == 2) return vec2(targetValue, targetValue);
  return vec2(sourceValue, targetValue);
}` : ''}

${edgeFetchWidth}
${edgeFetchOpacity}
${edgeFetchEndpointSize}

${decorated ? edgeQuadFunction(false, routing, loopMode) + ((usesEdgeLanes(routing) || loopMode === 'ranked') ? '\nuniform highp uint u_edgeLaneBase;' : '') + ((usesCurveCoverage(routing) || loopMode) ? '\nout highp vec4 v_curve;' : '') + '\nuniform vec2 u_edgeArrowConfig; out highp vec4 v_decoLocal;' : ''}
void main() {
  uvec2 endpoints = texelFetch(u_edgeEndpoints, textureCoord(u_edgeEndpoints, a_edgeId), 0).xy;
  uint sourceId = endpoints.x;
  uint targetId = endpoints.y;
${edgeQuadStateBlock}
  if (discardFlag != 0u) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  vec3 sourcePos = fetchNodePos(sourceId);
  vec3 targetPos = fetchNodePos(targetId);
  vec3 dir = targetPos - sourcePos;
  float dirLenWorld = max(length(dir), 1e-5);
  vec3 dirN = dir / dirLenWorld;
${edgeEndpointGeometryBlock}

  float segmentMix = clamp(a_corner.x, 0.0, 1.0);
  vec2 widthPair = ${edgeWidthSourceNode
    ? `resolveNodePair(
      u_nodeWidthSource,
      sourceId,
      targetId,
      u_hasNodeWidthSource,
      ${edgeWidthEndpoints},
      u_defaultNodeWidthSource
    )`
    : 'fetchEdgeWidthPair(a_edgeId)'};
  float rawWidth = mix(widthPair.x, widthPair.y, segmentMix);
  float width = max((u_edgeWidthBase + u_edgeWidthScale * rawWidth) * widthMul, 0.0) * semanticScale;
${edgeQuadWidthClampBlock}
  float halfWidth = max(width, 1e-3) * 0.5;
  vec3 centerPos = mix(startPos, endPos, segmentMix);
${edgeQuadWidthDirBlock}
  vec2 shadeBasis = vec2(dot(widthDir, normalize(u_cameraRight)), dot(widthDir, normalize(u_cameraUp)));
  float shadeBasisLen = length(shadeBasis);
  shadeBasis = shadeBasisLen > 1e-5 ? (shadeBasis / shadeBasisLen) : vec2(0.0, 1.0);
  vec3 worldPos = centerPos + widthDir * halfWidth * a_corner.y;
  ${decorated ? `uint style = ${edgeStyleExpression(edge.decoration, 'a_edgeId')};
  vec2 trims = vec2(startRadius * u_edgeEndpointTrim, endRadius * ((style & 2u) != 0u ? 1.0 : u_edgeEndpointTrim));
  vec2 widths = max((vec2(u_edgeWidthBase) + u_edgeWidthScale * widthPair) * widthMul, vec2(0.0)) * semanticScale;
  ${edgeWidthClampToNodeDiameter ? 'widths = min(widths, vec2(startRadius, endRadius) * 2.0);' : ''}
  DecoratedVertex quad = decoratedQuad(u_viewProjection * vec4(sourcePos, 1.0), u_viewProjection * vec4(targetPos, 1.0),
    u_viewProjection * vec4(normalize(u_cameraUp), 0.0), u_viewport, a_corner, widths, trims, style, u_edgeArrowConfig${edgeRoutingArguments(routing, false, 'a_edgeId', 'vec2(startRadius, endRadius)', undefined, loopMode)});
  gl_Position = quad.clip;
  v_decoLocal = quad.local;
  ${(usesCurveCoverage(routing) || loopMode) ? 'v_curve = quad.curve;' : ''}
  segmentMix = quad.fraction;` : 'gl_Position = u_viewProjection * vec4(worldPos, 1.0);'}

  vec4 sourceColor = fetchEdgeColor(a_edgeId, false);
  vec4 targetColor = fetchEdgeColor(a_edgeId, true);
${edgeColorNodeBlock}
  vec4 blendedColor = mix(sourceColor, targetColor, segmentMix);
  vec2 opacityPair = ${edgeOpacitySourceNode
    ? `resolveNodePair(
      u_nodeOpacitySource,
      sourceId,
      targetId,
      u_hasNodeOpacitySource,
      ${edgeOpacityEndpoints},
      u_defaultNodeOpacitySource
    )`
    : 'fetchEdgeOpacityPair(a_edgeId)'};
  float rawOpacity = mix(opacityPair.x, opacityPair.y, segmentMix);
  float opacity = clamp(u_edgeOpacityBase + u_edgeOpacityScale * rawOpacity, 0.0, 1.0);
  vec3 rgb = clamp(blendedColor.rgb * rgbMul + rgbAdd, 0.0, 1.0);
  float weight = max(blendedColor.a * opacity * opacityMul, 0.0);
  float alpha = clamp(weight, 0.0, 1.0);
  v_color = vec4(rgb, forceMaxAlpha ? 1.0 : alpha);
  v_weight = forceMaxAlpha ? max(weight, ${forceVisibilityBoost.toFixed(1)}) : weight;
  v_discardFlag = discardFlag;
  ${edgeShadingEnabled ? 'v_edgeLocal = a_corner;\n  v_edgeShadeBasis = shadeBasis;\n  v_edgeShadeEnabled = 1u;' : ''}
}
`;

  const EDGE_FRAGMENT_SOURCE = `#version 300 es
precision highp float;

in vec4 v_color;
flat in uint v_discardFlag;
${decorated ? edgeCoverageFunction(false, routing, loopMode) + ((usesCurveCoverage(routing) || loopMode) ? '\nin highp vec4 v_curve;' : '') + '\nin highp vec4 v_decoLocal;' : ''}
${edgeShadingEnabled ? 'in vec2 v_edgeLocal;\nin vec2 v_edgeShadeBasis;\nflat in uint v_edgeShadeEnabled;\n' : ''}${edgeShadingEnabled ? shadedUniformDecl : ''}
${edgeShadingHelper}
out vec4 fragColor;

void main() {
  if (v_discardFlag != 0u${decorated ? ` || !edgeCovered(v_decoLocal${(usesCurveCoverage(routing) || loopMode) ? ', v_curve' : ''})` : ''}) {
    discard;
  }
  vec3 rgb = v_color.rgb;
  ${edgeShadingEnabled ? 'if (v_edgeShadeEnabled != 0u) {\n    rgb = applyEdgeShading(rgb, v_edgeLocal.y, v_edgeShadeBasis);\n  }' : ''}
  fragColor = vec4(rgb, v_color.a);
}
`;

  const EDGE_DEPTH_FRAGMENT_SOURCE = `#version 300 es
precision highp float;
${PACK_DEPTH_GLSL}

flat in uint v_discardFlag;
${decorated ? edgeCoverageFunction(false, routing, loopMode) + ((usesCurveCoverage(routing) || loopMode) ? '\nin highp vec4 v_curve;' : '') + '\nin highp vec4 v_decoLocal;' : ''}

out vec4 fragColor;

void main() {
  if (v_discardFlag != 0u${decorated ? ` || !edgeCovered(v_decoLocal${(usesCurveCoverage(routing) || loopMode) ? ', v_curve' : ''})` : ''}) {
    discard;
  }
  fragColor = packDepthToRGBA(gl_FragCoord.z);
}
`;

  const EDGE_WEIGHTED_FRAGMENT_SOURCE = `#version 300 es
precision highp float;

in vec4 v_color;
in float v_weight;
flat in uint v_discardFlag;
${decorated ? edgeCoverageFunction(false, routing, loopMode) + ((usesCurveCoverage(routing) || loopMode) ? '\nin highp vec4 v_curve;' : '') + '\nin highp vec4 v_decoLocal;' : ''}
${edgeShadingEnabled ? 'in vec2 v_edgeLocal;\nin vec2 v_edgeShadeBasis;\nflat in uint v_edgeShadeEnabled;\n' : ''}${edgeShadingEnabled ? shadedUniformDecl : ''}
${edgeShadingHelper}
layout (location = 0) out vec4 fragAccum;

void main() {
  if (v_discardFlag != 0u${decorated ? ` || !edgeCovered(v_decoLocal${(usesCurveCoverage(routing) || loopMode) ? ', v_curve' : ''})` : ''}) {
    discard;
  }
  vec3 rgb = v_color.rgb;
  ${edgeShadingEnabled ? 'if (v_edgeShadeEnabled != 0u) {\n    rgb = applyEdgeShading(rgb, v_edgeLocal.y, v_edgeShadeBasis);\n  }' : ''}
  float weight = v_weight;
  // Alpha retains the unclamped additive weight, including weights above one.
  fragAccum = vec4(rgb * weight, weight);
}
`;

  const EDGE_WEIGHTED_QUAD_FRAGMENT_SOURCE = EDGE_WEIGHTED_FRAGMENT_SOURCE;

  const EDGE_RESOLVE_VERTEX_SOURCE = `#version 300 es
layout (location = 0) in vec2 a_position;
layout (location = 1) in vec2 a_uv;
out vec2 v_uv;

void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
  v_uv = a_uv;
}
`;

  const EDGE_RESOLVE_FRAGMENT_SOURCE = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_colorAccum;
out vec4 fragColor;

void main() {
  vec4 accum = texture(u_colorAccum, v_uv);
  float weight = accum.a;
  float denom = max(weight, 1e-4);
  vec3 resolved = accum.rgb / denom;
  float alpha = clamp(weight, 0.0, 1.0);
  fragColor = vec4(resolved * alpha, alpha);
}
`;

  const EDGE_RESOLVE_TONEMAP_FRAGMENT_SOURCE = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_colorAccum;
out vec4 fragColor;

void main() {
  vec4 accum = texture(u_colorAccum, v_uv);
  float weight = accum.a;
  float denom = max(weight, 1e-4);
  vec3 resolved = accum.rgb / denom;
  vec3 tonemapped = resolved / (resolved + vec3(1.0));
  float alpha = clamp(weight, 0.0, 1.0);
  fragColor = vec4(tonemapped, alpha);
}
`;

  const EDGE_RESOLVE_BOOST_FRAGMENT_SOURCE = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_colorAccum;
out vec4 fragColor;

void main() {
  vec4 accum = texture(u_colorAccum, v_uv);
  float weight = accum.a;
  float denom = max(weight, 1e-4);
  vec3 resolved = accum.rgb / denom;
  float boost = clamp(weight, 0.0, 4.0);
  vec3 boosted = resolved * boost;
  vec3 tonemapped = boosted / (boosted + vec3(1.0));
  float alpha = clamp(weight, 0.0, 1.0);
  fragColor = vec4(tonemapped, alpha);
}
`;

  return {
    NODE_VERTEX_SOURCE,
    NODE_FRAGMENT_SOURCE,
    NODE_DEPTH_FRAGMENT_SOURCE,
    EDGE_VERTEX_SOURCE,
    EDGE_QUAD_VERTEX_SOURCE,
    EDGE_FRAGMENT_SOURCE,
    EDGE_DEPTH_FRAGMENT_SOURCE,
    EDGE_WEIGHTED_FRAGMENT_SOURCE,
    EDGE_WEIGHTED_QUAD_FRAGMENT_SOURCE,
    EDGE_RESOLVE_VERTEX_SOURCE,
    EDGE_RESOLVE_FRAGMENT_SOURCE,
    EDGE_RESOLVE_TONEMAP_FRAGMENT_SOURCE,
    EDGE_RESOLVE_BOOST_FRAGMENT_SOURCE,
  };
}

export default createGraphWebGLSources;
