// Open checks of docs/ui/spec/01_architecture.md that run in Node: the package (section 17).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { build } from 'vite';

import { ROOT } from '../scripts/ui-checks.mjs';

const UI_ENTRY = join(ROOT, 'dist/helios-web-ui.es.js');
const ENGINE_ENTRY = join(ROOT, 'dist/helios-web.es.js');

// Texts that only the renderer has: the WebGPU and WebGL calls, the shaders, the force layout. Each is in the engine
// file and in none of the interface file.
const RENDERER_MARKS = ['createShaderModule', 'GPUBufferUsage', 'createRenderPipeline', '"webgl2"', 'gl_Position', '@vertex', 'd3force3d'];

// Builds a host's page that imports one control from the published interface file, as a bundler does.
async function bundleOneSlider({ minify }) {
  const work = join(ROOT, 'node_modules/.cache/helios-ui-checks/package-01');
  mkdirSync(work, { recursive: true });
  const entry = join(work, 'entry.js');
  writeFileSync(entry, [
    `import { HeliosSlider, defineElement } from ${JSON.stringify(UI_ENTRY)};`,
    'defineElement(HeliosSlider);',
    '',
  ].join('\n'));
  const result = await build({
    configFile: false,
    root: work,
    logLevel: 'error',
    build: {
      write: false,
      minify,
      reportCompressedSize: false,
      lib: { entry, formats: ['es'], fileName: () => 'page.js' },
      rollupOptions: { external: ['helios-network'] },
    },
  });
  const chunks = (Array.isArray(result) ? result : [result]).flatMap((output) => output.output).filter((item) => item.type === 'chunk');
  return chunks.map((chunk) => chunk.code).join('\n');
}

const UI_BASE = join(ROOT, 'dist/helios-web-ui-base.es.js');

// Texts that only the workspace interface has: its element, a view and a dock. None is in what the engine's own
// canvas toolbar is made of.
const WORKSPACE_MARKS = ['HeliosMappingView', 'helios-mapping-board', 'helios-workspace-view', 'helios-navigation-rail'];

// Builds a host's page that imports the engine from the published file and never names the interface, as a bundler
// does. Gives the code the page loads at once and the code it loads with import().
async function bundleEngineOnly() {
  const work = join(ROOT, 'node_modules/.cache/helios-ui-checks/package-02');
  mkdirSync(work, { recursive: true });
  const entry = join(work, 'entry.js');
  writeFileSync(entry, [
    `import { Helios } from ${JSON.stringify(ENGINE_ENTRY)};`,
    'globalThis.__Helios = Helios;',
    '',
  ].join('\n'));
  const result = await build({
    configFile: false,
    root: work,
    logLevel: 'error',
    build: {
      write: false,
      minify: false,
      reportCompressedSize: false,
      lib: { entry, formats: ['es'], fileName: () => 'page.js' },
      rollupOptions: { external: ['helios-network'] },
    },
  });
  const chunks = new Map((Array.isArray(result) ? result : [result]).flatMap((output) => output.output)
    .filter((item) => item.type === 'chunk').map((chunk) => [chunk.fileName, chunk]));
  const atOnce = new Set();
  const visit = (fileName) => {
    if (atOnce.has(fileName) || !chunks.has(fileName)) return;
    atOnce.add(fileName);
    for (const next of chunks.get(fileName).imports) visit(next);
  };
  for (const chunk of chunks.values()) if (chunk.isEntry) visit(chunk.fileName);
  const codeOf = (fileNames) => fileNames.map((fileName) => chunks.get(fileName).code).join('\n');
  return {
    atOnce: codeOf([...atOnce]),
    onDemand: codeOf([...chunks.keys()].filter((fileName) => !atOnce.has(fileName))),
  };
}

const needsBuild = existsSync(UI_ENTRY) && existsSync(ENGINE_ENTRY) && existsSync(UI_BASE) ? false : 'dist/ is not built: run npm run build';

