import { LABEL_SELECTED_STATE_MASK, LABEL_HIGHLIGHTED_STATE_MASK } from './labelTypes.js';

export const WEBGPU_LABEL_WORKGROUP_SIZE = 64;
export const WEBGPU_LABEL_MAX_STATE_SLOTS = 32;
export const WEBGPU_LABEL_PARAMS_BYTES = 720;
export const WEBGPU_LABEL_OUTPUT_HEADER_BYTES = 16;
export const WEBGPU_LABEL_OUTPUT_STRIDE_BYTES = 60;

export function createWebGpuLabelCandidateCommonSource(maxStateSlots = WEBGPU_LABEL_MAX_STATE_SLOTS) {
  return /* wgsl */ `
struct Params {
  viewProjection : mat4x4<f32>,
  cameraRight : vec4<f32>,
  viewport : vec4<f32>, // width, height, min radius px, interpolation factor
  visual : vec4<f32>, // size base/scale, outline base/scale
  uniformInputs : vec4<f32>, // size, outline, semantic band, semantic scale
  counts : vec4<u32>, // active, node capacity, source count, identity epoch
  grid : vec4<u32>, // tiles x/y, tile px, cells per grid
  outputInfo : vec4<u32>, // global slots, total slots, output cap, dispatch stride
  flags : vec4<u32>, // resource flags, state slots, reserved, reserved
  noStateScale : vec4<f32>,
  stateScale : array<vec4<f32>, ${maxStateSlots}>,
};

struct FloatData { data : array<f32> };
struct UintData { data : array<u32> };

struct Slot {
  score : atomic<u32>,
  invertedId : atomic<u32>, // Larger keys select smaller IDs. Zero denotes an empty slot.
};
struct SlotData { data : array<Slot> };

struct OutputCandidate {
  id : u32,
  identityEpoch : u32,
  validityFlags : u32,
  utilityBand : i32,
  anchorX : f32,
  anchorY : f32,
  depth : f32,
  screenRadiusPx : f32,
  areaBand : u32,
  visibilityBand : u32,
  densityBand : u32,
  semanticBand : u32,
  worldX : f32,
  worldY : f32,
  worldZ : f32,
};

struct EvaluatedCandidate {
  candidate : OutputCandidate,
  valid : u32,
};

const FLAG_SIZE_BUFFER : u32 = 1u;
const FLAG_OUTLINE_BUFFER : u32 = 2u;
const FLAG_SOURCE_BUFFER : u32 = 4u;
const FLAG_SEMANTIC_BUFFER : u32 = 8u;
const FLAG_STATE_BUFFER : u32 = 16u;
const FLAG_STATE_PRIORITY : u32 = 32u;

fn hashId(value : u32) -> u32 {
  var x = value;
  x = x ^ (x >> 16u);
  x = x * 0x7feb352du;
  x = x ^ (x >> 15u);
  x = x * 0x846ca68bu;
  return x ^ (x >> 16u);
}

fn areaBand(area : f32) -> u32 {
  var band = 0u;
  if (area >= 1.0) { band = 1u; }
  if (area >= 2.0) { band = 2u; }
  if (area >= 4.0) { band = 3u; }
  if (area >= 8.0) { band = 4u; }
  if (area >= 16.0) { band = 5u; }
  if (area >= 32.0) { band = 6u; }
  if (area >= 64.0) { band = 7u; }
  if (area >= 128.0) { band = 8u; }
  if (area >= 256.0) { band = 9u; }
  if (area >= 512.0) { band = 10u; }
  if (area >= 1024.0) { band = 11u; }
  if (area >= 2048.0) { band = 12u; }
  if (area >= 4096.0) { band = 13u; }
  if (area >= 8192.0) { band = 14u; }
  if (area >= 16384.0) { band = 15u; }
  return band;
}

fn stateVisual(state : u32) -> vec3<f32> {
  var sizeMul = 1.0;
  var outlineMul = 1.0;
  var isDiscarded = 0.0;
  if (state == 0u) {
    sizeMul = params.noStateScale.x;
    outlineMul = params.noStateScale.z;
    isDiscarded = select(0.0, 1.0, params.noStateScale.w > 0.5);
  } else {
    for (var slot = 0u; slot < ${maxStateSlots}u; slot = slot + 1u) {
      if (slot >= params.flags.y) { break; }
      if (((state >> slot) & 1u) == 0u) { continue; }
      let scale = params.stateScale[slot];
      sizeMul = sizeMul * scale.x;
      outlineMul = outlineMul * scale.z;
      if (scale.w > 0.5) { isDiscarded = 1.0; }
    }
  }
  return vec3<f32>(sizeMul, outlineMul, isDiscarded);
}

fn evaluateCandidate(nodeId : u32) -> EvaluatedCandidate {
  var result : EvaluatedCandidate;
  result.valid = 0u;
  if (nodeId >= params.counts.y) { return result; }

  let offset = nodeId * 3u;
  let targetPosition = vec3<f32>(
    targetPositions.data[offset],
    targetPositions.data[offset + 1u],
    targetPositions.data[offset + 2u]
  );
  var position = targetPosition;
  if ((params.flags.x & FLAG_SOURCE_BUFFER) != 0u && nodeId < params.counts.z) {
    let sourcePosition = vec3<f32>(
      sourcePositions.data[offset],
      sourcePositions.data[offset + 1u],
      sourcePositions.data[offset + 2u]
    );
    position = mix(sourcePosition, targetPosition, clamp(params.viewport.w, 0.0, 1.0));
  }

  var rawSize = params.uniformInputs.x;
  if ((params.flags.x & FLAG_SIZE_BUFFER) != 0u) { rawSize = nodeSizes.data[nodeId]; }
  var rawOutline = params.uniformInputs.y;
  if ((params.flags.x & FLAG_OUTLINE_BUFFER) != 0u) { rawOutline = nodeOutlines.data[nodeId]; }
  var state = 0u;
  if ((params.flags.x & FLAG_STATE_BUFFER) != 0u) { state = nodeStates.data[nodeId]; }
  let stateStyle = stateVisual(state);
  if (stateStyle.z > 0.5) { return result; }

  let diameter = max(0.0, (params.visual.x + params.visual.y * rawSize) * stateStyle.x);
  let outline = max(0.0, (params.visual.z + params.visual.w * rawOutline) * stateStyle.y);
  let worldRadius = (diameter + outline) * max(0.0, params.uniformInputs.w) * 0.5;

  let centerClip = params.viewProjection * vec4<f32>(position, 1.0);
  if (centerClip.w <= 1e-6 || any(centerClip != centerClip)
    || centerClip.z < -centerClip.w || centerClip.z > centerClip.w) { return result; }
  let centerNdc = centerClip.xyz / centerClip.w;
  var right = params.cameraRight.xyz;
  let rightLength = length(right);
  if (rightLength <= 1e-8) { right = vec3<f32>(1.0, 0.0, 0.0); }
  else { right = right / rightLength; }
  let edgeClip = params.viewProjection * vec4<f32>(position + right * worldRadius, 1.0);
  if (abs(edgeClip.w) <= 1e-6 || any(edgeClip != edgeClip)) { return result; }
  let edgeNdc = edgeClip.xy / edgeClip.w;
  let screenDelta = (edgeNdc - centerNdc.xy) * vec2<f32>(params.viewport.x, params.viewport.y) * 0.5;
  let radiusPx = length(screenDelta);
  let anchor = vec2<f32>(
    (centerNdc.x * 0.5 + 0.5) * params.viewport.x,
    (1.0 - (centerNdc.y * 0.5 + 0.5)) * params.viewport.y
  );
  if (anchor.x < 0.0 || anchor.x > params.viewport.x || anchor.y < 0.0 || anchor.y > params.viewport.y) {
    return result;
  }
  if (radiusPx < params.viewport.z || radiusPx != radiusPx) { return result; }

  var semantic = u32(clamp(params.uniformInputs.z, 0.0, 255.0));
  if ((params.flags.x & FLAG_SEMANTIC_BUFFER) != 0u) {
    semantic = min(nodeSemantic.data[nodeId], 255u);
  }
  if ((params.flags.x & FLAG_STATE_PRIORITY) != 0u) {
    semantic = 0u;
    if ((state & ${LABEL_SELECTED_STATE_MASK}u) != 0u) { semantic = 2u; }
    else if ((state & ${LABEL_HIGHLIGHTED_STATE_MASK}u) != 0u) { semantic = 1u; }
  }
  let area = 3.141592653589793 * radiusPx * radiusPx;
  let areaValue = areaBand(area);
  let utility = i32(semantic * 1048576u + areaValue * 4096u + 255u * 16u);
  result.candidate.id = nodeId;
  result.candidate.identityEpoch = params.counts.w;
  result.candidate.validityFlags = 11u; // projected, in viewport, visible
  result.candidate.utilityBand = utility;
  result.candidate.anchorX = anchor.x;
  result.candidate.anchorY = anchor.y;
  result.candidate.depth = centerNdc.z;
  result.candidate.screenRadiusPx = radiusPx;
  result.candidate.areaBand = areaValue;
  result.candidate.visibilityBand = 255u;
  result.candidate.densityBand = 0u;
  result.candidate.semanticBand = semantic;
  result.candidate.worldX = position.x;
  result.candidate.worldY = position.y;
  result.candidate.worldZ = position.z;
  result.valid = 1u;
  return result;
}

fn scoreKey(candidate : OutputCandidate) -> u32 {
  return u32(max(candidate.utilityBand, 0)) + 1u;
}

fn gridSlots(candidate : OutputCandidate) -> vec2<u32> {
  let tilePx = max(params.grid.z, 1u);
  let maxX = max(params.grid.x, 1u) - 1u;
  let maxY = max(params.grid.y, 1u) - 1u;
  let normalX = min(u32(floor(candidate.anchorX / f32(tilePx))), maxX);
  let normalY = min(u32(floor(candidate.anchorY / f32(tilePx))), maxY);
  let shiftedX = min(u32(floor((candidate.anchorX + f32(tilePx) * 0.5) / f32(tilePx))), maxX);
  let shiftedY = min(u32(floor((candidate.anchorY + f32(tilePx) * 0.5) / f32(tilePx))), maxY);
  return vec2<u32>(
    normalY * params.grid.x + normalX,
    params.grid.w + shiftedY * params.grid.x + shiftedX
  );
}
`;
}

