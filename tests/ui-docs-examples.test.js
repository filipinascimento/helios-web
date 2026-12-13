/**
 * The user guide of the interface library (`docs/ui/*.md`, not the
 * specification under `docs/ui/spec/`) names only what exists:
 *
 * - every name an example imports from `helios-web/ui` is exported by
 *   `src/ui/index.js` (read as text: importing the entry needs a DOM);
 * - every `<helios-…>` tag the pages mention is the tag of a class listed in
 *   `src/ui/elements.js`;
 * - every relative link between the pages resolves to a file;
 * - every `js` example parses.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GUIDE = path.join(ROOT, 'docs', 'ui');
const UI = path.join(ROOT, 'src', 'ui');

const read = (file) => fs.readFileSync(file, 'utf8');

// The guide pages: the Markdown files directly in docs/ui.
const pages = fs.readdirSync(GUIDE, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
  .map((entry) => ({ name: entry.name, file: path.join(GUIDE, entry.name), text: read(path.join(GUIDE, entry.name)) }));

// Fenced code blocks of a page, with their language and the line they start on.
function codeBlocks(text) {
  const blocks = [];
  const lines = text.split('\n');
  let open = null;
  lines.forEach((line, index) => {
    const fence = line.match(/^(\s*)(`{3,}|~{3,})\s*([\w-]*)/);
    if (!open && fence) {
      open = { marker: fence[2], language: fence[3].toLowerCase(), line: index + 1, body: [] };
    } else if (open && line.trim().startsWith(open.marker) && line.trim().replace(/[`~]/g, '') === '') {
      blocks.push({ language: open.language, line: open.line, code: open.body.join('\n') });
      open = null;
    } else if (open) {
      open.body.push(line);
    }
  });
  return blocks;
}

// The text of a page outside its fenced code blocks.
function prose(text) {
  return text.replace(/^(\s*)(`{3,}|~{3,})[\s\S]*?^\s*\2\s*$/gm, '');
}

// The names `src/ui/index.js` exports, read from its text.
function exportedNames() {
  const source = read(path.join(UI, 'index.js')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const names = new Set();
  for (const match of source.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of match[1].split(',')) {
      const item = part.trim();
      if (!item) continue;
      const alias = item.match(/\bas\s+([\w$]+)$/);
      names.add(alias ? alias[1] : item.split(/\s+/)[0]);
    }
  }
  for (const match of source.matchAll(/export\s+(?:const|let|var|function\*?|class|async\s+function)\s+([\w$]+)/g)) names.add(match[1]);
  return names;
}

// The tags of the classes listed in `src/ui/elements.js`: each listed class's file, its `static tag` values.
function elementTags() {
  const source = read(path.join(UI, 'elements.js'));
  const imports = new Map();
  for (const match of source.matchAll(/import\s*\{\s*([\w$]+)\s*\}\s*from\s*'([^']+)'/g)) imports.set(match[1], match[2]);
  const list = source.slice(source.indexOf('HELIOS_UI_ELEMENTS'));
  const listed = [...list.matchAll(/^\s*([A-Z][\w$]*),/gm)].map((match) => match[1]);
  assert.ok(listed.length > 20, 'the list of elements is read from src/ui/elements.js');
  const tags = new Map();
  for (const name of listed) {
    const from = imports.get(name);
    assert.ok(from, `${name} is imported by src/ui/elements.js`);
    const file = path.join(UI, from);
    const text = read(file);
    // The class's own declaration: its tag is the first `static tag` after `class Name`.
    const at = text.search(new RegExp(`class\\s+${name}\\b`));
    assert.ok(at >= 0, `${from} declares ${name}`);
    const tag = text.slice(at).match(/static tag = '([^']+)'/);
    assert.ok(tag, `${name} has a static tag`);
    tags.set(tag[1], name);
  }
  return tags;
}

// The names an example imports from 'helios-web/ui'.
function importedFromUi(code) {
  const names = [];
  for (const match of code.matchAll(/import\s*(?:([\w$]+)\s*,\s*)?(?:\{([^}]*)\})?\s*from\s*['"]helios-web\/ui['"]/g)) {
    if (match[1]) names.push({ name: match[1], defaultImport: true });
    for (const part of (match[2] ?? '').split(',')) {
      const item = part.trim();
      if (item) names.push({ name: item.split(/\s+as\s+/)[0].trim(), defaultImport: false });
    }
  }
  for (const match of code.matchAll(/import\s*\*\s*as\s+[\w$]+\s*from\s*['"]helios-web\/ui['"]/g)) names.push({ name: match[0], namespace: true });
  return names;
}

// An example as the body of an async function: imports removed, `export` dropped. Only parsed, never run.
function parsable(code) {
  return code
    .replace(/^\s*import\s[\s\S]*?from\s*['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*import\s*['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^(\s*)export\s+(default\s+)?/gm, '$1');
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

test('the guide has its pages', () => {
  const names = pages.map((page) => page.name).sort();
  for (const expected of ['README.md', 'workspace.md', 'panels-and-views.md', 'settings-and-state.md', 'components.md', 'themes.md', 'extending.md', 'documents.md', 'migrating.md']) {
    assert.ok(names.includes(expected), `docs/ui/${expected} exists`);
  }
  for (const page of pages) {
    const headings = prose(page.text).split('\n').filter((line) => /^# /.test(line));
    assert.equal(headings.length, 1, `${page.name} has one H1`);
  }
});

test('every name an example imports from helios-web/ui is exported by src/ui/index.js', () => {
  const exported = exportedNames();
  assert.ok(exported.has('HeliosUI') && exported.has('defineHeliosUI'), 'the export list is read');
  const missing = [];
  let count = 0;
  for (const page of pages) {
    for (const block of codeBlocks(page.text)) {
      if (!['js', 'javascript', 'mjs'].includes(block.language)) continue;
      for (const item of importedFromUi(block.code)) {
        count += 1;
        if (item.namespace) continue;
        if (item.defaultImport) missing.push(`${page.name}:${block.line} imports a default export (${item.name}); the entry has none`);
        else if (!exported.has(item.name)) missing.push(`${page.name}:${block.line} imports ${item.name}`);
      }
    }
  }
  assert.ok(count > 20, 'the examples import from helios-web/ui');
  assert.deepEqual(missing, []);
});

test('every <helios-…> tag the pages mention is a tag of a class in src/ui/elements.js', () => {
  const tags = elementTags();
  const unknown = [];
  let count = 0;
  for (const page of pages) {
    for (const match of page.text.matchAll(/<\/?(helios-[a-z0-9-]+)/g)) {
      count += 1;
      if (!tags.has(match[1])) {
        const line = page.text.slice(0, match.index).split('\n').length;
        unknown.push(`${page.name}:${line} <${match[1]}>`);
      }
    }
  }
  assert.ok(count > 50, 'the pages mention tags');
  assert.deepEqual(unknown, []);
});

test('every relative link of the guide resolves to a file', () => {
  const broken = [];
  let count = 0;
  for (const page of pages) {
    for (const match of prose(page.text).matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = match[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) continue;
      count += 1;
      const file = target.split('#')[0];
      const resolved = path.resolve(path.dirname(page.file), decodeURIComponent(file));
      if (!fs.existsSync(resolved)) broken.push(`${page.name}: ${target}`);
    }
  }
  assert.ok(count > 20, 'the pages link to each other');
  assert.deepEqual(broken, []);
});

test('every link to a section of a guide page names a heading of that page', () => {
  // GitHub's anchors: lower case, punctuation dropped, spaces as hyphens.
  const anchor = (heading) => heading.trim().toLowerCase().replace(/`/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
  const anchors = new Map(pages.map((page) => [page.name, new Set(
    prose(page.text).split('\n').filter((line) => /^#{1,6} /.test(line)).map((line) => anchor(line.replace(/^#+\s*/, ''))),
  )]));
  const broken = [];
  for (const page of pages) {
    for (const match of prose(page.text).matchAll(/\]\(([^)\s]*#[^)\s]+)\)/g)) {
      const [file, hash] = match[1].split('#');
      if (/^[a-z][a-z0-9+.-]*:/i.test(file)) continue;
      const name = file ? path.basename(file) : page.name;
      if (file && path.dirname(path.resolve(path.dirname(page.file), file)) !== GUIDE) continue;
      if (!anchors.get(name)?.has(hash)) broken.push(`${page.name}: ${match[1]}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('every js example parses', () => {
  const failures = [];
  let count = 0;
  for (const page of pages) {
    for (const block of codeBlocks(page.text)) {
      if (!['js', 'javascript', 'mjs'].includes(block.language)) continue;
      count += 1;
      try {
        // eslint-disable-next-line no-new
        new AsyncFunction(parsable(block.code));
      } catch (error) {
        failures.push(`${page.name}:${block.line} ${error.message}`);
      }
    }
  }
  assert.ok(count > 30, 'the pages have examples');
  assert.deepEqual(failures, []);
});
