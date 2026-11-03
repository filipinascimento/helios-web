import { SvgLabelRenderer } from '/src/labels/SvgLabelRenderer.js';
import { WIDTH, HEIGHT, CYCLE_MS, PAINT, CONDITIONS, sampleScene, phaseAt, summarizeFrames } from './svg-isolation-scene.js';

const $ = id => document.getElementById(id), svg = $('stage');
const renderer = new SvgLabelRenderer(svg, { maxDomNodes: 1000 });
const metrics = new Map(), parameters = new URLSearchParams(location.search);
let playing = false, busy = false, cancelled = false, previewFrame, previewStart, previewTime = 0;
let manual = {}, lastReport = null, recording = null;
const errors = [], events = [];
for (const kind of ['error', 'unhandledrejection']) addEventListener(kind, event => errors.push(String(event.message ?? event.reason)));
for (const kind of ['visibilitychange', 'blur', 'focus', 'resize']) addEventListener(kind, () => {
  if (recording) events.push({ kind, at: performance.now(), hidden: document.hidden, width: innerWidth, height: innerHeight });
});

function prepare(entries) {
  return entries.map(entry => {
    const key = `${entry.id}/${entry.semanticBand}`;
    let measured = metrics.get(key);
    if (!measured) {
      measured = renderer.measureCandidates([entry], null, PAINT)[0]; metrics.set(key, measured);
      if (metrics.size > 4096) metrics.delete(metrics.keys().next().value);
    }
    return { ...measured, ...entry };
  });
}

function draw(time, count, condition, movement = {}) {
  const began = performance.now();
  const entries = prepare(sampleScene(time, count, condition, movement));
  const prepared = performance.now();
  if (condition !== 'empty') {
    renderer.render(entries, PAINT);
    renderer.setDiagnostics({ tickNow: time, targetCount: count, displayedCount: count,
      enteringCount: entries.filter(e => e.state === 'entering').length,
      exitingCount: entries.filter(e => e.state === 'exiting').length });
  }
  return { entries, prepareMs: prepared - began, svgMs: performance.now() - prepared };
}

function resetRenderer(condition) {
  renderer.clear(); metrics.clear(); renderer._metrics.clear();
  renderer.group.style.visibility = condition === 'hidden' ? 'hidden' : 'visible';
}
function preview() {
  const count = Math.min(1000, Math.max(1, Number($('count').value) || 100));
  const condition = $('condition').value;
  renderer.group.style.visibility = condition === 'hidden' ? 'hidden' : 'visible';
  if (condition === 'empty') renderer.clear();
  draw(previewTime, count, condition, manual);
}
function stopPreview() {
  playing = false; cancelAnimationFrame(previewFrame); $('play').textContent = 'Play interaction';
}
function startPreview() {
  if (busy) return;
  playing = true; previewStart = performance.now() - previewTime; $('play').textContent = 'Pause interaction';
  const step = now => { if (!playing) return; previewTime = now - previewStart; preview(); previewFrame = requestAnimationFrame(step); };
  previewFrame = requestAnimationFrame(step);
}
$('play').onclick = () => playing ? stopPreview() : startPreview();
$('reset').onclick = () => { stopPreview(); previewTime = 0; manual = {}; resetRenderer($('condition').value); preview(); };
for (const id of ['count', 'condition']) $(id).onchange = () => { resetRenderer($('condition').value); preview(); };
svg.addEventListener('wheel', event => {
  event.preventDefault(); if (busy) return;
  manual.zoom = Math.min(10, Math.max(.1, (manual.zoom ?? 1) * Math.exp(-event.deltaY * .002))); preview();
}, { passive: false });
let drag;
svg.addEventListener('pointerdown', event => { if (!busy) { drag = { x: event.clientX, y: event.clientY }; svg.setPointerCapture(event.pointerId); } });
svg.addEventListener('pointermove', event => {
  if (!drag || busy) return;
  manual.angle = (manual.angle ?? 0) + (event.clientX - drag.x) * .006;
  manual.y = (manual.y ?? 0) + event.clientY - drag.y;
  drag = { x: event.clientX, y: event.clientY }; preview();
});
for (const kind of ['pointerup', 'pointercancel']) svg.addEventListener(kind, () => { drag = null; });

