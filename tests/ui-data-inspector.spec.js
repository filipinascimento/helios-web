// The inspector grid with a real Helios instance: docs/ui/spec/09_data_and_charts.md, section 8
// (checks data-inspector-01 to -08).
import { test, expect } from '@playwright/test';
import { expectForcedBoundaries, openGallery, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance whose network has the attributes of the checks, and a grid in a scope around it.
// `extra` defines that many more Float attributes, `measure 1` to `measure N`.
async function setup(page, { editing = true, extra = 0, nodes = [0] } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async ({ editing, extra, nodes }) => {
    await window.__ui.create({ editing }, { width: 640, height: 420 });
    const { helios, AttributeType, lib } = window.__ui;
    const network = helios.network;
    network.defineNodeAttribute('Name', AttributeType.String, 1);
    ['Myriel', 'Napoleon', 'Cosette', 'Valjean'].forEach((name, id) => network.setNodeStringAttribute('Name', id, name));
    network.defineNodeAttribute('Sample count', AttributeType.UnsignedInteger, 1);
    network.defineNodeAttribute('Pair', AttributeType.UnsignedInteger, 2);
    network.defineNodeAttribute('score', AttributeType.Float, 1);
    network.defineNodeAttribute('kind', AttributeType.String, 1);
    ['west', 'east', 'west', 'north'].forEach((kind, id) => network.setNodeStringAttribute('kind', id, kind));
    network.categorizeNodeAttribute('kind');
    for (let index = 1; index <= extra; index += 1) network.defineNodeAttribute(`measure ${index}`, AttributeType.Float, 1);
    // Allocate first, view second.
    network.withBufferAccess(() => {
      const count = network.getNodeAttributeBuffer('Sample count').view;
      const pair = network.getNodeAttributeBuffer('Pair').view;
      const score = network.getNodeAttributeBuffer('score').view;
      for (let id = 0; id < 4; id += 1) {
        count[id] = 4;
        pair[id * 2] = 4;
        pair[id * 2 + 1] = 9;
        score[id] = 0.5;
      }
    });
    helios.behavior.selection.selectNodes(nodes, { mode: 'replace' });
    const scope = lib.createElement(document, lib.HeliosScope, { helios });
    const grid = lib.createElement(document, lib.HeliosInspectorGrid);
    grid.id = 'grid';
    scope.append(grid);
    document.body.append(scope);
    window.__heard = [];
    for (const type of ['helios-edit', 'helios-edit-error', 'helios-attribute-activate']) {
      grid.addEventListener(type, (event) => window.__heard.push([type, event.detail.name, event.detail.error ? String(event.detail.error.message) : null]));
    }
    await grid.updateComplete;
  }, { editing, extra, nodes });
  await frames(page);
}

const value = (page, id, name) => page.evaluate(([id, name]) => {
  const attribute = window.__ui.helios.inspectElement('node', id).attributes.find((entry) => entry.name === name);
  return attribute.value;
}, [id, name]);

const rowOf = (page, name) => page.locator('#grid .helios-inspector-grid__row').filter({ has: page.getByRole('button', { name, exact: true }) });

