import { test, expect } from '@playwright/test';

// Supply only the device boundary. The real graph, Camera panel, WebGL2
// shaders, framebuffer reads and selection behavior all run in Chromium.
function virtualDevice(modes) {
  const identity = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const projection = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.04, 0]);
  const views = [0, 1].map(eye => ({ eye, projectionMatrix: projection, transform: { inverse: { matrix: identity() } } }));
  const source = { targetRaySpace: { matrix: identity(), inverse: { matrix: identity() } } };
  const frame = {
    getViewerPose: () => ({ transform: { matrix: identity() }, views }),
    getPose: space => ({ transform: space }),
    getJointPose: space => ({ transform: space }),
  };
  class Session extends EventTarget {
    inputSources = [source];
    requestReferenceSpace = async () => ({});
    updateRenderState({ baseLayer }) { this.gl = baseLayer.gl; this.target = baseLayer.framebuffer; }
    requestAnimationFrame(callback) { this.next = callback; return 1; }
    cancelAnimationFrame() { this.next = null; }
    async end() { this.dispatchEvent(new Event('end')); }
    hold(x, y, z) {
      const gripSpace = { matrix: identity() };
      gripSpace.matrix.set([x, y, z], 12);
      const inputSource = { gripSpace, targetRaySpace: { matrix: identity(), inverse: { matrix: identity() } } };
      this.inputSources.push(inputSource);
      const send = type => this.dispatchEvent(Object.assign(new Event(type), { inputSource, frame }));
      send('squeezestart');
      return {
        move: (x, y, z) => gripSpace.matrix.set([x, y, z], 12),
        release: () => send('squeezeend'),
      };
    }
    pointHand(x) {
      const hand = new Map();
      for (const [joint, z] of [
        ['wrist', -0.3], ['thumb-tip', -0.4], ['index-finger-tip', -0.4],
        ['index-finger-phalanx-proximal', -0.32], ['index-finger-phalanx-intermediate', -0.36],
      ]) {
        const matrix = identity();
        matrix.set([x, 0, z], 12);
        hand.set(joint, { matrix });
      }
      // The runtime pointer aims at the edge. The finger aims at a node.
      const inputSource = { hand, targetRaySpace: { matrix: identity(), inverse: { matrix: identity() } } };
      this.inputSources.push(inputSource);
      return () => {
        for (const type of ['selectstart', 'select', 'selectend']) {
          this.dispatchEvent(Object.assign(new Event(type), { inputSource, frame }));
        }
      };
    }
    tap(x, y = 0) {
      source.targetRaySpace.matrix[13] = y;
      source.targetRaySpace.inverse.matrix[13] = -y;
      source.targetRaySpace.matrix[12] = x;
      source.targetRaySpace.inverse.matrix[12] = -x;
      for (const type of ['selectstart', 'select', 'selectend']) {
        this.dispatchEvent(Object.assign(new Event(type), { inputSource: source, frame }));
      }
    }
    draw() {
      this.next(performance.now(), frame);
      const gl = this.gl;
      const pixels = new Uint8Array(600 * 300 * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
      gl.readPixels(0, 0, 600, 300, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const lit = [0, 0];
      for (let i = 0; i < pixels.length; i += 4) {
        if (Math.abs(pixels[i] - pixels[0]) > 10 || Math.abs(pixels[i + 1] - pixels[1]) > 10) lit[(i / 4) % 600 < 300 ? 0 : 1]++;
      }
      return { alpha: pixels[3], lit, error: gl.getError() };
    }
  }
  Object.defineProperty(navigator, 'xr', { value: modes && {
    isSessionSupported: async mode => modes.includes(mode),
    async requestSession(mode) {
      if (window.deny) throw new Error('Access denied');
      window.mode = mode;
      window.session = new Session();
      return window.session;
    },
  } });
  WebGL2RenderingContext.prototype.makeXRCompatible = async () => {};
  window.XRWebGLLayer = class {
    framebufferWidth = 600;
    framebufferHeight = 300;
    constructor(session, gl, { depth }) {
      this.gl = gl;
      this.framebuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      const color = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, color);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 600, 300);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
      if (depth) {
        const buffer = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, 600, 300);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, buffer);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    getViewport({ eye }) { return { x: eye * 300, y: 0, width: 300, height: 300 }; }
  };
}

