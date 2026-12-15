// HeliosRuleBuilder with a real Helios instance: docs/ui/spec/09_data_and_charts.md, section 9
// (checks data-rule-01 to -06 and -08; the pure parts are in ui-data-rules.test.js).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const DEGREE = [3, 1.5, 7, NaN, 9.25, 4, 2, 5, 6, 1.5, 8, 0.25];
const NAMES = ['Myriel', 'Napoleon', 'Marius', 'Cosette', 'Valjean', 'Fantine', 'Javert', 'Gavroche', 'Eponine', 'Mabeuf', 'Thenardier', 'Enjolras'];
const KINDS = ['west', 'east', 'west', 'north', 'east', 'west', 'south', 'north', 'west', 'east', 'south', 'west'];

// The engine fixture's ring of 12 nodes and 12 edges, with the attributes of the checks, and a `mount` helper that
// places builders in a scope around the instance.
async function setup(page) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async ({ DEGREE, NAMES, KINDS }) => {
    await window.__ui.create({}, { width: 640, height: 420 });
    const { helios, AttributeType, lib } = window.__ui;
    const network = helios.network;
    network.defineNodeAttribute('Degree', AttributeType.Float, 1);
    network.defineNodeAttribute('Name', AttributeType.String, 1);
    network.defineNodeAttribute('Label', AttributeType.String, 1);
    network.defineNodeAttribute('kind', AttributeType.String, 1);
    NAMES.forEach((name, id) => network.setNodeStringAttribute('Name', id, name));
    KINDS.forEach((kind, id) => network.setNodeStringAttribute('kind', id, kind));
    network.categorizeNodeAttribute('kind');
    network.defineEdgeAttribute('Weight', AttributeType.Float, 1);
    network.withBufferAccess(() => {
      network.getNodeAttributeBuffer('Degree').view.set(DEGREE);
      const weight = network.getEdgeAttributeBuffer('Weight').view;
      for (let id = 0; id < 12; id += 1) weight[id] = 0.5 + id * 0.25;
    });
    window.__events = {};
    window.__mount = async (id, props) => {
      const scope = lib.createElement(document, lib.HeliosScope, { helios });
      scope.id = `${id}-scope`;
      scope.style.inlineSize = '320px';
      const builder = lib.createElement(document, lib.HeliosRuleBuilder, props);
      builder.id = id;
      window.__events[id] = [];
      builder.addEventListener('helios-rule-change', (event) => window.__events[id].push(event.detail.rule));
      scope.append(builder);
      document.body.append(scope);
      await builder.updateComplete;
    };
    window.__rule = (id) => document.getElementById(id).read();
    // A value written into the buffer, and the version bumped so that followers are told.
    window.__setDegree = (id, value) => {
      network.withBufferAccess(() => { network.getNodeAttributeBuffer('Degree').view[id] = value; });
      network.bumpNodeAttributeVersion('Degree');
    };
  }, { DEGREE, NAMES, KINDS });
}

const mount = (page, id, props) => page.evaluate(([id, props]) => window.__mount(id, props), [id, props]);
const ruleOf = (page, id) => page.evaluate((id) => window.__rule(id), id);
const setKeys = (page, values) => page.evaluate((values) => {
  for (const [key, value] of Object.entries(values)) window.__ui.helios.states.set(key, value, { source: 'ui' });
}, values);
// The nodes a rule selects, through the selection behavior.
const selectWith = (page, rule) => page.evaluate((rule) => {
  const selection = window.__ui.helios.behavior.selection;
  selection.applyNodeSelectionQuery([rule], 'replace');
  return [...selection.state.selectedNodes].sort((a, b) => a - b);
}, rule);
const rangeOf = (page, id) => page.evaluate((id) => {
  const interval = document.querySelector(`#${id} .helios-interval`);
  return { min: interval.min, max: interval.max, value: [...interval.value] };
}, id);

