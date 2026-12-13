// State key parity: docs/ui/spec/16_testing.md, section 6.2 (decision D6 of the master plan), and
// views-view-10 of docs/ui/spec/11_views_project_and_data.md.
//
// A real HeliosStateManager gets the engine's entries the way a Helios instance registers them, without a
// browser: the core entries (`Helios.prototype._registerCoreStateEntries`), every default behavior through a
// real BehaviorManager (`useBehavior`), and the defaults of the storage manager. The instance is a harness
// made from `Helios.prototype`, as tests/appearanceBehavior.test.js does; only the parts a behavior touches
// while it attaches without a renderer are stubbed (picking, the camera control runtime, the style cache).
//
// Not obtained here: the keys the interface registers at run time in a page (the `UI_STATE` tables of the
// views, `ui.surface`, `ui.rail.expanded`, `workspace.drafts`, the arrangement, the mapping board and rule
// builder keys, and the implicit keys of SettingsBuilder). They are interface state, not engine settings;
// assertion 2 checks the prefixes of them that a view claims against the view's own source.
import assert from 'node:assert/strict';
import { setMaxListeners } from 'node:events';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { Helios, HeliosStateManager } from '../src/index.js';
import { BEHAVIOR_IDS, BehaviorManager, createDefaultBehaviorRegistry } from '../src/behaviors/index.js';
import { HeliosStorageManager } from '../src/storage/HeliosStorageManager.js';
import { LABEL_CHANNELS } from '../src/labels/labelMappings.js';
import { MapperCollection } from '../src/pipeline/Mapper.js';
import {
  FILTERS_PANEL_SCHEMA,
  LABELS_PANEL_SCHEMA,
  LAYOUT_PANEL_SCHEMA,
  LEGENDS_PANEL_SCHEMA,
  MAPPERS_PANEL_SCHEMA,
  SCENE_PANEL_SCHEMA,
  SELECTION_PANEL_SCHEMA,
} from '../src/ui/panels/panelSchema.js';
import { BUILTIN_VIEWS, PanelId } from '../src/ui/views/builtinViews.js';
import { NOT_SHOWN_KEYS } from '../src/ui/views/not-shown.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Registered keys that no built-in view claims and that are not internal: findings for the lead, each with a
// note. The test passes with these and fails when a new one appears, or when one of these is fixed (remove it).
const KNOWN_GAPS = Object.freeze({
  'behaviors.appearance.nodeStyle': 'The aggregate of the node rows of the Mapping view (label "Node style", controller object). The Mapping view claims the rows one by one and not the aggregate; the Scene view claims its aggregates (shaded, ambientOcclusion, edgeAdaptiveQuality).',
  'behaviors.appearance.edgeStyle': 'The aggregate of the edge rows of the Mapping view; not claimed, as above.',
  'preferences.autosave': 'File 11, section 2, "Keep a local recovery draft", status Bound. The interface keeps its own key for the switch (workspace.drafts, DocumentController) and no view claims the engine key.',
});

// The view or views that show what each schema of the 0.12 panels names (file 14, sections 3 and 6.1; the
// Scene schema's Labels and node and edge sections moved to the Mapping view).
const SCHEMAS = Object.freeze({
  SCENE_PANEL_SCHEMA: [SCENE_PANEL_SCHEMA, ['scene', 'mapping']],
  LABELS_PANEL_SCHEMA: [LABELS_PANEL_SCHEMA, ['mapping']],
  LEGENDS_PANEL_SCHEMA: [LEGENDS_PANEL_SCHEMA, ['mapping']],
  MAPPERS_PANEL_SCHEMA: [MAPPERS_PANEL_SCHEMA, ['mapping']],
  FILTERS_PANEL_SCHEMA: [FILTERS_PANEL_SCHEMA, ['inspect']],
  LAYOUT_PANEL_SCHEMA: [LAYOUT_PANEL_SCHEMA, ['layout']],
  SELECTION_PANEL_SCHEMA: [SELECTION_PANEL_SCHEMA, ['inspect']],
});

// --- The engine's entries ------------------------------------------------------------------------------------

