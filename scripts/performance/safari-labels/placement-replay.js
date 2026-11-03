// Replay captured label-only placement inputs in native Safari. Never imported by production.
const serialize = value => JSON.stringify(value, (_key, value) =>
  Object.prototype.toString.call(value) === '[object Map]' ? { __profileMap: [...value] }
    : Object.prototype.toString.call(value) === '[object Set]' ? { __profileSet: [...value] } : value);
export async function install(candidateUrl, captureUrl) {
  const outer = window.top.document, w = outer.querySelector('iframe').contentWindow, h = w.__helios;
  const { LabelPlacementTracker } = await import(candidateUrl);
  const response = await fetch(captureUrl);
  if (!response.ok) throw Error('Capture unavailable');
  const capture = JSON.parse(await response.text(), (_key, value) => value?.__profileMap
    ? new Map(value.__profileMap) : value?.__profileSet ? new Set(value.__profileSet) : value);
  const button = outer.createElement('button'); button.textContent = 'Replay captured placements';
  button.onclick = async () => {
    button.disabled = true;
    const s = h.behavior.labels._system, gpu = h.renderer.device.device, mode = h.labels().mode;
    const status = outer.querySelector('#status'), tag = `placement-replay-${Date.now()}`;
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const post = async (name, value) => {
      const r = await fetch(`/__cost_report/${name}`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: serialize(value) });
      if (!r.ok) throw Error(await r.text());
    };
    try {
      if (h.scheduler.layoutEnabled) throw Error('Layout must remain stopped');
      h.labels({ mode: 'off' }); await s._inFlight; await s.observer._inFlight;
      await gpu.queue.onSubmittedWorkDone(); await wait(1000);
      const before = s.placementTracker.resolve, after = LabelPlacementTracker.prototype.resolve;
      const cases = capture.slowPlacements;
      if (!cases.length) throw Error('No captured placements');
      for (const [index, c] of cases.entries()) for (const fn of [before, after]) {
        if (serialize(fn.call({ config: c.config }, c.input)) !== serialize(c.output)) {
          throw Error(`Exact captured-output mismatch ${index}`);
        }
      }
      status.textContent = `${tag}: timing ${cases.length} exact-output-checked inputs`;
      const timings = { before: [], after: [] };
      for (let block = -4; block < 24; block++) for (const side of block % 2 ? ['after', 'before'] : ['before', 'after']) {
        const fn = side === 'before' ? before : after, began = w.performance.now();
        for (const c of cases) fn.call({ config: c.config }, c.input);
        const ms = w.performance.now() - began;
        if (block >= 0) timings[side].push({ ms, perCallMs: ms / cases.length });
        await wait(0);
      }
      await post(tag, { candidateUrl, captureUrl, cases: cases.length, parity: true,
        timings, userAgent: w.navigator.userAgent });
      status.textContent = `DONE ${tag}: ${cases.length} exact placement replays`;
    } catch (error) {
      status.textContent = `FAILED ${tag}: ${error.stack}`;
      await post(`${tag}-error`, { error: String(error.stack) });
    } finally { h.labels({ mode }); }
  };
  outer.querySelector('#status').append(button);
}
