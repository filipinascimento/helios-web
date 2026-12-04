// Research-only reuse of the already rendered picking ID target. This variant
// intentionally refuses structural/style edits until a sharing freshness
// contract is implemented. It must never become an automatic fallback.
export function createSharedIndexReducer(Base, { shaders, getTarget }) {
  const imageSource = shaders.INDEX_DEPTH_REDUCTION_SHADER
    .replace('@group(0) @binding(10) var depthImage : texture_depth_2d;', '')
    .replace('let extent = textureDimensions(indexImage);', 'let extent = params.flags.zw;')
    .replace('let pixel = vec2<i32>(gid.xy);', `let imageExtent = textureDimensions(indexImage);
      let pixel = vec2<i32>(min((vec2<f32>(gid.xy) + vec2<f32>(0.5)) * vec2<f32>(imageExtent) / vec2<f32>(extent), vec2<f32>(imageExtent - vec2<u32>(1u))));`)
    .replace('let depth = textureLoad(depthImage, pixel, 0);', '')
    .replace('if (encoded == 0u || depth != depth)', 'if (encoded == 0u)');
  if (imageSource.includes('depthImage') || !imageSource.includes('params.flags.zw')) throw Error('Shared-index shader template changed');
  return class SharedIndexLabelReducer extends Base {
    constructor(device, options = {}) {
      super(device, options);
      this.imageWidth = options.imageWidth ?? 256;
      this.sharedPipelines = null; this.sharedPromise = null; this.sharedSignature = null; this.sharedMetrics = {};
    }
    _getShaderSources() { return shaders.INDEX_DEPTH_PRIORITY_SHADERS; }
    _getBackendMetrics() { return this.sharedMetrics; }
    async _ensurePipelines() {
      await super._ensurePipelines();
      if (this.sharedPipelines) return this._pipelines;
      if (this.sharedPromise) return this.sharedPromise;
      const layout = this.device.createBindGroupLayout({ entries: [
        ...Array.from({length:9},(_,binding)=>({binding,visibility:GPUShaderStage.COMPUTE,
          buffer:{type:binding===0?'uniform':binding===8?'storage':'read-only-storage'}})),
        {binding:9,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:'uint'}},
      ] });
      const module=this.device.createShaderModule({code:imageSource,label:'labels:shared-index:reduce'});
      const pipelineLayout=this.device.createPipelineLayout({bindGroupLayouts:[layout]});
      this.sharedPromise=Promise.all(['imageScore','imageId'].map(entryPoint=>this.device.createComputePipelineAsync({
        layout:pipelineLayout,compute:{module,entryPoint},label:`labels:shared-index:${entryPoint}`,
      }))).then(([score,id])=>{
        if(this._destroyed)throw Error('Shared-index reducer disposed during compile');
        this.sharedPipelines={layout,score,id};return this._pipelines;
      }).finally(()=>{this.sharedPromise=null;});
      return this.sharedPromise;
    }
    _writeParams(buffer, resources, plan, options, request, dispatch) {
      super._writeParams(buffer, resources, plan, options, request, dispatch);
      const words = new Uint32Array(buffer);
      words[46] = this.imageWidth;
      words[47] = Math.max(1, Math.round(this.imageWidth * plan.viewport.height / plan.viewport.width));
    }
    _encodeReduction(encoder,context) {
      const {resources,options,plan,dispatch,buffers,inputBuffers,scoreBindGroup,emitBindGroup}=context;
      const supplied=getTarget(),target=supplied?.target;
      if(supplied?.nodeAttribute!=='$index'||!target?.texture||target.texture.format!=='r32uint'
        ||!(target.texture.usage&GPUTextureUsage.TEXTURE_BINDING))throw Error('Compatible existing integer picking target required');
      const signature=JSON.stringify([resources.backendGeneration,resources.nodeCapacity,resources.activeIds?.topologyVersion,
        resources.activeIds?.version,resources.states?.version,resources.styleRevision,resources.sizes?.version,resources.outlines?.version,resources.camera.mode]);
      if(this.sharedSignature!==null&&signature!==this.sharedSignature)throw Error('Shared-index experiment requires stable topology/filter/style; freshness integration is not implemented');
      this.sharedSignature=signature;
      const bindings=this.device.createBindGroup({layout:this.sharedPipelines.layout,entries:[
        ...[...inputBuffers,buffers.slots].map((buffer,binding)=>({binding,resource:{buffer}})),
        {binding:9,resource:target.texture.createView()},
      ]});
      const height=Math.max(1,Math.round(this.imageWidth*plan.viewport.height/plan.viewport.width));
      const run=(label,pipeline,group,x,y=1)=>{const p=encoder.beginComputePass({label});p.setPipeline(pipeline);p.setBindGroup(0,group);p.dispatchWorkgroups(x,y);p.end();};
      const priority=(options.statePriority===true&&!!resources.states?.resource)||(options.statePriority!==true&&inputBuffers[6]!==buffers.dummy);
      run('labels:shared-index:score',this.sharedPipelines.score,bindings,Math.ceil(this.imageWidth/8),Math.ceil(height/8));
      if(priority)run('labels:shared-index:priority-score',this._pipelines.score,scoreBindGroup,dispatch.x,dispatch.y);
      run('labels:shared-index:id',this.sharedPipelines.id,bindings,Math.ceil(this.imageWidth/8),Math.ceil(height/8));
      if(priority)run('labels:shared-index:priority-id',this._pipelines.id,scoreBindGroup,dispatch.x,dispatch.y);
      run('labels:shared-index:emit',this._pipelines.emit,emitBindGroup,Math.ceil(plan.totalSlots/64));
      this.sharedMetrics={backend:'webgpu-shared-index',visibilitySource:'existing-picking-depth-test',
        sourceWidth:target.width,sourceHeight:target.height,imageWidth:this.imageWidth,imageHeight:height,
        extraRasterPasses:0,fullImageReadbackBytes:0,priorityScanPasses:priority?2:0,
        trackerRenderCount:supplied.renderCount,policy:'latest available index hints, current-camera world-center projection; stable scene structure only'};
    }
    destroy(){this.sharedPipelines=null;super.destroy();}
  };
}
