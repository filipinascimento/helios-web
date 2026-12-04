import {
  createWebGpuLabelCandidateCommonSource,
  WEBGPU_LABEL_CANDIDATE_SHADERS,
} from './webgpuLabelCandidateShader.js';
import { LABEL_SELECTED_STATE_MASK, LABEL_HIGHLIGHTED_STATE_MASK } from './labelTypes.js';

const common = createWebGpuLabelCandidateCommonSource();
const split = common.indexOf('fn hashId');
const declarations = common.slice(0, split);
const functions = common.slice(split);
const inputs = /* wgsl */ `
@group(0) @binding(0) var<uniform> params : Params;
@group(0) @binding(1) var<storage, read> activeIds : UintData;
@group(0) @binding(2) var<storage, read> targetPositions : FloatData;
@group(0) @binding(3) var<storage, read> sourcePositions : FloatData;
@group(0) @binding(4) var<storage, read> nodeSizes : FloatData;
@group(0) @binding(5) var<storage, read> nodeOutlines : FloatData;
@group(0) @binding(6) var<storage, read> nodeSemantic : UintData;
@group(0) @binding(7) var<storage, read> nodeStates : UintData;
`;

// A coarse depth winner must not eliminate selected/highlighted candidates.
// Scan only IDs/states for ordinary nodes; project priority nodes on the GPU.
const priorityNeedle = 'let evaluated = evaluateCandidate(activeIds.data[activeIndex]);';
if (WEBGPU_LABEL_CANDIDATE_SHADERS.score.split(priorityNeedle).length !== 3) {
  throw new Error('Candidate shader priority insertion points changed');
}
export const INDEX_DEPTH_PRIORITY_SHADERS = Object.freeze({
  ...WEBGPU_LABEL_CANDIDATE_SHADERS,
  score: WEBGPU_LABEL_CANDIDATE_SHADERS.score.replaceAll(priorityNeedle, /* wgsl */ `
    let nodeId = activeIds.data[activeIndex];
    if (nodeId >= params.counts.y) { return; }
    var priority = false;
    if ((params.flags.x & FLAG_STATE_PRIORITY) != 0u && (params.flags.x & FLAG_STATE_BUFFER) != 0u) {
      priority = (nodeStates.data[nodeId] & ${LABEL_SELECTED_STATE_MASK | LABEL_HIGHLIGHTED_STATE_MASK}u) != 0u;
    } else if ((params.flags.x & FLAG_SEMANTIC_BUFFER) != 0u) {
      priority = nodeSemantic.data[nodeId] > 0u;
    }
    if (!priority) { return; }
    let evaluated = evaluateCandidate(nodeId);`),
});

export const INDEX_DEPTH_REDUCTION_SHADER = /* wgsl */ `
${declarations}
${inputs}
@group(0) @binding(8) var<storage, read_write> slots : SlotData;
@group(0) @binding(9) var indexImage : texture_2d<u32>;
@group(0) @binding(10) var depthImage : texture_depth_2d;
${functions}

fn pixelCandidate(gid : vec3<u32>) -> EvaluatedCandidate {
  var empty : EvaluatedCandidate;
  let extent = textureDimensions(indexImage);
  if (gid.x >= extent.x || gid.y >= extent.y) { return empty; }
  let pixel = vec2<i32>(gid.xy);
  let encoded = textureLoad(indexImage, pixel, 0).x;
  let depth = textureLoad(depthImage, pixel, 0);
  if (encoded == 0u || depth != depth) { return empty; }
  return evaluateCandidate(encoded - 1u);
}

@compute @workgroup_size(8, 8)
fn imageScore(@builtin(global_invocation_id) gid : vec3<u32>) {
  let value = pixelCandidate(gid);
  if (value.valid == 0u) { return; }
  let key = scoreKey(value.candidate);
  let cells = gridSlots(value.candidate);
  atomicMax(&slots.data[cells.x].score, key);
  atomicMax(&slots.data[cells.y].score, key);
  if (params.outputInfo.x > 0u) {
    let globalSlot = params.grid.w * 2u + hashId(value.candidate.id) % params.outputInfo.x;
    atomicMax(&slots.data[globalSlot].score, key);
  }
}

@compute @workgroup_size(8, 8)
fn imageId(@builtin(global_invocation_id) gid : vec3<u32>) {
  let value = pixelCandidate(gid);
  if (value.valid == 0u) { return; }
  let key = scoreKey(value.candidate);
  let cells = gridSlots(value.candidate);
  if (atomicLoad(&slots.data[cells.x].score) == key) {
    atomicMax(&slots.data[cells.x].invertedId, ~value.candidate.id);
  }
  if (atomicLoad(&slots.data[cells.y].score) == key) {
    atomicMax(&slots.data[cells.y].invertedId, ~value.candidate.id);
  }
  if (params.outputInfo.x > 0u) {
    let globalSlot = params.grid.w * 2u + hashId(value.candidate.id) % params.outputInfo.x;
    if (atomicLoad(&slots.data[globalSlot].score) == key) {
      atomicMax(&slots.data[globalSlot].invertedId, ~value.candidate.id);
    }
  }
}
`;

