// The data table: docs/ui/spec/09_data_and_charts.md, sections 3 and 4.
// A port of heliosweb-dev/tests/data-table.mjs, with a meter of what is asked of the network: how many ids (whether
// each is an element) and how many values. The network of the fixture has a node and an edge removed, so the table
// goes through its ids once to know where its rows are, and asks about one block of ids and the rows for a draw.
import { test, expect } from '@playwright/test';
import { classicScrollbars, watchPage } from './ui-helpers.js';

const settle = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

async function open(page, { nodes = 1000001, scope = 'node' } = {}) {
  await page.goto(`/tests/fixtures/ui-data-table.html?nodes=${nodes}&scope=${scope}`);
  await classicScrollbars(page);
  await page.waitForFunction(() => window.__ui?.ready === true, null, { timeout: 90000 });
  // The ids of the fixture's network have gaps: the table goes through them once, in slices, before it has rows.
  await page.waitForFunction(() => window.__ui.table.activeSource?.searching !== true);
  await settle(page);
}

const rows = (page) => page.locator('.helios-data-table__row');
const region = (page) => page.getByRole('region');
const range = (page) => page.locator('.helios-data-table__range');
const meter = (page) => page.evaluate(() => ({ ...window.__ui.meter }));
// How many ids one entry of the source's places covers (`TABLE_ORDER_BLOCK`): a draw asks about the ids of the block,
// or of the two blocks, its rows are in.
const BLOCK = 64;
const resetMeter = (page) => page.evaluate(() => { window.__ui.meter.ids = 0; window.__ui.meter.values = 0; });

// The head stays at the top edge of the viewport during a jump of the scrollbar, before and after the next draw.
async function jumpAndCheckHead(page, fraction) {
  const check = (viewport, fraction) => {
    if (fraction !== null) viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) * fraction;
    const top = viewport.getBoundingClientRect().top + viewport.clientTop;
    return Array.from(viewport.querySelectorAll('.helios-data-table__heading')).every((heading) => Math.abs(heading.getBoundingClientRect().top - top) < 1);
  };
  expect(await region(page).evaluate(check, fraction), `the head moved during a jump to ${fraction}`).toBe(true);
  await settle(page);
  expect(await region(page).evaluate(check, null), `the head moved after the draw at ${fraction}`).toBe(true);
}

async function checkTools(page) {
  const [search, toggle] = await Promise.all([page.getByRole('searchbox').boundingBox(), page.getByLabel('Selected rows').boundingBox()]);
  expect(search.width).toBeGreaterThan(70);
  expect(search.width).toBeLessThanOrEqual(320);
  expect(search.x + search.width).toBeLessThanOrEqual(toggle.x);
  expect(Math.abs(search.y + search.height / 2 - toggle.y - toggle.height / 2)).toBeLessThan(2);
}

