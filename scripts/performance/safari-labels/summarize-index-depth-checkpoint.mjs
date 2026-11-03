import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const [directory, sceneTag, prefix, output] = process.argv.slice(2);
assert(directory && sceneTag && prefix && output,
  'Usage: summarize-index-depth-checkpoint.mjs DIRECTORY SCENE_TAG BATCH_PREFIX NEW_OUTPUT_JSON');
const evidence=[];
const read = file => {
  const bytes=fs.readFileSync(path.join(directory,file));
  evidence.push({file,sha256:createHash('sha256').update(bytes).digest('hex')});
  return JSON.parse(bytes);
};
const median = values => {
  const a=values.filter(Number.isFinite).sort((a,b)=>a-b);
  return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null;
};
const mean = a => a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const p95 = values => [...values].sort((a,b)=>a-b)[Math.floor((values.length-1)*.95)] ?? null;
const motion = p => ['zoom-in','zoom-out','rotate'].includes(p);
const prepared=read(`${sceneTag}-prepared.json`),done=read(`${prefix}-done.json`);
assert.equal(done.settledEpoch,prepared.settledEpoch);
const trials=done.conditions.map((condition,index)=>{
  const file=`${prefix}-${String(index).padStart(2,'0')}-${condition}.json`,data=read(file);
  assert.equal(data.condition,condition);assert.equal(data.index,index);
  assert.equal(data.running,done.running);assert.deepEqual(data.source,prepared.source);
  assert.deepEqual(data.validity,[]);assert.deepEqual(data.errors,[]);assert.equal(data.pendingAsync,0);
  assert(!data.maps.some(x=>x.error));assert(!Object.values(data.async).flat().some(x=>x.error));
  if(done.running){assert.equal(data.beforeEpoch,0);assert(data.endEpoch>0);assert.equal(data.beforeAlpha,1);}
  else {assert.equal(data.beforeEpoch,prepared.settledEpoch);assert.equal(data.endEpoch,prepared.settledEpoch);}
  const recovery=data.samples.find(x=>x.phase==='recovery')?.at;
  assert(recovery>=16000&&recovery<19000);
  const intervals=[];
  for(let i=1;i<data.renders.length;i++)if(motion(data.renders[i][1])&&data.renders[i][1]===data.renders[i-1][1])
    intervals.push(data.renders[i][0]-data.renders[i-1][0]);
  const samples=data.samples.filter(x=>x.at>100&&motion(x.phase)),final=data.samples.at(-1);
  return {file,condition,index,submissionsPerSecond:data.renders.filter(x=>motion(x[1])).length/(recovery/1000),
    p95Ms:p95(intervals),over50Ms:intervals.filter(x=>x>50).length,rafP95Ms:p95(data.frames.filter(x=>motion(x[2])).map(x=>x[1])),
    epochs:data.endEpoch-data.beforeEpoch,alpha:data.endAlpha,
    membershipChanges:final.totals.changes-data.samples[0].totals.changes,
    motionVisible:mean(samples.map(x=>x.quality.visible)),motionCells:mean(samples.map(x=>x.quality.cells)),
    finalVisible:final.quality.visible,finalCells:final.quality.cells,
    finalCanonicalAgreement:1-final.transition.targetOnlyCount/Math.max(1,final.target.count),
    motionWorldAgeP95Ms:p95(samples.flatMap(x=>x.quality.cachedSampleAgeMs)),
    endPose:data.endPose};
});
assert.equal(new Set(trials.map(x=>JSON.stringify(x.endPose))).size,1,'Final camera changed');
const groups=[...new Set(done.conditions)].map(condition=>{
  const selected=trials.filter(x=>x.condition===condition),row={condition,trials:selected.length};
  for(const key of ['submissionsPerSecond','p95Ms','rafP95Ms','epochs','motionVisible','motionCells',
    'finalVisible','finalCells','finalCanonicalAgreement','motionWorldAgeP95Ms','membershipChanges'])row[key]=median(selected.map(x=>x[key]));
  return row;
});
const pairs=[];
if(trials.length%2===0&&trials.every((row,i)=>i%2||(row.condition==='baseline')!==(trials[i+1].condition==='baseline'))){
  for(let i=0;i<trials.length;i+=2){
    const base=trials[i].condition==='baseline'?trials[i]:trials[i+1],candidate=trials[i].condition==='baseline'?trials[i+1]:trials[i];
    pairs.push({index:i/2,condition:candidate.condition,submissionChangePercent:100*(candidate.submissionsPerSecond/base.submissionsPerSecond-1),
      p95ChangePercent:100*(candidate.p95Ms/base.p95Ms-1)});
  }
}
fs.writeFileSync(output,`${JSON.stringify({prepared,done,groups,trials,pairs,evidence,
  medianPairedSubmissionChangePercent:median(pairs.map(x=>x.submissionChangePercent)),
  medianPairedP95ChangePercent:median(pairs.map(x=>x.p95ChangePercent)),
  validation:{complete:true,noErrorsOrFocusChanges:true,identicalFinalPose:true},
  limitations:['Render submissions and RAF are not presentation FPS.','Running geometry may diverge as layout throughput differs.',
    'Screen-cell occupancy is not eligible-network coverage.','World-sample age is not measured screen-space anchor error.']},null,2)}\n`,{flag:'wx'});
console.table(groups);
