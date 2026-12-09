import { test, expect } from '@playwright/test';
import { AttributeType } from 'helios-network';

const expectedColorsByLabel = {
  Engineering: '#ff6b6bff',
  Humanities: '#ffd43bff',
  'Life Sciences': '#51cf66ff',
  Other: '#adb5bdff',
};

function hexToNormalizedRgba(hex) {
  const value = hex.replace('#', '');
  return [0, 2, 4, 6].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16) / 255);
}

async function waitForMappedColor(page) {
  const expected = hexToNormalizedRgba(expectedColorsByLabel.Engineering);
  await expect.poll(() => page.evaluate((expected) => {
    const network = window.__helios.network;
    return network.withBufferAccess(() => {
      const firstId = network.nodeIndices[0];
      const colors = network.getNodeAttributeBuffer('_helios_visuals_color')?.view;
      return expected.every((channel, i) => Math.abs(colors?.[firstId * 4 + i] - channel) < 1e-5);
    }, { nodeIndices: true });
  }, expected), { timeout: 30_000 }).toBe(true);
}

test.describe('UI-free categorical color example', () => {
  test('categorizes strings and renders the requested custom colors', async ({ page }) => {
    await page.goto('/docs/examples/categorical-colors-no-ui/?renderer=webgl');
    await page.waitForFunction(() => Boolean(
      window.__helios?.ready
      && window.__categoricalColorExample?.colorApplied,
    ));

    await waitForMappedColor(page);

    const value = await page.evaluate(() => {
      const helios = window.__helios;
      const example = window.__categoricalColorExample;
      const network = helios.network;
      let categoryCodes = [];
      let renderedColors = [];

      network.withBufferAccess(() => {
        const indices = network.nodeIndices;
        const categoryView = network.getNodeAttributeBuffer('group').view;
        const colorView = network.getNodeAttributeBuffer('_helios_visuals_color')?.view;
        categoryCodes = Array.from(indices, (id) => categoryView[id]);
        renderedColors = Array.from(indices, (id) => (
          colorView ? Array.from(colorView.slice(id * 4, id * 4 + 4)) : []
        ));
      }, { nodeIndices: true });

      return {
        categoryCodes,
        categoryEntries: example.categoryEntries,
        groups: example.groups,
        mapper: helios.behavior.mappers.getSerializedChannelConfig('node', 'color'),
        renderedColors,
        type: network.getNodeAttributeInfo('group')?.type,
      };
    });

    expect(value.mapper).toMatchObject({
      type: 'categorical',
      attributes: 'group',
    });
    expect(value.type).toBe(AttributeType.Category);
    expect(value.renderedColors).toHaveLength(value.groups.length);
    const labelById = new Map(value.categoryEntries.map(({ id, label }) => [id, label]));
    expect(value.mapper.domain).toEqual(value.categoryEntries.map(({ id }) => id));
    expect(value.mapper.range).toEqual(
      value.categoryEntries.map(({ label }) => expectedColorsByLabel[label]),
    );
    expect(value.categoryCodes.map((id) => labelById.get(id))).toEqual(value.groups);

    for (let i = 0; i < value.renderedColors.length; i += 1) {
      const expected = hexToNormalizedRgba(expectedColorsByLabel[value.groups[i]]);
      expect(value.renderedColors[i]).toHaveLength(4);
      for (let channel = 0; channel < 4; channel += 1) {
        expect(value.renderedColors[i][channel]).toBeCloseTo(expected[channel], 5);
      }
    }

    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(page.locator('.example-legend__item')).toHaveCount(4);
    await expect(page.locator('.helios-ui-panel')).toHaveCount(0);
    await expect(page.locator('.helios-quick-controls')).toHaveCount(0);
    await expect(page.locator('.helios-label-layer text')).toHaveCount(0);
  });

  test('renders the same categorical mapper through WebGPU @webgpu', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/docs/examples/categorical-colors-no-ui/');
    await page.waitForFunction(() => Boolean(
      window.__helios?.ready
      && window.__categoricalColorExample?.colorApplied,
    ), null, { timeout: 60000 });
    await waitForMappedColor(page);

    const value = await page.evaluate(() => {
      const helios = window.__helios;
      const network = helios.network;
      let firstColor = [];
      network.withBufferAccess(() => {
        const firstId = network.nodeIndices[0];
        const colors = network.getNodeAttributeBuffer('_helios_visuals_color')?.view;
        firstColor = colors ? Array.from(colors.slice(firstId * 4, firstId * 4 + 4)) : [];
      }, { nodeIndices: true });
      return {
        firstColor,
        mapper: helios.behavior.mappers.getSerializedChannelConfig('node', 'color'),
        renderer: helios.renderer?.device?.type ?? helios.renderer?.constructor?.name ?? '',
      };
    });

    expect(value.renderer.toLowerCase()).toContain('webgpu');
    expect(value.mapper).toMatchObject({ type: 'categorical', attributes: 'group' });
    const expected = hexToNormalizedRgba(expectedColorsByLabel.Engineering);
    expect(value.firstColor).toHaveLength(4);
    for (let channel = 0; channel < 4; channel += 1) {
      expect(value.firstColor[channel]).toBeCloseTo(expected[channel], 5);
    }
  });
});
