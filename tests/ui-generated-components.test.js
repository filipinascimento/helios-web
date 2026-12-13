// Components, gallery, strings and icons: docs/ui/spec/16_testing.md, section 6.4; docs/ui/spec/01_architecture.md,
// sections 13 (strings) and 14 (icons).
//
// The source is walked as tests/ui-source-rules.test.js walks it (the library folders of src/ui and its root
// files). What the source rules check already is not checked again: that a concrete class has a static tag
// (rules-09), is exported (rules-10), is in elements.js (rules-10), and that a component under components/ has
// a gallery entry (rules-11).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import * as library from '../src/ui/index.js';
import { STRINGS_EN } from '../src/ui/core/strings.en.js';
import { ICON_PATHS } from '../src/ui/core/icons.js';
import { entries as galleryEntries } from '../docs/ui-gallery/entries/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const UI = join(ROOT, 'src/ui');
const FOLDERS = ['theme', 'core', 'components', 'views', 'workspace', 'compat'];
const ROOT_FILES = ['index.js', 'elements.js', 'defineHeliosUI.js', 'builtins.js'];

function walk(folder) {
  const found = [];
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) found.push(...walk(path));
    else if (name.endsWith('.js')) found.push(path);
  }
  return found;
}

const files = [
  ...FOLDERS.flatMap((folder) => {
    try { return walk(join(UI, folder)); } catch { return []; }
  }),
  ...ROOT_FILES.map((name) => join(UI, name)),
].map((path) => ({ path, name: relative(UI, path).split('\\').join('/'), source: readFileSync(path, 'utf8') }));

const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

// Findings, each with a note: the test passes with them and fails when a new one appears or one is fixed.
const KNOWN_GAPS = Object.freeze({
  // Element classes outside components/ with no gallery entry (rules-11 covers components/ only).
  gallery: Object.freeze({
    HeliosScope: 'The context root; no gallery entry shows it on its own (every entry is mounted inside one).',
    HeliosWorkspace: 'The shell root; no gallery entry.',
    HeliosWorkspaceView: 'Views have no gallery entries; they are shown by the view tests on the workspace page.',
    HeliosDataView: 'As above.',
    HeliosInspectView: 'As above.',
    HeliosAnalyzeView: 'As above.',
    HeliosMappingView: 'As above.',
    HeliosLayoutView: 'As above.',
    HeliosSceneView: 'As above.',
    HeliosExportView: 'As above.',
  }),
  // Element classes whose class JSDoc block is missing or not marked @public.
  jsdoc: Object.freeze({
    HeliosWorkspace: 'No JSDoc block before `export class HeliosWorkspace` (src/ui/workspace/HeliosWorkspace.js).',
  }),
  // Element classes with no section of their own in a specification file.
  spec: Object.freeze({
    HeliosDocumentSwitch: 'Not named in any specification; file 13, section 7 describes the workspace switch without the class (it is in 18_as_built.md neither).',
    HeliosSettingNote: 'Named only in 18_as_built.md (notes, file 04 section 9); file 04 has no section for the element.',
  }),
  // Catalogue keys that no source of the library uses.
  unusedStrings: Object.freeze({
    'control.reset': 'Only tests/ui-core-foundation.test.js reads it.',
    'control.unknownKey': 'No use.',
    'action.reset': 'No use.',
    'action.retry': 'No use.',
    'action.apply': 'No use.',
    'action.done': 'No use.',
    'number.increase': 'No use: the number field has no step buttons with names.',
    'number.decrease': 'No use, as above.',
    'interval.low': 'No use.',
    'interval.high': 'No use.',
    'select.placeholder': 'No use.',
    'color.pick': 'No use.',
    'checklist.all': 'No use.',
    'checklist.none': 'No use.',
    'checklist.search': 'No use.',
    'checklist.more.one': 'No use (nor of checklist.more.other).',
    'checklist.more.other': 'No use, as above.',
    'disclosure.show': 'No use.',
    'disclosure.hide': 'No use.',
    'tabs.label': 'No use.',
    'channelEditor.ranges': 'No use.',
    'slider.value': 'No use: the value control names its slider without it.',
    'dock.resizeHint.left': 'No use: HeliosDockResizer uses dock.resize.<side> only, with no hint.',
    'dock.resizeHint.right': 'No use, as above.',
    'dock.resizeHint.top': 'No use, as above.',
    'dock.resizeHint.bottom': 'No use, as above.',
  }),
  // Icon names used in the source that the icon set does not have.
  icons: Object.freeze({
    custom: 'HeliosPanelHeader draws `this.icon || \'custom\'`; there is no icon `custom`, so a panel without an icon gets the fallback `panel` icon.',
  }),
});

