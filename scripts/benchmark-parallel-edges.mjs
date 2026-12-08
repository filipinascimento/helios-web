// Start Vite first. Both backends render the same seeded graph and camera poses.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const base = process.env.HELIOS_BENCH_URL ?? 'http://127.0.0.1:5173';
const screenshots = process.env.HELIOS_BENCH_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: false,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal'] });
try {
  for (const renderer of ['webgpu', 'webgl']) {
    for (const nodes of [10000, 100000]) {
      const page = await browser.newPage({ viewport: { width: 1100, height: 720 }, deviceScaleFactor: 1 });
      await page.goto(`${base}/?dataset=ws&nodes=${nodes}&seed=47&layout=none&mode=2d&session=0&renderer=${renderer}`);
      await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready, null, { timeout: 90000 });
      const data = await page.evaluate(async () => {
        const h = window.__helios, network = h.network, device = h.renderer.device;
        h.stopLayout();
        h.stopCameraTransition();
        h.cameraControls({ autoFit: false, orbit: false });
        h.edgeFastRendering(false).edgeAdaptiveQuality({ enabled: false });
        h.edgeTransparencyMode('alpha').nodeSizeBase(3).nodeSizeScale(0).edgeWidthBase(1).edgeWidthScale(0);
        h.labels({ enabled: false });
        h.scheduler.stop();
        const originalEdges = network.edgeCount;
        const setupStart = performance.now();
        const simpleLaneBase = network.__heliosPrepareEdgeLanes();
        const simpleSetupMs = performance.now() - setupStart;
        // Duplicate every fourth edge, reversing half the copies.
        const pairs = network.withBufferAccess(() => {
          const ids = network.edgeIndices, endpoints = network.edgesView, added = [];
          for (let i = 0; i < ids.length; i += 4) {
            const a = endpoints[ids[i] * 2], b = endpoints[ids[i] * 2 + 1];
            added.push(i % 8 ? [a, b] : [b, a]);
          }
          return added;
        }, { edgeIndices: true });
        h.frameNetwork({ animate: false });
        const initial = h.cameraPose();
        const camera = h.renderer.camera;
        const pixel = new Uint8Array(4);
        const finish = () => device.type === 'webgpu' ? device.device.queue.onSubmittedWorkDone()
          : device.gl.readPixels(0, 0, 1, 1, device.gl.RGBA, device.gl.UNSIGNED_BYTE, pixel);
        const draw = () => h.renderer.render({ network, camera, timestamp: performance.now() });
        const measure = async (modes, rounds) => {
          const samples = Object.fromEntries(modes.map(mode => [mode, []]));
          for (let round = 0; round < rounds; round++) {
            for (let i = 0; i < modes.length; i++) {
              const mode = modes[(i + round) % modes.length];
              h.edgeRouting(mode);
              for (let j = 0; j < 4; j++) { draw(); await finish(); }
              for (let j = 0; j < 12; j++) {
                const start = performance.now();
                draw(); await finish();
                samples[mode].push(performance.now() - start);
              }
            }
          }
          return Object.fromEntries(Object.entries(samples).map(([mode, values]) => {
            values.sort((a, b) => a - b);
            return [mode, { median: values[Math.floor(values.length / 2)], p95: values[Math.ceil(values.length * 0.95) - 1] }];
          }));
        };
        const simple = await measure(['off', 'offset'], 3);
        network.addEdges(pairs);
        h._applyMappersSafely();
        const start = performance.now();
        const capacity = network.__heliosPrepareEdgeLanes();
        const setupMs = performance.now() - start;
        const overview = await measure(['off', 'offset', 'curved'], 6);
        camera.zoom = initial.zoom * 4;
        camera.setTarget(initial.target);
        camera.updateMatrices();
        const close = await measure(['off', 'offset', 'curved'], 6);
        window.showRoutingBenchmark = (mode, zoom) => {
          camera.zoom = initial.zoom * zoom;
          camera.setTarget(initial.target);
          camera.updateMatrices();
          h.edgeRouting(mode);
          h.scheduler.start();
          h.requestRender();
        };
        return { backend: device.type, nodes: network.nodeCount, originalEdges, edges: network.edgeCount,
          pixels: [h.layers.canvas.width, h.layers.canvas.height], zoom: initial.zoom,
          simpleLaneBase, simpleSetupMs, setupMs, laneBytes: (capacity + capacity % 2) * 4, simple, overview, close };
      });
      console.log(JSON.stringify(data));
      if (screenshots) {
        for (const zoom of [1, 4]) {
          for (const mode of ['off', 'offset', 'curved']) {
            await page.evaluate(([mode, zoom]) => {
              window.showRoutingBenchmark(mode, zoom);
              return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            }, [mode, zoom]);
            await page.locator('.helios-layer-canvas3d').screenshot({
              path: join(screenshots, `${renderer}-${nodes}-${zoom}x-${mode}.png`),
            });
          }
        }
      }
      await page.close();
    }
  }
} finally { await browser.close(); }
