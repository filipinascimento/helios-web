// Development-only component controls. No production modules are modified.
import { probe } from './probe.js';

const params = new URLSearchParams(location.search);
const tag = params.get('tag') ?? 'settled';
const nodes = Number(params.get('nodes') ?? 1000000);
const frame = document.querySelector('iframe');
const status = document.querySelector('#status');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const post = async (name, data) => {
  const response = await fetch(`/__cost_report/${name}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  if (!response.ok) throw Error(await response.text());
};
const until = async (test, timeout = 120000) => {
  const deadline = performance.now() + timeout;
  while (!test()) {
    if (performance.now() > deadline) throw Error('Readiness deadline exceeded');
    await wait(100);
  }
};
const button = (text, action) => {
  const element = document.createElement('button'); element.textContent = text;
  element.onclick = () => { element.disabled = true; action(); }; status.append(element);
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
  h.labels({ mode: 'off' });
  h.behavior.layout.pauseOnInteraction(false);
  layout.setSettings({ autoStopAtAlphaMin: true });
  layout.reheat('settled-label-profile'); h.startLayout();
  const started = performance.now(), preparation = [];
  while (true) {
    await wait(1000);
    const record = { elapsedMs: performance.now() - started, alpha: delegate.alpha,
      epochs: delegate.getCompletedEpochs(), state: h.scheduler.getLayoutState(),
      pose: h.cameraPose() };
    preparation.push(record);
    status.textContent = `Cooling normally: alpha ${record.alpha.toPrecision(4)} / ${layout.options.alphaMin}; ${record.epochs} completed epochs; ${(record.elapsedMs / 1000).toFixed(0)} s`;
    if (delegate.alpha <= layout.options.alphaMin && !h.scheduler.layoutEnabled) break;
    if (performance.now() - started > 1200000) throw Error('Layout did not cool within 20 minutes');
  }
  await gpu.queue.onSubmittedWorkDone();
  await wait(2500);
  h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
  h.stopLayout('settled-label-profile');
  await gpu.queue.onSubmittedWorkDone();
  const basePose = structuredClone(h.cameraPose()), settledEpoch = delegate.getCompletedEpochs();
  const settledPositionVersion = delegate.version;
  const meta = { source: profile.source, nodes, edges: h.network.edgeCount, userAgent: w.navigator.userAgent,
    viewport: basePose.viewport, canvasPixels: [h.layers.canvas.width, h.layers.canvas.height],
    features: [...gpu.features], basePose, settledEpoch, settledPositionVersion,
    alpha: delegate.alpha, alphaMin: layout.options.alphaMin,
    settings: { ...layout.options, helios: undefined }, preparation,
    protocol: 'Default GPU force layout cools naturally to alphaMin and stops; same unchanged positions in every trial. Four 3s wheel-event zoom legs base -> base/4 -> base -> base/8 -> base, then 4s quaternion rotation out/back, then 6s recovery. Scripted input, not native trackpad. Plain three-way balanced order; detailed controls reported separately.',
  };
  // Options are configuration values; remove runtime objects if supplied by a caller.
  delete meta.settings.network; delete meta.settings.renderer;
  await post(`${tag}-prepared`, meta);
  const layer = w.document.querySelector('.helios-label-layer');
  if (!layer) throw Error('Label layer missing');
  let batch = 0, busy = false;
  const controls = () => {
    status.replaceChildren(document.createTextNode(`READY: ${nodes} nodes, ${settledEpoch} epochs, alpha ${delegate.alpha}. `));
    button('Run labels/paint comparison', () => run(false));
    button('Run detailed component controls', () => run(true));
    button('Show normal labels', () => { h.labels({ mode: 'auto' }); controls(); });
  };
  const rotate = angle => {
    const q = basePose.rotation, y = Math.sin(angle / 2), c = Math.cos(angle / 2);
    return [c * q[0] + y * q[2], c * q[1] + y * q[3], c * q[2] - y * q[0], c * q[3] - y * q[1]];
  };
  const run = async detailed => {
    if (busy) return; busy = true;
    const id = `${tag}-batch${batch++}-${detailed ? 'detail' : 'plain'}`;
    const conditions = detailed
      ? ['on', 'no-ink', 'no-dom', 'no-target', 'off', 'scan-only', 'scan-only', 'off', 'no-target', 'no-dom', 'no-ink', 'on']
      : ['off', 'on', 'no-ink', 'no-ink', 'off', 'on', 'on', 'no-ink', 'off'];
    try {
      for (let i = 0; i < conditions.length; i++) {
        const condition = conditions[i], labels = !['off', 'scan-only'].includes(condition);
        status.textContent = `${id}: ${i + 1}/${conditions.length} ${condition} — reset`;
        layer.style.visibility = '';
        h.labels({ mode: 'off' });
        await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
        s._readyTarget = null;
        h.setCameraPose(basePose, { source: 'ui' });
        h.scheduler.requestRender(); await wait(1500);
        h.labels({ mode: labels ? 'auto' : 'off' }); await wait(3000);
        await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
        if (delegate.getCompletedEpochs() !== settledEpoch || h.scheduler.layoutEnabled) throw Error('Layout advanced after cooling');
        const restores = [];
        if (['no-ink', 'no-dom', 'no-target'].includes(condition)) layer.style.visibility = 'hidden';
        if (condition === 'no-dom') {
          const original = s.renderer.render;
          s.renderer.render = entries => entries?.length ?? 0;
          restores.push(() => { s.renderer.render = original; });
        }
        if (condition === 'no-target') {
          const original = s._updateTarget;
          s._updateTarget = () => {};
          restores.push(() => { delete s._updateTarget; if (s._updateTarget !== original) s._updateTarget = original; });
          s._readyTarget = null;
        }
        const p = probe(w, h, { detailed });
        const began = w.performance.now(), scans = [];
        let scanPending = null, lastScanAt = -Infinity, previousPhase = '';
        const scanOnly = now => {
          if (condition !== 'scan-only' || scanPending || now - lastScanAt < 100) return;
          const snapshot = s.host.captureFrameSnapshot(s.config);
          const resources = s.host.getLabelRenderResources(snapshot.frameId);
          lastScanAt = now;
          const record = { at: now - began };
          scans.push(record);
          scanPending = s._gpuReducer.reduce({ renderResources: resources, snapshotToken: snapshot,
            identityEpoch: snapshot.identityEpoch,
            config: { tileSizePx: 48, statePriority: true, globalReservoirSize: 480,
              maxReducedCandidates: 2880, minScreenRadiusPx: 0 } })
            .then(result => { record.ms = w.performance.now() - now; record.count = result.candidates?.length ?? result.count; },
              error => { record.error = String(error); })
            .finally(() => { scanPending = null; });
        };
        const canvas = h.layers.canvas, rect = canvas.getBoundingClientRect();
        await new Promise(resolve => {
          const step = () => {
            const elapsed = w.performance.now() - began;
            const phase = elapsed < 12000 ? (Math.floor(elapsed / 3000) % 2 ? 'zoom-out' : 'zoom-in') : 'rotate';
            if (phase !== previousPhase) { previousPhase = phase; p.phase(phase); status.textContent = `${id}: ${i + 1}/${conditions.length} ${condition} — ${phase}`; }
            if (elapsed < 12000) {
              const distances = [1, .25, 1, .125, 1], leg = Math.floor(elapsed / 3000), t = (elapsed - leg * 3000) / 3000;
              const distance = basePose.distance * distances[leg] * Math.pow(distances[leg + 1] / distances[leg], t);
              canvas.dispatchEvent(new w.WheelEvent('wheel', { deltaY: Math.log(distance / h.cameraPose().distance) * 1000,
                clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2, bubbles: true, cancelable: true }));
            } else {
              const t = Math.min(1, (elapsed - 12000) / 4000);
              h.setCameraPose({ distance: basePose.distance, rotation: rotate(.6 * Math.sin(Math.PI * t)) }, { source: 'ui' });
            }
            scanOnly(w.performance.now());
            if (elapsed < 16000) w.requestAnimationFrame(step); else resolve();
          }; step();
        });
        p.phase('recovery'); status.textContent = `${id}: ${i + 1}/${conditions.length} ${condition} — recovery`;
        await wait(6000);
        await scanPending;
        const endEpoch = delegate.getCompletedEpochs();
        const data = await p.finish();
        const drain = w.performance.now(); await gpu.queue.onSubmittedWorkDone();
        data.queueDrainMs = w.performance.now() - drain;
        restores.reverse().forEach(restore => restore()); layer.style.visibility = '';
        Object.assign(data, { condition, index: i, batch: id, settledEpoch, endEpoch,
          endPose: h.cameraPose(), alpha: delegate.alpha, scans });
        if (endEpoch !== settledEpoch || h.scheduler.layoutEnabled) throw Error('Static-layout invariant failed');
        if (data.errors.length || data.maps.some(x => x.error) || data.pendingAsync || scans.some(x => x.error)) throw Error(`Invalid trial ${id}/${i}`);
        await post(`${id}-${String(i).padStart(2, '0')}-${condition}`, data);
      }
      h.labels({ mode: 'off' });
      await post(`${id}-done`, { trials: conditions.length, conditions, settledEpoch, alpha: delegate.alpha, errors });
      busy = false; controls();
    } catch (error) {
      status.textContent = `FAILED ${id}: ${error.stack}`;
      await post(`${id}-error`, { error: String(error.stack) });
      busy = false;
    }
  };
  controls();
} catch (error) {
  status.textContent = `FAILED ${tag}: ${error.stack}`;
  await post(`${tag}-error`, { error: String(error.stack) });
}
