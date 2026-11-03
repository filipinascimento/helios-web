import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import path from 'node:path';

const [baselineFile,candidateFile] = process.argv.slice(2);
if (!candidateFile) throw Error('Usage: node benchmark-label-conflicts.mjs BASELINE_LABEL_SYSTEM CANDIDATE_LABEL_SYSTEM');
const { LabelSystem: Before } = await import(pathToFileURL(path.resolve(baselineFile)));
const { LabelSystem: After } = await import(pathToFileURL(path.resolve(candidateFile)));
const { labelConflictPairs } = await import(pathToFileURL(path.resolve(path.dirname(candidateFile),'labelConflictPairs.js')));
const { labelRectanglesConflict } = await import('../src/labels/labelTypes.js');
let seed=22744771;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const brute=(entries,clearance)=>entries.map((a,i)=>entries.flatMap((b,j)=>j>i&&labelRectanglesConflict(a.rect,b.rect,clearance)?[j]:[]));
const snapshot=(context,forced)=>({forced,since:context._retainedConflictSince,reflowAt:context._retainedConflictReflowAt,
  conflictCount:context._lastRetainedConflictCount,forcedCount:context._lastConflictForcedCount,
  reflow:context._lastConflictReflowKeys,next:context._lastConflictNextUpdateAt});
const audit=(Class,context,input)=>snapshot(context,Class.prototype._resolveConflictForcedReplacementKeys.call(context,input.observations,input.options));
function fixture(count,spread) {
  const residents=Array.from({length:count},(_,id)=>({handle:{identityEpoch:1,id},id,
    state:id%17===0?'exiting':id%7===0?'entering':'visible',currentUtilityBand:id%4,
    offset:{x:0,y:0},rectangle:{x:random()*spread,y:random()*spread,width:10+random()*100,height:10+random()*40}}));
  return {experiments:{retentionLiveness:'baseline'},_target:{entries:residents.filter(x=>x.id%3===0)},
    transitionManager:{displayedState:residents},placementTracker:{config:{retainedClearancePx:2}},
    _retainedConflictSince:new Map(),_retainedConflictReflowAt:new Map()};
}
function observations(context,frame) {
  return context.transitionManager.displayedState.map(state=>({handle:state.handle,
    anchorX:state.rectangle.x+Math.sin(frame*.8+state.id)*frame*6,
    anchorY:state.rectangle.y+Math.cos(frame*.6+state.id)*frame*3,
    widthPx:state.rectangle.width,heightPx:state.rectangle.height,
    currentProjection:state.id%11!==0,placementProjectionUsable:state.id%5!==0,
    renderOutsideViewport:state.id%23===0,renderClipped:state.id%29===0}));
}
let pairCases=0,auditCases=0;
for(let repeat=0;repeat<600;repeat++) {
  const count=[0,1,3,30,120,480][repeat%6],context=fixture(count,repeat%3===0?30:1500);
  const entries=context.transitionManager.displayedState.map(state=>({rect:{...state.rectangle}}));
  if(repeat%5===0)for(let i=0;i<entries.length;i+=13){
    entries[i].rect.width=[-10,0,Infinity,NaN][i%4];
    if(i%3===0)entries[i].rect.x=[NaN,Infinity,-Infinity][i%3];
  }
  const clearance=[0,2,6,50,-1,NaN,Infinity,'4'][repeat%8];
  assert.deepEqual(labelConflictPairs(entries,clearance),brute(entries,clearance),`pair order ${repeat}`); pairCases++;
}
for(let repeat=0;repeat<120;repeat++) {
  const before=fixture([3,30,120][repeat%3],repeat%4===0?60:1200),after=structuredClone(before);
  for(let frame=0;frame<8;frame++) {
    const input={observations:observations(before,frame),options:{now:frame*240,allowChanges:frame!==2,
      interactionQuiet:frame>=5,allowQuietRepair:repeat%2===0,allowReplacement:repeat%3!==1}};
    assert.deepEqual(audit(After,after,input),audit(Before,before,input),`audit ${repeat} frame ${frame}`); auditCases++;
  }
}
const results=[];
for(const count of [30,120,480])for(const spread of [60,1500]){
  if (count===480 && spread===60) continue; // Pair oracle covers this stress field; avoid timing evidence-map saturation as label search cost.
  const fields=Array.from({length:32},()=>fixture(count,spread));
  const inputs=fields.map(context=>({observations:observations(context,3),options:{now:720,interactionQuiet:false}}));
  const times={before:[],after:[]};
  for(let block=-3;block<12;block++)for(const side of block%2?['after','before']:['before','after']){
    const copies=fields.map(context=>structuredClone(context)),Class=side==='before'?Before:After;
    const began=performance.now();
    copies.forEach((context,i)=>audit(Class,context,inputs[i]));
    const ms=(performance.now()-began)/copies.length;
    if(block>=0)times[side].push(ms);
  }
  const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
  results.push({count,spread,beforeMs:median(times.before),afterMs:median(times.after),times});
}
console.log(JSON.stringify({pairCases,auditCases,results},null,2));
