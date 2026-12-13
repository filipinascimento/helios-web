#!/usr/bin/env node
// The checks of the interface specifications and the test titles that name them.
// docs/ui/spec/16_testing.md, section 3, rules 1 to 3, and section 6.5.
//
//   node scripts/ui-checks.mjs            lists the check ids that no test title names
//   node scripts/ui-checks.mjs --all      lists every check id with the titles that name it
//
// The module exports the parsers, which tests/ui-generated-checks.test.js uses.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The root of the package. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The folder of the specifications. */
export const SPEC = join(ROOT, 'docs/ui/spec');

/**
 * A row of a "Checks" table: the id is the first cell, three parts, the last a number
 * (`core-context-05`, `views-export-08`). Two-part ids (`theme-01`, `rules-03`,
 * `extend-02`) are read by `readChecks({ twoPart: true })`.
 */
const ROW = /^\| ([a-z]+-[a-z0-9]+-[0-9]+) \|([^|]*)\|(?:([^|]*)\|)?/;
const ROW_TWO_PART = /^\| ((?:theme|rules|extend)-[0-9]+) \|([^|]*)\|(?:([^|]*)\|)?/;

/**
 * The spec files that hold checks: 01 to 15.
 * @returns {string[]} File names, sorted.
 */
export function specFiles() {
  return readdirSync(SPEC).filter((name) => /^(0[1-9]|1[0-5])_.*\.md$/.test(name)).sort();
}

/**
 * Reads the checks of the specifications.
 * @param {{ twoPart?: boolean }} [options] - `twoPart`: also the ids with two parts.
 * @returns {Array<{ id: string, file: string, line: number, statement: string, verify: string }>}
 */
export function readChecks({ twoPart = false } = {}) {
  const checks = [];
  for (const file of specFiles()) {
    const lines = readFileSync(join(SPEC, file), 'utf8').split('\n');
    lines.forEach((text, index) => {
      const match = ROW.exec(text) ?? (twoPart ? ROW_TWO_PART.exec(text) : null);
      if (match) checks.push({ id: match[1], file, line: index + 1, statement: match[2].trim(), verify: (match[3] ?? '').trim() });
    });
  }
  return checks;
}

function walk(folder) {
  const found = [];
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) {
      if (name === 'fixtures' || name === 'node_modules') continue;
      found.push(...walk(path));
    } else if (/\.(test|spec)\.(js|mjs)$/.test(name)) {
      found.push(path);
    }
  }
  return found;
}

/**
 * The titles of the tests and groups of a source text: the first argument of
 * `test(…)`, `it(…)`, `describe(…)` and their modifiers (`test.describe`,
 * `test.skip`, …) when it is a string or a template literal.
 * @param {string} source
 * @returns {string[]}
 */
export function testTitles(source) {
  const titles = [];
  const pattern = /\b(?:test|it|describe)(?:\.(?:describe|skip|only|fixme|serial|parallel|fail|slow|todo))*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*?)\1/g;
  for (const match of source.matchAll(pattern)) titles.push(match[2].replace(/\\(['"`\\])/g, '$1'));
  return titles;
}

/**
 * The check ids a title names. A title may name several ids, and may shorten
 * the following ones of the same group: `'shell-start-03, -04: …'`,
 * `'bars-commands-01, -02, -03: …'`, `'edit-board-03, 04, 05: …'`,
 * `'windows-menu-01, -03 and -04: …'`, `'data-table-01 to -05: …'`.
 * @param {string} title
 * @returns {string[]}
 */
export function idsInTitle(title) {
  const ids = [];
  // A full id, then any number of shortened ones joined to it by a comma, "and", a slash or a range word.
  const chain = /\b([a-z]+-[a-z0-9]+)-(\d{2,3})\b((?:\s*(?:,|\band\b|&|\/|\bto\b|\bthrough\b|–)\s*-?\d{2,3}\b(?!-))*)/g;
  for (const match of title.matchAll(chain)) {
    const group = match[1];
    const width = match[2].length;
    let last = Number(match[2]);
    ids.push(`${group}-${match[2]}`);
    for (const next of match[3].matchAll(/(,|\band\b|&|\/|\bto\b|\bthrough\b|–)\s*-?(\d{2,3})/g)) {
      const number = Number(next[2]);
      if (/^(to|through|–)$/.test(next[1])) {
        for (let n = last + 1; n < number; n += 1) ids.push(`${group}-${String(n).padStart(width, '0')}`);
      }
      ids.push(`${group}-${next[2]}`);
      last = number;
    }
  }
  return ids;
}

/**
 * Every test file under `tests/`, with its titles and the ids they name.
 * @returns {Array<{ file: string, titles: Array<{ title: string, ids: string[] }> }>}
 */
export function readTests() {
  return walk(join(ROOT, 'tests')).sort().map((path) => {
    const source = readFileSync(path, 'utf8');
    return {
      file: relative(ROOT, path).split('\\').join('/'),
      titles: testTitles(source).map((title) => ({ title, ids: idsInTitle(title) })),
    };
  });
}

/**
 * The ids named by test titles, each with where.
 * @returns {Map<string, Array<{ file: string, title: string }>>}
 */
export function namedIds() {
  const named = new Map();
  for (const { file, titles } of readTests()) {
    for (const { title, ids } of titles) {
      for (const id of ids) {
        if (!named.has(id)) named.set(id, []);
        named.get(id).push({ file, title });
      }
    }
  }
  return named;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const all = process.argv.includes('--all');
  const named = namedIds();
  const checks = readChecks({ twoPart: process.argv.includes('--two-part') });
  let unnamed = 0;
  for (const check of checks) {
    const where = named.get(check.id) ?? [];
    if (!where.length) unnamed += 1;
    if (all) console.log(`${check.id}\t${where.map((entry) => `${entry.file}: ${entry.title}`).join(' | ') || '(none)'}`);
    else if (!where.length) console.log(`${check.id}\t${check.file}:${check.line}\t${check.statement}`);
  }
  console.log(`${checks.length} checks, ${checks.length - unnamed} named by a test title, ${unnamed} not.`);
}
