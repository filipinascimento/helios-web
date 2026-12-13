#!/usr/bin/env node
// The rows of the view tables of the interface specifications: docs/ui/spec/16_testing.md, section 6.1.
//
//   node scripts/ui-view-tables.mjs           rewrites tests/ui-view-tables.json from files 11 and 12
//   node scripts/ui-view-tables.mjs --check   exits with 1 when the JSON differs from what the files give now
//
// A row is `{ view, tab, group, label, key, default, range, status, source }`: the view and tab ids, the id of the
// group the row is drawn in, the label as the table writes it, the state key (empty when the row names none), the
// Default and Range (or Options) cells as written, the Status word, and `file:line` of the row.
//
// The module exports the parser and the helpers that tests/ui-view-tables.test.js and
// tests/ui-generated-views.spec.js share: `extractRows`, `rowId`, `rowLabels`, `rowMode`.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The root of the package. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The specification files the tables are read from, relative to the root. */
export const VIEW_SPEC_FILES = Object.freeze([
  'docs/ui/spec/11_views_project_and_data.md',
  'docs/ui/spec/12_views_appearance_and_output.md',
]);

/** Where the rows are written, relative to the root. */
export const TABLES_JSON = 'tests/ui-view-tables.json';

/** The status words of docs/ui/spec/00_conventions.md, section 6. */
export const STATUSES = Object.freeze(['Bound', 'Stored only', 'Current only', 'New']);

// The column that names the state key, in the order they are looked for.
const KEY_COLUMNS = Object.freeze(['State key', 'State key or call', 'Engine option', 'Exporter option', 'Action']);
const RANGE_COLUMNS = Object.freeze(['Range', 'Range or options', 'Options']);
// A state key: dotted words; `<scope>` and `*` mark a family of keys.
const KEY = /^[a-z][\w]*(?:\.[\w$<>*]+)+$/;

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
const kebab = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ticks = (text) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

// The group id of a Group cell. `previous` is the id of the row above in the same table; `titles` maps the
// group titles seen so far in the tab to their ids.
function groupOf(text, previous, titles) {
  const cell = text.trim();
  if (/^the same fold\b/i.test(cell) || /^fold\b/i.test(cell)) {
    const own = /\(`([^`]+)`/.exec(cell);
    return own ? own[1] : previous;
  }
  // `(id \`orbit-axis\`)` is the id of a fold inside the group, not of a group.
  const id = /\((?!id )[^)]*?`([^`]+)`/.exec(cell);
  const title = cell.replace(/\s*\(.*$/, '').split(',')[0].trim();
  if (id) {
    if (title) titles.set(title, id[1]);
    return id[1];
  }
  if (titles.has(title)) return titles.get(title);
  return title ? kebab(title) : previous;
}

// The state key a cell names, or ''. `previous` is the key of the row above, for a `…name` that shares its prefix.
function keyOf(text, { view, tab, column, previous }) {
  const cell = text.trim();
  // A command, or a button that sets a key, names no key of a control.
  if (!cell || /^(command|sets)\b/.test(cell)) return '';
  // "UI state under `prefix`": the keys of a composite editor (the rule builder).
  const under = /UI state under `([^`]+)`/.exec(cell);
  if (under) return `${under[1]}.*`;
  const ui = /UI state `([^`]+)`/.exec(cell);
  if (ui) return ui[1];
  const register = /to register: `([^`]+)`/.exec(cell);
  if (register) return register[1];
  const [first] = ticks(cell);
  if (first === undefined) return '';
  // Density and the figure name the engine option; the key is registered under a prefix (12, sections 2.5 and 5.1).
  if (column === 'Engine option' && view === 'mapping' && tab === 'density' && /^\w+$/.test(first)) return `density.${first}`;
  if (column === 'Exporter option' && /^\w+$/.test(first)) return `behaviors.exporter.${first}`;
  if (first.startsWith('…') && previous) return `${previous.slice(0, previous.lastIndexOf('.') + 1)}${first.slice(1)}`;
  return KEY.test(first) ? first : '';
}

/**
 * Reads the rows of every table of a view tab ("Group (id)", "Label" and "Status" columns) in the two files.
 * @param {{ root?: string }} [options] - `root`: the package root (default: this package).
 * @returns {Array<{ view: string, tab: string, group: string, label: string, key: string, default: string, range: string, status: string, source: string }>}
 */
export function extractRows({ root = ROOT } = {}) {
  const rows = [];
  for (const file of VIEW_SPEC_FILES) {
    const lines = readFileSync(join(root, file), 'utf8').split('\n');
    let view = '';
    let tab = '';
    let titles = new Map();
    let header = null;
    let previousGroup = '';
    let previousKey = '';
    lines.forEach((line, index) => {
      const viewHeading = /^## \d+\. .*\(`([a-z]+)`\)\s*$/.exec(line);
      if (viewHeading) {
        view = viewHeading[1];
        tab = '';
        titles = new Map();
        return;
      }
      if (/^## /.test(line)) {
        view = '';
        tab = '';
        return;
      }
      const tabHeading = /^### (?:[\d.]+ )?Tabs?: [^(]*\(`([a-z]+)`\)/.exec(line);
      if (tabHeading) {
        tab = tabHeading[1];
        titles = new Map();
        header = null;
        return;
      }
      if (/^###/.test(line)) {
        tab = '';
        header = null;
        return;
      }
      if (!line.startsWith('|')) {
        header = null;
        return;
      }
      if (!view || !tab) return;
      const row = cells(line);
      if (!header) {
        header = row;
        previousGroup = '';
        previousKey = '';
        return;
      }
      if (row.every((cell) => /^-+$/.test(cell))) return;
      const at = (name) => header.indexOf(name);
      if (at('Group (id)') < 0 || at('Label') < 0 || at('Status') < 0) return;
      const get = (name) => (at(name) >= 0 ? row[at(name)] ?? '' : '');
      const keyColumn = KEY_COLUMNS.find((name) => at(name) >= 0) ?? '';
      const rangeColumn = RANGE_COLUMNS.find((name) => at(name) >= 0) ?? '';
      const group = groupOf(get('Group (id)'), previousGroup, titles);
      const status = get('Status').replace(/\*/g, '').trim();
      const key = keyOf(get(keyColumn), { view, tab, column: keyColumn, previous: previousKey });
      const base = {
        view, tab, group,
        label: get('Label'),
        key,
        default: get('Default'),
        range: rangeColumn ? get(rangeColumn) : '',
        status,
        source: `${file.split('/').pop()}:${index + 1}`,
      };
      // "Width (px), Height (px)" over `width`, `height`: one row per key.
      const keys = keyColumn === 'Exporter option' ? ticks(get(keyColumn)).filter((name) => /^\w+$/.test(name)) : [];
      const labels = base.label.split(/,\s+/);
      if (keys.length > 1 && keys.length === labels.length) {
        keys.forEach((name, item) => rows.push({ ...base, label: labels[item], key: `behaviors.exporter.${name}` }));
      } else {
        rows.push(base);
      }
      previousGroup = group;
      if (key) previousKey = key;
    });
  }
  return rows;
}

/**
 * The identity of a row in the override file and in the known gaps: `view/tab/group/label`.
 * @param {{ view: string, tab: string, group: string, label: string }} row
 * @returns {string}
 */
export function rowId(row) {
  return `${row.view}/${row.tab}/${row.group}/${row.label}`;
}

// Units stay part of a label: "Width (px)", "Fit interval (ms)".
const NOTE = /\s*\((?!ms\)|px\))[^)]*\)/g;

