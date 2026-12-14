#!/usr/bin/env node
/**
 * Measures the size of the two library entries and checks it against
 * `tests/ui-size-baseline.json`.
 * Specification: docs/ui/spec/16_testing.md, section 8 ("Size").
 *
 *   node scripts/ui-size.mjs            measure and compare
 *   node scripts/ui-size.mjs --update   measure and write the baseline
 *
 * Four builds, none of which touches `dist/`:
 *   engine          `src/index.js`, the engine entry as it is: the entry file
 *                   and every chunk it imports statically, which is what a
 *                   page that loads the file directly gets. Since 0.13 that
 *                   includes the interface file: the entry re-exports the
 *                   interface names 0.12 exported.
 *   engineNoUi      the same with every module under `src/ui/` replaced by an
 *                   empty one: the engine without any interface code, which
 *                   is `dist/helios-web.es.js` alone
 *   interface       `src/ui/index.js`, the component library
 *                   (`dist/helios-web-ui.es.js`)
 *   oneControl      a page that imports `HeliosSwitch` and `HeliosScope` alone
 *                   from the built interface entry, built as a host's bundler
 *                   builds it: without this package's configuration, with the
 *                   network library bundled and not left outside, and with
 *                   the interface files free of side effects, as package.json
 *                   declares them (`sideEffects`)
 *   nothingUsed     a page that imports the built interface entry and uses
 *                   nothing of it, built without that declaration: what the
 *                   library does at import, which is what the declaration
 *                   promises. It must be nothing but the import of the
 *                   network library, or a host pays for parts it never names
 *
 * `legacyInterfaceShare` is not built: it is what the 0.12 interface weighed
 * inside the engine entry, measured the same way before its files were
 * removed (the engine entry minus `engineNoUi`, at 1acc661).
 */
import { build } from 'vite';
import { gzipSync } from 'node:zlib';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const work = join(root, 'node_modules', '.cache', 'helios-ui-size');
const baselinePath = join(root, 'tests', 'ui-size-baseline.json');
const uiDirectory = join(root, 'src', 'ui') + sep;

/** A change larger than this, in either direction, must be explained. */
const TOLERANCE = 0.03;

/** The share of the 0.12 interface in the engine entry, in bytes: the reference of the first budget. */
const LEGACY_INTERFACE_SHARE = Object.freeze({ bytes: 706475, gzip: 156593 });

const ENGINE_ENTRY = join(root, 'src', 'index.js');
const INTERFACE_ENTRY = join(root, 'src', 'ui', 'index.js');

// Replaces every module under src/ui with an empty one. Names that the
// engine imports from them are shimmed by Rollup (`shimMissingExports`).
const withoutInterface = {
  name: 'helios-size-without-interface',
  enforce: 'pre',
  load(id) {
    return id.split('?')[0].startsWith(uiDirectory) ? 'export default {};' : null;
  },
};

