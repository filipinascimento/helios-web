import { createProgram } from '../engine/WebGL2Device.js';

const vertex = `#version 300 es
layout(location=0) in vec4 vertex;
layout(location=1) in vec3 color;
uniform mat4 projection, view, model;
uniform float scale, height;
uniform bool pointer, highlight;
out vec3 tint;
void main() {
  vec4 world = pointer ? vec4(vertex.xyz, 1.) : model * vec4(vertex.xyz * scale, 1.);
  gl_Position = projection * view * world;
  float diameter = height * projection[1][1] * vertex.w * scale / max(gl_Position.w, 0.001);
  gl_PointSize = max(3., diameter) * (highlight ? 1.35 : 1.);
  tint = highlight ? vec3(1., .72, .08) : color;
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 tint;
uniform bool points, highlight, pointer;
out vec4 frag;
void main() {
  if (points) {
    vec2 p = gl_PointCoord * 2. - 1.;
    float r = dot(p, p);
    if (r > 1.) discard;
    vec3 normal = vec3(p, sqrt(1. - r));
    float light = max(0., dot(normal, vec3(-.4, -.5, .77)));
    vec3 surface = tint * (.48 + .52 * light) + .26 * pow(light, 16.);
    frag = vec4(highlight && r > .57 ? vec3(1.) : surface, 1.);
  } else if (pointer) {
    frag = vec4(.25, .95, 1., .9);
  } else {
    frag = highlight ? vec4(tint, 1.) : vec4(mix(tint, vec3(.72), .55), .42);
  }
}`;

// One static vertex stream, indexed lines, and a small dynamic buffer for
// controller rays. The XR compositor owns the framebuffer and eye viewports.
export function createRenderer(gl, layer, graph, mode) {
  const program = createProgram(gl, vertex, fragment);
  gl.useProgram(program);
  const uniform = {};
  for (const name of ['projection', 'view', 'model', 'scale', 'height', 'pointer', 'highlight', 'points']) {
    uniform[name] = gl.getUniformLocation(program, name);
  }
  const buffer = (target, data) => {
    const result = gl.createBuffer();
    gl.bindBuffer(target, result);
    if (data) gl.bufferData(target, data, gl.STATIC_DRAW);
    return result;
  };
  const scene = gl.createVertexArray();
  gl.bindVertexArray(scene);
  buffer(gl.ARRAY_BUFFER, graph.vertices);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  buffer(gl.ARRAY_BUFFER, graph.rgb);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, true, 0, 0);
  const edges = buffer(gl.ELEMENT_ARRAY_BUFFER, graph.indices);
  const highlights = buffer(gl.ELEMENT_ARRAY_BUFFER);
  let selectionVersion = -1;
  function uploadSelection() {
    // A selection carried in from the workspace can contain thousands of
    // elements. Batch it in two draws and only upload again on a change.
    const { edge, node } = graph.selected;
    const data = new Uint32Array(edge.size * 2 + node.size);
    let offset = 0;
    for (const i of edge) {
      data[offset++] = graph.indices[2 * i];
      data[offset++] = graph.indices[2 * i + 1];
    }
    for (const i of node) data[offset++] = i;
    gl.bindVertexArray(scene);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, highlights);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    selectionVersion = graph.selectionVersion;
  }

  const pointers = gl.createVertexArray();
  gl.bindVertexArray(pointers);
  const lines = buffer(gl.ARRAY_BUFFER);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  if (mode === 'immersive-ar') gl.clearColor(0, 0, 0, 0);
  else gl.clearColor(0.025, 0.04, 0.08, 1);

  return (views, { model, scale, rays }) => {
    if (selectionVersion !== graph.selectionVersion) uploadSelection();
    const { edge, node } = graph.selected;
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(uniform.model, false, model);
    gl.uniform1f(uniform.scale, scale);
    if (rays.length) {
      const data = new Float32Array(rays.length * 6);
      rays.forEach(({ origin, direction, hit }, i) => {
        data.set(origin, 6 * i);
        for (let k = 0; k < 3; k++) data[6 * i + 3 + k] = origin[k] + direction[k] * (hit?.distance ?? 8);
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, lines);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    }
    for (const eye of views) {
      const { x, y, width, height } = layer.getViewport(eye);
      gl.viewport(x, y, width, height);
      gl.uniform1f(uniform.height, height);
      gl.uniformMatrix4fv(uniform.projection, false, eye.projectionMatrix);
      gl.uniformMatrix4fv(uniform.view, false, eye.transform.inverse.matrix);
      gl.bindVertexArray(scene);
      gl.uniform1i(uniform.pointer, 0);
      gl.uniform1i(uniform.highlight, 0);
      gl.uniform1i(uniform.points, 0);
      gl.depthMask(false);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, edges);
      gl.drawElements(gl.LINES, graph.indices.length, gl.UNSIGNED_INT, 0);
      gl.uniform1i(uniform.highlight, 1);
      for (const { hit } of rays) {
        if (hit?.kind === 'edge') gl.drawElements(gl.LINES, 2, gl.UNSIGNED_INT, hit.index * 8);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, highlights);
      if (edge.size) gl.drawElements(gl.LINES, 2 * edge.size, gl.UNSIGNED_INT, 0);
      gl.depthMask(true);
      gl.uniform1i(uniform.points, 1);
      gl.uniform1i(uniform.highlight, 0);
      gl.drawArrays(gl.POINTS, 0, graph.node.length);
      gl.uniform1i(uniform.highlight, 1);
      if (node.size) gl.drawElements(gl.POINTS, node.size, gl.UNSIGNED_INT, edge.size * 8);
      for (const { hit } of rays) {
        if (hit?.kind === 'node') gl.drawArrays(gl.POINTS, hit.index, 1);
      }
      if (rays.length) {
        gl.bindVertexArray(pointers);
        gl.uniform1i(uniform.pointer, 1);
        gl.uniform1i(uniform.points, 0);
        gl.drawArrays(gl.LINES, 0, rays.length * 2);
      }
    }
  };
}
