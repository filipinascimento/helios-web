// State keys of the engine that the interface binds: docs/ui/spec/17_phases_and_tasks.md, engine changes C5b
// (`editing.enabled` and `behaviors.appearance.interactionRenderOrder`), C5c (`behaviors.hover.*` and the
// styles of selected, highlighted and hovered elements), C5d (`density.*` and the click action of a legend) and
// C5e (`behaviors.exporter.*`).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const EDITING = 'editing.enabled';
const ON_TOP = 'behaviors.appearance.interactionRenderOrder';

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

  test('behaviors.appearance.interactionRenderOrder is helios.interactionRenderOrder(): either one changes the other', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    expect(await page.evaluate((key) => {
      const entry = window.__ui.helios.states.entry(key);
      return [entry?.type, entry?.default, entry?.ui?.label];
    }, ON_TOP)).toEqual(['boolean', true, 'Draw active items on top']);
    expect(await read(page, ON_TOP, 'interactionRenderOrder')).toEqual([true, true, true]);

    // The key: the accessor follows.
    await page.evaluate((key) => { window.__ui.helios.states.set(key, false, { source: 'ui' }); }, ON_TOP);
    expect(await read(page, ON_TOP, 'interactionRenderOrder')).toEqual([false, false, false]);
    // The accessor: the key follows.
    await page.evaluate(() => { window.__ui.helios.interactionRenderOrder(true); });
    expect((await read(page, ON_TOP, 'interactionRenderOrder')).filter((value, index) => index !== 1)).toEqual([true, true]);

    // The appearance state itself has no such member: the key is the accessor of the instance.
    expect(await page.evaluate(() => Object.keys(window.__ui.helios.behavior.appearance.getPublicState()).includes('interactionRenderOrder'))).toBe(false);

    // The option of the instance is the default of the key.
    await create(page, { interactionRenderOrder: false });
    expect(await read(page, ON_TOP, 'interactionRenderOrder')).toEqual([false, true, false]);
    watch.assertClean();
  });

  test('behaviors.hover.*: the settings of the hover behavior are keys, and either side changes the other', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    const SETTINGS = {
      nodeHover: [true, 'Hover nodes'],
      edgeHover: [false, 'Hover edges'],
      hoverLabel: [true, 'Hover label'],
      hoverConnectedEdges: [true, 'Connected edges on hover'],
      highlightConnectedEdges: [false, 'Connected edges on highlight'],
      hoverAffectsOtherElements: [false, 'Dim others on hover'],
      hoverStyleFromHighlight: [false, 'Use highlight style'],
    };
    const entries = await page.evaluate((names) => Object.fromEntries(names.map((name) => {
      const { helios } = window.__ui;
      const key = `behaviors.hover.${name}`;
      const entry = helios.states.entry(key);
      return [name, [entry?.type, entry?.default, entry?.ui?.label, entry?.scope, helios.states.get(key), helios.states.status(key)?.state]];
    })), Object.keys(SETTINGS));
    for (const [name, [value, label]] of Object.entries(SETTINGS)) {
      expect(entries[name], name).toEqual(['boolean', value, label, 'workspace', value, 'default']);
    }

    const result = await page.evaluate((names) => {
      const { helios } = window.__ui;
      const hover = helios.behavior.hover;
      const out = { key: {}, behavior: {}, heard: {} };
      for (const name of names) {
        const key = `behaviors.hover.${name}`;
        const before = hover.state[name];
        // The key: the behavior follows.
        helios.states.set(key, !before, { source: 'ui' });
        out.key[name] = hover.state[name] === !before;
        // The behavior: the key follows, and only its own subscribers hear of it.
        let heard = 0;
        const stop = helios.states.subscribe(key, () => { heard += 1; });
        hover.update({ [name]: before });
        stop();
        out.behavior[name] = helios.states.get(key) === before;
        out.heard[name] = heard;
      }
      // The label source is a text: "auto" or the name of an attribute.
      helios.states.set('behaviors.hover.hoverLabelSource', 'Label', { source: 'ui' });
      out.source = [hover.state.hoverLabelSource, helios.states.entry('behaviors.hover.hoverLabelSource')?.default];
      hover.update({ enableNodeHover: false });
      out.alias = helios.states.get('behaviors.hover.nodeHover');
      // What the engine does with the setting.
      helios.states.set('behaviors.hover.highlightConnectedEdges', true, { source: 'ui' });
      out.engine = helios.highlightConnectedEdges();
      // The tones and styles of the other elements while some are highlighted.
      const tone = helios.states.get('behaviors.hover.otherHighlightNodeTone');
      helios.states.set('behaviors.hover.otherHighlightNodeTone', { ...tone, enabled: true, amount: 0.25 }, { source: 'ui' });
      out.tone = [tone, hover.state.otherHighlightNodeTone];
      const style = helios.states.get('behaviors.hover.otherHighlightEdgeStyle');
      helios.states.set('behaviors.hover.otherHighlightEdgeStyle', { ...style, widthMul: 0.5 }, { source: 'ui' });
      out.style = [style.widthMul, hover.state.otherHighlightEdgeStyle.widthMul];
      return out;
    }, Object.keys(SETTINGS));
    for (const name of Object.keys(SETTINGS)) {
      expect([name, result.key[name], result.behavior[name]]).toEqual([name, true, true]);
      expect(result.heard[name], name).toBeGreaterThan(0);
    }
    expect(result.source).toEqual(['Label', 'auto']);
    expect(result.alias).toBe(false);
    expect(result.engine).toBe(true);
    expect(Object.keys(result.tone[0]).sort()).toEqual(['amount', 'enabled']);
    expect(result.tone[1]).toEqual({ enabled: true, amount: 0.25 });
    expect(result.style).toEqual([0.9, 0.5]);

    // An option of the behavior is the default of its key.
    await create(page, { behaviors: { hover: { edgeHover: true } } });
    expect(await page.evaluate(() => {
      const { helios } = window.__ui;
      return [helios.states.get('behaviors.hover.edgeHover'), helios.states.status('behaviors.hover.edgeHover')?.state];
    })).toEqual([true, 'default']);
    watch.assertClean();
  });

  test('the styles of selected, highlighted and hovered elements are keys that keep the automatic colour', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    const STYLES = {
      'behaviors.selection.selectedNodeStyle': { sizeMul: 1.2, opacityMul: 1, outlineMul: 2, discard: false, forceMaxAlpha: true, autoContrast: 0.44 },
      'behaviors.selection.selectedEdgeStyle': { widthMul: 1.5, opacityMul: 1, discard: false, forceMaxAlpha: true, autoContrast: 0.44 },
      'behaviors.hover.highlightedNodeStyle': { sizeMul: 1.1, opacityMul: 1, outlineMul: 1.25, discard: false, forceMaxAlpha: false, autoContrast: 0.3 },
      'behaviors.hover.highlightedEdgeStyle': { widthMul: 1.25, opacityMul: 50, discard: false, forceMaxAlpha: false, autoContrast: 0.3 },
      'behaviors.hover.nodeStyle': { sizeMul: 1.05, opacityMul: 1, outlineMul: 1.1, discard: false, forceMaxAlpha: false, autoContrast: 0.14 },
      'behaviors.hover.edgeStyle': { widthMul: 1.35, opacityMul: 50, discard: false, forceMaxAlpha: false, autoContrast: 0.14 },
    };
    const start = await page.evaluate((keys) => Object.fromEntries(keys.map((key) => {
      const { helios } = window.__ui;
      return [key, [helios.states.entry(key)?.type, helios.states.get(key), helios.states.status(key)?.state]];
    })), Object.keys(STYLES));
    for (const [key, style] of Object.entries(STYLES)) expect(start[key], key).toEqual(['object', style, 'default']);

    const result = await page.evaluate(() => {
      const { helios } = window.__ui;
      const round = (values) => values.map((value) => Math.round(value * 100) / 100);
      const out = {};
      const key = 'behaviors.selection.selectedNodeStyle';
      // A size through the key: the engine draws it, and the colour is still the automatic one.
      helios.states.set(key, { ...helios.states.get(key), sizeMul: 2 }, { source: 'ui' });
      out.size = helios.nodeStateStyle('SELECTED').sizeMul;
      helios.background([1, 1, 1, 1]);
      const onLight = helios.nodeStateStyle('SELECTED');
      helios.background([0, 0, 0, 1]);
      const onDark = helios.nodeStateStyle('SELECTED');
      out.light = [round(onLight.colorMul), round(onLight.colorAdd)];
      out.dark = [round(onDark.colorMul), round(onDark.colorAdd)];
      out.kept = helios.states.get(key);
      // A colour through the engine: the key follows, and the colour no longer follows the background.
      let heard = 0;
      const stop = helios.states.subscribe(key, () => { heard += 1; });
      helios.nodeStateStyle('SELECTED', { colorMul: [1, 0, 0, 1] });
      stop();
      out.heard = heard;
      const manual = helios.states.get(key);
      out.manual = [manual.autoContrast ?? null, round(manual.colorMul), manual.sizeMul];
      // Back to the default: the automatic colour again.
      helios.states.reset(key, { source: 'ui' });
      out.reset = helios.states.get(key);
      helios.background([1, 1, 1, 1]);
      out.resetLight = round(helios.nodeStateStyle('SELECTED').colorMul);

      // Edges and the highlighted state go the same way.
      const edge = 'behaviors.hover.highlightedEdgeStyle';
      helios.states.set(edge, { ...helios.states.get(edge), widthMul: 3 }, { source: 'ui' });
      out.edge = [helios.edgeStateStyle('HIGHLIGHTED').widthMul, helios.states.get('behaviors.selection.selectedEdgeStyle').widthMul];

      // Hover: its own style, or a copy of the highlighted one.
      const hoverKey = 'behaviors.hover.nodeStyle';
      helios.states.set(hoverKey, { ...helios.states.get(hoverKey), sizeMul: 1.5 }, { source: 'ui' });
      out.hover = helios.nodeHoverStyle().sizeMul;
      helios.states.set('behaviors.hover.hoverStyleFromHighlight', true, { source: 'ui' });
      out.copied = [helios.states.get(hoverKey), helios.states.get('behaviors.hover.highlightedNodeStyle')];
      helios.states.set('behaviors.hover.highlightedNodeStyle', { ...helios.states.get('behaviors.hover.highlightedNodeStyle'), outlineMul: 3 }, { source: 'ui' });
      out.followed = helios.states.get(hoverKey).outlineMul;

      // What is stored is plain data, and comes back as it was.
      const stored = JSON.parse(JSON.stringify(helios.states.get(edge)));
      helios.states.reset(edge, { source: 'ui' });
      helios.states.set(edge, stored, { source: 'ui' });
      out.stored = [stored, helios.states.get(edge)];
      return out;
    });
    expect(result.size).toBe(2);
    // On a light background the automatic colour darkens; on a dark one it adds light.
    expect(result.light).toEqual([[0.56, 0.56, 0.56, 1], [0, 0, 0, 0]]);
    expect(result.dark).toEqual([[0.56, 0.56, 0.56, 1], [0.44, 0.44, 0.44, 0]]);
    expect(result.kept).toEqual({ ...STYLES['behaviors.selection.selectedNodeStyle'], sizeMul: 2 });
    expect(result.heard).toBeGreaterThan(0);
    expect(result.manual).toEqual([null, [1, 0, 0, 1], 2]);
    expect(result.reset).toEqual(STYLES['behaviors.selection.selectedNodeStyle']);
    expect(result.resetLight).toEqual([0.56, 0.56, 0.56, 1]);
    expect(result.edge).toEqual([3, 1.5]);
    expect(result.hover).toBe(1.5);
    expect(result.copied[0]).toEqual(result.copied[1]);
    expect(result.followed).toBe(3);
    expect(result.stored[1]).toEqual(result.stored[0]);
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

  test('behaviors.legends.legendClickAction is the click action of the legends, both ways', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    expect(await page.evaluate(() => {
      const { helios } = window.__ui;
      const key = 'behaviors.legends.legendClickAction';
      const entry = helios.states.entry(key);
      const out = { entry: [entry?.type, entry?.default, entry?.ui?.label, entry?.ui?.controller, entry?.ui?.options?.map((choice) => choice.value)] };
      helios.states.set(key, 'select', { source: 'ui' });
      out.written = [helios.behavior.legends.state.legendClickAction, helios.states.status(key)?.state];
      helios.behavior.legends.update({ legendClickAction: 'highlight' });
      out.followed = helios.states.get(key);
      helios.states.set(key, 'nothing', { source: 'ui' });
      out.unknown = helios.behavior.legends.state.legendClickAction;
      return out;
    })).toEqual({
      entry: ['enum', 'highlight', 'On click', 'segmented', ['highlight', 'select']],
      written: ['select', 'changed'],
      followed: 'highlight',
      unknown: 'highlight',
    });
    watch.assertClean();
  });

  test('behaviors.exporter.* are the figure options of the exporter: defaults, what the exporter keeps, both ways', async ({ page }) => {
    const watch = watchPage(page);
    await create(page);
    const result = await page.evaluate(() => {
      const { helios } = window.__ui;
      const states = helios.states;
      const exporter = helios.behavior.exporter;
      const key = (option) => `behaviors.exporter.${option}`;
      const out = {};
      const resolved = exporter.getResolvedOptions();
      out.entries = ['baseName', 'format', 'svgMode', 'preset', 'width', 'height', 'supersampling', 'includeLabels', 'includeLegends',
        'includeInterface', 'legendScale', 'transparentBackground', 'alphaMode', 'showFrame'].map((option) => {
        const entry = states.entry(key(option));
        return [option, entry?.type, entry?.scope, entry?.persist !== false, entry?.ui?.label, entry?.ui?.controller, states.get(key(option)),
          states.status(key(option))?.state];
      });
      out.preset = [states.get(key('preset')) === resolved.preset, exporter.getCapabilities().presets.some((preset) => preset.id === resolved.preset)];
      out.options = ['format', 'svgMode', 'supersampling', 'alphaMode'].map((option) => states.entry(key(option)).ui.options.map((choice) => choice.value));
      out.legendScale = (({ min, max, sliderMin, sliderMax, step }) => [min, max, sliderMin, sliderMax, step])(states.entry(key('legendScale')).ui);

      // A key writes the option, and holds what the exporter kept of the value.
      states.set(key('format'), 'SVG', { source: 'ui' });
      states.set(key('baseName'), 'my figure/1', { source: 'ui' });
      states.set(key('legendScale'), 40, { source: 'ui' });
      // The exporter rounds a size to whole pixels.
      states.set(key('width'), 640.7, { source: 'ui' });
      states.set(key('height'), 360, { source: 'ui' });
      states.set(key('preset'), 'custom', { source: 'ui' });
      out.written = [exporter.config.format, states.get(key('format')), exporter.config.baseName === states.get(key('baseName')), states.get(key('baseName')),
        exporter.config.legendScale, states.get(key('legendScale')), exporter.config.width, states.get(key('width')), states.status(key('width'))?.state];
      const custom = exporter.getResolvedOptions();
      out.custom = [custom.preset, custom.width, custom.height, custom.format];

      // The exporter moves the keys of the options it was given, and only those.
      const heard = [];
      const stop = [states.subscribe(key('includeLabels'), (value) => heard.push(['includeLabels', value])),
        states.subscribe(key('includeLegends'), (value) => heard.push(['includeLegends', value]))];
      exporter.update({ includeLabels: true, supersampling: 2 });
      out.followed = [states.get(key('includeLabels')), states.get(key('supersampling')), heard];
      stop.forEach((off) => off());

      // `showFrame` is a key of the page: it is not among the overrides a session keeps.
      states.set(key('showFrame'), true, { source: 'ui' });
      const overrides = states.snapshot().overrides;
      out.frame = [exporter.config.showFrame, key('showFrame') in overrides, key('format') in overrides];

      // A reset: the preset is the display's again, and the size follows it.
      for (const option of ['preset', 'width', 'height']) states.reset(key(option), { source: 'ui' });
      const back = exporter.getResolvedOptions();
      out.reset = [back.preset === resolved.preset, back.width === resolved.width, states.get(key('width'))];

      // What a session keeps comes back.
      const saved = JSON.parse(JSON.stringify(states.snapshot().overrides));
      out.saved = Object.keys(saved).filter((name) => name.startsWith('behaviors.exporter.')).sort();
      return out;
    });
    const labels = Object.fromEntries(result.entries.map(([option, , , , label, controller]) => [option, [label, controller]]));
    expect(labels).toEqual({
      baseName: ['File name', 'text'], format: ['File type', 'segmented'], svgMode: ['SVG content', 'select'], preset: ['Size', 'custom'],
      width: ['Width (px)', 'number'], height: ['Height (px)', 'number'], supersampling: ['Supersampling', 'select'],
      includeLabels: ['Labels', 'toggle'], includeLegends: ['Legends', 'toggle'], includeInterface: ['Respect panel margins', 'toggle'],
      legendScale: ['Legend scale', 'slider'], transparentBackground: ['Transparent background', 'toggle'], alphaMode: ['Alpha', 'select'],
      showFrame: ['Show crop on graph', 'toggle'],
    });
    const values = Object.fromEntries(result.entries.map(([option, , , , , , value]) => [option, value]));
    expect({ ...values, preset: null }).toEqual({
      baseName: 'figure', format: 'png', svgMode: 'auto', preset: null, width: null, height: null, supersampling: 1, includeLabels: false,
      includeLegends: true, includeInterface: false, legendScale: 1, transparentBackground: false, alphaMode: 'straight', showFrame: false,
    });
    for (const [option, type, scope, persisted, , , , status] of result.entries) {
      expect([option, typeof type, scope, persisted, status]).toEqual([option, 'string', option === 'showFrame' ? 'session' : 'workspace', option !== 'showFrame', 'default']);
    }
    expect(result.preset).toEqual([true, true]);
    expect(result.options).toEqual([['png', 'svg'], ['auto', 'vector', 'hybrid'], [1, 2, 4], ['straight', 'premultiplied']]);
    expect(result.legendScale).toEqual([0.25, 8, 0.25, 4, 0.05]);
    expect(result.written.slice(0, 3)).toEqual(['svg', 'svg', true]);
    expect(result.written[3]).not.toContain('/');
    expect(result.written.slice(4)).toEqual([8, 8, 641, 641, 'changed']);
    expect(result.custom).toEqual(['custom', 641, 360, 'svg']);
    expect(result.followed).toEqual([true, 2, [['includeLabels', true]]]);
    expect(result.frame).toEqual([true, false, true]);
    expect(result.reset).toEqual([true, true, null]);
    expect(result.saved).toEqual(['behaviors.exporter.baseName', 'behaviors.exporter.format', 'behaviors.exporter.legendScale']);
    watch.assertClean();
  });
});
