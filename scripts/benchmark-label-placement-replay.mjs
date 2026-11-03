import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
const [baseline,candidate,capture]=process.argv.slice(2);
if(!capture)throw Error('Usage: node scripts/benchmark-label-placement-replay.mjs BASELINE_MODULE CANDIDATE_MODULE CAPTURE_JSON');
const {LabelPlacementTracker:Before}=await import(pathToFileURL(baseline));
const {LabelPlacementTracker:After}=await import(pathToFileURL(candidate));
const cases=JSON.parse(fs.readFileSync(capture),(_k,v)=>v?.__profileMap?new Map(v.__profileMap):v?.__profileSet?new Set(v.__profileSet):v).slowPlacements;
const results=[];
for(const [index,c] of cases.entries()){
 const before=new Before(c.config),after=new After(c.config);
 const original=before.resolve(c.input),candidate=after.resolve(c.input);
 assert.deepEqual(candidate,original,`exact output ${index}`);
 for(let i=0;i<3;i++){before.resolve(c.input);after.resolve(c.input);}
 const times={before:[],after:[]};
 for(let i=0;i<16;i++)for(const side of i%2?['after','before']:['before','after']){
  const tracker=side==='before'?before:after;const t=performance.now();tracker.resolve(c.input);times[side].push(performance.now()-t);
 }
 const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
 results.push({index,safariMs:c.ms,actions:c.input.proposal.actions.length,metrics:original.metrics,beforeMs:median(times.before),afterMs:median(times.after),times});
}
console.log(JSON.stringify({baseline,candidate,capture,cases:cases.length,results},null,2));
