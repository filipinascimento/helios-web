// Run from the helios-web root. The argument is a saved baseline src directory.
// Both source trees are frozen before serving; no HMR changes during trials.
import { createServer, mergeConfig, loadConfigFromFile } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

if (!process.argv[2]) throw Error('Usage: node scripts/performance/safari-labels/serve.mjs BASELINE_SRC [OUTPUT_DIR] [PORT]');
const output = path.resolve(process.argv[3] ?? `artifacts/safari-labels-${Date.now()}`);
const port = Number(process.argv[4] ?? 5186);
await fs.mkdir(output); // Refuse to overwrite prior measurements.
const before = path.join(output, 'source-before'), after = path.join(output, 'source-after');
await fs.cp(path.resolve(process.argv[2]), before, { recursive: true });
await fs.cp(path.resolve('src'), after, { recursive: true });
await fs.cp(path.resolve('scripts/performance/safari-labels'), path.join(output, 'harness'), { recursive: true });
async function sourceHash(root) {
  const hash = createHash('sha256');
  async function visit(dir) {
    for (const entry of (await fs.readdir(dir, { withFileTypes: true })).sort((a,b) => a.name.localeCompare(b.name))) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await visit(file);
      else { hash.update(path.relative(root, file)); hash.update(await fs.readFile(file)); }
    }
  }
  await visit(root); return hash.digest('hex');
}
const profile = {
  baselineReducer: `/@fs${before}/labels/WebGpuLabelCandidateReducer.js`,
  currentReducer: `/@fs${after}/labels/WebGpuLabelCandidateReducer.js`,
  indexDepthReducer: `/@fs${after}/labels/WebGpuIndexDepthLabelCandidateReducer.js`,
  placementTracker: `/@fs${after}/labels/LabelPlacementTracker.js`,
  observer: `/@fs${after}/labels/TrackedLabelObserver.js`,
  labelSystem: `/@fs${after}/labels/LabelSystem.js`,
  transitionManager: `/@fs${after}/labels/LabelTransitionManager.js`,
  source: { before: await sourceHash(before), after: await sourceHash(after) },
};
const { config } = await loadConfigFromFile({ mode: 'development', command: 'serve' });
const server = await createServer(mergeConfig(config, {
  configFile: false,
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, fs: { allow: [process.cwd(), output] } },
  plugins: [{
    name: 'safari-label-profile', enforce: 'pre',
    async load(id) {
      const clean = id.split('?')[0], prefix = path.resolve('src') + path.sep;
      if (clean.startsWith(prefix)) return fs.readFile(path.join(before, clean.slice(prefix.length)), 'utf8');
    },
    configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        if (req.url === '/__label_profile_config') {
          res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(profile)); return;
        }
        if (!req.url?.startsWith('/__cost_report/') || req.method !== 'POST') return next();
        try {
          const name = req.url.slice('/__cost_report/'.length);
          if (!/^[a-zA-Z0-9_-]+$/.test(name)) throw Error('Invalid report name');
          const chunks = []; for await (const chunk of req) chunks.push(chunk);
          const data = JSON.parse(Buffer.concat(chunks).toString());
          await fs.writeFile(path.join(output, `${name}.json`), JSON.stringify(data, null, 2), { flag: 'wx' });
          console.log('SAVED', name); res.end('saved');
        } catch (error) { res.statusCode = 500; res.end(String(error)); }
      });
    },
  }],
}));
await server.listen();
console.log(`Open Safari: http://127.0.0.1:${port}/scripts/performance/safari-labels/index.html?tag=compare&nodes=1000000`);
console.log(`Reports and frozen sources: ${output}`);
