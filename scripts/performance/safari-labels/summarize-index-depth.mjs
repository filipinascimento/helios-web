import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const [directory, tag, output] = process.argv.slice(2);
assert(directory && tag && output, 'Usage: summarize-index-depth.mjs DIRECTORY TAG NEW_OUTPUT_JSON');
const evidence = [];
const read = file => {
  const bytes = fs.readFileSync(path.join(directory, file));
  evidence.push({ file, sha256: createHash('sha256').update(bytes).digest('hex') });
  return JSON.parse(bytes);
};
const mean = values => values.length ? values.reduce((a,b) => a+b,0)/values.length : null;
const quantile = (values,q) => values.length ? [...values].sort((a,b) => a-b)[Math.floor((values.length-1)*q)] : null;
const median = values => {
  const a = values.filter(Number.isFinite).sort((a,b) => a-b);
  return a.length ? (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2 : null;
};
const stats = values => ({ count: values.length, mean: mean(values), median: median(values), p95: quantile(values,.95), max: values.length ? Math.max(...values) : null });
const motion = phase => ['zoom-in','zoom-out','rotate'].includes(phase);
const prepared = read(`${tag}-prepared.json`);
assert(prepared.settledEpoch > 0 && prepared.alpha > 0);
assert.equal(prepared.preparation.at(-1).layoutEnabled, false, 'Natural cooling gate did not stop layout');
const doneFiles = fs.readdirSync(directory).filter(name => name.startsWith(`${tag}-batch`) && name.endsWith('-done.json')).sort();
assert(doneFiles.length, 'No completed valid batch');
const trials = [], batches = [];
for (const doneFile of doneFiles) {
  const done = read(doneFile), prefix = doneFile.slice(0,-'done.json'.length);
  assert.deepEqual(done.errors, []);
  assert.equal(done.settledEpoch, prepared.settledEpoch);
  batches.push({ file: doneFile, conditions: done.conditions });
  for (const [index,condition] of done.conditions.entries()) {
    const file = `${prefix}${String(index).padStart(2,'0')}-${condition}.json`;
    const data = read(file);
    assert.equal(data.index,index); assert.equal(data.condition,condition);
    assert.deepEqual(data.validity,[]); assert.deepEqual(data.errors,[]); assert.equal(data.pendingAsync,0);
    assert.equal(data.settledEpoch,prepared.settledEpoch); assert.equal(data.endEpoch,prepared.settledEpoch);
    assert(!data.maps.some(x => x.error));
    assert(!Object.values(data.async).flat().some(x => x.error));
    const recovery = data.samples.find(x => x.phase === 'recovery')?.at;
    assert(recovery >= 16000 && recovery < 19000, 'Incomplete or unexpectedly long trajectory');
    const rates = test => {
      const intervals = [];
      for (let i=1;i<data.renders.length;i++) {
        if (test(data.renders[i][1]) && data.renders[i-1][1] === data.renders[i][1]) intervals.push(data.renders[i][0]-data.renders[i-1][0]);
      }
      return { intervals: stats(intervals), over50Ms: intervals.filter(x => x > 50).length };
    };
    const final = data.samples.at(-1);
    const motionSamples = data.samples.filter(x => x.at>100 && motion(x.phase));
    trials.push({ file, batch: prefix.slice(0,-1), index, condition, detailed: data.detailed,
      submissionsPerSecond: data.renders.filter(x => motion(x[1])).length/(recovery/1000),
      motion: rates(motion), phases: Object.fromEntries(['zoom-in','zoom-out','rotate'].map(p => [p,rates(x => x===p)])),
      rafIntervals: stats(data.frames.filter(x => motion(x[2])).map(x => x[1])),
      motionVisible: stats(motionSamples.map(x => x.quality.visible)),
      motionCells: stats(motionSamples.map(x => x.quality.cells)),
      finalVisible: final.quality.visible, finalCells: final.quality.cells,
      finalCanonicalAgreement: 1-final.transition.targetOnlyCount/Math.max(1,final.target.count),
      finalConflicts: final.convergence?.retainedConflictCount ?? null,
      reductions: stats(data.reductions.map(x => x.ms)),
      reducerMetrics: data.reductions.at(-1)?.metrics ?? null,
      endPose: data.endPose,
    });
  }
}
assert.equal(new Set(trials.map(x => JSON.stringify(x.endPose))).size,1,'Final camera pose changed');
const groups = [...new Set(trials.map(x => `${x.batch}/${x.detailed}/${x.condition}`))].map(key => {
  const selected = trials.filter(x => `${x.batch}/${x.detailed}/${x.condition}` === key);
  return { batch:selected[0].batch,condition:selected[0].condition,detailed:selected[0].detailed,trials:selected.length,
    submissionsPerSecond:median(selected.map(x => x.submissionsPerSecond)),
    p95Ms:median(selected.map(x => x.motion.intervals.p95)),
    rafP95Ms:median(selected.map(x => x.rafIntervals.p95)),
    motionVisible:median(selected.map(x => x.motionVisible.mean)),
    motionCells:median(selected.map(x => x.motionCells.mean)),
    finalVisible:median(selected.map(x => x.finalVisible)),
    finalCells:median(selected.map(x => x.finalCells)),
    finalCanonicalAgreement:median(selected.map(x => x.finalCanonicalAgreement)),
    reductionMeanMs:median(selected.map(x => x.reductions.mean)),
  };
});
const paired = batches.filter(b => b.conditions.length%2 === 0
  && b.conditions.every((condition,index) => index%2 === 1 || (condition==='baseline') !== (b.conditions[index+1]==='baseline'))).map(batch => {
  const prefix=batch.file.slice(0,-'-done.json'.length), rows=trials.filter(x=>x.batch===prefix);
  const pairs=[];
  for(let i=0;i<rows.length;i+=2){
    const base=rows[i].condition==='baseline'?rows[i]:rows[i+1];
    const candidate=rows[i].condition==='baseline'?rows[i+1]:rows[i];
    pairs.push({index:i/2,candidate:candidate.condition,
      submissionChangePercent:100*(candidate.submissionsPerSecond/base.submissionsPerSecond-1),
      p95ChangePercent:100*(candidate.motion.intervals.p95/base.motion.intervals.p95-1)});
  }
  return {batch:prefix,pairs,medianSubmissionChangePercent:median(pairs.map(x=>x.submissionChangePercent)),
    medianP95ChangePercent:median(pairs.map(x=>x.p95ChangePercent))};
});
const result = { prepared,batches,groups,paired,trials,evidence,
  validation:{complete:true,unchangedEpoch:true,identicalFinalPose:true,noErrorsOrFocusChanges:true},
  limitations:['RAF and render submissions are not presentation FPS.','Reduction latency includes GPU queue, map and CPU decode.','Coarse visibility can change candidate membership.','Stopped layout only; running comparisons are separate.'],
};
fs.writeFileSync(output,`${JSON.stringify(result,null,2)}\n`,{flag:'wx'});
console.table(groups);
