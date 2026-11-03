import { probe } from './probe.js';
import { attributeCpu } from './cpu-attribution.js';

export function install({ detailed = false } = {}) {
  const outer = window.top.document, w = outer.querySelector('iframe').contentWindow;
  const h = w.__helios;
  if (h.scheduler.layoutEnabled) throw Error('Wait for normal layout cooling');
  const button = outer.createElement('button');
  button.textContent = detailed ? 'Run CPU attribution' : 'Run visible / hidden / off controls';
  button.onclick = () => { button.disabled = true; run(outer, w, h, detailed); };
  outer.querySelector('#status').append(button);
}

async function run(outer, w, h, detailed) {
  const s = h.behavior.labels._system, gpu = h.renderer.device.device;
  const status = outer.querySelector('#status'), tag = `attribution-${detailed ? 'cpu' : 'plain'}-${Date.now()}`;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const post = async (name, data) => {
    const response = await fetch(`/__cost_report/${name}`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (!response.ok) throw Error(await response.text());
  };
  const pose = structuredClone(h.cameraPose()), mode = h.labels().mode;
  const layer = s.renderer.group, visibility = layer.style.visibility;
  const delegate = h.layout().positionDelegate, epoch = delegate.getCompletedEpochs();
  const conditions = detailed ? ['normal', 'hidden', 'hidden', 'normal']
    : ['off', 'normal', 'hidden', 'hidden', 'off', 'normal', 'normal', 'hidden', 'off'];
  const rotate = angle => {
    const q = pose.rotation, a = Math.sin(angle / 2), b = Math.cos(angle / 2);
    return [b*q[0]+a*q[2], b*q[1]+a*q[3], b*q[2]-a*q[0], b*q[3]-a*q[1]];
  };
  let activeProbe = null, attribution = null;
  try {
    const config = await (await fetch('/__label_profile_config')).json();
    await post(`${tag}-meta`, { source: config.source, pose, epoch, alpha: delegate.alpha,
      nodes: h.network.nodeCount, userAgent: w.navigator.userAgent, conditions, detailed,
      notes: ['Hidden is a diagnostic control only; normal label processing remains enabled.',
        'No graph-buffer changes, label-budget reduction, or production policy changes.'] });
    for (let index = 0; index < conditions.length; index++) {
      const condition = conditions[index];
      status.textContent = `${tag}: ${index+1}/${conditions.length} ${condition} — warmup`;
      layer.style.visibility = visibility;
      h.labels({ mode: 'off' });
      await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
      s._readyTarget = null;
      h.setCameraPose(pose, { source: 'ui' }); h.scheduler.requestRender(); await wait(1500);
      h.labels({ mode: condition === 'off' ? 'off' : 'auto' }); await wait(3000);
      await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
      if (condition === 'hidden') layer.style.visibility = 'hidden';
      let phase = 'initial';
      const p = activeProbe = probe(w, h);
      if (detailed) attribution = attributeCpu({ system: s, transition: s.transitionManager,
        placement: s.placementTracker, observer: s.observer, svg: s.renderer,
        diagnostics: s.diagnostics, snapshot: s.snapshotProvider, host: s.host },
      { now: () => w.performance.now(), phase: () => phase });
      const began = w.performance.now(), canvas = h.layers.canvas, rect = canvas.getBoundingClientRect();
      await new Promise(resolve => {
        const step = () => {
          const elapsed = w.performance.now() - began;
          const next = elapsed < 12000 ? (Math.floor(elapsed/3000)%2 ? 'zoom-out' : 'zoom-in')
            : elapsed < 16000 ? 'rotate' : 'recovery';
          if (next !== phase) { phase = next; p.phase(phase);
            status.textContent = `${tag}: ${index+1}/${conditions.length} ${condition} — ${phase}`; }
          if (elapsed < 12000) {
            const scales = [1,.25,1,.125,1], leg = Math.floor(elapsed/3000), t = (elapsed%3000)/3000;
            const distance = pose.distance*scales[leg]*Math.pow(scales[leg+1]/scales[leg], t);
            canvas.dispatchEvent(new w.WheelEvent('wheel', { deltaY: Math.log(distance/h.cameraPose().distance)*1000,
              clientX: rect.x+rect.width/2, clientY: rect.y+rect.height/2, bubbles: true, cancelable: true }));
          } else if (elapsed < 16000) {
            h.setCameraPose({ distance: pose.distance, rotation: rotate(.6*Math.sin(Math.PI*(elapsed-12000)/4000)) }, { source: 'ui' });
          } else h.setCameraPose(pose, { source: 'ui' });
          if (elapsed < 22000) w.requestAnimationFrame(step); else resolve();
        }; step();
      });
      const cpuAttribution = attribution?.finish() ?? null; attribution = null;
      const data = await p.finish(); activeProbe = null;
      const at = w.performance.now(); await gpu.queue.onSubmittedWorkDone();
      Object.assign(data, { index, condition, cpuAttribution, queueDrainMs: w.performance.now()-at,
        epoch, endEpoch: delegate.getCompletedEpochs(), alpha: delegate.alpha, endPose: h.cameraPose() });
      if (data.errors.length || data.pendingAsync || data.endEpoch !== epoch || h.scheduler.layoutEnabled) throw Error('Invalid attribution trial');
      await post(`${tag}-${String(index).padStart(2,'0')}-${condition}`, data);
    }
    await post(`${tag}-done`, { conditions, epoch, alpha: delegate.alpha });
    status.textContent = `DONE ${tag}: ${conditions.length} trials`;
  } catch (error) {
    status.textContent = `FAILED ${tag}: ${error.stack}`;
    await post(`${tag}-error`, { error: String(error.stack) });
  } finally {
    attribution?.finish(); if (activeProbe) await activeProbe.finish();
    layer.style.visibility = visibility;
    h.setCameraPose(pose, { source: 'ui' }); h.labels({ mode });
  }
}