// Experimental visibility policy: nearest opaque spherical surface in 3D,
// renderer order in 2D. Transparency remains an explicit experiment limitation.
export const INDEX_DEPTH_RASTER_SHADER = /* wgsl */ `
${declarations}
${inputs}
struct RasterCamera { up : vec4<f32>, position : vec4<f32> };
@group(0) @binding(8) var<uniform> raster : RasterCamera;
${functions}

struct VertexOut {
  @builtin(position) position : vec4<f32>,
  @location(0) local : vec2<f32>,
  @location(1) center : vec3<f32>,
  @location(2) right : vec3<f32>,
  @location(3) up : vec3<f32>,
  @location(4) towardCamera : vec3<f32>,
  @location(5) radius : f32,
  @location(6) @interpolate(flat) encodedId : u32,
};

@vertex
fn indexVertex(@builtin(vertex_index) vertex : u32, @builtin(instance_index) instance : u32) -> VertexOut {
  var result : VertexOut;
  result.position = vec4<f32>(2.0, 2.0, 2.0, 1.0);
  let id = activeIds.data[instance];
  if (id >= params.counts.y || id == 0xffffffffu) { return result; }
  var state = 0u;
  if ((params.flags.x & FLAG_STATE_BUFFER) != 0u) { state = nodeStates.data[id]; }
  let visual = stateVisual(state);
  if (visual.z > 0.5) { return result; }
  let offset = id * 3u;
  var center = vec3<f32>(targetPositions.data[offset], targetPositions.data[offset+1u], targetPositions.data[offset+2u]);
  if ((params.flags.x & FLAG_SOURCE_BUFFER) != 0u && id < params.counts.z) {
    let source = vec3<f32>(sourcePositions.data[offset], sourcePositions.data[offset+1u], sourcePositions.data[offset+2u]);
    center = mix(source, center, clamp(params.viewport.w, 0.0, 1.0));
  }
  var rawSize = params.uniformInputs.x;
  var rawOutline = params.uniformInputs.y;
  if ((params.flags.x & FLAG_SIZE_BUFFER) != 0u) { rawSize = nodeSizes.data[id]; }
  if ((params.flags.x & FLAG_OUTLINE_BUFFER) != 0u) { rawOutline = nodeOutlines.data[id]; }
  let diameter = max(0.0, (params.visual.x + params.visual.y * rawSize) * visual.x);
  let outline = max(0.0, (params.visual.z + params.visual.w * rawOutline) * visual.y);
  let radius = (diameter + outline) * params.uniformInputs.w * 0.5;
  var right = normalize(params.cameraRight.xyz);
  var up = normalize(raster.up.xyz);
  var towardCamera = vec3<f32>(0.0, 0.0, 1.0);
  if (raster.position.w < 0.5) {
    let direction = raster.position.xyz - center;
    if (length(direction) > 1e-5) { towardCamera = normalize(direction); }
    right = params.cameraRight.xyz - towardCamera * dot(params.cameraRight.xyz, towardCamera);
    if (length(right) > 1e-5) { right = normalize(right); }
    else { right = normalize(cross(raster.up.xyz, towardCamera)); }
    up = normalize(cross(towardCamera, right));
  }
  let corner = vec2<f32>(select(-1.0, 1.0, (vertex & 1u) != 0u), select(-1.0, 1.0, (vertex & 2u) != 0u));
  result.position = params.viewProjection * vec4<f32>(center + (right * corner.x + up * corner.y) * radius, 1.0);
  result.local = corner;
  result.center = center;
  result.right = right;
  result.up = up;
  result.towardCamera = towardCamera;
  result.radius = radius;
  result.encodedId = id + 1u;
  return result;
}

struct FragmentOut { @location(0) id : u32, @builtin(frag_depth) depth : f32 };
@fragment
fn indexFragment(input : VertexOut) -> FragmentOut {
  if (input.encodedId == 0u || dot(input.local, input.local) > 1.0) { discard; }
  var result : FragmentOut;
  result.id = input.encodedId;
  result.depth = input.position.z;
  if (raster.position.w < 0.5) {
    let surface = input.center + (input.right * input.local.x + input.up * input.local.y) * input.radius
      + normalize(input.towardCamera) * input.radius * sqrt(max(0.0, 1.0 - dot(input.local, input.local)));
    let clip = params.viewProjection * vec4<f32>(surface, 1.0);
    result.depth = clip.z / clip.w;
  }
  return result;
}
`;
