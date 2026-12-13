// The Mapping & style view, tabs Labels and Legends: docs/ui/spec/12_views_appearance_and_output.md, sections 2.4 and 2.6.
// The mapping part, Nodes and Edges: ui-views-mapping-board.spec.js; Density: ui-views-mapping-density.spec.js.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const LABELS = 'behaviors.labels.';
const LEGENDS = 'behaviors.legends.';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance with the interface over it and the Mapping panel open, at the Labels tab unless `open` says
// otherwise. The interface is `window.__shell`.
async function openMapping(page, { id = 'mapping', open = { tab: 'labels' }, labels = null, width = 1000, height = 760 } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async ([id, open, labels]) => {
    const { lib, helios } = window.__ui;
    if (labels) helios.labels(labels);
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout: 'desktop', shortcuts: false });
    await window.__shell.ready;
    window.__shell.open(id, open);
    await window.__shell.panel('mapping').updateComplete;
  }, [id, open, labels]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Mapping & style', exact: true }) });
}

// The rows of a panel: [label, key without its prefix, control]. The rows of the channel editor are the editor's own.
const rows = (page, id = 'mapping') => page.evaluate((id) => [...window.__shell.panel(id).querySelectorAll('.helios-setting-row')]
  .filter((row) => !row.closest('.helios-channel-editor'))
  .map((row) => [row.labelText ?? row.label, (row.key ?? '').replace(/^behaviors\.(labels|legends)\./, ''), (row.controlElement ?? row.querySelector('.helios-control'))?.localName ?? 'none']), id);

const state = (page, key) => page.evaluate((key) => window.__ui.helios.states.get(key), key);

// The row of a key, as the page has it.
const rowOf = (key) => `.helios-setting[key="${key}"]`;

