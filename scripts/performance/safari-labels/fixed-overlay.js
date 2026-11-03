// Profiling-only control: exactly 120 immutable texts, no label selection,
// membership changes, tracking, fades, or changes to graph-position buffers.
export function install() {
  const outer = window.top.document, scene = outer.querySelector('iframe');
  const w = scene?.contentWindow, h = w?.__helios;
  if (!h || h.scheduler.layoutEnabled || h.layout().positionDelegate.alpha > h.layout().options.alphaMin) {
    throw Error('Keep the existing fully cooled profiling scene open');
  }
  if (outer.querySelector('#fixed-overlay-control')) return;
  const control = outer.createElement('button');
  control.id = 'fixed-overlay-control'; control.textContent = 'Run fixed 120-label overlay controls';
  outer.querySelector('#status').append(control);
  control.onclick = () => { control.disabled = true; run(outer, w, h); };
}

async function run(outer, w, h) {
  const status = outer.querySelector('#status'), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const tag = `fixed120-${Date.now()}`;
  const post = async (name, data) => {
    const response = await fetch(`/__cost_report/${name}`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (!response.ok) throw Error(await response.text());
  };
  const s = h.behavior.labels._system, gpu = h.renderer.device.device;
  const delegate = h.layout().positionDelegate, epoch = delegate.getCompletedEpochs();
  const pose = structuredClone(h.cameraPose());
  const svg = h.layers.svg, canvas = h.layers.canvas;
  const oldSvgStyle = svg.getAttribute('style'), oldCanvasVisibility = canvas.style.visibility;
  const render = h.renderer.render;
  const style = w.document.createElement('style');
  let clone = null, originalMode = h.labels().mode;
  const errors = [];
  const onError = event => errors.push(String(event.message ?? event.error?.message ?? event.reason ?? event));
  w.addEventListener('error', onError); w.addEventListener('unhandledrejection', onError);
  gpu.addEventListener('uncapturederror', onError);
  try {
    h.labels({ mode: 'auto' }); await wait(3000); await s._inFlight; await s.observer._inFlight;
    await gpu.queue.onSubmittedWorkDone();
    const group = s.renderer.group;
    const texts = [...group.children].filter(node => node.tagName.toLowerCase() === 'text');
    if (texts.length !== 120) throw Error(`Expected exactly 120 settled label nodes; found ${texts.length}`);
    clone = group.cloneNode(true); clone.setAttribute('class', 'fixed-label-overlay-probe');
    const fixed = [...clone.children].map(node => {
      const match = node.getAttribute('transform')?.match(/translate\(([-\d.eE]+)[ ,]+([-\d.eE]+)\)/);
      if (!match) throw Error('Missing label translation');
      node.style.opacity = '1';
      return { node, x: Number(match[1]), y: Number(match[2]), text: node.textContent };
    });
    const profile = await (await fetch('/__label_profile_config')).json();
    await post(`${tag}-meta`, { source: profile.source, epoch, alpha: delegate.alpha, pose,
      viewport: pose.viewport, userAgent: w.navigator.userAgent, count: fixed.length,
      fixed: fixed.map(({ x, y, text }) => ({ x, y, text })), svg: clone.outerHTML,
      protocol: 'Same 120 texts/styles/identities in every visible-overlay trial. Original labels disabled. Four 2s zoom legs plus 4s rotation. Independent synthetic translation of fixed overlay, identical across paired movement conditions. Forward/reverse order. Frozen/blank controls suppress graph draws; no graph buffers are updated by the profiler.' });
    h.labels({ mode: 'off' }); await s._inFlight; await s.observer._inFlight;
    svg.append(clone);
    const conditions = ['graph-none', 'graph-static', 'graph-moving', 'graph-group', 'graph-isolated',
      'graph-no-blur', 'frozen-moving', 'blank-moving'];
    const trials = [...conditions, ...conditions.slice().reverse()];
    const rotation = angle => {
      const q = pose.rotation, a = Math.sin(angle / 2), b = Math.cos(angle / 2);
      return [b*q[0]+a*q[2], b*q[1]+a*q[3], b*q[2]-a*q[0], b*q[3]-a*q[1]];
    };
    for (let index = 0; index < trials.length; index++) {
      const condition = trials[index], frozen = condition === 'frozen-moving' || condition === 'blank-moving';
      status.textContent = `${tag}: ${index+1}/${trials.length} ${condition} — reset`;
      h.renderer.render = render; svg.setAttribute('style', oldSvgStyle ?? '');
      canvas.style.visibility = oldCanvasVisibility; style.remove();
      clone.style.visibility = 'hidden'; clone.removeAttribute('transform');
      for (const { node, x, y } of fixed) node.setAttribute('transform', `translate(${x} ${y})`);
      h.setCameraPose(pose, { source: 'ui' }); h.scheduler.requestRender();
      await wait(1500); await gpu.queue.onSubmittedWorkDone();
      clone.style.visibility = condition === 'graph-none' ? 'hidden' : 'visible';
      if (condition === 'graph-isolated') {
        svg.style.transform = 'translateZ(0)'; svg.style.willChange = 'transform'; svg.style.isolation = 'isolate';
      }
      if (condition === 'graph-no-blur') {
        style.textContent = '* { backdrop-filter:none!important; -webkit-backdrop-filter:none!important; }';
        w.document.head.append(style);
      }
      if (condition === 'blank-moving') canvas.style.visibility = 'hidden';
      const frames = [], renders = [], domMs = [], events = [];
      h.renderer.render = function(...args) {
        if (frozen) return false;
        renders.push(w.performance.now()); return render.apply(this, args);
      };
      await wait(500);
      if (clone.children.length !== 120 || delegate.getCompletedEpochs() !== epoch || h.scheduler.layoutEnabled) throw Error('Fixed-scene invariant failed');
      const rect = canvas.getBoundingClientRect(), began = w.performance.now();
      status.textContent = `${tag}: ${index+1}/${trials.length} ${condition} — measuring`;
      renders.length = 0;
      await new Promise(resolve => {
        const step = timestamp => {
          const elapsed = w.performance.now() - began; frames.push(timestamp);
          if (elapsed < 8000) {
            const distances = [1, .25, 1, .125, 1], leg = Math.floor(elapsed / 2000), t = (elapsed % 2000) / 2000;
            const distance = pose.distance * distances[leg] * Math.pow(distances[leg+1] / distances[leg], t);
            canvas.dispatchEvent(new w.WheelEvent('wheel', { deltaY: Math.log(distance / h.cameraPose().distance)*1000,
              clientX: rect.x+rect.width/2, clientY: rect.y+rect.height/2, bubbles: true, cancelable: true }));
          } else {
            h.setCameraPose({ distance: pose.distance, rotation: rotation(.6*Math.sin(Math.PI*Math.min(1,(elapsed-8000)/4000))) }, { source: 'ui' });
          }
          const at = w.performance.now();
          if (!['graph-none','graph-static'].includes(condition)) {
            const dx = 55*Math.sin(elapsed*.003), dy = 35*Math.sin(elapsed*.004);
            if (condition === 'graph-group') clone.setAttribute('transform', `translate(${dx.toFixed(3)} ${dy.toFixed(3)})`);
            else for (const { node, x, y } of fixed) node.setAttribute('transform', `translate(${(x+dx).toFixed(3)} ${(y+dy).toFixed(3)})`);
          }
          domMs.push(w.performance.now()-at);
          if (frames.length % 60 === 0) events.push({ at: elapsed, labels: clone.children.length, epoch: delegate.getCompletedEpochs() });
          if (elapsed < 12000) w.requestAnimationFrame(step); else resolve();
        }; w.requestAnimationFrame(step);
      });
      const elapsedMs = w.performance.now()-began;
      await gpu.queue.onSubmittedWorkDone();
      const result = { condition, index, elapsedMs, frames, renders, domMs, events, errors: [...errors],
        epoch, endEpoch: delegate.getCompletedEpochs(), alpha: delegate.alpha, count: clone.children.length, finalPose: h.cameraPose() };
      if (result.endEpoch !== epoch || result.count !== 120 || errors.length) throw Error('Invalid fixed-overlay trial');
      await post(`${tag}-${String(index).padStart(2,'0')}-${condition}`, result);
    }
    await post(`${tag}-done`, { trials: trials.length, conditions: trials, epoch, count: 120, errors });
    status.textContent = `DONE ${tag}: ${trials.length} fixed-count controls`;
  } catch (error) {
    status.textContent = `FAILED ${tag}: ${error.stack}`;
    await post(`${tag}-error`, { error: String(error.stack) });
  } finally {
    h.renderer.render = render; clone?.remove(); style.remove();
    svg.setAttribute('style', oldSvgStyle ?? ''); canvas.style.visibility = oldCanvasVisibility;
    h.setCameraPose(pose, { source: 'ui' }); h.labels({ mode: originalMode });
    w.removeEventListener('error', onError); w.removeEventListener('unhandledrejection', onError);
    gpu.removeEventListener('uncapturederror', onError);
  }
}
