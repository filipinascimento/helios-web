// State keys of the engine that the interface binds: docs/ui/spec/17_phases_and_tasks.md, engine changes C5b
// (`editing.enabled` and `behaviors.appearance.interactionRenderOrder`), C5c (`behaviors.hover.*` and the
// styles of selected, highlighted and hovered elements), C5d (`density.*` and the click action of a legend) and
// C5e (`behaviors.exporter.*`).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const EDITING = 'editing.enabled';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

async function create(page, options = {}) {
  if (!(await page.evaluate(() => window.__ui?.ready === true).catch(() => false))) {
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
  }
  await page.evaluate((options) => window.__ui.create(options), options);
}

// [the value of the key, whether it is at its default, what the accessor says]
const read = (page, key, accessor) => page.evaluate(([key, accessor]) => {
  const { helios } = window.__ui;
  return [helios.states.get(key), helios.states.status(key)?.state === 'default', helios[accessor]()];
}, [key, accessor]);

test.describe('state keys of the engine for the interface', () => {
  test('editing.enabled is helios.editing(): either one changes the other, and a row with the key is a switch', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    expect(await page.evaluate((key) => {
      const entry = window.__ui.helios.states.entry(key);
      return [entry?.type, entry?.default, entry?.ui?.label];
    }, EDITING)).toEqual(['boolean', false, 'Editable network']);
    expect(await read(page, EDITING, 'editing')).toEqual([false, true, false]);

    // The accessor: the key follows, and stays a default, since nobody chose it through the state.
    await page.evaluate(() => { window.__ui.helios.editing(true); });
    expect(await read(page, EDITING, 'editing')).toEqual([true, true, true]);
    await page.evaluate(() => { window.__ui.helios.editing(false); });

    // The key: the accessor follows, the event is sent once, and the key is a choice.
    expect(await page.evaluate((key) => {
      const { helios } = window.__ui;
      const heard = [];
      const stop = helios.on('editing:changed', (event) => heard.push(event.detail.enabled));
      helios.states.set(key, true, { source: 'ui' });
      stop();
      return [heard, helios.editing(), helios.states.status(key)?.state];
    }, EDITING)).toEqual([[true], true, 'changed']);

    // A row of the interface with the key.
    await page.evaluate(async (key) => {
      const { lib, helios } = window.__ui;
      // A page that writes the elements as markup defines them first.
      lib.defineHeliosUI();
      const scope = lib.createElement(document, lib.HeliosScope, { helios });
      scope.id = 'host';
      scope.innerHTML = `<helios-setting key="${key}"></helios-setting>`;
      document.body.append(scope);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, EDITING);
    const toggle = page.locator('#host').getByRole('switch', { name: 'Editable network' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.editing())).toBe(false);
    await page.evaluate(() => { window.__ui.helios.editing(true); });
    await frames(page);
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    // The option of the instance is the default of the key.
    await create(page, { editing: true });
    expect(await read(page, EDITING, 'editing')).toEqual([true, true, true]);
    watch.assertClean();
  });

  test('density.* are the options of helios.density(): defaults, limits, both directions, and a saved state in any order', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    const result = await page.evaluate(() => {
      const { helios } = window.__ui;
      const states = helios.states;
      const out = {};
      const options = ['enabled', 'property', 'bandwidth', 'weightScale', 'colormap', 'divergingColormap', 'logRatioColormap',
        'compareProperty', 'comparisonMode', 'normalizeVs', 'logRatioRange', 'epsilon', 'logRatioZScore',
        'logRatioSupportCorrection', 'maskThreshold', 'interactionFilter', 'qualityScale', 'scaleWithZoom', 'topographic'];
      const config = helios.density();
      // Every option has a key whose default and value are what the accessor says.
      out.entries = options.map((option) => {
        const entry = states.entry(`density.${option}`);
        return [option, entry?.type, entry?.scope, entry?.default === config[option], states.get(`density.${option}`) === config[option],
          states.status(`density.${option}`)?.state];
      });
      out.labels = ['enabled', 'bandwidth', 'weightScale', 'comparisonMode', 'interactionFilter'].map((option) => {
        const ui = states.entry(`density.${option}`).ui;
        return [ui.label, ui.controller, ui.sliderMin ?? null, ui.sliderMax ?? null, ui.step ?? null, ui.scale ?? null,
          ui.options?.map((choice) => choice.value) ?? null];
      });

      // The key writes the option, and the accessor's limits hold.
      states.set('density.enabled', true, { source: 'ui' });
      states.set('density.bandwidth', 12.5, { source: 'ui' });
      states.set('density.bandwidth', 5000, { source: 'ui' });
      out.written = [helios.density().enabled, helios.density().bandwidth, states.get('density.bandwidth'), states.status('density.bandwidth')?.state];

      // The accessor moves the keys of the options it changed, and only those.
      const heard = [];
      const stop = [states.subscribe('density.weightScale', (value) => heard.push(['weightScale', value])),
        states.subscribe('density.topographic', (value) => heard.push(['topographic', value]))];
      helios.density({ weightScale: 20, bandwidth: 1000 });
      out.followed = [states.get('density.weightScale'), heard.map(([name]) => name)];
      helios.density(false);
      out.off = [states.get('density.enabled'), helios.density().enabled];
      stop.forEach((off) => off());

      // A comparison equal to the property is None, as the accessor decides.
      states.set('density.property', 'Degree', { source: 'ui' });
      states.set('density.compareProperty', 'Uniform', { source: 'ui' });
      states.set('density.comparisonMode', 'logRatio', { source: 'ui' });
      out.compared = [helios.density().property, helios.density().compareProperty, helios.density().comparisonMode];
      states.set('density.property', 'Uniform', { source: 'ui' });
      out.same = [states.get('density.compareProperty'), states.get('density.comparisonMode')];

      // A reset brings the default back.
      states.reset('density.bandwidth', { source: 'ui' });
      out.reset = [helios.density().bandwidth, states.status('density.bandwidth')?.state];
      return out;
    });
    for (const [option, type, scope, sameDefault, sameValue, status] of result.entries) {
      expect([option, typeof type, scope, sameDefault, sameValue, status]).toEqual([option, 'string', 'workspace', true, true, 'default']);
    }
    expect(result.labels).toEqual([
      ['Show density', 'toggle', null, null, null, null, null],
      ['Bandwidth', 'slider', 0.05, 100, 0.05, null, null],
      ['Weight', 'slider', 1, 1000, 0.1, 'log', null],
      ['Comparison', 'segmented', null, null, null, null, ['difference', 'logRatio']],
      ['Focus', 'select', null, null, null, null, ['auto', 'off', 'selected', 'highlighted', 'selected-or-highlighted']],
    ]);
    expect(result.written).toEqual([true, 1000, 1000, 'changed']);
    expect(result.followed).toEqual([20, ['weightScale']]);
    expect(result.off).toEqual([false, false]);
    expect(result.compared).toEqual(['Degree', 'Uniform', 'logRatio']);
    expect(result.same).toEqual(['None', 'difference']);
    expect(result.reset).toEqual([28.1, 'default']);

    // A saved state comes back whatever the order of its keys: the mode before the comparison, and the comparison
    // before the property it must differ from.
    const saved = { 'density.comparisonMode': 'logRatio', 'density.compareProperty': 'Uniform', 'density.property': 'Degree', 'density.enabled': true };
    for (const order of [Object.keys(saved), Object.keys(saved).reverse()]) {
      await create(page);
      expect(await page.evaluate(([saved, order]) => {
        const { helios } = window.__ui;
        helios.states.restore(Object.fromEntries(order.map((key) => [key, saved[key]])));
        const config = helios.density();
        return [config.enabled, config.property, config.compareProperty, config.comparisonMode,
          helios.states.get('density.compareProperty'), helios.states.get('density.comparisonMode')];
      }, [saved, order])).toEqual([true, 'Degree', 'Uniform', 'logRatio', 'Uniform', 'logRatio']);
    }

    // The accessor called with an option forgets what a key had asked for it.
    await create(page);
    expect(await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.states.set('density.comparisonMode', 'logRatio', { source: 'ui' });
      helios.density({ comparisonMode: 'difference' });
      helios.states.set('density.compareProperty', 'Degree', { source: 'ui' });
      return [helios.density().compareProperty, helios.density().comparisonMode];
    })).toEqual(['Degree', 'difference']);
    watch.assertClean();
  });
});
