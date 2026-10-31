// Diagnostic-only API allocation estimates and inclusive CPU scopes. These are
// requested bytes, never claimed to be actual driver VRAM or CPU utilization.
export function experimentProfile() {
  const restores = [], resources = new WeakMap(), scopes = {}, unknownTextureFormats = new Set();
  let active = false, gpuMemorySupported = false, live = 0, highWater = 0, allocated = 0, allocations = 0;
  const wrap = (object, name, make) => {
    if (typeof object?.[name] !== 'function') return;
    const original = object[name]; object[name] = make(original);
    restores.push(() => { object[name] = original; });
  };
  const bytesPerTexel = { rgba16float: 8, r16float: 2, rgba8unorm: 4, bgra8unorm: 4, depth24plus: 4, depth32float: 4, r32float: 4, r32uint: 4, r8unorm: 1, rgba32float: 16 };
  for (const name of ['createBuffer', 'createTexture']) wrap(globalThis.GPUDevice?.prototype, name, original => function (d) {
    const result = original.call(this, d);
    const size = d.size; const width = size?.width ?? size?.[0] ?? 1, height = size?.height ?? size?.[1] ?? 1, depth = size?.depthOrArrayLayers ?? size?.[2] ?? 1;
    if (name === 'createTexture' && bytesPerTexel[d.format] == null) unknownTextureFormats.add(d.format);
    const bytes = name === 'createBuffer' ? size : width * height * depth * (d.sampleCount ?? 1) * (bytesPerTexel[d.format] ?? 0);
    resources.set(result, bytes); live += bytes; allocated += bytes; allocations++; highWater = Math.max(highWater, live); return result;
  });
  for (const type of [globalThis.GPUBuffer, globalThis.GPUTexture]) wrap(type?.prototype, 'destroy', original => function (...args) {
    live -= resources.get(this) ?? 0; resources.delete(this); return original.apply(this, args);
  });
  const scope = (object, name, label) => wrap(object, name, original => function (...args) {
    if (!active) return original.apply(this, args);
    const begin = performance.now(); try { return original.apply(this, args); }
    finally { const s = scopes[label] ??= { calls: 0, totalMs: 0, maxMs: 0 }; const ms = performance.now() - begin; s.calls++; s.totalMs += ms; s.maxMs = Math.max(s.maxMs, ms); }
  });
  return {
    attach(h) {
      gpuMemorySupported = Boolean(h.renderer.device.device);
      for (const name of ['tick', 'geometryCallback', 'renderCallback', 'attributeCallback']) scope(h.scheduler, name, `scheduler.${name}`);
      scope(h.renderer, 'render', 'renderer.render');
      scope(h.renderer.graphLayer, 'render', 'graph.render');
      scope(h._densityLayer, 'render', 'density.render');
      scope(h.visuals, 'applyMappers', 'visuals.applyMappers');
      scope(h.behavior?.labels, 'tick', 'labels.tick');
    },
    start() { active = true; }, stop() { active = false; },
    finish() { restores.reverse().forEach(fn => fn()); return { scopes, requestedGpuBytes: { supported: gpuMemorySupported, live, highWater, allocated, allocations, unknownTextureFormats: [...unknownTextureFormats] }, note: 'Inclusive synchronous call times may overlap and include driver waits. Texture bytes approximate base-level storage; no driver VRAM measurement. GPU allocation tracking requires WebGPU.' }; },
  };
}
