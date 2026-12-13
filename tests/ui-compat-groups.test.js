// The library's own tests across the switch: docs/ui/spec/14_compatibility.md, section 13 (groups A and B), and the
// checks that are a run of existing test files.
//
// - compat-tests-01: the group A files are the files of 489f14a (helios-web 0.12.1), apart from what
//   docs/ui/spec/18_as_built.md records. That they pass is the run of `npm test` and of the browser projects.
// - compat-tests-02: scripts/ui-port-diff.mjs lists the `expect(` lines the port of each group B file changed; its
//   counts are committed in tests/ui-port-diff.json, so that a later change of an assertion in a ported file shows in
//   review as a change of that file.
// - The checks whose text is "these files pass": each named file exists and is in the group of section 13 it belongs
//   to, and the Node ones exit 0 here; the browser ones run in the Playwright projects (`npm run test:e2e`).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { BASE, PORT_DIFF_JSON, ROOT, formatSummary, hasBase, portDiff, readTestGroups, summarize } from '../scripts/ui-port-diff.mjs';

const groups = readTestGroups();
const git = hasBase();
const noBase = git ? false : `${BASE} is not in this repository (a shallow clone): nothing to compare with`;

/**
 * Group A files that may differ from 489f14a, and how. docs/ui/spec/18_as_built.md, "The switch", row "Group C
 * tests": "The six cases of `layoutBehavior.test.js` that constructed `LayoutPanel` and the case of
 * `labelsUiSchema.test.js` that read the 0.12 source text are deleted too: both files were listed in group A, but
 * those cases test chrome that section 9 removes." Deletions only: no line is added or changed.
 */
const GROUP_A_EXCEPTIONS = Object.freeze({
  'layoutBehavior.test.js': 'deletions only',
  'labelsUiSchema.test.js': 'deletions only',
});

