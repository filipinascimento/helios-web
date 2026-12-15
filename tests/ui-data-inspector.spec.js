// The inspector grid with a real Helios instance: docs/ui/spec/09_data_and_charts.md, section 8
// (checks data-inspector-01 to -08).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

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
