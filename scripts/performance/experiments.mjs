import fs from 'node:fs/promises';
import path from 'node:path';

export const EXPERIMENTS = Object.freeze(['none', 'discard-vertex', 'edge-frames', 'label-atomics']);
export function replaceExactly(source, before, after, count = 1) {
  const found = source.split(before).length - 1;
  if (found !== count) throw new Error(`Experiment source drift: expected ${count} occurrences, found ${found}: ${before.slice(0, 90)}`);
  return source.replaceAll(before, after);
}
export async function applyExperiment(directory, name) {
  if (!EXPERIMENTS.includes(name)) throw new Error(`Unknown experiment ${name}`);
  const edit = async (file, fn) => { const p = path.join(directory, 'src', file); await fs.writeFile(p, fn(await fs.readFile(p, 'utf8'))); };
  if (name === 'discard-vertex') {
    // Historical snapshots need the transform; a fully enabled source must not
    // acquire duplicate early returns. Partial or changed transforms still fail.
    const markers = [
      ['rendering/engine/shaders/graphWebGPUBase.js', 'var rejected: VertexOutput;', 1],
      ['rendering/engine/shaders/graphWebGPU.js', 'var rejected: EdgeVertexOutput;', 2],
      ['rendering/engine/shaders/graphWebGL.js', 'if (discardFlag != 0u) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }', 3],
    ];
    const counts = await Promise.all(markers.map(async ([file, marker]) =>
      (await fs.readFile(path.join(directory, 'src', file), 'utf8')).split(marker).length - 1));
    if (counts.every((count, index) => count === markers[index][2])) return;
    if (counts.some(count => count !== 0)) throw new Error('Experiment source drift: partial early-discard transform');
    await edit('rendering/engine/shaders/graphWebGPUBase.js', s => replaceExactly(s,
      '  let semanticScale = semanticZoomScale();\n  let diameter =',
      '  if (discardFlag != 0u) { var rejected: VertexOutput; rejected.position = vec4<f32>(2.0, 2.0, 2.0, 1.0); return rejected; }\n  let semanticScale = semanticZoomScale();\n  let diameter ='));
    await edit('rendering/engine/shaders/graphWebGPU.js', s => replaceExactly(s,
      '  ${edgeStateSnippet}\n\n', '  ${edgeStateSnippet}\n  if (discardFlag != 0u) { var rejected: EdgeVertexOutput; rejected.position = vec4<f32>(2.0, 2.0, 2.0, 1.0); return rejected; }\n\n', 2));
    await edit('rendering/engine/shaders/graphWebGL.js', s => {
      const reject = '\n  if (discardFlag != 0u) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }\n';
      s = replaceExactly(s, '  v_discardFlag = discardFlag;\n\n', '  v_discardFlag = discardFlag;' + reject + '\n');
      for (const block of ['edgeLineStateBlock', 'edgeQuadStateBlock']) s = replaceExactly(s, '${' + block + '}\n', '${' + block + '}' + reject);
      return s;
    });
  }
  if (name === 'label-atomics') {
    await edit('labels/webgpuLabelCandidateShader.js', s => {
      s = replaceExactly(s, '  atomicMax(&slots.data[slot].score, key);', '  if (atomicLoad(&slots.data[slot].score) < key) { atomicMax(&slots.data[slot].score, key); }');
      return replaceExactly(s, '    atomicMax(&slots.data[slot].invertedId, ~id);', '    if (atomicLoad(&slots.data[slot].invertedId) < ~id) { atomicMax(&slots.data[slot].invertedId, ~id); }');
    });
  }
  if (name === 'edge-frames') {
    await fs.copyFile(new URL('./experiments/edge-frames.js', import.meta.url), path.join(directory, 'src/rendering/engine/ExperimentalEdgeFrames.js'));
    await edit('rendering/engine/GraphLayerWebGPU.js', s => {
      s = "import { EdgeFrameCache } from './ExperimentalEdgeFrames.js';\n" + s;
      // Only the edge layout receives compute visibility; no extra CPU buffers.
      const a = s.indexOf('  resolveEdgeBindings('), b = s.indexOf('  resolveEdgeVariant(', a);
      s = s.slice(0, a) + s.slice(a, b).replace('specs.push({ name, binding, visibility, type });', 'specs.push({ name, binding, visibility: visibility | GPUShaderStage.COMPUTE, type });') + s.slice(b);
      for (const field of ['EDGE_WGSL', 'EDGE_WEIGHTED_WGSL']) s = replaceExactly(s, `    const module = device.createShaderModule({ code: sources.${field} });`, `    this._geometryCache ??= new EdgeFrameCache(device);\n    const module = device.createShaderModule({ code: this._geometryCache.register(this, useIndices, effectiveVariant, sources.${field}) });`);
      s = replaceExactly(s, '    const effectiveEdgeCount = this.shouldRenderEdges() ? edgeCount : 0;', `    const effectiveEdgeCount = this.shouldRenderEdges() ? edgeCount : 0;\n    if (effectiveEdgeCount) {\n      this.getEdgeModule(useEdgeIndices, edgeVariant);\n      this._geometryCache.prepare(this, useEdgeIndices, edgeVariant, effectiveEdgeCount);\n    }`);
      return replaceExactly(s, 'passEncoder.setBindGroup(0, this.edgeBindGroup);', 'passEncoder.setBindGroup(0, this.edgeBindGroup);\n        passEncoder.setBindGroup(1, this._geometryCache.readGroup);', 4);
    });
    await edit('rendering/engine/GraphLayerWebGPUBase.js', s => {
      s = replaceExactly(s, 'layout: this.device.device.createPipelineLayout({ bindGroupLayouts: [layout] }),', 'layout: this.device.device.createPipelineLayout({ bindGroupLayouts: [layout, this._geometryCache.readLayout] }),');
      s = replaceExactly(s, 'accumulatePass.setBindGroup(0, this.edgeBindGroup);', 'accumulatePass.setBindGroup(0, this.edgeBindGroup);\n      accumulatePass.setBindGroup(1, this._geometryCache.readGroup);');
      return replaceExactly(s, '  destroy() {', '  destroy() {\n    this._geometryCache?.destroy();');
    });
  }
}
