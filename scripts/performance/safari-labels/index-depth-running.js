// Install only after stopped trials complete; reuses their naturally cooled
// scene and frozen reducer modules. All checkpoint copies stay on the GPU.
import { probe } from './probe.js';

export async function install({ replaceControls = false, suffix = 'v2' } = {}) {
  const e = window.__indexDepthExperiment;
  if (!e) throw Error('Open the prepared index-depth example first');
  if (e.runningControls) {
    if (!replaceControls) return;
    await e.runningControls.restore(); e.runningControls.dispose(); delete e.runningControls;
  }
  const { h, s, gpu, meta, Baseline, Current, IndexDepth } = e;
  const config = await (await fetch('/__label_profile_config')).json();
  const shaders = await import(config.indexDepthReducer.replace('WebGpuIndexDepthLabelCandidateReducer.js', 'webgpuIndexDepthLabelShader.js'));
  const { createSharedIndexReducer } = await import('./experiments/shared-index-reducer.js');
  const Shared = createSharedIndexReducer(Current, { shaders, getTarget: () => ({
    target:h.indexPickingTracker?.lastTargets?.node, nodeAttribute:h.indexPickingTracker?.nodeAttribute,
    renderCount:h.indexPickingTracker?.counters?.renders?.node,
  }) });
  const createReducer = condition => condition === 'baseline' ? new Baseline(gpu)
    : condition === 'shared' ? new Shared(gpu, {imageWidth:256})
    : new IndexDepth(gpu,{imageWidth:condition==='index512'?512:256});
  const w = document.querySelector('iframe').contentWindow;
  const status = document.querySelector('#status');
  const layout = h.layout(), delegate = layout.positionDelegate, backend = delegate._webgpu;
  const sceneTag = new URLSearchParams(location.search).get('tag');
  if (!sceneTag) throw Error('Explicit scene tag required');
  const tag = `${sceneTag}-${suffix}`;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const post = async (name, data) => {
    const r = await fetch(`/__cost_report/${name}`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data) });
    if (!r.ok) throw Error(await r.text());
  };
  h.stopLayout('index-depth-checkpoint'); h.labels({ mode:'off' });
  await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
  if (delegate.getCompletedEpochs() !== meta.settledEpoch) throw Error('Expected original cooled checkpoint');
  const fields = ['positionBuffer','outputPositionBuffer','velocityBuffer','scratchPositionBuffer','scratchVelocityBuffer'];
  const saved = [], encoder = gpu.createCommandEncoder();
  for (const field of fields) {
    const original = backend[field];
    if (!original || !(original.usage & GPUBufferUsage.COPY_SRC) || !(original.usage & GPUBufferUsage.COPY_DST)) throw Error(`Noncopyable checkpoint field ${field}`);
    const copy = gpu.createBuffer({ label:`profile:checkpoint:${field}`, size:original.size, usage:GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    encoder.copyBufferToBuffer(original,0,copy,0,original.size); saved.push({ field,copy,size:original.size });
  }
  gpu.queue.submit([encoder.finish()]); await gpu.queue.onSubmittedWorkDone();
  const scalars = { sampleFrame:backend.sampleFrame, layoutChunkOffset:backend.layoutChunkOffset, seed:backend.seed, alpha:delegate.alpha };
  const settings = { autoStopAtAlphaMin:layout.options.autoStopAtAlphaMin };
  const tracker=h.indexPickingTracker,target=tracker?.lastTargets?.node;
  await post(`${tag}-running-checkpoint`, { ...meta, fields:saved.map(({field,size}) => ({field,size})), scalars,
    picking:tracker?{options:tracker.options,counters:tracker.counters,nodeAttribute:tracker.nodeAttribute,
      target:target?{width:target.width,height:target.height,format:target.texture?.format,depthUsage:target.depthTexture?.usage}:null}:null,
    runningAlpha:1, protocol:'Restore five dynamic GPU buffers and sampling/chunk/seed state from cooled graph. Warm labels while stopped, then set alpha=1 and start real layout with pause-on-input disabled. Same camera trajectory as stopped trials. Geometry can diverge with differing layout throughput; report epochs separately.' });
  const restore = async () => {
    h.stopLayout('index-depth-reset'); h.labels({mode:'off'});
    await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
    const encoder = gpu.createCommandEncoder();
    for (const item of saved) {
      if (backend[item.field].size !== item.size) throw Error('Checkpoint extent changed');
      encoder.copyBufferToBuffer(item.copy,0,backend[item.field],0,item.size);
    }
    gpu.queue.submit([encoder.finish()]); await gpu.queue.onSubmittedWorkDone();
    Object.assign(backend,{ sampleFrame:scalars.sampleFrame,layoutChunkOffset:scalars.layoutChunkOffset,seed:scalars.seed });
    delegate.alpha=scalars.alpha; delegate.bumpVersion();
    s.observer.invalidateRenderer(); s._readyTarget=null; s._destroyGpuReducer(); s._gpuReducerFailed=false;
    h.setCameraPose(meta.basePose,{source:'ui'}); h.scheduler.requestRender(); await wait(1200);
  };
  let busy=false,batch=0,idleBatch=0;
  const idle = async () => {
    if(busy)throw Error('Wait for active comparison');busy=true;
    const name=`${tag}-idle${idleBatch++}`,rows=[],validity=[];
    const blur=()=>validity.push('blur');window.addEventListener('blur',blur);
    const reducers={baseline:createReducer('baseline'),shared:createReducer('shared')};
    try{
      await restore();await gpu.queue.onSubmittedWorkDone();
      const snapshot=s.host.captureFrameSnapshot({...s.config,mode:'auto'});
      const request={renderResources:s.host.getLabelRenderResources(snapshot.frameId),identityEpoch:snapshot.identityEpoch,
        config:{tileSizePx:48,statePriority:true,globalReservoirSize:480,maxReducedCandidates:2880,minScreenRadiusPx:0}};
      if(!document.hasFocus()||document.hidden)validity.push('initial-unfocused');
      for(const reducer of Object.values(reducers))for(let i=0;i<5;i++)await reducer.reduce(request);
      for(let round=0;round<5;round++)for(const condition of (round%2?['shared','baseline']:['baseline','shared'])){
        status.textContent=`${name}: round ${round+1}/5 ${condition}, isolated GPU candidate request`;
        const times=[],counts=[];let metrics;
        for(let i=0;i<20;i++){
          const start=performance.now(),result=await reducers[condition].reduce(request);
          times.push(performance.now()-start);counts.push(result.canonicalCandidates.count);metrics=result.reductionMetrics;
        }
        rows.push({round,condition,times,counts,metrics});
      }
      if(delegate.getCompletedEpochs()!==meta.settledEpoch)validity.push('layout-advanced');
      await post(name,{source:meta.source,rows,validity,epoch:delegate.getCompletedEpochs(),
        notes:'Labels/layout stopped. Sequential compact candidate requests on unchanged cooled GPU resources. Elapsed time includes encode/map/decode and is not isolated GPU execution. No presentation-FPS inference.'});
      if(validity.length)throw Error(`Invalid idle control: ${validity.join(', ')}`);
      busy=false;buttons();
    }finally{window.removeEventListener('blur',blur);Object.values(reducers).forEach(r=>r.destroy());busy=false;}
  };
  const run = async (conditions, { running = true } = {}) => {
    if (busy) throw Error('Running batch already active'); busy=true;
    const name=`${tag}-${running?'running':'stopped'}${batch++}`;
    try {
      layout.setSettings({autoStopAtAlphaMin:false}); h.behavior.layout.pauseOnInteraction(false);
      for (const [index,condition] of conditions.entries()) {
        status.textContent=`${name}: ${index+1}/${conditions.length} ${condition}, restoring cooled checkpoint`;
        await restore();
        const reducer=createReducer(condition);
        s._gpuReducer=reducer; s._gpuReducerDevice=gpu;
        h.labels({mode:'auto'}); await wait(3500); await s._inFlight; await s.observer._inFlight; await gpu.queue.onSubmittedWorkDone();
        if(s._gpuReducer!==reducer||s._gpuReducerFailed)throw Error('Reducer replaced during warmup');
        const validity=[], extent=[innerWidth,innerHeight,w.innerWidth,w.innerHeight,w.devicePixelRatio];
        const blur=()=>validity.push('blur'),resize=()=>validity.push('resize'),visibility=()=>{if(document.hidden)validity.push('hidden');};
        window.addEventListener('blur',blur);window.addEventListener('resize',resize);document.addEventListener('visibilitychange',visibility);
        if(document.hidden||!document.hasFocus())validity.push('initial-unfocused');
        if (running) { delegate.alpha=1;h.startLayout(); }
        // startLayout resets annealing counters, but preserves GPU positions.
        const beforeEpoch=delegate.getCompletedEpochs(),beforeAlpha=delegate.alpha,p=probe(w,h,{detailed:false});
        const start=w.performance.now(),base=meta.basePose;
        const canvas=h.layers.canvas,rect=canvas.getBoundingClientRect();let phase='';
        try {
          await new Promise(resolve=>{
            const step=()=>{
              const elapsed=w.performance.now()-start;
              const next=elapsed<12000?(Math.floor(elapsed/3000)%2?'zoom-out':'zoom-in'):'rotate';
              if(next!==phase){phase=next;p.phase(phase);status.textContent=`${name}: ${index+1}/${conditions.length} ${condition}, ${phase}`;}
              if(elapsed<12000){
                const levels=[1,.25,1,.125,1],leg=Math.floor(elapsed/3000),t=(elapsed-leg*3000)/3000;
                const distance=base.distance*levels[leg]*Math.pow(levels[leg+1]/levels[leg],t);
                canvas.dispatchEvent(new w.WheelEvent('wheel',{deltaY:Math.log(distance/h.cameraPose().distance)*1000,
                  clientX:rect.x+rect.width/2,clientY:rect.y+rect.height/2,bubbles:true,cancelable:true}));
              }else{
                const angle=.6*Math.sin(Math.PI*Math.min(1,(elapsed-12000)/4000)),q=base.rotation,y=Math.sin(angle/2),c=Math.cos(angle/2);
                h.setCameraPose({distance:base.distance,rotation:[c*q[0]+y*q[2],c*q[1]+y*q[3],c*q[2]-y*q[0],c*q[3]-y*q[1]]},{source:'ui'});
              }
              if(elapsed<16000)w.requestAnimationFrame(step);else resolve();
            };step();
          });
          p.phase('recovery');await wait(6000);
        }finally{
          window.removeEventListener('blur',blur);window.removeEventListener('resize',resize);document.removeEventListener('visibilitychange',visibility);
        }
        const endEpoch=delegate.getCompletedEpochs(),endAlpha=delegate.alpha;
        h.stopLayout('index-depth-trial-complete');
        const data=await p.finish();
        await s._inFlight;await s.observer._inFlight;await gpu.queue.onSubmittedWorkDone();
        if(running&&endEpoch<=beforeEpoch)validity.push('layout-did-not-advance');
        if(!running&&endEpoch!==beforeEpoch)validity.push('layout-advanced');
        if(s._gpuReducer!==reducer||s._gpuReducerFailed)validity.push('reducer-replaced');
        if(data.errors.length||data.pendingAsync||data.maps.some(x=>x.error))validity.push('runtime-error');
        if(JSON.stringify(extent)!==JSON.stringify([innerWidth,innerHeight,w.innerWidth,w.innerHeight,w.devicePixelRatio]))validity.push('extent-changed');
        Object.assign(data,{condition,index,running,beforeEpoch,beforeAlpha,endEpoch,endAlpha,source:meta.source,validity,endPose:h.cameraPose()});
        await post(`${name}-${String(index).padStart(2,'0')}-${condition}`,data);
        if(validity.length)throw Error(`Invalid running trial: ${validity.join(', ')}`);
      }
      await post(`${name}-done`,{conditions,running,settledEpoch:meta.settledEpoch});
      await restore();layout.setSettings(settings);busy=false;buttons();
    }catch(error){h.stopLayout('index-depth-failed');h.labels({mode:'off'});busy=false;status.textContent=`FAILED ${name}: ${error.stack}`;
      await post(`${name}-error`,{error:String(error.stack),conditions});throw error;}
  };
  const show = async condition => {
    if(busy)throw Error('Wait for active comparison');await restore();
    s._gpuReducer=createReducer(condition);
    s._gpuReducerDevice=gpu;h.labels({mode:'auto'});status.textContent=`Inspecting ${condition} on original cooled graph`;buttons(false);
  };
  const buttons=(reset=true)=>{
    if(reset)status.textContent='READY: running-layout comparison; cooled checkpoint retained. ';
    for(const [title,action] of [
      ['Running 256/512 screen',()=>run(['baseline','index256','index512','index512','baseline','index256','index256','index512','baseline'])],
      ['Stopped shared five pairs',()=>run(['baseline','shared','shared','baseline','baseline','shared','shared','baseline','baseline','shared'],{running:false})],
      ['Running shared five pairs',()=>run(['baseline','shared','shared','baseline','baseline','shared','shared','baseline','baseline','shared'])],
      ['Isolate shared candidate cost',idle],
      ['Inspect shared',()=>show('shared')],
      ['Inspect baseline',()=>show('baseline')],['Inspect 256',()=>show('index256')],['Inspect 512',()=>show('index512')],
    ]){const b=document.createElement('button');b.textContent=title;b.onclick=()=>action().catch(()=>{});status.append(b);}
  };
  e.runningControls={run,restore,show,idle,dispose:()=>saved.forEach(x=>x.copy.destroy())};buttons();
}