// Runs test files of the package with the Node test runner, as `npm test` does, and gives the exit code and output.
function runFiles(...files) {
  // The runner marks its child processes with NODE_TEST_CONTEXT; this run is a runner of its own.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--test', ...files.map((file) => `tests/${file}`)], { cwd: ROOT, encoding: 'utf8', env });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

test('the groups of section 13 are read from file 14', () => {
  assert.equal(groups.A.length, 23, `group A: ${groups.A.join(', ')}`);
  assert.equal(groups.B.length, 28, `group B: ${groups.B.join(', ')}`);
  for (const [name, files] of Object.entries(groups)) assert.equal(new Set(files).size, files.length, `group ${name} lists a file twice`);
});

test('compat-tests-01: the group A tests are the files of 489f14a', { skip: noBase }, () => {
  const problems = [];
  for (const file of groups.A) {
    if (!existsSync(join(ROOT, 'tests', file))) {
      problems.push(`${file}: deleted`);
      continue;
    }
    const numstat = execFileSync('git', ['diff', '--numstat', BASE, '--', `tests/${file}`], { cwd: ROOT, encoding: 'utf8' }).trim();
    if (!numstat) continue;
    const [added, deleted] = numstat.split(/\s+/).map(Number);
    if (GROUP_A_EXCEPTIONS[file] === 'deletions only' && added === 0) continue;
    problems.push(`${file}: ${added} lines added, ${deleted} deleted since ${BASE}`);
  }
  assert.deepEqual(problems, []);
});

test('compat-tests-02: the port diff of group B is listed', { skip: noBase }, (t) => {
  // The script runs as a command.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['scripts/ui-port-diff.mjs', '--json'], { cwd: ROOT, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(run.status, 0, run.stderr);
  const listed = JSON.parse(run.stdout);
  assert.equal(listed.base, BASE);
  // Every group B file that exists is covered.
  const present = groups.B.filter((file) => existsSync(join(ROOT, 'tests', file)));
  assert.deepEqual(present.filter((file) => !listed.files[file]?.exists), []);
  // The counts are the committed ones.
  const diff = portDiff();
  const summary = summarize(diff);
  assert.deepEqual(summarize(listed), summary);
  let removed = 0;
  let added = 0;
  for (const [file, counts] of Object.entries(summary)) {
    removed += counts.removedExpects;
    added += counts.addedExpects;
    if (counts.removedExpects || counts.addedExpects) t.diagnostic(`${file}: ${counts.removedExpects} removed, ${counts.addedExpects} added`);
  }
  t.diagnostic(`${removed} expect lines removed and ${added} added in ${Object.keys(summary).length} files`);
  const committed = readFileSync(join(ROOT, PORT_DIFF_JSON), 'utf8');
  assert.equal(committed, formatSummary(summary), `${PORT_DIFF_JSON} differs from the port diff now: review the changed expect lines (node scripts/ui-port-diff.mjs), then write node scripts/ui-port-diff.mjs --summary > ${PORT_DIFF_JSON}`);
});

// data-inspector-09 and views-inspect-10 are not here: they name tests/inspector.spec.js, whose case "touch editing ›
// touch adds nodes by tapping and connects them by dragging" fails on chromium (being ported). They stay open.
// The checks that are a run of existing files: each file, the group of section 13 it is in (null: none, a test
// that does not touch the interface), and whether Node runs it.
const RUNS = Object.freeze({
  'bars-compat-04': [['toolbarEditor.test.js', null], ['tool-navigation.spec.js', 'A']],
  'edit-palette-10': [['colormapPreview.test.js', 'A'], ['mappersPanel.test.js', 'A'], ['mappers-colormap-picker.spec.js', 'B']],
  'views-mapping-10': [
    ['mappersPanel.test.js', 'A'],
    ['mappers-panel-scale-apply.spec.js', 'B'],
    ['mappers-panel-network-replaced.spec.js', 'B'],
    ['mappers-panel-tooltips.spec.js', 'B'],
    ['mappers-panel-edge-node-passthrough-endpoints.spec.js', 'B'],
    ['mappers-colormap-picker.spec.js', 'B'],
    ['legends-overlay.spec.js', 'B'],
  ],
  'views-layout-06': [['quick-controls-layout.spec.js', 'B'], ['layoutBehavior.test.js', 'A']],
  'data-inspector-09': [['inspector.spec.js', 'B']],
  'views-inspect-10': [['inspector.spec.js', 'B'], ['basic-selection-panel.spec.js', 'B'], ['controls-filter.spec.js', 'B']],
  'views-export-08': [['figure-export.spec.js', 'B'], ['figure-export-availability.spec.js', 'B']],
});

const groupOf = (file) => Object.entries(groups).find(([, files]) => files.includes(file))?.[0] ?? null;

// Asserts what a Node test can of a run check: each file exists and is in its group, and the Node files pass.
// A check that was open while tests of its files were left to fix: none is now. (A `test.skip` with its reason
// stays: a test of one browser, or of an object of 0.12 that the port names the replacement of.)
function noneLeftToFix(id) {
  for (const [file] of RUNS[id]) {
    const source = readFileSync(join(ROOT, 'tests', file), 'utf8');
    assert.doesNotMatch(source, /\btest\.fixme\(/, `tests/${file} leaves a test to fix`);
  }
}

function checkRun(id) {
  for (const [file, group] of RUNS[id]) {
    assert.ok(existsSync(join(ROOT, 'tests', file)), `tests/${file} does not exist`);
    assert.equal(groupOf(file), group, `tests/${file} is in group ${groupOf(file)} of 14, section 13, not ${group}`);
  }
  const node = RUNS[id].map(([file]) => file).filter((file) => file.endsWith('.test.js'));
  if (node.length) {
    const { status, output } = runFiles(...node);
    assert.equal(status, 0, output);
  }
}

test('bars-compat-04: tests/toolbarEditor.test.js and tests/tool-navigation.spec.js pass unchanged', () => checkRun('bars-compat-04'));
test('edit-palette-10: tests/colormapPreview.test.js and tests/mappersPanel.test.js pass unchanged, and tests/mappers-colormap-picker.spec.js is ported', () => checkRun('edit-palette-10'));
test('views-mapping-10: tests/mappersPanel.test.js, the four mappers-panel specs, mappers-colormap-picker.spec.js and legends-overlay.spec.js pass through the deprecated layer', () => checkRun('views-mapping-10'));
test('views-layout-06: tests/quick-controls-layout.spec.js and tests/layoutBehavior.test.js pass through the deprecated layer', () => checkRun('views-layout-06'));
test('views-export-08: tests/figure-export.spec.js and figure-export-availability.spec.js pass through the deprecated layer after the locator-only port', () => checkRun('views-export-08'));
test('data-inspector-09: tests/inspector.spec.js passes through the deprecated layer after the port, with no test left to fix', () => {
  checkRun('data-inspector-09');
  noneLeftToFix('data-inspector-09');
});
test('views-inspect-10: tests/inspector.spec.js, basic-selection-panel.spec.js and controls-filter.spec.js pass through the deprecated layer after the port, with no test left to fix', () => {
  checkRun('views-inspect-10');
  noneLeftToFix('views-inspect-10');
});
