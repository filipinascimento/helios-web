// The Mapping & style view, tabs Labels and Legends: docs/ui/spec/12_views_appearance_and_output.md, sections 2.4 and 2.6.
// The mapping part, Nodes and Edges: ui-views-mapping-board.spec.js; Density: ui-views-mapping-density.spec.js.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const LABELS = 'behaviors.labels.';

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

test.describe('mapping view: labels and legends', () => {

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
});
