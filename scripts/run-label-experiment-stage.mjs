import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdir,
  readFile,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_ARTIFACT_ROOT = 'artifacts/label-experiments';
const MAX_CAPTURE_BYTES = 32 * 1024 * 1024;

const UNIT_TESTS = Object.freeze([
  'tests/heliosLabelHost.test.js',
  'tests/labelArchitecture.test.js',
  'tests/labelCanonicalSystem.test.js',
  'tests/labelExperimentConfig.test.js',
  'tests/labelInteractionTrace.test.js',
  'tests/labelRenderResources.test.js',
  'tests/labelStageTimings.test.js',
  'tests/labelSystemOrchestration.test.js',
  'tests/labelTemporalMetrics.test.js',
  'tests/labelTransitionCore.test.js',
  'tests/labelsBehavior.test.js',
  'tests/labelsUiSchema.test.js',
  'tests/renderLifecycle.test.js',
  'tests/svgLabelRenderer.test.js',
  'tests/webGpuLabelCandidateReducer.test.js',
]);

const BROWSER_TESTS = Object.freeze([
  'tests/label-experiment-harness.spec.js',
  'tests/labels-interaction-continuity.spec.js',
  'tests/hover-label-forced-overlay.spec.js',
  'tests/labels-overlay.spec.js',
]);

function parseArguments(argv) {
  const result = {
    snapshot: null,
    stage: null,
    artifactRoot: DEFAULT_ARTIFACT_ROOT,
    runId: null,
    workers: null,
    experiments: {},
    detailedTimings: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const value = argv[index + 1];
    if (token === '--snapshot') result.snapshot = value;
    else if (token === '--stage') result.stage = value;
    else if (token === '--artifact-root') result.artifactRoot = value;
    else if (token === '--run-id') result.runId = value;
    else if (token === '--workers') result.workers = Number(value);
    else if (token === '--experiment') {
      const separator = String(value ?? '').indexOf('=');
      if (separator <= 0) throw new Error('--experiment requires dimension=value');
      result.experiments[value.slice(0, separator)] = value.slice(separator + 1);
    } else if (token === '--detailed-timings') {
      result.detailedTimings = value === '1' || value === 'true';
    }
    else throw new Error(`Unknown argument: ${token}`);
    index += 1;
  }
  if (!result.snapshot) throw new Error('--snapshot is required');
  if (!['unit', 'cpu', 'browser-chromium', 'browser-static-chromium'].includes(result.stage)) {
    throw new Error('--stage must be unit, cpu, browser-chromium, or browser-static-chromium');
  }
  if (result.runId != null && !/^[a-z0-9][a-z0-9._-]*$/.test(result.runId)) {
    throw new Error('--run-id must match [a-z0-9][a-z0-9._-]*');
  }
  if (result.workers != null && (!Number.isSafeInteger(result.workers) || result.workers <= 0)) {
    throw new Error('--workers must be a positive integer');
  }
  return result;
}

async function exists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

function sha256(contents) {
  return createHash('sha256').update(contents).digest('hex');
}

function commandFor(stage, resultRoot, options) {
  if (stage === 'unit') {
    return {
      executable: process.execPath,
      args: ['--test', ...UNIT_TESTS],
      env: {},
      generatedFiles: [],
    };
  }
  if (stage === 'cpu') {
    const output = path.join(
      resultRoot,
      options.runId ? `cpu-reduction.${options.runId}.json` : 'cpu-reduction.json',
    );
    return {
      executable: process.execPath,
      args: ['--expose-gc', 'scripts/benchmark-label-reduction.mjs'],
      env: {
        HELIOS_LABEL_PERF_COUNTS: '10000,65536,100000,1000000',
        HELIOS_LABEL_PERF_RUNS: '5',
        HELIOS_LABEL_PERF_WARMUP_RUNS: '2',
        HELIOS_LABEL_PERF_OUTPUT: output,
      },
      generatedFiles: [output],
    };
  }
  const traceRoot = path.join(resultRoot, 'traces', options.runId ?? 'default');
  return {
    executable: path.join(REPOSITORY_ROOT, 'node_modules', '.bin', 'playwright'),
    args: [
      'test',
      ...BROWSER_TESTS,
      '--project=chromium',
      '--reporter=line',
      ...(stage === 'browser-static-chromium' ? ['--grep-invert=running layout'] : []),
      ...(options.workers == null ? [] : [`--workers=${options.workers}`]),
    ],
    env: {
      HELIOS_LABEL_TRACE_DIR: traceRoot,
      ...(Object.keys(options.experiments).length
        ? { HELIOS_LABEL_EXPERIMENTS: JSON.stringify(options.experiments) }
        : {}),
      ...(options.detailedTimings ? { HELIOS_LABEL_DETAILED_TIMINGS: '1' } : {}),
    },
    generatedFiles: [
      'continuous-rotate',
      'rotate-bursts',
      'shift-pan',
      'wheel-zoom',
      'layout-stop',
      'hover-static',
    ].map((name) => path.join(traceRoot, `${name}.json`)),
  };
}

