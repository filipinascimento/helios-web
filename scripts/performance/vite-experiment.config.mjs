import { defineConfig, mergeConfig } from 'vite';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import original from '../../vite.config.js';
import { applyExperiment } from './experiments.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const experiment = process.env.HELIOS_EXPERIMENT ?? 'none';
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'helios-browser-experiment-'));
const sources = new Map();
async function visit(dir, relative = '') {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const rel = path.join(relative, entry.name);
    if (entry.isDirectory()) await visit(path.join(dir, entry.name), rel);
    else if (entry.name.endsWith('.js')) sources.set(path.join(root, 'src', rel), await fs.readFile(path.join(dir, entry.name), 'utf8'));
  }
}
try {
  await fs.cp(path.join(root, 'src'), path.join(temporary, 'src'), { recursive: true });
  await applyExperiment(temporary, experiment);
  await visit(path.join(temporary, 'src'));
} finally { await fs.rm(temporary, { recursive: true, force: true }); }
export default defineConfig(env => mergeConfig(original(env), {
  cacheDir: `node_modules/.vite-step12-${experiment}`,
  plugins: [{ name: 'isolated-experiment', enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('/ExperimentalEdgeFrames.js')) return path.join(root, 'src/rendering/engine/ExperimentalEdgeFrames.js');
    },
    load(id) { return sources.get(id.split('?')[0]) ?? null; },
  }],
}));
