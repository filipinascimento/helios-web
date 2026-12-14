// The generated view tests: docs/ui/spec/16_testing.md, section 6.1.
//
// The rows of the view tables of files 11 and 12 are in tests/ui-view-tables.json (scripts/ui-view-tables.mjs
// extracts them; tests/ui-view-tables.test.js keeps the JSON equal to the specification). One test per view tab,
// on the engine fixture with a real Helios instance and a workspace with no overrides. For every row the override
// file does not take:
//   Bound, with a key: (1) a control with that label in the group with that id; (2) its value is the row's default;
//     (3) a second value written through the control (a click, a choice, a typed number or text) reaches
//     `helios.states`; (4) the first value written with `helios.states.set` reaches the control; (5) the row's mark
//     shows after (3), and its reset removes it.
//   Stored only, with a key: (1) and (3): the key is written through the control.
//   Current only, New, and Bound without a key: a control with that label is in the group.
// A row that fails is collected; the failures of a tab are compared with KNOWN_GAPS, so the test fails on a new
// gap and on a listed gap that was fixed (remove it from the list then).
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';
import { rowId, rowLabels, rowMode } from '../scripts/ui-view-tables.mjs';

const ROWS = JSON.parse(readFileSync(new URL('./ui-view-tables.json', import.meta.url), 'utf8'));
const OVERRIDES = JSON.parse(readFileSync(new URL('./ui-view-overrides.json', import.meta.url), 'utf8'));
// An override with `key`, `default` or `builtLabel` drives the row with the facts of the as-built file (the row keeps
// its id, the table's label); one without them takes the row out of this test (a hand-written test covers it).
const DRIVES = (entry) => 'key' in entry || 'default' in entry || 'builtLabel' in entry;
const SKIPPED = new Set(OVERRIDES.rows.filter((entry) => !DRIVES(entry)).map(rowId));
const AS_BUILT = new Map(OVERRIDES.rows.filter(DRIVES).map((entry) => [rowId(entry), entry]));
const asBuilt = (row) => {
  const entry = AS_BUILT.get(rowId(row));
  const id = rowId(row);
  if (!entry) return { ...row, id };
  return {
    ...row, id,
    ...('key' in entry ? { key: entry.key } : {}),
    ...('default' in entry ? { default: entry.default } : {}),
    ...('builtLabel' in entry ? { label: entry.builtLabel } : {}),
  };
};

// Rows that fail today and that the as-built file (docs/ui/spec/18_as_built.md) does not explain: findings of the
// generated test. `view/tab/group/label` → what fails. Remove an entry when the view or the table is fixed.
const KNOWN_GAPS = Object.freeze({
});

