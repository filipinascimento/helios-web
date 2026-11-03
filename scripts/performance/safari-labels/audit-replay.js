// Replay archived native-Safari audit inputs, without moving the graph.
const serialize=value=>JSON.stringify(value,(_key,value)=>Object.prototype.toString.call(value)==='[object Map]'
  ? {__profileMap:[...value]}:Object.prototype.toString.call(value)==='[object Set]'?{__profileSet:[...value]}:value);
const output=(s,forced)=>({forced,since:s._retainedConflictSince,reflowAt:s._retainedConflictReflowAt,
  conflictCount:s._lastRetainedConflictCount,forcedCount:s._lastConflictForcedCount,reflow:s._lastConflictReflowKeys,next:s._lastConflictNextUpdateAt});
export async function install(candidateUrl,captureUrl){
  const outer=window.top.document,w=outer.querySelector('iframe').contentWindow,h=w.__helios;
  const {LabelSystem}=await import(candidateUrl);
  const response=await fetch(captureUrl);
  if(!response.ok)throw Error('Capture unavailable');
  const capture=JSON.parse(await response.text(),(_key,v)=>v?.__profileMap?new Map(v.__profileMap):v?.__profileSet?new Set(v.__profileSet):v);
  const button=outer.createElement('button');button.textContent='Replay archived audits against refined candidate';
  button.onclick=async()=>{
    button.disabled=true;
    const s=h.behavior.labels._system,gpu=h.renderer.device.device,mode=h.labels().mode;
    const status=outer.querySelector('#status'),tag=`audit-replay-${Date.now()}`;
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const post=async(name,value)=>{const r=await fetch(`/__cost_report/${name}`,{method:'POST',headers:{'Content-Type':'application/json'},body:serialize(value)});if(!r.ok)throw Error(await r.text());};
    try{
      if(h.scheduler.layoutEnabled)throw Error('Layout must remain stopped');
      h.labels({mode:'off'});await s._inFlight;await s.observer._inFlight;await gpu.queue.onSubmittedWorkDone();await wait(1000);
      const before=s._resolveConflictForcedReplacementKeys,after=LabelSystem.prototype._resolveConflictForcedReplacementKeys;
      for(const [index,c] of capture.cases.entries())for(const fn of [before,after]){
        const context=structuredClone(c.context),forced=fn.call(context,c.input.observations,c.input.options);
        if(serialize(output(context,forced))!==serialize(c.output))throw Error(`Exact replay mismatch ${index}`);
      }
      status.textContent=`${tag}: timing ${capture.cases.length} parity-checked inputs`;
      const timings={before:[],after:[]};
      for(let block=-4;block<20;block++)for(const side of block%2?['after','before']:['before','after']){
        const fn=side==='before'?before:after,inputs=capture.cases.map(c=>({context:structuredClone(c.context),input:c.input}));
        const began=w.performance.now();for(const c of inputs)fn.call(c.context,c.input.observations,c.input.options);
        const ms=w.performance.now()-began;if(block>=0)timings[side].push({ms,perCallMs:ms/inputs.length});await wait(0);
      }
      await post(tag,{candidateUrl,captureUrl,cases:capture.cases.length,parity:true,timings,userAgent:w.navigator.userAgent});
      status.textContent=`DONE ${tag}: ${capture.cases.length} exact audit replays`;
    }catch(error){status.textContent=`FAILED ${tag}: ${error.stack}`;await post(`${tag}-error`,{error:String(error.stack)});}
    finally{h.labels({mode});}
  };
  outer.querySelector('#status').append(button);
}
