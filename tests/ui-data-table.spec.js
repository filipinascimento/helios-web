// The data table: docs/ui/spec/09_data_and_charts.md, sections 3 and 4.
// A port of heliosweb-dev/tests/data-table.mjs, with a meter of what is asked of the network: how many ids (whether
// each is an element) and how many values. The network of the fixture has a node and an edge removed, so the table
// goes through its ids once to know where its rows are, and asks about one block of ids and the rows for a draw.
import { test, expect } from '@playwright/test';
import { classicScrollbars, mountCustom, openGallery, readBoundaries, watchPage } from './ui-helpers.js';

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

  test('data-table-08, -09: the edge table, and a phone', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 720 });
    await open(page, { scope: 'edge' });
    await expect(region(page)).toHaveAccessibleName('Scrollable edge rows');
    expect(await page.locator('.helios-data-table__heading').allTextContents()).toEqual(['ID', 'From', 'To']);
    expect(await rows(page).first().locator('.helios-data-table__cell').allTextContents()).toEqual(['0', '0', '1']);
    for (const fraction of [0.6, 1, 0.5]) await jumpAndCheckHead(page, fraction);
    expect(await rows(page).count()).toBeLessThan(30);

    // Edge 21 was removed: its id finds nothing.
    await page.getByRole('searchbox').fill('21');
    await expect(range(page)).toHaveText('No rows');
    await page.getByRole('searchbox').fill('22');
    await expect(range(page)).toHaveText('1 to 1 of 1');
    expect(await rows(page).first().locator('.helios-data-table__cell').allTextContents()).toEqual(['22', '22', '23']);
    await page.getByRole('searchbox').fill('');
    // A million edges, less edge 21 and the two edges of node 14.
    await expect(range(page)).toHaveText(/^1 to \d+ of 999997$/);

    const before = await rows(page).count();
    await page.setViewportSize({ width: 390, height: 640 });
    await settle(page);
    expect(await rows(page).count()).toBeLessThan(before);
    await checkTools(page);

    // The same table shows the other scope.
    await page.evaluate(() => { window.__ui.table.scope = 'node'; });
    await expect(range(page)).toHaveText(/^1 to \d+ of 1000000$/);
    expect(await page.locator('.helios-data-table__heading').allTextContents()).toEqual(['ID', 'Name']);
    watch.assertClean();
  });

  test('data-table-10: a selection made elsewhere marks its row and keeps every row', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, { nodes: 400 });
    const result = await page.evaluate(async () => {
      const ui = window.__ui;
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const before = [...document.querySelectorAll('.helios-data-table__row')];
      const cells = before.map((row) => row.textContent);
      ui.meter.ids = 0;
      ui.meter.values = 0;
      ui.helios.behavior.selection.selectNodes([5], { mode: 'replace' });
      await frame();
      const after = [...document.querySelectorAll('.helios-data-table__row')];
      return {
        same: before.length === after.length && before.every((row, index) => row === after[index]),
        text: after.every((row, index) => row.textContent === cells[index]),
        selected: after.filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.dataset.id),
        read: { ...ui.meter },
      };
    });
    expect(result.same).toBe(true);
    expect(result.text).toBe(true);
    expect(result.selected).toEqual(['5']);
    // A changed selection reads nothing from the network.
    expect(result.read).toEqual({ ids: 0, values: 0 });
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

  test('data-table-12: a table over rows of the host, with no Helios instance', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, ({ lib, el }) => {
      const papers = Array.from({ length: 5000 }, (_, index) => ({ id: `p${index}`, title: `Paper ${index}` }));
      const table = el(lib.HeliosDataTable, {
        source: {
          columns: [{ id: 'id', label: 'ID', width: 70, kind: 'id' }, { id: 'title', label: 'Title' }],
          count: papers.length,
          read: (ordinals, write) => ordinals.forEach((index) => write(index, papers[index].id, [papers[index].title])),
          subscribe: () => () => {},
        },
      });
      return table;
    }, { width: 420 });
    await settle(page);
    await expect(range(page)).toHaveText(/^1 to \d+ of 5000$/);
    expect(await rows(page).count()).toBeLessThan(30);
    expect(await rows(page).first().locator('.helios-data-table__cell').allTextContents()).toEqual(['p0', 'Paper 0']);
    // A source that cannot search or select has no tools, and its rows are not marked.
    await expect(page.locator('.helios-data-table__tools')).toBeHidden();
    expect(await rows(page).first().getAttribute('aria-selected')).toBeNull();
    await region(page).evaluate((viewport) => { viewport.scrollTop = viewport.scrollHeight; });
    await settle(page);
    await expect(range(page)).toHaveText(/ to 5000 of 5000$/);
    expect(await rows(page).last().getAttribute('data-id')).toBe('p4999');
    watch.assertClean();
  });

  test('data-table-14: a table whose rows can be selected is a grid whose rows take the focus and say that they are selected; without selection it is a table', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 720 });
    // What the parts are: the role of the table and of its parts, and whether a row can take the focus.
    const parts = () => page.evaluate(() => {
      const of = (selector, name) => [...new Set([...document.querySelectorAll(selector)].map((element) => element.getAttribute(name)))];
      const grid = document.querySelector('.helios-data-table__grid');
      return {
        table: [grid.getAttribute('role'), grid.getAttribute('aria-multiselectable')],
        head: of('.helios-data-table__grid thead tr', 'role'),
        headings: of('.helios-data-table__heading', 'role'),
        rows: of('.helios-data-table__row', 'role'),
        cells: of('.helios-data-table__cell', 'role'),
        focusable: of('.helios-data-table__row', 'tabindex'),
        marked: of('.helios-data-table__row', 'aria-selected'),
      };
    });
    const focused = () => page.evaluate(() => {
      const element = document.activeElement;
      return [element.localName, element.getAttribute('role'), element.closest('.helios-data-table__row')?.dataset.id ?? null, element.getAttribute('aria-selected')];
    });
    await open(page, { nodes: 400 });
    expect(await parts()).toEqual({ table: ['grid', 'true'], head: ['row'], headings: ['columnheader'], rows: ['row'], cells: ['gridcell'], focusable: ['-1'], marked: ['false'] });
    // The arrow keys move the focus by rows: the row is the element that has it, and its own line says its state.
    await region(page).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toEqual(['tr', 'row', '1', 'false']);
    expect(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'the focus ring is the row\'s').toBe('solid');
    // The selected state is drawn with the next frame.
    await page.keyboard.press('Space');
    await expect.poll(focused).toEqual(['tr', 'row', '1', 'true']);
    await expect(page.getByRole('row', { selected: true })).toHaveCount(1);
    await expect(page.getByRole('row', { selected: true })).toBeFocused();
    await expect(page.getByRole('grid')).toHaveCount(1);
    await expect(page.getByRole('columnheader')).toHaveCount(2);
    expect(await rows(page).nth(3).getByRole('gridcell').count()).toBe(2);
    // A press anywhere in a row gives the focus to the row, on a cell and on the button of the id.
    await rows(page).nth(4).locator('.helios-data-table__cell').last().click();
    await expect.poll(focused).toEqual(['tr', 'row', '4', 'true']);
    await rows(page).nth(6).locator('.helios-data-table__id').click();
    await expect.poll(focused).toEqual(['tr', 'row', '6', 'true']);
    await page.keyboard.press('ArrowUp');
    expect(await focused()).toEqual(['tr', 'row', '5', 'false']);
    // The columns are made again (`refresh()`, a change of the attributes): the rows are new elements, and the
    // focus is on the row that stands where the focused one stood, so the keys go on.
    const again = await page.evaluate(() => {
      const table = document.querySelector('helios-data-table');
      const row = document.activeElement;
      window.__activated = [];
      table.addEventListener('helios-row-activate', (event) => window.__activated.push(event.detail.id));
      table.refresh();
      return [row.isConnected, document.activeElement === row];
    });
    expect(again).toEqual([false, false]);
    expect(await focused()).toEqual(['tr', 'row', '5', 'false']);
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__activated)).toEqual([5]);
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toEqual(['tr', 'row', '6', 'true']);
    await page.keyboard.press('ArrowUp');
    // A focused row that scrolls out of view leaves the focus in the table.
    await region(page).evaluate((viewport) => { viewport.scrollTop = viewport.scrollHeight; });
    await settle(page);
    await expect(region(page)).toBeFocused();
    watch.assertClean();

    // A source without selection: a table, no role of a grid on any part, and the focus on the button of a row's id.
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosDataTable, {
      source: {
        columns: [{ id: 'id', label: 'ID', width: 70, kind: 'id' }, { id: 'title', label: 'Title' }],
        count: 40,
        read: (ordinals, write) => ordinals.forEach((index) => write(index, `p${index}`, [`Paper ${index}`])),
        subscribe: () => () => {},
      },
    }), { width: 420 });
    await settle(page);
    expect(await parts()).toEqual({ table: [null, null], head: [null], headings: [null], rows: [null], cells: [null], focusable: [null], marked: [null] });
    await expect(page.getByRole('table')).toHaveCount(1);
    await expect(page.getByRole('grid')).toHaveCount(0);
    await region(page).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toEqual(['button', null, 'p1', null]);
    await page.evaluate(() => document.querySelector('helios-data-table').refresh());
    expect(await focused(), 'the columns made again: the focus is on the button of the same row').toEqual(['button', null, 'p1', null]);
    // Space selects nothing where nothing can be selected.
    await page.keyboard.press('Space');
    expect((await parts()).marked).toEqual([null]);
  });

  test('data-table-13, data-source-04: a search of a million rows works in short turns and ends with the table', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    // The time each turn of the page takes while the search runs.
    const scan = await page.evaluate(async () => {
      const ui = window.__ui;
      const turns = [];
      const real = window.setTimeout;
      window.setTimeout = (handler, delay, ...rest) => real(() => {
        const start = performance.now();
        handler(...rest);
        turns.push(performance.now() - start);
      }, delay);
      const search = ui.table.searchElement;
      ui.table.query = 'no such name';
      await ui.table.updateComplete;
      const began = performance.now();
      while (ui.table.activeSource.searching && performance.now() - began < 60000) await new Promise((resolve) => real(resolve, 20));
      window.setTimeout = real;
      turns.sort((a, b) => a - b);
      return {
        searching: ui.table.activeSource.searching,
        turns: turns.length,
        median: turns[Math.floor(turns.length / 2)],
        high: turns[Math.floor(turns.length * 0.95)],
        longest: turns.at(-1),
        field: Boolean(search),
      };
    });
    expect(scan.searching).toBe(false);
    expect(scan.turns).toBeGreaterThan(10);
    // A turn works for 7 milliseconds and then gives way: none becomes a long task.
    expect(scan.median).toBeLessThan(12);
    expect(scan.high).toBeLessThan(25);
    expect(scan.longest).toBeLessThan(50);
    await expect(range(page)).toHaveText('No rows');

    // The table leaves during the next search: the search ends, and nothing stays on the network.
    const left = await page.evaluate(async () => {
      const ui = window.__ui;
      const during = { ...ui.listeners };
      ui.table.query = 'another name';
      await ui.table.updateComplete;
      await new Promise((resolve) => setTimeout(resolve, 30));
      const searching = ui.table.activeSource.searching;
      const source = ui.table.activeSource;
      ui.table.remove();
      const at = { ...ui.meter };
      await new Promise((resolve) => setTimeout(resolve, 200));
      return { during, searching, after: { ...ui.listeners }, read: ui.meter.ids - at.ids + (ui.meter.values - at.values), stillSearching: source.searching };
    });
    expect(left.during.network).toBeGreaterThan(0);
    expect(left.searching).toBe(true);
    expect(left.after).toEqual({ network: 0, instance: 0 });
    expect(left.read).toBe(0);
    expect(left.stillSearching).toBe(false);

    // Back in the page it follows the network again and shows the rows of its search.
    const back = await page.evaluate(async () => {
      const ui = window.__ui;
      ui.table.query = '';
      ui.scope.append(ui.table);
      await ui.table.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return { listeners: { ...ui.listeners } };
    });
    expect(back.listeners.network).toBeGreaterThan(0);
    await expect(range(page)).toHaveText(/^1 to \d+ of 1000000$/);
    watch.assertClean();
  });

  test('data-source-05: attributes that come and go rebuild the columns, values that change are read again', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, { nodes: 400 });
    const headings = () => page.locator('.helios-data-table__heading').allTextContents();
    expect(await headings()).toEqual(['ID', 'Name']);
    await page.evaluate(() => {
      const { network, AttributeType } = window.__ui;
      network.defineNodeAttribute('weight', AttributeType.Float, 1);
      network.defineNodeAttribute('_internal', AttributeType.Float, 1);
    });
    await settle(page);
    expect(await headings()).toEqual(['ID', 'Name', 'weight']);
    expect(await rows(page).nth(3).locator('.helios-data-table__cell').allTextContents()).toEqual(['3', 'Orchid', '0']);

    await page.evaluate(() => {
      const { network } = window.__ui;
      network.setNodeStringAttribute('Name', 2, 'Fern');
      network.emit?.('attribute:changed', { scope: 'node', name: 'Name' });
    });
    await settle(page);
    const second = await rows(page).nth(2).locator('.helios-data-table__cell').allTextContents();

    await page.evaluate(() => window.__ui.network.removeNodeAttribute('Name'));
    await settle(page);
    expect(await headings()).toEqual(['ID', 'weight']);
    expect(await page.getByRole('searchbox').getAttribute('placeholder')).toBe('Find by ID');
    expect(await rows(page).nth(3).locator('.helios-data-table__cell').allTextContents()).toEqual(['3', '0']);
    expect(second[0]).toBe('2');
    watch.assertClean();
  });
});

