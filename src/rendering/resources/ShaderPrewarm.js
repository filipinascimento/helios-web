// Explicit, bounded preparation. No automatic compiler work or per-frame queue.
export function normalizeEdgeGeometries(value) {
  if (!Array.isArray(value) || value.length > 2 || value.some((x) => x !== 'line' && x !== 'quad')) {
    throw new TypeError('edgeGeometries must be an array of at most two values: line and quad.');
  }
  return [...new Set(value)].sort();
}

export function prewarmShaderJob(owner, geometries, configurationKey, compile) {
  const key = `${configurationKey}|${geometries.join(',')}`;
  const previous = owner._shaderPrewarmJob;
  if (previous) {
    if (previous.key === key) return previous.promise;
    return Promise.reject(new Error('A different shader prewarm is already running. Await it before requesting another configuration.'));
  }
  const job = { key, promise: null };
  job.promise = Promise.resolve().then(async () => {
    for (const geometry of geometries) await compile(geometry);
  }).finally(() => { if (owner._shaderPrewarmJob === job) owner._shaderPrewarmJob = null; });
  owner._shaderPrewarmJob = job;
  return job.promise;
}
