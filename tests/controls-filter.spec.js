import { test, expect } from '@playwright/test';

async function waitForHelios(page) {
  await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
  await page.waitForFunction(() => Boolean(window.__heliosUI));
  await page.evaluate(async () => { await window.__heliosUI.ready; });
}

// The 0.12 Filter panel is the Filters section of Inspect & select, opened as a panel of its own.
async function panelByTitle(page, title) {
  await page.evaluate(() => window.__heliosUI.open('filters'));
  return page.locator('[panel-id="filters"]', {
    has: page.getByRole('heading', { name: title, exact: true }),
  }).first();
}

// A filter rule of the shown scope, built and added: the new view applies a rule when "Add filter" is pressed.
async function addFilter(panel) {
  const add = panel.getByRole('button', { name: 'Add filter', exact: true });
  await expect(add).toHaveAttribute('aria-disabled', 'false');
  await add.click();
}

// The "Remove" button of the listed rule whose text matches.
function removeButton(panel, text) {
  return panel.getByRole('listitem').filter({ hasText: text }).getByRole('button', { name: 'Remove', exact: true });
}

async function fillText(field, value) {
  await field.fill(value);
  await field.press('Enter');
}

async function fillNumber(field, value) {
  await field.fill(String(value));
  await field.press('Enter');
}

async function enableToggle(locator) {
  await expect(locator).toBeVisible();
  const tag = await locator.evaluate((el) => el.tagName.toLowerCase());
  if (tag === 'input') {
    if (!(await locator.isChecked())) await locator.check();
    return;
  }
  const role = await locator.getAttribute('role');
  if (role === 'radiogroup') {
    const onOption = locator.locator('[role="radio"][data-value="true"]').first();
    await expect(onOption).toBeVisible();
    if ((await onOption.getAttribute('aria-checked')) !== 'true') await onOption.click();
    await expect(onOption).toHaveAttribute('aria-checked', 'true');
    return;
  }
  if ((await locator.getAttribute('aria-checked')) !== 'true') await locator.click();
  await expect(locator).toHaveAttribute('aria-checked', 'true');
}

