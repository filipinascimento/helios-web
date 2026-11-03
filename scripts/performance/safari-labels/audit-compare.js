import { probe } from './probe.js';

export async function install(candidateUrl, { control=false }={}) {
  const outer=window.top.document,w=outer.querySelector('iframe').contentWindow,h=w.__helios;
  if(h.scheduler.layoutEnabled)throw Error('Wait for layout cooling');
  const s=h.behavior.labels._system;
  const {LabelSystem}=await import(candidateUrl);
  const after=control?s._resolveConflictForcedReplacementKeys:LabelSystem.prototype._resolveConflictForcedReplacementKeys;
  const button=outer.createElement('button');button.textContent=control?'Run identical-audit control':'Run audit optimization comparison';
  button.onclick=()=>{button.disabled=true;run(outer,w,h,s,after,candidateUrl,control);};
  outer.querySelector('#status').append(button);
}

async function run(outer,w,h,s,after,candidateUrl,control){
  const status=outer.querySelector('#status'),tag=`audit-${control?'control':'compare'}-${Date.now()}`;
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const post=async(name,data)=>{const response=await fetch(`/__cost_report/${name}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});if(!response.ok)throw Error(await response.text());};
  const before=s._resolveConflictForcedReplacementKeys,own=Object.getOwnPropertyDescriptor(s,'_resolveConflictForcedReplacementKeys');
  const pose=structuredClone(h.cameraPose()),mode=h.labels().mode,gpu=h.renderer.device.device;
  const delegate=h.layout().positionDelegate,epoch=delegate.getCompletedEpochs();let activeProbe=null;
  const conditions=control?['before','after','after','before']:['before','after','after','before','before','after','after','before','before','after'];
  const rotate=angle=>{const q=pose.rotation,a=Math.sin(angle/2),b=Math.cos(angle/2);return[b*q[0]+a*q[2],b*q[1]+a*q[3],b*q[2]-a*q[0],b*q[3]-a*q[1]];};
  try{
    const profile=await(await fetch('/__label_profile_config')).json();
    await post(`${tag}-meta`,{source:profile.source,candidateUrl,control,pose,epoch,alpha:delegate.alpha,nodes:h.network.nodeCount,
      userAgent:w.navigator.userAgent,conditions,scope:'Only _resolveConflictForcedReplacementKeys switches; frozen graph/rendering and all other label code remain unchanged.'});
    for(let index=0;index<conditions.length;index++){
      const condition=conditions[index];status.textContent=`${tag}: ${index+1}/${conditions.length} ${condition} — reset`;
      h.labels({mode:'off'});await s._inFlight;await s.observer._inFlight;await gpu.queue.onSubmittedWorkDone();s._readyTarget=null;
      s._resolveConflictForcedReplacementKeys=condition==='before'?before:after;
      h.setCameraPose(pose,{source:'ui'});h.scheduler.requestRender();await wait(1500);
      h.labels({mode:'auto'});await wait(3000);await s._inFlight;await s.observer._inFlight;await gpu.queue.onSubmittedWorkDone();
      const fn=s._resolveConflictForcedReplacementKeys,auditCpu=[];let phase='initial';
      s._resolveConflictForcedReplacementKeys=function(...args){const at=w.performance.now();try{return fn.apply(this,args);}finally{auditCpu.push({phase,ms:w.performance.now()-at});}};
      const p=activeProbe=probe(w,h),began=w.performance.now(),canvas=h.layers.canvas,rect=canvas.getBoundingClientRect();
      await new Promise(resolve=>{const step=()=>{const elapsed=w.performance.now()-began;
        const next=elapsed<12000?(Math.floor(elapsed/3000)%2?'zoom-out':'zoom-in'):elapsed<16000?'rotate':'recovery';
        if(next!==phase){phase=next;p.phase(phase);status.textContent=`${tag}: ${index+1}/${conditions.length} ${condition} — ${phase}`;}
        if(elapsed<12000){const scale=[1,.25,1,.125,1],leg=Math.floor(elapsed/3000),t=(elapsed%3000)/3000;
          const distance=pose.distance*scale[leg]*Math.pow(scale[leg+1]/scale[leg],t);
          canvas.dispatchEvent(new w.WheelEvent('wheel',{deltaY:Math.log(distance/h.cameraPose().distance)*1000,clientX:rect.x+rect.width/2,clientY:rect.y+rect.height/2,bubbles:true,cancelable:true}));
        }else if(elapsed<16000)h.setCameraPose({distance:pose.distance,rotation:rotate(.6*Math.sin(Math.PI*(elapsed-12000)/4000))},{source:'ui'});
        else h.setCameraPose(pose,{source:'ui'});
        if(elapsed<22000)w.requestAnimationFrame(step);else resolve();
      };step();});
      const data=await p.finish();activeProbe=null;s._resolveConflictForcedReplacementKeys=fn;
      await gpu.queue.onSubmittedWorkDone();
      Object.assign(data,{index,condition,auditCpu,epoch,endEpoch:delegate.getCompletedEpochs(),alpha:delegate.alpha,endPose:h.cameraPose()});
      if(data.errors.length||data.pendingAsync||data.endEpoch!==epoch||h.scheduler.layoutEnabled)throw Error('Invalid audit comparison');
      await post(`${tag}-${String(index).padStart(2,'0')}-${condition}`,data);
    }
    await post(`${tag}-done`,{conditions,epoch,alpha:delegate.alpha});status.textContent=`DONE ${tag}: ${conditions.length} comparisons`;
  }catch(error){status.textContent=`FAILED ${tag}: ${error.stack}`;await post(`${tag}-error`,{error:String(error.stack)});}
  finally{if(activeProbe)await activeProbe.finish();if(own)Object.defineProperty(s,'_resolveConflictForcedReplacementKeys',own);else delete s._resolveConflictForcedReplacementKeys;
    h.setCameraPose(pose,{source:'ui'});h.labels({mode});}
}
