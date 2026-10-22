import { test, expect } from '@playwright/test';

test('WebGL retained attribute textures match full uploads and restore unpack state', async ({ page }) => {
  await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=32');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const result = await page.evaluate(async () => {
    await window.__helios.destroy();
    const { GraphLayerWebGL } = await import('/src/rendering/engine/GraphLayerWebGL.js');
    const canvas = document.createElement('canvas');canvas.width = 4;canvas.height = 4;
    const gl = canvas.getContext('webgl2', { antialias: false });
    if (!gl) throw new Error('WebGL2 unavailable');
    const layer = new GraphLayerWebGL();layer.gl = gl;
    // A small controlled tile size exercises real multi-row GL uploads/readback.
    layer.getTextureLayout = (count) => ({ width: Math.min(4, Math.max(1, count)), height: Math.ceil(Math.max(1, count) / Math.min(4, Math.max(1, count))) });
    const compile = (type, source) => {
      const shader = gl.createShader(type);gl.shaderSource(shader, source);gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    };
    const programs = [false, true].map((integer) => {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, `#version 300 es
        void main() { vec2 xy = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(xy * 2.0 - 1.0, 0.0, 1.0); }`));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, `#version 300 es
        precision highp float; precision highp int;
        uniform highp ${integer ? 'usampler2D' : 'sampler2D'} values;
        out vec4 color;
        void main() { ${integer
          ? 'uint x = texelFetch(values, ivec2(gl_FragCoord.xy), 0).r; color = vec4(uvec4(x, x >> 8u, x >> 16u, x >> 24u) & uvec4(255u)) / 255.0;'
          : 'color = texelFetch(values, ivec2(gl_FragCoord.xy), 0);'} }`));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    });
    const texture = () => {
      const t = gl.createTexture();gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return t;
    };
    const target = texture();const reference = texture();const checks = [];
    const draw = (t, integer, width, height) => {
      gl.viewport(0, 0, width, height);gl.useProgram(programs[Number(integer)]);
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(gl.getUniformLocation(programs[Number(integer)], 'values'), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const pixels = new Uint8Array(width * height * 4);gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return Array.from(pixels);
    };
    const parameters = [gl.UNPACK_ALIGNMENT, gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS, gl.UNPACK_FLIP_Y_WEBGL];
    let version = 0;
    for (const integer of [false, true]) for (const flip of [false, true]) for (const [count, supplied] of [[5, 5], [7, 6], [9, 3], [3, 3]]) {
      const components = integer ? 1 : 4;
      const data = integer ? new Uint32Array(supplied) : new Float32Array(supplied * 4);
      for (let i = 0; i < data.length; i++) data[i] = integer ? (0xabcdef01 + i) >>> 0 : (i % 17) / 16;
      const { width, height } = layer.getTextureLayout(count);
      const packed = new data.constructor(width * height * components);packed.set(data);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
      gl.bindTexture(gl.TEXTURE_2D, reference);
      gl.texImage2D(gl.TEXTURE_2D, 0, integer ? gl.R32UI : gl.RGBA32F, width, height, 0,
        integer ? gl.RED_INTEGER : gl.RGBA, integer ? gl.UNSIGNED_INT : gl.FLOAT, packed);
      const expected = draw(reference, integer, width, height);
      const referenceError = gl.getError();
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 8);gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 9);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 1);gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 2);
      const before = parameters.map((p) => gl.getParameter(p));
      layer[integer ? 'uploadUintTexture' : 'uploadFloatTexture']('oracle', target, data, components, count, ++version);
      const after = parameters.map((p) => gl.getParameter(p));
      const actual = draw(target, integer, width, height);
      checks.push({ integer, flip, count, supplied, same: actual.every((v, i) => v === expected[i]),
        restored: JSON.stringify(before) === JSON.stringify(after), error: gl.getError(), referenceError });
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return checks;
  });
  expect(result).toHaveLength(16);
  for (const row of result) {
    expect(row, JSON.stringify(row)).toMatchObject({ same: true, restored: true, error: 0, referenceError: 0 });
  }
});
