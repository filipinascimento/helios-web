// The Categories list of the rule builder: per-category counts, "N of M selected", All and None
// (docs/ui/spec/03_controls.md, section 14, and 09_data_and_charts.md, section 9). The counting is in
// ui-data-category-counts.test.js.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

// The engine fixture's ring of 12 nodes with a Category attribute `kind`, and a rule builder over it in a scope.
async function setup(page) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async () => {
    await window.__ui.create({}, { width: 640, height: 420 });
    const { helios, AttributeType, lib } = window.__ui;
    const network = helios.network;
    network.defineNodeAttribute('kind', AttributeType.String, 1);
    ['west', 'east', 'west', 'north', 'east', 'west', 'south', 'north', 'west', 'east', 'south', 'west']
      .forEach((kind, id) => network.setNodeStringAttribute('kind', id, kind));
    network.categorizeNodeAttribute('kind');
    // The reads of the buffer of `kind`, counted.
    window.__reads = 0;
    const read = network.getNodeAttributeBuffer.bind(network);
    network.getNodeAttributeBuffer = (name, ...rest) => { if (name === 'kind') window.__reads += 1; return read(name, ...rest); };
    const scope = lib.createElement(document, lib.HeliosScope, { helios });
    scope.style.inlineSize = '320px';
    const builder = lib.createElement(document, lib.HeliosRuleBuilder, { scope: 'node', keyPrefix: 'filters.node.rule' });
    builder.id = 'builder';
    scope.append(builder);
    document.body.append(scope);
    await builder.updateComplete;
    helios.states.set('filters.node.rule.attribute', 'kind', { source: 'ui' });
    // The category of a node set by its id in the dictionary, and the followers told.
    window.__setKind = (node, label) => {
      const dictionary = network.getNodeAttributeCategoryDictionary('kind');
      const id = dictionary.entries.find((entry) => entry.label === label).id;
      network.withBufferAccess(() => { network.getNodeAttributeBuffer('kind').view[node] = id; });
      network.bumpNodeAttributeVersion('kind');
    };
  });
}

const countsOf = (page) => page.evaluate(() => {
  const list = document.querySelector('#builder .helios-check-list');
  return Object.fromEntries([...list.querySelectorAll('.helios-check-list__item')]
    .map((row) => [row.querySelector('.helios-check-list__text').textContent, row.querySelector('.helios-check-list__count').textContent]));
});

test.describe('HeliosRuleBuilder: the Categories list', () => {
  test('counts the elements of each category, follows the values, and counts nothing while the list is hidden', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    const builder = page.locator('#builder');
    const list = builder.getByRole('group', { name: 'Categories', exact: true });
    await expect(list).toBeVisible();
    await expect.poll(() => countsOf(page)).toEqual({ west: '5', east: '3', north: '2', south: '2' });
    await expect(list.locator('.helios-check-list__summary')).toHaveText('0 of 4 selected');

    // All and None write the chosen categories, and the rule follows.
    await list.getByRole('button', { name: 'All', exact: true }).click();
    await expect(list.locator('.helios-check-list__summary')).toHaveText('All 4 selected');
    expect(await page.evaluate(() => window.__ui.helios.states.get('filters.node.rule.kind.chosen'))).toEqual(['west', 'east', 'north', 'south']);
    expect(await page.evaluate(() => document.getElementById('builder').read()?.values)).toEqual(['west', 'east', 'north', 'south']);
    await list.getByRole('button', { name: 'None', exact: true }).click();
    await expect(list.locator('.helios-check-list__summary')).toHaveText('0 of 4 selected');
    expect(await page.evaluate(() => document.getElementById('builder').read())).toBeNull();

    // A value that changes: the counts follow, on the same rows.
    const rows = await list.locator('.helios-check-list__item').evaluateAll((items) => { window.__rows = items; return items.length; });
    expect(rows).toBe(4);
    await page.evaluate(() => window.__setKind(0, 'south'));
    await expect.poll(() => countsOf(page)).toEqual({ west: '4', east: '3', north: '2', south: '3' });
    expect(await list.locator('.helios-check-list__item').evaluateAll((items) => items.every((item, index) => item === window.__rows[index]))).toBe(true);

    // The list is hidden (entry by text): a change of the values reads nothing until the list is shown again.
    await page.evaluate(() => window.__ui.helios.states.set('filters.node.rule.kind.entry', 'text', { source: 'ui' }));
    await expect(list).toBeHidden();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const before = await page.evaluate(() => window.__reads);
    await page.evaluate(() => window.__setKind(1, 'west'));
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
    // The one read is the test's own write.
    expect(await page.evaluate(() => window.__reads)).toBe(before + 1);
    await page.evaluate(() => window.__ui.helios.states.set('filters.node.rule.kind.entry', 'list', { source: 'ui' }));
    await expect(list).toBeVisible();
    await expect.poll(() => countsOf(page)).toEqual({ west: '5', east: '2', north: '2', south: '3' });
    watch.assertClean();
  });

  test('another network: the counts are those of its categories', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    const list = page.locator('#builder').getByRole('group', { name: 'Categories', exact: true });
    await expect.poll(() => countsOf(page)).toEqual({ west: '5', east: '3', north: '2', south: '2' });
    await page.evaluate(async () => {
      const { helios, AttributeType } = window.__ui;
      const Network = helios.network.constructor;
      const network = await Network.create();
      network.addNodes(3);
      network.addEdges([[0, 1], [1, 2]]);
      network.defineNodeAttribute('kind', AttributeType.String, 1);
      ['up', 'down', 'up'].forEach((kind, id) => network.setNodeStringAttribute('kind', id, kind));
      network.categorizeNodeAttribute('kind');
      await helios.replaceNetwork(network);
    });
    await expect.poll(() => countsOf(page)).toEqual({ up: '2', down: '1' });
    await expect(list.locator('.helios-check-list__summary')).toHaveText('0 of 2 selected');
    watch.assertClean();
  });
});
