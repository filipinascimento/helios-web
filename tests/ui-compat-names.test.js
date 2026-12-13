// Every 0.12 name that file 14 keeps or deprecates resolves: docs/ui/spec/14_compatibility.md, sections 3 to 9
// (check compat-layer-01), over the list scripts/ui-compat-list.mjs extracts into tests/ui-compat-list.json.
//
// How each kind is resolved:
// - export: a named export of src/index.js (the root entry, which exported every name of section 3 in 0.12) and of
//   src/ui/index.js (the interface entry), unless AS_BUILT_EXCEPTIONS says otherwise.
// - option: the constructor of HeliosUI cannot run in Node (it builds custom elements), so an option is resolved by
//   its JSDoc: an `@param … [options.<name>]` of the constructor, or the name in backticks in such a line ("The 0.12
//   name `allowDrag` is read too"). What each option does is tested in the browser (tests/ui-compat-api.spec.js).
// - engineOption: read by src/Helios.js (`options.ui`, `options.debug`, the keys of the `ui` object). Behaviour:
//   tests/ui-compat-page.spec.js and tests/ui-engine-option.spec.js.
// - member, factory: on HeliosUI.prototype; an instance field (`helios`) by its `this.<name> =` in the constructor.
// - panelName: legacyPanelName() of src/ui/compat/names.js knows it, and legacyPanelKey() gives the id or section of
//   its row; `true`, `'default'` and `'all'` are ALL_PANELS.
// - panelMember: on PanelFacade.prototype (or set by its constructor: `id`) for the factory object; for the
//   `helios-panel` element a declared property of HeliosPanel (or an accessor of its prototype), and the attribute
//   of the row among its observed attributes.
// - panelOption: named in the JSDoc of `createPanel` (`[options.<name>]`).
// - stateHelper: UIAttribute and its statics are functions; `ui.<name>` on HeliosUI.prototype; `Store` exported by
//   its file; the engine event emitted by src/Helios.js; `Helios.UI_BINDINGS` an object.
// - sourcePath: the file exists, imports, and exports the names of its row; a row that lists none (`unchanged`,
//   `section 3`) exports every name the file exported at 489f14a (skipped when 489f14a is missing).
// - controlFactory, sourceExport: a function, class or value exported by the row's file (one of its files).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

import { COMPAT_JSON, ROOT, UNPARSED_ALLOWED, extractCompatList, formatCompatList } from '../scripts/ui-compat-list.mjs';
import { BASE, hasBase } from '../scripts/ui-port-diff.mjs';
import * as rootEntry from '../src/index.js';
import * as uiEntry from '../src/ui/index.js';
import { ALL_PANELS, legacyPanelKey, legacyPanelName } from '../src/ui/compat/names.js';

const committed = readFileSync(join(ROOT, COMPAT_JSON), 'utf8');
const list = JSON.parse(committed);
const live = (entry) => /^(kept|deprecated)\b/.test(entry.state);
const source = (path) => readFileSync(join(ROOT, path), 'utf8');

/**
 * Names that resolve otherwise than the rule of their kind says, each with the row of docs/ui/spec/18_as_built.md
 * that records it. Key: `<kind>:<name>`. `skip: true` leaves the name unresolved (it was not built); otherwise
 * `check` names the narrower check that applies.
 */
