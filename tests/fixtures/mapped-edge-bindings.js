// Exercise the production upload, bind-group and draw paths on a real GPU.
// The tiny input keeps this a resource-layout test, independent of layout timing.
export async function drawFullyMappedEdges(layer, routing = 'off', loops = false) {
  const helios = window.__helios;
  helios.nodeMapper.channel('shape').from('$index').categorical([0, 1], ['star', 'square']).done();
  helios._applyMappersSafely();
  layer.prepareNodeRenderStyle(helios.network);
  const device = layer.device.device;
  const limit = device.limits.maxStorageBufferBindingSize;
  const floats = (...values) => new Float32Array(values);
  const ids = (...values) => new Uint32Array(values);
  const nodes = {
    indices: ids(1, 0), positions: floats(-40, 0, 0, 40, 0, 0),
    sizes: floats(8, 12), colors: floats(1, 0, 0, 1, 0, 0, 1, 1),
    outlineWidths: floats(1, 2), outlineColors: floats(0, 1, 0, 1, 1, 1, 1, 1),
    states: ids(2, 4), count: 2,
  };
  const edges = {
    indices: ids(0), endpoints: loops ? ids(0, 0, 0x3f800000, 0) : routing === 'off' ? ids(0, 1) : ids(0, 1, 0x3f800000, 0), widths: floats(2, 3), opacities: floats(.8, 1),
    colors: nodes.colors, endpointSizes: nodes.sizes, states: ids(0x30000002), count: 1,
  };
  const channels = ['color', 'width', 'opacity', 'endpointSize'];
  const sources = {
    color: { view: nodes.colors, dimension: 4 }, width: { view: nodes.sizes },
    opacity: { view: floats(.7, 1) }, endpointSize: { view: nodes.sizes },
  };
  const node = {
    ...layer.resolveNodeVariant({}, true), colorBuffer: true, sizeBuffer: true,
    stateBuffer: true, outlineColorBuffer: true, outlineWidthBuffer: true, positionInterpolation: true,
  };
  const texture = (format) => device.createTexture({
    size: [64, 64], format, usage: GPUTextureUsage.RENDER_ATTACHMENT,
  });
  device.pushErrorScope('validation');
  const color = texture(layer.device.format);
  const depth = texture(layer.device.depthFormat);
  const counts = [];
  const oldLaneBase = layer.edgeLaneBase;
  const oldHead = layer.edgeArrowHead;
  const oldScale = layer.edgeArrowScale;
  try {
    layer.edgeLaneBase = loops || routing !== 'off' ? 1 : 0;
    layer.edgeArrowHead = 'bar';
    layer.edgeArrowScale = 2;
    layer.updateGlobalsGpu(device, {});
    layer.setPositionInterpolationState({ enabled: true, sourceView: floats(-45, 0, 0, 45, 0, 0), sourceCount: 2 });
    layer.updateNodeBuffersGpuIndirect(nodes, device, limit, node, {}, sources);
    const count = (info) => info.specs.filter((s) => s.type === 'read-only-storage' && (s.visibility & GPUShaderStage.VERTEX)).length;
    // Count group 0 and the separately bound style buffer in group 1.
    const nodeCount = count(layer.resolveNodeBindings(true, node)) + Number(layer.nodeRenderStyle.buffer instanceof GPUBuffer);
    for (let mask = 0; mask < 16; mask++) {
      const mapped = {};
      channels.forEach((channel, i) => {
        mapped[channel] = { mode: 'buffer', source: mask & (1 << i) ? 'node' : 'edge' };
      });
      const edge = { ...layer.resolveEdgeVariant({ edge: mapped }, { is2D: true }),
        loopMode: loops ? 'ranked' : '', routing: routing === 'clockwise' ? 'clockwise-lanes' : routing, decoration: 'state-bits', trim: true, endpointSizeBuffer: true, edgeState: true, endpointState: true, positionInterpolation: true };
      layer.updateEdgeBuffersGpuIndirect(edges, device, limit, edge, true);
      const info = layer.resolveEdgeBindings(true, edge);
      counts.push(count(info));
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: color.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
        depthStencilAttachment: { view: depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 },
      });
      pass.setPipeline(layer.getNodePipeline(true, node));
      pass.setBindGroup(0, layer.nodeBindGroup);
      pass.setBindGroup(1, layer.nodeRenderStyle.group);
      pass.setVertexBuffer(0, layer.nodeQuadBufferGpu);
      pass.draw(4, 2);
      pass.setPipeline(layer.getEdgePipelinesForMode('alpha', device, true, edge, 1, null, 'quad').quad);
      pass.setBindGroup(0, layer.edgeBindGroup);
      pass.setVertexBuffer(0, layer.edgeQuadBufferGpu);
      pass.draw(8, 1);
      pass.end();
      device.queue.submit([encoder.finish()]);
    }
    await device.queue.onSubmittedWorkDone();
    return { nodeCount, counts, limit: Math.min(device.limits.maxStorageBuffersPerShaderStage, device.limits.maxStorageBuffersInVertexStage ?? Infinity) };
  } finally {
    layer.edgeLaneBase = oldLaneBase;
    layer.edgeArrowHead = oldHead;
    layer.edgeArrowScale = oldScale;
    color.destroy();
    depth.destroy();
    const error = await device.popErrorScope();
    if (error) throw Error(error.message);
  }
}

