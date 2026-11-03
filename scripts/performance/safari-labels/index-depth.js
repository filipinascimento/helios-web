// Development-only comparison. Entire reducer instances/modules are switched;
// normal graph, SVG, membership and placement use the frozen baseline source.
import { probe } from './probe.js';

const params = new URLSearchParams(location.search);
const tag = params.get('tag') ?? `index-depth-${Date.now()}`;
const nodes = Number(params.get('nodes') ?? 1000000);
const frame = document.querySelector('iframe'), status = document.querySelector('#status');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const post = async (name, data) => {
  const response = await fetch(`/__cost_report/${name}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  if (!response.ok) throw Error(await response.text());
};
const until = async (test, timeout = 120000) => {
  const end = performance.now() + timeout;
  while (!test()) { if (performance.now() > end) throw Error('Readiness deadline exceeded'); await wait(100); }
};
const errors = [];
window.addEventListener('unhandledrejection', event => errors.push(String(event.reason)));
frame.src = `/?session=0&nodes=${nodes}&seed=1&startup=0&mode=3d`;

try {
  await until(() => frame.contentWindow.__HELIOS_DIAGNOSTICS__?.ready);
  const w = frame.contentWindow, h = w.__helios;
  await h.ready;
  if (h.renderer.device.type !== 'webgpu') throw Error('Native WebGPU required');
  const layout = h.layout(), delegate = layout.positionDelegate;
  const gpu = h.renderer.device.device, s = h.behavior.labels._system;
  const profile = await (await fetch('/__label_profile_config')).json();
  // Import complete frozen modules; every variant receives the same scene's
  // GPU device/resources. Do not merely swap the LabelSystem prototype.
  const [{ WebGpuLabelCandidateReducer: Baseline }, { WebGpuLabelCandidateReducer: Current },
    { WebGpuIndexDepthLabelCandidateReducer: IndexDepth }] = await Promise.all([
    import(profile.baselineReducer), import(profile.currentReducer), import(profile.indexDepthReducer),
  ]);
  h.labels({ mode: 'off' });
  h.behavior.layout.pauseOnInteraction(false);
  layout.setSettings({ autoStopAtAlphaMin: true });
  layout.reheat('index-depth-prepare'); h.startLayout();
  const began = performance.now(), preparation = [];
  while (true) {
    await wait(1000);
    const record = { elapsedMs: performance.now() - began, alpha: delegate.alpha,
      epochs: delegate.getCompletedEpochs(), layoutEnabled: h.scheduler.layoutEnabled };
    preparation.push(record);
    status.textContent = `Cooling ${nodes} nodes: alpha ${record.alpha.toPrecision(4)}, epoch ${record.epochs}`;
    if (delegate.alpha <= layout.options.alphaMin && !h.scheduler.layoutEnabled) break;
    if (record.elapsedMs > 1200000) throw Error('Layout did not cool within 20 minutes');
  }
  await gpu.queue.onSubmittedWorkDone(); await wait(2000);
  h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
  h.stopLayout('index-depth-prepared'); await gpu.queue.onSubmittedWorkDone();
  const basePose = structuredClone(h.cameraPose()), settledEpoch = delegate.getCompletedEpochs();
  const meta = { source: profile.source, nodes, edges: h.network.edgeCount, basePose, settledEpoch,
    alpha: delegate.alpha, labelBudget: h.labels().maxVisible, preparation, userAgent: navigator.userAgent,
    dpr: w.devicePixelRatio, canvasPixels: [h.layers.canvas.width, h.layers.canvas.height], features: [...gpu.features],
    protocol: 'Same naturally cooled GPU positions; complete frozen reducer instances; normal graph/SVG/placement unchanged. Four 3s wheel-handler zoom legs, 4s rotation, 6s recovery. RAF/submission cadence is not presentation FPS.',
  };
  await post(`${tag}-prepared`, meta);
  const rotate = angle => {
    const q = basePose.rotation, y = Math.sin(angle / 2), c = Math.cos(angle / 2);
    return [c*q[0]+y*q[2], c*q[1]+y*q[3], c*q[2]-y*q[0], c*q[3]-y*q[1]];
  };
  let busy = false, batch = 0;
  const run = async (conditions, detailed = false) => {
    if (busy) throw Error('Comparison already running');
    busy = true;
    const id = `${tag}-batch${batch++}`;
    try {
      for (let index = 0; index < conditions.length; index++) {
        const condition = conditions[index];
        status.textContent = `${id}: ${index+1}/${conditions.length} ${condition}, reset/warmup`;
        h.labels({ mode: 'off' });
        await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
        s._readyTarget = null;
        s._destroyGpuReducer(); s._gpuReducerFailed = false;
        s.observer.invalidateRenderer();
        h.setCameraPose(basePose, { source: 'ui' }); h.scheduler.requestRender(); await wait(1200);
        const Reducer = condition.startsWith('index') ? IndexDepth : condition === 'current' ? Current : Baseline;
        const reducer = new Reducer(gpu, { imageWidth: condition === 'index512' ? 512 : 256 });
        s._gpuReducer = reducer; s._gpuReducerDevice = gpu;
        const reductions = []; let measuring = false;
        const originalReduce = reducer.reduce;
        reducer.reduce = function(request) {
          const at = w.performance.now(), capture = measuring;
          return originalReduce.call(this, request).then(value => {
            if (capture) reductions.push({ at, ms: w.performance.now()-at, metrics: value.reductionMetrics });
            return value;
          });
        };
        h.labels({ mode: condition === 'off' ? 'off' : 'auto' }); await wait(3500);
        await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
        if (condition !== 'off' && (s._gpuReducer !== reducer || s._gpuReducerFailed)) throw Error('Reducer changed/failed during warmup');
        if (delegate.getCompletedEpochs() !== settledEpoch || h.scheduler.layoutEnabled) throw Error('Stopped graph advanced');
        const validity = [], extent = [innerWidth, innerHeight, w.innerWidth, w.innerHeight, w.devicePixelRatio];
        const onBlur = () => validity.push('blur');
        const onVisibility = () => { if (document.hidden) validity.push('hidden'); };
        const onResize = () => validity.push('resize');
        window.addEventListener('blur', onBlur); window.addEventListener('resize', onResize);
        document.addEventListener('visibilitychange', onVisibility);
        if (document.hidden || !document.hasFocus()) validity.push('initial-unfocused');
        const p = probe(w, h, { detailed }), started = w.performance.now();
        measuring = true;
        const canvas = h.layers.canvas, rect = canvas.getBoundingClientRect();
        let previousPhase = '';
        try {
          await new Promise(resolve => {
            const step = () => {
              const elapsed = w.performance.now()-started;
              const phase = elapsed < 12000 ? (Math.floor(elapsed/3000)%2 ? 'zoom-out' : 'zoom-in') : 'rotate';
              if (phase !== previousPhase) { previousPhase = phase; p.phase(phase); status.textContent = `${id}: ${index+1}/${conditions.length} ${condition}, ${phase}`; }
              if (elapsed < 12000) {
                const distances = [1,.25,1,.125,1], leg = Math.floor(elapsed/3000), t = (elapsed-leg*3000)/3000;
                const distance = basePose.distance*distances[leg]*Math.pow(distances[leg+1]/distances[leg],t);
                canvas.dispatchEvent(new w.WheelEvent('wheel', { deltaY: Math.log(distance/h.cameraPose().distance)*1000,
                  clientX: rect.x+rect.width/2, clientY: rect.y+rect.height/2, bubbles: true, cancelable: true }));
              } else {
                const t = Math.min(1,(elapsed-12000)/4000);
                h.setCameraPose({ distance: basePose.distance, rotation: rotate(.6*Math.sin(Math.PI*t)) }, { source: 'ui' });
              }
              if (elapsed < 16000) w.requestAnimationFrame(step); else resolve();
            }; step();
          });
          p.phase('recovery'); await wait(6000);
        } finally {
          measuring = false;
          window.removeEventListener('blur', onBlur); window.removeEventListener('resize', onResize);
          document.removeEventListener('visibilitychange', onVisibility);
        }
        const data = await p.finish();
        await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
        const endEpoch = delegate.getCompletedEpochs();
        if (endEpoch !== settledEpoch || h.scheduler.layoutEnabled) validity.push('layout-advanced');
        if (condition !== 'off' && (s._gpuReducer !== reducer || s._gpuReducerFailed)) validity.push('reducer-replaced');
        if (data.errors.length || data.pendingAsync || data.maps.some(x => x.error)) validity.push('runtime-error');
        if (JSON.stringify(extent) !== JSON.stringify([innerWidth,innerHeight,w.innerWidth,w.innerHeight,w.devicePixelRatio])) validity.push('extent-changed');
        Object.assign(data, { condition, index, reductions, settledEpoch, endEpoch, endPose: h.cameraPose(), validity });
        await post(`${id}-${String(index).padStart(2,'0')}-${condition}`, data);
        if (validity.length) throw Error(`Invalid trial: ${validity.join(', ')}`);
      }
      h.labels({ mode: 'off' });
      await post(`${id}-done`, { conditions, errors, settledEpoch });
      busy = false; controls();
    } catch (error) {
      h.labels({ mode: 'off' });
      busy = false; status.textContent = `FAILED ${id}: ${error.stack}`;
      await post(`${id}-error`, { error: String(error.stack), conditions });
      throw error;
    }
  };
  const controls = () => {
    status.replaceChildren(document.createTextNode(`READY: ${nodes} nodes; epoch ${settledEpoch}. `));
    for (const [text, conditions] of [
      ['Screen 256/512', ['baseline','index256','index512','index512','baseline','index256','index256','index512','baseline']],
      ['Identical/refactor control', ['baseline','current','current','baseline','baseline','current']],
      ['Five pairs 256', ['baseline','index256','index256','baseline','baseline','index256','index256','baseline','baseline','index256']],
      ['Five pairs 512', ['baseline','index512','index512','baseline','baseline','index512','index512','baseline','baseline','index512']],
    ]) {
      const button = document.createElement('button'); button.textContent = text;
      button.onclick = () => run(conditions).catch(() => {}); status.append(button);
    }
  };
  window.__indexDepthExperiment = { run, h, s, gpu, meta, Baseline, Current, IndexDepth };
  controls();
  if (params.has('autorun')) await run(['baseline','index256','index512']);
} catch (error) {
  status.textContent = `FAILED ${tag}: ${error.stack}`;
  await post(`${tag}-error`, { error: String(error.stack) });
}
