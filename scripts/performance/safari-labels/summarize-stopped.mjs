import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const [directory, tag, destination] = process.argv.slice(2);
if (!directory || !tag || !destination) throw Error('Usage: summarize-stopped.mjs REPORT_DIRECTORY TAG NEW_OUTPUT_JSON');
const root = path.resolve(directory);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
const median = values => {
  const a = values.filter(Number.isFinite).sort((a, b) => a - b);
  return a.length ? (a[Math.floor((a.length - 1) / 2)] + a[Math.ceil((a.length - 1) / 2)]) / 2 : null;
};
const stats = values => {
  const a = values.filter(Number.isFinite).sort((a, b) => a - b);
  return { count: a.length, mean: mean(a), median: median(a),
    p95: a.length ? a[Math.floor((a.length - 1) * .95)] : null, max: a.at(-1) ?? null };
};
const preparedBytes = await fs.readFile(path.join(root, `${tag}-prepared.json`));
const prepared = JSON.parse(preparedBytes);
if (!(prepared.alpha <= prepared.alphaMin) || !(prepared.settledEpoch > 0)) throw Error('Layout was not fully cooled');
const files = await fs.readdir(root);
const doneFiles = files.filter(file => file.startsWith(`${tag}-batch`) && file.endsWith('-done.json')).sort();
if (!doneFiles.length) throw Error('No completed batches');
const trials = [], batches = [];
for (const doneFile of doneFiles) {
  const done = JSON.parse(await fs.readFile(path.join(root, doneFile)));
  const prefix = doneFile.slice(0, -'done.json'.length);
  const trialFiles = files.filter(file => file.startsWith(prefix) && /-\d\d-[a-z-]+\.json$/.test(file)).sort();
  if (trialFiles.length !== done.trials || done.errors.length) throw Error(`Invalid batch ${doneFile}`);
  batches.push({ file: doneFile, ...done });
  for (const file of trialFiles) {
    const bytes = await fs.readFile(path.join(root, file)), d = JSON.parse(bytes);
    if (d.settledEpoch !== prepared.settledEpoch || d.endEpoch !== d.settledEpoch || !(d.alpha <= prepared.alphaMin)) throw Error(`Layout changed ${file}`);
    if (d.errors.length || d.pendingAsync || d.maps.some(x => x.error)
      || Object.values(d.async).flat().some(x => x.error) || d.scans.some(x => x.error)) throw Error(`Runtime/readback error ${file}`);
    const recovery = d.samples.find(x => x.phase === 'recovery')?.at;
    if (!Number.isFinite(recovery)) throw Error(`Missing recovery ${file}`);
    const motion = d.renders.filter(x => x[0] < recovery);
    const phaseNames = ['zoom-in', 'zoom-out', 'rotate'];
    const summarizePhase = phases => {
      const scopes = name => Object.entries(d.cpu)
        .filter(([key]) => phases.includes(key.split('/')[0]) && key.endsWith(`/${name}`)).flatMap(([, values]) => values);
      const selected = d.renders.filter(x => phases.includes(x[1]));
      const intervals = d.renders.slice(1).flatMap((x, index) => phases.includes(x[1]) && d.renders[index][1] === x[1] ? [x[0] - d.renders[index][0]] : []);
      const callbacks = scopes('onAfterRender').length;
      const cpu = Object.fromEntries(['label.cpu', 'onAfterRender', '_finalizeReduction', 'membership.plan', 'membership.commit', 'placement',
        '_prepareObservations', '_prepareTrackingObservations', '_resolveConflictForcedReplacementKeys', '_renderDisplayed', '_recordDiagnostics',
        '_resolveConvergenceGovernor', 'tracking', 'svg.dom', 'text.measure', 'candidate.reduce']
        .map(name => { const values = scopes(name); return [name, { ...stats(values), totalMs: values.reduce((a, b) => a + b, 0),
          perCallbackMs: callbacks ? values.reduce((a, b) => a + b, 0) / callbacks : null }]; }));
      return { renders: selected.length, renderIntervalsMs: stats(intervals),
        rafIntervalsMs: stats(d.frames.filter(x => phases.includes(x[2])).map(x => x[1])), cpu,
        positionMapMs: stats(d.maps.filter(x => phases.includes(x.phase) && x.label === 'layout:gpu-force:positions-readback').map(x => x.ms)),
        candidateMapMs: stats(d.maps.filter(x => phases.includes(x.phase) && x.label.includes('label')).map(x => x.ms)),
        reductionElapsedMs: stats((d.async['candidate.reduce'] ?? []).filter(x => phases.includes(x.phase)).map(x => x.ms)),
        gpuPassCounts: Object.fromEntries(Object.entries(d.gpuPassCounts).filter(([key]) => phases.includes(key.split('/')[0]))),
      };
    };
    const tail = d.samples.filter(x => x.at >= recovery + 4000);
    trials.push({ file, sha256: digest(bytes), condition: d.condition, detailed: d.detailed, index: d.index, batch: d.batch,
      motionMs: recovery, renderSubmissionsPerSecond: motion.length / (recovery / 1000),
      motion: summarizePhase(phaseNames), phases: Object.fromEntries(phaseNames.map(phase => [phase, summarizePhase([phase])])),
      motionVisible: stats(d.samples.filter(x => x.at > 100 && phaseNames.includes(x.phase)).map(x => x.quality.visible)),
      recoveryVisible: stats(tail.map(x => x.quality.visible)), recoveryCells: stats(tail.map(x => x.quality.cells)),
      recoveryCanonicalAgreement: stats(tail.map(x => 1 - x.transition.targetOnlyCount / Math.max(1, x.target.count))),
      scans: { count: d.scans.length, latencyMs: stats(d.scans.map(x => x.ms)) },
      errors: d.errors, pendingAsync: d.pendingAsync, epochs: [d.settledEpoch, d.endEpoch], endPose: d.endPose,
    });
  }
}
const groups = [];
if (new Set(trials.map(trial => JSON.stringify(trial.endPose))).size !== 1) {
  throw Error('Trials did not finish at the same camera pose');
}
for (const detailed of [false, true]) for (const condition of [...new Set(trials.map(x => x.condition))]) {
  const selected = trials.filter(x => x.detailed === detailed && x.condition === condition);
  if (!selected.length) continue;
  groups.push({ detailed, condition, count: selected.length,
    renderSubmissionsPerSecond: stats(selected.map(x => x.renderSubmissionsPerSecond)),
    renderP95Ms: stats(selected.map(x => x.motion.renderIntervalsMs.p95)),
    labelCpuPerCallbackMs: stats(selected.map(x => x.motion.cpu['label.cpu'].perCallbackMs)),
    candidateMapMeanMs: stats(selected.map(x => x.motion.candidateMapMs.mean)),
    motionVisible: stats(selected.map(x => x.motionVisible.mean)), recoveryVisible: stats(selected.map(x => x.recoveryVisible.mean)),
  });
}
await fs.writeFile(destination, JSON.stringify({ schemaVersion: 1, prepared, preparedSha256: digest(preparedBytes),
  notes: ['Render submissions are not presentation FPS.', 'No-ink, no-dom, no-target and scan-only are diagnostic controls, not product changes.',
    'CPU scopes overlap. Plain and detailed trials are reported separately.', 'Current source is frozen; all trials use the same naturally cooled GPU positions.'],
  validation: { completedTrials: trials.length, constantEpoch: prepared.settledEpoch,
    cooledToMinimum: true, identicalFinalCameraPose: true, capturedErrors: 0, pendingAsync: 0 },
  batches, groups, trials }, null, 2) + '\n', { flag: 'wx' });
for (const group of groups) console.log(JSON.stringify({ detailed: group.detailed, condition: group.condition, count: group.count,
  renders: group.renderSubmissionsPerSecond.median, p95: group.renderP95Ms.median,
  cpu: group.labelCpuPerCallbackMs.median, candidateMap: group.candidateMapMeanMs.median }));