const AS_BUILT_EXCEPTIONS = Object.freeze({
  // 18, "The switch", row "The package entry": "`src/index.js` re-exports from `./ui/index.js` the interface names
  // 0.12 exported: `HeliosUI`, `createFpsThrottle`, the seven `*_PANEL_SCHEMA` constants, the seven schema helpers,
  // and the deprecated `LogSliderControls`, `PanelStack`, `TabbedPanel`, `TwoHandleRange`, `UIAttribute`,
  // `createPanelSchemaIndicator`, `createTooltipManager`, `defineHeliosWebComponents`, `ensureDefaultStyles`."
  // The names below are not in that list: they are the engine's (src/apiValues.js, src/storage), exported by the
  // root entry only. (For InterfaceMode, DockSide, Theme and PanelGroup, section 3 says so too: "owned by the
  // engine, not by the interface".)
  ...Object.fromEntries(['HeliosUIPanelName', 'InterfaceMode', 'DockSide', 'Theme', 'PanelGroup', 'createDefaultUIState']
    .map((name) => [`export:${name}`, { check: 'root', asBuilt: 'The switch / The package entry' }])),
  // 18, "The deprecated layer of 0.12": "Not done in the deprecated surface: … notices for the ignored panel options
  // `onHeaderPointerDown`, `dockThreshold` and `getContainerRect`". An ignored option has nothing to resolve to.
  ...Object.fromEntries(['onHeaderPointerDown', 'dockThreshold', 'getContainerRect']
    .map((name) => [`panelOption:${name}`, { skip: true, asBuilt: 'The deprecated layer of 0.12 / Not done in the deprecated surface' }])),
});

// The `@param` lines of the JSDoc block right above `marker` in a file.
function paramLines(text, marker) {
  const at = text.indexOf(marker);
  assert.ok(at > 0, `${marker} not found`);
  const start = text.lastIndexOf('/**', at);
  return text.slice(start, at).split('\n').filter((line) => /@param\b/.test(line));
}
const namedIn = (lines, name) => lines.some((line) => line.includes(`[options.${name}]`) || line.includes(`[options.${name}=`) || line.includes(`\`${name}\``));

