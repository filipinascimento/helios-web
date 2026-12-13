#!/usr/bin/env node
// The changed assertions of the ported 0.12 browser tests: docs/ui/spec/14_compatibility.md, section 13, group B
// (check compat-tests-02: "for each group B test, the port's diff changes locators only"; a review rule, and this
// script lists the changed `expect(` lines so that the review reads them).
//
//   node scripts/ui-port-diff.mjs            prints, per group B file, the `expect(` lines the port removed and added
//   node scripts/ui-port-diff.mjs --json     the same as JSON: { base, files: { file: { exists, removed, added } } }
//   node scripts/ui-port-diff.mjs --summary  only the counts: { file: { removedExpects, addedExpects } }, the shape of
//                                            tests/ui-port-diff.json
//
// The diff is `git diff <base> -- tests/<file>` against the working tree, base 489f14a (helios-web 0.12.1). A line
// counts when it is a removed (`-`) or added (`+`) line of the diff that contains `expect(`.
//
// The module also exports the parser of the group tables of section 13 (`readTestGroups`), which
// tests/ui-compat-groups.test.js uses for groups A and B.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The root of the package. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The commit of helios-web 0.12.1, the baseline of file 14. */
export const BASE = '489f14a';

/** The committed counts, relative to the root. */
export const PORT_DIFF_JSON = 'tests/ui-port-diff.json';

const COMPAT_SPEC = 'docs/ui/spec/14_compatibility.md';

/**
 * The test files of the groups of section 13 of file 14, read from the first column of each group's table.
 * @param {{ root?: string }} [options]
 * @returns {{ A: string[], B: string[], C: string[] }} File names under `tests/`, in the order of the tables.
 */
export function readTestGroups({ root = ROOT } = {}) {
  const lines = readFileSync(join(root, COMPAT_SPEC), 'utf8').split('\n');
  const groups = { A: [], B: [], C: [] };
  let inSection = false;
  let group = null;
  let header = false;
  for (const line of lines) {
    const heading = /^## (\d+)\. /.exec(line);
    if (heading) {
      inSection = heading[1] === '13';
      group = null;
      continue;
    }
    if (!inSection) continue;
    const sub = /^### Group ([A-D]):/.exec(line);
    if (sub) {
      group = sub[1] in groups ? sub[1] : null;
      header = false;
      continue;
    }
    if (!group || !line.startsWith('|')) {
      header = false;
      continue;
    }
    if (!header) {
      header = true;
      continue;
    }
    const first = line.trim().replace(/^\|/, '').split('|')[0];
    if (/^\s*-+\s*$/.test(first)) continue;
    for (const match of first.matchAll(/`([^`]+\.(?:test|spec)\.js)`/g)) groups[group].push(match[1]);
  }
  return groups;
}

/**
 * Whether the baseline commit is in the repository (a shallow clone may not have it).
 * @param {{ root?: string }} [options]
 * @returns {boolean}
 */
export function hasBase({ root = ROOT } = {}) {
  try {
    execFileSync('git', ['cat-file', '-e', `${BASE}^{commit}`], { cwd: root, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * The `expect(` lines the port of each group B file removed and added.
 * @param {{ root?: string }} [options]
 * @returns {{ base: string, files: Record<string, { exists: boolean, removed: string[], added: string[] }> }}
 */
export function portDiff({ root = ROOT } = {}) {
  const files = {};
  for (const file of readTestGroups({ root }).B) {
    const diff = execFileSync('git', ['diff', '--no-color', '--no-ext-diff', BASE, '--', `tests/${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const removed = [];
    const added = [];
    for (const line of diff.split('\n')) {
      if (line.startsWith('---') || line.startsWith('+++')) continue;
      if (!line.includes('expect(')) continue;
      if (line.startsWith('-')) removed.push(line.slice(1).trim());
      else if (line.startsWith('+')) added.push(line.slice(1).trim());
    }
    files[file] = { exists: existsSync(join(root, 'tests', file)), removed, added };
  }
  return { base: BASE, files };
}

/**
 * The counts of a diff, as tests/ui-port-diff.json holds them.
 * @param {ReturnType<typeof portDiff>} diff
 * @returns {Record<string, { removedExpects: number, addedExpects: number }>}
 */
export function summarize(diff) {
  return Object.fromEntries(Object.entries(diff.files).map(([file, { removed, added }]) => [file, { removedExpects: removed.length, addedExpects: added.length }]));
}

/**
 * The JSON text of the counts, as the file is committed.
 * @param {ReturnType<typeof summarize>} summary
 * @returns {string}
 */
export function formatSummary(summary) {
  const lines = Object.entries(summary).map(([file, counts]) => `  ${JSON.stringify(file)}: ${JSON.stringify(counts)}`);
  return `{\n${lines.join(',\n')}\n}\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!hasBase()) {
    console.error(`${BASE} is not in this repository (a shallow clone?): nothing to compare with.`);
    process.exit(2);
  }
  const diff = portDiff();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(diff, null, 2));
  } else if (process.argv.includes('--summary')) {
    process.stdout.write(formatSummary(summarize(diff)));
  } else {
    let removedTotal = 0;
    let addedTotal = 0;
    for (const [file, { exists, removed, added }] of Object.entries(diff.files)) {
      removedTotal += removed.length;
      addedTotal += added.length;
      console.log(`\n${file}${exists ? '' : ' (deleted)'}: ${removed.length} removed, ${added.length} added`);
      for (const line of removed) console.log(`  - ${line}`);
      for (const line of added) console.log(`  + ${line}`);
    }
    console.log(`\n${Object.keys(diff.files).length} files of group B against ${BASE}: ${removedTotal} expect lines removed, ${addedTotal} added`);
  }
}
