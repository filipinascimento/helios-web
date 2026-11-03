// Diagnostic only: project a fixed bounded cohort through the actual camera.
// Graph positions remain on the GPU; use only the existing label world cache.
import { probe } from './probe.js';

export function install() {
  const outer = window.top.document, w = outer.querySelector('iframe')?.contentWindow;
  const h = w?.__helios;
  if (!h || h.scheduler.layoutEnabled || h.layout().positionDelegate.alpha > h.layout().options.alphaMin) {
    throw Error('The layout must finish cooling before installing this control');
  }
  const button = outer.createElement('button');
  button.textContent = 'Run actual-camera fixed-cohort controls';
  button.onclick = () => { button.disabled = true; run(outer, w, h); };
  outer.querySelector('#status').append(button);
}

async function run(outer, w, h) {
  const status = outer.querySelector('#status'), tag = `motion120-${Date.now()}`;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const post = async (name, value) => {
    const response = await fetch(`/__cost_report/${name}`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    if (!response.ok) throw Error(await response.text());
  };
  const s = h.behavior.labels._system, gpu = h.renderer.device.device;
  const delegate = h.layout().positionDelegate, epoch = delegate.getCompletedEpochs();
  const pose = structuredClone(h.cameraPose()), mode = h.labels().mode;
  const originalRender = h.renderer.render, originalSvgRender = s.renderer.render;
  let clone = null, activeProbe = null, entries = [], fixed = [], lastQuality = null;
  const rotation = angle => {
    const q = pose.rotation, a = Math.sin(angle / 2), b = Math.cos(angle / 2);
    return [b*q[0]+a*q[2], b*q[1]+a*q[3], b*q[2]-a*q[0], b*q[3]-a*q[1]];
  };
  try {
    status.textContent = `${tag}: prepare the current 120-label cohort`;
    s.renderer.render = function(value, ...args) { entries = value; return originalSvgRender.call(this, value, ...args); };
    h.labels({ mode: 'auto' }); h.scheduler.requestRender(); await wait(4000);
    await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
    s.renderer.render = originalSvgRender;
    if (entries.length !== 120) throw Error(`Expected 120 settled entries; got ${entries.length}`);
    clone = s.renderer.group.cloneNode(true); clone.setAttribute('class', 'actual-camera-cohort-probe');
    fixed = [...clone.children].map(node => {
      const id = Number(node.getAttribute('data-node-id')), entry = entries.find(value => value.id === id);
      const world = s.observer._worldById.get(id);
      if (!entry || !world) throw Error(`Missing bounded cached geometry for ${id}`);
      return { node, id, world: { ...world }, dx: entry.x-entry.anchorX, dy: entry.y-entry.anchorY,
        width: entry.widthPx, height: entry.heightPx, text: node.textContent };
    });
    if (fixed.length !== 120) throw Error('Cloned cohort size mismatch');
    const ids = Uint32Array.from(fixed.map(value => value.id));
    const positions = Float32Array.from(fixed.flatMap(value => [value.world.x, value.world.y, value.world.z]));
    const profile = await (await fetch('/__label_profile_config')).json();
    await post(`${tag}-meta`, { source: profile.source, epoch, alpha: delegate.alpha, pose,
      count: fixed.length, userAgent: w.navigator.userAgent, fixed: fixed.map(({ node, ...value }) => value),
      protocol: 'Same naturally cooled scene. Fixed cohort uses 120 existing cached label-world positions, projected after each actual graph render through the current camera. Same fonts/outlines and fixed screen offsets. Clipping retained. No selection/replacement/fades in fixed controls. Four 3s wheel zoom legs and 4s rotation, then 6s recovery. Three balanced repetitions. Diagnostic only; fixed membership can thin or overlap during motion.' });
    h.labels({ mode: 'off' }); await s._inFlight; await s.observer._inFlight;
    clone.style.visibility = 'hidden'; h.layers.svg.append(clone);
    const conditions = ['off','fixed-visible','normal','fixed-hidden',
      'fixed-hidden','normal','fixed-visible','off', 'normal','off','fixed-hidden','fixed-visible'];
    const updateFixed = () => {
      const snapshot = s.host.captureFrameSnapshot(s.config);
      const observations = s.host.projectPositions(ids, positions, snapshot);
      const width = snapshot.viewport.width, height = snapshot.viewport.height;
      let visible = 0, clipped = 0, attachmentError = 0;
      const cells = new Set();
      for (const value of fixed) {
        const observed = observations.get(value.id), node = value.node;
        if (!observed || observed.hardInvalid) { node.style.opacity = '0'; clipped++; continue; }
        const x = observed.anchorX + value.dx, y = observed.anchorY + value.dy;
        const tx = x.toFixed(3), ty = y.toFixed(3);
        node.setAttribute('transform', `translate(${tx} ${ty})`); node.style.opacity = '1';
        attachmentError = Math.max(attachmentError, Math.abs(Number(tx)-x), Math.abs(Number(ty)-y));
        if (x+value.width/2>0 && x-value.width/2<width && y+value.height/2>0 && y-value.height/2<height) {
          visible++;
          cells.add(`${Math.max(0, Math.min(3, Math.floor(x*4/width)))},${Math.max(0, Math.min(3, Math.floor(y*4/height)))}`);
        }
      }
      lastQuality = { visible, clipped, cells: cells.size, attachmentError, count: clone.children.length };
    };
    for (let index = 0; index < conditions.length; index++) {
      const condition = conditions[index], isFixed = condition.startsWith('fixed-');
      status.textContent = `${tag}: ${index+1}/${conditions.length} ${condition} — reset`;
      h.renderer.render = originalRender; clone.style.visibility = 'hidden'; h.labels({ mode: 'off' });
      await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone(); s._readyTarget = null;
      h.setCameraPose(pose, { source: 'ui' }); h.scheduler.requestRender(); await wait(1500);
      if (condition === 'normal') h.labels({ mode: 'auto' });
      await wait(3000); await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
      if (epoch !== delegate.getCompletedEpochs() || h.scheduler.layoutEnabled) throw Error('Layout changed');
      clone.style.visibility = condition === 'fixed-visible' ? 'visible' : 'hidden';
      const updateMs = [], quality = [];
      let previousSampleAt = -Infinity;
      if (isFixed) h.renderer.render = function(...args) {
        const value = originalRender.apply(this, args), start = w.performance.now(); updateFixed();
        updateMs.push(w.performance.now()-start); return value;
      };
      const p = activeProbe = probe(w, h), began = w.performance.now(), canvas = h.layers.canvas;
      const rect = canvas.getBoundingClientRect(); let previousPhase = '';
      await new Promise(resolve => {
        const step = () => {
          const elapsed = w.performance.now()-began;
          const phase = elapsed < 12000 ? (Math.floor(elapsed/3000)%2 ? 'zoom-out' : 'zoom-in') : elapsed < 16000 ? 'rotate' : 'recovery';
          if (phase !== previousPhase) { p.phase(phase); previousPhase = phase; status.textContent = `${tag}: ${index+1}/${conditions.length} ${condition} — ${phase}`; }
          if (elapsed < 12000) {
            const distances = [1,.25,1,.125,1], leg = Math.floor(elapsed/3000), t = (elapsed%3000)/3000;
            const distance = pose.distance*distances[leg]*Math.pow(distances[leg+1]/distances[leg],t);
            canvas.dispatchEvent(new w.WheelEvent('wheel', { deltaY: Math.log(distance/h.cameraPose().distance)*1000,
              clientX: rect.x+rect.width/2, clientY: rect.y+rect.height/2, bubbles:true, cancelable:true }));
          } else if (elapsed < 16000) h.setCameraPose({ distance:pose.distance, rotation:rotation(.6*Math.sin(Math.PI*(elapsed-12000)/4000)) }, { source:'ui' });
          else if (previousPhase === 'recovery') h.setCameraPose(pose, { source:'ui' });
          if (isFixed && elapsed-previousSampleAt>=500 && lastQuality) {
            quality.push({ at:elapsed, phase, ...lastQuality }); previousSampleAt=elapsed;
          }
          if (elapsed < 22000) w.requestAnimationFrame(step); else resolve();
        }; step();
      });
      const data = await p.finish(); activeProbe = null;
      h.renderer.render = originalRender; await gpu.queue.onSubmittedWorkDone();
      Object.assign(data, { condition,index,epoch,endEpoch:delegate.getCompletedEpochs(),alpha:delegate.alpha,
        endPose:h.cameraPose(), fixedQuality:quality, fixedUpdateMs:updateMs });
      if (data.endEpoch!==epoch || data.errors.length || data.pendingAsync || quality.some(value=>value.count!==120 || value.attachmentError>.001)) throw Error('Invalid trial');
      await post(`${tag}-${String(index).padStart(2,'0')}-${condition}`,data);
    }
    await post(`${tag}-done`, {conditions, epoch, count:120});
    status.textContent = `DONE ${tag}: ${conditions.length} actual-camera controls`;
  } catch(error) {
    status.textContent = `FAILED ${tag}: ${error.stack}`; await post(`${tag}-error`,{error:String(error.stack)});
  } finally {
    if (activeProbe) await activeProbe.finish();
    h.renderer.render=originalRender; s.renderer.render=originalSvgRender;
    clone?.remove(); h.setCameraPose(pose,{source:'ui'}); h.labels({mode});
  }
}