test.describe('data table under forced colours', () => {
  test('theme-14: the id of a row has a boundary in ButtonBorder with the number where it was, and the row keeps the focus ring', async ({ page }) => {
    const watch = watchPage(page);
    await openGallery(page, { component: 'data-table', state: 'default' });
    const ids = '.helios-data-table__id';
    const before = await readBoundaries(page, ids);
    expect(before.items.length).toBeGreaterThan(3);
    expect(before.items.every((item) => item.style === 'none')).toBe(true);
    await page.emulateMedia({ forcedColors: 'active' });
    const forced = await readBoundaries(page, ids);
    expect(forced.forced).toBe(true);
    expect(forced.items.map((item) => [item.style, item.width, item.color, item.offset])).toEqual(forced.items.map(() => ['solid', 1, forced.system.ButtonBorder, -1]));
    // The button is 3 pixels wider at each side and as high as it was; the number did not move, and is 2 pixels
    // from the line.
    forced.items.forEach((item, index) => {
      const [left, top, width, height] = before.items[index].box;
      expect(item.box).toEqual([left - 3, top, width + 6, height].map((value) => Math.round(value * 100) / 100));
      expect(item.text).toEqual(before.items[index].text);
      expect(item.text[0] - item.box[0]).toBeGreaterThanOrEqual(3);
    });
    // The box is clear of the other lines: 3 pixels or more from the lines of its row, above and below, and from
    // the border of the table, at its start.
    const clear = await page.evaluate(() => [...document.querySelectorAll('.helios-data-table__id')].map((button) => {
      const [box, cell] = [button.getBoundingClientRect(), button.closest('td, [role="gridcell"], [role="cell"]').getBoundingClientRect()];
      const frame = button.closest('.helios-data-table__viewport');
      const edge = frame.getBoundingClientRect().left + parseFloat(getComputedStyle(frame).borderLeftWidth);
      return Math.min(box.top - cell.top, cell.bottom - 1 - box.bottom, box.left - edge);
    }));
    expect(Math.min(...clear)).toBeGreaterThanOrEqual(3);
    // In focus the id draws nothing itself: its row has the ring.
    await page.locator(ids).first().focus();
    const focused = await readBoundaries(page, `${ids}:focus-visible`);
    expect(focused.items.map((item) => item.style)).toEqual(['none']);
    const row = await readBoundaries(page, '.helios-data-table__row:has(:focus-visible)');
    expect(row.items.map((item) => [item.style, item.width, item.color])).toEqual([['solid', 2, row.system.Highlight]]);
    watch.assertClean();
  });
});
