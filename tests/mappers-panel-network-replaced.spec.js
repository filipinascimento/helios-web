import { test, expect } from '@playwright/test';

async function waitForDiagnostics(page) {
  await page.waitForFunction(() => {
    const diag = window.__HELIOS_DIAGNOSTICS__;
    return diag && diag.ready;
  });
  await page.waitForFunction(() => Boolean(window.__heliosUI));
  await page.evaluate(() => window.__heliosUI.ready);
  return page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
}

function formatBrowserErrors(errors) {
  return errors.map((e) => {
    if (!e) return 'Unknown error';
    const message = String(e.message ?? e);
    const stack = e.stack ? `\n${e.stack}` : '';
    return `${message}${stack}`;
  }).join('\n\n');
}

// The Nodes tab of Mapping & style, with the colour channel in the channel editor.
async function ensureMappersPanelVisible(page) {
  const panel = page.locator('helios-panel[panel-id="mapping"]').first();
  await page.evaluate(() => {
    window.__heliosUI.open('mapping', { tab: 'nodes', params: { channel: 'color' } });
  });
  await expect(panel.getByRole('group', { name: 'Color mapping', exact: true })).toBeVisible();
  return panel;
}

// "Map with" (the 0.12 "Type"): a list when the source offers more than one method, else the name of the one it
// offers; none for a fixed value. The name of the method shown, or null.
const methodOf = (editor) => editor.evaluate((group) => {
  const row = [...group.querySelectorAll('helios-setting-row')].find((element) => element.labelText === 'Map with' && !element.closest('[hidden]'));
  if (!row) return null;
  const select = row.querySelector('select');
  return select ? select.selectedOptions[0]?.textContent.trim() ?? null : row.textContent.replace('Map with', '').trim();
});

test.describe('mappers panel', () => {
  test('remains usable after network replacement disposes old network', async ({ page }, testInfo) => {
    const errors = [];

    page.on('pageerror', (error) => {
      errors.push(error);
    });

    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      errors.push(new Error(`console.error: ${msg.text()}`));
    });

    await page.goto('/tests/fixtures/demo.html?renderer=webgl&nodes=50&layout=none&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.ready).toBe(true);

    await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));

    const panel = await ensureMappersPanelVisible(page);
    const editor = panel.getByRole('group', { name: 'Color mapping', exact: true });

    const domainInputsBefore = editor.getByRole('group', { name: 'Data domain' }).getByRole('spinbutton');
    await expect(domainInputsBefore).toHaveCount(2);
    const domainMaxBefore = await domainInputsBefore.nth(1).inputValue();
    expect(Number(domainMaxBefore)).toBeGreaterThanOrEqual(49);

    await page.evaluate(async () => {
      const HeliosNetwork = window.__helios?.network?.constructor;
      if (!HeliosNetwork?.create) throw new Error('Unable to access HeliosNetwork constructor');
      const network = await HeliosNetwork.create({ directed: false, initialNodes: 0 });
      const nodes = network.addNodes(32);
      const edges = [];
      for (let i = 0; i < nodes.length; i += 1) {
        edges.push([nodes[i], nodes[(i + 1) % nodes.length]]);
      }
      network.addEdges(edges);
      await window.__helios.replaceNetwork(network, { disposeOld: true, keepCamera: true });
    });

    await page.waitForFunction(() => window.__helios?.network?.nodeCount === 32);
    const domainInputsAfter = editor.getByRole('group', { name: 'Data domain' }).getByRole('spinbutton');
    await expect(domainInputsAfter).toHaveCount(2);
    await expect(domainInputsAfter.nth(1)).toHaveValue('31');
    // The refitted domain is written to the engine, as the 0.12 panel did.
    await expect.poll(() => page.evaluate(() => window.__helios.behavior.mappers.getChannelConfig('node', 'color')?.domain ?? null)).toEqual([0, 31]);

    const sourceSelect = editor.getByRole('combobox', { name: 'Source attribute', exact: true });
    const typeOf = () => page.evaluate(() => window.__helios.behavior.mappers.getChannelConfig('node', 'color')?.type ?? null);

    // A fixed value has no method: the rows of the value.
    await sourceSelect.selectOption({ label: 'Fixed value' });
    await expect.poll(() => methodOf(editor)).toBe(null);
    await expect(editor.getByText('Value', { exact: true })).toBeVisible();
    await expect.poll(typeOf).toBe('constant');

    await sourceSelect.selectOption({ label: 'color' });
    await expect.poll(() => methodOf(editor)).toBe('Passthrough');
    await expect.poll(typeOf).toBe('passthrough');

    await sourceSelect.selectOption({ label: 'Index' });
    await expect.poll(() => methodOf(editor)).toBe('Color scale');
    await expect.poll(typeOf).toBe('colormap');

    if (errors.length) {
      await testInfo.attach('browser-errors', {
        body: formatBrowserErrors(errors),
        contentType: 'text/plain',
      });
    }
    expect(errors, formatBrowserErrors(errors)).toHaveLength(0);
  });
});
