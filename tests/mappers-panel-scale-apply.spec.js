import { test, expect } from '@playwright/test';

function panelById(page, id) {
  return page.locator(`.helios-ui-panel[data-panel-id="${id}"]`).first();
}

async function waitForHelios(page) {
  await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
}

async function ensurePanelVisible(page, id) {
  const panel = panelById(page, id);
  if (await panel.isVisible()) return panel;
  await page.evaluate((panelId) => {
    const behavior = window.__helios?.behavior?.interface;
    behavior?.openControlsSurface?.();
    behavior?.activateControl?.(panelId);
  }, id);
  await expect(panel).toBeVisible();
  return panel;
}

test.describe('mappers panel', () => {
  test('repairs stale categorical ranges when switching node size back to scale', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=120&mappers=1');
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

    const panel = await ensurePanelVisible(page, 'helios-ui-mappers');

    const channelSelect = panel.locator('select').first();
    await channelSelect.selectOption({ label: 'Size' });

    const attributeSelect = panel.locator('.helios-ui-row', {
      has: page.locator('.helios-ui-label__title', { hasText: 'Attribute' }),
    }).locator('select').first();
    await attributeSelect.selectOption('$index');

    const typeSelect = panel.locator('.helios-ui-row', {
      has: page.locator('.helios-ui-label__title', { hasText: 'Type' }),
    }).locator('select').first();
    await expect(typeSelect).toHaveValue('linear');

    const rangeInputs = panel.locator('.helios-ui-row', {
      has: page.locator('.helios-ui-label__title', { hasText: 'Range' }),
    }).locator('input[type="number"]:visible');
    await expect(rangeInputs).toHaveCount(2);
    await expect(rangeInputs.nth(0)).toHaveValue('1');
    await expect(rangeInputs.nth(1)).toHaveValue('20');

    const applyButton = panel.getByRole('button', { name: 'Apply' }).first();
    await expect(applyButton).toBeEnabled();
    await applyButton.click();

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
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=60&mappers=1');
    await waitForHelios(page);

    const panel = await ensurePanelVisible(page, 'helios-ui-mappers');
    const attributeSelect = panel.locator('.helios-ui-row', {
      has: page.locator('.helios-ui-label__title', { hasText: 'Attribute' }),
    }).locator('select').first();
    const typeSelect = panel.locator('.helios-ui-row', {
      has: page.locator('.helios-ui-label__title', { hasText: 'Type' }),
    }).locator('select').first();

    await expect(attributeSelect).toHaveValue('$index');
    await expect(typeSelect).toHaveValue('colormap');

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

    await expect(attributeSelect).toHaveValue('panel_class');
    await expect(typeSelect).toHaveValue('categorical');
    await expect(panel.getByText('Others')).toBeVisible();
  });

  test('maps category labels to node shapes from the Mappers panel', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=8&mappers=1');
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
    const panel = await ensurePanelVisible(page, 'helios-ui-mappers');
    await panel.locator('select').first().selectOption({ label: 'Shape' });
    const fixedShape = panel.getByRole('combobox', { name: 'Node shape', exact: true });
    await expect(fixedShape).toHaveValue('circle');
    await fixedShape.selectOption('triangle');
    const apply = panel.getByRole('button', { name: 'Apply', exact: true }).filter({ visible: true });
    await apply.click();
    await expect.poll(() => page.evaluate(() => window.__helios.renderer.graphLayer.renderNodeShape)).toBe('triangle');
    const source = panel.locator('.helios-ui-row').filter({ has: page.getByText('Attribute', { exact: true }) });
    await source.locator('select').first().selectOption('group');
    await expect(panel.getByRole('table', { name: 'Category assignments' })).toBeVisible();
    await panel.getByRole('combobox', { name: 'Alpha', exact: true }).selectOption('star');
    await panel.getByRole('combobox', { name: 'Beta', exact: true }).selectOption('square');
    await apply.click();
    const config = await page.evaluate(() => window.__helios.behavior.mappers.getChannelConfig('node', 'shape'));
    expect(config.attributes).toBe('group');
    expect(config.range).toEqual(expect.arrayContaining(['star', 'square']));
    await source.locator('select').first().selectOption('score');
    const ranges = panel.getByRole('table', { name: 'Range assignments' });
    await ranges.getByLabel('Upper bound for range 1').fill('3');
    await ranges.getByLabel('Shape for range 2').selectOption('star');
    await apply.click();
    const threshold = await page.evaluate(() => window.__helios.behavior.mappers.getChannelConfig('node', 'shape'));
    expect(threshold).toMatchObject({ type: 'threshold', domain: [3], range: ['circle', 'star'] });
  });
});
