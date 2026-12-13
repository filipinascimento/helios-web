import { test, expect } from '@playwright/test';

function panelById(page, id) {
  return page.locator(`helios-panel[panel-id="${id}"]`).first();
}

async function waitForHelios(page) {
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready && window.__heliosUI);
  await page.evaluate(() => window.__heliosUI.ready);
}

// The Nodes tab of Mapping & style.
async function ensurePanelVisible(page, id) {
  const panel = panelById(page, id);
  await page.evaluate((panelId) => {
    window.__heliosUI.open(panelId, { tab: 'nodes' });
  }, id);
  await expect(panel.getByRole('tab', { name: 'Nodes', exact: true })).toHaveAttribute('aria-selected', 'true');
  return panel;
}

// The channel chosen on the mapping board, and its editor.
async function chooseChannel(panel, name) {
  await panel.getByRole('button', { name: `${name} channel`, exact: true }).click();
  const editor = panel.getByRole('group', { name: `${name} mapping`, exact: true });
  await expect(editor).toBeVisible();
  return editor;
}

// The value of a HeliosSelect (its native options carry labels, not values), and the text of what it shows.
const valueOf = (locator) => locator.evaluate((input) => input.closest('helios-select').value);
const expectValue = (locator, value) => expect.poll(() => valueOf(locator)).toEqual(value);
// "Map with" (the 0.12 "Type"): a list when the source offers more than one method, else the name of the one it
// offers. The name of the method shown.
const methodOf = (editor) => editor.evaluate((group) => {
  const row = [...group.querySelectorAll('helios-setting-row')].find((element) => element.labelText === 'Map with' && !element.closest('[hidden]'));
  if (!row) return null;
  const select = row.querySelector('select');
  return select ? select.selectedOptions[0]?.textContent.trim() ?? null : row.textContent.replace('Map with', '').trim();
});

