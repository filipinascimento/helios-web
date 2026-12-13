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

// The Mapping & style panel.
async function ensureMappersPanelVisible(page) {
  const panel = page.locator('helios-panel[panel-id="mapping"]').first();
  await page.evaluate(() => {
    window.__heliosUI.open('mapping', { tab: 'nodes' });
  });
  await expect(panel).toBeVisible();
  return panel;
}

test.describe('mappers panel', () => {
  test('allows applying edge node passthrough endpoint changes', async ({ page }, testInfo) => {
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

    const edgesTab = panel.getByRole('tab', { name: 'Edges', exact: true });
    await expect(edgesTab).toBeVisible();
    await edgesTab.click();

    // The colour channel, chosen on the mapping board of the edges.
    await panel.getByRole('button', { name: 'Color channel', exact: true }).click();
    const editor = panel.getByRole('group', { name: 'Color mapping', exact: true });
    await expect(editor).toBeVisible();

    const endpointsSelect = editor.getByRole('radiogroup', { name: 'Endpoints' });
    await expect(endpointsSelect.getByRole('radio')).toHaveText(['Both', 'Source', 'Target']);

    // The channel editor of the view writes each change as it is made: there is no Apply button.
    await endpointsSelect.getByRole('radio', { name: 'Source', exact: true }).click();
    await endpointsSelect.getByRole('radio', { name: 'Target', exact: true }).click();

    const readColorChannel = async () => page.evaluate(() => {
      const helios = window.__helios;
      const nodeMapper = helios?.nodeMapper?.toCombinedMapper?.() ?? null;
      const edgeMapper = helios?.edgeMapper?.toCombinedMapper?.({ nodeMapper }) ?? null;
      const channel = edgeMapper?.getChannel?.('color') ?? null;
      if (!channel) throw new Error('Missing edge color channel');
      return {
        type: channel.type ?? null,
        nodeAttribute: channel.nodeAttribute ?? null,
        attributes: Array.isArray(channel.attributes) ? Array.from(channel.attributes) : [],
        endpoints: channel.endpoints ?? null,
      };
    });

    const isNodeSourced = (channel) => {
      if (channel?.nodeAttribute) return true;
      return channel?.attributes?.some((value) => typeof value === 'string' && value.startsWith('@node.')) ?? false;
    };

    const initial = await readColorChannel();
    expect(initial).toBeTruthy();

    await endpointsSelect.getByRole('radio', { name: 'Source', exact: true }).click();
    await expect.poll(async () => (await readColorChannel()).endpoints).toBe('source');
    const afterSource = await readColorChannel();
    expect(['nodeAttribute', 'nodeToEdge']).toContain(afterSource.type);
    expect(isNodeSourced(afterSource)).toBe(true);
    expect(afterSource.endpoints).toBe('source');

    await endpointsSelect.getByRole('radio', { name: 'Target', exact: true }).click();
    await expect.poll(async () => (await readColorChannel()).endpoints).toBe('destination');
    const afterTarget = await readColorChannel();
    expect(['nodeAttribute', 'nodeToEdge']).toContain(afterTarget.type);
    expect(isNodeSourced(afterTarget)).toBe(true);
    expect(afterTarget.endpoints).toBe('destination');

    if (errors.length) {
      await testInfo.attach('browser-errors', {
        body: formatBrowserErrors(errors),
        contentType: 'text/plain',
      });
    }
    expect(errors, formatBrowserErrors(errors)).toHaveLength(0);
  });
});