// The lines a bundler writes for a package it leaves outside: `import "helios-network";`.
const OUTSIDE_IMPORT = /^import\s*(["'])[^"']+\1;?\s*$/gm;

async function measure(name, { entry, plugins = [], shim = false, host = null }) {
  const outDir = join(work, name);
  rmSync(outDir, { recursive: true, force: true });
  const result = await build({
    root,
    mode: 'production',
    logLevel: 'error',
    plugins,
    // A host's page is not built with this package's configuration. `preserveSymlinks` is what a host needs
    // when the network library is linked (`npm link`), as it is while both are developed.
    ...(host ? { configFile: false, resolve: { preserveSymlinks: true } } : {}),
    build: {
      outDir,
      emptyOutDir: true,
      sourcemap: false,
      reportCompressedSize: false,
      // One entry per build, with the settings of the package's ES build (vite.config.js): the modules under
      // `src/ui` go to a file of their own, which the report counts with the entry when the entry imports it.
      lib: { entry, formats: ['es'], fileName: () => 'entry.js' },
      rollupOptions: {
        ...(shim ? { shimMissingExports: true, onwarn() {} } : {}),
        ...(host?.declared ? { treeshake: { moduleSideEffects: (id) => !id.startsWith(host.declared) } } : {}),
        ...(host?.outside ? { external: host.outside } : {}),
      },
      ...(host ? { target: 'esnext' } : {}),
    },
  });
  const chunks = new Map();
  for (const output of Array.isArray(result) ? result : [result]) {
    for (const item of output.output ?? []) if (item.type === 'chunk') chunks.set(item.fileName, item);
  }
  // The entry and every chunk it imports statically. A chunk that is loaded with `import()` is counted apart.
  const loaded = new Set();
  const visit = (fileName) => {
    if (loaded.has(fileName) || !chunks.has(fileName)) return;
    loaded.add(fileName);
    for (const next of chunks.get(fileName).imports) visit(next);
  };
  visit('entry.js');
  const sizeOf = (fileNames) => {
    let bytes = Buffer.concat(fileNames.map((fileName) => readFileSync(join(outDir, fileName))));
    if (host?.outside) bytes = Buffer.from(bytes.toString('utf8').replace(OUTSIDE_IMPORT, '').trim());
    return { bytes: bytes.length, gzip: bytes.length ? gzipSync(bytes).length : 0 };
  };
  const onDemand = new Set();
  const defer = (fileName) => {
    if (loaded.has(fileName) || onDemand.has(fileName) || !chunks.has(fileName)) return;
    onDemand.add(fileName);
    for (const next of [...chunks.get(fileName).imports, ...chunks.get(fileName).dynamicImports]) defer(next);
  };
  for (const fileName of loaded) for (const next of chunks.get(fileName).dynamicImports) defer(next);
  return { ...sizeOf([...loaded]), onDemand: onDemand.size ? sizeOf([...onDemand]) : null };
}

mkdirSync(work, { recursive: true });
const plain = ({ bytes, gzip }) => ({ bytes, gzip });
const engine = await measure('engine', { entry: ENGINE_ENTRY });
const sizes = {
  engine: plain(engine),
  ...(engine.onDemand ? { engineOnDemand: engine.onDemand } : {}),
  engineNoUi: plain(await measure('engine-no-ui', { entry: ENGINE_ENTRY, plugins: [withoutInterface], shim: true })),
  interface: plain(await measure('interface', { entry: INTERFACE_ENTRY })),
};
// The host's page imports the file a package user gets, not the sources.
const oneControlEntry = join(work, 'one-control.js');
writeFileSync(oneControlEntry, [
  `import { HeliosSwitch, HeliosScope, defineElement } from ${JSON.stringify(join(work, 'interface', 'entry.js'))};`,
  'defineElement(HeliosScope);',
  'defineElement(HeliosSwitch);',
  '',
].join('\n'));
const builtInterface = join(work, 'interface') + sep;
sizes.oneControl = plain(await measure('one-control', { entry: oneControlEntry, host: { declared: builtInterface } }));
const nothingUsedEntry = join(work, 'nothing-used.js');
writeFileSync(nothingUsedEntry, `import ${JSON.stringify(join(work, 'interface', 'entry.js'))};\n`);
sizes.nothingUsed = plain(await measure('nothing-used', { entry: nothingUsedEntry, host: { outside: ['helios-network'] } }));
sizes.legacyInterfaceShare = { ...LEGACY_INTERFACE_SHARE };

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} kB`;
const percent = (part, whole) => `${((part / whole) * 100).toFixed(1)}%`;
console.log('entry                      bytes        gzip');
for (const [name, size] of Object.entries(sizes)) console.log(`${name.padEnd(24)} ${kb(size.bytes).padStart(10)} ${kb(size.gzip).padStart(10)}`);

// The budgets of the specification that can be measured from these builds.
const budgets = [
  {
    name: 'the interface entry is no larger than the interface share of the 0.12 engine entry',
    passes: sizes.interface.bytes <= sizes.legacyInterfaceShare.bytes,
    detail: `${kb(sizes.interface.bytes)} of ${kb(sizes.legacyInterfaceShare.bytes)}`,
  },
  {
    name: 'a page with one control is under 10% of the interface entry',
    passes: sizes.oneControl.bytes < sizes.interface.bytes * 0.1,
    detail: `${kb(sizes.oneControl.bytes)}, ${percent(sizes.oneControl.bytes, sizes.interface.bytes)}`,
  },
  {
    name: 'a page that imports the interface entry and uses nothing keeps nothing of it',
    passes: sizes.nothingUsed.bytes === 0,
    detail: `${sizes.nothingUsed.bytes} bytes`,
  },
];
console.log('');
for (const budget of budgets) console.log(`${budget.passes ? 'pass' : 'OVER'}  ${budget.name}: ${budget.detail}`);

if (process.argv.includes('--update')) {
  writeFileSync(baselinePath, `${JSON.stringify({ tolerance: TOLERANCE, sizes, budgets: Object.fromEntries(budgets.map((budget) => [budget.name, budget.passes])) }, null, 2)}\n`);
  console.log(`\nWrote ${baselinePath}`);
} else if (existsSync(baselinePath)) {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const moved = [];
  for (const [name, size] of Object.entries(sizes)) {
    const before = baseline.sizes?.[name]?.bytes;
    // `nothingUsed` has a budget of its own, and no size to compare a change with.
    if (!before || name === 'nothingUsed') continue;
    const change = (size.bytes - before) / before;
    if (Math.abs(change) > (baseline.tolerance ?? TOLERANCE)) moved.push(`${name}: ${kb(before)} to ${kb(size.bytes)} (${(change * 100).toFixed(1)}%)`);
  }
  // A budget that passed in the baseline must still pass.
  const broken = budgets.filter((budget) => baseline.budgets?.[budget.name] === true && !budget.passes).map((budget) => budget.name);
  if (moved.length || broken.length) {
    console.error(`\nSize changed by more than ${(TOLERANCE * 100).toFixed(0)}%, or a budget that held no longer holds:`);
    for (const line of [...moved, ...broken]) console.error(`  ${line}`);
    console.error('Explain the change and run "npm run size:ui -- --update".');
    process.exitCode = 1;
  } else {
    console.log('\nWithin the baseline.');
  }
} else {
  console.log(`\nNo baseline yet: run "npm run size:ui -- --update".`);
}