test('core-package-01: a bundle of import { HeliosSlider } from helios-web/ui has no renderer code', { skip: needsBuild }, async () => {
  const engine = readFileSync(ENGINE_ENTRY, 'utf8');
  // The marks are the renderer's: the engine file has every one.
  assert.deepEqual(RENDERER_MARKS.filter((mark) => !engine.includes(mark)), []);
  const code = await bundleOneSlider({ minify: false });
  assert.match(code, /customElements|define/, 'the page defines the slider');
  assert.ok(code.includes('helios-slider'), 'the slider is in the page');
  assert.deepEqual(RENDERER_MARKS.filter((mark) => code.includes(mark)), []);
});

test('core-package-02: in a bundler project the engine alone brings no interface: the workspace is a chunk loaded on demand', { skip: needsBuild }, async () => {
  // The three files of the ES build are one copy of the code: the engine imports the interface file, never holds it.
  const engine = readFileSync(ENGINE_ENTRY, 'utf8');
  const base = readFileSync(UI_BASE, 'utf8');
  const ui = readFileSync(UI_ENTRY, 'utf8');
  assert.deepEqual(WORKSPACE_MARKS.filter((mark) => !ui.includes(mark)), [], 'the marks are the interface file\'s');
  assert.deepEqual(WORKSPACE_MARKS.filter((mark) => engine.includes(mark) || base.includes(mark)), []);
  assert.match(engine, /import\("\.\/helios-web-ui\.es\.js"\)/, 'the engine loads the interface with import()');
  assert.doesNotMatch(base, /from\s*"\.\/helios-web(-ui)?\.es\.js"/, 'the shared file imports neither entry');
  assert.doesNotMatch(ui, /from\s*"\.\/helios-web\.es\.js"/, 'the interface file does not import the engine');

  // The package entry also re-exports the interface names 0.12 exported. The files of the interface are marked free
  // of side effects (package.json), so a bundler drops a re-export nobody uses and keeps the import() apart.
  const page = await bundleEngineOnly();
  assert.deepEqual(RENDERER_MARKS.filter((mark) => !page.atOnce.includes(mark)), [], 'the page has the engine');
  assert.ok(page.atOnce.includes('helios-canvas-toolbar'), 'the engine has its canvas toolbar');
  assert.deepEqual(WORKSPACE_MARKS.filter((mark) => page.atOnce.includes(mark)), []);
  assert.deepEqual(WORKSPACE_MARKS.filter((mark) => !page.onDemand.includes(mark)), []);
});

test('the package (budget of 16, section 8): a page with one control is under 10% of the interface entry', {
  skip: needsBuild,
  todo: 'not met: the one-control budget is recorded as not met in tests/ui-size-baseline.json and docs/ui/spec/18_as_built.md (size table)',
}, async () => {
  const code = await bundleOneSlider({ minify: true });
  // The interface is two files: the entry and what it shares with the engine.
  const whole = statSync(UI_ENTRY).size + statSync(UI_BASE).size;
  assert.ok(code.length < whole * 0.1, `one control is ${code.length} bytes, ${((code.length / whole) * 100).toFixed(1)}% of ${whole}`);
});

test('core-package-03: npm run types:check passes with both declaration files', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.exports['.'].types, './src/index.d.ts');
  assert.equal(Object.keys(pkg.exports['./ui'])[0], 'types', 'the export "./ui" names its declaration file first');
  assert.equal(pkg.exports['./ui'].types, './src/ui/index.d.ts');
  assert.ok(existsSync(join(ROOT, 'src/ui/index.d.ts')), 'src/ui/index.d.ts exists');
  const run = (command, args) => {
    try {
      execFileSync(command, args, { cwd: ROOT, stdio: 'pipe', encoding: 'utf8' });
    } catch (error) {
      assert.fail(`${[command, ...args].join(' ')} failed:\n${error.stdout ?? ''}${error.stderr ?? ''}`);
    }
  };
  // Both files are what the generator writes now, and a typed consumer of each entry compiles against them.
  run(process.execPath, ['scripts/generate-types.mjs', '--check']);
  run(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', 'tests/types']);
});
