import { defineConfig } from '@playwright/test';

const isLinux = process.platform === 'linux';
const port = Number.parseInt(process.env.HELIOS_PLAYWRIGHT_PORT ?? '4173', 10);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
  throw new RangeError('HELIOS_PLAYWRIGHT_PORT must be a valid TCP port');
}
const baseURL = `http://127.0.0.1:${port}`;
const runFullWebGpuMatrix = process.env.HELIOS_WEBGPU_ALL === '1';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  timeout: 30_000,
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  projects: [
    {
      name: 'chromium',
      grepInvert: /@webgpu/,
      use: { browserName: 'chromium' },
    },
    {
      name: 'chrome-ci',
      grepInvert: /@webgpu/,
      use: {
        browserName: 'chromium',
        channel: 'chrome',
      },
    },
    {
      name: 'chromium-webgpu-headed',
      // GPU-specific tests remain the default for this project. The explicit
      // environment switch lets interaction suites reuse the exact same
      // headed Metal launch without making every ordinary E2E run duplicate
      // the full matrix.
      grep: runFullWebGpuMatrix ? undefined : /@webgpu/,
      use: {
        browserName: 'chromium',
        channel: 'chrome',
        headless: false,
        launchOptions: {
          args: [
            '--enable-unsafe-webgpu',
            '--disable-dawn-features=disallow_unsafe_apis',
            '--use-angle=metal',
            `--unsafely-treat-insecure-origin-as-secure=${baseURL}`,
            '--enable-features=AllowUnsafeWebGPU,UnsafeWebGPU',
            ...(isLinux ? ['--enable-features=Vulkan,UseSkiaRenderer'] : []),
          ],
        },
      },
    },
  ],
  use: {
    baseURL,
    headless: true,
  },
  webServer: {
    command: `npm run dev -- --mode test --host 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      VITE_HOST: '127.0.0.1',
      VITE_NODE_COUNT: '2000',
    },
  },
});
