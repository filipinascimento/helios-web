// The source rules of the interface library: docs/ui/spec/01_architecture.md, section 19.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const UI = join(ROOT, 'src/ui');

// The library lives in these folders and files of src/ui. The 0.12 source
// paths beside them (docs/ui/spec/14_compatibility.md, section 9) are modules
// that re-export from the library until 1.0: `LEGACY_PATHS` below.
const FOLDERS = ['theme', 'core', 'components', 'views', 'workspace', 'compat'];
const ROOT_FILES = ['index.js', 'elements.js', 'defineHeliosUI.js', 'builtins.js', 'quickControls.js'];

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

const isIn = (file, ...prefixes) => prefixes.some((prefix) => file.name.startsWith(prefix));
const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

function layerOf(name) {
  if (name.startsWith('theme/')) return 0;
  if (name.startsWith('core/')) return 1;
  if (/^components\/(controls|settings|data|charts|editors)\//.test(name)) return 2;
  if (/^components\/(surfaces|windows|docks|bars)\//.test(name)) return 3;
  if (name.startsWith('views/')) return 4;
  return 5;   // workspace, compat and the files at the root
}

function report(violations) {
  assert.deepEqual(violations, [], `\n${violations.join('\n')}`);
}

function each(pattern, check) {
  const violations = [];
  for (const file of files) {
    const source = withoutComments(file.source);
    for (const match of source.matchAll(pattern)) {
      const message = check(file, match, source);
      if (message) violations.push(`${file.name}: ${message}`);
    }
  }
  return violations;
}

test('rules-01: imports follow the layers', () => {
  const violations = [];
  for (const file of files) {
    const from = layerOf(file.name);
    for (const match of withoutComments(file.source).matchAll(/(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const specifier = match[1] ?? match[2];
      if (!specifier.startsWith('.')) {
        // Binary table codecs are confined to the lazy table reader.
        if (file.name === 'components/data/tables/columnarTable.js'
          && ['@uwdata/flechette', 'hyparquet', 'hyparquet-compressors', 'lz4js'].includes(specifier)) continue;
        // One file reads the codes of the attribute types from the network package; every other works with its names.
        if (file.name !== 'components/data/attributes.js' || specifier !== 'helios-network') violations.push(`${file.name} imports the package "${specifier}"`);
        continue;
      }
      const target = relative(UI, resolve(dirname(file.path), specifier)).split('\\').join('/');
      if (target.startsWith('..')) {
        violations.push(`${file.name} imports ${specifier}, which is outside src/ui`);
        continue;
      }
      const to = layerOf(target);
      if (to > from) violations.push(`${file.name} (layer ${from}) imports ${target} (layer ${to})`);
      if (from === 0 && !target.startsWith('theme/')) violations.push(`${file.name} imports ${target}: the theme layer imports nothing else`);
    }
  }
  report(violations);
});

test('rules-02 (core-define-03): only core/define.js registers a custom element', () => {
  report(each(/customElements\s*\.\s*define\s*\(|\.define\(\s*name\s*,/g, (file) => (file.name === 'core/define.js' ? null : 'calls customElements.define')));
});

test('rules-03 (core-define-04): no element is created from a tag string that starts with helios-', () => {
  report(each(/createElement\(\s*['"`]helios-/g, () => 'creates a Helios element from a tag string; pass the class to el()'));
});

test('rules-04 (core-context-05): no reach into the page', () => {
  report(each(/document\s*\??\.\s*(getElementById|querySelector(?:All)?|body|documentElement)\b/g, (file, match) => (
    isIn(file, 'core/', 'compat/', 'theme/') ? null : `uses document.${match[1]}`
  )));
});

test('rules-05: listeners on the window or the document go through this.listen', () => {
  report(each(/\b(window|document)\s*\.\s*addEventListener\s*\(/g, (file, match) => (
    isIn(file, 'core/', 'theme/') ? null : `calls ${match[1]}.addEventListener; use this.listen(${match[1]}, ...)`
  )));
});

// --- Style sheets -----------------------------------------------------------

const NAMED_COLORS = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkturquoise darkviolet deeppink deepskyblue dimgray dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' '));

function styleSheets(file) {
  const sheets = [];
  // A component sheet is written with css`...`; the theme's base sheet is exported as text.
  for (const match of file.source.matchAll(/(?:css|Text\s*=\s*)`([\s\S]*?)`/g)) sheets.push(match[1].replace(/\/\*[\s\S]*?\*\//g, ''));
  return sheets;
}

// Splits CSS text into rules: { prelude, body } with nested rules for at-rules.
function parseRules(css) {
  const rules = [];
  let index = 0;
  while (index < css.length) {
    const open = css.indexOf('{', index);
    if (open < 0) break;
    const prelude = css.slice(index, open).trim();
    let depth = 1;
    let cursor = open + 1;
    while (cursor < css.length && depth > 0) {
      if (css[cursor] === '{') depth += 1;
      else if (css[cursor] === '}') depth -= 1;
      cursor += 1;
    }
    const body = css.slice(open + 1, cursor - 1);
    if (prelude.startsWith('@')) rules.push({ at: prelude, rules: /^@(media|supports|container|layer)/.test(prelude) ? parseRules(body) : [], body });
    else rules.push({ selector: prelude, body });
    index = cursor;
  }
  return rules;
}

function flatten(rules, context = []) {
  return rules.flatMap((rule) => (rule.at ? [{ ...rule, context }, ...flatten(rule.rules, [...context, rule.at])] : [{ ...rule, context }]));
}

function stripGroups(selector, name) {
  // Removes every `:name( ... )` group, with nesting.
  let out = '';
  let index = 0;
  while (index < selector.length) {
    if (selector.startsWith(`:${name}(`, index)) {
      let depth = 1;
      index += name.length + 2;
      while (index < selector.length && depth > 0) {
        if (selector[index] === '(') depth += 1;
        else if (selector[index] === ')') depth -= 1;
        index += 1;
      }
    } else {
      out += selector[index];
      index += 1;
    }
  }
  return out;
}

const styleFiles = files.filter((file) => file.name.endsWith('.styles.js'));

test('rules-06 (core-styles-03): no colour literal in a style file outside theme/', () => {
  const violations = [];
  for (const file of styleFiles) {
    if (isIn(file, 'theme/')) continue;
    for (const css of styleSheets(file)) {
      for (const rule of flatten(parseRules(css))) {
        if (rule.at) continue;
        for (const declaration of rule.body.split(';')) {
          const [property, ...rest] = declaration.split(':');
          const value = rest.join(':').trim();
          if (!value) continue;
          const bare = value.replace(/var\([^()]*(?:\([^()]*\)[^()]*)*\)/g, ' ');
          if (/#[0-9a-f]{3,8}\b/i.test(bare) || /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i.test(bare)) {
            violations.push(`${file.name}: "${property.trim()}: ${value}" has a colour literal`);
            continue;
          }
          if (/^(?:transition|animation|will-change|font|grid|content)/.test(property.trim())) continue;
          for (const word of bare.toLowerCase().match(/[a-z]+/g) ?? []) {
            if (NAMED_COLORS.has(word)) violations.push(`${file.name}: "${property.trim()}: ${value}" names the colour ${word}`);
          }
        }
      }
    }
  }
  report(violations);
});

test('rules-07 (core-styles-04, core-styles-06): selectors use one class, with no id, tag or !important, and no viewport queries', () => {
  const violations = [];
  for (const file of styleFiles) {
    const theme = isIn(file, 'theme/');
    for (const css of styleSheets(file)) {
      if (/!important/.test(css)) violations.push(`${file.name}: uses !important`);
      for (const rule of flatten(parseRules(css))) {
        if (rule.at) {
          if (/^@media/.test(rule.at) && /\(\s*(?:min-|max-)?(?:width|height|aspect-ratio|orientation)\b|\b(?:width|height)\s*[<>]/.test(rule.at)) {
            violations.push(`${file.name}: "${rule.at}" is a viewport query; use data-layout`);
          }
          continue;
        }
        for (const selector of rule.selector.split(/,(?![^(]*\))/)) {
          const text = selector.trim();
          // Attribute values and the arguments of :dir(), :lang() and :nth-*() are not selectors.
          const plain = text.replace(/\[[^\]]*\]/g, '').replace(/:(?:dir|lang|nth-[a-z-]+)\([^)]*\)/gi, '');
          if (/#[a-z]/i.test(plain)) violations.push(`${file.name}: "${text}" selects by id`);
          // A tag name is a bare word that follows the start, a combinator or an opening bracket.
          if (/(?:^|[\s>+~(,])(?!where\b|is\b|not\b|has\b)[a-z][a-z0-9-]*(?![a-z0-9-]*\()/i.test(plain.replace(/::?[a-z-]+/gi, (pseudo) => (pseudo.endsWith('(') ? pseudo : pseudo.replace(/[a-z-]+/i, ''))))) {
            violations.push(`${file.name}: "${text}" selects by tag name`);
          }
          if (theme) continue;
          // Specificity of one class, so that a host overrides any state with one class.
          const counted = stripGroups(plain, 'where');
          const classes = counted.match(/\.[a-z_-][\w-]*/gi) ?? [];
          const pseudoClasses = (counted.replace(/::[a-z-]+/gi, '').match(/:[a-z-]+/gi) ?? []);
          if (classes.length !== 1 || pseudoClasses.length > 0) {
            violations.push(`${file.name}: "${text}" has a specificity other than one class; put modifiers and states inside :where()`);
          }
        }
      }
    }
  }
  report(violations);
});

// --- Element classes --------------------------------------------------------

function elementClasses(file) {
  const classes = [];
  const source = withoutComments(file.source);
  for (const match of source.matchAll(/(export\s+)?class\s+(\w+)\s+extends\s+(Helios\w+)\s*\{/g)) {
    const start = match.index + match[0].length;
    let depth = 1;
    let cursor = start;
    while (cursor < source.length && depth > 0) {
      if (source[cursor] === '{') depth += 1;
      else if (source[cursor] === '}') depth -= 1;
      cursor += 1;
    }
    const body = source.slice(start, cursor - 1);
    classes.push({
      name: match[2],
      exported: Boolean(match[1]),
      abstract: /static\s+abstract\s*=\s*true/.test(body),
      hasTag: /static\s+tag\s*=\s*['"`][a-z]+-[a-z0-9-]+['"`]/.test(body),
    });
  }
  return classes;
}

test('rules-08: one element class per file', () => {
  const violations = [];
  for (const file of files) {
    if (!isIn(file, 'components/', 'views/')) continue;
    const classes = elementClasses(file);
    if (classes.length > 1) violations.push(`${file.name}: declares ${classes.map((entry) => entry.name).join(', ')}`);
  }
  report(violations);
});

test('rules-09: every concrete element class has a static tag', () => {
  const violations = [];
  for (const file of files) {
    for (const entry of elementClasses(file)) {
      if (!entry.abstract && !entry.hasTag) violations.push(`${file.name}: ${entry.name} has no static tag`);
    }
  }
  report(violations);
});

test('rules-10: every element class is exported from src/ui/index.js', async () => {
  const library = await import('../src/ui/index.js');
  const violations = [];
  for (const file of files) {
    if (!isIn(file, 'components/', 'views/', 'workspace/', 'core/')) continue;
    for (const entry of elementClasses(file)) {
      if (typeof library[entry.name] !== 'function') violations.push(`${file.name}: ${entry.name} is not exported`);
    }
  }
  report(violations);
});

test('rules-10: every concrete element class is in the list defineHeliosUI registers', async () => {
  const library = await import('../src/ui/index.js');
  const listed = new Set(library.HELIOS_UI_ELEMENTS);
  const violations = [];
  for (const file of files) {
    for (const entry of elementClasses(file)) {
      if (entry.abstract) continue;
      if (!listed.has(library[entry.name])) violations.push(`${file.name}: ${entry.name} is not in elements.js`);
    }
  }
  const tags = library.HELIOS_UI_ELEMENTS.map((Class) => Class.tag);
  assert.equal(new Set(tags).size, tags.length, 'two classes share a tag');
  report(violations);
});

test('rules-11: every component has an entry in the gallery manifest', async () => {
  const library = await import('../src/ui/index.js');
  const { entries } = await import('../docs/ui-gallery/entries/index.js');
  const shown = new Set(entries.flatMap((entry) => [entry.component, ...(entry.components ?? [])]));
  const violations = [];
  for (const file of files) {
    if (!isIn(file, 'components/')) continue;
    for (const entry of elementClasses(file)) {
      if (entry.abstract) continue;
      if (!shown.has(library[entry.name])) violations.push(`${file.name}: ${entry.name} has no gallery entry`);
    }
  }
  report(violations);
});

test('rules-12: user-visible text comes from the strings catalogue', () => {
  const violations = [];
  const patterns = [
    /\.(textContent|title|placeholder|ariaLabel)\s*=\s*(['"`])(?=[^'"`]*[A-Za-z]{2})[^'"`$]*\2/g,
    /setAttribute\(\s*['"](aria-label|title|placeholder|aria-description)['"]\s*,\s*(['"`])(?=[^'"`]*[A-Za-z]{2})[^'"`$]*\2/g,
    /[{,]\s*['"]?(text|title|placeholder|aria-label)['"]?\s*:\s*(['"`])(?=[^'"`]*[A-Za-z]{2})[^'"`$]*\2/g,
  ];
  for (const file of files) {
    if (!isIn(file, 'components/', 'views/', 'workspace/') || file.name.endsWith('.styles.js')) continue;
    const source = withoutComments(file.source);
    for (const pattern of patterns) {
      for (const match of source.matchAll(pattern)) violations.push(`${file.name}: ${match[0].trim()}`);
    }
  }
  report(violations);
});

// Files that may keep state at module level, and why.
const MODULE_STATE = new Map([
  ['core/define.js', 'warns once about a second copy of the library'],
  ['core/styles.js', 'remembers which sheets each root has adopted'],
  ['core/ids.js', 'the id counter'],
  ['core/registry.js', 'the default registry'],
  ['core/context.js', 'provider tables keyed by element, and the live consumers'],
  ['core/overlay.js', 'the fallback layer of each root'],
  ['core/strings.js', 'warns once per missing key'],
  ['core/dev.js', 'warns once per key'],
  ['core/children.js', 'the child observer of each window, and the callback of each watched element'],
  ['core/reasons.js', 'the listeners of each Helios instance, shared by the views that follow it and held weakly'],
  ['theme/Theme.js', 'the table of defined themes and the theme sheet of each document'],
]);

test('rules-13: no module-level state outside the listed files', () => {
  const violations = [];
  for (const file of files) {
    if (MODULE_STATE.has(file.name)) continue;
    const source = withoutComments(file.source);
    for (const match of source.matchAll(/^(let\s+\w+|(?:export\s+)?const\s+\w+\s*=\s*new\s+(?:Map|Set|WeakMap|WeakSet)\b)/gm)) {
      violations.push(`${file.name}: ${match[1]}`);
    }
  }
  report(violations);
});

test('rules-14: no browser storage', () => {
  report(each(/\b(localStorage|sessionStorage|indexedDB)\b/g, (file, match) => `uses ${match[1]}`));
});

test('rules-15 (panels-columns-07): only HeliosColumns attaches a shadow root of its own, and core/isolation.js the one of isolate: true', () => {
  const HOME = 'components/surfaces/HeliosColumns.js';
  // The option `isolate: true` puts the whole workspace in one shadow root, on a host the shell makes.
  const ISOLATION = 'core/isolation.js';
  report(each(/\battachShadow\b/g, (file) => (file.name === HOME || file.name === ISOLATION ? null : 'attaches a shadow root')));
  const home = files.find((file) => file.name === HOME);
  assert.ok(home, `${HOME} exists`);
  assert.equal([...withoutComments(home.source).matchAll(/\battachShadow\b/g)].length, 1);
});

test('rules-16 (data-source-06): no component keeps a buffer of the network in a field', () => {
  // The memory of the network moves when it grows: a view of it, or a reader made from one, lives for one
  // `withBufferAccess` call. docs/ui/spec/09_data_and_charts.md, section 1.
  const BUFFER = /this\s*\.\s*#?\w+\s*(?:\?\?=|\|\|=|=)(?!=)[^;]*?\b(get\w*AttributeBuffer\w*|get\w*MultiCategoryBuffers|nodeIndices|edgeIndices|edgesView|HEAP\w+|cellReader)\b/g;
  report(each(BUFFER, (file, match) => (isIn(file, 'components/', 'views/', 'workspace/') ? `a field keeps "${match[1]}"` : null)));
});

// The 0.12 source paths: each is a re-export, with no code of its own beyond what the two files named in
// 18_as_built.md keep (`state/Store.js`, `utils/colormapPreview.js`).
const LEGACY_FOLDERS = ['controls', 'panels', 'state', 'web-components', 'style', 'utils'];
const LEGACY_ROOT_FILES = ['HeliosUI.js', 'panelIcons.js'];
const legacyFiles = [
  ...LEGACY_FOLDERS.flatMap((folder) => walk(join(UI, folder))),
  ...LEGACY_ROOT_FILES.map((name) => join(UI, name)),
].map((path) => ({ path, name: relative(UI, path).split('\\').join('/'), source: readFileSync(path, 'utf8') }));

test('rules-17 (compat-layer-03): only the deprecated layer, HeliosUI.js, the entries and the 0.12 source paths import from compat/', () => {
  // `compat/deprecate.js` is the notice every module warns through (the engine and its toolbar do), so anyone may
  // import it. Everything else of the layer is reached through the class `HeliosUI` and the entry alone.
  const MAY_IMPORT = new Set(['index.js', 'workspace/HeliosUI.js']);
  const IMPORT = /(?:import|export)\s[^;]*?from\s+['"]([^'"]*compat\/([\w.-]+))['"]/g;
  report(each(IMPORT, (file, match) => {
    if (isIn(file, 'compat/') || MAY_IMPORT.has(file.name) || match[2] === 'deprecate.js') return null;
    return `imports ${match[1]}`;
  }));
  // The engine: the notice alone.
  const engine = [];
  const ENGINE = join(ROOT, 'src');
  for (const path of walk(ENGINE)) {
    const name = relative(ENGINE, path).split('\\').join('/');
    if (name.startsWith('ui/') || name === 'index.js') continue;
    for (const match of withoutComments(readFileSync(path, 'utf8')).matchAll(IMPORT)) {
      if (match[2] !== 'deprecate.js') engine.push(`${name}: imports ${match[1]}`);
    }
  }
  report(engine);
  // A 0.12 path has re-exports and nothing else that reaches further than the library: no import from the engine.
  const legacy = [];
  for (const file of legacyFiles) {
    for (const match of withoutComments(file.source).matchAll(/from\s+['"]((?:\.\.\/)+)([^'"]+)['"]/g)) {
      const up = match[1].length / 3;
      const depth = file.name.split('/').length - 1;
      if (up > depth && !(file.name === 'utils/colormapPreview.js' || file.name === 'utils/channelConfig.js')) legacy.push(`${file.name}: imports ${match[1]}${match[2]}`);
    }
  }
  report(legacy);
  assert.ok(legacyFiles.length >= 30, `only ${legacyFiles.length} files at the 0.12 paths`);
});

test('rules: the checked tree is not empty', () => {
  assert.ok(files.length >= 25, `only ${files.length} files`);
  assert.ok(styleFiles.length >= 3);
});
