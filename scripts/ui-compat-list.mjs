#!/usr/bin/env node
// The names of the 0.12 surface that the deprecated layer keeps: docs/ui/spec/14_compatibility.md, sections 3 to 9
// (check compat-layer-01; docs/ui/spec/16_testing.md, section 6.3).
//
//   node scripts/ui-compat-list.mjs           rewrites tests/ui-compat-list.json from file 14
//   node scripts/ui-compat-list.mjs --check   exits with 1 when the JSON differs from what file 14 gives now
//
// An entry is `{ section, kind, name, state, source }` and, for some kinds, more:
//   export          section 3, a name of the entries `helios-web` and `helios-web/ui`
//   option          section 4, first table: an option of the `HeliosUI` constructor
//   engineOption    section 4, second table: an option of `Helios` that concerns the interface
//   member          section 5: a member of a `HeliosUI` instance
//   factory         section 6.1: a `create<Name>Panel` factory; `state` is the factory's state in section 5
//                   (6.1 has no state column), `id` the 0.12 id of its panel
//   panelName       section 6.2: a panel name; `resolvesTo` is the id or section the row names (`*`: every
//                   registered panel, for `true`, `'default'` and `'all'`); `state` is
//                   `deprecated` (6.2: "A 0.12 name logs the deprecation notice once; a mockup name is
//                   translated … with a notice when passed by code")
//   panelMember     section 7: a member of the object a factory returns (`of: 'facade'`) or of the
//                   `helios-panel` element (`of: 'element'`, with `attribute` when the row names one)
//   panelOption     section 7: an option of `createPanel` and the factories that the panel object reads
//   stateHelper     section 8: `UIAttribute` (with `statics`), the binding helpers, `Store`, the engine's event
//   sourcePath      section 9: a 0.12 file under `src/ui/` (`name` is its path from the package root) with the
//                   names it exports (`exports`), or `exportsBy` when the row names none: `'unchanged'`, or the
//                   section whose names the file gives (`'section 3'`)
//   controlFactory  section 9: a name a file under `controls/` exports (`file`)
//   sourceExport    section 9: a name another 0.12 file exports, or exported (`file`; `files` for a row of several)
// `state` is the row's state as the file writes it (`kept`, `deprecated`, `deprecated, ignored`, `removed`, …).
//
// A row that cannot be read by the rules below goes into `unparsed` with its text. tests/ui-compat-names.test.js
// fails while `unparsed` holds a row that is not in UNPARSED_ALLOWED.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The root of the package. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The specification the names are read from, relative to the root. */
export const COMPAT_SPEC = 'docs/ui/spec/14_compatibility.md';

/** Where the list is written, relative to the root. */
export const COMPAT_JSON = 'tests/ui-compat-list.json';

/**
 * Rows the rules cannot read and that are allowed to stay unread, each with the reason (a short list).
 * The key is the row's first cell as the file writes it.
 */
