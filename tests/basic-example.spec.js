import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';

test.describe.configure({ timeout: 60000 });

async function waitForDiagnostics(page) {
  await page.waitForFunction(() => {
    const diag = window.__HELIOS_DIAGNOSTICS__;
    return diag && (diag.ready || diag.error);
  }, null, { timeout: 60000 });
  return page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
}

function parseScreenshot(buffer) {
  return new Promise((resolve, reject) => {
    const png = new PNG();
    png.parse(buffer, (error, data) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(data);
    });
  });
}

test.describe('main app', () => {
  test('uses WebGL2 when there is no WebGPU adapter and reports an explicit WebGPU request', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', {
      value: { requestAdapter: async () => null }, configurable: true,
    }));
    await page.goto('/?nodes=100&session=0');
    expect((await waitForDiagnostics(page)).renderer).toBe('webgl2');
    await page.goto('/?nodes=100&session=0&renderer=webgpu');
    await expect(page.getByRole('alert')).toContainText('no GPU adapter is available');
    expect((await waitForDiagnostics(page)).ready).toBe(false);
  });

  test('reports a WebGPU device initialization failure in automatic mode', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', {
      value: { requestAdapter: async () => ({
        limits: {}, requestDevice: async () => { throw new Error('Test device initialization failure'); },
      }) }, configurable: true,
    }));
    await page.goto('/?nodes=100&session=0');
    await expect(page.getByRole('alert')).toContainText('Test device initialization failure');
    expect((await waitForDiagnostics(page)).ready).toBe(false);
  });

  test('uses a generated Watts-Strogatz default network', async ({ page }) => {
    await page.goto('/?renderer=webgl');

    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.error ?? null).toBeNull();

    const syntheticDataset = await page.waitForFunction(() => {
      const dataset = window.__HELIOS_SYNTHETIC_DATASET__;
      return dataset?.model === 'watts-strogatz' && dataset.summary ? dataset : null;
    }, null, { timeout: 60000 }).then((handle) => handle.jsonValue());

    expect(syntheticDataset.name).toBe('small-world');
    expect(syntheticDataset.summary.nodeCount).toBe(10000);
    expect(syntheticDataset.neighborLevel).toBe(2);
    expect(syntheticDataset.rewiringProbability).toBe(0.006);
  });

  test('keeps the explicit Watts-Strogatz dataset path available', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&nodes=256&dataset=ws');

    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.error ?? null).toBeNull();

    const syntheticDataset = await page.waitForFunction(() => {
      const dataset = window.__HELIOS_SYNTHETIC_DATASET__;
      return dataset?.model === 'watts-strogatz' && dataset.summary ? dataset : null;
    }, null, { timeout: 60000 }).then((handle) => handle.jsonValue());

    expect(syntheticDataset.name).toBe('small-world');
    expect(syntheticDataset.summary.nodeCount).toBe(256);
    expect(syntheticDataset.neighborLevel).toBe(2);
    expect(syntheticDataset.rewiringProbability).toBe(0.006);
  });

  test('renders nodes with non-empty pixels', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&nodes=600');

    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.nodeCount).toBeGreaterThan(0);
    expect(diagnostics.edgeCount).toBeGreaterThan(0);
    expect(diagnostics.renderer.toLowerCase()).toContain('webgl');
    expect(diagnostics.error ?? null).toBeNull();

    await page.waitForTimeout(750);

    const screenshot = await page.locator('canvas').first().screenshot({
      animations: 'disabled',
      timeout: 30000,
    });
    const png = await parseScreenshot(screenshot);
    let nonBackground = 0;
    const total = (png.width ?? 0) * (png.height ?? 0);
    const threshold = 10;
    for (let i = 0; i < png.data.length; i += 4) {
      const r = png.data[i];
      const g = png.data[i + 1];
      const b = png.data[i + 2];
      if (r > threshold || g > threshold || b > threshold) {
        nonBackground += 1;
      }
    }

    expect(total).toBeGreaterThan(0);
    expect(nonBackground).toBeGreaterThan(500);
    expect(total).toBeGreaterThan(nonBackground);
  });
});