// Inspect the textures actually bound when the graph submits its quad draw.
export async function drawFullyMappedWebGLEdges(h, routing = 'off') {
  const { AttributeType } = await import('helios-network');
  const { network } = h;
  const gl = h.renderer.device.gl;
  h.edgeRouting(routing).edgeDecoration('state-bits').edgeArrowHead('bar').edgeArrowScale(2);
  const scalar = '_helios_visuals_size', rgba = '_helios_visuals_color';
  const nodeChannels = { color: rgba, width: scalar, opacity: scalar, endpointSize: scalar };
  const edgeAttributes = [
    ['_helios_visuals_edge_color', 8], ['_helios_visuals_edge_width', 2],
    ['_helios_visuals_edge_opacity', 2], ['_helios_visuals_edge_endpoints_size', 2],
  ];
  for (const [name, dimension] of edgeAttributes) {
    if (!network.hasEdgeAttribute(name)) network.defineEdgeAttribute(name, AttributeType.Float, dimension);
  }
  for (const [name, dimension] of [['_helios_visuals_outline_width', 1], ['_helios_visuals_outline_color', 4]]) {
    if (!network.hasNodeAttribute(name)) network.defineNodeAttribute(name, AttributeType.Float, dimension);
  }
  network.withBufferAccess(() => {
    for (const [name] of edgeAttributes) network.getEdgeAttributeBuffer(name).view.fill(1);
  });
  h.nodeMapper.channel('shape').from('$index').categorical([0, 1], ['star', 'square']).done();
  h._applyMappersSafely();
  const original = network.__heliosVisualConfig;
  const draw = gl.drawArraysInstanced;
  let samples;
  gl.drawArraysInstanced = function (...args) {
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    if (args[0] === gl.TRIANGLE_STRIP && gl.getUniformLocation(program, 'u_edgeEndpoints') !== null
      && gl.getUniformLocation(program, 'u_edgeEncoded') === null
      && gl.getUniformLocation(program, 'u_edgeTrackedUint') === null) {
      samples = new Set();
      const active = gl.getParameter(gl.ACTIVE_TEXTURE);
      for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
        const u = gl.getActiveUniform(program, i);
        if (![gl.SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D].includes(u.type)) continue;
        const unit = gl.getUniform(program, gl.getUniformLocation(program, u.name));
        gl.activeTexture(gl.TEXTURE0 + unit);
        if (!gl.getParameter(gl.TEXTURE_BINDING_2D)) throw Error(`Unbound sampler ${u.name} at unit ${unit}`);
        samples.add(u.name);
      }
      gl.activeTexture(active);
    }
    return draw.apply(this, args);
  };
  try {
    const results = [];
    const channels = Object.keys(nodeChannels);
    const edgeSamplers = ['u_edgeColors', 'u_edgeWidths', 'u_edgeOpacities', 'u_edgeEndpointSizes'];
    const nodeSamplers = ['u_nodeEdgeColors', 'u_nodeWidthSource', 'u_nodeOpacitySource', 'u_nodeEndpointSizeSource'];
    for (let mask = 0; mask < 16; mask++) {
      const edge = {};
      const required = [];
      channels.forEach((channel, index) => {
        const fromNode = Boolean(mask & (1 << index));
        edge[channel] = { mode: 'buffer', source: fromNode ? 'node' : 'edge', endpoints: 'both', nodeAttribute: nodeChannels[channel] };
        required.push(fromNode ? nodeSamplers[index] : edgeSamplers[index]);
      });
      network.__heliosVisualConfig = { node: { shape: original.node.shape }, edge };
      samples = null;
      await h.exportFigureBlob({ format: 'png', width: 96, height: 64, preset: 'custom', includeLabels: false, includeLegends: false });
      if (samples?.has('u_nodeRenderStyle')) throw Error('Edge draw unexpectedly requested node shapes');
      if (!samples) throw Error('No edge quad draw');
      for (const name of required) {
        if (!samples.has(name)) throw Error(`Source combination ${mask}: missing ${name}; active: ${[...samples]}`);
      }
      if (gl.getError() !== gl.NO_ERROR) throw Error(`GL error for source combination ${mask}`);
      results.push(samples.size);
    }
    return results;
  } finally {
    gl.drawArraysInstanced = draw;
    network.__heliosVisualConfig = original;
  }
}