// The names a file exported at 489f14a, or null when it did not exist there.
function exportsAtBase(path) {
  let text;
  try {
    text = execFileSync('git', ['show', `${BASE}:${path}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
  const found = new Set();
  for (const match of text.matchAll(/^export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) found.add(match[1]);
  for (const match of text.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of match[1].split(',')) if (part.trim()) found.add(part.trim().split(/\s+as\s+/).pop().trim());
  }
  if (/^export default\b/m.test(text)) found.add('default');
  return [...found];
}

const modules = new Map();
async function load(path) {
  if (!modules.has(path)) modules.set(path, await import(pathToFileURL(join(ROOT, path)).href));
  return modules.get(path);
}

// The declared properties of an element class and its parents.
function declaredProperties(Class) {
  const found = new Map();
  for (let current = Class; current && current !== Function.prototype; current = Object.getPrototypeOf(current)) {
    if (Object.hasOwn(current, 'properties')) for (const [name, spec] of Object.entries(current.properties)) if (!found.has(name)) found.set(name, spec);
  }
  return found;
}

const isValue = (value) => value !== undefined && value !== null;

test('compat-layer-01: tests/ui-compat-list.json is what scripts/ui-compat-list.mjs extracts from file 14 now, and every row was read', () => {
  assert.equal(committed, formatCompatList(extractCompatList()), `${COMPAT_JSON} is stale: run node scripts/ui-compat-list.mjs`);
  // The script's own --check agrees.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['scripts/ui-compat-list.mjs', '--check'], { cwd: ROOT, encoding: 'utf8', env });
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
  const unread = list.unparsed.filter((row) => !Object.hasOwn(UNPARSED_ALLOWED, row.text.split('|')[1]?.trim()));
  assert.deepEqual(unread.map((row) => `${row.source}: ${row.reason}: ${row.text}`), []);
  // Each section has names.
  const sections = new Set(list.entries.map((entry) => entry.section.split('.')[0]));
  assert.deepEqual([...sections].sort(), ['3', '4', '5', '6', '7', '8', '9']);
  for (const kind of ['export', 'option', 'engineOption', 'member', 'factory', 'panelName', 'panelMember', 'panelOption', 'stateHelper', 'sourcePath', 'controlFactory', 'sourceExport']) {
    assert.ok(list.entries.some((entry) => entry.kind === kind), `no entry of kind ${kind}`);
  }
});

test('compat-layer-01: every name of sections 3 to 9 that is kept or deprecated resolves', async (t) => {
  const HeliosUI = uiEntry.HeliosUI;
  const uiSource = source('src/ui/workspace/HeliosUI.js');
  const constructorParams = paramLines(uiSource, '  constructor(options = {}) {');
  const createPanelParams = paramLines(uiSource, '  createPanel(options) {');
  const constructorBody = uiSource.slice(uiSource.indexOf('  constructor(options = {}) {'));
  const engineSource = source('src/Helios.js');
  const panelProperties = declaredProperties(uiEntry.HeliosPanel);
  const panelAttributes = new Set(uiEntry.HeliosPanel.observedAttributes);
  const facadeSource = source('src/ui/compat/PanelFacade.js');
  const git = hasBase();

  const problems = [];
  const used = new Set();
  let resolved = 0;
  for (const entry of list.entries.filter(live)) {
    const key = `${entry.kind}:${entry.name}`;
    const exception = AS_BUILT_EXCEPTIONS[key];
    if (exception) used.add(key);
    if (exception?.skip) continue;
    const fail = (why) => problems.push(`${entry.source} ${key} (${entry.state}): ${why}`);
    const before = problems.length;
    switch (entry.kind) {
      case 'export': {
        if (!isValue(rootEntry[entry.name])) fail('not exported by src/index.js');
        if (exception?.check !== 'root' && !isValue(uiEntry[entry.name])) fail('not exported by src/ui/index.js');
        if (exception?.check !== 'root' && isValue(rootEntry[entry.name]) && rootEntry[entry.name] !== uiEntry[entry.name]) fail('src/index.js and src/ui/index.js export different values');
        break;
      }
      case 'option':
        if (!namedIn(constructorParams, entry.name)) fail('not named by an @param of the HeliosUI constructor');
        break;
      case 'engineOption': {
        const [path] = entry.name.split(':');
        const parts = path.trim().split('.');
        let read;
        if (parts[0] === 'helios') read = new RegExp(`this\\.${parts[1]} = `);
        else if (parts.length === 1) read = new RegExp(`\\boptions\\.${parts[0]}\\b`);
        else read = new RegExp(`\\b(?:options|uiOptions)\\.${parts.at(-1)}\\b|\\{[^}]*\\b${parts.at(-1)}\\b[^}]*\\} = uiOptions`);
        if (!read.test(engineSource)) fail(`src/Helios.js does not read it (${read})`);
        break;
      }
      case 'member':
      case 'factory': {
        if (entry.name in HeliosUI.prototype) {
          if (entry.kind === 'factory' && typeof HeliosUI.prototype[entry.name] !== 'function') fail('not a method');
        } else if (!new RegExp(`\\n\\s+this\\.${entry.name} = `).test(constructorBody)) {
          fail('neither on HeliosUI.prototype nor set by the constructor');
        }
        break;
      }
      case 'panelName': {
        if (entry.resolvesTo === '*') {
          if (!ALL_PANELS.map(String).includes(entry.name)) fail('not in ALL_PANELS');
          break;
        }
        if (!legacyPanelName(entry.name)) fail('legacyPanelName() does not know it');
        else if (legacyPanelKey(entry.name) !== entry.resolvesTo) fail(`resolves to ${legacyPanelKey(entry.name)}, the row says ${entry.resolvesTo}`);
        break;
      }
      case 'panelMember': {
        if (entry.of === 'facade') {
          const own = new RegExp(`\\n\\s+this\\.${entry.name} = `).test(facadeSource);
          if (!(entry.name in uiEntry.PanelFacade.prototype) && !own) fail('not a member of PanelFacade');
        } else {
          if (!panelProperties.has(entry.name) && !(entry.name in uiEntry.HeliosPanel.prototype)) fail('not a property of HeliosPanel');
          if (entry.attribute && !panelAttributes.has(entry.attribute)) fail(`HeliosPanel does not observe the attribute ${entry.attribute}`);
        }
        break;
      }
      case 'panelOption':
        if (!namedIn(createPanelParams, entry.name)) fail('not named by an @param of createPanel');
        break;
      case 'stateHelper': {
        if (entry.name.startsWith('ui.')) {
          if (typeof HeliosUI.prototype[entry.name.slice(3)] !== 'function') fail('not a method of HeliosUI');
        } else if (entry.name.startsWith('Helios.')) {
          if (!isValue(rootEntry.Helios?.[entry.name.slice(7)])) fail('not a static of Helios');
        } else if (entry.name.includes(':')) {
          if (!engineSource.includes(`'${entry.name}'`)) fail('src/Helios.js does not emit it');
        } else if (entry.file) {
          if (!existsSync(join(ROOT, entry.file))) fail(`${entry.file} does not exist`);
          else if (typeof (await load(entry.file))[entry.name] !== 'function') fail(`${entry.file} does not export it`);
        } else {
          if (typeof uiEntry[entry.name] !== 'function') fail('not exported by src/ui/index.js');
          for (const name of entry.statics ?? []) if (typeof uiEntry[entry.name]?.[name] !== 'function') fail(`has no static ${name}`);
        }
        break;
      }
      case 'sourcePath': {
        if (!existsSync(join(ROOT, entry.name))) {
          fail('the file does not exist');
          break;
        }
        const module = await load(entry.name);
        for (const name of entry.exports) if (!isValue(module[name])) fail(`does not export ${name}`);
        if (entry.exportsBy && entry.exportsBy !== 'row') {
          if (!git) break;
          const old = exportsAtBase(entry.name);
          if (!old) fail(`the file did not exist at ${BASE}`);
          else for (const name of old) if (!isValue(module[name])) fail(`does not export ${name}, which it exported at ${BASE}`);
        }
        break;
      }
      case 'controlFactory':
      case 'sourceExport': {
        const files = entry.files ?? [entry.file];
        const found = [];
        for (const path of files) {
          if (!existsSync(join(ROOT, path))) continue;
          const value = (await load(path))[entry.name];
          if (isValue(value)) found.push(value);
        }
        if (!found.length) fail(`not exported by ${files.join(' or ')}`);
        else if (entry.kind === 'controlFactory' && typeof found[0] !== 'function') fail('not a function or class');
        break;
      }
      default:
        fail('unknown kind');
    }
    if (problems.length === before) resolved += 1;
  }
  t.diagnostic(`${resolved} names resolve; ${used.size} as-built exceptions apply; ${list.entries.filter((entry) => !live(entry)).length} names are ignored or removed`);
  if (!git) t.diagnostic(`${BASE} is not in this repository: the exports of the files that list none were not compared with it`);
  // An exception that no longer applies is taken out.
  const unused = Object.keys(AS_BUILT_EXCEPTIONS).filter((key) => !used.has(key));
  assert.deepEqual(unused, [], 'AS_BUILT_EXCEPTIONS names an entry that is not in the list (or not kept or deprecated)');
  assert.deepEqual(problems, []);
});

test('compat-layer-01: names marked removed are not offered under their 0.12 path', async () => {
  // Section 7: the pointer handlers of the 0.12 Panel; section 9: the panel classes of the 0.12 files.
  const problems = [];
  for (const entry of list.entries.filter((item) => item.state === 'removed')) {
    if (entry.kind === 'panelMember' && entry.name in uiEntry.PanelFacade.prototype) problems.push(`PanelFacade has ${entry.name}`);
    if (entry.kind === 'sourceExport') {
      for (const path of ['src/ui/panels/CameraPanel.js', 'src/ui/panels/LayoutPanel.js', 'src/ui/panels/MappersPanel.js']) {
        if (entry.name in (await load(path))) problems.push(`${path} exports ${entry.name}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});