async function camera(page, modes) {
  await page.addInitScript(virtualDevice, modes);
  await page.goto('/tests/fixtures/demo.html?interface=studio&renderer=webgl&layout=none&dataset=directed&nodes=2');
  await page.waitForFunction(() => window.__heliosUI);
  await page.evaluate(() => {
    window.original = window.__helios.renderer;
    window.__helios.setCameraPose({ zoom: window.original.camera.viewport.height / 160, pan2D: [0, 0] });
    window.__heliosUI.open('scene', { tab: 'camera' });
  });
  await expect(page.getByRole('group', { name: 'Camera' }).getByRole('button', { name: 'Fit network' })).toBeVisible();
}

test('without WebXR the ordinary Camera tab loads no XR renderer or controls', async ({ page }) => {
  await camera(page, null);
  await expect(page.getByRole('button', { name: /^Enter (VR|AR)$/ })).toHaveCount(0);
  expect(await page.evaluate(() => performance.getEntriesByType('resource').some(r => r.name.includes('/xr/')))).toBe(false);
});

test('a denied request leaves the supported mode available to retry', async ({ page }) => {
  await camera(page, ['immersive-ar']);
  await expect(page.getByRole('button', { name: 'Enter VR' })).toHaveCount(0);
  await page.evaluate(() => { window.deny = true; });
  const ar = page.getByRole('button', { name: 'Enter AR' });
  await ar.click();
  await expect(page.getByText('Access denied')).toBeVisible();
  await expect(ar).toBeEnabled();
});

test('stereo VR and transparent AR draw the graph, share selection and release the session', async ({ page }) => {
  await camera(page, ['immersive-vr', 'immersive-ar']);
  for (const mode of ['VR', 'AR']) {
    const button = page.getByRole('button', { name: 'Enter ' + mode });
    await button.click();
    await page.waitForFunction(() => window.session?.next || !window.__helios._xrController);
    expect(await page.locator('helios-setting-note[role=status]').innerText()).toContain('Point');
    const result = await page.evaluate(() => ({ mode: window.mode, ...window.session.draw() }));
    expect(result.mode).toBe('immersive-' + mode.toLowerCase());
    expect(result.alpha).toBe(mode === 'VR' ? 255 : 0);
    expect(result.error).toBe(0);
    for (const lit of result.lit) expect(lit).toBeGreaterThan(40);
    // Changing the live layer while presenting must resize the actual
    // geometry in both eyes. The desktop camera and canvas remain intact.
    const live = await page.evaluate(() => {
      const h = window.__helios;
      const scale = h.nodeSizeScale();
      const size = h.renderer.canvas.width;
      const layer = h.renderer.graphLayer;
      const render = layer.render;
      const passes = [];
      layer.render = function (context, frame, viewport) {
        passes.push([context.target.handle === window.session.target, frame.network === h._getRenderNetwork(), viewport.width]);
        return render.call(this, context, frame, viewport);
      };
      h.edgeTransparencyMode('weighted');
      h.nodeSizeScale(2 * scale);
      const bigger = window.session.draw();
      h.nodeSizeScale(scale);
      layer.render = render;
      return { bigger, passes, weighted: Boolean(layer.weightedFramebuffer), same: h.renderer.canvas.width === size };
    });
    expect(live.passes).toEqual([[true, true, 300], [true, true, 300]]);
    expect(live.same).toBe(true);
    expect(live.weighted).toBe(true);
    expect(live.bigger.lit[0]).toEqual(live.bigger.lit[1]);
    expect(live.bigger.lit[0]).toBeGreaterThan(result.lit[0] * 1.3);
    const count = mode === 'VR' ? 1 : 0;
    await page.evaluate(() => window.session.tap(-1.125));
    await page.waitForFunction(n => window.__helios.behavior.selection.state.selectedNodes.size === n, count, { timeout: 3000 });
    await page.evaluate(() => window.session.tap(0));
    await page.waitForFunction(n => window.__helios.behavior.selection.state.selectedEdges.size === n, count, { timeout: 3000 });
    const selected = await page.evaluate(async () => {
      const h = window.__helios;
      window.session.draw();
      await window.session.end();
      const { selectedNodes, selectedEdges } = h.behavior.selection.state;
      return [h.renderer === window.original, h.mode(), [...selectedNodes], selectedEdges.size];
    });
    expect(selected).toEqual([true, '2d', mode === 'VR' ? [0] : [], count]);
    await expect(button).toBeEnabled();
  }
});

