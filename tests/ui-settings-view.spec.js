// The settings view and the settings builder: docs/ui/spec/04_settings.md, sections 8 and 9.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery, resetByMark, watchPage } from './ui-helpers.js';

const SCHEMAS = ['SCENE', 'LABELS', 'LEGENDS', 'MAPPERS', 'FILTERS', 'LAYOUT', 'SELECTION'];

// Mounts a settings view over a state manager that holds every entry the
// engine registers (docs/ui/spec/reference/state-keys.json).
async function mountEngineView(page, schemaName, { renderers = false } = {}) {
  await openGallery(page);
  await page.evaluate(async ({ schemaName, renderers }) => {
    const ui = window.__ui;
    const { lib } = ui;
    const [{ HeliosStateManager }, schemas, list] = await Promise.all([
      import('/src/state/HeliosStateManager.js'),
      import('/src/ui/panels/panelSchema.js'),
      fetch('/docs/ui/spec/reference/state-keys.json').then((response) => response.json()),
    ]);
    const states = new HeliosStateManager();
    states.register(null, '', Object.fromEntries(list.map((entry) => [entry.key, {
      type: entry.type, default: entry.default, scope: entry.scope, persist: entry.persist, ui: entry.ui, aliases: entry.aliases,
    }])));
    const schema = schemas[`${schemaName}_PANEL_SCHEMA`];
    const scope = new lib.HeliosScope();
    scope.settings = new lib.HeliosStatesStore(states);
    scope.theme = 'dark';
    const view = lib.createElement(document, lib.HeliosSettingsView, { schema });
    if (renderers) {
      // A renderer for every custom item and every key that has no control of its own.
      view.renderers = new Proxy({}, {
        get: (target, id) => (typeof id === 'string' ? (item) => lib.createElement(document, 'div', { class: 'test-custom', text: `custom ${item.id}` }) : undefined),
      });
    }
    const frame = document.createElement('div');
    frame.style.inlineSize = '297px';
    frame.append(view);
    scope.append(frame);
    ui.stage.append(scope);
    Object.assign(ui, { scope, element: view, states, schema, schemas, settings: scope.settings });
    await view.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }, { schemaName, renderers });
}

const headings = (page) => page.evaluate(() => window.__ui.element.groupElements.map((group) => group.heading));

