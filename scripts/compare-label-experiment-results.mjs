import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArguments(argv) {
  const options = {
    snapshot: null,
    stage: 'browser-static-chromium',
    baselineRuns: [],
    candidateRuns: [],
    artifactRoot: 'artifacts/label-experiments',
    outputId: 'comparison',
  };
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (key === '--snapshot') options.snapshot = value;
    else if (key === '--stage') options.stage = value;
    else if (key === '--baseline-runs') options.baselineRuns = String(value).split(',').filter(Boolean);
    else if (key === '--candidate-runs') options.candidateRuns = String(value).split(',').filter(Boolean);
    else if (key === '--artifact-root') options.artifactRoot = value;
    else if (key === '--output-id') options.outputId = value;
    else throw new Error(`Unknown argument: ${key}`);
  }
  if (!options.snapshot) throw new Error('--snapshot is required');
  if (options.baselineRuns.length === 0) throw new Error('--baseline-runs is required');
  if (options.candidateRuns.length === 0) throw new Error('--candidate-runs is required');
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(options.outputId)) throw new Error('Invalid --output-id');
  return options;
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

function stripAnsi(value) {
  return String(value).replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
}

function parseMetricLines(stdout) {
  const result = {};
  for (const rawLine of stripAnsi(stdout).split(/\r?\n/)) {
    const marker = rawLine.match(/(LABEL_[A-Z0-9_-]+)\s+(\{.*\})\s*$/);
    if (!marker) continue;
    try {
      result[marker[1]] = JSON.parse(marker[2]);
    } catch (error) {
      throw new Error(`Cannot parse ${marker[1]} metric JSON: ${error.message}`);
    }
  }
  return result;
}