test('a single hand pinch never picks and a double pinch selects along the visible finger ray', async ({ page }) => {
  await camera(page, ['immersive-vr']);
  await page.getByRole('button', { name: 'Enter VR' }).click();
  await page.waitForFunction(() => window.session?.next);
  const picks = await page.evaluate(() => {
    const session = window.session;
    const pinch = session.pointHand(-1.125);
    session.draw();
    const state = window.__helios.behavior.selection.state;
    pinch();
    const first = [state.selectedNodes.size, state.selectedEdges.size];
    pinch();
    return first;
  });
  expect(picks).toEqual([0, 0]);
  await page.waitForFunction(() => window.__helios.behavior.selection.state.selectedNodes.has(0), null, { timeout: 3000 });
  expect(await page.evaluate(() => window.__helios.behavior.selection.state.selectedEdges.size)).toBe(0);
  await page.evaluate(() => window.session.end());
});

test('both held nodes remain pickable at the controller contacts after turning and shrinking', async ({ page }) => {
  await camera(page, ['immersive-vr']);
  await page.getByRole('button', { name: 'Enter VR' }).click();
  await page.waitForFunction(() => window.session?.next);
  await page.evaluate(() => {
    const session = window.session;
    session.draw();
    const left = session.hold(-1.125, 0, -3);
    const right = session.hold(1.125, 0, -3);
    session.draw();
    right.move(-1.125, 1, -3);
    session.draw();
    left.release();
    right.release();
    session.tap(-1.125, 1);
  });
  await page.waitForFunction(() => window.__helios.behavior.selection.state.selectedNodes.has(1), null, { timeout: 3000 });
  await page.evaluate(() => window.session.tap(-1.125, 0));
  await page.waitForFunction(() => window.__helios.behavior.selection.state.selectedNodes.has(0), null, { timeout: 3000 });
  await page.evaluate(() => window.session.end());
});

for (const renderer of ['webgl', 'webgpu']) {
  test('immersive presentation reads a live 3D GPU layout and ends on destroy ' + (renderer === 'webgpu' ? '@webgpu' : 'WebGL'), async ({ page }) => {
    await page.addInitScript(virtualDevice, ['immersive-vr']);
    await page.goto('/tests/fixtures/demo.html?mode=3d&layout=gpuforce&nodes=60&renderer=' + renderer);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready || window.__heliosError);
    if (renderer === 'webgpu') test.skip(!await page.evaluate(() => Boolean(window.__helios?.renderer?.device?.device)), 'No WebGPU device');
    await page.evaluate(() => {
      window.__helios.startLayout();
      window.done = window.__helios.enterXR().catch(error => { window.xrError = String(error); });
    });
    await page.waitForFunction(() => window.session?.next || window.xrError);
    expect(await page.evaluate(() => window.xrError)).toBeUndefined();
    const result = await page.evaluate(async () => {
      const h = window.__helios;
      const pixels = window.session.draw();
      const sample = async () => Array.from((await h.snapshotNodePositions([0, 1, 2])).positions);
      const next = async () => {
        await new Promise(resolve => requestAnimationFrame(resolve));
        window.session.draw();
        return sample();
      };
      const initial = await sample();
      let playing = initial;
      for (let i = 0; i < 8 && playing.every((v, j) => v === initial[j]); i++) playing = await next();
      h.stopLayout();
      const paused = await next();
      const still = await next();
      const duplicate = await h.enterXR().catch(error => error.message);
      h.destroy();
      await window.done;
      return { initial, playing, paused, still, pixels, duplicate, stopped: !window.session.next, error: window.xrError };
    });
    expect(result.error).toBeUndefined();
    expect(result.playing).not.toEqual(result.initial);
    expect(result.still).toEqual(result.paused);
    expect(result.stopped).toBe(true);
    expect(result.duplicate).toMatch(/already/);
    expect(result.pixels.error).toBe(0);
    for (const lit of result.pixels.lit) expect(lit).toBeGreaterThan(40);
  });
}
