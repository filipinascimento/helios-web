// Resolve this when building the shader, so direction adds no per-edge branch.
export function selectedEndpointExpression(direction, source = 'endpointStatePair.x', target = 'endpointStatePair.y') {
  if (direction === 'outgoing') return source;
  if (direction === 'incoming') return target;
  return `(${source} | ${target})`;
}
