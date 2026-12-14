// The marks of the mapper channels (Mapping & style) and of the last metrics output (Analyze):
// docs/ui/spec/04_settings.md, section 4 (one mark design, its reset), 11_views_project_and_data.md, section 5,
// and 12_views_appearance.md.
import { test, expect } from '@playwright/test';
import { resetByMark, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// The engine fixture's ring of 12 nodes, the interface over it as `window.__shell`, and a panel open.
async function openShell(page, { panel, tab, options = {}, before = null } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(() => window.__ui.create({}, { width: 1100, height: 820 }));
  await page.evaluate(async ([panel, tab, options, before]) => {
    const { lib, helios } = window.__ui;
    // eslint-disable-next-line no-new-func
    if (before) new Function('helios', before)(helios);
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout: 'desktop', shortcuts: false, ...options });
    await window.__shell.ready;
    window.__shell.open(panel, tab ? { tab } : undefined);
    await window.__shell.panel(panel).updateComplete;
  }, [panel, tab ?? null, options, before]);
  await frames(page);
  return page.locator(`.helios-panel[panel-id="${panel}"]`);
}

const status = (page, key) => page.evaluate((key) => window.__ui.helios.states.status(key).state, key);

test.describe('the mark of the mapper channels', () => {
  test('the heading of the board\'s visuals has a mark over mappers.<scope>; it shows a changed channel and restores the channels', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openShell(page, { panel: 'mapping', tab: 'nodes' });
    const mark = panel.locator('helios-mapping-board helios-setting-mark');
    await expect(mark).toHaveCount(1);
    expect(await mark.evaluate((element) => element.keys)).toEqual(['mappers.node']);
    await expect(mark).toBeHidden();
    const before = await page.evaluate(() => JSON.stringify(window.__ui.helios.behavior.mappers.getSerializedChannelConfig('node', 'size')));

    await page.evaluate(() => window.__ui.helios.behavior.mappers.setChannelConfig('node', 'size', { name: 'size', type: 'constant', value: 6 }));
    await expect(mark).toHaveAttribute('data-state', /^(changed|partial)$/);
    await expect(mark).toBeVisible();
    // The keys it covers are those of the mappers of the nodes, through the alias; its state is the registry's.
    const covered = await mark.evaluate((element) => {
      const keys = element.coveredKeys();
      const changed = keys.filter((key) => window.__ui.helios.states.status(key).state === 'changed');
      return { keys: keys.length, under: keys.every((key) => key.startsWith('behaviors.mappers.node')), changed: changed.length, size: changed.includes('behaviors.mappers.node.size') };
    });
    expect(covered.under).toBe(true);
    expect(covered.size).toBe(true);
    expect(covered.changed).toBeLessThan(covered.keys);
    await expect(mark).toHaveAttribute('data-state', 'partial');
    // Named for a screen reader, and not part of the name of the list of visuals.
    await expect(mark).toHaveAttribute('aria-label', 'Visuals: changed from the defaults');
    await expect(panel.getByRole('group', { name: 'Visuals', exact: true })).toHaveCount(1);
    // The Edges tab marks the mappers of the edges, which did not change.
    await panel.getByRole('tab', { name: 'Edges', exact: true }).click();
    const edgeMark = panel.locator('helios-mapping-board helios-setting-mark');
    expect(await edgeMark.evaluate((element) => element.keys)).toEqual(['mappers.edge']);
    await expect(edgeMark).toBeHidden();
    await panel.getByRole('tab', { name: 'Nodes', exact: true }).click();

    // The item of its menu returns the channels of the nodes to their defaults through the registry.
    await mark.click();
    await page.getByRole('menu').getByRole('menuitem', { name: /^Reset \d+ settings? of Visuals to (its default|defaults)$/ }).click();
    await expect(mark).toBeHidden();
    expect(await status(page, 'mappers.node.size')).toBe('default');
    expect(await page.evaluate(() => JSON.stringify(window.__ui.helios.behavior.mappers.getSerializedChannelConfig('node', 'size')))).toBe(before);
    watch.assertClean();
  });

  test('with marks: false the mark is not drawn', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openShell(page, { panel: 'mapping', tab: 'nodes', options: { marks: false } });
    await page.evaluate(() => window.__ui.helios.behavior.mappers.setChannelConfig('node', 'size', { name: 'size', type: 'constant', value: 6 }));
    await frames(page);
    const mark = panel.locator('helios-mapping-board helios-setting-mark');
    await expect(mark).toHaveCount(1);
    await expect(mark).toBeHidden();
    expect(await mark.evaluate((element) => element.drawn)).toBe(false);
    watch.assertClean();
  });
});