test.describe('HeliosInspectorGrid', () => {
  test('data-inspector-01: one node shows its attributes with captions, and typing 37 into the scalar writes 37', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await expect(page.locator('#grid .helios-inspector-grid__heading')).toHaveText('Node 0');
    const headings = await page.locator('#grid .helios-inspector-grid__head-cell').allInnerTexts();
    expect(headings).toEqual(['Attribute', 'Type', 'Value']);
    const count = rowOf(page, 'Sample count');
    await expect(count.locator('.helios-inspector-grid__type')).toHaveText('U. Integer');
    await expect(rowOf(page, 'Pair').locator('.helios-inspector-grid__type')).toHaveText('U. Integer × 2');
    await expect(rowOf(page, 'Name').locator('.helios-inspector-grid__type')).toHaveText('String');
    await expect(rowOf(page, 'kind').locator('.helios-inspector-grid__type')).toHaveText('Category');
    // A vector has a field per component, named "<attribute> <n>".
    await expect(rowOf(page, 'Pair').getByRole('textbox', { name: 'Pair 1' })).toHaveValue('4');
    await expect(rowOf(page, 'Pair').getByRole('textbox', { name: 'Pair 2' })).toHaveValue('9');
    // Internal attributes are not listed.
    await expect(page.locator('#grid .helios-inspector-grid__row[data-name^="_"]')).toHaveCount(0);
    // Each control is named by its attribute.
    const field = count.getByRole('textbox', { name: 'Sample count' });
    await expect(field).toHaveValue('4');
    await field.fill('37');
    await field.press('Tab');
    await expect.poll(() => value(page, 0, 'Sample count')).toBe(37);
    expect(await page.evaluate(() => window.__heard)).toEqual([['helios-edit', 'Sample count', null]]);
    // The name is a control that tells the host.
    await count.getByRole('button', { name: 'Sample count' }).click();
    expect(await page.evaluate(() => window.__heard.at(-1))).toEqual(['helios-attribute-activate', 'Sample count', null]);
    watch.assertClean();
  });

  test('data-inspector-02: two nodes show "Multiple values" for a name they do not share, and a shared value', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [0, 1] });
    await expect(page.locator('#grid .helios-inspector-grid__heading')).toHaveText('2 selected nodes');
    const name = page.getByRole('textbox', { name: 'Name', exact: true });
    await expect(name).toHaveValue('');
    await expect(name).toHaveAttribute('placeholder', 'Multiple values');
    await expect(page.getByRole('textbox', { name: 'Sample count' })).toHaveValue('4');
    await expect(page.getByRole('textbox', { name: 'Pair 1' })).toHaveValue('4');
    await expect(page.getByRole('textbox', { name: 'Pair 2' })).toHaveValue('9');
    // A category the two do not share: the select's empty first option.
    await expect(page.getByRole('combobox', { name: 'kind' })).toHaveValue('');
    // As text, with editing off.
    await page.evaluate(() => { window.__ui.helios.editing(false); });
    await frames(page);
    await expect(rowOf(page, 'Name').locator('.helios-inspector-grid__value')).toHaveText('Multiple values');
    await expect(rowOf(page, 'Sample count').locator('.helios-inspector-grid__value')).toHaveText('4');
    watch.assertClean();
  });

  test('data-inspector-03: editing a numeric attribute of three nodes writes the number to all three', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [0, 1, 2] });
    const field = page.getByRole('textbox', { name: 'score' });
    await expect(field).toHaveValue('0.5');
    await field.fill('2.25');
    await field.press('Enter');
    for (const id of [0, 1, 2]) await expect.poll(() => value(page, id, 'score')).toBe(2.25);
    expect(await value(page, 3, 'score')).toBe(0.5);
    await frames(page);
    await expect(field).toHaveValue('2.25');
    watch.assertClean();
  });

  test('data-inspector-04: editing a category through its select writes the category id', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    const select = page.getByRole('combobox', { name: 'kind' });
    const choices = await page.evaluate(() => window.__ui.helios.inspectElement('node', 0).attributes.find((entry) => entry.name === 'kind').choices);
    const north = choices.find((choice) => choice.label === 'north');
    await expect(select.locator('option:checked')).toHaveText('west');
    await select.selectOption({ label: 'north' });
    await expect.poll(() => value(page, 0, 'kind')).toBe(north.id);
    watch.assertClean();
  });

  test('data-inspector-05: a component of a vector left empty is restored and nothing is written', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [0, 1] });
    const field = page.getByRole('textbox', { name: 'Pair 2' });
    await field.fill('');
    await field.press('Tab');
    await expect(field).toHaveValue('9');
    expect(await value(page, 0, 'Pair')).toEqual([4, 9]);
    expect(await value(page, 1, 'Pair')).toEqual([4, 9]);
    expect(await page.evaluate(() => window.__heard)).toEqual([]);
    watch.assertClean();
  });

  test('data-inspector-06: a write that throws shows the error on the control and leaves the others unchanged', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [0, 1, 2] });
    // The write of "score" fails for the second element.
    await page.evaluate(() => {
      const { helios } = window.__ui;
      const write = helios.setElementAttribute.bind(helios);
      window.__writes = [];
      helios.setElementAttribute = (scope, id, name, value) => {
        window.__writes.push(id);
        if (name === 'score' && window.__writes.length === 2) throw new Error('score is locked');
        return write(scope, id, name, value);
      };
    });
    const field = page.getByRole('textbox', { name: 'score' });
    await field.fill('7');
    await field.press('Enter');
    await expect.poll(() => field.evaluate((input) => input.validationMessage)).toBe('score is locked');
    // A screen reader finds the message as the description of the invalid field.
    await expect(field).toHaveAccessibleDescription('score is locked');
    expect(await page.evaluate(() => window.__heard)).toEqual([['helios-edit-error', 'score', 'score is locked']]);
    // Nothing was written after the error.
    expect(await page.evaluate(() => window.__writes.length)).toBe(2);
    expect(await value(page, 1, 'score')).toBe(0.5);
    expect(await value(page, 2, 'score')).toBe(0.5);
    // The first element was written before the failure: the value is no longer shared.
    expect(await value(page, 0, 'score')).toBe(7);
    // The next input clears the message.
    await field.press('8');
    expect(await field.evaluate((input) => input.validationMessage)).toBe('');
    await expect(field).toHaveAccessibleDescription('');
    watch.assertClean();
  });

  test('data-inspector-07: with editing off every value is text and no control exists', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { editing: false });
    const rows = page.locator('#grid .helios-inspector-grid__rows');
    await expect(rows.locator('.helios-inspector-grid__row')).toHaveCount(5);
    expect(await rows.locator('input, select, textarea, .helios-control').count()).toBe(0);
    await expect(rowOf(page, 'Pair').locator('.helios-inspector-grid__value')).toHaveText('4, 9');
    await expect(rowOf(page, 'kind').locator('.helios-inspector-grid__value')).toHaveText('west');
    await expect(rowOf(page, 'Name').locator('.helios-inspector-grid__value')).toHaveText('Myriel');
    // Turning editing on makes controls of the same rows.
    await page.evaluate(() => {
      document.querySelectorAll('#grid .helios-inspector-grid__row').forEach((row) => { row.__probe = true; });
      window.__ui.helios.editing(true);
    });
    await frames(page);
    await expect(page.getByRole('textbox', { name: 'Pair 1' })).toHaveValue('4');
    await expect(page.getByRole('textbox', { name: 'Pair 2' })).toHaveValue('9');
    expect(await page.evaluate(() => [...document.querySelectorAll('#grid .helios-inspector-grid__row')].every((row) => row.__probe === true))).toBe(true);
    watch.assertClean();
  });

  test('data-inspector-08: with 12 attributes the search field is shown and filters the rows', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { extra: 7 });
    const rows = page.locator('#grid .helios-inspector-grid__row');
    await expect(rows).toHaveCount(12);
    const search = page.getByRole('searchbox', { name: 'Find attribute' });
    await expect(search).toBeVisible();
    await search.pressSequentially('measure');
    await expect(page.locator('#grid .helios-inspector-grid__row:not([hidden])')).toHaveCount(7);
    // Hidden, not removed.
    await expect(rows).toHaveCount(12);
    await search.fill('');
    await search.pressSequentially('PAIR');
    await expect(page.locator('#grid .helios-inspector-grid__row:not([hidden])')).toHaveCount(1);
    await expect(page.locator('#grid .helios-inspector-grid__row:not([hidden])')).toHaveAttribute('data-name', 'Pair');
    watch.assertClean();
  });

  test('five attributes have no search field', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await expect(page.locator('#grid .helios-inspector-grid__row')).toHaveCount(5);
    await expect(page.locator('#grid .helios-inspector-grid__search')).toBeHidden();
    watch.assertClean();
  });

  test('a new selection with the same attributes keeps the row elements and patches their values', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await page.evaluate(() => {
      document.querySelectorAll('#grid .helios-inspector-grid__row, #grid .helios-inspector-grid__rows .helios-control').forEach((element) => { element.__probe = true; });
      window.__ui.helios.behavior.selection.selectNodes([1], { mode: 'replace' });
    });
    await frames(page);
    await expect(page.locator('#grid .helios-inspector-grid__heading')).toHaveText('Node 1');
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Napoleon');
    expect(await page.evaluate(() => {
      const elements = [...document.querySelectorAll('#grid .helios-inspector-grid__row, #grid .helios-inspector-grid__rows .helios-control')];
      return [elements.length, elements.every((element) => element.__probe === true)];
    })).toEqual([11, true]);
    watch.assertClean();
  });

  test('a value changed elsewhere is shown; a new attribute adds a row', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      helios.setElementAttribute('node', 0, 'Sample count', 12);
      helios.network.defineNodeAttribute('added', AttributeType.Double, 1);
    });
    await frames(page);
    await expect(page.getByRole('textbox', { name: 'Sample count' })).toHaveValue('12');
    await expect(page.locator('#grid .helios-inspector-grid__row')).toHaveCount(6);
    watch.assertClean();
  });

  test('an edge shows its ends in words: "and" when undirected, "to" when directed', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [] });
    const [first, second] = await page.evaluate(() => {
      const { helios } = window.__ui;
      const ids = [...helios.network.addEdges([[2, 5], [5, 9]])];
      helios.behavior.selection.selectEdges([ids[0]], { mode: 'replace' });
      return ids;
    });
    await frames(page);
    await expect(page.locator('#grid .helios-inspector-grid__heading')).toHaveText(`Edge ${first}`);
    const ends = page.locator('#grid .helios-inspector-grid__endpoints');
    await expect(ends).toHaveText(/Endpoints\s*2 and 5/);
    await page.evaluate((id) => {
      const { helios } = window.__ui;
      Object.defineProperty(helios.network, 'directed', { configurable: true, get: () => true });
      helios.behavior.selection.selectEdges([id], { mode: 'replace' });
    }, second);
    await frames(page);
    await expect(ends).toHaveText(/Endpoints\s*5 to 9/);
    // Two edges: a heading with the count, and no ends.
    await page.evaluate((ids) => { window.__ui.helios.behavior.selection.selectEdges(ids, { mode: 'replace' }); }, [first, second]);
    await frames(page);
    await expect(page.locator('#grid .helios-inspector-grid__heading')).toHaveText('2 selected edges');
    await expect(ends).toBeHidden();
    watch.assertClean();
  });

  test('with nothing to inspect it shows the empty text and the children of the empty slot', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [] });
    await page.evaluate(() => {
      const button = document.createElement('button');
      button.slot = 'empty';
      button.className = 'probe';
      button.textContent = 'Browse nodes';
      document.querySelector('#grid').append(button);
    });
    await frames(page);
    const empty = page.locator('#grid .helios-inspector-grid__empty');
    await expect(empty).toBeVisible();
    await expect(empty.locator('.helios-inspector-grid__empty-text')).toHaveText('Select a node or edge to inspect its attributes.');
    await expect(empty.locator('.probe')).toBeVisible();
    await expect(page.locator('#grid .helios-inspector-grid__content')).toBeHidden();
    watch.assertClean();
  });

  test('above 2,000 elements the values are compared in slices', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [] });
    const seen = await page.evaluate(async () => {
      const { helios } = window.__ui;
      const ids = helios.network.addNodes(2600);
      const grid = document.querySelector('#grid');
      helios.behavior.selection.selectNodes([0, ...ids], { mode: 'replace' });
      grid.refresh();
      const during = [grid.comparing, document.querySelector('#grid [data-name="Sample count"] .helios-control')?.placeholder ?? null];
      while (grid.comparing) await new Promise((resolve) => setTimeout(resolve, 10));
      return during;
    });
    expect(seen).toEqual([true, 'Comparing…']);
    await expect(page.locator('#grid .helios-inspector-grid__heading')).toHaveText('2601 selected nodes');
    // The new nodes have no name and a count of 0: nothing is shared with node 0.
    await expect(page.getByRole('textbox', { name: 'Sample count' })).toHaveAttribute('placeholder', 'Multiple values');
    watch.assertClean();
  });

  test('a component written for two nodes keeps each node\'s other component, and a mixed component reads "Multiple values"', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [0, 1] });
    await page.evaluate(() => { window.__ui.helios.setElementAttribute('node', 1, 'Pair', [4, 11]); });
    await frames(page);
    const first = page.getByRole('textbox', { name: 'Pair 1' });
    const second = page.getByRole('textbox', { name: 'Pair 2' });
    await expect(first).toHaveValue('4');
    await expect(second).toHaveValue('');
    await expect(second).toHaveAttribute('placeholder', 'Multiple values');
    await first.fill('6');
    await first.press('Enter');
    await expect.poll(() => value(page, 0, 'Pair')).toEqual([6, 9]);
    expect(await value(page, 1, 'Pair')).toEqual([6, 11]);
    expect(await value(page, 2, 'Pair')).toEqual([4, 9]);
    expect(await page.evaluate(() => window.__heard)).toEqual([['helios-edit', 'Pair', null]]);
    await expect(first).toHaveValue('6');
    await expect(second).toHaveAttribute('placeholder', 'Multiple values');
    // Read-only, a vector with a mixed component reads "Multiple values".
    await page.evaluate(() => { window.__ui.helios.editing(false); });
    await frames(page);
    await expect(rowOf(page, 'Pair').locator('.helios-inspector-grid__value')).toHaveText('Multiple values');
    watch.assertClean();
  });

  test('when the one element shown leaves the network the status says so until another is shown', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [] });
    await page.evaluate(() => {
      const grid = document.querySelector('#grid');
      grid.scope = 'node';
      grid.ids = [2];
    });
    await frames(page);
    const status = page.locator('#grid').getByRole('status');
    await expect(page.locator('#grid .helios-inspector-grid__heading')).toHaveText('Node 2');
    await expect(status).toHaveText('');
    await page.evaluate(() => { window.__ui.helios.network.removeNodes([2]); });
    await expect(status).toHaveText('The inspected element was removed.');
    await expect(page.locator('#grid .helios-inspector-grid__content')).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveCount(0);
    await page.evaluate(() => { document.querySelector('#grid').ids = [1]; });
    await expect(page.locator('#grid .helios-inspector-grid__heading')).toHaveText('Node 1');
    await expect(status).toHaveText('');
    watch.assertClean();
  });

  test('text typed for other elements and not written is dropped when the selection changes', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [0] });
    const name = page.getByRole('textbox', { name: 'Name', exact: true });
    await name.fill('Draft');
    await page.evaluate(() => { window.__ui.helios.behavior.selection.selectNodes([1], { mode: 'replace' }); });
    await expect(page.locator('#grid .helios-inspector-grid__heading')).toHaveText('Node 1');
    await expect(name).toHaveValue('Napoleon');
    expect(await value(page, 0, 'Name')).toBe('Myriel');
    watch.assertClean();
  });

  test('text typed stays when the selection tells of something other than its elements, and is then written', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page, { nodes: [0, 1] });
    const count = page.getByRole('textbox', { name: 'Sample count', exact: true });
    await count.fill('12');
    // `selection:changed` with the same elements: the area tool, the attributes, the same nodes chosen again.
    await page.evaluate(() => {
      const selection = window.__ui.helios.behavior.selection;
      selection.areaTool('rectangle');
      selection.areaTool('off');
      selection.emitChange('attributes');
      selection.selectNodes([0, 1], { mode: 'replace' });
    });
    await frames(page);
    await expect(count).toHaveValue('12');
    await count.press('Enter');
    await expect.poll(() => value(page, 1, 'Sample count')).toBe(12);
    expect(await value(page, 0, 'Sample count')).toBe(12);
    expect(await value(page, 2, 'Sample count')).toBe(4);
    watch.assertClean();
  });
});

