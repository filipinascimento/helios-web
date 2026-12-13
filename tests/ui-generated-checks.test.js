// Coverage of the checks: docs/ui/spec/16_testing.md, section 3 (rules 1 and 3) and section 6.5.
//
// Every check id of the "Checks" tables of files 01 to 15 is named by a test title, or is listed in
// tests/ui-check-coverage.json: under "coveredBy" with the file and the title of a test that covers it under
// another name, or under "open" with what the missing test does. The open list may only shrink.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { ROOT, namedIds, readChecks, testTitles } from '../scripts/ui-checks.mjs';

const coverage = JSON.parse(readFileSync(join(ROOT, 'tests/ui-check-coverage.json'), 'utf8'));
const checks = readChecks();
const byId = new Map(checks.map((check) => [check.id, check]));
const named = namedIds();

// The size of the open list when it was written. Lower it when checks get tests; it never grows.
const OPEN_LIMIT = 82;

test('the checks tables are read', () => {
  assert.ok(checks.length >= 700, `only ${checks.length} checks`);
  assert.equal(byId.size, checks.length, 'a check id appears twice in the specifications');
});

test('every check is named by a test title, covered by a named test, or open', () => {
  const covered = new Set(Object.keys(coverage.coveredBy));
  const open = new Set(Object.keys(coverage.open));
  const missing = checks.filter((check) => !named.has(check.id) && !covered.has(check.id) && !open.has(check.id));
  assert.deepEqual(missing.map((check) => `${check.id} (${check.file}:${check.line}): ${check.statement}`), []);
});

test('an id listed in the coverage file is a check, is listed once, and is not named by a title yet', () => {
  const problems = [];
  for (const [list, ids] of [['coveredBy', Object.keys(coverage.coveredBy)], ['open', Object.keys(coverage.open)]]) {
    for (const id of ids) {
      if (!byId.has(id)) problems.push(`${list}: ${id} is not a check of the specifications`);
      if (named.has(id)) problems.push(`${list}: ${id} is named by ${named.get(id)[0].file} ("${named.get(id)[0].title}"); remove it from the coverage file`);
    }
  }
  for (const id of Object.keys(coverage.coveredBy)) {
    if (Object.hasOwn(coverage.open, id)) problems.push(`${id} is both covered and open`);
  }
  assert.deepEqual(problems, []);
});

test('each test named under coveredBy exists, with that title', () => {
  const problems = [];
  const titles = new Map();
  for (const [id, { file, title }] of Object.entries(coverage.coveredBy)) {
    const path = join(ROOT, file);
    if (!existsSync(path)) {
      problems.push(`${id}: ${file} does not exist`);
      continue;
    }
    if (!titles.has(file)) titles.set(file, new Set(testTitles(readFileSync(path, 'utf8'))));
    if (!titles.get(file).has(title)) problems.push(`${id}: ${file} has no test titled "${title}"`);
  }
  assert.deepEqual(problems, []);
});

test('every id a test title names is a check of the specifications', () => {
  const unknown = [...named].filter(([id]) => !byId.has(id)).map(([id, where]) => `${id}: ${where[0].file} ("${where[0].title}")`);
  assert.deepEqual(unknown, []);
});

test('the open checks do not grow', (t) => {
  const open = Object.entries(coverage.open);
  const groups = new Map();
  for (const [id, text] of open) {
    const file = byId.get(id)?.file ?? '?';
    if (!groups.has(file)) groups.set(file, []);
    groups.get(file).push(`  ${id}: ${text}`);
  }
  const lines = [...groups].sort(([a], [b]) => a.localeCompare(b)).flatMap(([file, items]) => [`${file} (${items.length})`, ...items]);
  t.diagnostic(`${open.length} open checks of ${checks.length}; ${named.size} ids named by titles; ${Object.keys(coverage.coveredBy).length} covered under another title`);
  for (const line of lines) t.diagnostic(line);
  for (const [id, text] of open) assert.ok(typeof text === 'string' && text.length > 10, `${id} has no description of the missing test`);
  assert.ok(open.length <= OPEN_LIMIT, `the open list grew to ${open.length} (limit ${OPEN_LIMIT}): write the test, or name the test that covers the check`);
});
