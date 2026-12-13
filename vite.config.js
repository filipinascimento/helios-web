import { defineConfig } from 'vite';
import fs from 'node:fs';
import { resolve } from 'node:path';

function getRealpathSafe(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

const inInterface = (id) => id.split('\\').join('/').includes('/src/ui/');

/**
 * Names the file of the ES build that a module of the interface (`src/ui`) goes to.
 *
 * `helios-web-ui-base`: what the engine itself uses, which is its canvas toolbar with the core of the library
 * under it: every interface module the engine imports statically, and what those import. The package entry
 * (`src/index.js`) does not count as the engine here: it only re-exports the interface names 0.12 exported.
 * `helios-web-ui`: every other interface module (the workspace, the docks, the views, the editors).
 *
 * @param {string} entry - The id of the package entry.
 * @returns {(id: string, api: { getModuleInfo: Function, getModuleIds: Function }) => string | undefined}
 */
function interfaceFiles(entry) {
  let base = null;
  return (id, { getModuleInfo, getModuleIds }) => {
    if (!inInterface(id)) return undefined;
    if (!base) {
      base = new Set();
      const pending = [];
      for (const moduleId of getModuleIds()) {
        if (inInterface(moduleId)) continue;
        if (moduleId === entry) continue;
        for (const imported of getModuleInfo(moduleId)?.importedIds ?? []) if (inInterface(imported)) pending.push(imported);
      }
      while (pending.length) {
        const next = pending.pop();
        if (base.has(next)) continue;
        base.add(next);
        for (const imported of getModuleInfo(next)?.importedIds ?? []) if (inInterface(imported)) pending.push(imported);
      }
    }
    return base.has(id) ? 'helios-web-ui-base' : 'helios-web-ui';
  };
}

export default defineConfig(({ mode }) => {
  const useHttps = mode === 'https' || process.env.HTTPS === 'true';
  // `vite build` writes the ES modules of the two entries of the package:
  // `helios-web` (`dist/helios-web.es.js`, the engine) and `helios-web/ui`
  // (`dist/helios-web-ui.es.js`, the interface library), and one file both
  // import, `dist/helios-web-ui-base.es.js`: the part of the interface the
  // engine's canvas toolbar is made of. The three files are one copy of the
  // code, whichever entries a page loads. `vite build --mode umd` then adds
  // the UMD file, which holds everything, and keeps the output of the first
  // build.
  const buildUmd = mode === 'umd';
  const packageEntry = resolve(__dirname, 'src/index.js');

  return {
    // Keep worker URLs relative to the library entry when another app bundles it.
    base: './',
    plugins: [],
    resolve: {
      // When `helios-network` is brought in via `npm link`, it's a symlink to a
      // path outside this repo. Preserving symlinks keeps module URLs under
      // `node_modules/` so Vite can serve worker files without `/@fs/` escaping.
      preserveSymlinks: true,
      dedupe: ['helios-network'],
    },
    server: {
      https: useHttps ? true : undefined,
      hmr: mode === 'test' ? false : undefined,
      fs: {
        // Keep the default root allow-list PLUS allow common linked-dep paths.
        // (Specifying `allow` overrides Vite defaults, so include the app root.)
        allow: [
          __dirname,
          getRealpathSafe(resolve(__dirname, 'node_modules/helios-network')),
          getRealpathSafe(resolve(__dirname, 'node_modules/vite/dist/client')),
        ].filter(Boolean),
      },
      watch: {
        ignored: ['**/for_reference/**'],
      },
    },
    esbuild: {
      target: 'esnext',
    },
    assetsInclude: ['**/*.wasm'],
    optimizeDeps: {
      // Needed so Vite rewrites helios-network's `runWorker()` helper to a served worker chunk.
      // If the dep is pre-bundled, Vite may not transform the worker URL and requests can hang.
      exclude: ['helios-network'],
      entries: [
        'tests/fixtures/**/*.html',
        'docs/ui-gallery/**/*.html',
        'scripts/layout-calibration/calibration-page.html',
        'docs/examples/**/*.html',
      ],
    },
    build: {
      target: 'esnext',
      sourcemap: true,
      emptyOutDir: !buildUmd,
      lib: buildUmd
        ? {
            entry: packageEntry,
            name: 'HeliosWeb',
            formats: ['umd'],
            fileName: () => 'helios-web.umd.cjs',
          }
        : {
            entry: {
              'helios-web': packageEntry,
              'helios-web-ui': resolve(__dirname, 'src/ui/index.js'),
            },
            formats: ['es'],
            fileName: (format, entryName) => `${entryName}.es.js`,
          },
      rollupOptions: {
        external: ['helios-network'],
        // An entry file may export more than its entry does: what another file of the build takes from it.
        // Allowing that keeps each entry in one file, with no facade file beside it.
        preserveEntrySignatures: 'allow-extension',
        output: {
          // A UMD file is one script: the interface, which the engine loads with import(), is inlined.
          // The ES build keeps the entries apart (docs/ui/spec/01_architecture.md, section 17). No module
          // under `src/ui` imports from outside it (tests/ui-source-rules.test.js), so the interface files
          // never import the engine file.
          inlineDynamicImports: buildUmd,
          ...(buildUmd ? {} : { manualChunks: interfaceFiles(packageEntry), chunkFileNames: '[name].es.js' }),
          exports: 'named',
          globals: {
            'helios-network': 'HeliosNetwork',
          },
        },
      },
    },
    worker: {
      format: 'es',
    },
  };
});