/** Compares found problems with a family of KNOWN_GAPS: new ones fail, and so do gaps that are gone. */
function compare(family, found, t) {
  const gaps = KNOWN_GAPS[family];
  const fresh = [...found.keys()].filter((name) => !Object.hasOwn(gaps, name)).map((name) => `${name}: ${found.get(name)}`);
  const fixed = Object.keys(gaps).filter((name) => !found.has(name)).map((name) => `${name} is no longer a gap of "${family}": remove it from KNOWN_GAPS`);
  t.diagnostic(`known gaps (${family}): ${Object.keys(gaps).join(', ') || 'none'}`);
  assert.deepEqual([...fresh, ...fixed], []);
}

// --- Element classes ----------------------------------------------------------------------------------------

const listedClasses = new Set(library.HELIOS_UI_ELEMENTS);
const elements = Object.entries(library)
  .filter(([, value]) => typeof value === 'function' && listedClasses.has(value))
  .map(([name, Class]) => ({
    name,
    Class,
    file: files.find((file) => new RegExp(`\\bclass\\s+${name}\\s+extends\\b`).test(withoutComments(file.source))) ?? null,
  }));

const kebab = (name) => `helios-${name.replace(/^Helios/, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').toLowerCase()}`;

const SPEC = join(ROOT, 'docs/ui/spec');
// The specification files of the components (01 to 15); 18_as_built.md records differences, not sections.
const specLines = readdirSync(SPEC).filter((name) => /^(0[1-9]|1[0-5])_.*\.md$/.test(name))
  .flatMap((name) => readFileSync(join(SPEC, name), 'utf8').split('\n'));
const headings = specLines.filter((line) => /^#{1,6} /.test(line));
// The line that opens a component's section: "`<helios-text-field>` and `<helios-search-field>` · extend `HeliosControl` · …".
const anatomyLines = specLines.filter((line) => /^`<helios-[a-z-]+>`.*·\s*extends?\b/.test(line));

test('every element class exported and listed has an element class, a source file and a tag named after it', () => {
  assert.ok(elements.length >= 60, `only ${elements.length} element classes`);
  assert.equal(elements.length, listedClasses.size, 'every class of elements.js is exported from src/ui/index.js');
  const problems = [];
  for (const { name, Class, file } of elements) {
    if (!file) problems.push(`${name}: no source file under src/ui declares it`);
    // docs/ui/spec/00_conventions.md, section 3: the tag is helios- and the name in kebab case.
    if (Class.tag !== kebab(name)) problems.push(`${name}: tag "${Class.tag}", expected "${kebab(name)}"`);
  }
  assert.deepEqual(problems, []);
});

test('every element class outside components/ has a gallery entry that uses it', (t) => {
  const shown = new Set(galleryEntries.flatMap((entry) => [entry.component, ...(entry.components ?? [])]));
  const found = new Map();
  for (const { name, Class, file } of elements) {
    if (file?.name.startsWith('components/')) continue;
    if (!shown.has(Class)) found.set(name, `${file?.name}: no entry of docs/ui-gallery/entries/ uses it`);
  }
  compare('gallery', found, t);
});

test('every element class has a class JSDoc block marked @public', (t) => {
  const found = new Map();
  for (const { name, file } of elements) {
    if (!file) continue;
    const block = new RegExp(`(/\\*\\*(?:(?!\\*/)[\\s\\S])*\\*/)\\s*export\\s+class\\s+${name}\\b`).exec(file.source);
    if (!block) found.set(name, `${file.name}: no JSDoc block before the class`);
    else if (!/@public\b/.test(block[1])) found.set(name, `${file.name}: the class JSDoc has no @public`);
  }
  compare('jsdoc', found, t);
});

test('every element class has a section with its name in a specification file', (t) => {
  const found = new Map();
  for (const { name, Class } of elements) {
    const word = new RegExp(`\\b${name}\\b`);
    const tag = `<${Class.tag}>`;
    const view = typeof Class.id === 'string' && Class.keys !== undefined ? `view (\`${Class.id}\`)` : null;
    const has = headings.some((line) => word.test(line) || line.includes(tag) || (view && line.includes(view)))
      || anatomyLines.some((line) => line.includes(`\`${tag}\``));
    if (!has) found.set(name, 'no heading or anatomy line of files 01 to 15 names the class, its tag or its view id');
  }
  compare('spec', found, t);
});

// --- Strings ------------------------------------------------------------------------------------------------

const catalogue = new Set(Object.keys(STRINGS_EN));
const KEY = /^[a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9_@-]+)+$/;
const PLURAL = /\.(zero|one|two|few|many|other)$/;
const sources = files.filter((file) => file.name !== 'core/strings.en.js').map((file) => ({ ...file, code: withoutComments(file.source) }));

