// HeliosAssignmentTable with many categories: docs/ui/spec/10_editors.md, section 7. The category rows are
// windowed (only the rows in view and a small overscan exist), the field "Find a category" filters them in place,
// a value survives scrolling out and back, and Tab crosses the window.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const CHOICES = [{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }, { value: 'arrow', label: 'Arrow' }, { value: 'dashed-arrow', label: 'Dashed arrow' }];

// A table of `count` categories "Kind 000"…, each listed (the cap is above the count), in a 320 pixel holder.
async function mountTable(page, count) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async ({ count, choices }) => {
    const { lib } = window.__ui;
    const holder = document.createElement('div');
    holder.style.inlineSize = '320px';
    const scope = lib.createElement(document, lib.HeliosScope, {});
    const entries = Array.from({ length: count }, (_, id) => ({ id, label: `Kind ${String(id).padStart(4, '0')}`, count: 1 }));
    const table = lib.createElement(document, lib.HeliosAssignmentTable, { kind: 'choice', choices, entries, cap: count, order: 'natural' });
    table.id = 'table';
    window.__changes = [];
    table.addEventListener('helios-change', (event) => window.__changes.push(JSON.parse(JSON.stringify(event.detail))));
    scope.append(table);
    holder.append(scope);
    document.body.append(holder);
    await table.updateComplete;
  }, { count, choices: CHOICES });
  await frames(page);
  return page.locator('#table');
}

const rowCount = (page) => page.evaluate(() => document.querySelectorAll('#table .helios-assignment-table__item').length);
const scrollList = (page, to) => page.evaluate(async (to) => {
  const list = document.getElementById('table').listElement;
  list.scrollTop = to === 'end' ? list.scrollHeight : to;
  for (let index = 0; index < 3; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, to);
const valueOf = (locator) => locator.evaluate((input) => input.closest('.helios-select').value);

test.describe('HeliosAssignmentTable: many categories', () => {
  for (const count of [200, 2000]) {
    test(`with ${count} categories only the rows in view and the overscan exist, and the scroll height is that of all rows`, async ({ page }) => {
      const watch = watchPage(page);
      const table = await mountTable(page, count);
      const list = table.getByRole('group', { name: 'Category assignments' });
      const drawn = await rowCount(page);
      expect(drawn).toBeGreaterThan(0);
      expect(drawn).toBeLessThan(25);
      expect(await table.getByRole('combobox').count()).toBe(drawn);
      const sizes = await list.evaluate((element) => ({
        scroll: element.scrollHeight,
        row: element.querySelector('.helios-assignment-table__item').offsetHeight,
        client: element.clientHeight,
      }));
      expect(sizes.client).toBeLessThanOrEqual(164);
      expect(Math.abs(sizes.scroll - count * sizes.row)).toBeLessThanOrEqual(2);
      // At the end: the last category is drawn, and still no more rows than before.
      await scrollList(page, 'end');
      const last = `Kind ${String(count - 1).padStart(4, '0')}`;
      await expect(table.getByRole('combobox', { name: last, exact: true })).toBeVisible();
      expect(await rowCount(page)).toBeLessThan(25);
      expect(await table.evaluate((element) => element.listedIds.length)).toBe(count);
      watch.assertClean();
    });
  }

  test('"Find a category" filters the rows by their label, in place', async ({ page }) => {
    const watch = watchPage(page);
    const table = await mountTable(page, 200);
    const search = table.getByRole('searchbox', { name: 'Find a category' });
    await expect(search).toBeVisible();
    await search.fill('Kind 019');
    await expect.poll(() => table.evaluate((element) => element.drawnIds)).toEqual([190, 191, 192, 193, 194, 195, 196, 197, 198, 199]);
    await expect(table.getByRole('combobox')).toHaveCount(10);
    await search.fill('no such kind');
    await expect(table.getByRole('combobox')).toHaveCount(0);
    await expect(table.getByText('No matching categories')).toBeVisible();
    await search.fill('');
    await expect(table.getByText('No matching categories')).toBeHidden();
    await expect.poll(() => table.evaluate((element) => element.drawnIds[0])).toBe(0);
    // A short list has no search.
    const small = await page.evaluate(async () => {
      const element = document.getElementById('table');
      element.entries = element.entries.slice(0, 5);
      element.cap = 5;
      await element.updateComplete;
      return element.searchElement.hidden;
    });
    expect(small).toBe(true);
    watch.assertClean();
  });

  test('an edit survives scrolling out of the window and back, and one made in a search survives the search', async ({ page }) => {
    const watch = watchPage(page);
    const table = await mountTable(page, 200);
    const first = table.getByRole('combobox', { name: 'Kind 0001', exact: true });
    await first.selectOption({ label: 'Dashed arrow' });
    await expect.poll(() => page.evaluate(() => window.__changes.at(-1)?.values?.['1'])).toBe('dashed-arrow');
    await scrollList(page, 'end');
    await expect(table.getByRole('combobox', { name: 'Kind 0001', exact: true })).toHaveCount(0);
    await scrollList(page, 0);
    await expect.poll(() => valueOf(table.getByRole('combobox', { name: 'Kind 0001', exact: true }))).toBe('dashed-arrow');
    // In a search, then with another search, then back.
    const search = table.getByRole('searchbox', { name: 'Find a category' });
    await search.fill('Kind 0150');
    await table.getByRole('combobox', { name: 'Kind 0150', exact: true }).selectOption({ label: 'Arrow' });
    await search.fill('Kind 0002');
    await expect(table.getByRole('combobox', { name: 'Kind 0002', exact: true })).toBeVisible();
    await search.fill('Kind 0150');
    await expect.poll(() => valueOf(table.getByRole('combobox', { name: 'Kind 0150', exact: true }))).toBe('arrow');
    const values = await page.evaluate(() => window.__changes.at(-1).values);
    expect(Object.keys(values)).toHaveLength(200);
    expect([values['1'], values['150']]).toEqual(['dashed-arrow', 'arrow']);
    watch.assertClean();
  });

  test('Tab moves from row to row across the window, and Shift+Tab back', async ({ page }) => {
    const watch = watchPage(page);
    const table = await mountTable(page, 200);
    await table.getByRole('combobox', { name: 'Kind 0000', exact: true }).focus();
    const focused = () => page.evaluate(() => document.activeElement?.closest('helios-setting-row')?.labelText ?? null);
    for (let index = 1; index <= 40; index += 1) {
      await page.keyboard.press('Tab');
      await expect.poll(focused).toBe(`Kind ${String(index).padStart(4, '0')}`);
    }
    expect(await rowCount(page)).toBeLessThan(25);
    for (let index = 39; index >= 20; index -= 1) {
      await page.keyboard.press('Shift+Tab');
      await expect.poll(focused).toBe(`Kind ${String(index).padStart(4, '0')}`);
    }
    expect(await rowCount(page)).toBeLessThan(25);
    watch.assertClean();
  });
});