test.describe('data table', () => {
  test.describe.configure({ timeout: 120000 });

  test('data-table-01 to -05, data-source-02: a million nodes, few rows, bounded reads, a head that stays', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 720 });
    await open(page);

    await checkTools(page);                                                         // data-table-04
    await expect(range(page)).toHaveText(/^1 to \d+ of 1000000$/);                  // data-table-01
    expect(await rows(page).count()).toBeLessThan(30);
    const first = await meter(page);                                                // data-source-02
    // One pass over the ids, which says where the rows are (a node was removed), then the rows that are drawn.
    expect(first.ids).toBeGreaterThanOrEqual(1000001);
    expect(first.ids).toBeLessThanOrEqual(1000001 + 2 * BLOCK);
    expect(first.values).toBeLessThan(40);
    await expect(region(page)).toHaveAccessibleName('Scrollable node rows');
    expect(await page.locator('.helios-data-table__grid').getAttribute('aria-rowcount')).toBe('1000001');

    // Ten rows down: only the rows that entered are read.
    await page.evaluate(() => { window.__initialRows = new Set(document.querySelectorAll('.helios-data-table__row')); });
    await resetMeter(page);
    await region(page).evaluate((viewport) => { viewport.scrollTop = 280; });
    await settle(page);
    await expect(range(page)).toHaveText(/^11 to /);                                // data-table-03
    // Scrolling changes the range text, which is not read out: only a new number of rows is.
    await expect(range(page)).toHaveAttribute('aria-live', 'off');
    const moved = await meter(page);
    expect(moved.values).toBeGreaterThan(0);
    expect(moved.values).toBeLessThan(15);
    expect(moved.ids).toBeGreaterThanOrEqual(moved.values);
    expect(moved.ids).toBeLessThanOrEqual(2 * BLOCK);

    // To the end: the last row, its id is in the network, and rows were reused.
    await resetMeter(page);
    await jumpAndCheckHead(page, 1);                                                // data-table-02
    await expect(range(page)).toHaveText(/ to 1000000 of 1000000$/);
    const jumped = await meter(page);
    expect(jumped.values).toBeLessThan(30);
    expect(jumped.ids).toBeGreaterThanOrEqual(jumped.values);
    expect(jumped.ids).toBeLessThanOrEqual(2 * BLOCK);
    expect(await page.evaluate(() => [...document.querySelectorAll('.helios-data-table__row')].some((row) => window.__initialRows.has(row)))).toBe(true);
    const last = await rows(page).last().getAttribute('data-id');
    expect(last).toBe('1000000');
    expect(await page.evaluate((id) => window.__ui.network.hasNodeIndex(Number(id)), last)).toBe(true);
    for (const fraction of [0.4, 0.9, 0.1, 0]) await jumpAndCheckHead(page, fraction);
    await expect(range(page)).toHaveText(/^1 to /);

    // The heading of an attribute is a button that names it.
    await page.getByRole('button', { name: 'Name', exact: true }).click();          // data-table-05
    expect(await page.evaluate(() => window.__ui.events.filter((event) => event.type === 'helios-column-activate').map((event) => event.detail.attribute))).toEqual(['Name']);
    watch.assertClean();
  });

  test('data-table-06, -07, data-source-03: search, selection and the selected rows of a million nodes', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 720 });
    await open(page);
    await expect(page.getByRole('searchbox')).toHaveAttribute('placeholder', 'Find by ID or Name');

    await page.getByRole('searchbox').fill('orchid');
    await expect(range(page)).toHaveText('1 to 2 of 2', { timeout: 30000 });
    // A search changes the number of rows: the range is read out.
    await expect(range(page)).toHaveAttribute('aria-live', 'polite');
    expect((await rows(page).allTextContents()).map((text) => text.replace('Orchid', '')).sort()).toEqual(['1000000', '3']);
    expect(await page.evaluate(() => window.__ui.events.filter((event) => event.type === 'helios-query-change').at(-1).detail)).toEqual({ text: 'orchid', selectedOnly: false });

    await rows(page).first().click();
    await rows(page).last().click({ modifiers: ['Shift'] });
    await expect(page.locator('.helios-data-table__row[aria-selected="true"]')).toHaveCount(2);
    expect(await page.evaluate(() => [...window.__ui.helios.behavior.selection.state.selectedNodes].sort((a, b) => a - b))).toEqual([3, 1000000]);

    await rows(page).last().dblclick();
    expect(await page.evaluate(() => window.__ui.events.filter((event) => event.type === 'helios-row-activate').map((event) => event.detail.id))).toEqual([1000000]);

    // An exact id finds its row.
    await page.getByRole('searchbox').fill('77');
    await expect(range(page)).toHaveText('1 to 1 of 1', { timeout: 30000 });
    expect(await rows(page).first().getAttribute('data-id')).toBe('77');

    // Only the selected rows; a selected node that leaves the network leaves the table.
    await page.getByLabel('Selected rows').check();
    await page.getByRole('searchbox').fill('');
    await expect(rows(page)).toHaveCount(1, { timeout: 30000 });
    const id = await rows(page).first().getAttribute('data-id');
    await page.evaluate((id) => {
      window.__ui.network.removeNodes([Number(id)]);
      window.__ui.helios.behavior.selection.selectNodes([Number(id)], { mode: 'remove' });
    }, id);
    await expect(range(page)).toHaveText('No rows', { timeout: 30000 });
    await expect(rows(page)).toHaveCount(0);
    watch.assertClean();
  });

  test('data-table-11: the keyboard moves through the rows and brings them into view', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 720 });
    await open(page, { nodes: 400 });
    const active = () => page.evaluate(() => {
      const element = document.activeElement;
      const row = element?.closest?.('.helios-data-table__row');
      const viewport = document.querySelector('.helios-data-table__viewport').getBoundingClientRect();
      const head = document.querySelector('.helios-data-table__heading').getBoundingClientRect();
      const box = row?.getBoundingClientRect();
      return row ? { id: row.dataset.id, inView: box.top >= head.bottom - 1 && box.bottom <= viewport.bottom + 1, bottomGap: Math.round(viewport.bottom - box.bottom) } : null;
    });
    await region(page).focus();
    await page.keyboard.press('ArrowDown');
    expect((await active()).id).toBe('0');
    await page.keyboard.press('ArrowDown');
    expect((await active()).id).toBe('1');

    // Down past the last row in view: the row comes to stand at the end of the viewport.
    const visible = await page.evaluate(() => {
      const viewport = document.querySelector('.helios-data-table__viewport').getBoundingClientRect();
      return [...document.querySelectorAll('.helios-data-table__row')].filter((row) => row.getBoundingClientRect().bottom <= viewport.bottom + 1).length;
    });
    for (let step = 0; step < visible + 2; step += 1) await page.keyboard.press('ArrowDown');
    const moved = await active();
    expect(Number(moved.id)).toBeGreaterThan(visible);
    expect(moved.inView).toBe(true);
    expect(moved.bottomGap).toBeLessThan(28);
    expect(await region(page).evaluate((viewport) => viewport.scrollTop)).toBeGreaterThan(0);

    // Space selects the row, Shift and Space adds, Enter activates it.
    await page.keyboard.press('Space');
    await expect(page.locator('.helios-data-table__row[aria-selected="true"]')).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Shift+Space');
    await expect(page.locator('.helios-data-table__row[aria-selected="true"]')).toHaveCount(2);
    await page.keyboard.press('Enter');
    const activated = await page.evaluate(() => window.__ui.events.filter((event) => event.type === 'helios-row-activate').map((event) => event.detail.id));
    expect(activated).toHaveLength(1);

    await page.keyboard.press('End');
    await expect(range(page)).toHaveText(/ to 399 of 399$/);
    expect((await active()).id).toBe('399');
    await page.keyboard.press('Home');
    await expect(range(page)).toHaveText(/^1 to /);
    expect((await active()).id).toBe('0');
    await page.keyboard.press('PageDown');
    expect(Number((await active()).id)).toBeGreaterThan(3);

    // On a column heading Enter presses the heading: it does not activate the row that was current.
    const heading = page.locator('.helios-data-table__column').last();
    await heading.focus();
    await page.keyboard.press('Enter');
    const heard = await page.evaluate(() => window.__ui.events.filter((event) => ['helios-row-activate', 'helios-column-activate'].includes(event.type)).map((event) => event.type));
    expect(heard).toEqual(['helios-row-activate', 'helios-column-activate']);
    await region(page).focus();

    // Ctrl or Cmd with F goes to the search field.
    await page.keyboard.press('Control+f');
    await expect(page.getByRole('searchbox')).toBeFocused();
    watch.assertClean();
  });
});