export function createWebGpuLabelCandidateShaderSources(options = {}) {
  const workgroupSize = Math.max(1, Math.floor(options.workgroupSize ?? WEBGPU_LABEL_WORKGROUP_SIZE));
  const maxStateSlots = Math.max(1, Math.floor(options.maxStateSlots ?? WEBGPU_LABEL_MAX_STATE_SLOTS));
  const common = createWebGpuLabelCandidateCommonSource(maxStateSlots);
  const functionOffset = common.indexOf('fn hashId');
  const declarations = common.slice(0, functionOffset);
  const functions = common.slice(functionOffset);
  const score = /* wgsl */ `
${declarations}
@group(0) @binding(0) var<uniform> params : Params;
@group(0) @binding(1) var<storage, read> activeIds : UintData;
@group(0) @binding(2) var<storage, read> targetPositions : FloatData;
@group(0) @binding(3) var<storage, read> sourcePositions : FloatData;
@group(0) @binding(4) var<storage, read> nodeSizes : FloatData;
@group(0) @binding(5) var<storage, read> nodeOutlines : FloatData;
@group(0) @binding(6) var<storage, read> nodeSemantic : UintData;
@group(0) @binding(7) var<storage, read> nodeStates : UintData;
@group(0) @binding(8) var<storage, read_write> slots : SlotData;

${functions}

fn linearInvocation(gid : vec3<u32>) -> u32 {
  return gid.x + gid.y * params.outputInfo.w;
}

fn submitScore(slot : u32, key : u32) {
  atomicMax(&slots.data[slot].score, key);
}

fn submitId(slot : u32, key : u32, id : u32) {
  if (atomicLoad(&slots.data[slot].score) == key) {
    atomicMax(&slots.data[slot].invertedId, ~id);
  }
}

@compute @workgroup_size(${workgroupSize})
fn scorePass(@builtin(global_invocation_id) gid : vec3<u32>) {
  let activeIndex = linearInvocation(gid);
  if (activeIndex >= params.counts.x) { return; }
  let evaluated = evaluateCandidate(activeIds.data[activeIndex]);
  if (evaluated.valid == 0u) { return; }
  let key = scoreKey(evaluated.candidate);
  let tileSlots = gridSlots(evaluated.candidate);
  submitScore(tileSlots.x, key);
  submitScore(tileSlots.y, key);
  if (params.outputInfo.x > 0u) {
    let globalSlot = params.grid.w * 2u + hashId(evaluated.candidate.id) % params.outputInfo.x;
    submitScore(globalSlot, key);
  }
}

@compute @workgroup_size(${workgroupSize})
fn idPass(@builtin(global_invocation_id) gid : vec3<u32>) {
  let activeIndex = linearInvocation(gid);
  if (activeIndex >= params.counts.x) { return; }
  let evaluated = evaluateCandidate(activeIds.data[activeIndex]);
  if (evaluated.valid == 0u) { return; }
  let key = scoreKey(evaluated.candidate);
  let tileSlots = gridSlots(evaluated.candidate);
  submitId(tileSlots.x, key, evaluated.candidate.id);
  submitId(tileSlots.y, key, evaluated.candidate.id);
  if (params.outputInfo.x > 0u) {
    let globalSlot = params.grid.w * 2u + hashId(evaluated.candidate.id) % params.outputInfo.x;
    submitId(globalSlot, key, evaluated.candidate.id);
  }
}
`;

  const emit = /* wgsl */ `
${declarations}
struct OutputData {
  count : atomic<u32>,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
  candidates : array<OutputCandidate>,
};

@group(0) @binding(0) var<uniform> params : Params;
@group(0) @binding(1) var<storage, read> targetPositions : FloatData;
@group(0) @binding(2) var<storage, read> sourcePositions : FloatData;
@group(0) @binding(3) var<storage, read> nodeSizes : FloatData;
@group(0) @binding(4) var<storage, read> nodeOutlines : FloatData;
@group(0) @binding(5) var<storage, read> nodeSemantic : UintData;
@group(0) @binding(6) var<storage, read> nodeStates : UintData;
@group(0) @binding(7) var<storage, read_write> slots : SlotData;
@group(0) @binding(8) var<storage, read_write> outputData : OutputData;

${functions}

@compute @workgroup_size(${workgroupSize})
fn emitPass(@builtin(global_invocation_id) gid : vec3<u32>) {
  let slot = gid.x;
  if (slot >= params.outputInfo.y) { return; }
  let id = ~atomicLoad(&slots.data[slot].invertedId);
  if (id == 0xffffffffu) { return; }
  let evaluated = evaluateCandidate(id);
  if (evaluated.valid == 0u) { return; }
  let outputIndex = atomicAdd(&outputData.count, 1u);
  if (outputIndex >= params.outputInfo.z) { return; }
  outputData.candidates[outputIndex] = evaluated.candidate;
}
`;
  return Object.freeze({ score, emit, workgroupSize, maxStateSlots });
}

export const WEBGPU_LABEL_CANDIDATE_SHADERS = createWebGpuLabelCandidateShaderSources();