export const UNPARSED_ALLOWED = Object.freeze({
  // None today. An entry is `'<first cell>': '<why it cannot be read and what covers it>'`.
});

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
const ticks = (text) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
// Markdown links and notes in parentheses carry file names and values, not names of the row.
const withoutNotes = (text) => {
  let out = text.replace(/\[[^\]]*\]\([^)]*\)/g, '');
  let previous;
  do {
    previous = out;
    out = out.replace(/\([^()]*\)/g, '');
  } while (out !== previous);
  return out;
};
// `setTheme(theme, options)` is `setTheme`; `ui.bindHeliosAccessor(...)` keeps its `ui.`.
const bare = (name) => name.replace(/\(.*$/s, '').trim();
const names = (text) => ticks(withoutNotes(text)).map(bare).filter(Boolean);

// The tables of one `## N.` section, with their line numbers: `{ subsection, header, rows: [{ cells, line, text }] }`.
function tablesOf(lines, number) {
  const tables = [];
  let inSection = false;
  let subsection = String(number);
  let table = null;
  lines.forEach((text, index) => {
    const heading = /^## (\d+)\. /.exec(text);
    if (heading) {
      inSection = Number(heading[1]) === number;
      subsection = String(number);
      table = null;
      return;
    }
    if (!inSection) return;
    const sub = /^### (\d+\.\d+) /.exec(text);
    if (sub) subsection = sub[1];
    if (!text.startsWith('|')) {
      table = null;
      return;
    }
    const row = cells(text);
    if (!table) {
      table = { subsection, header: row, rows: [], line: index + 1 };
      tables.push(table);
      return;
    }
    if (row.every((cell) => /^-+$/.test(cell))) return;
    table.rows.push({ cells: row, line: index + 1, text });
  });
  return tables;
}

// The paragraphs of a section (non-table lines), with their line numbers.
function linesOf(lines, number) {
  const found = [];
  let inSection = false;
  lines.forEach((text, index) => {
    const heading = /^## (\d+)\. /.exec(text);
    if (heading) inSection = Number(heading[1]) === number;
    else if (inSection && !text.startsWith('|')) found.push({ text, line: index + 1 });
  });
  return found;
}

/**
 * Reads the names of sections 3 to 9 of file 14.
 * @param {{ root?: string }} [options] - `root`: the package root (default: this package).
 * @returns {{ entries: object[], unparsed: Array<{ section: string, source: string, text: string, reason: string }> }}
 */
export function extractCompatList({ root = ROOT } = {}) {
  const file = COMPAT_SPEC.split('/').pop();
  const lines = readFileSync(join(root, COMPAT_SPEC), 'utf8').split('\n');
  const entries = [];
  const unparsed = [];
  const at = (line) => `${file}:${line}`;
  const fail = (section, row, reason) => {
    if (Object.hasOwn(UNPARSED_ALLOWED, row.cells[0])) return;
    unparsed.push({ section, source: at(row.line), text: row.text, reason });
  };
  const column = (table, title) => table.header.indexOf(title);

  // --- 3. Exports ---------------------------------------------------------------------
  for (const table of tablesOf(lines, 3)) {
    const state = column(table, 'State');
    if (column(table, '0.12 export') !== 0 || state < 0) continue;
    for (const row of table.rows) {
      const found = names(row.cells[0]);
      if (!found.length) fail('3', row, 'no name in backticks');
      for (const name of found) entries.push({ section: '3', kind: 'export', name, state: row.cells[state], source: at(row.line) });
    }
  }

  // --- 4. Constructor options, and the options of Helios -------------------------------
  for (const table of tablesOf(lines, 4)) {
    const state = column(table, 'State');
    if (state < 0) continue;
    const kind = table.header[0] === '0.12 option' ? 'option' : table.header[0] === '0.12' ? 'engineOption' : null;
    if (!kind) continue;
    for (const row of table.rows) {
      // `ui.panels`: `true`, … : the names are before the first colon outside backticks.
      let first = row.cells[0];
      if (kind === 'engineOption') {
        const colon = first.replace(/`[^`]*`/g, (match) => '_'.repeat(match.length)).indexOf(':');
        if (colon >= 0) first = first.slice(0, colon);
      }
      const found = names(first);
      if (!found.length) fail('4', row, 'no name in backticks');
      for (const name of found) entries.push({ section: '4', kind, name, state: row.cells[state], source: at(row.line) });
    }
  }

  // --- 5. Members of HeliosUI -----------------------------------------------------------
  const memberStates = new Map();
  for (const table of tablesOf(lines, 5)) {
    const state = column(table, 'State');
    if (table.header[0] !== '0.12 member' || state < 0) continue;
    for (const row of table.rows) {
      const found = names(row.cells[0]);
      if (!found.length) fail('5', row, 'no name in backticks');
      for (const name of found) {
        memberStates.set(name, row.cells[state]);
        entries.push({ section: '5', kind: 'member', name, state: row.cells[state], source: at(row.line) });
      }
    }
  }

  // --- 6. Factories (6.1) and panel names (6.2) -------------------------------------------
  for (const table of tablesOf(lines, 6)) {
    if (table.header[0] === 'Factory') {
      for (const row of table.rows) {
        const [name] = names(row.cells[0]);
        const [id] = ticks(row.cells[1]);
        if (!name || !memberStates.has(name)) {
          fail('6.1', row, 'the factory is not a member of section 5, so it has no state');
          continue;
        }
        entries.push({ section: '6.1', kind: 'factory', name, state: memberStates.get(name), id: id ?? '', source: at(row.line) });
      }
    } else if (table.header[0] === 'Name' && table.header[2] === 'Resolves to') {
      for (const row of table.rows) {
        const found = ticks(row.cells[0]);
        // "every registered panel": the values of the option that mean every panel.
        const target = /^every registered panel$/.test(row.cells[2]) ? '*'
          : /the section `([^`]+)`/.exec(row.cells[2])?.[1] ?? ticks(row.cells[2])[0];
        if (!found.length || !target) {
          fail('6.2', row, 'no name, or no id it resolves to');
          continue;
        }
        // `true`, `'default'`, `'all'`: values of the option; a string value keeps its quotes off.
        for (const raw of found) {
          const name = raw.replace(/^'(.*)'$/, '$1');
          entries.push({ section: '6.2', kind: 'panelName', name, state: 'deprecated', nameKind: row.cells[1], resolvesTo: target, source: at(row.line) });
        }
      }
    }
  }

  // --- 7. The panel object and the helios-panel element -----------------------------------
  for (const table of tablesOf(lines, 7)) {
    const state = column(table, 'State');
    if (table.header[0] !== '0.12 member' || state < 0) continue;
    for (const row of table.rows) {
      const isOption = /^options?\s/.test(row.cells[0]);
      const found = names(row.cells[0]);
      if (!found.length) fail('7', row, 'no name in backticks');
      for (const name of found) {
        entries.push(isOption
          ? { section: '7', kind: 'panelOption', name, state: row.cells[state], source: at(row.line) }
          : { section: '7', kind: 'panelMember', name, of: 'facade', state: row.cells[state], source: at(row.line) });
      }
    }
  }
  // The element: "attributes and properties `heading`, `dock`, `panel-id` (`panelId`), …, and the property `bodyEl`",
  // then "All of them stay …. `bodyEl` is deprecated …".
  const section7 = linesOf(lines, 7);
  const current = section7.find(({ text }) => /HeliosPanelElement\.js/.test(text) && /attributes and properties/.test(text));
  if (current) {
    const deprecatedNames = new Set(section7.flatMap(({ text }) => [...text.matchAll(/`([^`]+)` is deprecated/g)].map((match) => match[1])));
    const list = current.text.slice(current.text.indexOf('attributes and properties'));
    // `panel-id` (`panelId`): an attribute and its property.
    for (const match of list.matchAll(/`([^`]+)`(?: \(`([^`]+)`\))?/g)) {
      const [, first, property] = match;
      const name = property ?? first;
      const entry = { section: '7', kind: 'panelMember', name, of: 'element', state: deprecatedNames.has(name) ? 'deprecated' : 'kept', source: at(current.line) };
      if (property) entry.attribute = first;
      entries.push(entry);
    }
  } else {
    unparsed.push({ section: '7', source: file, text: '', reason: 'the paragraph that lists the attributes of HeliosPanelElement.js was not found' });
  }

  // --- 8. State helpers and binding events -------------------------------------------------
  const statics = (() => {
    const line = linesOf(lines, 8).find(({ text }) => /UIAttribute\.js/.test(text));
    const match = line && /the statics ((?:`[^`]+`,? ?)+)/.exec(line.text);
    return match ? ticks(match[1]) : null;
  })();
  for (const table of tablesOf(lines, 8)) {
    const state = column(table, 'State');
    if (table.header[0] !== '0.12' || state < 0) continue;
    for (const row of table.rows) {
      const found = names(row.cells[0]);
      const file = /\(`(src\/[^`]+\.js)`\)/.exec(row.cells[0])?.[1];
      if (!found.length) fail('8', row, 'no name in backticks');
      for (const name of found) {
        const entry = { section: '8', kind: 'stateHelper', name, state: row.cells[state], source: at(row.line) };
        if (file) entry.file = file;
        if (/and its statics/.test(row.cells[0])) {
          if (!statics) fail('8', row, 'the statics of UIAttribute are not listed in the paragraph above the table');
          else entry.statics = statics;
        }
        entries.push(entry);
      }
    }
  }

  // --- 9. Control factories and source paths -------------------------------------------------
  for (const table of tablesOf(lines, 9)) {
    if (!/^0\.12 file under/.test(table.header[0]) || table.header[1] !== 'Exports kept') continue;
    for (const row of table.rows) {
      const [pathCell, exportsCell] = row.cells;
      const source = at(row.line);
      if (/^removed$/.test(exportsCell.trim())) {
        // "the classes `CameraPanel`, … and the function `createInspectorPanel(ui, options)` in those files"
        for (const name of names(pathCell)) entries.push({ section: '9', kind: 'sourceExport', name, state: 'removed', source });
        continue;
      }
      // Paths: a name without a folder is in the folder of the name before it.
      // The first name without a folder is at the top of src/ui (`panelIcons.js`).
      let folder = '';
      const files = ticks(pathCell).map((name) => {
        if (name.includes('/')) folder = name.slice(0, name.lastIndexOf('/') + 1);
        return `src/ui/${name.includes('/') ? name : folder + name}`;
      });
      if (!files.length || !files.every((path) => path.endsWith('.js'))) {
        fail('9', row, 'the first cell does not list .js files');
        continue;
      }
      // What the files export.
      const text = exportsCell.trim();
      let exportsBy = null;
      let listed = [];
      if (/^unchanged$/.test(text)) exportsBy = 'unchanged';
      else if (/^section \d+$/.test(text)) exportsBy = text;
      else if (/^the (factories and classes|classes)$/.test(text) || /^section \d+; the element class$/.test(text)) {
        // Each file gives the name of its file.
        listed = files.map((path) => path.slice(path.lastIndexOf('/') + 1, -3));
      } else {
        // "`createSelectControl`, with `setOptions(options, value)`": members after "with" are not exports.
        listed = names(text.replace(/,?\s+with\s.*$/s, '').replace(/^the pure helpers the tests import:/, ''));
        if (!listed.length) {
          fail('9', row, 'the exports cell names nothing this script can read');
          continue;
        }
      }
      // "Each 0.12 file keeps its path until 1.0 as a module that re-exports …" (the paragraph above the table).
      const state = 'deprecated';
      if (exportsBy) {
        for (const path of files) entries.push({ section: '9', kind: 'sourcePath', name: path, state, exports: [], exportsBy, source });
      } else if (files.length === listed.length && files.length > 1 && /^the |^section \d+; /.test(text)) {
        files.forEach((path, item) => entries.push({ section: '9', kind: 'sourcePath', name: path, state, exports: [listed[item]], source }));
      } else if (files.length === 1) {
        entries.push({ section: '9', kind: 'sourcePath', name: files[0], state, exports: listed, source });
      } else {
        // Several files and one list: the files together export the list.
        for (const path of files) entries.push({ section: '9', kind: 'sourcePath', name: path, state, exports: [], exportsBy: 'row', source });
      }
      // The names, one entry each.
      if (!exportsBy) {
        listed.forEach((name, item) => {
          const own = files.length === listed.length && files.length > 1 ? [files[item]] : files;
          const kind = own.every((path) => path.startsWith('src/ui/controls/')) ? 'controlFactory' : 'sourceExport';
          const entry = { section: '9', kind, name, state, source };
          if (own.length === 1) entry.file = own[0];
          else entry.files = own;
          entries.push(entry);
        });
      }
    }
  }

  return { entries, unparsed };
}

/**
 * The JSON text of the list, as the file is committed.
 * @param {ReturnType<typeof extractCompatList>} list
 * @returns {string}
 */
export function formatCompatList({ entries, unparsed }) {
  const one = (item) => JSON.stringify(item);
  const block = (items) => (items.length ? `[\n${items.map((item) => `  ${one(item)}`).join(',\n')}\n ]` : '[]');
  return `{\n "spec": "${COMPAT_SPEC}",\n "entries": ${block(entries)},\n "unparsed": ${block(unparsed)}\n}\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = extractCompatList();
  const text = formatCompatList(list);
  const path = join(ROOT, COMPAT_JSON);
  if (process.argv.includes('--check')) {
    let same = false;
    try {
      same = readFileSync(path, 'utf8') === text;
    } catch {
      same = false;
    }
    if (!same) console.error(`${COMPAT_JSON} differs from sections 3 to 9 of ${COMPAT_SPEC}: run node scripts/ui-compat-list.mjs`);
    process.exit(same ? 0 : 1);
  }
  writeFileSync(path, text);
  console.log(`${COMPAT_JSON}: ${list.entries.length} names, ${list.unparsed.length} rows not read`);
}
