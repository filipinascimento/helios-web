import { defineConfig } from '@playwright/test';

const isLinux = process.platform === 'linux';
const port = Number.parseInt(process.env.HELIOS_PLAYWRIGHT_PORT ?? '4173', 10);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
  throw new RangeError('HELIOS_PLAYWRIGHT_PORT must be a valid TCP port');
}
const baseURL = `http://127.0.0.1:${port}`;
const runFullWebGpuMatrix = process.env.HELIOS_WEBGPU_ALL === '1';

// The component library's own specs. They run on Chromium. WebKit, Firefox
// and Chromium with classic scroll bars are for a check before a release:
// HELIOS_UI_BROWSERS=1 adds those three projects (npm run test:ui:e2e:browsers).
// The two older interface specs keep their projects.
const uiSpecs = /tests[\\/]ui-(?!boot-no-errors|responsiveness)[^\\/]*\.spec\.js$/;
const uiBrowsers = process.env.HELIOS_UI_BROWSERS === '1';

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
      // The engine's specs, as before the component library. The library's
      // own specs run in the project above only.
      name: 'chrome-ci',
      grepInvert: /@webgpu/,
      testIgnore: uiSpecs,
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
    ...(uiBrowsers ? [
      {
        name: 'webkit',
        testMatch: uiSpecs,
        use: { browserName: 'webkit' },
      },
      {
        name: 'firefox',
        testMatch: uiSpecs,
        use: { browserName: 'firefox' },
      },
      {
        // Scroll bars that take space, as on Windows and on macOS with a mouse.
        name: 'chromium-classic-scrollbars',
        testMatch: uiSpecs,
        use: {
          browserName: 'chromium',
          launchOptions: {
            ignoreDefaultArgs: ['--hide-scrollbars'],
            args: ['--disable-features=OverlayScrollbar'],
          },
        },
      },
    ] : []),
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
