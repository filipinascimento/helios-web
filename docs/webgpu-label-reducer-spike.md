# WebGPU Label Candidate Reducer Spike

`WebGpuLabelCandidateReducer` is the bounded WebGPU candidate backend selected
by `LabelSystem` when WebGPU label resources are available. The reducer accepts
the borrowed buffers from `GraphLayer.getLabelRenderResources()` plus an
injected initialized raw `GPUDevice`; it does not retain ownership of renderer
buffers.

## Implemented Data Path

1. Read active node IDs, target/source positions, rendered size, outline, and
   state resources directly as WebGPU storage buffers.
2. Project active nodes in logical CSS-pixel geometry and reproduce position
   interpolation, buffered/uniform size and outline, state size/outline
   multipliers, state discard, and semantic zoom.
3. Quantize projected area, visibility, density, and semantic features using
   the same integer score weights as the CPU selector. Density is fixed to zero
   and visibility is projection-only in this spike.
4. Reduce the maximum score per slot, then reduce the minimum full 32-bit node
   ID among candidates with that score. This avoids atomic insertion-order
   dependence and does not require 64-bit atomics.
5. Use one winner from each normal/half-tile-shifted grid cell plus one winner
   from each deterministic screen-global hash bucket.
6. Emit every slot winner into a bounded compact buffer, read back only that
   buffer, deduplicate repeated slot winners, and perform a complete stable CPU
   sort before canonical selection.

The tile planner increases tile size until both grids and the global buckets
fit the output cap. The absolute cap is 4,096 raw slot winners, so maximum
readback is `16 + 4096 * 48 = 196,624` bytes regardless of active node count.
Only one reduction may be in flight per reducer instance. The caller owns any
one-newest-pending coalescing policy.

The three compute pipelines are compiled once with
`GPUDevice.createComputePipelineAsync()`. A shader or binding validation failure
therefore rejects before command encoding instead of silently submitting an
invalid command buffer; successful pipelines remain cached for all later
reductions.

## Resource Inventory

| Feature | Current Source | Spike Status |
| --- | --- | --- |
| Active/filter membership | `activeIds.resource` | Direct GPU consumption. |
| Target positions | `positions.targetResource` | Direct GPU consumption. |
| Interpolation source/factor | `positions.sourceResource` and metadata | Supported. |
| Size | `sizes.resource` or uniform | Supported. |
| Outline width | `outlines.resource` or uniform | Supported. |
| State size/outline/discard | `states.resource` and `visualStyle` | Supported for 32 state slots. |
| Semantic zoom | Camera view scale and `visualStyle.semanticZoomExponent` | Supported. |
| Stable identity | Active node ID plus supplied identity epoch | Full 32-bit ID tie resolution. |
| Semantic priority | Optional versioned `semanticPriority.resource`, otherwise uniform band | The render-resource contract does not expose this buffer yet. |
| Density | No current renderer resource | Constant zero; dedicated count/reduction pass remains. |
| Visibility/occlusion | Projection and viewport only | Reliable occlusion input remains optional/unavailable. |
| Opacity-backed visibility | No opacity resource in the label snapshot | Not represented in the spike. |

Virtual hover is intentionally excluded because hover is a separate render-only
overlay and must not change canonical base membership.

## Determinism and Conformance

The score and ID passes are separate:

```text
atomicMax(slot.score, quantizedScore + 1)
atomicMin(slot.id, fullNodeId) when score matches slot.score
```

GPU compaction order may vary, but every nonempty slot fits in the readback.
CPU deduplication and sorting therefore produce the same membership regardless
of atomic emission order. The device-free reference reducer mirrors the grid,
hash reservoir, feature bands, scoring, and ID ties. Tests compare its feature
bands and canonical target with the existing CPU pipeline on shared fixtures.

The browser suite also compiles the score, stable-ID, and emit entry points on
a real headed WebGPU adapter. A production-path test opens only
`/?session=0`, requires the live reducer backend to be `webgpu`, and verifies a
bounded nonzero candidate set, nonzero canonical target, and visible labels.
This coverage caught WGSL reserved identifiers that mock command-encoding tests
could not detect.

## CPU/WASM-Path Performance Probe

Run the standalone columnar reducer probe with:

```bash
npm run perf:labels:cpu
```

The default run deterministically generates 10k, 100k, and 1M already-projected
scene candidates and runs the production `CpuLabelCandidateReducer` three times
per count after one warmup. It allocates typed-array input columns rather than
row objects, reuses one input per count, retains no candidate-ID copy in the
report, and discards each bounded reducer output after extracting counters.
Every run asserts the output cap, both tile-grid scratch caps, the global
reservoir cap, output-column lengths, and a stable output-ID hash.

Useful overrides:

```bash
HELIOS_LABEL_PERF_COUNTS=10000,100000 \
HELIOS_LABEL_PERF_RUNS=5 \
HELIOS_LABEL_PERF_WARMUP_RUNS=2 \
HELIOS_LABEL_PERF_MAX_REDUCED=2048 \
HELIOS_LABEL_PERF_OUTPUT=/tmp/helios-label-cpu.json \
npm run perf:labels:cpu
```

The JSON report records, for each count and run:

- reducer elapsed time and derived nodes/second;
- live-output and post-release heap, RSS, external, and array-buffer deltas;
- scanned, eligible, output, tile, reservoir, duplicate, rejected-offer, and
  cap-drop metrics;
