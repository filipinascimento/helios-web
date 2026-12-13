// Open checks of docs/ui/spec/10_editors.md, section 2: the direction the light globe writes, as the renderer draws
// it. Port of heliosweb-dev/tests/light-orientation.mjs, lines 44 to 73: one shaded node, sampled from a screenshot.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const LIGHT = 'behaviors.appearance.shadedLightDirection';

// One large shaded node at the centre of a 256 pixel canvas, lit by a light whose direction the test sets through
// the settings key the globe of the Scene view is bound to. Returns the renderer in use.
async function shadedNode(page, renderer) {
  await page.setViewportSize({ width: 400, height: 400 });
  await page.goto(`/tests/fixtures/ui-engine.html?renderer=${renderer}&mode=2d`);
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(() => window.__ui.create({ quickControls: false }, { width: 64, height: 64 }));
  return page.evaluate(async ([renderer, key]) => {
    const { helios: fixture, lib } = window.__ui;
    const HeliosNetwork = fixture.network.constructor;
    const Helios = fixture.constructor;
    // The fixture's own instance leaves the page: nothing of it lies over the canvas that is sampled.
    fixture.destroy();
    window.__ui.helios = null;
    const host = document.createElement('div');
    host.id = 'graph';
    host.style.cssText = 'position: fixed; left: 0; top: 0; inline-size: 256px; block-size: 256px;';
    document.body.append(host);
    const network = await HeliosNetwork.create({ initialNodes: 1 });
    network.addEdges([[0, 0]]);
    network.nodeAttribute('_helios_visuals_position', [[0, 0, 0]], { type: 'float', dimension: 3 });
    const h = new Helios(network, {
      container: host, renderer, mode: '2d', layout: { type: 'static' }, ui: false, quickControls: false, session: false, storage: false,
    });
    await h.ready;
    h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
    h.setCameraPose({ mode: '2d', target: [0, 0, 0], zoom: 1, pan2D: [0, 0] });
    h.labels({ mode: 'off' });
    h.legends({ enabled: false });
    h.edgeOpacityBase(0).edgeOpacityScale(0);
    h.background('#000');
    h.nodeSizeBase(90).nodeSizeScale(0);
    h.nodeOutlineWidthBase(0).nodeOutlineWidthScale(0);
    h.nodeMapper.channel('color').constant('#eeeeee').done();
    h.shadedEnabled(true).shadedNodes(true).shadedAmbientStrength(0.05).shadedDiffuseStrength(1).shadedSpecularStrength(0);
    // What the globe writes: the key in the instance's settings store, with the source of the interface.
    const settings = new lib.HeliosStatesStore(h.states);
    window.__light = async (direction) => {
      settings.set(key, direction, { source: 'ui' });
      h.requestRender();
      for (let index = 0; index < 3; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await h.renderer.device.device?.queue.onSubmittedWorkDone();
      return Array.from(h.shadedLightDirection?.() ?? settings.get(key));
    };
    return h.renderer.device.device ? 'webgpu' : h.renderer.device.gl ? 'webgl' : 'unknown';
  }, [renderer, LIGHT]);
}

// The brightness centroid of the canvas, from the centre, in screen pixels (y down), and the total light.
async function sample(page, direction) {
  const written = await page.evaluate((direction) => window.__light(direction), direction);
  const image = await page.locator('#graph canvas').first().screenshot();
  const centroid = await page.evaluate(async (base64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${base64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const context = canvas.getContext('2d');
    context.drawImage(img, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let x = 0;
    let y = 0;
    let light = 0;
    for (let index = 0; index < data.length; index += 4) {
      const weight = data[index] + data[index + 1] + data[index + 2];
      x += weight * (((index / 4) % canvas.width) + 0.5 - canvas.width / 2);
      y += weight * (Math.floor(index / 4 / canvas.width) + 0.5 - canvas.height / 2);
      light += weight;
    }
    return { x: x / light, y: y / light, light };
  }, image.toString('base64'));
  return { ...centroid, written };
}

async function checkLight(page) {
  const upperRight = await sample(page, [1, 1, 1]);
  const lowerLeft = await sample(page, [-1, -1, 1]);
  expect(upperRight.written).toEqual([1, 1, 1].map(() => expect.any(Number)));
  expect(upperRight.x, JSON.stringify(upperRight)).toBeGreaterThan(2);
  expect(upperRight.y, JSON.stringify(upperRight)).toBeLessThan(-2);
  expect(lowerLeft.x, JSON.stringify(lowerLeft)).toBeLessThan(-2);
  expect(lowerLeft.y, JSON.stringify(lowerLeft)).toBeGreaterThan(2);
  const front = await sample(page, [0, 0, 1]);
  const back = await sample(page, [0, 0, -1]);
  expect(front.light, JSON.stringify({ front, back })).toBeGreaterThan(back.light * 3);
}

test.describe('ui-checks 10: the light globe and the renderer', () => {
  test('edit-globe-09: a light from [1, 1, 1] moves the brightness centroid of a shaded node right and up, from [-1, -1, 1] left and down, and the front gives three times the light of the back (WebGL)', async ({ page }) => {
    const watch = watchPage(page);
    expect(await shadedNode(page, 'webgl')).toBe('webgl');
    await checkLight(page);
    watch.assertClean();
  });

  test('edit-globe-09 with WebGPU: the same light directions give the same centroids @webgpu', async ({ page }) => {
    const watch = watchPage(page);
    await page.goto('/tests/fixtures/blank.html');
    const adapter = await page.evaluate(async () => Boolean(await navigator.gpu?.requestAdapter?.()));
    test.skip(!adapter, 'WebGPU is not available in this browser');
    expect(await shadedNode(page, 'webgpu')).toBe('webgpu');
    await checkLight(page);
    watch.assertClean();
  });
});
