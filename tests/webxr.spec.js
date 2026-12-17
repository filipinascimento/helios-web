import { test, expect } from '@playwright/test';

// Supply only the device boundary. The real graph, Camera panel, WebGL2
// shaders, framebuffer reads and selection behavior all run in Chromium.
function virtualDevice(modes) {
  const identity = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const projection = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.04, 0]);
  const views = [0, 1].map(eye => ({ eye, projectionMatrix: projection, transform: { inverse: { matrix: identity() } } }));
  const source = { targetRaySpace: { matrix: identity() } };
  const frame = {
    getViewerPose: () => ({ transform: { matrix: identity() }, views }),
    getPose: space => ({ transform: space }),
  };
  class Session extends EventTarget {
    inputSources = [source];
    requestReferenceSpace = async () => ({});
    updateRenderState({ baseLayer }) { this.gl = baseLayer.gl; }
    requestAnimationFrame(callback) { this.next = callback; return 1; }
    cancelAnimationFrame() { this.next = null; }
    async end() { this.dispatchEvent(new Event('end')); }
    tap(x) {
      source.targetRaySpace.matrix[12] = x;
      for (const type of ['selectstart', 'select', 'selectend']) {
        this.dispatchEvent(Object.assign(new Event(type), { inputSource: source, frame }));
      }
    }
    draw() {
      this.next(performance.now(), frame);
      const gl = this.gl;
      const pixels = new Uint8Array(600 * 300 * 4);
      gl.readPixels(0, 0, 600, 300, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const lit = [0, 0];
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 25) lit[(i / 4) % 600 < 300 ? 0 : 1]++;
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
    constructor(session, gl) {
      this.gl = gl;
      gl.canvas.width = 600;
      gl.canvas.height = 300;
      this.framebuffer = null;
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
    const selected = await page.evaluate(async () => {
      const h = window.__helios;
      window.session.tap(-0.5);
      window.session.tap(0);
      window.session.draw();
      await window.session.end();
      const { selectedNodes, selectedEdges } = h.behavior.selection.state;
      return [h.renderer === window.original, h.mode(), [...selectedNodes], [...selectedEdges]];
    });
    expect(selected).toEqual([true, '2d', mode === 'VR' ? [0] : [], mode === 'VR' ? [0] : []]);
    await expect(button).toBeEnabled();
  }
});

for (const renderer of ['webgl', 'webgpu']) {
  test('immersive presentation reads a live 3D GPU layout and ends on destroy ' + (renderer === 'webgpu' ? '@webgpu' : 'WebGL'), async ({ page }) => {
    await page.addInitScript(virtualDevice, ['immersive-vr']);
    await page.goto('/tests/fixtures/demo.html?mode=3d&layout=gpuforce&nodes=60&renderer=' + renderer);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready || window.__heliosError);
    if (renderer === 'webgpu') test.skip(!await page.evaluate(() => Boolean(window.__helios?.renderer?.device?.device)), 'No WebGPU device');
    await page.evaluate(() => {
      window.done = window.__helios.enterXR().catch(error => { window.xrError = String(error); });
    });
    await page.waitForFunction(() => window.session?.next || window.xrError);
    expect(await page.evaluate(() => window.xrError)).toBeUndefined();
    const result = await page.evaluate(async () => {
      const pixels = window.session.draw();
      const duplicate = await window.__helios.enterXR().catch(error => error.message);
      window.__helios.destroy();
      await window.done;
      return { pixels, duplicate, stopped: !window.session.next, error: window.xrError };
    });
    expect(result.error).toBeUndefined();
    expect(result.stopped).toBe(true);
    expect(result.duplicate).toMatch(/already/);
    expect(result.pixels.error).toBe(0);
    for (const lit of result.pixels.lit) expect(lit).toBeGreaterThan(40);
  });
}