const frames = (page, count = 2) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// The value a Default cell gives: `{ value }`, `{ label }` (an option's label), or `null` when the cell is prose
// ("the first", "the window's") or empty.
function parseDefault(text) {
  const cell = text.replace(/\s*\([^)]*\)/g, '').trim();
  if (!cell) return null;
  const tick = /^`([^`]*)`/.exec(cell);
  if (tick) {
    try {
      return { value: JSON.parse(tick[1]) };
    } catch {
      return { value: tick[1] };
    }
  }
  if (/^-?\d+(\.\d+)?$/.test(cell)) return { value: Number(cell) };
  if (cell === 'white') return { value: '#ffffff' };
  if (/^[A-Z][\w-]*( [a-z]+)?$/.test(cell)) return { label: cell };
  return null;
}

// The interface over a fresh instance: the network of the fixture with a few attributes (as the Network data view's
// spec makes them), documents in memory (the Workspace name, History and the Export Workspace tab need them), and
// the panel of the view open at the tab.
async function openTab(page, view, tab) {
  await page.setViewportSize({ width: 1200, height: 860 });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  // The Workspace view's Diagnostics read the engine's storage (11, section 2, History).
  await page.evaluate((storage) => window.__ui.create(storage ? { storage: true } : {}, { width: 640, height: 420 }), view === 'workspace');
  await page.evaluate(async ([view, tab]) => {
    const { lib, helios, AttributeType } = window.__ui;
    const network = helios.network;
    network.defineNodeAttribute('score', AttributeType.Float, 1);
    network.defineNodeAttribute('group', AttributeType.String, 1);
    // A String attribute without categories: the label sources list it.
    network.defineNodeAttribute('name', AttributeType.String, 1);
    network.defineEdgeAttribute('weight', AttributeType.Float, 1);
    const nodes = network.withBufferAccess(() => Array.from(network.nodeIndices), { nodeIndices: true });
    nodes.forEach((id, index) => network.setNodeStringAttribute('group', id, ['red', 'green', 'blue'][index % 3]));
    nodes.forEach((id) => network.setNodeStringAttribute('name', id, `node ${id}`));
    network.categorizeNodeAttribute('group', { sortOrder: 'alphabetical' });
    network.withBufferAccess(() => {
      const score = network.getNodeAttributeBuffer('score').view;
      nodes.forEach((id, index) => { score[id] = index / 2; });
    });
    // A saved selection: "Recall" of the Inspect view has a second option to choose. Saving names the saved
    // selection as the current one, so the key is put back at its default for the row's default to be read.
    if (view === 'inspect') {
      const selection = helios.behavior.selection;
      const key = 'behaviors.selection.savedSelectionAttribute';
      const initial = helios.states.get(key);
      selection.selectNodes(nodes.slice(0, 2), { mode: 'replace' });
      selection.saveSelectionToAttribute('kept');
      selection.clearSelection?.();
      helios.states.reset?.(key);
      if (helios.states.get(key) !== initial) helios.states.set(key, initial, { source: 'api' });
    }
    window.__shell = new lib.HeliosUI({
      helios, preset: 'panels', layout: 'desktop', shortcuts: false,
      documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false },
    });
    await window.__shell.ready;
    window.__shell.open(view, { tab });
    await window.__shell.panel(view).updateComplete;
  }, [view, tab]);
  await frames(page, 3);
  return page.evaluate(([view, tab]) => window.__shell.panel(view)?.tab ?? `(no panel ${view}, wanted ${tab})`, [view, tab]);
}

// Runs the rows of the shown tab in the page and returns `[rowId, failure]` for each row that fails.
function checkRows(page, view, rows) {
  return page.evaluate(async ([view, rows]) => {
    const helios = window.__ui.helios;
    // A key of the engine is read from `helios.states`; a UI state key from the interface's store over it.
    const storeOf = (key) => (helios.states.entry(key) ? helios.states : window.__shell.settings);
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const settle = async () => { await frame(); await frame(); };
    const panel = () => window.__shell.panel(view);
    const text = (value) => JSON.stringify(value);
    const pattern = (label) => new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\w+\\\}/g, '.+?')}$`);
    const clean = (value) => (value ?? '').replace(/\s+/g, ' ').trim();

    // Colours: '#rrggbb[aa]' and [r, g, b, a] in 0 to 1 compare as numbers.
    const color = (value) => {
      if (typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value)) {
        let hex = value.slice(1);
        if (hex.length <= 4) hex = [...hex].map((digit) => digit + digit).join('');
        const parts = hex.match(/../g).map((pair) => parseInt(pair, 16) / 255);
        return parts.length === 3 ? [...parts, 1] : parts;
      }
      if (ArrayBuffer.isView(value)) return Array.from(value);
      return value;
    };
    const near = (a, b, tolerance) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * tolerance);
    // `tolerance` is relative: 5e-4 between two values of the page; 1e-3 against a table, which rounds (0.577).
    const equal = (a, b, tolerance = 5e-4) => {
      const x = color(a);
      const y = color(b);
      if (Array.isArray(x) && Array.isArray(y)) {
        const length = Math.min(x.length, y.length);
        return length > 0 && x.slice(0, length).every((item, index) => equal(item, y[index], tolerance));
      }
      if (typeof x === 'number' && typeof y === 'number') return near(x, y, tolerance);
      if (x && y && typeof x === 'object' && typeof y === 'object') return text(x) === text(y);
      return x === y;
    };

    const groupOf = (id) => [...panel().querySelectorAll('.helios-setting-group')].find((group) => group.resolvedGroupId === id) ?? null;
    const rowIn = (group, label) => [...group.querySelectorAll('.helios-setting-row')].find((row) => clean(row.labelText) === label) ?? null;
    const named = (group, label) => {
      const match = pattern(label);
      for (const element of group.querySelectorAll('.helios-setting-row, button, [role], label, h2, h3, h4, dt, dd, legend, summary, output, span, p, a')) {
        const names = [element.labelText, element.getAttribute?.('aria-label'), element.title];
        if (element.matches('button, [role], label, h2, h3, h4, dt, legend, summary, a, output') || !element.children.length) names.push(element.textContent);
        if (names.some((name) => name && match.test(clean(name)))) return element;
      }
      return null;
    };

    // A second value, chosen by the control and written as a user writes it. Returns a failure text or ''.
    const gesture = async (control, first) => {
      const kind = control.localName;
      const options = Array.isArray(control.options) ? control.options : null;
      if (kind === 'helios-switch') {
        control.click();
        return '';
      }
      if (kind === 'helios-select') {
        const input = control.querySelector('.helios-select__input');
        const node = [...input.options].find((option) => option.dataset.index !== undefined && !option.disabled && !option.selected);
        if (!node) return 'the select has no second option';
        node.selected = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return '';
      }
      if (kind === 'helios-segmented' || kind === 'helios-mode-switch') {
        const segments = [...control.querySelectorAll('.helios-segmented__option, [role="radio"], button')];
        const target = segments.find((segment) => segment.getAttribute('aria-checked') !== 'true' && !segment.disabled);
        if (!target) return 'the segmented control has no second segment';
        target.click();
        return '';
      }
      const typeInto = (input, value) => {
        input.focus();
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        input.blur();
      };
      if (kind === 'helios-value-control' || kind === 'helios-number-field') {
        const field = kind === 'helios-value-control' ? control.fieldElement : control;
        const input = field.querySelector('input');
        const step = Number(control.effectiveStep ?? control.step) || 1;
        const max = Number(control.max);
        const min = Number(control.min);
        let next = Number(first) + step * 3;
        if (Number.isFinite(max) && control.max !== null && control.max !== '' && next > max) next = Number(first) - step * 3;
        if (Number.isFinite(min) && control.min !== null && control.min !== '' && next < min) next = min;
        typeInto(input, Number(next.toFixed(6)));
        return '';
      }
      if (kind === 'helios-text-field') {
        typeInto(control.querySelector('input, textarea'), `${first ?? ''}generated`);
        return '';
      }
      if (kind === 'helios-color-field') {
        const input = control.querySelector('.helios-color-field__native');
        input.value = '#406080';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return '';
      }
      // A composite editor (the direction globe): its public commit.
      if (typeof control.commit === 'function') {
        if (options?.length) control.commit(options.map((option) => (Array.isArray(option) ? option[0] : option?.value ?? option)).find((value) => !equal(value, first)));
        else if (Array.isArray(first) && first.length === 3) control.commit([0, 0.6, 0.8]);
        else return `no gesture for <${kind}>`;
        return '';
      }
      return `no gesture for <${kind}>`;
    };

    const failures = [];
    for (const row of rows) {
      const { id } = row;
      const fail = (message) => failures.push([id, message]);
      const states = storeOf(row.key);
      const group = groupOf(row.group);
      if (!group) {
        fail(`no group with the id "${row.group}"`);
        continue;
      }
      if (row.mode === 'present') {
        const missing = row.labels.filter((label) => !named(group, label));
        if (missing.length) fail(`no control named ${missing.map((label) => `"${label}"`).join(', ')} in the group "${row.group}"`);
        continue;
      }
      // (1) The control with the label, bound to the key.
      const [label, ...others] = row.labels;
      const locate = () => rowIn(groupOf(row.group) ?? group, label);
      let setting = locate();
      if (!setting) {
        fail(`no row labelled "${label}" in the group "${row.group}"`);
        continue;
      }
      const missing = others.filter((other) => !named(group, other));
      if (missing.length) {
        fail(`no control named ${missing.map((other) => `"${other}"`).join(', ')} beside "${label}"`);
        continue;
      }
      await setting.updateComplete;
      let control = setting.controlElement;
      const boundKey = setting.key || control?.key || '';
      if (!control) {
        fail(`the row "${label}" has no control`);
        continue;
      }
      if (boundKey !== row.key) {
        fail(`the control is bound to "${boundKey || 'nothing'}", the table names "${row.key}"`);
        continue;
      }
      if (!helios.states.entry(row.key) && !window.__shell.settings.entry?.(row.key)) {
        fail(`the key "${row.key}" is not registered`);
        continue;
      }
      const first = states.get(row.key);
      // (2) The default.
      if (row.mode === 'bound') {
        if (!equal(control.value, first)) {
          fail(`the control shows ${text(control.value)}, the key holds ${text(first)}`);
          continue;
        }
        if (row.expected) {
          let expected = row.expected.value;
          if ('label' in row.expected) {
            // Options are `{ value, label }`, `[value, label]` or plain values.
            const pair = (item) => (Array.isArray(item) ? item : [item?.value ?? item, item?.label ?? item]);
            const option = (control.options ?? []).map(pair).find(([, name]) => name === row.expected.label);
            if (!option) {
              fail(`no option labelled "${row.expected.label}" (the default of the table)`);
              continue;
            }
            expected = option[0];
          }
          if (!equal(control.value, expected, 1e-3)) {
            fail(`the default is ${text(control.value)}, the table gives ${text(expected)}`);
            continue;
          }
        }
      }
      // (3) A second value through the control.
      const refused = await gesture(control, first);
      if (refused) {
        fail(refused);
        continue;
      }
      await settle();
      setting = locate() ?? setting;
      control = setting.controlElement ?? control;
      const written = states.get(row.key);
      if (equal(written, first)) {
        fail(`a ${control.localName} gesture left the key at ${text(first)}`);
        continue;
      }
      if (!equal(written, control.value)) {
        fail(`the control shows ${text(control.value)}, the key holds ${text(written)} after the gesture`);
        continue;
      }
      if (row.mode === 'bound') {
        // (5) The mark shows for a saved key. A key registered with `persist: false` (a view's own state) is not a
        // saved setting and shows no mark, by design: assert that none shows.
        const entry = helios.states.entry(row.key) ?? window.__shell.settings.entry?.(row.key) ?? null;
        const saved = entry?.persist !== false;
        const mark = setting.markElement;
        const shown = Boolean(mark) && mark.state !== 'default';
        if (saved && !shown) {
          fail(`no mark after the change (${mark ? `state ${mark.state}` : 'the row has no mark'})`);
          continue;
        }
        if (!saved && shown) {
          fail(`a mark (state ${mark.state}) after the change of "${row.key}", which is registered with persist: false`);
          continue;
        }
        // (4) The first value, written to the store, reaches the control.
        states.set(row.key, first);
        await settle();
        setting = locate() ?? setting;
        control = setting.controlElement ?? control;
        if (!equal(control.value, first)) {
          fail(`helios.states.set(${text(first)}) left the control at ${text(control.value)}`);
          continue;
        }
        // (5) Reset removes the mark.
        const again = setting.markElement;
        if (again && again.state !== 'default') again.restore();   // what the item of the mark's menu does
        else if (states.status(row.key).state === 'changed') states.reset(row.key);
        await settle();
        setting = locate() ?? setting;
        if (setting.markElement && setting.markElement.state !== 'default') {
          fail(`the mark stays after its reset (state ${setting.markElement.state})`);
          continue;
        }
        if (states.status(row.key).state === 'changed') {
          fail('the key is still changed after the reset');
          continue;
        }
      } else {
        states.reset(row.key);
        await settle();
      }
    }
    return failures;
  }, [view, rows]);
}

