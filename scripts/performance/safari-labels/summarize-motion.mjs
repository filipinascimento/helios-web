import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const [directory,tag,output]=process.argv.slice(2);
assert(output,'Usage: node summarize-motion.mjs DIRECTORY TAG NEW_OUTPUT_JSON');
const evidence=[];
const read=suffix=>{const file=`${tag}-${suffix}.json`,bytes=fs.readFileSync(path.join(directory,file));
  evidence.push({file,sha256:crypto.createHash('sha256').update(bytes).digest('hex')});return JSON.parse(bytes);};
const mean=a=>a.length?a.reduce((a,b)=>a+b,0)/a.length:null;
const quantile=(a,q)=>a.length?[...a].sort((a,b)=>a-b)[Math.floor((a.length-1)*q)]:null;
const median=a=>{const sorted=[...a].sort((a,b)=>a-b);return a.length?(sorted[Math.floor((a.length-1)/2)]+sorted[Math.floor(a.length/2)])/2:null;};
const motion=phase=>['zoom-in','zoom-out','rotate'].includes(phase);
const meta=read('meta'),done=read('done');
assert.equal(done.epoch,meta.epoch);assert(done.conditions.length>=4);
const trials=done.conditions.map((condition,index)=>{
  const d=read(`${String(index).padStart(2,'0')}-${condition}`);
  assert.equal(d.index,index);assert.equal(d.condition,condition);assert.equal(d.epoch,meta.epoch);
  assert.equal(d.endEpoch,meta.epoch);assert.equal(d.alpha,meta.alpha);assert.deepEqual(d.endPose,meta.pose);
  assert.deepEqual(d.errors,[]);assert.equal(d.pendingAsync,0);
  const rates=phase=>{const intervals=[];
    for(let i=1;i<d.renders.length;i++)if(phase(d.renders[i][1])&&phase(d.renders[i-1][1]))intervals.push(d.renders[i][0]-d.renders[i-1][0]);
    return {submissionsPerSecond:1000/mean(intervals),p95Ms:quantile(intervals,.95)};};
  const fixed=d.fixedQuality??[];
  for(const sample of fixed){assert.equal(sample.count,120);assert(sample.attachmentError<=.001);}
  const samples=fixed.length?fixed:d.samples.map(x=>({phase:x.phase,at:x.at,...x.quality}));
  const final=d.samples.at(-1),targets=new Set(final.target?.ids??[]);
  const residents=(final.displayed??[]).filter(x=>x.state!=='exiting');
  return {index,condition,...rates(motion),rafP95Ms:quantile(d.frames.filter(x=>motion(x[2])).map(x=>x[1]),.95),
    phase:Object.fromEntries(['zoom-in','zoom-out','rotate'].map(phase=>[phase,rates(x=>x===phase)])),
    motionVisible:mean(samples.filter(x=>motion(x.phase)).map(x=>x.visible)),
    recoveryVisible:mean(samples.filter(x=>x.phase==='recovery').map(x=>x.visible)),
    finalVisible:samples.at(-1)?.visible,finalCells:samples.at(-1)?.cells,
    finalCanonicalAgreement:targets.size?residents.filter(x=>targets.has(x.id)).length/targets.size:null,
    finalConflicts:final.convergence?.retainedConflictCount??null,
    placementCpuMs:mean((d.placementCpu??[]).filter(x=>motion(x.phase)).map(x=>x.ms)),
    placementCpuP95Ms:quantile((d.placementCpu??[]).filter(x=>motion(x.phase)).map(x=>x.ms),.95),
    auditCpuMs:mean((d.auditCpu??[]).filter(x=>motion(x.phase)).map(x=>x.ms)),
    svgRenderCpuMs:mean((d.svgCpu??[]).filter(x=>motion(x.phase)&&x.scope==='render').map(x=>x.ms)),
    svgDiagnosticsCpuMs:mean((d.svgCpu??[]).filter(x=>motion(x.phase)&&x.scope==='diagnostics').map(x=>x.ms)),
    fixedUpdateMs:mean(d.fixedUpdateMs??[]),epoch:d.endEpoch};
});
const conditions=[...new Set(done.conditions)].map(condition=>{
  const values=trials.filter(x=>x.condition===condition),result={condition,repetitions:values.length};
  for(const key of ['submissionsPerSecond','p95Ms','rafP95Ms','motionVisible','recoveryVisible','finalVisible','finalCells','finalCanonicalAgreement','finalConflicts','placementCpuMs','placementCpuP95Ms','auditCpuMs','svgRenderCpuMs','svgDiagnosticsCpuMs','fixedUpdateMs']){
    result[key]=median(values.map(x=>x[key]).filter(x=>x!=null));
  }
  return result;
});
const result={meta,validation:{complete:true,unchangedEpochAndAlpha:true,identicalFinalPose:true,capturedErrors:0},
  limitations:['Render submissions and RAF callbacks are not displayed FPS.','Fixed-cohort controls preserve identity, but bypass replacement and collision repair; visibility/overlap differs.','No production GPU position uploads. Native Safari, one machine.'],conditions,trials,evidence};
fs.writeFileSync(output,`${JSON.stringify(result,null,2)}\n`,{flag:'wx'});console.table(conditions);
