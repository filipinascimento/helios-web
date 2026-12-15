// The settings view and the settings builder: docs/ui/spec/04_settings.md, sections 8 and 9.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery, resetByMark, watchPage } from './ui-helpers.js';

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
});

test.describe('settings: builder', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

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
});
