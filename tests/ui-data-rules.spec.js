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

  test('data-rule-01: an edge rule is taken by the filter behavior as it is', async ({ page, browserName }) => {
    const watch = watchPage(page);
    await setup(page);
    await mount(page, 'filter', { scope: 'edge', keyPrefix: 'filter.edge.rule' });
    await setKeys(page, { 'filter.edge.rule.Weight.min': 1, 'filter.edge.rule.Weight.max': 2 });
    const edge = await ruleOf(page, 'filter');
    expect(edge).toEqual({ scope: 'edge', attribute: 'Weight', id: 'edge-Weight', type: 'numeric', min: 1, max: 2 });
    // The filter behavior's own model takes the rule and compiles the query that the graph filter runs.
    expect(await page.evaluate((rule) => {
      const { helios } = window.__ui;
      const model = helios.behavior.filters.getModel();
      model.addRule(rule);
      const query = model.compileScopeQuery('edge');
      return [query, [...helios.network.selectEdges(query)].sort((a, b) => a - b)];
    }, edge)).toEqual(['Weight >= 1 AND Weight <= 2', [2, 3, 4, 5, 6]]);
    // Setting a graph filter ends the WebKit process of the test browser, with or without the builder: an engine
    // matter outside this component. The other browsers apply the rule.
    if (browserName !== 'webkit') {
      await page.evaluate((rule) => window.__ui.helios.behavior.filters.replaceRules({ edgeRules: [rule] }), edge);
      await expect.poll(() => page.evaluate(() => {
        const state = window.__ui.helios.behavior.filters.getPublicState();
        return [state.rules.map((rule) => rule.id), state.options?.edgeQuery, state.edgeCount, state.error];
      })).toEqual([['edge-Weight'], 'Weight >= 1 AND Weight <= 2', 5, null]);
    }
    watch.assertClean();
  });

  test('data-rule-01: incomplete rules are null, and a regular expression that does not compile marks the field', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await mount(page, 'select', { scope: 'node', keyPrefix: 'selection.node.rule' });
    const builder = page.locator('#select');
    await builder.locator('.helios-attribute-picker select').selectOption({ label: 'Name' });
    expect(await ruleOf(page, 'select')).toBeNull();
    await builder.locator('[data-row="match"] select').selectOption({ label: 'Regular expression' });
    const field = builder.locator('[data-row="text"] input');
    await field.fill('(un');
    expect(await ruleOf(page, 'select')).toBeNull();
    const invalid = await field.evaluate((input) => [input.validity.valid, input.validationMessage]);
    expect(invalid[0]).toBe(false);
    expect(invalid[1]).toBe(await page.evaluate(() => { try { new RegExp('(un'); } catch (error) { return error.message; } return ''; }));
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await field.fill('(un)');
    expect(await field.evaluate((input) => input.validity.valid)).toBe(true);
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
    expect((await ruleOf(page, 'select')).value).toBe('(un)');
    // No category chosen; an inverted range.
    await builder.locator('.helios-attribute-picker select').selectOption({ label: 'kind' });
    expect(await ruleOf(page, 'select')).toBeNull();
    await builder.locator('.helios-attribute-picker select').selectOption({ label: 'Degree' });
    await setKeys(page, { 'selection.node.rule.Degree.min': 6, 'selection.node.rule.Degree.max': 3 });
    expect(await ruleOf(page, 'select')).toBeNull();
    watch.assertClean();
  });

  test('data-rule-02: the range spans the least and greatest finite value, and follows the values', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await mount(page, 'select', { scope: 'node', keyPrefix: 'selection.node.rule' });
    const builder = page.locator('#select');
    expect(await rangeOf(page, 'select')).toEqual({ min: 0.25, max: 9.25, value: [0.25, 9.25] });
    await expect(builder.getByRole('spinbutton', { name: 'Minimum', exact: true })).toHaveValue('0.25');
    await expect(builder.getByRole('spinbutton', { name: 'Maximum', exact: true })).toHaveValue('9.25');
    // A changed value is read again.
    await page.evaluate(() => window.__setDegree(0, 20));
    await expect.poll(() => rangeOf(page, 'select')).toEqual({ min: 0.25, max: 20, value: [0.25, 20] });
    // Equal ends: the upper limit is one more.
    await page.evaluate(() => {
      const network = window.__ui.helios.network;
      network.withBufferAccess(() => network.getEdgeAttributeBuffer('Weight').view.fill(2));
    });
    await mount(page, 'edges', { scope: 'edge', keyPrefix: 'filter.edge.rule' });
    expect(await rangeOf(page, 'edges')).toEqual({ min: 2, max: 3, value: [2, 3] });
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

  test('data-rule-05: a large network is read in slices, and nothing of it is kept', async ({ page }) => {
    // A network this large makes each frame of the engine slow: the steps run in the page, in one call.
    test.setTimeout(180000);
    const watch = watchPage(page);
    await setup(page);
    const result = await page.evaluate(async () => {
      const { helios, AttributeType } = window.__ui;
      helios.stopLayout();
      const network = helios.network;
      const added = network.addNodes(250000);
      network.withBufferAccess(() => {
        const view = network.getNodeAttributeBuffer('Degree').view;
        for (const id of added) view[id] = 10 + (id % 64) / 4;
      });
      const range = () => {
        const interval = document.querySelector('#select .helios-interval');
        return { min: interval.min, max: interval.max, value: [...interval.value], disabled: interval.getAttribute('aria-disabled') };
      };
      const ruleWhere = (test) => new Promise((resolve, reject) => {
        const builder = document.getElementById('select');
        const timer = setTimeout(() => reject(new Error('no rule')), 120000);
        builder.addEventListener('helios-rule-change', function heard(event) {
          if (!test(event.detail.rule)) return;
          builder.removeEventListener('helios-rule-change', heard);
          clearTimeout(timer);
          resolve(event.detail.rule);
        });
      });
      await window.__mount('select', { scope: 'node', keyPrefix: 'selection.node.rule' });
      const builder = document.getElementById('select');
      const reading = builder.querySelector('.helios-rule-builder__reading');
      // The extent is read while the page goes on: the range waits, disabled.
      const waiting = [builder.reading, !reading.hidden, reading.textContent, range().disabled, builder.read()];
      const first = await ruleWhere((rule) => rule !== null);
      await builder.updateComplete;
      const read = [builder.reading, reading.hidden, range()];
      // The memory of the network grows (its views move), a value changes, and the extent is read again.
      const before = network.withBufferAccess(() => network.getNodeAttributeBuffer('Degree').view.buffer);
      network.defineNodeAttribute('Pad', AttributeType.Float, 64);
      const moved = network.withBufferAccess(() => network.getNodeAttributeBuffer('Degree').view.buffer) !== before;
      window.__setDegree(5, 42);
      const second = await ruleWhere((rule) => rule?.max === 42);
      await builder.updateComplete;
      const again = range();
      // A read stops when the builder goes.
      window.__setDegree(5, 43);
      document.getElementById('select-scope').remove();
      return { waiting, first, read, moved, second, again };
    });
    expect(result.waiting).toEqual([true, true, 'Reading range…', 'true', null]);
    expect(result.first).toEqual({ scope: 'node', attribute: 'Degree', id: 'node-Degree', type: 'numeric', min: 0.25, max: 25.75 });
    expect(result.read).toEqual([false, true, { min: 0.25, max: 25.75, value: [0.25, 25.75], disabled: 'false' }]);
    expect(result.moved).toBe(true);
    expect(result.second).toEqual({ scope: 'node', attribute: 'Degree', id: 'node-Degree', type: 'numeric', min: 0.25, max: 42 });
    expect(result.again).toEqual({ min: 0.25, max: 42, value: [0.25, 42], disabled: 'false' });
    watch.assertClean();
  });

  test('data-rule-06: the histogram behind the range has the bins of distribution for that attribute', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await mount(page, 'select', { scope: 'node', keyPrefix: 'selection.node.rule' });
    const result = await page.evaluate(() => {
      const { lib, helios } = window.__ui;
      const network = helios.network;
      // The values, copied here for the comparison only.
      const values = network.withBufferAccess(() => {
        const view = network.getNodeAttributeBuffer('Degree').view;
        return Array.from(network.nodeIndices, (id) => view[id]);
      }, { nodeIndices: true });
      const histogram = document.querySelector('#select .helios-rule-builder__backdrop');
      return { shown: histogram.summary, expected: lib.distribution(values), hidden: histogram.hidden, bars: histogram.bars.length };
    });
    expect(result.shown).toEqual(result.expected);
    expect(result.hidden).toBe(false);
    expect(result.bars).toBe(result.expected.bins.length);
    // Without the histogram, none is drawn.
    await page.evaluate(async () => {
      const builder = document.getElementById('select');
      builder.histogram = false;
      await builder.updateComplete;
    });
    expect(await page.evaluate(() => document.querySelector('#select .helios-rule-builder__backdrop').hidden)).toBe(true);
    watch.assertClean();
  });

  test('data-rule-08: where the interval of the range puts its track on a row of its own, the histogram and the reading stand on that row', async ({ page }) => {
    const watch = watchPage(page);
    await setup(page);
    await mount(page, 'select', { scope: 'node', keyPrefix: 'selection.node.rule' });
    await expect(page.locator('#select .helios-rule-builder__backdrop')).toBeVisible();
    // The scope is no box: the builder gets the width of a panel from a box around the scope.
    await page.evaluate(() => {
      const box = document.createElement('div');
      box.id = 'select-box';
      document.body.append(box);
      box.append(document.getElementById('select-scope'));
    });
    const resize = async (width) => {
      await page.evaluate((width) => { document.getElementById('select-box').style.inlineSize = `${width}px`; }, width);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    // `reading`: with the reading shown as it is while the range is read, in one line or in two.
    const read = (reading = null) => page.evaluate((reading) => {
      const box = (element) => { const r = element.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((value) => Math.round(value * 100) / 100); };
      const range = document.querySelector('#select .helios-rule-builder__range');
      const interval = range.querySelector('.helios-interval');
      const status = range.querySelector('.helios-rule-builder__reading');
      const [hidden, text] = [status.hidden, status.textContent];
      if (reading) {
        status.hidden = false;
        status.textContent = reading;
      }
      const out = {
        range: box(range),
        interval: box(interval),
        track: box(interval.querySelector('.helios-interval__track')),
        backdrop: box(range.querySelector('.helios-rule-builder__backdrop')),
        reading: box(status),
        fields: [...interval.querySelectorAll('.helios-interval__field')].map(box),
        em: parseFloat(getComputedStyle(interval).fontSize),
      };
      status.hidden = hidden;
      status.textContent = text;
      return out;
    }, reading);
    const centre = (box) => [box[0] + box[2] / 2, box[1] + box[3] / 2];
    const centred = (layout) => {
      expect(Math.abs(centre(layout.reading)[0] - centre(layout.track)[0])).toBeLessThanOrEqual(0.5);
      expect(Math.abs(centre(layout.reading)[1] - centre(layout.track)[1])).toBeLessThanOrEqual(0.5);
    };
    // Wide (a builder of 290 pixels): one row; the histogram has the box of the track and the reading is at its middle.
    await resize(290);
    const wide = await read();
    expect(wide.interval[2]).toBeGreaterThanOrEqual(8 * wide.em + 54);
    expect(wide.range[3]).toBe(30);
    expect(wide.backdrop).toEqual(wide.track);
    centred(await read('Reading…'));
    // Narrow: the track has the first row and the whole width; the histogram is still exactly behind it.
    await resize(250);
    const narrow = await read();
    expect(narrow.interval[2]).toBeLessThan(8 * narrow.em + 54);
    expect(narrow.interval).toEqual(narrow.range);
    expect([narrow.track[0], narrow.track[1], narrow.track[2]]).toEqual([narrow.interval[0], narrow.interval[1], narrow.interval[2]]);
    expect(narrow.backdrop).toEqual(narrow.track);
    for (const field of narrow.fields) expect(field[1]).toBeGreaterThanOrEqual(narrow.track[1] + narrow.track[3]);
    // The reading has its middle on the middle of the track, in one line and in two, and adds no height.
    const oneLine = await read('Reading range…');
    centred(oneLine);
    expect(oneLine.range).toEqual(narrow.range);
    const twoLines = await read('Reading the range of the attribute…');
    expect(twoLines.reading[3]).toBeGreaterThan(oneLine.reading[3] * 1.5);
    centred(twoLines);
    expect(twoLines.range).toEqual(narrow.range);
    watch.assertClean();
  });
});
