export function probe(w,h,{detailed=false,capturePlacement=false}={}) {
 const s=h.behavior.labels._system,gpu=h.renderer.device.device;
 const result={cpu:{},async:{},maps:[],copies:{},gpuPasses:[],gpuPassCounts:{},frames:[],renders:[],samples:[],errors:[],detailed,
  timestampSupported:gpu.features.has('timestamp-query'),performanceEntryTypes:w.PerformanceObserver?.supportedEntryTypes??[]};
 const inputEvents=[];
 const onInput=e=>{if(inputEvents.length<4096)inputEvents.push({type:e.type,trusted:e.isTrusted,at:w.performance.now(),deltaY:e.deltaY,clientX:e.clientX,clientY:e.clientY});};
 for(const type of ['wheel','pointerdown','pointermove','pointerup'])h.layers.canvas.addEventListener(type,onInput,{capture:true});
 result.inputEvents=inputEvents;
 const restore=[],pending=new Set();let active=true,phase='initial',frameId,previous=null,labelDepth=0;
 const start=w.performance.now(),now=()=>w.performance.now()-start;
 const add=(name,ms,p=phase)=>{const key=`${p}/${name}`,a=result.cpu[key]??=[];a.push(ms);};
 const wrap=(obj,name,key,asyncResult=false)=>{
  if(typeof obj?.[name]!=='function')return;const fn=obj[name],own=Object.getOwnPropertyDescriptor(obj,name);
  obj[name]=function(...args){const at=w.performance.now(),p=phase;
   const labelScope=obj===s&&(name==='onAfterRender'||name==='_finalizeReduction');
   const outerLabelScope=labelScope&&labelDepth++===0;let value;
   try{value=fn.apply(this,args);}finally{
    if(labelScope)labelDepth--;
    if(outerLabelScope&&active)add('label.cpu',w.performance.now()-at,p);
   }
   if(active)add(key,w.performance.now()-at,p);
   if(active&&asyncResult&&value?.then){const record={kind:key,phase:p,at:at-start,count:args[0]?.length??null};
    const watch=Promise.resolve(value).then(v=>{record.ms=w.performance.now()-at;record.hasPositions=Boolean(v?.positions);record.deferred=Boolean(v?.deferred);record.source=v?.source??null;},e=>{record.error=String(e);}).finally(()=>pending.delete(watch));
    pending.add(watch);(result.async[key]??=[]).push(record);
   }return value;
  };restore.push(()=>{if(own)Object.defineProperty(obj,name,own);else delete obj[name];});
 };
 const originalRender=h.renderer.render;
 h.renderer.render=function(...args){if(active)result.renders.push([now(),phase]);return originalRender.apply(this,args);};restore.push(()=>h.renderer.render=originalRender);
 if(detailed){
  for(const key of ['onAfterRender','_prepareObservations','_prepareTrackingObservations','_resolveConflictForcedReplacementKeys','_renderDisplayed','_recordDiagnostics','_finalizeReduction','_resolveConvergenceGovernor'])wrap(s,key,key);
  wrap(s.transitionManager,'plan','membership.plan');wrap(s.transitionManager,'commit','membership.commit');wrap(s.placementTracker,'resolve','placement');
  wrap(s.observer,'observe','tracking');wrap(s.renderer,'render','svg.dom');wrap(s.renderer,'measureCandidates','text.measure');
  wrap(s.host,'readRenderedPositionsById','tracking.request',true);
  wrap(h.layout().positionDelegate._webgpu,'readNodePositionsById','positions.read',true);
  wrap(h.layout().positionDelegate._webgpu,'_readNodePositionsById','positions.execute',true);
  wrap(s._gpuReducer,'reduce','candidate.reduce',true);
 }
 if(capturePlacement){
  result.slowPlacements=[];const original=s.placementTracker.resolve,own=Object.getOwnPropertyDescriptor(s.placementTracker,'resolve');
  s.placementTracker.resolve=function(input){const at=w.performance.now(),out=original.call(this,input),ms=w.performance.now()-at;
   if(ms>=15&&result.slowPlacements.length<12)result.slowPlacements.push({ms,phase,config:structuredClone(this.config),input:structuredClone(input),output:structuredClone(out)});
   return out;
  };restore.push(()=>{if(own)Object.defineProperty(s.placementTracker,'resolve',own);else delete s.placementTracker.resolve;});
 }
 let lastObservations=[];const prepare=s._prepareObservations;
 const prepareOwn=Object.getOwnPropertyDescriptor(s,'_prepareObservations');s._prepareObservations=function(...args){return lastObservations=prepare.apply(this,args);};restore.push(()=>{if(prepareOwn)Object.defineProperty(s,'_prepareObservations',prepareOwn);else delete s._prepareObservations;});
 let lastEntries=[];const renderSvg=s.renderer.render;
 s.renderer.render=function(entries,...args){lastEntries=entries;return renderSvg.call(this,entries,...args);};restore.push(()=>s.renderer.render=renderSvg);
 const quality=()=>{const view=h.cameraPose().viewport,visible=lastEntries.filter(e=>e.opacity>.5&&e.x+e.widthPx/2>0&&e.y+e.heightPx/2>0&&e.x-e.widthPx/2<view.width&&e.y-e.heightPx/2<view.height);
  const cell=n=>Math.max(0,Math.min(3,Math.floor(n*4)));
  const residentKeys=new Set(s.transitionManager.getResidentHandles().map(x=>`${x.identityEpoch}:${x.id}`));const residentObs=lastObservations.filter(x=>residentKeys.has(`${x.identityEpoch}:${x.id}`));
  return{clipped:residentObs.filter(o=>(Number.isFinite(o.w)&&o.w<=1e-6)||(Number.isFinite(o.ndcZ)&&Math.abs(o.ndcZ)>1)).length,offscreen:residentObs.filter(o=>o.renderOutsideViewport).length,placementUsable:lastObservations.filter(o=>o.placementProjectionUsable).length,visible:visible.length,rendered:lastEntries.length,cells:new Set(visible.map(e=>`${cell(e.x/view.width)},${cell(e.y/view.height)}`)).size,
   cachedSampleAgeMs:visible.map(e=>s.observer._worldById.get(e.id)?.sampledAt).filter(Number.isFinite).map(t=>h.scheduler.now()-t)};};
 const queryCapacity=8192;
 const query=detailed&&result.timestampSupported?gpu.createQuerySet({type:'timestamp',count:queryCapacity}):null;
 const queryRecords=[];let queries=0,dropped=0;
 if(detailed){
  const encoderLabels=new WeakMap();
  const create=w.GPUDevice.prototype.createCommandEncoder;
  w.GPUDevice.prototype.createCommandEncoder=function(desc={}){const e=create.call(this,desc);encoderLabels.set(e,desc.label??'unlabelled');return e;};restore.push(()=>w.GPUDevice.prototype.createCommandEncoder=create);
  for(const method of ['beginComputePass','beginRenderPass']){
   const original=w.GPUCommandEncoder.prototype[method];
   w.GPUCommandEncoder.prototype[method]=function(desc={}){
    const role=`${method==='beginComputePass'?'compute':'render'}:${desc.label??encoderLabels.get(this)??'unlabelled'}`;
    if(!active)return original.call(this,desc);
    const count=(result.gpuPassCounts[`${phase}/${role}`]??0)+1;result.gpuPassCounts[`${phase}/${role}`]=count;
    if(query&&count%4===1&&!desc.timestampWrites){
     if(queries+2<=queryCapacity){const index=queries;queries+=2;queryRecords.push({phase,role,at:now(),index});return original.call(this,{...desc,timestampWrites:{querySet:query,beginningOfPassWriteIndex:index,endOfPassWriteIndex:index+1}});}
     dropped++;
    }return original.call(this,desc);
   };restore.push(()=>w.GPUCommandEncoder.prototype[method]=original);
  }
  const copy=w.GPUCommandEncoder.prototype.copyBufferToBuffer;
  w.GPUCommandEncoder.prototype.copyBufferToBuffer=function(...args){
   if(active){const role=`${phase}/${encoderLabels.get(this)??'unlabelled'}`,r=result.copies[role]??={count:0,bytes:0};r.count++;r.bytes+=Number(args[4]??0);}
   return copy.apply(this,args);
  };restore.push(()=>w.GPUCommandEncoder.prototype.copyBufferToBuffer=copy);
  const map=w.GPUBuffer.prototype.mapAsync;
  w.GPUBuffer.prototype.mapAsync=function(...args){
   const at=w.performance.now(),record={phase,at:at-start,label:this.label,bytes:args[2]??this.size};const value=map.apply(this,args);
   if(active){result.maps.push(record);const watch=value.then(()=>{record.ms=w.performance.now()-at;},e=>{record.error=String(e);}).finally(()=>pending.delete(watch));pending.add(watch);}return value;
  };restore.push(()=>w.GPUBuffer.prototype.mapAsync=map);
 }
 const onError=e=>result.errors.push(String(e.message??e.error?.message??e.reason??e));w.addEventListener('error',onError);w.addEventListener('unhandledrejection',onError);
 gpu.addEventListener('uncapturederror',onError);
 const frame=t=>{if(!active)return;if(previous!==null)result.frames.push([t-start,t-previous,phase]);previous=t;frameId=w.requestAnimationFrame(frame);};frameId=w.requestAnimationFrame(frame);
 const sample=()=>{const d=s.getDiagnostics({includeHistory:false});result.samples.push({at:now(),phase,quality:quality(),layout:h.scheduler.getLayoutState(),epochs:h.layout().positionDelegate.getCompletedEpochs(),pose:h.cameraPose(),target:d.target,tracking:d.tracking,displayed:d.displayed,totals:d.totals,pipeline:d.pipeline,async:d.async,transition:d.transition,convergence:d.convergence,placement:d.placement,lastTick:d.lastTick,interaction:s.host.captureFrameSnapshot?.(s.config)?.interaction});};
 const interval=w.setInterval(sample,1000);
 return {result,phase(name){phase=name;sample();},async finish(){
  sample();result.elapsedMs=now();active=false;w.cancelAnimationFrame(frameId);w.clearInterval(interval);
  restore.reverse().forEach(fn=>fn());
  await Promise.race([Promise.allSettled([...pending]),new Promise(r=>w.setTimeout(r,15000))]);
  if(query){const size=Math.max(256,queries*8),resolve=gpu.createBuffer({size,usage:w.GPUBufferUsage.QUERY_RESOLVE|w.GPUBufferUsage.COPY_SRC}),read=gpu.createBuffer({size,usage:w.GPUBufferUsage.COPY_DST|w.GPUBufferUsage.MAP_READ});
   try{if(queries){const e=gpu.createCommandEncoder();e.resolveQuerySet(query,0,queries,resolve,0);e.copyBufferToBuffer(resolve,0,read,0,queries*8);gpu.queue.submit([e.finish()]);await read.mapAsync(w.GPUMapMode.READ);const values=new BigUint64Array(read.getMappedRange());result.gpuPasses=queryRecords.map(r=>({...r,ms:Number(values[r.index+1]-values[r.index])/1e6}));read.unmap();}}
   finally{query.destroy();resolve.destroy();read.destroy();}
  }
  result.droppedGpuSamples=dropped;result.pendingAsync=pending.size;
  for(const type of ['wheel','pointerdown','pointermove','pointerup'])h.layers.canvas.removeEventListener(type,onInput,{capture:true});
  w.removeEventListener('error',onError);w.removeEventListener('unhandledrejection',onError);gpu.removeEventListener('uncapturederror',onError);
  return result;
 }};
}
