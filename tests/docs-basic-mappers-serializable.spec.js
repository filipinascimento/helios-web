import { test, expect } from '@playwright/test';

test.describe('docs main app mappers', () => {
  test.describe.configure({ mode: 'serial', timeout: 90000 });

  const demoUrl = '/?nodes=500&mode=3d&edgeTransparency=weighted&renderer=webgl&session=0&interface=studio&documents=0';

  // The Nodes tab of Mapping & style, with the colour channel in the channel editor.
  async function openNodeColor(page) {
    await page.evaluate(async () => {
      await window.__heliosUI.ready;
      window.__heliosUI.open('mapping', { tab: 'nodes', params: { channel: 'color' } });
    });
    const panel = page.locator('helios-panel[panel-id="mapping"]').first();
    await expect(panel).toBeVisible();
    return panel;
  }

  // "Map with" (the 0.12 "Type"): the methods the source offers, a list when there are more than one, else the name
  // of the one. [the method shown, every method offered].
  const methodsOf = (editor) => editor.evaluate((group) => {
    const row = [...group.querySelectorAll('helios-setting-row')].find((element) => element.labelText === 'Map with' && !element.closest('[hidden]'));
    if (!row) return [null, []];
    const select = row.querySelector('select');
    if (!select) {
      const name = row.textContent.replace('Map with', '').trim();
      return [name, [name]];
    }
    return [select.selectedOptions[0]?.textContent.trim() ?? null, [...select.options].map((option) => option.textContent.trim())];
  });

  test('node color starts as a serializable colormap mapper', async ({ page }) => {
    await page.goto(demoUrl);

    await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
    await page.waitForFunction(() => Boolean(window.__heliosUI));

    const panel = await openNodeColor(page);

    const typeRow = panel.getByRole('group', { name: 'Color mapping', exact: true });
    await expect(typeRow.getByText('Map with', { exact: true })).toBeVisible();
    await expect.poll(async () => (await methodsOf(typeRow))[0]).toBe('Color scale');

    const typeOptions = (await methodsOf(typeRow))[1];
    expect(typeOptions).toEqual(['Color scale']);
  });

  test('node color mapper shows a numeric domain histogram', async ({ page }) => {
    await page.goto(demoUrl);

    await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
    await page.waitForFunction(() => Boolean(window.__heliosUI));

    const panel = await openNodeColor(page);

    const attributeRow = panel.getByRole('group', { name: 'Color mapping', exact: true });
    const attributeSelect = attributeRow.getByRole('combobox', { name: 'Source attribute', exact: true });
    await expect(attributeSelect).toBeVisible();
    await attributeSelect.selectOption({ label: 'weight' });

    // The distribution drawn behind the interval of "Data domain".
    await expect(attributeRow.locator('helios-histogram').filter({ visible: true }).first()).toBeVisible();
  });

  test('main app does not override Helios internal mapper defaults', async ({ page }) => {
    await page.goto(demoUrl);

    await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
    await page.waitForFunction(() => Boolean(window.__heliosUI));

    const defaults = await page.evaluate(() => {
      const mappers = window.__helios?.behavior?.mappers;
      return {
        nodeSize: mappers?.getSerializedChannelConfig?.('node', 'size') ?? null,
        edgeWidth: mappers?.getSerializedChannelConfig?.('edge', 'width') ?? null,
        edgeOpacity: mappers?.getSerializedChannelConfig?.('edge', 'opacity') ?? null,
      };
    });

    expect(defaults.nodeSize).toMatchObject({ type: 'constant', value: 8 });
    expect(defaults.nodeSize.attributes ?? null).not.toBe('weight');
    expect(defaults.edgeWidth).toMatchObject({ type: 'constant', value: 1 });
    expect(defaults.edgeOpacity).toMatchObject({ type: 'constant', value: 1 });
  });
});