/**
 * The labels a row names, as a control would show them: notes in parentheses removed, a list split, and the
 * first of "A or B"; a description such as "the sample" is left out. Empty when the row has no literal label ("(list)", "{name}", "one row per parameter").
 * @param {{ label: string }} row
 * @returns {string[]}
 */
export function rowLabels(row) {
  const text = row.label.trim();
  if (!text || /^[({]/.test(text) || /^(one row per|bindings|the advanced|the mapping part)/.test(text)) return [];
  return text.replace(NOTE, '').split(/,\s+/).map((label) => label.split(/\s+or\s+/)[0].trim())
    // "the sample" describes a part; it is not a label.
    .filter((label) => label && !/^the\s/.test(label));
}

/**
 * What the generated view test does with a row (16, section 6.1):
 * `'bound'`  (Bound, with a key): the five steps;
 * `'stored'` (Stored only, with a key): the key is written through the control;
 * `'present'` (Current only, New, or Bound without a key): a control with that label is in the group;
 * `null`: the row cannot be driven and must be named in tests/ui-view-overrides.json.
 * @param {{ label: string, key: string, status: string }} row
 * @returns {'bound' | 'stored' | 'present' | null}
 */
export function rowMode(row) {
  const labels = rowLabels(row);
  if (!labels.length) return null;
  const keyed = Boolean(row.key) && !/[<*]/.test(row.key);
  if (row.status === 'Bound') return keyed ? 'bound' : 'present';
  if (row.status === 'Stored only') return keyed ? 'stored' : null;
  if (row.status === 'Current only' || row.status === 'New') return 'present';
  return null;
}

/**
 * The JSON text of the rows, as the file is committed.
 * @param {ReturnType<typeof extractRows>} rows
 * @returns {string}
 */
export function formatRows(rows) {
  return `${JSON.stringify(rows, null, 1).replace(/\n {2,}/g, ' ').replace(/\n \}/g, ' }')}\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = formatRows(extractRows());
  const path = join(ROOT, TABLES_JSON);
  if (process.argv.includes('--check')) {
    const same = readFileSync(path, 'utf8') === text;
    if (!same) console.error(`${TABLES_JSON} differs from the tables of files 11 and 12: run node scripts/ui-view-tables.mjs`);
    process.exit(same ? 0 : 1);
  }
  writeFileSync(path, text);
  console.log(`${TABLES_JSON}: ${JSON.parse(text).length} rows`);
}
