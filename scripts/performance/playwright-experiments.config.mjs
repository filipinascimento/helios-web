import original from '../../playwright.config.js';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const port = new URL(original.use.baseURL).port;
export default { ...original, testDir: `${root}/tests`,
  webServer: { ...original.webServer, cwd: root, reuseExistingServer: false,
    command: `npx vite --config scripts/performance/vite-experiment.config.mjs --host 127.0.0.1 --port ${port}` } };