test.describe('mapping view: labels and legends', () => {
  test('the panel has the title, the tabs, the section and the rows of the specification, and the id of the mockup opens it', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { id: 'style' });
    await expect(panel).toBeVisible();
    expect(await page.evaluate(() => {
      const { lib } = window.__ui;
      const spec = window.__shell.panels.get('mapping');
      const panel = window.__shell.panel('mapping');
      return {
        spec: [spec.name, spec.shortName, spec.group, spec.icon, spec.width, Object.keys(spec.tabs), Object.keys(spec.sections), spec.requires, spec.view === lib.HeliosMappingView],
        view: [panel.viewInstance.localName, panel.viewInstance instanceof lib.HeliosView],
        open: window.__shell.arrangement.openKeys(),
        builtin: lib.BUILTIN_VIEWS.includes(lib.HeliosMappingView),
        groups: [...panel.querySelectorAll('.helios-setting-group')].map((group) => [group.resolvedGroupId, group.heading]),
      };
    })).toEqual({
      spec: ['Mapping & style', 'Mapping', 'View', 'mapping', 390, ['nodes', 'edges', 'labels', 'density', 'legends'], ['legends'], ['network'], true],
      view: ['helios-mapping-view', true],
      open: ['mapping'],
      builtin: true,
      // The mapping part of the label channels stands below the label settings, in the same group.
      groups: [['display', 'Label display'], ['board', ''], ['channel', 'Text color mapping'], ['attribute', '']],
    });
    await expect(panel.getByRole('tab')).toHaveText(['Nodes', 'Edges', 'Labels', 'Density', 'Legends']);
    // The labels are shown for the selection by default, so the settings are there.
    expect(await state(page, `${LABELS}mode`)).toBe('selected-only');
    expect(await rows(page)).toEqual([
      ['Visibility', 'mode', 'helios-segmented'],
      ['Text source', 'source', 'helios-select'],
      ['Font scale', 'fontSizeScale', 'helios-value-control'],
      ['Font family', 'fontFamily', 'helios-text-field'],
      ['Text color', 'fill', 'helios-color-field'],
      ['Text alpha', '', 'helios-value-control'],
      ['Outline color', 'outlineColor', 'helios-color-field'],
      ['Outline alpha', '', 'helios-value-control'],
      ['Outline width', 'outlineWidth', 'helios-value-control'],
      ['Offset', 'offsetPx', 'helios-value-control'],
      ['Maximum characters', 'maxChars', 'helios-value-control'],
      ['Maximum lines', 'maxRows', 'helios-number-field'],
      ['Maximum labels', 'maxVisible', 'helios-value-control'],
      ['Minimum screen radius', 'minScreenRadiusPx', 'helios-value-control'],
      ['Stability', 'stability', 'helios-select'],
      ['Responsiveness', 'responsiveness', 'helios-select'],
    ]);
    await expect(panel.getByRole('radio')).toHaveText(['Off', 'Auto', 'Selected only']);
    await expect(panel.getByRole('radio', { name: 'Selected only' })).toHaveAttribute('aria-checked', 'true');
    // The folds are closed until asked for.
    await expect(panel.getByText('Font family')).toBeHidden();
    await panel.getByText('Typography & placement').click();
    await expect(panel.getByText('Font family')).toBeVisible();
    await panel.getByText('Visibility budget').click();
    await expect(panel.getByRole('combobox', { name: 'Stability' }).locator('option')).toHaveText(['Stable', 'Balanced', 'Responsive']);

    // The Legends tab: one group, which is a section.
    await panel.getByRole('tab', { name: 'Legends' }).click();
    await expect(panel.getByRole('switch', { name: 'Show legends' })).toHaveAttribute('aria-checked', 'true');
    expect(await rows(page)).toEqual([
      ['Show legends', 'enabled', 'helios-switch'],
      ['Node colors', 'showNodeColor', 'helios-switch'],
      ['Edge colors', 'showEdgeColor', 'helios-switch'],
      ['Node sizes', 'showNodeSize', 'helios-switch'],
      ['Edge widths', 'showEdgeWidth', 'helios-switch'],
      ['Label colors', 'showLabelColor', 'helios-switch'],
      ['Density', 'showDensity', 'helios-switch'],
      ['Avoid docks', 'respectDockInsets', 'helios-switch'],
      ['Scale', 'scale', 'helios-value-control'],
      ['Bar height', 'continuousHeight', 'helios-value-control'],
      ['Maximum characters', 'maxChars', 'helios-value-control'],
      ['Maximum rows', 'maxRows', 'helios-value-control'],
      ['On click', 'legendClickAction', 'helios-segmented'],
    ]);
    expect(await page.evaluate(() => [...window.__shell.panel('mapping').querySelectorAll('.helios-setting-group')].map((group) => [group.resolvedGroupId, group.heading, group.section])))
      .toEqual([['legends', 'Legends', 'legends']]);
    watch.assertClean();
  });

  test('views-mapping-04: with visibility Off the settings below are hidden and kept; they are made the first time they are shown', async ({ page }) => {
    const watch = watchPage(page);
    // Opened with the labels off: nothing below the first row exists yet.
    const panel = await openMapping(page, { labels: { mode: 'off' } });
    await expect(panel.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
    expect(await rows(page)).toEqual([['Visibility', 'mode', 'helios-segmented']]);
    // The control names what it shows and hides.
    const controlled = await page.evaluate(() => {
      const control = window.__shell.panel('mapping').querySelector('.helios-segmented');
      const region = document.getElementById(control.getAttribute('aria-controls'));
      return [Boolean(region), region?.hidden, region?.childElementCount, control.contains(region)];
    });
    expect(controlled).toEqual([true, true, 0, false]);

    await panel.getByRole('radio', { name: 'Selected only' }).click();
    expect(await state(page, `${LABELS}mode`)).toBe('selected-only');
    await expect(panel.getByText('Text source')).toBeVisible();
    await panel.getByText('Visibility budget').click();
    const budget = panel.getByRole('spinbutton', { name: 'Maximum labels' });
    await expect(budget).toHaveValue('120');
    await budget.fill('37');
    await budget.press('Enter');
    expect(await state(page, `${LABELS}maxVisible`)).toBe(37);
    await page.evaluate(() => { window.__row = document.querySelector('.helios-setting[key="behaviors.labels.maxVisible"]'); });

    // The mapping part of the label channels is made with the settings, below them.
    await expect(panel.getByText('Visuals', { exact: true })).toBeVisible();
    await expect(panel.getByRole('searchbox', { name: 'Find mapping attribute' })).toBeVisible();

    // Off: hidden, and the engine told.
    await panel.getByRole('radio', { name: 'Off' }).click();
    expect(await page.evaluate(() => window.__ui.helios.behavior.labels.mode())).toBe('off');
    await expect(panel.getByText('Visuals', { exact: true })).toBeHidden();
    await expect(panel.getByText('Maximum labels')).toBeHidden();
    await expect(panel.getByText('Text source')).toBeHidden();
    await expect(panel.getByText('Visibility budget')).toBeHidden();

    // Back: the typed value is there, in the same row, with its fold as it was left.
    await panel.getByRole('radio', { name: 'Selected only' }).click();
    await expect(budget).toBeVisible();
    await expect(budget).toHaveValue('37');
    await expect(panel.getByText('Visuals', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__row === document.querySelector('.helios-setting[key="behaviors.labels.maxVisible"]') && window.__row.isConnected)).toBe(true);

    // A mode set from code shows and hides the same way.
    await page.evaluate(() => { window.__ui.helios.labels({ mode: 'off' }); });
    await expect(panel.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
    await expect(budget).toBeHidden();
    await page.evaluate(() => { window.__ui.helios.labels({ mode: 'auto' }); });
    await expect(panel.getByRole('radio', { name: 'Auto labels' })).toHaveAttribute('aria-checked', 'true');
    await expect(budget).toHaveValue('37');
    watch.assertClean();
  });

  test('views-mapping-05: in the Visibility control ArrowRight moves the single tab stop and the choice, wrapping; End chooses the last', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { labels: { mode: 'off' } });
    const stops = () => panel.getByRole('radio').evaluateAll((segments) => segments.map((segment) => segment.tabIndex));
    const checked = () => panel.getByRole('radio').evaluateAll((segments) => segments.map((segment) => segment.getAttribute('aria-checked') === 'true'));
    // The segment that reads "Auto" is named for what it chooses.
    await expect(panel.getByRole('radio', { name: 'Auto labels' })).toHaveText('Auto');
    await expect(panel.getByRole('radiogroup', { name: 'Visibility' })).toBeVisible();
    expect(await stops()).toEqual([0, -1, -1]);

    await panel.getByRole('radio', { name: 'Off' }).focus();
    await page.keyboard.press('ArrowRight');
    expect(await checked()).toEqual([false, true, false]);
    expect(await stops()).toEqual([-1, 0, -1]);
    expect(await state(page, `${LABELS}mode`)).toBe('auto');
    await expect(panel.getByRole('radio', { name: 'Auto labels' })).toBeFocused();

    await page.keyboard.press('ArrowRight');
    expect(await state(page, `${LABELS}mode`)).toBe('selected-only');
    await page.keyboard.press('ArrowRight');
    expect(await state(page, `${LABELS}mode`)).toBe('off');
    expect(await stops()).toEqual([0, -1, -1]);
    await expect(panel.getByRole('radio', { name: 'Off' })).toBeFocused();

    await page.keyboard.press('End');
    expect(await state(page, `${LABELS}mode`)).toBe('selected-only');
    expect(await stops()).toEqual([-1, -1, 0]);
    await expect(panel.getByRole('radio', { name: 'Selected only' })).toBeFocused();
    watch.assertClean();
  });

  test('Text source lists Auto, the node id and the attributes of the nodes, and follows the network without the tab being drawn again', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    const source = panel.getByRole('combobox', { name: 'Text source' });
    const options = () => source.locator('option').allTextContents();
    const value = () => page.evaluate((selector) => document.querySelector(selector).controlElement.value, rowOf(`${LABELS}source`));
    // The fixture's network has no attribute of its own; the engine's are not listed.
    expect(await options()).toEqual(['Auto', 'Node ID']);
    expect(await value()).toBe(null);
    expect(await state(page, `${LABELS}source`)).toBe(null);

    await source.selectOption({ label: 'Node ID' });
    expect(await state(page, `${LABELS}source`)).toBe('$id');
    expect(await page.evaluate(() => window.__ui.helios.behavior.labels.source())).toBe('$id');

    // An attribute that is defined is offered, in the order of the names; the rows are the ones that were there.
    await page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      window.__rows = [...window.__shell.panel('mapping').querySelectorAll('.helios-setting')];
      helios.network.defineNodeAttribute('Topic', AttributeType.String, 1);
      helios.network.defineNodeAttribute('Field', AttributeType.String, 1);
      helios.network.defineNodeAttribute('_lab_private', AttributeType.Float, 1);
      helios.network.defineEdgeAttribute('Kind', AttributeType.String, 1);
    });
    await expect(source.locator('option')).toHaveText(['Auto', 'Node ID', 'Field', 'Topic']);
    expect(await value()).toBe('$id');
    expect(await page.evaluate(() => {
      const now = [...window.__shell.panel('mapping').querySelectorAll('.helios-setting')];
      return now.length === window.__rows.length && now.every((row, index) => row === window.__rows[index]);
    })).toBe(true);

    await source.selectOption({ label: 'Topic' });
    expect(await state(page, `${LABELS}source`)).toBe('Topic');

    // A removed attribute leaves the list; one that is still the source is shown as what it is.
    await page.evaluate(() => { window.__ui.helios.network.removeNodeAttribute('Field'); });
    await expect(source.locator('option')).toHaveText(['Auto', 'Node ID', 'Topic']);
    await page.evaluate(() => { window.__ui.helios.network.removeNodeAttribute('Topic'); });
    await expect(source.locator('option')).toHaveText(['Auto', 'Node ID', 'Topic (custom)']);
    expect(await value()).toBe('Topic');

    // Auto is no source: the engine then looks for one itself.
    await source.selectOption({ label: 'Auto' });
    expect(await state(page, `${LABELS}source`)).toBe(null);
    await expect(source.locator('option')).toHaveText(['Auto', 'Node ID', 'Topic (custom)']);
    watch.assertClean();
  });

  test('a colour and its alpha are one key: the field edits the colour, the row below it the opacity', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    await panel.getByText('Typography & placement').click();
    expect(await state(page, `${LABELS}fill`)).toBe('#f4f7ff');
    expect(await state(page, `${LABELS}outlineColor`)).toBe('#001426cc');
    const textAlpha = panel.getByRole('spinbutton', { name: 'Text alpha' });
    const outlineAlpha = panel.getByRole('spinbutton', { name: 'Outline alpha' });
    await expect(textAlpha).toHaveValue('1');
    await expect(outlineAlpha).toHaveValue('0.8');
    // The colour fields show no opacity of their own, whether the value carries one or not.
    await expect(panel.getByRole('spinbutton', { name: /^Opacity of/ })).toHaveCount(0);

    await textAlpha.fill('0.5');
    await textAlpha.press('Enter');
    expect(await state(page, `${LABELS}fill`)).toBe('#f4f7ff80');
    await expect(panel.getByRole('spinbutton', { name: /^Opacity of/ })).toHaveCount(0);

    // Another colour keeps the opacity.
    await page.evaluate((selector) => {
      const field = document.querySelector(selector).controlElement;
      field.commit(field.fromHex('#102030', 0.5));
    }, rowOf(`${LABELS}fill`));
    expect(await state(page, `${LABELS}fill`)).toBe('#10203080');
    await expect(textAlpha).toHaveValue('0.5');

    // The row follows a colour set from code.
    await page.evaluate(() => { window.__ui.helios.labels({ outlineColor: '#00142640' }); });
    await expect(outlineAlpha).toHaveValue('0.25');
    await outlineAlpha.fill('1');
    await outlineAlpha.press('Enter');
    expect(await state(page, `${LABELS}outlineColor`)).toBe('#001426ff');
    watch.assertClean();
  });

  test('the sliders have the range of the specification inside the limits of the engine, and a typed number may leave the slider', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    await panel.getByText('Typography & placement').click();
    await panel.getByText('Visibility budget').click();
    const limits = (prefix, names) => page.evaluate(([prefix, names]) => Object.fromEntries(names.map((name) => {
      const control = document.querySelector(`.helios-setting[key="${prefix}${name}"]`).controlElement;
      return [name, [control.min ?? null, control.max ?? null, control.softMin ?? null, control.softMax ?? null, control.step ?? null]];
    })), [prefix, names]);
    expect(await limits(LABELS, ['fontSizeScale', 'outlineWidth', 'offsetPx', 'maxChars', 'maxRows', 'maxVisible', 'minScreenRadiusPx'])).toEqual({
      fontSizeScale: [0.25, 8, 0.25, 4, 0.05],
      outlineWidth: [0, null, 0, 5, 0.05],
      offsetPx: [0, 32, 0, 25, 0.1],
      maxChars: [0, 512, 1, 120, 1],
      maxRows: [1, 8, null, null, 1],
      maxVisible: [0, 2048, 0, 500, 1],
      minScreenRadiusPx: [0, null, 0, 100, 0.1],
    });

    // Beyond the slider, within the engine's limit.
    const scale = panel.getByRole('spinbutton', { name: 'Font scale' });
    await scale.fill('6');
    await scale.press('Enter');
    expect(await state(page, `${LABELS}fontSizeScale`)).toBe(6);
    await scale.fill('20');
    await scale.press('Enter');
    expect(await state(page, `${LABELS}fontSizeScale`)).toBe(8);
    await expect(scale).toHaveValue('8');

    await panel.getByRole('tab', { name: 'Legends' }).click();
    await panel.getByText('Placement & text').click();
    expect(await limits(LEGENDS, ['scale', 'continuousHeight', 'maxChars', 'maxRows'])).toEqual({
      scale: [0.6, 3, 0.6, 3, 0.05],
      continuousHeight: [72, 320, 72, 320, 1],
      maxChars: [0, 512, 1, 120, 1],
      maxRows: [1, 8, 1, 8, 1],
    });
    // What the engine keeps is what the row shows.
    const legendScale = panel.getByRole('spinbutton', { name: 'Scale' });
    await legendScale.fill('2.5');
    await legendScale.press('Enter');
    expect(await page.evaluate(() => window.__ui.helios.legends().scale)).toBe(2.5);
    expect(await state(page, `${LEGENDS}scale`)).toBe(2.5);
    watch.assertClean();
  });

  test('views-mapping-07: Font scale 2 doubles the height of the text of a label, and legend Scale 2 the width of a legend', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { labels: { mode: 'auto' } });
    const textHeight = () => page.evaluate(() => {
      const text = document.querySelector('.helios-label-layer text[data-node-id]');
      return text ? Number.parseFloat(getComputedStyle(text).fontSize) : 0;
    });
    await expect.poll(textHeight, { timeout: 10_000 }).toBeGreaterThan(0);
    const before = await textHeight();
    const scale = panel.getByRole('spinbutton', { name: 'Font scale' });
    await scale.fill('2');
    await scale.press('Enter');
    await expect.poll(textHeight, { timeout: 10_000 }).toBeCloseTo(before * 2, 1);

    // A legend of the node colours, by a mapping of the index.
    await page.evaluate(() => {
      const { helios } = window.__ui;
      if (!helios.behavior.mappers.setChannelConfig('node', 'color', { type: 'colormap', attributes: '$index', domain: [0, 11], colormap: 'interpolateViridis', clamp: true })) throw new Error('no colour mapper');
    });
    const legendWidth = () => page.evaluate(() => document.querySelector('.helios-legend')?.getBoundingClientRect().width ?? 0);
    await expect.poll(legendWidth, { timeout: 10_000 }).toBeGreaterThan(0);
    await frames(page, 4);
    const width = await legendWidth();
    await panel.getByRole('tab', { name: 'Legends' }).click();
    await panel.getByText('Placement & text').click();
    const legendScale = panel.getByRole('spinbutton', { name: 'Scale' });
    await legendScale.fill('2');
    await legendScale.press('Enter');
    await expect.poll(async () => Math.abs((await legendWidth()) / width - 2), { timeout: 10_000 }).toBeLessThan(0.15);
    watch.assertClean();
  });

  test('views-mapping-06: with legends off the rows are hidden in the tab and in the Legends panel; either turns them on; closing the panel returns the group', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { open: { tab: 'legends' } });
    const show = panel.getByRole('switch', { name: 'Show legends' });
    await expect(show).toHaveAttribute('aria-checked', 'true');
    // The switch names what it shows and hides: the rows below it, not itself.
    const region = () => show.evaluate((element) => {
      const region = document.getElementById(element.getAttribute('aria-controls'));
      return [Boolean(region), region?.hidden, region?.contains(element), region?.querySelectorAll('.helios-setting').length];
    });
    expect(await region()).toEqual([true, false, false, 12]);
    await expect(panel.getByRole('switch', { name: 'Node sizes' })).toHaveAttribute('aria-checked', 'false');
    await panel.getByRole('switch', { name: 'Node sizes' }).click();
    expect(await page.evaluate(() => window.__ui.helios.legends().showNodeSize)).toBe(true);

    await show.click();
    expect(await page.evaluate(() => window.__ui.helios.legends().enabled)).toBe(false);
    await expect(panel.getByText('Node sizes')).toBeHidden();
    await expect(panel.getByText('Placement & text')).toBeHidden();
    expect(await region()).toEqual([true, true, false, 12]);

    // As a panel of its own: the same rows, hidden the same way.
    await panel.getByRole('button', { name: 'Open Legends as a separate panel' }).click();
    const own = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Legends', exact: true }) }).last();
    await expect(own.getByRole('switch', { name: 'Show legends' })).toHaveAttribute('aria-checked', 'false');
    await expect(own.getByText('Node sizes')).toBeHidden();
    await expect(panel.getByRole('switch', { name: 'Show legends' })).toHaveCount(0);
    expect(await page.evaluate(() => window.__shell.isOpen('legends'))).toBe(true);

    await own.getByRole('switch', { name: 'Show legends' }).click();
    expect(await page.evaluate(() => window.__ui.helios.legends().enabled)).toBe(true);
    await expect(own.getByRole('switch', { name: 'Node sizes' })).toHaveAttribute('aria-checked', 'true');

    // A legend turned on from code is checked without anything being drawn again.
    await page.evaluate(() => {
      window.__row = document.querySelector('.helios-setting[key="behaviors.legends.showEdgeWidth"]');
      window.__ui.helios.legends({ showEdgeWidth: true });
    });
    await expect(own.getByRole('switch', { name: 'Edge widths' })).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => window.__row === document.querySelector('.helios-setting[key="behaviors.legends.showEdgeWidth"]'))).toBe(true);

    await page.evaluate(() => { window.__shell.close('legends'); });
    await expect(panel.getByRole('switch', { name: 'Show legends' })).toHaveAttribute('aria-checked', 'true');
    await expect(panel.getByRole('switch', { name: 'Node sizes' })).toHaveAttribute('aria-checked', 'true');
    watch.assertClean();
  });

  test('"On click" in "Placement & text" chooses what a click on a legend does, both ways', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { open: { tab: 'legends' } });
    await panel.getByText('Placement & text').click();
    const click = panel.getByRole('radiogroup', { name: 'On click' });
    await expect(click.getByRole('radio')).toHaveText(['Highlight', 'Select']);
    await expect(click.getByRole('radio', { name: 'Highlight' })).toHaveAttribute('aria-checked', 'true');
    await click.getByRole('radio', { name: 'Select' }).click();
    expect(await state(page, `${LEGENDS}legendClickAction`)).toBe('select');
    await page.evaluate(() => window.__ui.helios.states.set('behaviors.legends.legendClickAction', 'highlight', { source: 'ui' }));
    await expect(click.getByRole('radio', { name: 'Highlight' })).toHaveAttribute('aria-checked', 'true');
    watch.assertClean();
  });

  test('a subclass that overrides one group changes that group, and what stands below the Visibility row can be replaced', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    await page.evaluate(() => {
      const { lib } = window.__ui;
      class LabMappingView extends lib.HeliosMappingView {
        static tag = 'lab-mapping-view';
        renderLabelSettings(builder, context) {
          return [...super.renderLabelSettings(builder, context), builder.note('Lab label note')];
        }
        renderLegendsGroup(builder, context) {
          const group = super.renderLegendsGroup(builder, context);
          group.append(builder.note('Lab legend note'));
          return group;
        }
      }
      window.__shell.panels.set(LabMappingView);
    });
    await expect(panel.getByText('Lab label note')).toBeVisible();
    await panel.getByRole('radio', { name: 'Off' }).click();
    await expect(panel.getByText('Lab label note')).toBeHidden();
    await panel.getByRole('tab', { name: 'Legends' }).click();
    await expect(panel.getByText('Lab legend note')).toBeVisible();
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('mapping');
      return [panel.viewInstance.localName, window.__ui.lib.defaultRegistry.panels.get('mapping').view === window.__ui.lib.HeliosMappingView];
    })).toEqual(['lab-mapping-view', true]);
    watch.assertClean();
  });
  test('defaultNodeChannel and defaultEdgeChannel: the channel each tab shows until the user chooses one', async ({ page }) => {
    const watch = watchPage(page);
    // Given with the params of open, before the first draw: the key of the scope is made with that default.
    const panel = await openMapping(page, { open: { tab: 'nodes', params: { defaultNodeChannel: 'size', defaultEdgeChannel: 'width' } } });
    const shown = (scope) => page.evaluate((scope) => {
      const body = window.__shell.panel('mapping').bodyElement;
      const key = `mapping.${scope}.channel`;
      const settings = window.__shell.settings;
      return [body.querySelector('.helios-mapping-board').selected, body.querySelector('.helios-channel-editor').channel, settings.get(key), settings.status(key).state];
    }, scope);
    await expect.poll(() => shown('node')).toEqual(['size', 'size', 'size', 'default']);
    expect(await page.evaluate(() => {
      const view = window.__shell.panel('mapping').viewInstance;
      return [view.defaultNodeChannel, view.defaultEdgeChannel];
    })).toEqual(['size', 'width']);
    await panel.getByRole('tab', { name: 'Edges', exact: true }).click();
    await expect.poll(() => shown('edge')).toEqual(['width', 'width', 'width', 'default']);
    // A channel the user chooses wins over the default, and stays when the default changes.
    await panel.getByRole('tab', { name: 'Nodes', exact: true }).click();
    await expect.poll(() => shown('node')).toEqual(['size', 'size', 'size', 'default']);
    await page.evaluate(() => window.__shell.settings.set('mapping.node.channel', 'opacity', { source: 'ui' }));
    await expect.poll(() => shown('node')).toEqual(['opacity', 'opacity', 'opacity', 'changed']);
    await page.evaluate(() => { window.__shell.panel('mapping').viewInstance.defaultNodeChannel = 'outline'; });
    await frames(page);
    expect(await shown('node')).toEqual(['opacity', 'opacity', 'opacity', 'changed']);
    // Set on the view while the user has chosen nothing: the tab shows it, in place (the same board and editor).
    await page.evaluate(() => {
      window.__shell.settings.reset('mapping.node.channel');
      const body = window.__shell.panel('mapping').bodyElement;
      window.__parts = [body.querySelector('.helios-mapping-board'), body.querySelector('.helios-channel-editor')];
    });
    // (Reset gives the default the key was made with.)
    await expect.poll(() => shown('node')).toEqual(['size', 'size', 'size', 'default']);
    await page.evaluate(() => { window.__shell.panel('mapping').viewInstance.defaultNodeChannel = 'shape'; });
    await expect.poll(() => shown('node')).toEqual(['shape', 'shape', 'shape', 'changed']);
    expect(await page.evaluate(() => {
      const body = window.__shell.panel('mapping').bodyElement;
      return window.__parts[0] === body.querySelector('.helios-mapping-board') && window.__parts[1] === body.querySelector('.helios-channel-editor');
    })).toBe(true);
    // A channel the scope does not have is the colour.
    await page.evaluate(() => window.__shell.open('mapping', { tab: 'edges', params: { defaultEdgeChannel: 'size' } }));
    await expect.poll(() => page.evaluate(() => window.__shell.panel('mapping').viewInstance.defaultEdgeChannel)).toBe('size');
    await expect.poll(() => shown('edge')).toEqual(['color', 'color', 'color', 'changed']);
    watch.assertClean();
  });

  test('the label scope of the board: connecting an attribute to a label channel in the Labels tab changes the label mapping of the engine; disconnecting returns it', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    await page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      const network = helios.network;
      network.defineNodeAttribute('Score', AttributeType.Float, 1);
      // Allocate first, view second.
      network.withBufferAccess(() => {
        const score = network.getNodeAttributeBuffer('Score').view;
        for (let index = 0; index < network.nodeCount; index += 1) score[index] = index + 1;
      });
    });
    const labelSize = () => page.evaluate(() => {
      const value = window.__ui.helios.behavior.mappers.getSerializedChannelConfig('label', 'size');
      return value ? JSON.parse(JSON.stringify(value)) : null;
    });
    const before = await labelSize();
    expect([before?.attributes].flat()).not.toContain('Score');
    await panel.getByRole('button', { name: 'Attribute port, Score' }).click();
    await panel.getByRole('button', { name: 'Visual port, Font size' }).click();
    await expect.poll(async () => [(await labelSize())?.attributes].flat()).toContain('Score');
    // The editor of the tab shows the label channel that was connected.
    await expect(panel.getByText('Font size mapping', { exact: true })).toBeVisible();
    expect(await state(page, 'mapping.label.channel')).toBe('size');

    // Delete on the channel's row removes the cable: the label size comes from the label settings again, as before
    // (no mapping, or a constant without a value: the unassigned source of a label channel).
    expect(before === null || (before.type === 'constant' && before.value === null)).toBe(true);
    await panel.getByRole('button', { name: 'Font size channel' }).focus();
    await page.keyboard.press('Delete');
    await page.keyboard.press('Escape');
    await expect.poll(async () => {
      const after = await labelSize();
      return after === null || (after.type === 'constant' && after.value === null && ![after.attributes].flat().includes('Score'));
    }).toBe(true);
    watch.assertClean();
  });

  test('showDistributions: false hides the histogram of the channel editors that exist and of one made later; true brings it back, in place', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { open: { tab: 'nodes', params: { showDistributions: false, defaultNodeChannel: 'size' } } });
    await page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      const network = helios.network;
      network.defineNodeAttribute('Score', AttributeType.Float, 1);
      network.defineEdgeAttribute('Weight', AttributeType.Float, 1);
      // Allocate first, view second.
      network.withBufferAccess(() => {
        const score = network.getNodeAttributeBuffer('Score').view;
        for (let index = 0; index < network.nodeCount; index += 1) score[index] = index + 1;
        const weight = network.getEdgeAttributeBuffer('Weight').view;
        for (let index = 0; index < network.edgeCount; index += 1) weight[index] = index + 1;
      });
      const mappers = helios.behavior.mappers;
      if (!mappers.setChannelConfig('node', 'size', { type: 'linear', attributes: 'Score', domain: [1, 12], range: [2, 12], transformType: 'linear', transformPower: 1 })) throw new Error('no node size mapping');
      if (!mappers.setChannelConfig('edge', 'width', { type: 'linear', attributes: 'Weight', domain: [1, 12], range: [1, 4], transformType: 'linear', transformPower: 1 })) throw new Error('no edge width mapping');
    });
    // The editor of the tab that is shown.
    const backdrop = () => page.evaluate(() => {
      const editor = [...window.__shell.panel('mapping').querySelectorAll('.helios-channel-editor')].find((element) => element.checkVisibility());
      const element = editor?.querySelector('.helios-channel-editor__backdrop');
      return { scope: editor?.scope ?? null, channel: editor?.channel ?? null, distributions: editor?.distributions ?? null, hidden: element?.hidden ?? null, count: element?.summary?.count ?? null };
    });
    expect(await page.evaluate(() => window.__shell.panel('mapping').viewInstance.showDistributions)).toBe(false);
    await expect(panel.getByText('Size mapping', { exact: true })).toBeVisible();
    await expect(panel.getByText('Data domain', { exact: true })).toBeVisible();
    await frames(page, 6);
    expect(await backdrop()).toEqual({ scope: 'node', channel: 'size', distributions: false, hidden: true, count: null });

    // An editor made afterwards: the Edges tab.
    await panel.getByRole('tab', { name: 'Edges', exact: true }).click();
    await panel.getByRole('button', { name: 'Width channel' }).click();
    await expect(panel.getByText('Width mapping', { exact: true })).toBeVisible();
    await expect(panel.getByText('Data domain', { exact: true })).toBeVisible();
    await frames(page, 6);
    expect(await backdrop()).toEqual({ scope: 'edge', channel: 'width', distributions: false, hidden: true, count: null });

    // True: the editor that is there reads and shows the histogram; nothing is drawn again.
    await page.evaluate(() => {
      const panel = window.__shell.panel('mapping');
      window.__parts = [panel.querySelector('.helios-mapping-board'), [...panel.querySelectorAll('.helios-channel-editor')].find((element) => element.checkVisibility())];
      panel.viewInstance.showDistributions = true;
    });
    await expect.poll(backdrop).toEqual({ scope: 'edge', channel: 'width', distributions: true, hidden: false, count: 12 });
    expect(await page.evaluate(() => window.__parts.every((part) => part.isConnected))).toBe(true);
    // Back at Nodes, the node editor shows it too.
    await panel.getByRole('tab', { name: 'Nodes', exact: true }).click();
    await expect.poll(backdrop).toEqual({ scope: 'node', channel: 'size', distributions: true, hidden: false, count: 12 });
    watch.assertClean();
  });
});