async function run(command) {
  const startedAt = new Date();
  const startedNs = process.hrtime.bigint();
  const stdout = [];
  const stderr = [];
  let capturedBytes = 0;
  const child = spawn(command.executable, command.args, {
    cwd: REPOSITORY_ROOT,
    env: { ...process.env, ...command.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const capture = (chunks, output, chunk) => {
    output.write(chunk);
    if (capturedBytes >= MAX_CAPTURE_BYTES) return;
    const remaining = MAX_CAPTURE_BYTES - capturedBytes;
    const kept = chunk.byteLength <= remaining ? chunk : chunk.subarray(0, remaining);
    chunks.push(kept);
    capturedBytes += kept.byteLength;
  };
  child.stdout.on('data', (chunk) => capture(stdout, process.stdout, chunk));
  child.stderr.on('data', (chunk) => capture(stderr, process.stderr, chunk));
  const exit = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  return {
    startedAt: startedAt.toISOString(),
    completedAt: new Date().toISOString(),
    durationMs: Number(process.hrtime.bigint() - startedNs) / 1e6,
    exitCode: exit.code,
    signal: exit.signal,
    stdout: Buffer.concat(stdout).toString('utf8'),
    stderr: Buffer.concat(stderr).toString('utf8'),
    outputTruncated: capturedBytes >= MAX_CAPTURE_BYTES,
  };
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const snapshotRoot = path.resolve(REPOSITORY_ROOT, options.artifactRoot, options.snapshot);
  const manifestPath = path.join(snapshotRoot, 'manifest.json');
  if (!await exists(manifestPath)) throw new Error(`Missing snapshot manifest: ${manifestPath}`);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const resultRoot = path.join(snapshotRoot, 'results');
  const resultName = options.runId ? `${options.stage}.${options.runId}` : options.stage;
  const resultPath = path.join(resultRoot, `${resultName}.json`);
  if (await exists(resultPath)) throw new Error(`Refusing to overwrite stage result: ${resultPath}`);
  await mkdir(resultRoot, { recursive: true });

  const command = commandFor(options.stage, resultRoot, options);
  const outcome = await run(command);
  const generatedFiles = [];
  for (const generatedPath of command.generatedFiles) {
    if (!await exists(generatedPath)) continue;
    const contents = await readFile(generatedPath);
    generatedFiles.push({
      path: path.relative(snapshotRoot, generatedPath),
      bytes: contents.byteLength,
      sha256: sha256(contents),
    });
  }
  const record = {
    schema: 'helios-web.label-experiment-stage.v1',
    snapshotId: manifest.id,
    snapshotRevision: manifest.git?.revision ?? null,
    stage: options.stage,
    runId: options.runId,
    command: {
      executable: path.relative(REPOSITORY_ROOT, command.executable) || command.executable,
      args: command.args,
      environment: command.env,
    },
    ...outcome,
    stdoutSha256: sha256(outcome.stdout),
    stderrSha256: sha256(outcome.stderr),
    generatedFiles,
  };
  await writeFile(resultPath, `${JSON.stringify(record, null, 2)}\n`);
  if (outcome.exitCode !== 0) process.exitCode = outcome.exitCode ?? 1;
}

main().catch((error) => {
  process.stderr.write(`${error?.stack ?? error}\n`);
  process.exitCode = 1;
});