function engineStates() {
  // Every key binds a listener to the instance and to its behavior: more than the default ten of Node.
  setMaxListeners(200);
  const target = new EventTarget();
  const helios = Object.create(Helios.prototype);
  helios.addEventListener = target.addEventListener.bind(target);
  helios.removeEventListener = target.removeEventListener.bind(target);
  helios.dispatchEvent = target.dispatchEvent.bind(target);
  helios.on = function on(type, handler, options) {
    this.addEventListener(type, handler, options);
    return () => this.removeEventListener(type, handler, options);
  };
  helios.emit = function emit(type, detail) {
    const event = new Event(type);
    event.detail = detail;
    this.dispatchEvent(event);
  };
  helios.options = {};
  helios.network = null;
  helios.scheduler = { requestRender() {} };
  helios._pendingRendererProps = new Map();
  helios._pendingGraphLayerProps = new Map();
  helios._cameraControlRuntime = {};
  helios._stateStyleCache = { nodeSlots: new Map(), edgeSlots: new Map(), nodeNoState: null, edgeNoState: null, nodeHover: null, edgeHover: null };
  helios._picking = { node: { enabled: false, hoverEnabled: false }, edge: { enabled: false, hoverEnabled: false } };
  for (const kind of ['Node', 'Edge']) {
    const name = kind.toLowerCase();
    helios[`enable${kind}Picking`] = function enable(options = {}) { this._picking[name] = { enabled: true, hoverEnabled: options.hoverEnabled !== false }; return this; };
    helios[`disable${kind}Picking`] = function disable() { this._picking[name] = { enabled: false, hoverEnabled: false }; return this; };
  }
  helios.states = new HeliosStateManager();
  helios.nodeMapper = new MapperCollection('node', null, () => {});
  helios.edgeMapper = new MapperCollection('edge', null, () => {});
  helios.behaviors = new BehaviorManager(helios, createDefaultBehaviorRegistry());

  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => { warnings.push(args.map(String).join(' ')); };
  try {
    Helios.prototype._registerCoreStateEntries.call(helios);
    for (const id of BEHAVIOR_IDS) helios.useBehavior(id);
    HeliosStorageManager.prototype._registerDefaultStateEntries.call({ states: helios.states, networkData: {} });
  } finally {
    console.warn = warn;
  }
  return { helios, states: helios.states, warnings };
}

const { helios, states, warnings } = engineStates();
const registered = states.entriesFor('');
const registeredKeys = registered.map(([key]) => key);

// --- Matching ------------------------------------------------------------------------------------------------

const trim = (claim) => (claim.endsWith('.') ? claim.slice(0, -1) : claim);

/**
 * Whether a claim of `static keys` covers a key: the key itself, the keys under it (`behaviors.layout.` or
 * `behaviors.layout`), and the camel-case family it begins (`behaviors.appearance.shaded` covers
 * `behaviors.appearance.shadedEnabled`; the Scene view's keys rely on it). A claim may be an alias.
 */
function covers(claim, key) {
  for (const base of new Set([trim(claim), states.resolveKey(trim(claim))])) {
    if (!base) continue;
    if (key === base || key.startsWith(`${base}.`)) return true;
    if (!claim.endsWith('.') && key.startsWith(base) && /[A-Z]/.test(key[base.length] ?? '')) return true;
  }
  return false;
}

const claims = BUILTIN_VIEWS.flatMap((View) => (View.keys ?? []).map((claim) => ({ view: View.id, View, claim })));
const claimedBy = (key) => claims.filter(({ claim }) => covers(claim, key)).map(({ view }) => view);
// The registered keys a schema item names: by its key, under it, or through the aliases of the entries.
function keysNamed(named) {
  const target = states.resolveKey(named);
  return registered
    .filter(([key, entry]) => key === target || key.startsWith(`${target}.`)
      || entry.aliases.some((alias) => alias === named || alias.startsWith(`${named}.`)))
    .map(([key]) => key);
}
const listed = (table, key) => Object.keys(table).some((entry) => key === entry || key.startsWith(`${entry}.`));
const userFacing = ([, entry]) => Boolean((typeof entry.ui?.label === 'string' && entry.ui.label) || entry.ui?.controller);

// The source of each built-in view, for the interface keys it registers itself.
const SOURCES = new Map(BUILTIN_VIEWS.map((View) => {
  const file = `${View.name}.js`;
  return [View.id, { file, source: readFileSync(join(ROOT, 'src/ui/views', file), 'utf8') }];
}));

// --- The keys files 11 and 12 mark "to register" (engine change C5) -------------------------------------------

function tables(text) {
  const lines = text.split('\n');
  const found = [];
  for (let index = 0; index + 1 < lines.length; index += 1) {
    if (!lines[index].startsWith('|') || !/^\|\s*-{3}/.test(lines[index + 1])) continue;
    const cells = (line) => line.slice(1, line.lastIndexOf('|')).split('|').map((cell) => cell.trim());
    const header = cells(lines[index]);
    const rows = [];
    let cursor = index + 2;
    for (; cursor < lines.length && lines[cursor].startsWith('|'); cursor += 1) rows.push({ line: cursor + 1, cells: cells(lines[cursor]) });
    found.push({ line: index + 1, header, rows });
    index = cursor;
  }
  return found;
}

