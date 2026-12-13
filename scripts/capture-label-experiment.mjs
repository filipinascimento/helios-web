import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cp,
  mkdir,
  readFile,
  readdir,
  stat,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUTPUT_ROOT = 'artifacts/label-experiments';
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

const SNAPSHOT_PATHS = Object.freeze([
  '.gitignore',
  'AGENTS.md',
  'CHANGES.md',
  'Future/google_maps_label_system_redesign_plan.md',
  'Future/labels_3d_temporal_coherence_experiment_log.md',
  'Future/labels_3d_temporal_coherence_performance_plan.md',
  'Future/labels_stability_handoff.md',
  'docs/README.md',
  'docs/UI.md',
  'docs/webgpu-label-reducer-spike.md',
  'docs/webgpu-storage-buffers.md',
  'package-lock.json',
  'package.json',
  'playwright.config.js',
  'scripts/benchmark-label-reduction.mjs',
  'scripts/benchmark-label-sparse-quality.mjs',
  'scripts/capture-label-experiment.mjs',
  'scripts/compare-label-experiment-results.mjs',
  'scripts/profile-1m-webgpu.mjs',
  'scripts/run-label-experiment-stage.mjs',
  'scripts/run-performance-history.mjs',
  'src/Helios.js',
  'src/behaviors/LabelsBehavior.js',
  'src/labels',
  'src/rendering/engine/GraphLayer.js',
  'src/rendering/engine/GraphLayerWebGL.js',
  'src/rendering/engine/GraphLayerWebGPU.js',
  'src/rendering/engine/RenderTargetPool.js',
  'src/rendering/engine/WebGPUDevice.js',
  'src/scheduler/Scheduler.js',
  // The interface since 0.13: the class, and the panel schemas of the deprecated layer (the 0.12 paths
  // `src/ui/HeliosUI.js` and `src/ui/panels/panelSchema.js` are re-exports of these).
  'src/ui/workspace/HeliosUI.js',
  'src/ui/compat/panelSchemas.js',
  'tests/fixtures/demo.html',
  'tests/fixtures/harness.js',
  'tests/helpers/labelExperimentHarness.js',
  'tests/helpers/labelInteractionTrace.js',
  'tests/heliosLabelHost.test.js',
  'tests/hover-label-forced-overlay.spec.js',
  'tests/labelArchitecture.test.js',
  'tests/labelCanonicalSystem.test.js',
  'tests/label-experiment-harness.spec.js',
  'tests/labelExperimentConfig.test.js',
  'tests/labelInteractionTrace.test.js',
  'tests/labelRenderResources.test.js',
  'tests/labelStageTimings.test.js',
  'tests/labelSystemOrchestration.test.js',
  'tests/labelTemporalMetrics.test.js',
  'tests/labelTransitionCore.test.js',
  'tests/labels-interaction-continuity.spec.js',
  'tests/labels-overlay.spec.js',
  'tests/labels-ui.spec.js',
  'tests/labelsBehavior.test.js',
  'tests/labelsUiSchema.test.js',
  'tests/renderLifecycle.test.js',
  'tests/svgLabelRenderer.test.js',
  'tests/webGpuLabelCandidateReducer.perf.spec.js',
  'tests/webGpuLabelCandidateReducer.spec.js',
  'tests/webGpuLabelCandidateReducer.test.js',
]);

function parseArguments(argv) {
  const result = {
    id: null,
    phase: null,
    note: null,
    outputRoot: DEFAULT_OUTPUT_ROOT,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const value = argv[index + 1];
    if (token === '--id') result.id = value;
    else if (token === '--phase') result.phase = value;
    else if (token === '--note') result.note = value;
    else if (token === '--output-root') result.outputRoot = value;
    else throw new Error(`Unknown argument: ${token}`);
    index += 1;
  }
  if (!result.id || !ID_PATTERN.test(result.id)) {
    throw new Error('--id is required and must match [a-z0-9][a-z0-9._-]*');
  }
  return result;
}

function git(args, fallback = null) {
  try {
    return execFileSync('git', args, {
      cwd: REPOSITORY_ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    }).trimEnd();
  } catch (error) {
    if (fallback !== null) return fallback;
    throw error;
  }
}

async function pathExists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function collectFiles(relativePath) {
  const absolutePath = path.join(REPOSITORY_ROOT, relativePath);
  if (!await pathExists(absolutePath)) return [];
  const details = await stat(absolutePath);
  if (details.isFile()) return [relativePath];
  if (!details.isDirectory()) return [];
  const entries = await readdir(absolutePath, { withFileTypes: true });
  const nested = await Promise.all(entries
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => collectFiles(path.join(relativePath, entry.name))));
  return nested.flat();
}

async function sha256(filePath) {
  const contents = await readFile(filePath);
  return {
    bytes: contents.byteLength,
    sha256: createHash('sha256').update(contents).digest('hex'),
  };
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const outputRoot = path.resolve(REPOSITORY_ROOT, options.outputRoot);
  const snapshotRoot = path.join(outputRoot, options.id);
  if (await pathExists(snapshotRoot)) {
    throw new Error(`Refusing to overwrite existing snapshot: ${snapshotRoot}`);
  }

  const sourceRoot = path.join(snapshotRoot, 'source');
  await mkdir(sourceRoot, { recursive: true });

  const relativeFiles = [...new Set((await Promise.all(
    SNAPSHOT_PATHS.map((relativePath) => collectFiles(relativePath)),
  )).flat())].sort();
  const files = [];
  for (const relativePath of relativeFiles) {
    const sourcePath = path.join(REPOSITORY_ROOT, relativePath);
    const destinationPath = path.join(sourceRoot, relativePath);
    await mkdir(path.dirname(destinationPath), { recursive: true });
    await cp(sourcePath, destinationPath, {
      force: false,
      preserveTimestamps: true,
      errorOnExist: true,
    });
    files.push({ path: relativePath, ...await sha256(sourcePath) });
  }

  const gitStatus = git(['status', '--short'], 'unavailable');
  const gitDiff = git(['diff', '--binary'], 'unavailable');
  const manifest = {
    schema: 'helios-web.label-experiment-snapshot.v1',
    id: options.id,
    phase: options.phase,
    note: options.note,
    capturedAt: new Date().toISOString(),
    repositoryRoot: REPOSITORY_ROOT,
    git: {
      branch: git(['branch', '--show-current'], 'unavailable'),
      revision: git(['rev-parse', 'HEAD'], 'unavailable'),
      statusSha256: createHash('sha256').update(gitStatus).digest('hex'),
      diffSha256: createHash('sha256').update(gitDiff).digest('hex'),
    },
    runtime: {
      node: process.version,
      platform: process.platform,
      architecture: process.arch,
      cpuModel: os.cpus()[0]?.model ?? null,
      cpuCount: os.cpus().length,
      totalMemoryBytes: os.totalmem(),
    },
    files,
  };

  await Promise.all([
    writeFile(path.join(snapshotRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`),
    writeFile(path.join(snapshotRoot, 'git-status.txt'), `${gitStatus}\n`),
    writeFile(path.join(snapshotRoot, 'tracked-working-tree.patch'), `${gitDiff}\n`),
  ]);
  process.stdout.write(`${JSON.stringify({
    snapshotRoot,
    fileCount: files.length,
    manifest: path.join(snapshotRoot, 'manifest.json'),
  }, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error?.stack ?? error}\n`);
  process.exitCode = 1;
});
