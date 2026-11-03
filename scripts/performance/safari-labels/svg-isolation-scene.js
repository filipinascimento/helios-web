// Deterministic label-only workload. No graph, layout, selection, or GPU API.
export const WIDTH = 1280;
export const HEIGHT = 720;
export const CYCLE_MS = 12000;
export const PAINT = Object.freeze({
  fontFamily: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif',
  fontSizeScale: 1, fontWeight: 'normal', fill: '#f4f7ff',
  outlineColor: '#001426cc', outlineWidth: 2, maxChars: 45, maxRows: 2,
});
export const CONDITIONS = ['empty', 'static', 'moving', 'turnover', 'cluster', 'combined', 'hidden'];
const smooth = x => x * x * (3 - 2 * x);
const mix = (a, b, t) => a + (b - a) * smooth(t);

export function phaseAt(ms) {
  return ['orbit', 'concentrate', 'expand', 'zoom / rotate'][Math.floor((ms % CYCLE_MS) / 3000)];
}

export function sampleScene(ms, count, condition = 'combined', manual = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 1000) throw Error('Count must be 1–1000');
  if (!CONDITIONS.includes(condition)) throw Error('Unknown SVG workload');
  const time = Math.max(0, ms), t = time / 1000, cycle = time % CYCLE_MS;
  const dynamic = !['static', 'turnover'].includes(condition);
  const clusters = ['cluster', 'combined', 'hidden', 'empty'].includes(condition);
  const churn = ['turnover', 'combined', 'hidden', 'empty'].includes(condition);
  const leg = Math.floor(cycle / 3000), u = (cycle % 3000) / 3000;
  const spread = clusters ? (leg === 1 ? mix(1, .07, u) : leg === 2 ? mix(.07, 1, u) : 1) : 1;
  const zoom = (leg === 3 && dynamic ? 1 + 2 * Math.sin(Math.PI * u) ** 2 : 1) * (manual.zoom ?? 1);
  const angle = (dynamic ? .65 * Math.sin(t * .8) : 0) + (manual.angle ?? 0);
  const centerX = WIDTH * .5 + (clusters ? (1 - spread) * WIDTH * .25 : 0) + (manual.x ?? 0);
  const centerY = HEIGHT * .5 + (dynamic ? 35 * Math.sin(t * .6) : 0) + (manual.y ?? 0);
  const entries = [];
  for (let i = 0; i < count; i++) {
    // Replace one cohort over four seconds: 25 new identities/s at count=100.
    // Fade out before replacing an element, then fade in its new identity.
    const local = churn ? time + i * 4000 / count : 1000;
    const generation = churn ? Math.floor(local / 4000) : 0, age = local % 4000;
    const opacity = churn ? Math.min(1, age / 180, (4000 - age) / 180) : 1;
    const theta = i * 2.399963229728653;
    const radius = Math.sqrt((i + .5) / count);
    const px = Math.cos(theta) * radius, py = Math.sin(theta) * radius;
    const depth = Math.sin(i * 1.73) * .28;
    const rotatedX = Math.cos(angle) * px + Math.sin(angle) * depth;
    const rotatedZ = -Math.sin(angle) * px + Math.cos(angle) * depth;
    const perspective = 1 / (1 + rotatedZ * .2);
    const x = centerX + rotatedX * 530 * spread * zoom * perspective;
    const y = centerY + py * 280 * spread * zoom * perspective;
    const id = (i + generation * count) * 7919 % 1000000;
    entries.push({ id, identityEpoch: 1, x, y, anchorX: x, anchorY: y,
      offset: { x: 0, y: 0 }, opacity,
      state: opacity < 1 ? (age < 180 ? 'entering' : 'exiting') : 'visible',
      semanticBand: i < 2 ? 2 : i < 4 ? 1 : 0,
      text: String(id), slotIndex: i,
    });
  }
  return entries;
}

export function summarizeFrames(frames) {
  const quantile = (xs, q) => xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * q)] : null;
  const average = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  const intervals = frames.slice(1).map((frame, i) => frame.at - frames[i].at);
  return { callbacks: frames.length, callbacksPerSecond: intervals.length ? 1000 / average(intervals) : null,
    intervalP50Ms: quantile(intervals, .5), intervalP95Ms: quantile(intervals, .95), intervalP99Ms: quantile(intervals, .99),
    intervalMaxMs: intervals.length ? Math.max(...intervals) : null,
    intervalsOver25Ms: intervals.filter(ms => ms > 25).length,
    intervalsOver50Ms: intervals.filter(ms => ms > 50).length,
    prepareMeanMs: average(frames.map(f => f.prepareMs)),
    svgMeanMs: average(frames.map(f => f.svgMs)), svgP95Ms: quantile(frames.map(f => f.svgMs), .95),
  };
}
