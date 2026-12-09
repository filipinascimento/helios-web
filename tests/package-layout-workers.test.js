import assert from 'node:assert/strict';
import { mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { build } from 'vite';

test('Vite apps bundle both layout workers from the installed library', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const consumer = await mkdtemp(path.join(await realpath(tmpdir()), 'helios-web-worker-consumer-'));
  try {
    const installed = path.join(consumer, 'node_modules', 'helios-web');
    await build({
      root,
      logLevel: 'silent',
      build: { outDir: path.join(installed, 'dist'), copyPublicDir: false, sourcemap: false },
    });
    await writeFile(path.join(installed, 'package.json'), JSON.stringify({
      name: 'helios-web',
      type: 'module',
      exports: './dist/helios-web.es.js',
    }));
    await writeFile(path.join(consumer, 'index.html'), '<script type="module" src="./main.js"></script>');
    await writeFile(path.join(consumer, 'main.js'), 'import { Helios } from "helios-web"; globalThis.Helios = Helios;');
    await build({
      root: consumer,
      configFile: false,
      logLevel: 'silent',
      build: {
        target: 'esnext',
        rollupOptions: { external: ['helios-network'] },
      },
    });
    const assets = await readdir(path.join(consumer, 'dist', 'assets'));
    assert.ok(assets.some((file) => /^layoutWorker-.*\.js$/.test(file)));
    assert.ok(assets.some((file) => /^d3force3dWorker-.*\.js$/.test(file)));
  } finally {
    await rm(consumer, { recursive: true, force: true });
  }
});