// The rows of each view tab, in the order of the tables.
const TABS = new Map();
for (const row of ROWS) {
  const name = `${row.view}/${row.tab}`;
  if (!TABS.has(name)) TABS.set(name, []);
  TABS.get(name).push(row);
}

test.describe('generated view tests (16, section 6.1)', () => {
  for (const [name, rows] of TABS) {
    const [view, tab] = name.split('/');
    const driven = rows.filter((row) => !SKIPPED.has(rowId(row))).map(asBuilt).filter((row) => rowMode(row));
    test(`${name}: every row of the tables is in its group, and the bound rows follow the store both ways`, async ({ page }) => {
      test.setTimeout(90_000);
      const watch = watchPage(page);
      const shown = await openTab(page, view, tab);
      expect(shown, `the panel "${view}" shows the tab "${tab}"`).toBe(tab);
      const failures = driven.length ? await checkRows(page, view, driven.map((row) => ({
        id: row.id, view: row.view, tab: row.tab, group: row.group, label: row.label, key: row.key,
        labels: rowLabels(row), mode: rowMode(row), expected: parseDefault(row.default),
      }))) : [];
      const found = Object.fromEntries(failures);
      const known = Object.fromEntries(Object.entries(KNOWN_GAPS).filter(([id]) => id.startsWith(`${name}/`)));
      const fresh = Object.entries(found).filter(([id]) => !(id in known));
      const fixed = Object.keys(known).filter((id) => !(id in found));
      const report = [
        ...fresh.map(([id, message]) => `new gap: ${id}: ${message}`),
        ...fixed.map((id) => `fixed (remove it from KNOWN_GAPS): ${id}`),
      ];
      expect(report, report.join('\n')).toEqual([]);
      watch.assertClean();
    });
  }
});

