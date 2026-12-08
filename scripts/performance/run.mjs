import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { PNG } from 'pngjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { applyExperiment } from './experiments.mjs';
import { CASES, SCHEMA_VERSION, parseOptions, comparePair } from './core.mjs';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));
const options = parseOptions(process.argv.slice(2));
if (options.help) {
  console.log(`Helios before/after rendering benchmark
  npm run perf:compare -- --baseline <git-ref> --candidate <git-ref|WORKTREE>
  --suite smoke|scale|capacity      default smoke (10k; scale 100k/1m/2m; capacity 5m)
  --cases ${Object.keys(CASES).join(',')}
  --nodes 10000,1000000             overrides suite sizes
  --renderer webgpu|webgl           default webgpu; no fallback
  --repetitions 3 --frames 120 --warmup 30
  --experiment none|discard-vertex|edge-frames|label-atomics
  --edgeDecoration solid|dashed|arrow|dashed-arrow|by-id|state-bits
  --candidateEdgeDecoration solid|dashed|arrow|dashed-arrow|by-id|state-bits
  --candidateNodeShape mapped       Compare an attribute mapper with the reference palette
  --edgeGeometry line|quad --nodeShape circle|square|diamond|triangle|cross|star|wye|by-id|mapped --profile true
  --settleLabels true               Require idle, stable labels before the final screenshot
  --discardOracle true              Same-input WebGPU shader/candidate oracle after timing
  --gpuTiming true                   Benchmark-only weighted, node/main, and AO GPU pass timers
  --width 1280 --height 720 --dpr 1 --seed 1212501065
  --channel chrome --headed true --diagnostics false --timeout 240000
  --output artifacts/performance-comparison/<name>
See scripts/performance/README.md for interpretation and limitations.`);
  process.exit(0);
}

const git = async (...args) => (await exec('git', args, { cwd: root, maxBuffer: 16 * 1024 * 1024 })).stdout.trim();
const digest = (data) => createHash('sha256').update(data).digest('hex');
async function hashTree(directory) {
  const hash = createHash('sha256');
  const visit = async (dir, prefix = '') => {
    for (const name of (await fs.readdir(dir)).sort()) {
      if (['node_modules', '.git', '.DS_Store'].includes(name)) continue;
      const filename = path.join(dir, name);
      const stat = await fs.stat(filename);
      if (stat.isDirectory()) await visit(filename, `${prefix}${name}/`);
      else if (stat.isFile()) {
        hash.update(`${prefix}${name}\0`);
        hash.update(await fs.readFile(filename));
        hash.update('\0');
      }
    }
  };
  await visit(directory);
  return hash.digest('hex');
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const output = path.resolve(root, options.output ?? `artifacts/performance-comparison/${stamp}`);
await fs.mkdir(output, { recursive: true });
if ((await fs.readdir(output)).length) throw new Error(`Output directory must be empty: ${output}`);
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'helios-compare-'));
const servers = [];
const report = { schemaVersion: SCHEMA_VERSION, createdAt: new Date().toISOString(), options,
  machine: { platform: os.platform(), release: os.release(), arch: os.arch(), cpu: os.cpus()[0]?.model,
    logicalCpus: os.cpus().length, totalMemory: os.totalmem(), node: process.version },
  revisions: {}, dependencies: {}, results: [], comparisons: [], failures: [], notes: [
    'Experimental source transformations apply only to the candidate snapshot; see revisions and experiment settings.',
    'Render submission intervals are not GPU pass durations or display presentation times.',
    'Identical source hashes are a control/noise comparison, not an optimization result.',
    'Diagnostics wrap APIs and must be compared only with diagnostics enabled on both sides.',
  ] };
const writeReport = () => fs.writeFile(path.join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);