test.describe('inspector grid under forced colours', () => {
  test('theme-14: the name of an attribute has a boundary in ButtonBorder, with room after the name, and the focus ring takes its place', async ({ page }) => {
    await openGallery(page, { component: 'inspector-grid', state: 'default' });
    const { before, forced } = await expectForcedBoundaries(page, '.helios-inspector-grid__name', { offset: -1, sameBox: false, least: 5 });
    forced.items.forEach((item, index) => {
      const [left, top, width, height] = before.items[index].box;
      expect(item.box).toEqual([left, top, width + 2, height].map((value) => Math.round(value * 100) / 100));
      expect(item.text).toEqual(before.items[index].text);
      expect(item.box[0] + item.box[2] - (item.text[0] + item.text[1])).toBeGreaterThanOrEqual(3.99);
    });
    // A long name is cut where it was: the button ends 2 pixels into the padding of its cell, not further.
    const widest = await page.evaluate(async () => {
      const name = document.querySelector('.helios-inspector-grid__name');
      const cell = name.closest('td');
      name.append(' with a name that is far too long for the column it is shown in');
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      const [box, around] = [name.getBoundingClientRect(), cell.getBoundingClientRect()];
      return { end: around.right - box.right, padding: parseFloat(getComputedStyle(cell).paddingInlineEnd), cut: name.scrollWidth > name.clientWidth };
    });
    expect(widest.cut).toBe(true);
    expect(widest.end).toBeCloseTo(widest.padding - 2, 1);
  });
});
