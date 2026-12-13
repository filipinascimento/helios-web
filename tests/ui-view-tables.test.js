// The view tables and their overrides: docs/ui/spec/16_testing.md, section 6.1.
//
// tests/ui-view-tables.json is what scripts/ui-view-tables.mjs extracts from files 11 and 12 now, so the
// specification and the data of tests/ui-generated-views.spec.js cannot drift. Every row is either driven by that
// spec or named in tests/ui-view-overrides.json, with a reason and, where one exists, the hand-written test that
// covers it.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { testTitles } from '../scripts/ui-checks.mjs';
import { ROOT, STATUSES, TABLES_JSON, extractRows, formatRows, rowId, rowMode } from '../scripts/ui-view-tables.mjs';

const committed = readFileSync(join(ROOT, TABLES_JSON), 'utf8');
const rows = JSON.parse(committed);
const overrides = JSON.parse(readFileSync(join(ROOT, 'tests/ui-view-overrides.json'), 'utf8'));
const byId = new Map(rows.map((row) => [rowId(row), row]));
// An override that still drives the row gives the as-built key, default or label (`builtLabel`).
const drives = (entry) => 'key' in entry || 'default' in entry || 'builtLabel' in entry;
const asBuilt = (row, entry) => ({ ...row, ...entry, label: entry.builtLabel ?? row.label });

test('the committed rows are what the script extracts from the specification now', () => {
  assert.equal(committed, formatRows(extractRows()), `${TABLES_JSON} is stale: run node scripts/ui-view-tables.mjs`);
});

test('the tables of the eight views are read, with a view, a tab, a group and a status word', () => {
  const views = new Set(rows.map((row) => row.view));
  assert.deepEqual([...views].sort(), ['analyze', 'data', 'export', 'inspect', 'layout', 'mapping', 'scene', 'workspace']);
  assert.ok(rows.length >= 200, `only ${rows.length} rows`);
  const problems = rows.filter((row) => !row.tab || !row.group || !STATUSES.includes(row.status) || !/^\d\d_.*\.md:\d+$/.test(row.source));
  assert.deepEqual(problems.map((row) => `${row.source}: ${JSON.stringify(row)}`), []);
  // A row is known by its view, tab, group and label: two rows of a group with the same label could not be told apart.
  assert.equal(byId.size, rows.length, 'two rows of one group have the same label');
});

test('every row is driven by the generated test or named in the override file', () => {
  const overridden = new Map(overrides.rows.map((entry) => [rowId(entry), entry]));
  const missing = rows.filter((row) => {
    const entry = overridden.get(rowId(row));
    if (!entry) return !rowMode(row);
    // An override that drives the row with the as-built key or default must leave it drivable.
    if (drives(entry)) return !rowMode(asBuilt(row, entry));
    return false;
  });
  assert.deepEqual(missing.map((row) => `${rowId(row)} (${row.source}, ${row.status}, key "${row.key}")`), []);
});

test('each override names a row of the tables, once, with a reason; a test it names exists with that title', () => {
  const problems = [];
  const seen = new Set();
  const titles = new Map();
  for (const entry of overrides.rows) {
    const id = rowId(entry);
    if (!byId.has(id)) problems.push(`${id}: no row of the tables has this view, tab, group and label`);
    if (seen.has(id)) problems.push(`${id}: listed twice`);
    seen.add(id);
    if (typeof entry.reason !== 'string' || entry.reason.length < 20) problems.push(`${id}: no reason`);
    if ('file' in entry !== 'title' in entry) problems.push(`${id}: a covering test needs both "file" and "title"`);
    if (entry.file) {
      const path = join(ROOT, entry.file);
      if (!existsSync(path)) {
        problems.push(`${id}: ${entry.file} does not exist`);
        continue;
      }
      if (!titles.has(entry.file)) titles.set(entry.file, new Set(testTitles(readFileSync(path, 'utf8'))));
      if (!titles.get(entry.file).has(entry.title)) problems.push(`${id}: ${entry.file} has no test titled "${entry.title}"`);
    }
  }
  assert.deepEqual(problems, []);
});

test('the counts of the rows, by status and by what the generated test does with them', (t) => {
  const overridden = new Map(overrides.rows.map((entry) => [rowId(entry), entry]));
  const counts = new Map();
  for (const row of rows) {
    const entry = overridden.get(rowId(row));
    const mode = entry && !drives(entry) ? 'override' : rowMode(entry ? asBuilt(row, entry) : row);
    const name = `${row.status}: ${mode}`;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const [name, count] of [...counts].sort()) t.diagnostic(`${name}: ${count}`);
  assert.equal([...counts.values()].reduce((sum, count) => sum + count, 0), rows.length);
});