test.describe('settings: view', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('settings-view-01: the layout schema renders the groups Runtime and Parameters, with three bound rows in the first', async ({ page }) => {
    await mountEngineView(page, 'LAYOUT', { renderers: true });
    expect(await headings(page)).toEqual(['Runtime', 'Parameters']);
    const runtime = await page.evaluate(() => {
      const [first, second] = window.__ui.element.groupElements;
      return {
        rows: [...first.contentRoot.children].map((row) => ({
          setting: row instanceof window.__ui.lib.HeliosSetting,
          key: row.key,
          label: row.querySelector('.helios-setting-row__text').textContent,
          kind: row.kind,
          bound: row.controlElement?.key,
        })),
        second: [...second.contentRoot.children].map((node) => node.textContent),
      };
    });
    expect(runtime.rows).toEqual([
      { setting: true, key: 'layout.layoutType', label: 'Layout', kind: 'select', bound: 'layout.layoutType' },
      { setting: true, key: 'layout.running', label: 'Running', kind: 'switch', bound: 'layout.running' },
      { setting: true, key: 'layout.pauseOnInteraction', label: 'Pause On Input', kind: 'switch', bound: 'layout.pauseOnInteraction' },
    ]);
    expect(runtime.second).toEqual(['custom layout-parameters']);
    // The rows are bound through their aliases to the canonical keys.
    await page.getByRole('switch', { name: 'Pause On Input' }).click();
    expect(await page.evaluate(() => [...window.__ui.states.overrides.keys()])).toEqual(['behaviors.layout.pauseOnInteraction']);
    await expect(page.getByRole('group', { name: 'Runtime' }).locator('.helios-setting-group__heading .helios-setting-mark')).toBeVisible();
    // Without a renderer the section that only has a custom item is not drawn.
    await mountEngineView(page, 'LAYOUT');
    expect(await headings(page)).toEqual(['Runtime']);
    expect(watch.warnings.filter((text) => text.includes('layout-parameters'))).toHaveLength(1);
  });

  for (const name of SCHEMAS) {
    test(`settings-view-02: the ${name.toLowerCase()} schema renders, and every key with a control of its own has a row`, async ({ page }) => {
      await mountEngineView(page, name);
      const result = await page.evaluate(() => {
        const { lib, element, schema, settings } = window.__ui;
        const isRegistered = (kind) => lib.defaultRegistry.controls.has(kind);
        const keys = [];
        const walk = (items) => {
          for (const item of items ?? []) {
            if (typeof item === 'string') keys.push(item);
            else if (item?.type === 'disclosure') walk(item.items);
            else if (typeof item?.key === 'string') keys.push(item.key);
          }
        };
        for (const section of schema.sections) walk(section.items);
        const expected = keys.filter((key) => {
          const entry = settings.entry(key);
          return entry && lib.resolveControlKind(entry, isRegistered) !== 'none';
        });
        const shown = [...element.querySelectorAll('.helios-setting')].filter((row) => !row.hidden && row.controlElement).map((row) => row.key);
        return {
          keys: keys.length,
          expected,
          shown,
          groups: element.groupElements.length,
          unbound: [...element.querySelectorAll('.helios-setting')].filter((row) => row.controlElement && row.controlElement.key !== row.key).map((row) => row.key),
        };
      });
      expect(result.keys).toBeGreaterThan(0);
      expect(result.shown).toEqual(result.expected);
      expect(result.unbound).toEqual([]);
      if (result.expected.length) expect(result.groups).toBeGreaterThan(0);
      // What is skipped is named in a warning, and nothing else is logged.
      for (const warning of watch.warnings) expect(warning).toMatch(/the schema "[a-z]+" (names settings that are not registered|has items that need a renderer)/);
    });
  }

  test('settings-view-03: a custom item with a renderer shows the renderer\'s node; without one it is skipped with one warning', async ({ page }) => {
    await openGallery(page, { component: 'settings-view', state: 'schema' });
    await expect(page.getByRole('button', { name: 'Pin all' })).toBeVisible();
    await expect(page.locator('.helios-setting-row', { hasText: 'Positions' })).toBeVisible();
    expect(watch.warnings).toEqual([]);

    await openGallery(page, { component: 'settings-view', state: 'undrawn' });
    await expect(page.getByRole('button', { name: 'Pin all' })).toHaveCount(0);
    await expect(page.getByRole('slider', { name: 'Gravity slider' })).toBeVisible();
    expect(watch.warnings.filter((text) => text.includes('layout-positions'))).toHaveLength(1);
    // Drawing again does not warn again; a renderer in the registry is found.
    const drawn = await page.evaluate(async () => {
      const { element, lib } = window.__ui;
      await element.refresh();
      const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
      registry.settingRenderers.set('layout-positions', (item, { ui }) => ui.note(`Positions of ${item.keyPrefix}`));
      window.__ui.scope.registry = registry;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await element.refresh();
      return element.querySelector('.helios-setting-note:last-of-type')?.textContent ?? [...element.querySelectorAll('.helios-setting-note')].map((note) => note.textContent).join('|');
    });
    expect(drawn).toContain('Positions of demo.layout.positions');
    expect(watch.warnings.filter((text) => text.includes('layout-positions'))).toHaveLength(1);
  });

  test('a key that is not registered is skipped with one warning', async ({ page }) => {
    await openGallery(page, { component: 'settings-view', state: 'unknown' });
    await expect(page.getByRole('slider', { name: 'Speed slider' })).toBeVisible();
    expect(await page.locator('.helios-setting').count()).toBe(1);
    expect(watch.warnings).toHaveLength(1);
    expect(watch.warnings[0]).toContain('demo.layout.missing');
    expect(watch.warnings[0]).toContain('demo.partial');
  });

  test('settings-view-04: a tab shows its sections and those of every tab, and keeps the elements of rows shown in both', async ({ page }) => {
    await openGallery(page, { component: 'settings-view', state: 'schema' });
    expect(await headings(page)).toEqual(['Runtime', 'Parameters', '']);
    const before = await page.evaluate(() => {
      const view = window.__ui.element;
      window.kept = {
        running: view.rowOf('demo.layout.running'),
        speed: view.querySelector('.helios-setting-group:last-child .helios-setting'),
        shared: view.groupElements[2],
        gravity: view.rowOf('demo.layout.gravity'),
      };
      window.mutations = 0;
      new MutationObserver((records) => { window.mutations += records.length; }).observe(view, { childList: true, subtree: true });
      return { labels: [...view.querySelectorAll('.helios-setting-row__text')].map((label) => label.textContent) };
    });
    // A key shown in two places has a row in each, with the label of its place.
    expect(before.labels.filter((label) => label === 'Simulation speed' || label === 'Speed')).toEqual(['Simulation speed', 'Speed']);

    const run = await page.evaluate(async () => {
      const view = window.__ui.element;
      view.tab = 'run';
      await view.updateComplete;
      return {
        headings: view.groupElements.map((group) => group.heading),
        running: view.rowOf('demo.layout.running') === window.kept.running,
        shared: view.groupElements[1] === window.kept.shared,
        gravity: view.rowOf('demo.layout.gravity'),
      };
    });
    expect(run).toEqual({ headings: ['Runtime', ''], running: true, shared: true, gravity: null });

    const tune = await page.evaluate(async () => {
      const view = window.__ui.element;
      view.tab = 'tune';
      await view.updateComplete;
      const headings = view.groupElements.map((group) => group.heading);
      view.tab = '';
      await view.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      window.mutations = 0;
      // Setting the same schema and tab again touches nothing.
      view.schema = { ...view.schema };
      await view.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      return { headings, all: view.groupElements.map((group) => group.heading), mutations: window.mutations, shared: view.groupElements[2] === window.kept.shared };
    });
    expect(tune).toEqual({ headings: ['Parameters', ''], all: ['Runtime', 'Parameters', ''], mutations: 0, shared: true });
  });

  test('settings-view-05: the status of a schema and the mark over its keys agree', async ({ page }) => {
    await mountEngineView(page, 'LAYOUT', { renderers: true });
    const read = () => page.evaluate(async () => {
      const { lib, element, states, schema, scope } = window.__ui;
      window.panelMark ??= (() => {
        const mark = lib.createElement(document, lib.HeliosSettingMark, { keys: element.keys, name: 'Layout' });
        scope.append(mark);
        return mark;
      })();
      await window.panelMark.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      return { helper: lib.panelSchemaStatus(schema, states).panel, mark: window.panelMark.state, keys: element.keys };
    });
    const first = await read();
    expect(first.keys).toEqual(['layout.layoutType', 'layout.running', 'layout.pauseOnInteraction', 'layout.parameters']);
    expect(first).toMatchObject({ helper: 'default', mark: 'default' });
    await page.evaluate(() => window.__ui.states.set('layout.running', false, { source: 'ui' }));
    expect(await read()).toMatchObject({ helper: 'partial', mark: 'partial' });
    await page.evaluate(() => {
      const { states } = window.__ui;
      states.set('layout.layoutType', 'force', { source: 'ui' });
      states.set('layout.pauseOnInteraction', true, { source: 'ui' });
      states.set('layout.parameters', { gravity: 2 }, { source: 'ui' });
    });
    expect(await read()).toMatchObject({ helper: 'changed', mark: 'changed' });
  });

  test('a section with a switch, a detachable section, a disclosure, a note and an action are drawn from data', async ({ page }) => {
    await openGallery(page, { component: 'settings-view', state: 'schema' });
    const parameters = page.getByRole('group', { name: 'Parameters' });
    await expect(parameters.getByRole('button', { name: 'Open Parameters as a separate panel' })).toBeVisible();
    await expect(parameters.getByRole('switch', { name: 'Enable parameters' })).toHaveAttribute('aria-checked', 'true');
    await expect(parameters.locator('.helios-setting-note')).toHaveText('Forces apply while the layout runs.');
    await expect(parameters.getByRole('button', { name: 'Restart' })).toBeVisible();
    expect(await page.evaluate(() => window.__ui.element.querySelector('.helios-settings-view__action .helios-button').command)).toBe('layout.restart');
    // The disclosure holds a row whose range comes from the item.
    await parameters.locator('.helios-disclosure__summary').click();
    await expect(page.getByRole('slider', { name: 'Iterations slider' })).toBeVisible();
    expect(await page.evaluate(() => {
      const row = window.__ui.element.rowOf('demo.layout.iterations');
      return { kind: row.kind, min: row.controlElement.min, max: row.controlElement.max };
    })).toEqual({ kind: 'value', min: 0, max: 5000 });
    // The native toggle event comes a moment after the click.
    await expect.poll(() => page.evaluate(() => window.__ui.settings.get('ui.disclosures'))).toEqual({ 'demo.layout.advanced': true });
    // The switch of the section hides its rows.
    await parameters.getByRole('switch', { name: 'Enable parameters' }).click();
    await expect(page.getByRole('slider', { name: 'Gravity slider' })).toBeHidden();
    expect(await page.evaluate(() => window.__ui.settings.get('demo.layout.cool'))).toBe(false);
  });

  test('the range fields of a 0.12 item reach the control', async ({ page }) => {
    await mountEngineView(page, 'LEGENDS');
    const row = await page.evaluate(() => {
      const view = window.__ui.element;
      const scale = view.rowOf('legends.scale');
      return { kind: scale.kind, max: scale.controlElement.max, softMin: scale.controlElement.softMin, softMax: scale.controlElement.softMax };
    });
    expect(row).toEqual({ kind: 'value', max: 3, softMin: 0.6, softMax: 3 });
  });
});