test.describe('mappers panel', () => {
  test('repairs stale categorical ranges when switching node size back to scale', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=120&interface=studio&size=1300x800');
    await waitForHelios(page);

    await page.evaluate(() => {
      window.__mappersBehaviorCalls = [];
      const behavior = window.__helios?.behavior?.mappers;
      const original = behavior?.setChannelConfig?.bind(behavior);
      behavior.setChannelConfig = function setChannelConfigSpy(mode, channel, config) {
        window.__mappersBehaviorCalls.push({
          mode,
          channel,
          type: config?.type ?? config?.mode ?? null,
          attributes: config?.attributes ?? null,
        });
        return original(mode, channel, config);
      };
    });

    await page.evaluate(() => {
      const mapper = window.__helios?.nodeMapper?.defaultMapper;
      if (!mapper) throw new Error('Node mapper unavailable');
      mapper.setChannel('size', {
        name: 'size',
        type: 'categorical',
        attributes: 'bogus_category',
        domain: [0, 1, 2],
        range: [4, 8, 12],
      });
    });

    const panel = await ensurePanelVisible(page, 'mapping');

    const editor = await chooseChannel(panel, 'Size');

    const attributeSelect = editor.getByRole('combobox', { name: 'Source attribute', exact: true });
    await attributeSelect.selectOption({ label: 'Index' });

    await expect.poll(() => methodOf(editor)).toBe('Scale');

    const rangeInputs = editor.getByRole('group', { name: 'Output range' }).getByRole('spinbutton');
    await expect(rangeInputs).toHaveCount(2);
    await expect(rangeInputs.nth(0)).toHaveValue('1');
    await expect(rangeInputs.nth(1)).toHaveValue('20');

    // The channel editor of the view writes each change as it is made: there is no Apply button.

    await expect.poll(async () => page.evaluate(() => window.__mappersBehaviorCalls.at(-1) ?? null)).toEqual({
      mode: 'node',
      channel: 'size',
      type: 'linear',
      attributes: '$index',
    });

    await expect.poll(async () => page.evaluate(() => {
      const cfg = window.__helios?.nodeMapper?.defaultMapper?.getChannel?.('size');
      return cfg
        ? {
            type: cfg.type ?? cfg.mode ?? null,
            attributes: cfg.attributes ?? null,
            range: Array.isArray(cfg.range) ? [...cfg.range] : null,
          }
        : null;
    })).toEqual({
      type: 'linear',
      attributes: '$index',
      range: [1, 20],
    });
  });

  test('refreshes open editor when mapper changes externally', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=60&interface=studio&size=1300x800');
    await waitForHelios(page);

    const panel = await ensurePanelVisible(page, 'mapping');
    const editor = panel.getByRole('group', { name: 'Color mapping', exact: true });
    const attributeSelect = editor.getByRole('combobox', { name: 'Source attribute', exact: true });

    await expectValue(attributeSelect, 'index');
    await expect.poll(() => methodOf(editor)).toBe('Color scale');

    await page.evaluate(() => {
      const helios = window.__helios;
      const network = helios?.network;
      if (!network) throw new Error('Network unavailable');
      network.defineNodeAttribute('panel_class', 0, 1);
      const labels = ['Alpha', 'Beta', 'Gamma'];
      for (let i = 0; i < network.nodeCount; i += 1) {
        network.setNodeStringAttribute('panel_class', i, labels[i % labels.length]);
      }
      network.categorizeNodeAttribute('panel_class', { sortOrder: 'natural' });
      helios.behavior.mappers.setChannelConfig('node', 'color', {
        type: 'categorical',
        attributes: 'panel_class',
        domain: [0, 1, 2],
        range: ['#1f77b4ff', '#ff7f0eff', '#2ca02cff'],
        defaultValue: '#888888ff',
        meta: {
          categorical: {
            palette: 'category18',
            preferScheme: true,
          },
        },
      });
    });

    await expectValue(attributeSelect, 'attribute:panel_class');
    await expect.poll(() => methodOf(editor)).toBe('Categories');
    await editor.getByText('Category assignments', { exact: true }).first().click();
    await expect(editor.getByText('Other values', { exact: true })).toBeVisible();
  });

  test('maps category labels to node shapes from the Mappers panel', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=8&interface=studio&size=1300x800');
    await waitForHelios(page);
    await page.evaluate(async () => {
      const helios = window.__helios;
      await helios.ready;
      const network = helios.network;
      network.defineNodeAttribute('group', 0, 1);
      network.defineNodeAttribute('score', network.getNodeAttributeInfo('_helios_visuals_position').type, 1);
      for (let id = 0; id < network.nodeCount; id += 1) {
        network.setNodeStringAttribute('group', id, id % 2 ? 'Alpha' : 'Beta');
      }
      network.categorizeNodeAttribute('group');
    });
    const panel = await ensurePanelVisible(page, 'mapping');
    const editor = await chooseChannel(panel, 'Shape');
    const fixedShape = editor.getByRole('combobox', { name: 'Value', exact: true });
    await expectValue(fixedShape, 'circle');
    await fixedShape.selectOption({ label: 'Triangle' });
    // Written as it is chosen: there is no Apply button.
    await expect.poll(() => page.evaluate(() => window.__helios.renderer.graphLayer.renderNodeShape)).toBe('triangle');
    const source = editor.getByRole('combobox', { name: 'Source attribute', exact: true });
    await source.selectOption({ label: 'group' });
    await editor.getByText('Category assignments', { exact: true }).first().click();
    await expect(editor.getByRole('group', { name: 'Category assignments' })).toBeVisible();
    await editor.getByRole('combobox', { name: 'Alpha', exact: true }).selectOption({ label: 'Star' });
    await editor.getByRole('combobox', { name: 'Beta', exact: true }).selectOption({ label: 'Square' });
    await expect.poll(async () => (await page.evaluate(() => window.__helios.behavior.mappers.getChannelConfig('node', 'shape')))?.range ?? []).toEqual(expect.arrayContaining(['star', 'square']));
    const config = await page.evaluate(() => window.__helios.behavior.mappers.getChannelConfig('node', 'shape'));
    expect(config.attributes).toBe('group');
    expect(config.range).toEqual(expect.arrayContaining(['star', 'square']));
    await source.selectOption({ label: 'score' });
    const ranges = editor.getByRole('group', { name: 'Range assignments' });
    const bound = ranges.getByRole('spinbutton', { name: 'Upper bound 1' });
    await bound.fill('3');
    await bound.press('Enter');
    await ranges.getByRole('combobox', { name: 'Above last bound' }).selectOption({ label: 'Star' });
    await expect.poll(() => page.evaluate(() => window.__helios.behavior.mappers.getChannelConfig('node', 'shape'))).toMatchObject({ type: 'threshold', domain: [3], range: ['circle', 'star'] });
    const threshold = await page.evaluate(() => window.__helios.behavior.mappers.getChannelConfig('node', 'shape'));
    expect(threshold).toMatchObject({ type: 'threshold', domain: [3], range: ['circle', 'star'] });
  });
});