test.describe('metrics.lastOutput and its mark', () => {
  test('a run writes metrics.lastOutput as 0.12 did; the group "Result" shows its mark, which restores the key', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openShell(page, { panel: 'analyze' });
    const group = panel.locator('helios-setting-group[data-group="result"]');
    // The entry is the one 0.12 registered: an object of the network's scope, null by default.
    expect(await page.evaluate(() => {
      const entry = window.__ui.helios.states.entry('metrics.lastOutput');
      return { type: entry?.type, scope: entry?.scope, default: entry?.default, inferred: entry?.inferred === true };
    })).toEqual({ type: 'object', scope: 'network', default: null, inferred: false });
    await expect(group).toBeHidden();

    await panel.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect(panel.locator('.helios-analyze-view__result figure')).toBeVisible();
    const last = await page.evaluate(() => window.__ui.helios.states.get('metrics.lastOutput'));
    expect(last.metric).toBe('degree');
    expect(last.attributes).toEqual(['degree']);
    expect(typeof last.updatedAt).toBe('number');
    expect(await page.evaluate(() => window.__ui.helios.states.status('metrics', { mode: 'scope' }).state)).not.toBe('default');
    // analysis.lastRun is still written beside it.
    expect(await page.evaluate(() => window.__ui.helios.states.get('analysis.lastRun')?.attribute)).toBe('degree');

    await expect(group).toBeVisible();
    await expect(group.getByRole('heading', { name: 'Result' })).toBeVisible();
    const mark = group.locator('helios-setting-mark');
    await expect(mark).toHaveAttribute('data-state', 'changed');
    await expect(mark).toBeVisible();
    await expect(mark).toHaveAttribute('aria-label', 'Result: changed from the defaults');

    // The item of its menu restores the key; the result stays, and so do the values in the network.
    await mark.click();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Reset 1 setting of Result to its default' }).click();
    await expect(mark).toBeHidden();
    expect(await page.evaluate(() => window.__ui.helios.states.get('metrics.lastOutput'))).toBeNull();
    await expect(panel.locator('.helios-analyze-view__result figure')).toBeVisible();
    expect(await page.evaluate(() => window.__ui.helios.network.hasNodeAttribute('degree'))).toBe(true);
    watch.assertClean();
  });

  test('a value written before the view registered the key is kept; with no result the group names its attributes', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openShell(page, {
      panel: 'analyze',
      before: `helios.states.set('metrics.lastOutput', { metric: 'degree', attributes: ['degree', 'strength'], updatedAt: 1 }, { scope: 'network', source: 'program', reason: 'metrics' });`,
    });
    expect(await page.evaluate(() => {
      const entry = window.__ui.helios.states.entry('metrics.lastOutput');
      return { scope: entry?.scope, inferred: entry?.inferred === true, value: window.__ui.helios.states.get('metrics.lastOutput')?.attributes };
    })).toEqual({ scope: 'network', inferred: false, value: ['degree', 'strength'] });
    const group = panel.locator('helios-setting-group[data-group="result"]');
    await expect(group).toBeVisible();
    await expect(group.locator('.helios-analyze-view__note')).toHaveText('Last output: degree, strength');
    await expect(group.locator('helios-setting-mark')).toBeVisible();
    // Restored: nothing to show, the group hides.
    await resetByMark(group.locator('helios-setting-mark'));
    await expect(group).toBeHidden();
    watch.assertClean();
  });

  test('with marks: false the mark of the group is not drawn', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openShell(page, {
      panel: 'analyze',
      options: { marks: false },
      before: `helios.states.set('metrics.lastOutput', { metric: 'degree', attributes: ['degree'], updatedAt: 1 }, { scope: 'network', source: 'program', reason: 'metrics' });`,
    });
    const group = panel.locator('helios-setting-group[data-group="result"]');
    await expect(group).toBeVisible();
    await expect(group.locator('helios-setting-mark')).toBeHidden();
    watch.assertClean();
  });
});