async function save(name, data) {
  if (!parameters.has('save')) return;
  const response = await fetch(`/__cost_report/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  if (!response.ok) throw Error(`Saving ${name}: ${await response.text()}`);
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function geometrySample(entries) {
  const visible = entries.filter(e => e.opacity > .5 && e.x + e.widthPx / 2 >= 0 && e.y + e.heightPx / 2 >= 0 && e.x - e.widthPx / 2 < WIDTH && e.y - e.heightPx / 2 < HEIGHT);
  return { count: entries.length, domCount: renderer.group.children.length, visible: visible.length,
    spanX: Math.max(...entries.map(e => e.x)) - Math.min(...entries.map(e => e.x)),
    spanY: Math.max(...entries.map(e => e.y)) - Math.min(...entries.map(e => e.y)),
    ids: entries.map(e => e.id), opacitySum: entries.reduce((sum, e) => sum + e.opacity, 0) };
}

async function trial(count, condition, duration, warmup, name) {
  resetRenderer(condition);
  const run = (milliseconds, collect) => new Promise((resolve, reject) => {
    let start, lastSample = -Infinity;
    const frames = [], samples = [];
    function step(now) {
      try {
        if (cancelled) throw Error('Stopped by user');
        if (document.hidden) throw Error('Page became hidden; trial invalid');
        start ??= now;
        const elapsed = now - start, data = draw(elapsed, count, condition);
        if (collect) {
          frames.push({ at: elapsed, phase: phaseAt(elapsed), prepareMs: data.prepareMs, svgMs: data.svgMs });
          if (elapsed - lastSample >= 500 || elapsed >= milliseconds) {
            samples.push({ at: elapsed, phase: phaseAt(elapsed), ...geometrySample(data.entries) }); lastSample = elapsed;
          }
        }
        if (elapsed < milliseconds) requestAnimationFrame(step); else resolve({ frames, samples });
      } catch (error) { reject(error); }
    }
    requestAnimationFrame(step);
  });
  await run(warmup, false);
  const eventStart = events.length, errorStart = errors.length;
  recording = name;
  const data = await run(duration, true); recording = null;
  Object.assign(data, { name, count, condition, summary: summarizeFrames(data.frames), errors: errors.slice(errorStart), events: events.slice(eventStart) });
  data.valid = data.errors.length === 0 && data.samples.every(s => s.domCount === (condition === 'empty' ? 0 : count)) && !data.events.some(e => e.kind === 'resize' || e.hidden || e.kind === 'blur');
  return data;
}

function showReport(report) {
  const table = document.createElement('table');
  const row = values => { const tr = document.createElement('tr'); for (const value of values) { const td = document.createElement('td'); td.textContent = value; tr.append(td); } table.append(tr); };
  row(['Labels / case', 'Callbacks/s', 'P95 interval', 'SVG JS/call', 'Valid']);
  for (const t of report.trials) row([`${t.count} / ${t.condition}`, t.summary.callbacksPerSecond?.toFixed(1), `${t.summary.intervalP95Ms?.toFixed(1)} ms`, `${t.summary.svgMeanMs?.toFixed(3)} ms`, String(t.valid)]);
  $('results').replaceChildren(table);
}
async function benchmark(options = {}) {
  if (busy) throw Error('A benchmark is already running');
  stopPreview(); busy = true; cancelled = false;
  for (const id of ['play', 'reset', 'count', 'condition', 'benchmark']) $(id).disabled = true;
  $('stop').disabled = false;
  const counts = options.counts ?? [Number($('count').value)];
  const conditions = options.conditions ?? CONDITIONS;
  const repetitions = options.repetitions ?? 3, duration = options.duration ?? CYCLE_MS, warmup = options.warmup ?? 1500;
  const tag = `svg-isolation-${Date.now()}`;
  const report = { tag, userAgent: navigator.userAgent, viewport: { width: WIDTH, height: HEIGHT, dpr: devicePixelRatio, windowWidth: innerWidth, windowHeight: innerHeight },
    counts, conditions, repetitions, duration, warmup, paint: PAINT, source: null, trials: [], errors,
    limits: ['RAF callbacks are not presented FPS.', 'SVG JS timings exclude asynchronous style/layout/paint/compositing.', 'Synthetic label paths do not reproduce graph rendering, selection, collision repair, or GPU queue contention.'] };
  try {
    if (parameters.has('save')) report.source = (await (await fetch('/__label_profile_config')).json()).source;
    const bounds = svg.getBoundingClientRect();
    if (bounds.right > innerWidth || bounds.bottom > innerHeight) throw Error('Enlarge the browser window so the full 1280×720 stage is visible');
    await document.fonts.ready;
    await save(`${tag}-meta`, report);
    for (const count of counts) for (let repeat = 0; repeat < repetitions; repeat++) {
      const order = repeat % 2 ? conditions.slice().reverse() : [...conditions.slice(repeat), ...conditions.slice(0, repeat)];
      for (const condition of order) {
        const index = report.trials.length, name = `${tag}-${String(index).padStart(2, '0')}-${count}-${condition}`;
        $('status').textContent = `${index + 1}/${counts.length * repetitions * conditions.length} · ${count} ${condition}`;
        const data = await trial(count, condition, duration, warmup, name);
        Object.assign(data, { index, repeat }); report.trials.push(data); await save(name, data);
        if (!data.valid) throw Error(`Invalid trial ${name}`);
        await wait(200);
      }
    }
    report.complete = true; await save(`${tag}-done`, { tag, complete: true, trials: report.trials.map(t => t.name), errors });
    $('status').textContent = `Done · ${report.trials.length} trials`;
  } catch (error) {
    report.complete = false; report.failure = String(error.stack); $('status').textContent = `Stopped: ${error.message}`;
    await save(`${tag}-error`, { failure: report.failure });
  } finally {
    recording = null; busy = false; lastReport = report; showReport(report);
    for (const id of ['play', 'reset', 'count', 'condition', 'benchmark', 'download']) $(id).disabled = false;
    $('stop').disabled = true; manual = {}; previewTime = 0; resetRenderer($('condition').value); preview();
  }
  return report;
}
$('benchmark').onclick = () => benchmark({
  conditions: parameters.has('cases') ? parameters.get('cases').split(',').filter(c => CONDITIONS.includes(c)) : undefined,
});
$('stop').onclick = () => { cancelled = true; };
$('download').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(lastReport, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = `${lastReport.tag}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
window.__svgIsolation = { benchmark, draw, renderer, get report() { return lastReport; },
  setTime(ms) { stopPreview(); previewTime = ms; preview(); } };
if (parameters.has('count')) $('count').value = String(Math.min(1000, Math.max(1, Number(parameters.get('count')) || 100)));
$('status').textContent = `Ready · ${$('count').value} labels`;
preview();