// The text of an expression that starts at `start`, up to the comma, semicolon or bracket that ends it.
function expressionAt(source, start) {
  let depth = 0;
  let quote = null;
  let index = start;
  for (; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (char === '\\') index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '\'' || char === '"' || char === '`') quote = char;
    else if ('([{'.includes(char)) depth += 1;
    else if (')]}'.includes(char)) {
      if (depth === 0) break;
      depth -= 1;
    } else if ((char === ',' || char === ';') && depth === 0) break;
  }
  return source.slice(start, index);
}

const literal = (text) => /^\s*(['"])([^'"\n]*)\1\s*$/.exec(text)?.[2] ?? /^\s*`([^`$]*)`\s*$/.exec(text)?.[1] ?? null;
const template = (text) => /^\s*`([^`]*\$\{[^`]*)`\s*$/.exec(text)?.[1] ?? null;

// Where a string key is used: t('…') (this.t, a context's t), resolveString(catalogue, '…'), and the label
// fields of the command, tool, rail and panel tables that hold keys.
function stringUses() {
  const keys = [];
  const families = [];
  for (const { name, code } of sources) {
    const add = (text, how) => {
      const key = literal(text);
      if (key !== null) {
        if (KEY.test(key)) keys.push({ key, file: name, how });
        return;
      }
      const shape = template(text);
      if (shape && /^[a-z][a-zA-Z0-9]*\./.test(shape)) families.push({ shape, file: name, how });
    };
    for (const match of code.matchAll(/(?<![\w$])t\(\s*/g)) add(expressionAt(code, match.index + match[0].length), 't()');
    for (const match of code.matchAll(/\bresolveString\(\s*/g)) {
      const start = match.index + match[0].length;
      const first = expressionAt(code, start);
      if (code[start + first.length] === ',') add(expressionAt(code, start + first.length + 1), 'resolveString()');
    }
    for (const match of code.matchAll(/\b(labelKey|label|hint|shortLabel|menuLabel|title|caption)\s*:\s*(['"])([^'"\n]+)\2/g)) {
      if (KEY.test(match[3])) keys.push({ key: match[3], file: name, how: `${match[1]}:` });
    }
  }
  return { keys, families };
}

// A template literal of the source whose text starts with a literal segment and a dot names a family of keys:
// each `${…}` stands for one segment of a key, and an `${….id}` for one or more (the ids of commands and tools
// have dots: `rail.action.${action.id}.label` is `rail.action.network.open.label`).
const SEGMENT = '[A-Za-z0-9_@-]+';
function familyPattern(shape) {
  let pattern = '';
  let rest = shape;
  for (let match = /\$\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(rest); match; match = /\$\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(rest)) {
    pattern += rest.slice(0, match.index).replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
    pattern += /(^|\.)id$/i.test(match[1].trim()) ? `${SEGMENT}(?:\\.${SEGMENT})*` : SEGMENT;
    rest = rest.slice(match.index + match[0].length);
  }
  return new RegExp(`^${pattern}${rest.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')}$`);
}

function sourceFamilies() {
  const found = new Map();
  for (const { name, code } of sources) {
    for (const match of code.matchAll(/`([a-z][a-zA-Z0-9]*\.[^`]*?\$\{[^`]*)`/g)) {
      const shape = match[1];
      const pattern = familyPattern(shape);
      if (!found.has(shape)) found.set(shape, { pattern, files: new Set() });
      found.get(shape).files.add(name);
    }
  }
  return found;
}

test('every string key used in the source exists in the catalogue', (t) => {
  const { keys, families } = stringUses();
  assert.ok(keys.length > 300, `only ${keys.length} uses found`);
  const missing = keys
    .filter(({ key }) => !catalogue.has(key) && !catalogue.has(`${key}.other`))
    .map(({ key, file, how }) => `${file}: ${how} "${key}"`);
  // A key built in place (t(`status.${name}`)) must name at least one key of the catalogue.
  const all = sourceFamilies();
  const empty = families
    .filter(({ shape }) => ![...catalogue].some((key) => all.get(shape)?.pattern.test(key) || all.get(shape)?.pattern.test(key.replace(PLURAL, ''))))
    .map(({ shape, file, how }) => `${file}: ${how} \`${shape}\` matches no key of the catalogue`);
  t.diagnostic(`${keys.length} literal uses of ${new Set(keys.map(({ key }) => key)).size} keys; ${families.length} keys built in place`);
  assert.deepEqual([...missing, ...empty], []);
});

test('every key of the catalogue is used by the source', (t) => {
  const literals = new Set();
  for (const { code } of sources) {
    for (const match of code.matchAll(/(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g)) if (KEY.test(match[2])) literals.add(match[2]);
    for (const match of code.matchAll(/`([^`$]*)`/g)) if (KEY.test(match[1])) literals.add(match[1]);
  }
  const families = sourceFamilies();
  const byFamily = new Map();
  const found = new Map();
  for (const key of catalogue) {
    // A plural form is used when its key without the suffix is (resolveString picks the form from `count`).
    if (literals.has(key) || (PLURAL.test(key) && literals.has(key.replace(PLURAL, '')))) continue;
    const family = [...families].find(([, { pattern }]) => pattern.test(key) || (PLURAL.test(key) && pattern.test(key.replace(PLURAL, ''))));
    if (family) {
      byFamily.set(family[0], (byFamily.get(family[0]) ?? 0) + 1);
      continue;
    }
    found.set(key, 'no literal and no key built in place names it');
  }
  t.diagnostic(`${catalogue.size} catalogue keys; ${[...byFamily.values()].reduce((sum, count) => sum + count, 0)} used only through keys built in place: ${[...byFamily].map(([shape, count]) => `\`${shape}\` (${count})`).join(', ')}`);
  compare('unusedStrings', found, t);
});

// --- Icons --------------------------------------------------------------------------------------------------

const registeredIcons = new Set(Object.keys(ICON_PATHS));
// The literals that are a value of an expression: the whole of it, or a branch of ?:, || or ??.
const alternatives = (text) => [...text.matchAll(/(?:^|\?|:|\|\||\?\?)\s*(['"])([a-z][a-z0-9-]*)\1\s*(?=$|:|\))/g)].map((match) => match[2]);

test('every icon name used in the source is in the icon set', (t) => {
  const uses = [];
  for (const { name, code } of sources) {
    if (name === 'core/icons.js' || name.endsWith('.styles.js')) continue;
    const add = (icon, how) => uses.push({ icon, file: name, how });
    // icon: …, static icon = …, iconName = …, saveIcon: …
    for (const match of code.matchAll(/\b(?:icon|iconName|[a-z]+Icon)\s*(?::|=(?![=>]))\s*/g)) {
      for (const icon of alternatives(expressionAt(code, match.index + match[0].length))) add(icon, 'icon value');
    }
    // setIcon(svg, name, …): the second argument.
    for (const match of code.matchAll(/\bsetIcon\(\s*/g)) {
      const start = match.index + match[0].length;
      const first = expressionAt(code, start);
      if (code[start + first.length] === ',') for (const icon of alternatives(expressionAt(code, start + first.length + 1))) add(icon, 'setIcon()');
    }
    // icon(name), iconPath(name), iconShapes(name), hasIcon(name): the first argument.
    for (const match of code.matchAll(/\b(?:icon|iconPath|iconShapes|hasIcon)\(\s*/g)) {
      for (const icon of alternatives(expressionAt(code, match.index + match[0].length))) add(icon, 'icon call');
    }
    for (const match of code.matchAll(/\bstatic\s+tabIcons\s*=\s*\{([^}]*)\}/g)) {
      for (const value of match[1].matchAll(/:\s*(['"])([a-z][a-z0-9-]*)\1/g)) add(value[2], 'tabIcons');
    }
    for (const match of code.matchAll(/ICON_PATHS\[\s*(['"])([a-z][a-z0-9-]*)\1\s*\]/g)) add(match[2], 'ICON_PATHS[]');
  }
  // Names built in place: the channels of the mapping board (`channel-${id}`), the kinds of an attribute
  // (ATTRIBUTE_KIND_ICONS), and the views' own icons.
  for (const scope of library.CHANNEL_SCOPES) {
    for (const channel of library.listChannels(scope)) add(`channel-${channel.id}`, `listChannels('${scope}')`, 'editors/channels.js');
  }
  for (const [kind, icon] of Object.entries(library.ATTRIBUTE_KIND_ICONS)) add(icon, `ATTRIBUTE_KIND_ICONS.${kind}`, 'editors/boardModel.js');
  for (const View of library.BUILTIN_VIEWS) {
    if (View.icon) add(View.icon, `${View.name}.icon`, 'views');
    for (const icon of Object.values(View.tabIcons ?? {})) add(icon, `${View.name}.tabIcons`, 'views');
  }
  function add(icon, how, file) { uses.push({ icon, file, how }); }
  assert.ok(uses.length > 80, `only ${uses.length} icon uses found`);
  // The document glyphs are asked for as `document-${name}` with a registered fallback.
  assert.ok([...registeredIcons].some((name) => name.startsWith('document-')), 'no document- icons');
  const found = new Map();
  for (const { icon, file, how } of uses) if (!registeredIcons.has(icon) && !found.has(icon)) found.set(icon, `${file}: ${how}`);
  t.diagnostic(`${uses.length} uses of ${new Set(uses.map(({ icon }) => icon)).size} icon names; ${registeredIcons.size} icons in the set`);
  compare('icons', found, t);
});
