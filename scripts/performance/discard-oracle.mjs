// Same-input oracle, run after timings and the normal screenshot. Only the
// isolated early-discard candidate invokes this. No production entry point imports it.
export async function compareDiscardShaders(helios, WebGpuLabelCandidateReducer) {
  const renderer = helios.renderer, layer = renderer.graphLayer, gpu = renderer.device.device;
  if (!gpu) throw new Error('The same-input discard oracle requires WebGPU');
  const branches = ['VertexOutput', 'EdgeVertexOutput'].map(type =>
    `  if (discardFlag != 0u) { var rejected: ${type}; rejected.position = vec4<f32>(2.0, 2.0, 2.0, 1.0); return rejected; }\n`);
  const fields = ['nodeModules', 'edgeModules', 'edgeWeightedModules', 'nodePipelineCache',
    'edgePipelineCache', 'edgeQuadPipelineCache', 'edgePipeline', 'edgeQuadPipeline',
    'edgeWeightedPipeline', 'edgeWeightedQuadPipeline', 'edgeWeightedModule', 'weightedPipelineFormats'];
  const saved = Object.fromEntries(fields.map(key => [key, layer[key]]));
  const banks = [0, 1].map(() => Object.fromEntries(fields.map(key => [key, saved[key] instanceof Map ? new Map() : null])));
  const createShaderModule = gpu.createShaderModule;
  const wasRunning = helios.scheduler.running;
  const originalTarget = renderer.renderTarget;
  const target = renderer.createFramebuffer(helios.layers.canvas.width, helios.layers.canvas.height);
  const reducer = new WebGpuLabelCandidateReducer(gpu), errors = [], rows = [];
  let reference = false, removedBranches = 0, candidateBranches = 0;
  const onError = event => errors.push(event.error.message);
  gpu.addEventListener('uncapturederror', onError);
  gpu.createShaderModule = function (descriptor) {
    let code = descriptor.code;
    for (const branch of branches) {
      const count = code.split(branch).length - 1;
      if (reference) { removedBranches += count; code = code.replaceAll(branch, ''); }
      else candidateBranches += count;
    }
    return createShaderModule.call(this, { ...descriptor, code });
  };
  const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    x => x.toString(16).padStart(2, '0')).join('');
  try {
    // Stop automatic callbacks so both shaders see the exact same prepared frame.
    // Direct renderer calls do not emit Helios render events or advance label history.
    helios.scheduler.stop();
    await gpu.queue.onSubmittedWorkDone();
    renderer.setRenderTarget(target);
    const frame = helios.scheduler.currentFrame;
    if (!frame) throw new Error('Missing prepared frame for discard oracle');
    for (const mode of [0, 1, 1, 0]) {
      reference = mode === 0;
      Object.assign(layer, banks[mode]);
      renderer.render(frame);
      await gpu.queue.onSubmittedWorkDone();
      for (const key of fields) banks[mode][key] = layer[key];
      const pixels = await renderer.readPixels(target, { x: 0, y: 0, width: target.width, height: target.height });
      const background = renderer.clearColor.slice(0, 3).map(value => Math.round(value * 255));
      let occupied = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (Math.abs(pixels[i] - background[0]) + Math.abs(pixels[i + 1] - background[1])
          + Math.abs(pixels[i + 2] - background[2]) > 24) occupied++;
      }
      if (occupied < 100) throw new Error('Discard oracle framebuffer is blank or nearly blank');
      const reduced = await reducer.reduce({ renderResources: layer.getLabelRenderResources(), identityEpoch: 1,
        config: { tileSizePx: 48, statePriority: true, globalReservoirSize: 480, maxReducedCandidates: 2880 } });
      const candidates = reduced.canonicalCandidates;
      const canonical = JSON.stringify(['ids', 'identityEpochs', 'anchorX', 'anchorY', 'depth', 'areaBand', 'semanticBand', 'utilityBands']
        .map(key => Array.from(candidates[key])));
      rows.push({ mode: reference ? 'original' : 'early-discard', pixels: await hash(pixels), occupied,
        candidates: await hash(new TextEncoder().encode(canonical)), count: candidates.count,
        readbackBytes: reduced.reductionMetrics.readbackBytes });
    }
    if (!removedBranches || !candidateBranches) throw new Error('Discard oracle did not compile both shader versions');
    if (errors.length) throw new Error(errors.join('\n'));
    const exact = rows.every(row => row.pixels === rows[0].pixels && row.candidates === rows[0].candidates
      && row.count === rows[0].count && row.readbackBytes === rows[0].readbackBytes);
    if (!exact) throw new Error(`Same-input discard oracle differs: ${JSON.stringify(rows)}`);
    return { exact, removedBranches, candidateBranches, rows, errors };
  } finally {
    gpu.createShaderModule = createShaderModule;
    gpu.removeEventListener('uncapturederror', onError);
    Object.assign(layer, saved);
    renderer.setRenderTarget(originalTarget ?? null);
    reducer.destroy(); target.texture.destroy(); target.depthTexture?.destroy();
    if (wasRunning) helios.scheduler.start();
  }
}
