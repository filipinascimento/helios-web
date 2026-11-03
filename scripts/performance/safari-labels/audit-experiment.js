// Native-Safari capture and exact-input replay. Capture timing is diagnostic,
// never a whole-scene performance comparison.
export async function install(candidateUrl) {
  const outer = window.top.document, w = outer.querySelector('iframe').contentWindow;
  const h = w.__helios, s = h.behavior.labels._system;
  if (h.scheduler.layoutEnabled) throw Error('Stop and cool layout first');
  const { LabelSystem } = await import(candidateUrl);
  const button = outer.createElement('button'); button.textContent = 'Capture and replay exact conflict audits';
  button.onclick = () => { button.disabled=true; run(outer,w,h,s,LabelSystem.prototype._resolveConflictForcedReplacementKeys,candidateUrl); };
  outer.querySelector('#status').append(button);
}

const captureContext = s => structuredClone({
  experiments:s.experiments, _target:{entries:s._target.entries},
  transitionManager:{displayedState:s.transitionManager.displayedState},
  placementTracker:{config:s.placementTracker.config},
  _retainedConflictSince:s._retainedConflictSince,
  _retainedConflictReflowAt:s._retainedConflictReflowAt,
});
const output = (s,forced) => ({forced, since:s._retainedConflictSince, reflowAt:s._retainedConflictReflowAt,
  conflictCount:s._lastRetainedConflictCount,forcedCount:s._lastConflictForcedCount,
  reflow:s._lastConflictReflowKeys,next:s._lastConflictNextUpdateAt});
const serialize = value => JSON.stringify(value, (_key,value) => Object.prototype.toString.call(value)==='[object Map]'
  ? {__profileMap:[...value]} : Object.prototype.toString.call(value)==='[object Set]' ? {__profileSet:[...value]} : value);

async function run(outer,w,h,s,after,candidateUrl) {
  const status=outer.querySelector('#status'),tag=`audit-${Date.now()}`,wait=ms=>new Promise(r=>setTimeout(r,ms));
  const post=async(name,value)=>{const response=await fetch(`/__cost_report/${name}`,{method:'POST',headers:{'Content-Type':'application/json'},body:serialize(value)});if(!response.ok)throw Error(await response.text());};
  const before=s._resolveConflictForcedReplacementKeys, own=Object.getOwnPropertyDescriptor(s,'_resolveConflictForcedReplacementKeys');
  const pose=structuredClone(h.cameraPose()),mode=h.labels().mode,gpu=h.renderer.device.device;
  const epoch=h.layout().positionDelegate.getCompletedEpochs(),cases=[];
  let calls=0;
  try {
    h.labels({mode:'auto'}); await wait(3500); await s._inFlight; await s.observer._inFlight;
    s._resolveConflictForcedReplacementKeys=function(observations,options){
      const capture=++calls%20===1&&cases.length<96;
      const context=capture?captureContext(this):null;
      const input=capture?structuredClone({observations,options}):null;
      const began=w.performance.now(),forced=before.call(this,observations,options),ms=w.performance.now()-began;
      if(capture)cases.push({context,input,ms,output:structuredClone(output(this,forced))});
      return forced;
    };
    status.textContent=`${tag}: capture exact audits during zoom/rotation (not timing frames)`;
    const began=w.performance.now(),canvas=h.layers.canvas,rect=canvas.getBoundingClientRect();
    const rotate=angle=>{const q=pose.rotation,a=Math.sin(angle/2),b=Math.cos(angle/2);return[b*q[0]+a*q[2],b*q[1]+a*q[3],b*q[2]-a*q[0],b*q[3]-a*q[1]];};
    await new Promise(resolve=>{const step=()=>{
      const elapsed=w.performance.now()-began;
      if(elapsed<12000){const scale=[1,.25,1,.125,1],leg=Math.floor(elapsed/3000),t=(elapsed%3000)/3000;
        const distance=pose.distance*scale[leg]*Math.pow(scale[leg+1]/scale[leg],t);
        canvas.dispatchEvent(new w.WheelEvent('wheel',{deltaY:Math.log(distance/h.cameraPose().distance)*1000,clientX:rect.x+rect.width/2,clientY:rect.y+rect.height/2,bubbles:true,cancelable:true}));
      }else if(elapsed<16000)h.setCameraPose({distance:pose.distance,rotation:rotate(.6*Math.sin(Math.PI*(elapsed-12000)/4000))},{source:'ui'});
      else h.setCameraPose(pose,{source:'ui'});
      if(elapsed<22000)w.requestAnimationFrame(step);else resolve();
    };step();});
    if(own)Object.defineProperty(s,'_resolveConflictForcedReplacementKeys',own);else delete s._resolveConflictForcedReplacementKeys;
    h.labels({mode:'off'}); await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone(); await wait(1000);
    status.textContent=`${tag}: replay ${cases.length} identical captured audits`;
    const runCase=(fn,c)=>{const context=structuredClone(c.context);const forced=fn.call(context,c.input.observations,c.input.options);return output(context,forced);};
    for(const [index,c] of cases.entries()){
      if(serialize(runCase(before,c))!==serialize(c.output))throw Error(`Baseline capture mismatch ${index}`);
      if(serialize(runCase(after,c))!==serialize(c.output))throw Error(`Candidate parity mismatch ${index}`);
    }
    // Batch identical captured inputs to exceed Safari's coarse timer tick.
    // Context setup is outside timing because production already owns it.
    const timings={before:[],after:[]};
    for(let block=-4;block<16;block++)for(const side of block%2?['after','before']:['before','after']){
      const fn=side==='before'?before:after;
      const inputs=cases.map(c=>({context:structuredClone(c.context),input:c.input}));
      const start=w.performance.now();
      for(const value of inputs)fn.call(value.context,value.input.observations,value.input.options);
      const ms=w.performance.now()-start;
      if(block>=0)timings[side].push({ms,perCallMs:ms/inputs.length});
      await wait(0);
    }
    if(h.layout().positionDelegate.getCompletedEpochs()!==epoch)throw Error('Layout changed');
    await post(`${tag}-capture`,{epoch,candidateUrl,calls,cases});
    await post(`${tag}-replay`,{epoch,candidateUrl,cases:cases.length,parity:true,timings,userAgent:w.navigator.userAgent});
    status.textContent=`DONE ${tag}: ${cases.length} exact audits, before/after CPU replay`;
  }catch(error){status.textContent=`FAILED ${tag}: ${error.stack}`;await post(`${tag}-error`,{error:String(error.stack)});}
  finally{if(own)Object.defineProperty(s,'_resolveConflictForcedReplacementKeys',own);else delete s._resolveConflictForcedReplacementKeys;
    h.setCameraPose(pose,{source:'ui'});h.labels({mode});}
}