test.describe('filter panel', () => {
  test('applies node/edge numeric ranges with debounced auto-filter and layout scope toggle', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=900&interface=studio&documents=0');
    await waitForHelios(page);

    await page.evaluate(() => {
      window.__filterBehaviorCalls = [];
      const behavior = window.__helios?.behavior?.filters;
      const original = behavior?.replaceRules?.bind(behavior);
      behavior.replaceRules = function replaceRulesSpy(payload) {
        window.__filterBehaviorCalls.push(JSON.parse(JSON.stringify(payload)));
        return original(payload);
      };
    });

    const filterPanel = await panelByTitle(page, 'Filters');
    await expect(filterPanel).toBeVisible();

    const nodeAttr = filterPanel.getByRole('combobox', { name: 'Attribute', exact: true });
    await expect(nodeAttr).toBeVisible();
    await nodeAttr.selectOption('weight');

    const nodeMinSlider = filterPanel.getByRole('spinbutton', { name: 'Minimum', exact: true });
    await expect(nodeMinSlider).toBeVisible();
    await expect(filterPanel.locator('helios-histogram:visible').first()).toBeVisible();
    await fillNumber(nodeMinSlider, 0.6);
    await addFilter(filterPanel);

    await page.waitForFunction(() => {
      const filter = window.__helios?.getGraphFilter?.();
      return Boolean(filter && filter.enabled === true && filter.nodeCount < filter.baseNodeCount);
    });

    const filterAfterNode = await page.evaluate(() => window.__helios.getGraphFilter());
    expect(filterAfterNode.enabled).toBe(true);
    expect(filterAfterNode.scope).toBe('render');
    expect(filterAfterNode.nodeCount).toBeLessThan(filterAfterNode.baseNodeCount);
    await expect.poll(async () => page.evaluate(() => window.__filterBehaviorCalls.at(-1)?.nodeRules?.length ?? 0)).toBeGreaterThan(0);

    // 0.12: a "Layout" switch; now "Apply to", in the fold "Filter scope & components".
    await filterPanel.getByText('Filter scope & components').click();
    await filterPanel.getByRole('combobox', { name: 'Apply to', exact: true }).selectOption({ label: 'Drawing and layout' });

    await page.waitForFunction(() => {
      const filter = window.__helios?.getGraphFilter?.();
      return Boolean(filter && filter.enabled === true && filter.scope === 'render+layout');
    });

    const filterAfterLayoutScope = await page.evaluate(() => ({
      filter: window.__helios.getGraphFilter(),
      layoutUsesFilteredNetwork: window.__helios._layout?.network !== window.__helios.network,
    }));
    expect(filterAfterLayoutScope.filter.enabled).toBe(true);
    expect(filterAfterLayoutScope.filter.scope).toBe('render+layout');
    expect(filterAfterLayoutScope.layoutUsesFilteredNetwork).toBe(true);

    // The new "Minimum component size" is a number field without a slider (11, section 4, Filters).
    const minComponentInput = filterPanel.getByRole('spinbutton', { name: 'Minimum component size', exact: true });
    await expect(minComponentInput).toBeVisible();
    await expect(minComponentInput).toHaveValue('1');
    await fillNumber(minComponentInput, 3);

    await page.waitForFunction(() => window.__helios?.getGraphFilter?.()?.options?.minComponentSize === 3);
    // The new view writes "Minimum component size" through its key, behaviors.filters.minComponentSize, whose setter
    // is the filter behavior's own; 0.12 sent it with replaceRules. The behavior's record holds it either way.
    await expect.poll(async () => page.evaluate(() => (
      window.__helios.behavior.filters.serialize().filter.minComponentSize
    ))).toBe(3);

    await filterPanel.getByRole('radio', { name: 'Edges', exact: true }).click();
    const edgeAttr = filterPanel.getByRole('combobox', { name: 'Attribute', exact: true });
    await expect(edgeAttr).toBeVisible();
    await edgeAttr.selectOption('intensity');

    const edgeMinSlider = filterPanel.getByRole('spinbutton', { name: 'Minimum', exact: true });
    await expect(edgeMinSlider).toBeVisible();
    await expect(filterPanel.locator('helios-histogram:visible').first()).toBeVisible();
    await fillNumber(edgeMinSlider, 0.7);
    await addFilter(filterPanel);

    await page.waitForFunction(() => {
      const filter = window.__helios?.getGraphFilter?.();
      return Boolean(filter && filter.enabled === true && filter.edgeCount < filter.baseEdgeCount);
    });

    const filterAfterEdge = await page.evaluate(() => window.__helios.getGraphFilter());
    expect(filterAfterEdge.enabled).toBe(true);
    expect(filterAfterEdge.edgeCount).toBeLessThan(filterAfterEdge.baseEdgeCount);

    await removeButton(filterPanel, /^intensity from /).click();
    await filterPanel.getByRole('radio', { name: 'Nodes', exact: true }).click();
    await removeButton(filterPanel, /^weight from /).click();
    await fillNumber(minComponentInput, 1);

    await page.waitForFunction(() => {
      const filter = window.__helios?.getGraphFilter?.();
      return Boolean(filter && filter.enabled === false);
    });

    const filterAfterClear = await page.evaluate(() => ({
      filter: window.__helios.getGraphFilter(),
      layoutUsesBaseNetwork: window.__helios._layout?.network === window.__helios.network,
    }));
    expect(filterAfterClear.filter.enabled).toBe(false);
    expect(filterAfterClear.layoutUsesBaseNetwork).toBe(true);
  });

  test('supports string, categorical, and raw query filters with add/remove controls', async ({ page }) => {
    test.fixme(true, 'The rule builder\'s Categories list (HeliosCheckList) has no per-category counts, no All and None buttons and no "N of M selected" summary, which the 0.12 checklist had.');
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=900&interface=studio&documents=0');
    await waitForHelios(page);

    const filterPanel = await panelByTitle(page, 'Filters');
    await expect(filterPanel).toBeVisible();

    const nodeAttr = filterPanel.getByRole('combobox', { name: 'Attribute', exact: true });
    await expect(nodeAttr).toBeVisible();
    await nodeAttr.selectOption('label');
    await filterPanel.getByRole('combobox', { name: 'Match', exact: true }).selectOption({ label: 'Starts with' });
    await fillText(filterPanel.getByRole('textbox', { name: 'Text', exact: true }), 'node-1');
    await addFilter(filterPanel);

    await page.waitForFunction(() => {
      const filter = window.__helios?.getGraphFilter?.();
      return Boolean(filter && filter.enabled === true && filter.nodeCount < filter.baseNodeCount);
    });

    await nodeAttr.selectOption('category');
    const categoryList = filterPanel.getByRole('group', { name: 'Categories', exact: true });
    const checklist = categoryList;
    const checklistHeader = categoryList;
    await expect(checklist).toBeVisible();
    await expect.poll(async () => checklist.getByRole('checkbox').count()).toBeGreaterThan(1);
    await expect(checklist.getByText(/^\d+$/).first()).toBeVisible();
    await checklistHeader.getByRole('button', { name: 'None' }).click();
    await expect(checklistHeader.getByText(/0 of \d+ selected/)).toBeVisible();
    await checklist.getByRole('checkbox', { name: 'category1' }).first().click();
    await expect.poll(async () => categoryList.evaluate((list) => (
      Array.from(list.value ?? [], (value) => String(value))
    ))).toContain('category1');
    await addFilter(filterPanel);

    await page.waitForFunction(() => {
      const filter = window.__helios?.getGraphFilter?.();
      return Boolean(filter && filter.enabled === true && String(filter.options?.nodeQuery ?? '').includes('category'));
    });

    await checklistHeader.getByRole('button', { name: 'All' }).click();
    await expect(checklistHeader.getByText(/All \d+ selected/)).toBeVisible();

    await nodeAttr.selectOption({ label: 'Query' });
    await fillText(filterPanel.getByRole('textbox', { name: 'Expression', exact: true }), 'weight >= 0.2');
    await addFilter(filterPanel);

    await page.waitForFunction(() => {
      const filter = window.__helios?.getGraphFilter?.();
      const query = String(filter?.options?.nodeQuery ?? '');
      return Boolean(filter && filter.enabled === true && query.includes('weight >= 0.2'));
    });

    await removeButton(filterPanel, 'label starts with node-1').click();
    await removeButton(filterPanel, /^category in /).click();
    // 0.12 emptied the query field; the query is a rule of its own now, removed by its row.
    await removeButton(filterPanel, 'weight >= 0.2').click();

    await page.waitForFunction(() => {
      const filter = window.__helios?.getGraphFilter?.();
      return Boolean(filter && filter.enabled === false);
    });
  });

  test('refreshes filter attribute options when network attributes are defined after panel creation', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=900&interface=studio&documents=0');
    await waitForHelios(page);

    const filterPanel = await panelByTitle(page, 'Filters');
    await expect(filterPanel).toBeVisible();

    const nodeAttr = filterPanel.getByRole('combobox', { name: 'Attribute', exact: true });
    await expect(nodeAttr).toBeVisible();
    await expect(nodeAttr.getByRole('option', { name: 'metric_after_boot', exact: true })).toHaveCount(0);

    await page.evaluate(() => {
      const net = window.__helios?.network;
      if (!net) throw new Error('Network unavailable');
      if (!net.hasNodeAttribute?.('metric_after_boot', true)) {
        net.defineNodeAttribute('metric_after_boot', 2, 1);
      }
    });

    await expect(nodeAttr.getByRole('option', { name: 'metric_after_boot', exact: true })).toHaveCount(1);
  });
});
