// The Categories list of the rule builder: per-category counts, "N of M selected", All and None
// (docs/ui/spec/03_controls.md, section 14, and 09_data_and_charts.md, section 9). The counting is in
// ui-data-category-counts.test.js.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const FIELDS = ['Physics', 'Biology', 'Chemistry', 'Mathematics', 'Economics'];

test.describe('HeliosCheckList: counts and summary', () => {
  test('each row ends with its count; a change of the counts patches only the rows whose count changed', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, ({ el, lib }) => el(lib.HeliosCheckList, {
      label: 'Categories', options: ['Physics', 'Biology', 'Chemistry', 'Mathematics', 'Economics'], value: ['Physics'], counts: [1204, 873, 412, 96, 3],
    }), { width: 240 });
    const list = page.getByRole('group', { name: 'Categories', exact: true });
    const counts = list.locator('.helios-check-list__count');
    await expect(counts).toHaveText(['1,204', '873', '412', '96', '3']);
    // The number is not read twice: the box is described by it.
    await expect(counts.first()).toHaveAttribute('aria-hidden', 'true');
    await expect(list.getByRole('checkbox', { name: 'Biology', exact: true })).toHaveAttribute('aria-description', '873 elements');
    await expect(list.getByRole('checkbox', { name: 'Economics', exact: true })).toHaveAttribute('aria-description', '3 elements');
    // At the end of its row, after the text.
    const ends = await page.evaluate(() => {
      const row = window.__ui.element.querySelector('.helios-check-list__item');
      const box = row.getBoundingClientRect();
      const count = row.querySelector('.helios-check-list__count').getBoundingClientRect();
      const text = row.querySelector('.helios-check-list__text').getBoundingClientRect();
      return { gap: box.right - count.right, after: count.left >= text.right };
    });
    expect(ends.gap).toBeLessThan(6);
    expect(ends.after).toBe(true);

    // Only the rows whose count changed are written; the rows and the count elements are the same.
    const patched = await page.evaluate(async () => {
      const list = window.__ui.element;
      const before = [...list.querySelectorAll('.helios-check-list__count')];
      const rows = [...list.querySelectorAll('.helios-check-list__item')];
      const written = [];
      const observer = new MutationObserver((records) => {
        for (const record of records) written.push(before.indexOf(record.target.nodeType === 1 ? record.target : record.target.parentElement));
      });
      for (const count of before) observer.observe(count, { childList: true, characterData: true, subtree: true });
      list.counts = [1204, 900, 412, 96, 1];
      await list.updateComplete;
      observer.disconnect();
      const after = [...list.querySelectorAll('.helios-check-list__count')];
      return {
        written: [...new Set(written)].sort(),
        same: after.every((count, index) => count === before[index]) && [...list.querySelectorAll('.helios-check-list__item')].every((row, index) => row === rows[index]),
        text: after.map((count) => count.textContent),
      };
    });
    expect(patched).toEqual({ written: [1, 4], same: true, text: ['1,204', '900', '412', '96', '1'] });
    await expect(list.getByRole('checkbox', { name: 'Economics', exact: true })).toHaveAttribute('aria-description', '1 element');

    // A count that is not a number shows nothing; `null` shows no counts.
    await page.evaluate(async () => { window.__ui.element.counts = [5, null, Number.NaN]; await window.__ui.element.updateComplete; });
    await expect(counts).toHaveText(['5', '', '', '', '']);
    await expect(counts.nth(1)).toBeHidden();
    await expect(list.getByRole('checkbox', { name: 'Biology', exact: true })).not.toHaveAttribute('aria-description', /./);
    await page.evaluate(async () => { window.__ui.element.counts = null; await window.__ui.element.updateComplete; });
    await expect(list.locator('.helios-check-list__count:visible')).toHaveCount(0);
    watch.assertClean();
  });

  test('the summary says how many are selected; All and None check and clear within min and max', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, ({ el, lib }) => {
      const list = el(lib.HeliosCheckList, {
        label: 'Categories', options: ['Physics', 'Biology', 'Chemistry', 'Mathematics', 'Economics'], value: ['Physics', 'Chemistry'], summary: true,
      });
      window.__changes = [];
      // The list's own change, not the one of a box inside.
      list.addEventListener('change', (event) => { if (event.target === list) window.__changes.push(event.detail.value); });
      return list;
    }, { width: 260 });
    const list = page.getByRole('group', { name: 'Categories', exact: true });
    const summary = list.locator('.helios-check-list__summary');
    const all = list.getByRole('button', { name: 'All', exact: true });
    const none = list.getByRole('button', { name: 'None', exact: true });
    await expect(summary).toHaveText('2 of 5 selected');
    // The count changes away from the box that has focus: it is a polite live region.
    await expect(list.getByRole('status')).toHaveText('2 of 5 selected');
    await all.click();
    await expect(summary).toHaveText('All 5 selected');
    await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(5);
    await none.click();
    await expect(summary).toHaveText('0 of 5 selected');
    await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);
    await list.getByRole('checkbox', { name: 'Biology', exact: true }).click();
    await expect(summary).toHaveText('1 of 5 selected');
    expect(await page.evaluate(() => window.__changes)).toEqual([FIELDS, [], ['Biology']]);

    // The limits hold: All checks the first `max`, None leaves the first `min`; a disabled option keeps its state.
    await page.evaluate(async () => {
      const element = window.__ui.element;
      element.options = [
        { value: 'Physics', label: 'Physics' }, { value: 'Biology', label: 'Biology', disabled: true },
        { value: 'Chemistry', label: 'Chemistry' }, { value: 'Mathematics', label: 'Mathematics' }, { value: 'Economics', label: 'Economics' },
      ];
      element.value = ['Biology'];
      element.min = 2;
      element.max = 3;
      await element.updateComplete;
    });
    await all.click();
    expect(await page.evaluate(() => window.__ui.element.value)).toEqual(['Physics', 'Biology', 'Chemistry']);
    await expect(summary).toHaveText('3 of 5 selected');
    await none.click();
    expect(await page.evaluate(() => window.__ui.element.value)).toEqual(['Physics', 'Biology']);

    // Disabled: the buttons are too. Without options: "No choices".
    await page.evaluate(async () => { window.__ui.element.disabled = true; await window.__ui.element.updateComplete; });
    await expect(all).toHaveAttribute('aria-disabled', 'true');
    await expect(none).toHaveAttribute('aria-disabled', 'true');
    await page.evaluate(async () => {
      const element = window.__ui.element;
      Object.assign(element, { disabled: false, min: 0, max: undefined, options: [], value: [] });
      await element.updateComplete;
    });
    await expect(summary).toHaveText('No choices');

    // Without `summary` the line is not in the list: every child is a row of choices.
    const children = await page.evaluate(async () => {
      const element = window.__ui.element;
      element.options = ['Physics', 'Biology'];
      element.summary = false;
      await element.updateComplete;
      return [...element.children].map((child) => child.className);
    });
    expect(children).toEqual(['helios-check-list__item', 'helios-check-list__item']);
    watch.assertClean();
  });
});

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