- configured output/scratch caps, synthetic input bytes, generation time, and
  whether all cap assertions passed.

This is a CPU candidate-reduction microbenchmark with CPU/WASM-style columnar
input. It does not instantiate `helios-network`, measure guarded WASM attribute
lookup/projection time, create a GPU device, dispatch WGSL, or measure compact
WebGPU readback latency. The real-GPU 10k/100k/1M latency gate below therefore
remains separate.

### Measured reducer results

The 2026-07-10 production-path calibration on the local Apple Metal 3 adapter
used five measured runs after two warmups. The CPU probe used a fixed 2,048
candidate output cap:

| Input nodes | CPU median |
| ---: | ---: |
| 10,000 | 9.910 ms |
| 100,000 | 31.562 ms |
| 1,000,000 | 222.794 ms |

The real headed-WebGPU probe used an output capacity of 2,320 entries and a
constant 111,376-byte compact readback. Candidate output was stable at 1,335
entries in the measured 100k and 1M fixtures:

| Active nodes | WebGPU p50 | WebGPU p95 |
| ---: | ---: | ---: |
| 100,000 | 2.8 ms | 3.0 ms |
| 1,000,000 | 5.1 ms | 5.8 ms |

All output, scratch, readback, and one-in-flight caps passed. These are reducer
microbenchmarks, not end-to-end frame-time claims; the CPU fallback remains
bounded but is intentionally not expected to rescan one million nodes at the
15 Hz interactive target cadence. Large GPU-resident scenes use the compact
WebGPU path.

## Explicit WebGL2 Product Policy

WebGL2 does not have a separate transform-feedback or reduction-texture label
backend. Auto labels remain enabled through one of two CPU reduction routes:

1. When rendered positions are CPU-visible, `HeliosLabelHost` enters
   `withBufferAccess(...)` and the production CPU reducer streams active IDs,
   positions, interpolated positions, sizes, outlines, and state styling through
   function-valued columns. Projection and quantization happen on demand during
   that guarded scan; the path does not materialize a second full candidate or
   position array.
2. When positions exist only in a WebGL2 layout texture, the synchronous route
   declines. The async route deterministically samples at most 4,096 IDs evenly
   across the ordered active-ID list, copies only those IDs and visual scalars,
   and requests their rendered positions through the graph/delegate sparse
   provider. The built-in GPU-force WebGL2 delegate groups IDs by texture row
   and performs one `readPixels` call for each occupied row's minimum-to-maximum
   X span instead of one call per node. Its reusable float scratch is bounded by
   one texture row, not node capacity. A recurring full-position-texture
   readback is not part of the policy.

`LabelSystem` permits only one async reduction in flight. Camera/layout changes
while it runs overwrite a single newest-pending snapshot; no queue of obsolete
requests grows. Completions must still match structural generations, while
recent camera/position lag is accepted within the normal bounded-age policy so
continuous motion cannot starve target progress. Diagnostics report this route
as `cpu-sparse`.

Production target selection probes the renderer-owned WebGPU reducer first,
then the guarded exact CPU scene, then one cached bounded sparse scene, and only
then starts a new sparse readback. This ordering prevents a CPU-visible network
from making the WebGPU path unreachable and avoids unnecessary main-thread
full-scene scans.

The sparse route retains only the single already-bounded scene used to build the
latest target (at most 4,096 sampled nodes). If only the camera/viewport changes,
the scene's world positions are reprojected immediately with the newest camera;
no second position array or GPU readback is needed. Position or structural
version changes, explicit scene invalidation, renderer/network lifecycle
changes, stale/lagged rendered-position metadata, and incomplete interpolation
invalidate the cache.

For a continuously moving layout, a completed sparse scene may still have the
newest camera/viewport while its position version trails the current frame. For
a short active-only age window, its screen geometry is eligible only for
target-only challenger admission. It remains structurally exact and subject to
current active/text checks, ordinary collision checks, churn limits, and
re-entry policy. It is never canonical-current and is excluded from quiet
adoption, hard-invalid evidence, retained-label relocation, atomic
multi-blocker clearing, and blocker-clearing fallback.

The policy is exact with respect to active membership when the CPU-visible path
is used, and the sparse input is exhaustive when the active set has at most
4,096 nodes. Above that threshold, GPU-only WebGL2 quality is deliberately
approximate: canonical selection remains deterministic for the sampled scene,
but important or spatially useful unsampled nodes cannot be recovered by the
later screen-grid/global-reservoir reduction. Applications that require
all-active-node candidate quality at very large scale should prefer WebGPU.

The 4,096 cap bounds copied IDs/scalars, sparse output positions, request state,
and reducer work after sampling. It does not promise exactly `4096 * 3` floats
of GL traffic or a fixed latency: row spans may include intervening texels, and
`readPixels` can stall the WebGL command stream. Row-span batching trades some
extra texels for far fewer GPU/CPU synchronization calls. The one-in-flight /
one-newest-pending rule bounds concurrency and memory, not individual readback
duration.

## Remaining Quality Gates

- Decide whether semantic priority warrants one cached, versioned node-scalar
  GPU buffer. Do not upload it every selection tick.
- Replace the hash-bucket screen-global reservoir with a measured true top-M
  implementation if oracle regret shows the hash reservoir is insufficient.
  Per-tile top-k greater than one is also not implemented in this spike.
- Add a density pass only if traces show density materially improves labels.
- Extend resource-generation and bounded-lag integration coverage beyond the
  current unit fixtures.
