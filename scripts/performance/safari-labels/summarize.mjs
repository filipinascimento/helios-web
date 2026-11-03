import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const [directory, tag, destination] = process.argv.slice(2);
if (!directory || !tag) throw Error('Usage: node summarize.mjs REPORT_DIRECTORY TAG [OUTPUT_JSON]');
const mean = a => a.length ? a.reduce((s,x) => s+x,0)/a.length : null;
const quantile = (a,q) => a.length ? [...a].sort((a,b)=>a-b)[Math.floor((a.length-1)*q)] : null;
const stats = a => ({ count:a.length, mean:mean(a), median:quantile(a,.5), p95:quantile(a,.95), max:a.length?Math.max(...a):null });
const root=path.resolve(directory), meta=JSON.parse(await fs.readFile(path.join(root,`${tag}-meta.json`)));
const files=(await fs.readdir(root)).filter(f=>f.startsWith(`${tag}-`)&&f.includes('-detail-')).sort();
const trials=[];
for(const file of files){
 const bytes=await fs.readFile(path.join(root,file)),d=JSON.parse(bytes);
 const recovery=d.samples.find(s=>s.phase==='recovery')?.at??d.elapsedMs;
 const renders=d.renders.filter(r=>r[0]<recovery),intervals=renders.slice(1).map((r,i)=>r[0]-renders[i][0]);
 const motionSamples=d.samples.filter(s=>s.at>100&&s.phase!=='recovery');
 const recoverySamples=d.samples.filter(s=>s.at>=recovery+6000);
 const cpu=Object.entries(d.cpu).filter(([k])=>k.endsWith('/label.cpu')&&!k.startsWith('recovery/')).flatMap(([,v])=>v);
 const callbacks=Object.entries(d.cpu).filter(([k])=>k.endsWith('/onAfterRender')&&!k.startsWith('recovery/')).reduce((n,[,v])=>n+v.length,0);
 trials.push({file,sha256:createHash('sha256').update(bytes).digest('hex'),trial:d.trial,
  motionMs:recovery,renderSubmissionsPerSecond:renders.length/(recovery/1000),renderIntervals:stats(intervals),
  rafIntervals:stats(d.frames.filter(f=>f[2]!=='recovery').map(f=>f[1])),
  placementMs:stats(Object.entries(d.cpu).filter(([k])=>k.endsWith('/placement')&&!k.startsWith('recovery/')).flatMap(([,v])=>v)),
  labelCpuScopesMs:stats(cpu),
  labelCpuPerCallback:cpu.reduce((a,b)=>a+b,0)/Math.max(1,callbacks),
  motionVisible:stats(motionSamples.map(s=>s.quality.visible)),motionCells:stats(motionSamples.map(s=>s.quality.cells)),
  recoveryVisible:stats(recoverySamples.map(s=>s.quality.visible)),recoveryCells:stats(recoverySamples.map(s=>s.quality.cells)),
  recoveryCanonicalCoverage:stats(recoverySamples.map(s=>1-s.transition.targetOnlyCount/Math.max(1,s.target.count))),
  recoveryClipped:stats(recoverySamples.map(s=>s.quality.clipped).filter(Number.isFinite)),
  positionReadMs:stats((d.async['positions.read']??[]).filter(r=>r.phase!=='recovery').map(r=>r.ms)),
  positionMapMs:stats(d.maps.filter(r=>r.label==='layout:gpu-force:positions-readback'&&r.phase!=='recovery').map(r=>r.ms)),
  candidateMapMs:stats(d.maps.filter(r=>r.label.includes('label')&&r.phase!=='recovery').map(r=>r.ms)),
  errorCount:d.errors.length,errors:d.errors,pendingAsync:d.pendingAsync,
  layoutEpochDelta:d.endEpoch-d.beforeEpoch,blockedTicks:d.blockedTicks,
 });
}
const report={tag,meta,trials};
if(destination)await fs.writeFile(destination,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
for(const t of trials)console.log(JSON.stringify({trial:t.trial,renders:t.renderSubmissionsPerSecond,renderP95:t.renderIntervals.p95,rafP95:t.rafIntervals.p95,cpu:t.labelCpuPerCallback,motionVisible:t.motionVisible.mean,recoveryVisible:t.recoveryVisible.mean,readMs:t.positionReadMs.mean,positionMapMs:t.positionMapMs.mean,candidateMapMs:t.candidateMapMs.mean,errors:t.errorCount}));
