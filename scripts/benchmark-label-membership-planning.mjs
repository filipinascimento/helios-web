// Same-input proposal/commit oracle and CPU microbenchmark; not rendering FPS.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
if (!process.argv[2]) throw new Error('Pass a baseline LabelTransitionManager.js path');
const { LabelTransitionManager: Before } = await import(pathToFileURL(resolve(process.argv[2])));
import { LabelTransitionManager as After } from '../src/labels/LabelTransitionManager.js';
let seed=871;const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n};
const fixtures=[];
for(let field=0;field<160;field++){
 const count=[30,120][field%2],bands=()=>field%7===0?{}:{semanticBand:random(4),areaBand:random(64),visibilityBand:random(256),densityBand:random(256)};
 const entry=(id,i)=>({id,handle:{id,identityEpoch:1},identityEpoch:1,utilityBand:random(1000),...bands(),slot:'above',offset:{x:0,y:-20},rect:{x:i*50,y:0,width:30,height:15}});
 const a={targetVersion:1,snapshotToken:'a',entries:Array.from({length:count},(_,i)=>entry(i,i))};
 const b={targetVersion:2,snapshotToken:'b',entries:Array.from({length:count},(_,i)=>entry(count+i,i))};
 const config={maxVisible:count,spatiallyDrivenService:field%5!==0,forceMaxStick:field%3===0,enterDwellMs:random(1000),exitDwellMs:random(1000),minVisibleLifetimeMs:random(1000)};
 const before=new Before(config),after=new After(config);
 for(const m of [before,after])m.supersedeToCanonical({target:a,now:0});
 const input={target:b,now:1000,config:{allowSoftMembershipActions:field%2===0},forcedReplacementKeys:new Set(field%4===0?[before.displayedState[0].key]:[])};
 for(const now of [1000,1500,2200,4000]){
  const old=before.plan({...input,now}),next=after.plan({...input,now});
  assert.deepEqual(next,old,`proposal field ${field}, time ${now}`);
  assert.deepEqual(next._hysteresisHeldKeys,old._hysteresisHeldKeys);
  const resolution={acceptedActionIds:[],placementUpdates:new Map(),rejectedActions:[]};
  assert.deepEqual(after.commit({...resolution,transactionId:next.transactionId},now),before.commit({...resolution,transactionId:old.transactionId},now));
 }
 fixtures.push({before,after,input:{...input,now:5000,config:{allowSoftMembershipActions:false}}});
}
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
const time=key=>{const t=performance.now();for(let n=0;n<5;n++)for(const f of fixtures){f[key].plan(f.input);f[key].abort();}return(performance.now()-t)/(5*fixtures.length)};
time('before');time('after');const old=[],next=[];
for(let i=0;i<7;i++){if(i%2){next.push(time('after'));old.push(time('before'));}else{old.push(time('before'));next.push(time('after'));}}
console.log(JSON.stringify({matchedProposals:640,matchedCommits:640,baselineMs:median(old),currentMs:median(next),speedup:median(old)/median(next),old,next},null,2));