test.describe('settings: builder', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  const SETTINGS = {
    'demo.shaded': { type: 'boolean', default: false, ui: { label: 'Shaded', controller: 'toggle' } },
    'demo.size': { type: 'number', default: 1, ui: { label: 'Node size', controller: 'slider', min: 0, max: 4, step: 0.01 } },
  };

  // Mounts a panel body drawn by a builder over a real state manager.
  async function mountPanel(page, { restore = null } = {}) {
    await openGallery(page);
    await page.evaluate(async ({ restore }) => {
      const ui = window.__ui;
      const { lib } = ui;
      const { HeliosStateManager } = await import('/src/state/HeliosStateManager.js');
      const states = new HeliosStateManager();
      states.register(null, 'demo', {
        shaded: { type: 'boolean', default: false, ui: { label: 'Shaded', controller: 'toggle' } },
      });
      if (restore) states.restore(restore);
      const settings = new lib.HeliosStatesStore(states);
      const scope = new lib.HeliosScope();
      scope.settings = settings;
      scope.theme = 'dark';
      const implicit = new lib.ImplicitSettings();
      const builder = new lib.SettingsBuilder({ settings, owner: 'lab.hubs', implicit });
      const body = document.createElement('div');
      body.style.inlineSize = '297px';
      const render = () => body.replaceChildren(
        builder.group('Hubs',
          builder.row('Threshold', builder.number('lab.hubs.threshold', 3, { min: 0, max: 10 })),
          builder.row('Show labels', builder.toggle('lab.hubs.labels', true)),
          builder.setting('demo.shaded')),
      );
      render();
      scope.append(body);
      ui.stage.append(scope);
      Object.assign(ui, { scope, states, settings, builder, implicit, body, render });
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    }, { restore });
  }

  test('settings-builder-01: the builder has the functions of the mockup, and they can be taken apart', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(() => {
      const { lib } = window.__ui;
      const builder = new lib.SettingsBuilder({ settings: new lib.MemorySettings({}) });
      const mockup = ['get', 'set', 'follow', 'row', 'group', 'part', 'select', 'interval', 'toggle', 'modeSwitch', 'segment', 'action', 'more', 'number', 'color', 'text'];
      const added = ['setting', 'effect', 'note', 'el', 'control'];
      const { row, number } = builder;
      const made = row('Size', number(null, 2));
      return {
        missing: [...mockup, ...added].filter((name) => typeof builder[name] !== 'function'),
        row: made instanceof lib.HeliosSettingRow,
        control: made.controlElement instanceof lib.HeliosNumberField,
      };
    });
    expect(result).toEqual({ missing: [], row: true, control: true });
  });

  test('settings-builder-02: a number with limits is a value control, and without limits a number field', async ({ page }) => {
    await mountCustom(page, ({ lib, el, settings }) => {
      const ui = new lib.SettingsBuilder({ settings, owner: 'lab' });
      window.builder = ui;
      return el('div', {},
        ui.row('Size', ui.number('lab.size', 2, { min: 0, max: 10 })),
        ui.row('Count', ui.number('lab.count', 5)),
        ui.row('Zoom', ui.number('lab.zoom', 1, { min: 0, max: 100, sliderMin: 0.25, sliderMax: 4, scale: 'log' })),
        ui.row('Offset', ui.number(null, 12, { min: 0 })));
    }, { settings: {}, width: 295 });
    const controls = await page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-setting-row')].map((row) => {
      const control = row.controlElement;
      const { lib } = window.__ui;
      return {
        label: row.label,
        type: control instanceof lib.HeliosValueControl ? 'value' : control instanceof lib.HeliosNumberField ? 'number' : 'other',
        value: control.value,
        key: control.key ?? '',
        softMax: control.softMax ?? null,
      };
    }));
    expect(controls).toEqual([
      { label: 'Size', type: 'value', value: 2, key: 'lab.size', softMax: 10 },
      { label: 'Count', type: 'number', value: 5, key: 'lab.count', softMax: null },
      { label: 'Zoom', type: 'value', value: 1, key: 'lab.zoom', softMax: 4 },
      { label: 'Offset', type: 'number', value: 12, key: '', softMax: null },
    ]);
    await expect(page.getByRole('slider', { name: 'Size slider' })).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: 'Count' })).toBeVisible();
  });

  test('settings-builder-03: an implicit key has a mark, is saved with the session, and is shown again after a restore in a fresh page', async ({ page }) => {
    await mountPanel(page);
    const field = page.getByRole('spinbutton', { name: 'Threshold', exact: true });
    await expect(field).toHaveValue('3');
    const mark = page.locator('.helios-setting-row', { hasText: 'Threshold' }).locator('.helios-setting-mark');
    await expect(mark).toBeHidden();
    await field.fill('7');
    await field.press('Enter');
    await expect(mark).toBeVisible();
    const snapshot = await page.evaluate(() => window.__ui.states.snapshot());
    expect(snapshot.overrides['lab.hubs.threshold']).toBe(7);
    expect(await page.evaluate(() => {
      const entry = window.__ui.states.entry('lab.hubs.threshold');
      return { type: entry.type, default: entry.default, scope: entry.scope, persist: entry.persist };
    })).toEqual({ type: 'number', default: 3, scope: 'workspace', persist: true });

    // A fresh page: the snapshot is restored before the panel is drawn and the key registered.
    await mountPanel(page, { restore: snapshot });
    await expect(page.getByRole('spinbutton', { name: 'Threshold', exact: true })).toHaveValue('7');
    await expect(page.locator('.helios-setting-row', { hasText: 'Threshold' }).locator('.helios-setting-mark')).toBeVisible();
    // The mark restores the default the panel gave.
    await resetByMark(page.locator('.helios-setting-row', { hasText: 'Threshold' }).locator('.helios-setting-mark'));
    await expect(page.getByRole('spinbutton', { name: 'Threshold', exact: true })).toHaveValue('3');
    expect(await page.evaluate(() => window.__ui.states.snapshot().overrides['lab.hubs.threshold'])).toBeUndefined();
  });

  test('settings-builder-04: the default of an implicit key stays the first initial value, with one warning', async ({ page }) => {
    await mountPanel(page);
    const result = await page.evaluate(() => {
      const { builder, states } = window.__ui;
      builder.number('lab.hubs.threshold', 5, { min: 0, max: 10 });
      builder.number('lab.hubs.threshold', 6, { min: 0, max: 10 });
      builder.number('lab.hubs.threshold', 3, { min: 0, max: 10 });
      return { default: states.entry('lab.hubs.threshold').default, value: states.get('lab.hubs.threshold') };
    });
    expect(result).toEqual({ default: 3, value: 3 });
    const warnings = watch.warnings.filter((text) => text.includes('lab.hubs.threshold'));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('Its default stays 3');
  });

  test('settings-builder-05: setting(key) returns the same element on every render', async ({ page }) => {
    await mountPanel(page);
    const result = await page.evaluate(async () => {
      const { builder, render, body } = window.__ui;
      const first = body.querySelector('.helios-setting');
      const control = first.controlElement;
      render();
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      const second = body.querySelector('.helios-setting');
      const third = builder.setting('demo.shaded', { label: 'Shading' });
      await third.updateComplete;
      return { same: first === second && second === third, control: second.controlElement === control, label: third.querySelector('.helios-setting-row__text').textContent };
    });
    expect(result).toEqual({ same: true, control: true, label: 'Shading' });
  });

  test('settings-builder-06: a registered key ignores the initial value', async ({ page }) => {
    await mountPanel(page);
    const result = await page.evaluate(async () => {
      const { builder, states, body, implicit } = window.__ui;
      const control = builder.toggle('demo.shaded', true);
      body.append(builder.row('Shaded again', control));
      await control.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      return { value: control.value, key: control.key, stored: states.get('demo.shaded'), default: states.entry('demo.shaded').default, implicit: implicit.keys };
    });
    expect(result).toEqual({ value: false, key: 'demo.shaded', stored: false, default: false, implicit: ['lab.hubs.threshold', 'lab.hubs.labels'] });
  });

  test('settings-builder-07: unregistering the panel removes its implicit entries', async ({ page }) => {
    await mountPanel(page);
    const result = await page.evaluate(() => {
      const { builder, implicit, states } = window.__ui;
      const before = ['lab.hubs.threshold', 'lab.hubs.labels'].map((key) => Boolean(states.entry(key)));
      // The builder was given the panel's object: it leaves the entries to it.
      builder.dispose();
      const kept = ['lab.hubs.threshold', 'lab.hubs.labels'].map((key) => Boolean(states.entry(key)));
      implicit.dispose();
      return { before, kept, after: ['lab.hubs.threshold', 'lab.hubs.labels'].map((key) => states.entry(key)), registered: Boolean(states.entry('demo.shaded')), keys: implicit.keys };
    });
    expect(result).toEqual({ before: [true, true], kept: [true, true], after: [null, null], registered: true, keys: [] });
  });

  test('a key outside the panel\'s own keys is allowed and named in one warning', async ({ page }) => {
    await mountPanel(page);
    await page.evaluate(() => {
      const { builder } = window.__ui;
      builder.toggle('lab.hub.labels', true);
      builder.toggle('lab.hub.labels', true);
    });
    const warnings = watch.warnings.filter((text) => text.includes('lab.hub.labels'));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('lab.hubs');
    expect(await page.evaluate(() => window.__ui.states.entry('lab.hub.labels').default)).toBe(true);
  });

  test('a mode switch without a key waits for the promise of its change: busy meanwhile, the last choice applied after it, the mode from before when it fails', async ({ page }) => {
    await mountCustom(page, ({ lib, el, settings }) => {
      const ui = new lib.SettingsBuilder({ settings, owner: 'lab' });
      window.calls = [];
      window.settle = [];
      const control = ui.modeSwitch(null, [['2d', '2D'], ['3d', '3D']], '2d', (value) => {
        window.calls.push(value);
        return new Promise((resolve, reject) => window.settle.push({ resolve, reject }));
      });
      control.label = 'Dimension';
      control.id = 'dimension';
      // A change that takes no time, as before.
      const plain = ui.modeSwitch(null, [['orbit', 'Orbit'], ['pan', 'Pan']], 'orbit', (value) => { window.calls.push(value); });
      plain.label = 'Drag';
      plain.id = 'drag';
      return el('div', {}, ui.row('Dimension', control), ui.row('Drag', plain));
    }, { settings: {}, width: 295 });
    const dimension = page.locator('#dimension');
    await dimension.click();
    await expect(dimension).toHaveAttribute('aria-busy', 'true');
    await expect(dimension).toHaveAttribute('aria-checked', 'true');
    // Two choices while the change runs: the last one waits, and is shown.
    await page.evaluate(() => {
      const control = document.getElementById('dimension');
      control.commit('2d');
      control.commit('3d');
      control.commit('2d');
    });
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    expect(await page.evaluate(() => window.calls)).toEqual(['3d']);
    await page.evaluate(() => { window.settle[0].resolve(); });
    await expect.poll(() => page.evaluate(() => window.calls)).toEqual(['3d', '2d']);
    await expect(dimension).toHaveAttribute('aria-busy', 'true');
    await page.evaluate(() => { window.settle[1].resolve(); });
    await expect(dimension).not.toHaveAttribute('aria-busy', 'true');
    expect(await page.evaluate(() => document.getElementById('dimension').value)).toBe('2d');
    // A change that fails: the mode from before, and the error is reported from the control.
    await page.evaluate(() => {
      window.failed = [];
      document.getElementById('dimension').addEventListener('helios-error', (event) => window.failed.push(event.detail.error.message));
    });
    await dimension.click();
    await expect(dimension).toHaveAttribute('aria-checked', 'true');
    await page.evaluate(() => { window.settle[2].reject(new Error('No 3D here')); });
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    await expect(dimension).not.toHaveAttribute('aria-busy', 'true');
    expect(await page.evaluate(() => [window.failed, document.getElementById('dimension').value])).toEqual([['No 3D here'], '2d']);
    // A change that returns nothing is never busy.
    await page.locator('#drag').click();
    await expect(page.locator('#drag')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#drag')).not.toHaveAttribute('aria-busy', 'true');
    expect(await page.evaluate(() => window.calls.at(-1))).toBe('pan');
  });

  test('change callbacks run after the value is written; get, set and follow use the store', async ({ page }) => {
    await mountCustom(page, ({ lib, el, settings }) => {
      const ui = new lib.SettingsBuilder({ settings, owner: 'lab' });
      window.builder = ui;
      window.calls = [];
      return el('div', {},
        ui.row('Labels', ui.toggle('lab.labels', false, (value) => window.calls.push(['labels', value, settings.get('lab.labels')]))),
        ui.row('Mode', ui.select('lab.mode', [['a', 'Alpha'], ['b', 'Beta']], 'a', (value) => window.calls.push(['mode', value, settings.get('lab.mode')]))),
        ui.row('Shape', ui.segment('lab.shape', ['disc', 'square'], 'disc')),
        ui.row('Dimension', ui.modeSwitch('lab.dimension', [['2d', '2D'], ['3d', '3D']], '2d')),
        ui.row('Colour', ui.color('lab.color', '#ffb000')),
        ui.row('Title', ui.text('lab.title', 'Hubs')),
        ui.row('Range', ui.interval('lab.range', [10, 60], { min: 0, max: 100 })),
        ui.action('Run', () => window.calls.push(['run']), 'primary'),
        ui.note('A note.'));
    }, { settings: {}, width: 295 });
    await page.getByRole('switch', { name: 'Labels' }).click();
    await page.getByRole('combobox', { name: 'Mode' }).selectOption('Beta');
    await page.getByRole('button', { name: 'Run' }).click();
    expect(await page.evaluate(() => window.calls)).toEqual([['labels', true, true], ['mode', 'b', 'b'], ['run']]);
    const store = await page.evaluate(() => {
      const { builder } = window;
      const { settings } = window.__ui;
      const read = {
        title: builder.get('lab.title', 'none'),
        missing: builder.get('lab.absent', 'fallback'),
        range: builder.get('lab.range'),
        dimension: builder.get('lab.dimension'),
        color: builder.get('lab.color'),
      };
      builder.set('lab.title', 'Bridges');
      // A value that changed elsewhere, for a key that was not shown yet: the value before is its default.
      builder.follow('lab.elsewhere', '3d', '2d');
      builder.follow('lab.shape', 'square');
      return {
        read,
        title: settings.get('lab.title'),
        titleState: settings.status('lab.title').state,
        elsewhere: [settings.get('lab.elsewhere'), settings.entry('lab.elsewhere').default, settings.status('lab.elsewhere').state],
        shape: settings.get('lab.shape'),
      };
    });
    expect(store).toEqual({
      read: { title: 'Hubs', missing: 'fallback', range: [10, 60], dimension: '2d', color: '#ffb000' },
      title: 'Bridges',
      titleState: 'changed',
      elsewhere: ['3d', '2d', 'changed'],
      shape: 'square',
    });
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Bridges');
    await expect(page.locator('.helios-setting-note')).toHaveText('A note.');
  });

  test('groups, parts, effects and disclosures are built from children, with nothing for null and false', async ({ page }) => {
    await mountCustom(page, ({ lib, el, settings }) => {
      const ui = new lib.SettingsBuilder({ settings, owner: 'lab' });
      return el('div', {},
        ui.group('Rendering', ui.row('Size', ui.number('lab.size', 2, { min: 0, max: 10 })), null, false, [ui.row('Count', ui.number('lab.count', 5))]),
        ui.group({ id: 'lights', title: 'Lights' }, ui.setting('demo.shaded')),
        ui.part('shading', 'Shading', ui.more({ name: 'lab.material', title: 'Material' }, ui.row('Rim', ui.number('lab.rim', 0.1, { min: 0, max: 1 })))),
        ui.effect('depth', 'Depth of field', { key: 'lab.depth.enabled', initial: true }, ui.row('Focus', ui.number('lab.depth.focus', 0.5, { min: 0, max: 1 }))),
        ui.effect('bloom', 'Bloom', 'lab.bloom.enabled', ui.row('Strength', ui.number('lab.bloom.strength', 1, { min: 0, max: 4 }))),
        ui.control('switch', { label: 'Standalone', value: true }));
    }, { settings: { ...SETTINGS, 'ui.disclosures': { type: 'object', default: {} } }, width: 295 });
    const groups = await page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-setting-group')].map((group) => ({
      heading: group.heading,
      id: group.getAttribute('data-group'),
      section: group.section,
      toggle: group.toggleKey,
      rows: group.contentRoot.querySelectorAll('.helios-setting-row').length,
      enabled: group.enabled,
    })));
    expect(groups).toEqual([
      { heading: 'Rendering', id: 'rendering', section: '', toggle: '', rows: 2, enabled: true },
      { heading: 'Lights', id: 'lights', section: '', toggle: '', rows: 1, enabled: true },
      { heading: 'Shading', id: 'shading', section: 'shading', toggle: '', rows: 1, enabled: true },
      { heading: 'Depth of field', id: 'depth', section: 'depth', toggle: 'lab.depth.enabled', rows: 1, enabled: true },
      { heading: 'Bloom', id: 'bloom', section: 'bloom', toggle: 'lab.bloom.enabled', rows: 1, enabled: false },
    ]);
    await expect(page.getByRole('switch', { name: 'Standalone' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('button', { name: 'Open Depth of field as a separate panel' })).toBeVisible();
    expect(await page.evaluate(() => window.__ui.element.querySelector('.helios-disclosure').name)).toBe('lab.material');
    // An unknown kind is an error that names it.
    const message = await page.evaluate(() => {
      try {
        new window.__ui.lib.SettingsBuilder({}).control('nonsense');
        return null;
      } catch (error) {
        return error.message;
      }
    });
    expect(message).toContain('nonsense');
  });
});