async function snapshot(side, revision) {
  const directory = path.join(temporary, side);
  await fs.mkdir(directory);
  let commit;
  let dirty = false;
  if (revision === 'WORKTREE') {
    commit = await git('rev-parse', 'HEAD');
    dirty = Boolean(await git('status', '--porcelain', '--', 'src'));
    await fs.cp(path.join(root, 'src'), path.join(directory, 'src'), {
      recursive: true, filter: (filename) => path.basename(filename) !== '.DS_Store',
    });
    await fs.copyFile(path.join(root, 'package.json'), path.join(directory, 'package.json'));
  } else {
    commit = await git('rev-parse', '--verify', `${revision}^{commit}`);
    const archive = path.join(temporary, `${side}.tar`);
    await git('archive', '--format=tar', `--output=${archive}`, commit, 'src', 'package.json');
    await exec('tar', ['-xf', archive, '-C', directory]);
  }
  if (side === 'candidate' && options.experiment !== 'none') {
    await applyExperiment(directory, options.experiment); dirty = true;
  }
  const packageJson = JSON.parse(await fs.readFile(path.join(directory, 'package.json'), 'utf8'));
  report.revisions[side] = { requested: revision, commit, dirty, experiment: side === 'candidate' ? options.experiment : 'none', sourceSha256: await hashTree(path.join(directory, 'src')),
    packageSha256: digest(await fs.readFile(path.join(directory, 'package.json'))),
    dependencies: packageJson.dependencies };
  // Archive the exact inputs, including WORKTREE sources, for later reproduction.
  await exec('tar', ['-cf', path.join(output, `${side}-source.tar`), '-C', directory, 'src', 'package.json']);
  return directory;
}

function pixelDifference(before, after) {
  const a = PNG.sync.read(before);
  const b = PNG.sync.read(after);
  if (a.width !== b.width || a.height !== b.height) return { comparable: false, reason: 'Image sizes differ' };
  let changed = 0;
  let total = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let differs = false;
    for (let channel = 0; channel < 3; channel += 1) {
      const delta = Math.abs(a.data[i + channel] - b.data[i + channel]);
      total += delta;
      if (delta > 8) differs = true;
    }
    if (differs) changed += 1;
  }
  return { comparable: true, channelThreshold: 8, changedPixelFraction: changed / (a.width * a.height),
    meanAbsoluteChannelDifference: total / (a.width * a.height * 3),
    interpretation: 'Diagnostic only; feature correctness still requires the rendering regression suites.' };
}

function imageCoverage(buffer) {
  const png = PNG.sync.read(buffer);
  let nonBackgroundPixels = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    if (Math.abs(png.data[i] - 16) + Math.abs(png.data[i + 1] - 19) + Math.abs(png.data[i + 2] - 26) > 24) {
      nonBackgroundPixels += 1;
    }
  }
  return { nonBackgroundPixels, totalPixels: png.width * png.height };
}