function flattenNumbers(value, prefix = '', output = {}) {
  if (Number.isFinite(value)) {
    output[prefix] = Number(value);
    return output;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return output;
  for (const [key, child] of Object.entries(value)) {
    flattenNumbers(child, prefix ? `${prefix}.${key}` : key, output);
  }
  return output;
}

function quantile(sorted, fraction) {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

function summarize(values) {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (sorted.length === 0) return null;
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  const variance = sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length;
  return {
    count: sorted.length,
    median: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    p99: quantile(sorted, 0.99),
    min: sorted[0],
    max: sorted.at(-1),
    mean,
    standardDeviation: Math.sqrt(variance),
    coefficientOfVariation: mean === 0 ? (variance === 0 ? 0 : null) : Math.sqrt(variance) / Math.abs(mean),
  };
}

async function readArm(snapshotRoot, stage, runIds) {
  const runs = [];
  for (const runId of runIds) {
    const filePath = path.join(snapshotRoot, 'results', `${stage}.${runId}.json`);
    const record = JSON.parse(await readFile(filePath, 'utf8'));
    runs.push({
      runId,
      file: path.relative(snapshotRoot, filePath),
      exitCode: record.exitCode,
      durationMs: record.durationMs,
      stdoutSha256: record.stdoutSha256,
      environment: record.command?.environment ?? {},
      metrics: parseMetricLines(record.stdout),
    });
  }
  return runs;
}

function summarizeArm(runs) {
  const byMetric = new Map();
  for (const run of runs) {
    for (const [scenario, payload] of Object.entries(run.metrics)) {
      for (const [field, value] of Object.entries(flattenNumbers(payload))) {
        const key = `${scenario}.${field}`;
        if (!byMetric.has(key)) byMetric.set(key, []);
        byMetric.get(key).push(value);
      }
    }
  }
  return Object.fromEntries([...byMetric].sort(([left], [right]) => left.localeCompare(right))
    .map(([key, values]) => [key, summarize(values)]));
}

function comparisonRows(baseline, candidate) {
  return Object.keys(baseline)
    .filter((key) => candidate[key])
    .sort()
    .map((key) => {
      const baselineMedian = baseline[key].median;
      const candidateMedian = candidate[key].median;
      const delta = candidateMedian - baselineMedian;
      return {
        metric: key,
        baseline: baseline[key],
        candidate: candidate[key],
        medianDelta: delta,
        medianDeltaFraction: baselineMedian === 0 ? null : delta / Math.abs(baselineMedian),
      };
    });
}

const REPORT_FIELDS = [
  '.maximumReleaseSettleMs',
  '.temporal.meanOccupancy',
  '.temporal.meanTargetCoverage',
  '.temporal.totalFlickerCycles',
  '.temporal.slotSwitchCount',
  '.temporal.synchronization.falseBatchRatio',
  '.temporal.synchronization.rolling.25ms.maximumEdges',
  '.temporal.synchronization.rolling.50ms.maximumEdges',
  '.temporal.synchronization.rolling.100ms.maximumEdges',
  '.temporal.deadlineLateness.p95Ms',
  '.temporal.deadlineLateness.maxMs',
  '.maximumPostReleaseReplacements',
  '.activeChangedIntervalFraction',
];

function format(value) {
  if (value == null || !Number.isFinite(value)) return 'n/a';
  return Math.abs(value) >= 100 ? value.toFixed(1) : value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

function markdownReport(report) {
  const selected = report.comparisons.filter((row) => (
    REPORT_FIELDS.some((suffix) => row.metric.endsWith(suffix))
  ));
  const lines = [
    '# Label experiment comparison',
    '',
    `Snapshot: \`${report.snapshotId}\``,
    '',
    `Stage: \`${report.stage}\``,
    '',
    `Validity: **${report.valid ? 'valid' : 'invalid'}**`,
    '',
    '| Metric | Baseline median | Candidate median | Delta | Delta % |',
    '| --- | ---: | ---: | ---: | ---: |',
  ];
  for (const row of selected) {
    lines.push(`| ${row.metric} | ${format(row.baseline.median)} | ${format(row.candidate.median)} | ${format(row.medianDelta)} | ${row.medianDeltaFraction == null ? 'n/a' : `${format(row.medianDeltaFraction * 100)}%`} |`);
  }
  lines.push('', 'A positive delta is not universally good or bad; interpret it according to the metric.', '');
  if (report.invalidReasons.length > 0) {
    lines.push('Invalid reasons:', '');
    for (const reason of report.invalidReasons) lines.push(`- ${reason}`);
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const snapshotRoot = path.resolve(REPOSITORY_ROOT, options.artifactRoot, options.snapshot);
  const manifest = JSON.parse(await readFile(path.join(snapshotRoot, 'manifest.json'), 'utf8'));
  const baselineRuns = await readArm(snapshotRoot, options.stage, options.baselineRuns);
  const candidateRuns = await readArm(snapshotRoot, options.stage, options.candidateRuns);
  const invalidReasons = [];
  for (const run of [...baselineRuns, ...candidateRuns]) {
    if (run.exitCode !== 0) invalidReasons.push(`${run.runId} exited ${run.exitCode}`);
    if (Object.keys(run.metrics).length === 0) invalidReasons.push(`${run.runId} emitted no LABEL_* metrics`);
  }
  const baseline = summarizeArm(baselineRuns);
  const candidate = summarizeArm(candidateRuns);
  const report = {
    schema: 'helios-web.label-experiment-comparison.v1',
    snapshotId: manifest.id,
    revision: manifest.git?.revision ?? null,
    stage: options.stage,
    generatedAt: new Date().toISOString(),
    valid: invalidReasons.length === 0,
    invalidReasons,
    baselineRuns,
    candidateRuns,
    summaries: { baseline, candidate },
    comparisons: comparisonRows(baseline, candidate),
  };
  const resultRoot = path.join(snapshotRoot, 'results');
  await mkdir(resultRoot, { recursive: true });
  const jsonPath = path.join(resultRoot, `${options.outputId}.json`);
  const markdownPath = path.join(resultRoot, `${options.outputId}.md`);
  for (const outputPath of [jsonPath, markdownPath]) {
    if (await exists(outputPath)) throw new Error(`Refusing to overwrite comparison: ${outputPath}`);
  }
  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(markdownPath, markdownReport(report));
  process.stdout.write(`${path.relative(REPOSITORY_ROOT, jsonPath)}\n${path.relative(REPOSITORY_ROOT, markdownPath)}\n`);
  if (!report.valid) process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`${error?.stack ?? error}\n`);
  process.exitCode = 1;
});
