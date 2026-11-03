import {probe} from './probe.js';
const profile = await (await fetch('/__label_profile_config')).json();
const {LabelSystem: CandidateSystem} = await import(/* @vite-ignore */ profile.labelSystem);
const {LabelTransitionManager: CandidateTransition} = await import(/* @vite-ignore */ profile.transitionManager);
const {TrackedLabelObserver: CandidateObserver} = await import(/* @vite-ignore */ profile.observer);
const {LabelPlacementTracker: CandidatePlacement} = profile.placementTracker
 ? await import(/* @vite-ignore */ profile.placementTracker) : {LabelPlacementTracker:null};
const params=new URLSearchParams(location.search),tag=params.get('tag')??'safari-cost',nodes=Number(params.get('nodes')??1000000),smoke=params.has('smoke');
const frame=document.querySelector('iframe'),status=document.querySelector('#status'),wait=ms=>new Promise(r=>setTimeout(r,ms));
const post=async(name,data)=>{const response=await fetch(`/__cost_report/${name}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data,(_key,value)=>value instanceof Map?{__profileMap:[...value]}:value instanceof Set?{__profileSet:[...value]}:value)});if(!response.ok)throw Error(await response.text());};
const until=async(test,ms=120000)=>{const deadline=performance.now()+ms;while(!test()){if(performance.now()>deadline)throw Error('Timed out waiting for readiness');await wait(100);}};
frame.src=`/?session=0&nodes=${nodes}&seed=1&startup=0&mode=3d`;
try{
 await until(()=>frame.contentWindow.__HELIOS_DIAGNOSTICS__?.ready);
 const w=frame.contentWindow,h=w.__helios;await h.ready;
 if(h.renderer.device.type!=='webgpu')throw Error('Requires native WebGPU');
 h.behavior.layout.pauseOnInteraction(false);h.labels({mode:'off'});h.layout().setSettings({autoStopAtAlphaMin:false});h.startLayout();h.layout().reheat();
 await wait(smoke?1000:8000);h.cameraControls({autoFit:false,orbit:false,followTarget:false});h.stopLayout('benchmark-checkpoint');await wait(1000);
 const layout=h.layout(),delegate=layout.positionDelegate,backend=delegate._webgpu,gpu=h.renderer.device.device,s=h.behavior.labels._system;
 await gpu.queue.onSubmittedWorkDone();
 const basePose=structuredClone(h.cameraPose()),saved=[],fields=['positionBuffer','outputPositionBuffer','velocityBuffer','scratchPositionBuffer','scratchVelocityBuffer'];
 const e=gpu.createCommandEncoder();for(const field of fields){const original=backend[field];if(!original)continue;
  if(!(original.usage&w.GPUBufferUsage.COPY_SRC)||!(original.usage&w.GPUBufferUsage.COPY_DST))throw Error(`Checkpoint buffer cannot copy: ${field}`);
  const copy=gpu.createBuffer({size:original.size,usage:w.GPUBufferUsage.COPY_SRC|w.GPUBufferUsage.COPY_DST});e.copyBufferToBuffer(original,0,copy,0,original.size);saved.push({field,copy,size:original.size});}
 gpu.queue.submit([e.finish()]);await gpu.queue.onSubmittedWorkDone();
 const scalar={sampleFrame:backend.sampleFrame,layoutChunkOffset:backend.layoutChunkOffset,seed:backend.seed,alpha:delegate.alpha};
 const reset=async()=>{
  h.stopLayout('benchmark-reset');h.labels({mode:'off'});await wait(250);await gpu.queue.onSubmittedWorkDone();
  const e=gpu.createCommandEncoder();for(const item of saved){if(backend[item.field].size!==item.size)throw Error('Checkpoint size changed');e.copyBufferToBuffer(item.copy,0,backend[item.field],0,item.size);}gpu.queue.submit([e.finish()]);await gpu.queue.onSubmittedWorkDone();
  Object.assign(backend,{sampleFrame:scalar.sampleFrame,layoutChunkOffset:scalar.layoutChunkOffset,seed:scalar.seed});delegate.alpha=scalar.alpha;delegate.bumpVersion();
  s.observer.invalidateRenderer();h.setCameraPose(basePose,{source:'ui'});h.scheduler.requestRender();await wait(smoke?300:1500);
 };
 const trials=[];
 if(params.has('queue')) {
  for(const running of [true,false])for(const queueLimit of [0,4,4,0])trials.push({running,labels:true,repeat:0,detailed:true,queueLimit,variant:'combined'});
 } else if(params.has('manual')) {
  for(const [running,variant] of [[true,'base'],[true,'combined'],[false,'combined'],[false,'base']])trials.push({running,labels:true,repeat:0,detailed:true,queueLimit:0,variant});
 } else if(params.has('diagnose')) {
  for(const running of [true,false]) trials.push({running,labels:true,repeat:0,detailed:true,queueLimit:0,variant:'base'});
 } else if(params.has('ink')) {
  for(const running of [true,false])for(const noInk of [false,true,true,false])
   trials.push({running,labels:true,repeat:0,detailed:true,queueLimit:0,variant:'base',noInk});
 } else {
  for(const running of [true,false])for(const variant of ['base','combined','combined','base'])
   trials.push({running,labels:true,repeat:0,detailed:true,queueLimit:0,variant});
 }
 if(params.has('stoppedOnly'))trials.splice(0,trials.length,...trials.filter(trial=>!trial.running).sort((a,b)=>a.variant.localeCompare(b.variant)));
 if(params.has('candidateOnly'))trials.splice(0,trials.length,...trials.filter(trial=>trial.variant==='combined'));
 if(params.has('off'))for(const running of [true,false])trials.push({running,labels:false,repeat:0,detailed:true,queueLimit:0,variant:'base'});
 if(params.has('capture'))for(const trial of trials)trial.capturePlacement=true;
 const basePlacement=Object.getPrototypeOf(s.placementTracker),baseObserver=Object.getPrototypeOf(s.observer),baseSystem=Object.getPrototypeOf(s),baseTransition=Object.getPrototypeOf(s.transitionManager);
 
 const scheduler=h.scheduler,originalTick=scheduler.tick,originalRender=scheduler.renderCallback;
 let pendingFrames=0,limit=0,finishedFrames=[],blockedTicks=0;
 scheduler.tick=function(timestamp){
  if(this.running&&limit>0&&pendingFrames>=limit){this.normalizeTime(timestamp);blockedTicks++;this._raf=w.requestAnimationFrame(ts=>this.tick(ts));return;}
  return originalTick.call(this,timestamp);
 };
 scheduler.renderCallback=function(...args){const result=originalRender.apply(this,args);if(result!==false){
  const record={submittedAt:w.performance.now(),pendingBefore:pendingFrames};pendingFrames++;
  gpu.queue.onSubmittedWorkDone().then(()=>{record.latencyMs=w.performance.now()-record.submittedAt;record.completedAt=w.performance.now();finishedFrames.push(record);}).finally(()=>pendingFrames--);
 }return result;};
 const meta={source:profile.source,canvasPixels:[h.layers.canvas.width,h.layers.canvas.height],labelSettings:h.labels(),nodes,edges:h.network.edgeCount,userAgent:w.navigator.userAgent,viewport:[1280,720],dpr:w.devicePixelRatio,features:[...gpu.features],basePose,scalar,checkpoint:saved.map(x=>({field:x.field,bytes:x.size})),pauseOnInteraction:h.behavior.layout.pauseOnInteraction(),settings:Object.fromEntries(['mode','autoStopAtAlphaMin','layoutScheduling','layoutChunkCount','sampleCount','sampleCount3D','maxNeighborsPerNode','alphaDecay','alphaMin','outputScale','rotationDamping','kRepulsion','kAttraction','kGravity','eta','damping','sampleChurn'].map(k=>[k,layout.options[k]])),
  trajectory:params.has('manual')?'Native Safari wheel and pointer gesture, followed by quiet recovery':`Four timed exponential zoom legs: distance base -> base/4 -> base -> base/8 -> base; ${params.has('wheel')?'canvas wheel events':'pose API'} on RAF, 3 seconds per leg; no rotation.`,notes:['GPU dynamic state restored outside measurement before every trial.','Running layout remains scheduler driven; different throughput can evolve different positions despite identical initial buffers.','GPU timestamp instrumentation samples one in four passes and is limited to detailed trials.']};
 await post(`${tag}-meta`,meta);
 for(let index=0;index<trials.length;index++){
  const trial=trials[index],name=`${tag}-${String(index).padStart(2,'0')}-${trial.running?'running':'stopped'}-${trial.labels?'on':'off'}-${trial.detailed?'detail':'plain'}-${trial.variant}`;
  status.textContent=`${index+1}/${trials.length}: ${name} — reset`;
  limit=0;h.labels({mode:'off'});await s._inFlight;await gpu.queue.onSubmittedWorkDone();s._readyTarget=null;await s.observer._inFlight;if(CandidatePlacement)Object.setPrototypeOf(s.placementTracker,trial.variant==='combined'?CandidatePlacement.prototype:basePlacement);Object.setPrototypeOf(s.observer,trial.variant==='combined'?CandidateObserver.prototype:baseObserver);Object.setPrototypeOf(s,trial.variant==='combined'?CandidateSystem.prototype:baseSystem);s._pipelineDiagnostics.gpuCameraReprojections=0;await reset();Object.setPrototypeOf(s.transitionManager,trial.variant==='base'?baseTransition:CandidateTransition.prototype);limit=trial.queueLimit;h.labels({mode:trial.labels?'auto':'off'});await wait(smoke?700:2500);
  if(trial.labels&&!s._gpuReducer)throw Error('GPU label reducer missing');
  const layer=w.document.querySelector('.helios-label-layer');if(trial.noInk&&layer)layer.style.visibility='hidden';if(params.has('ink'))await wait(300);
  // Label warmup is performed with layout stopped, preserving the restored positions.
  if(trial.running)h.startLayout();else h.stopLayout('benchmark-stopped');
  if(params.has('manual'))await new Promise(resolve=>{const b=document.createElement('button');b.textContent='Begin measured gesture';status.replaceChildren(b);b.onclick=()=>{b.remove();resolve();};});
  finishedFrames=[];blockedTicks=0;const beforeEpoch=delegate.getCompletedEpochs(),p=probe(w,h,trial),began=w.performance.now();
  const legMs=smoke?600:3000,distances=[1,.25,1,.125,1];let lastLeg=-1;
  if(params.has('manual')) {
   p.phase('native-input');
   await new Promise(resolve=>{const b=document.createElement('button');b.textContent='End gesture and measure recovery';status.replaceChildren(b);b.onclick=()=>{b.remove();resolve();};});
  } else await new Promise(resolve=>{const step=()=>{const elapsed=w.performance.now()-began,leg=Math.min(3,Math.floor(elapsed/legMs)),t=Math.min(1,(elapsed-leg*legMs)/legMs);
   if(leg!==lastLeg){lastLeg=leg;p.phase(leg%2===0?'zoom-in':'zoom-out');status.textContent=`${index+1}/${trials.length}: ${name} — ${leg%2===0?'zoom in':'zoom out'}`;}
   const ratio=distances[leg]*Math.pow(distances[leg+1]/distances[leg],t);
   if(params.has('wheel')){const canvas=h.layers.canvas,r=canvas.getBoundingClientRect();canvas.dispatchEvent(new w.WheelEvent('wheel',{deltaY:Math.log(basePose.distance*ratio/h.cameraPose().distance)*1000,clientX:r.x+r.width/2,clientY:r.y+r.height/2,bubbles:true,cancelable:true}));}
   else h.setCameraPose({distance:basePose.distance*ratio},{source:'ui'});
   if(elapsed<legMs*4)w.requestAnimationFrame(step);else resolve();};step();});
  if(params.has('recovery')){p.phase('recovery');status.textContent=`${index+1}/${trials.length}: ${name} — recovery`;await wait(smoke?1500:12000);}
  const endEpoch=delegate.getCompletedEpochs(),drainStart=w.performance.now();let drainMs=null;const drained=gpu.queue.onSubmittedWorkDone().then(()=>{drainMs=w.performance.now()-drainStart;});h.stopLayout('benchmark-end');const data=await p.finish();await drained;data.queueDrainMs=drainMs;data.completedWindowMs=data.elapsedMs+drainMs;if(layer)layer.style.visibility='';
  data.queueFrames=finishedFrames;data.blockedTicks=blockedTicks;data.trial=trial;data.beforeEpoch=beforeEpoch;data.endEpoch=endEpoch;data.name=name;data.expectedDurationMs=legMs*4;
  if(trial.running&&endEpoch<=beforeEpoch)throw Error('Running layout made no progress');if(!trial.running&&endEpoch!==beforeEpoch)throw Error('Stopped layout advanced');
  await post(name,data);await wait(300);
 }
 if(!params.has('keep'))h.labels({mode:'off'});h.stopLayout('benchmark-complete');scheduler.tick=originalTick;scheduler.renderCallback=originalRender;saved.forEach(x=>x.copy.destroy());status.textContent=`DONE ${tag}: ${trials.length} trials`;await post(`${tag}-done`,{trials:trials.length,finishedAt:new Date().toISOString()});
}catch(error){status.textContent=`FAILED ${tag}: ${error.stack}`;await post(`${tag}-error`,{error:String(error.stack)});}