test.describe('HeliosRuleBuilder', () => {
  test('data-rule-01: each kind of attribute builds a rule of its shape, and the engine takes it as it is', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await mount(page, 'select', { scope: 'node', keyPrefix: 'selection.node.rule' });
    const builder = page.locator('#select');
    const picker = builder.locator('.helios-attribute-picker select');
    // The offered attributes: the scalar ones, then the query.
    expect(await picker.locator('option').allInnerTexts()).toEqual(['Degree', 'Name', 'Label', 'kind', 'Query']);

    // String.
    await picker.selectOption({ label: 'Name' });
    await builder.locator('[data-row="match"] select').selectOption({ label: 'Starts with' });
    await builder.locator('[data-row="text"] input').fill('Ma');
    const string = await ruleOf(page, 'select');
    expect(string).toEqual({ scope: 'node', attribute: 'Name', id: 'node-Name', type: 'string', operator: 'starts_with', value: 'Ma' });
    expect(await selectWith(page, string)).toEqual([2, 9]);
    await builder.locator('[data-row="match"] select').selectOption({ label: 'Regular expression' });
    await builder.locator('[data-row="text"] input').fill('^(My|Na)');
    expect(await selectWith(page, await ruleOf(page, 'select'))).toEqual([0, 1]);

    // Category, from the list and as text.
    await picker.selectOption({ label: 'kind' });
    await builder.getByRole('checkbox', { name: 'north' }).check();
    await builder.getByRole('checkbox', { name: 'south' }).check();
    const list = await ruleOf(page, 'select');
    expect(list).toEqual({ scope: 'node', attribute: 'kind', id: 'node-kind', type: 'categorical', values: ['north', 'south'] });
    expect(await selectWith(page, list)).toEqual([3, 6, 7, 10]);
    await builder.getByRole('radio', { name: 'Text' }).click();
    await expect(builder.locator('[data-row="categories"]')).toBeHidden();
    await builder.locator('[data-row="values"] input').fill('east, south');
    const typed = await ruleOf(page, 'select');
    expect(typed.values).toEqual(['east', 'south']);
    expect(await selectWith(page, typed)).toEqual([1, 4, 6, 9, 10]);

    // Numeric.
    await picker.selectOption({ label: 'Degree' });
    await setKeys(page, { 'selection.node.rule.Degree.min': 2, 'selection.node.rule.Degree.max': 5 });
    const numeric = await ruleOf(page, 'select');
    expect(numeric).toEqual({ scope: 'node', attribute: 'Degree', id: 'node-Degree', type: 'numeric', min: 2, max: 5 });
    expect(await selectWith(page, numeric)).toEqual([0, 5, 6, 7]);

    // Query.
    await picker.selectOption({ label: 'Query' });
    await expect(builder.locator('[data-row="expression"] input')).toHaveAttribute('placeholder', 'Degree > 4');
    await builder.locator('[data-row="expression"] input').fill('Degree > 6');
    const query = await ruleOf(page, 'select');
    expect(query).toEqual({ scope: 'node', type: 'query', id: 'node-query', query: 'Degree > 6' });
    expect(await selectWith(page, query)).toEqual([2, 4, 10]);

    // The rule changes were told, once each; the builder applied nothing itself.
    const events = await page.evaluate(() => window.__events.select);
    for (let index = 1; index < events.length; index += 1) expect(events[index]).not.toEqual(events[index - 1]);
    expect(events.at(-1)).toEqual(query);
    watch.assertClean();
  });

  test('data-rule-03: reopening builders whose remembered attribute is numeric builds both with their intervals', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await mount(page, 'select', { scope: 'node', keyPrefix: 'selection.node.rule' });
    await mount(page, 'filter', { scope: 'edge', keyPrefix: 'filter.edge.rule' });
    await page.locator('#select .helios-attribute-picker select').selectOption({ label: 'Name' });
    await page.locator('#select .helios-attribute-picker select').selectOption({ label: 'Degree' });
    await page.locator('#select').getByRole('spinbutton', { name: 'Minimum', exact: true }).fill('4');
    await page.locator('#select').getByRole('spinbutton', { name: 'Minimum', exact: true }).press('Enter');
    await setKeys(page, { 'filter.edge.rule.Weight.max': 2.5 });
    expect((await ruleOf(page, 'select')).min).toBe(4);
    // The panel closes, and opens again.
    await page.evaluate(() => {
      document.getElementById('select-scope').remove();
      document.getElementById('filter-scope').remove();
    });
    await mount(page, 'select', { scope: 'node', keyPrefix: 'selection.node.rule' });
    await mount(page, 'filter', { scope: 'edge', keyPrefix: 'filter.edge.rule' });
    await expect(page.locator('#select .helios-attribute-picker select')).toHaveValue('Degree');
    expect(await page.evaluate(() => [document.getElementById('select').kind, document.getElementById('filter').kind])).toEqual(['numeric', 'numeric']);
    expect(await rangeOf(page, 'select')).toEqual({ min: 0.25, max: 9.25, value: [4, 9.25] });
    expect(await rangeOf(page, 'filter')).toEqual({ min: 0.5, max: 3.25, value: [0.5, 2.5] });
    await expect(page.locator('#filter').getByRole('spinbutton', { name: 'Maximum', exact: true })).toHaveValue('2.5');
    expect(await ruleOf(page, 'filter')).toEqual({ scope: 'edge', attribute: 'Weight', id: 'edge-Weight', type: 'numeric', min: 0.5, max: 2.5 });
    watch.assertClean();
  });

  test('data-rule-04: a text typed for one attribute comes back after switching to another and back', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await mount(page, 'select', { scope: 'node', keyPrefix: 'selection.node.rule' });
    const builder = page.locator('#select');
    const picker = builder.locator('.helios-attribute-picker select');
    await picker.selectOption({ label: 'Name' });
    const text = builder.locator('[data-row="text"] input');
    // The rows of a kind are built once: the same field serves both text attributes.
    const first = await text.evaluate((input) => { window.__field = input; return true; });
    expect(first).toBe(true);
    await text.fill('Ma');
    await builder.locator('[data-row="match"] select').selectOption({ label: 'Ends with' });
    await picker.selectOption({ label: 'Label' });
    await expect(text).toHaveValue('');
    await expect(builder.locator('[data-row="match"] select')).toHaveValue('Contains');
    expect(await text.evaluate((input) => input === window.__field)).toBe(true);
    await picker.selectOption({ label: 'Degree' });
    await picker.selectOption({ label: 'Name' });
    await expect(builder.locator('[data-row="text"] input')).toHaveValue('Ma');
    expect(await ruleOf(page, 'select')).toEqual({ scope: 'node', attribute: 'Name', id: 'node-Name', type: 'string', operator: 'ends_with', value: 'Ma' });
    watch.assertClean();
  });
});