const FULL_KEY = /^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+$/;
const OPTION = /^[a-z][A-Za-z0-9]*$/;
const ticked = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

function toRegisterKeys() {
  const keys = new Map();
  const add = (key, where) => { if (!keys.has(key)) keys.set(key, where); };
  for (const file of ['11_views_project_and_data.md', '12_views_appearance_and_output.md']) {
    const text = readFileSync(join(ROOT, 'docs/ui/spec', file), 'utf8');
    for (const table of tables(text)) {
      const stateColumn = table.header.findIndex((name) => /^State key/.test(name));
      const engineColumn = table.header.indexOf('Engine option');
      const exporterColumn = table.header.indexOf('Exporter option');
      for (const row of table.rows) {
        // A State key cell that says "to register" names the proposed key (file 12, rule 4 of the conventions).
        if (stateColumn >= 0 && /to register/.test(row.cells[stateColumn] ?? '')) {
          for (const key of ticked(row.cells[stateColumn])) if (FULL_KEY.test(key)) add(key, `${file}:${row.line}`);
        }
        // "every key below is 'to register' as density.<option>" (12, section 2.5) and
        // "as behaviors.exporter.<option>" (12, section 5.1).
        for (const [column, prefix] of [[engineColumn, 'density.'], [exporterColumn, 'behaviors.exporter.']]) {
          const cell = row.cells[column] ?? '';
          if (column < 0 || /UI state|\(/.test(cell)) continue;
          for (const option of ticked(cell)) if (OPTION.test(option)) add(`${prefix}${option}`, `${file}:${row.line}`);
        }
      }
    }
    // File 11, section 4, rule 2: the proposed keys of the interaction styles, written as a list in prose; a short
    // name takes the prefix of the full key before it.
    const rule = /\*\*State keys to register\.\*\*([^\n]*)/.exec(text);
    if (rule) {
      const line = text.slice(0, rule.index).split('\n').length;
      let prefix = '';
      for (const name of ticked(rule[1])) {
        if (name.includes('<')) continue;
        if (FULL_KEY.test(name)) {
          prefix = name.slice(0, name.lastIndexOf('.') + 1);
          add(name, `${file}:${line}`);
        } else if (OPTION.test(name) && prefix) {
          add(`${prefix}${name}`, `${file}:${line}`);
        }
      }
    }
  }
  return keys;
}

// --- Tests ---------------------------------------------------------------------------------------------------

test('the engine entries are registered in Node, without a warning', () => {
  assert.deepEqual(warnings, []);
  assert.ok(registered.length >= 200, `only ${registered.length} entries`);
  for (const prefix of ['scene.', 'editing.', 'density.', 'camera.controls.', 'camera.pose', 'ui.theme', ...BEHAVIOR_IDS.filter((id) => id !== 'interface').map((id) => `behaviors.${id}.`)]) {
    assert.ok(registeredKeys.some((key) => key.startsWith(prefix)), `nothing registered under ${prefix}`);
  }
  assert.ok(helios.behaviors.get('hover'), 'the hover behavior attached');
});

test('views-view-10 (1): every key with user-facing metadata is in the static keys of a built-in view, or listed with a reason', (t) => {
  const shown = registered.filter(userFacing);
  const missing = [];
  const gaps = [];
  for (const [key] of shown) {
    if (claimedBy(key).length || listed(NOT_SHOWN_KEYS, key)) continue;
    if (Object.hasOwn(KNOWN_GAPS, key)) gaps.push(key);
    else missing.push(key);
  }
  t.diagnostic(`${shown.length} keys with user-facing metadata; ${shown.length - gaps.length} covered; known gaps: ${gaps.join(', ') || 'none'}`);
  assert.deepEqual(missing, [], 'keys no view shows: add them to a view\'s static keys, or to NOT_SHOWN_KEYS when they are internal');
});

test('(1, continued) every key without user-facing metadata is in a view, listed as not shown, or a known gap', (t) => {
  const plain = registered.filter((entry) => !userFacing(entry));
  const missing = plain
    .map(([key]) => key)
    .filter((key) => !claimedBy(key).length && !listed(NOT_SHOWN_KEYS, key) && !Object.hasOwn(KNOWN_GAPS, key));
  t.diagnostic(`${plain.length} keys without a label or a controller`);
  assert.deepEqual(missing, []);
});

test('the lists are exact: each entry of NOT_SHOWN_KEYS and of KNOWN_GAPS names a registered key that no view claims', () => {
  const problems = [];
  for (const [entry, reason] of Object.entries(NOT_SHOWN_KEYS)) {
    const keys = registeredKeys.filter((key) => key === entry || key.startsWith(`${entry}.`));
    if (!keys.length) problems.push(`NOT_SHOWN_KEYS: ${entry} matches no registered key`);
    if (typeof reason !== 'string' || !reason) problems.push(`NOT_SHOWN_KEYS: ${entry} has no reason`);
    for (const key of keys) if (claimedBy(key).length) problems.push(`NOT_SHOWN_KEYS: ${key} is shown by ${claimedBy(key).join(', ')}`);
  }
  assert.ok(Object.isFrozen(NOT_SHOWN_KEYS));
  for (const key of Object.keys(KNOWN_GAPS)) {
    if (!registeredKeys.includes(key)) problems.push(`KNOWN_GAPS: ${key} is not registered`);
    else if (claimedBy(key).length || listed(NOT_SHOWN_KEYS, key)) problems.push(`KNOWN_GAPS: ${key} is covered now; remove it from KNOWN_GAPS`);
  }
  assert.deepEqual(problems, []);
});

test('views-view-10 (2): every key or prefix a view claims is registered, or is interface state the view registers itself', (t) => {
  const problems = [];
  const own = [];
  for (const { view, claim } of claims) {
    if (registeredKeys.some((key) => covers(claim, key))) continue;
    // Interface state: the view's file registers keys (settings.register) and names keys under the prefix as
    // its constants (`const FIELDS_SCOPE = 'data.fields.scope'`) or in a register call.
    const { file, source } = SOURCES.get(view);
    const prefix = trim(claim);
    const keys = [...new Set([...source.matchAll(/(?:^const\s+[A-Z_][A-Z0-9_]*\s*=|register\()\s*(['"`])([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+)\1/gm)].map((match) => match[2]))]
      .filter((key) => key.startsWith(`${prefix}.`));
    if (/\bsettings\.register\(/.test(source) && keys.length) own.push(`${view}: ${prefix} (${keys.join(', ')})`);
    else problems.push(`${view} claims "${claim}", which matches no registered key and no key ${file} registers`);
  }
  t.diagnostic(`${claims.length} claims; interface prefixes the views register themselves: ${own.join('; ')}`);
  assert.deepEqual(problems, []);
});

test('(3) every key named by the seven *_PANEL_SCHEMA constants is registered and shown by the matching view', (t) => {
  const problems = [];
  let count = 0;
  for (const [name, [schema, views]] of Object.entries(SCHEMAS)) {
    for (const section of schema.sections ?? []) {
      for (const item of section.items ?? []) {
        const named = typeof item === 'string' ? item : (item.key ?? item.keyPrefix ?? null);
        if (!named) continue;
        count += 1;
        const keys = keysNamed(named);
        if (!keys.length) {
          problems.push(`${name}: ${named} is not registered`);
          continue;
        }
        for (const key of keys) {
          const by = claimedBy(key);
          if (!by.some((view) => views.includes(view))) problems.push(`${name}: ${named} (${key}) is shown by ${by.join(', ') || 'no view'}, not by ${views.join(' or ')}`);
        }
      }
    }
  }
  t.diagnostic(`${count} schema items`);
  assert.ok(count > 100, `only ${count} schema items`);
  assert.deepEqual(problems, []);
});

test('(3, continued) the label channels of MAPPERS_PANEL_SCHEMA are the engine\'s, with its names', () => {
  // The interface does not import the engine, so src/ui/compat/panelSchemas.js has its own table of the channels.
  const section = MAPPERS_PANEL_SCHEMA.sections.find((entry) => entry.id === 'labels');
  assert.deepEqual(
    section.items.map((item) => [item.key, item.label]),
    Object.entries(LABEL_CHANNELS).map(([channel, label]) => [`mappers.label.${channel}`, label]),
  );
});

test('PanelId names the built-in views, each once', () => {
  assert.deepEqual(Object.values(PanelId).sort(), BUILTIN_VIEWS.map((View) => View.id).sort());
  for (const [name, id] of Object.entries(PanelId)) assert.equal(name.toLowerCase(), id);
});

test('(4) every key files 11 and 12 mark "to register" (engine change C5) is registered', (t) => {
  const keys = toRegisterKeys();
  t.diagnostic(`${keys.size} keys marked to register: ${[...keys.keys()].join(', ')}`);
  assert.ok(keys.size >= 40, `only ${keys.size} keys found in the tables`);
  const missing = [...keys].filter(([key]) => !states.entry(key)).map(([key, where]) => `${key} (${where})`);
  assert.deepEqual(missing, []);
});