async function runOne(side, server, caseName, nodes, repetition) {
  const id = `${caseName}-${nodes}-r${repetition}-${side}`;
  const record = { id, side, case: caseName, nodes, repetition, status: 'failed' };
  const errors = [];
  let browser;
  let page;
  let timer;
  const log = [];
  try {
    browser = await chromium.launch({
      channel: options.channel === 'chromium' ? undefined : options.channel,
      headless: !options.headed,
      args: options.renderer === 'webgpu' ? [
        '--enable-unsafe-webgpu',
        ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
      ] : [],
    });
    record.browser = browser.version();
    const context = await browser.newContext({ viewport: { width: options.width, height: options.height },
      deviceScaleFactor: options.dpr });
    page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) log.push(`${message.type()}: ${message.text()}`);
      if (message.type() === 'error' && !message.text().includes('favicon.ico')) errors.push(message.text());
    });
    page.setDefaultTimeout(options.timeout);
    const task = async () => {
      const address = server.httpServer.address();
      await page.goto(`http://127.0.0.1:${address.port}/scripts/performance/page.html`);
      await page.waitForFunction(() => typeof window.runBenchmark === 'function');
      const result = await page.evaluate((config) => window.runBenchmark(config), {
        ...options, case: caseName, nodes,
        nodeShape: (side === 'candidate' ? options.candidateNodeShape : null) ?? options.nodeShape,
        edgeDecoration: (side === 'candidate' ? options.candidateEdgeDecoration : null) ?? options.edgeDecoration,
      });
      Object.assign(record, result);
      if (record.status === 'ok') {
        record.contract.browser = record.browser;
        record.contract.hardware = record.hardware;
        const screenshot = await page.screenshot({ path: path.join(output, `${id}.png`), animations: 'disabled' });
        record.screenshot = `${id}.png`;
        record.coverage = imageCoverage(screenshot);
        if (record.coverage.nonBackgroundPixels < 100) throw new Error('Rendered image is blank or nearly blank');
        if (options.discardOracle && side === 'candidate') {
          record.discardOracle = await page.evaluate(() => window.runDiscardOracle());
        }
      }
    };
    await Promise.race([task(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Run timed out after ${options.timeout} ms`)), options.timeout);
    })]);
    if (errors.length) { record.status = 'failed'; record.reason = errors.join('\n'); }
  } catch (error) {
    record.status = 'failed';
    record.reason = error.stack ?? String(error);
    // A timeout may mean the page is unresponsive: avoid another unbounded call.
    if (page && !record.reason.includes('timed out')) {
      try {
        record.failureState = await page.evaluate(() => {
          const h = window.__helios;
          return h ? { nodes: h.network.nodeCount, edges: h.network.edgeCount, pose: h.cameraPose(),
            labels: h.getBehavior('labels')?.getDiagnostics({ includeHistory: false }) } : null;
        });
        await page.screenshot({ path: path.join(output, `${id}-failed.png`), timeout: 5000 });
      } catch { /* Preserve the original failure if diagnostics also fail. */ }
    }
  } finally {
    clearTimeout(timer);
    await browser?.close();
  }
  record.console = log;
  report.results.push(record);
  await writeReport();
  console.log(`${id}: ${record.status}${record.status === 'ok'
    ? `, p95 ${record.metrics.renderIntervalMs.p95.toFixed(2)} ms, completed window ${record.metrics.completedWindowFps.toFixed(1)} ${CASES[caseName].picking ? 'requests/s' : 'frames/s'}`
    : `, ${(record.reason ?? '').slice(0, 240)}`}`);
  return record;
}

try {
  const baseline = await snapshot('baseline', options.baseline);
  const candidate = await snapshot('candidate', options.candidate);
  if (JSON.stringify(report.revisions.baseline.dependencies) !== JSON.stringify(report.revisions.candidate.dependencies)) {
    throw new Error('Dependency declarations differ; this renderer-only harness requires a shared dependency environment.');
  }
  const aliases = [];
  for (const name of Object.keys(report.revisions.baseline.dependencies)) {
    const directory = await fs.realpath(path.join(root, 'node_modules', name));
    // The WebGPU declaration package has no JavaScript module to alias.
    const resolved = name === '@webgpu/types' ? null : fileURLToPath(import.meta.resolve(name));
    if (resolved) aliases.push({ find: name, replacement: resolved });
    // helios-network can be npm-linked to the native development checkout.
    // Its npm payload is dist/ plus the manifest.
    const sha256 = name === 'helios-network'
      ? digest((await hashTree(path.join(directory, 'dist'))) + await fs.readFile(path.join(directory, 'package.json'), 'utf8'))
      : await hashTree(directory);
    report.dependencies[name] = { resolved, directory, sha256 };
  }
  report.lockfileSha256 = digest(await fs.readFile(path.join(root, 'package-lock.json')));
  report.harnessSha256 = await hashTree(path.join(root, 'scripts/performance'));
  await fs.cp(path.join(root, 'scripts/performance'), path.join(output, 'harness'), { recursive: true });
  const urls = {};
  for (const [side, directory] of [['baseline', baseline], ['candidate', candidate]]) {
    const server = await createServer({
      configFile: false, root, cacheDir: path.join(temporary, `${side}-vite-cache`), logLevel: 'error',
      resolve: { preserveSymlinks: true, alias: [
        { find: '@helios-benchmark-source', replacement: path.join(directory, 'src/index.js') },
        { find: '@helios-benchmark-internal', replacement: path.join(directory, 'src') }, ...aliases,
      ] },
      optimizeDeps: { noDiscovery: true, include: [], exclude: Object.keys(report.dependencies) },
      esbuild: { target: 'esnext' }, worker: { format: 'es' }, assetsInclude: ['**/*.wasm'],
      server: { host: '127.0.0.1', port: 0, strictPort: false, fs: { allow: [root, temporary,
        ...Object.values(report.dependencies).map((dependency) => dependency.directory)] } },
    });
    await server.listen();
    servers.push(server);
    urls[side] = server;
  }
  report.controlComparison = report.revisions.baseline.sourceSha256 === report.revisions.candidate.sourceSha256;
  await writeReport();
  console.log(`Results: ${output}\n${report.controlComparison ? 'CONTROL comparison: identical sources.' : 'Comparing different source snapshots.'}`);
  for (const nodes of options.nodes) {
    for (const caseName of options.cases) {
      for (let repetition = 1; repetition <= options.repetitions; repetition += 1) {
        const pair = {};
        for (const side of repetition % 2 ? ['baseline', 'candidate'] : ['candidate', 'baseline']) {
          pair[side] = await runOne(side, urls[side], caseName, nodes, repetition);
        }
        const comparison = { case: caseName, nodes, repetition, ...comparePair(pair.baseline, pair.candidate) };
        if (comparison.comparable && pair.baseline.screenshot && pair.candidate.screenshot) {
          comparison.pixels = pixelDifference(await fs.readFile(path.join(output, pair.baseline.screenshot)),
            await fs.readFile(path.join(output, pair.candidate.screenshot)));
        }
        report.comparisons.push(comparison);
        await writeReport();
      }
    }
  }
  const lines = ['# Helios rendering comparison', '',
    report.controlComparison ? '**Control comparison: identical source snapshots. No optimization speedup claim.**' : 'Candidate comparison; review correctness before interpreting timings.',
    '', `Baseline: \`${report.revisions.baseline.commit}\``,
    `Candidate: \`${report.revisions.candidate.commit}\`${report.revisions.candidate.dirty ? ' + local source changes' : ''}`,
    '', 'Negative timing change means less time. Frame submission cadence may be display-limited.',
    'CPU submission excludes work outside renderer.render. End-of-window queue drain is not a GPU pass timer.',
    'For picking cases a step is one request; label-driven extra main renders are counted separately.',
    '', '| Case | Nodes | Valid pairs | Median completed-window time/requested step change | Median p95 interval change | Median CPU p50 change |',
    '| --- | ---: | ---: | ---: | ---: | ---: |'];
  for (const nodes of options.nodes) for (const caseName of options.cases) {
    const rows = report.comparisons.filter((row) => row.case === caseName && row.nodes === nodes && row.comparable);
    const median = (field) => rows.length && rows.every((row) => row[field] != null)
      ? rows.map((row) => row[field]).sort((a, b) => a - b)[Math.ceil(rows.length / 2) - 1] : null;
    const format = (value) => value == null ? 'n/a' : `${Number(value).toFixed(2)}%`;
    lines.push(`| ${caseName} | ${nodes.toLocaleString('en-US')} | ${rows.length}/${options.repetitions} | ${format(median('completedWindowChangePercent'))} | ${format(median('p95IntervalChangePercent'))} | ${format(median('cpuSubmissionChangePercent'))} |`);
  }
  if (options.cases.some((name) => CASES[name].picking)) {
    lines.push('', 'Scripted picking request latency (includes tracking submission; not OS pointer-event latency):', '',
      '| Case | Nodes | Valid pairs | Request p50 change | Request p95 change | Readback p50 change | Tracking submission p50 change |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const nodes of options.nodes) for (const caseName of options.cases.filter((name) => CASES[name].picking)) {
      const rows = report.comparisons.filter((row) => row.case === caseName && row.nodes === nodes && row.comparable);
      const values = ['pickingRequestP50ChangePercent', 'pickingRequestP95ChangePercent',
        'pickingReadbackP50ChangePercent', 'trackingSubmitP50ChangePercent'].map((field) => {
        if (!rows.length || rows.some((row) => row[field] == null)) return 'n/a';
        const value = rows.map((row) => row[field]).sort((a, b) => a - b)[Math.ceil(rows.length / 2) - 1];
        return `${value.toFixed(2)}%`;
      });
      lines.push(`| ${caseName} | ${nodes.toLocaleString('en-US')} | ${rows.length}/${options.repetitions} | ${values.join(' | ')} |`);
    }
  }
  const unsuccessful = report.results.filter((row) => row.status !== 'ok');
  lines.push('', `Runs: ${report.results.length}; unsuccessful: ${unsuccessful.length}.`,
    'Raw samples, configuration, hardware, diagnostics, failure reasons, and image differences are in report.json.',
    'PNG captures and exact source/harness snapshots are retained alongside this report.',
    'Three repetitions are exploratory; use at least five paired repetitions and repeat another session for decisions.', '');
  for (const row of unsuccessful) lines.push(`- ${row.id}: ${row.status}: ${(row.reason ?? '').split('\n')[0]}`);
  await fs.writeFile(path.join(output, 'summary.md'), lines.join('\n'));
  await writeReport();
  if (unsuccessful.length || report.comparisons.some((row) => !row.comparable)) process.exitCode = 1;
} catch (error) {
  report.failures.push(error.stack ?? String(error));
  await writeReport();
  console.error(error);
  process.exitCode = 1;
} finally {
  for (const server of servers) await server.close();
  await fs.rm(temporary, { recursive: true, force: true });
}
