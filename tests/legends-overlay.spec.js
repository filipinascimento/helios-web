import { test, expect } from '@playwright/test';

async function waitForHelios(page) {
  await page.waitForFunction(() =>
    Boolean(window.__helios && window.__helios.ready && window.__HELIOS_DIAGNOSTICS__?.ready === true),
  );
}

async function readLegends(page) {
  return page.evaluate(() => {
    const groups = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-legends-layer .helios-legend'));
    return groups.map((group) => {
      const transform = group.getAttribute('transform') ?? '';
      const match = /translate\(([-0-9.]+),\s*([-0-9.]+)\)/.exec(transform);
      const box = group.getBBox();
      return {
        kind: group.dataset.legendKind ?? '',
        x: match ? Number(match[1]) : NaN,
        y: match ? Number(match[2]) : NaN,
        width: Number(box?.width ?? NaN),
        height: Number(box?.height ?? NaN),
      };
    });
  });
}

test.describe('legends overlay', () => {
  test('density scale stays against the right edge below the toolbar and clears it in a shorter view', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&mode=2d&nodes=32');
    await waitForHelios(page);
    await page.evaluate(() => {
      document.querySelector('#app').style.width = '310px';
      window.__helios.density({ enabled: true, property: 'Uniform' });
      window.__helios.legends({ showDensity: true, showNodeColor: false });
    });
    for (const height of [390, 280, 390]) {
      await page.locator('#app').evaluate((app, h) => { app.style.height = h + 'px'; }, height);
      await expect.poll(() => page.evaluate((h) => {
        const legend = document.querySelector('.helios-legend[data-legend-kind="density"]')?.getBoundingClientRect();
        const toolbar = document.querySelector('.helios-quick-controls .helios-canvas-toolbar__column')?.getBoundingClientRect();
        const view = document.querySelector('.helios-layer-svg')?.getBoundingClientRect();
        if (!legend || !toolbar || view?.height !== h) return false;
        return h === 390
          ? legend.top > toolbar.bottom && view.right - legend.right < 30
          : legend.top < toolbar.bottom && legend.right <= toolbar.left && toolbar.left - legend.right < 30;
      }, height)).toBe(true);
    }
  });

  test('a legend is a group named by its title, and the outline copy of each text is not read', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&mode=2d&nodes=32');
    await waitForHelios(page);
    await page.evaluate(() => {
      window.__helios.density({ enabled: true, property: 'Uniform' });
      window.__helios.legends({ showDensity: true, showNodeColor: true, titles: { nodeColor: 'Node colour', density: 'Density of nodes' } });
      window.__helios.requestRender();
    });
    await expect(page.locator('.helios-legend[data-legend-kind="nodeColor"]')).toHaveCount(1);
    await expect(page.locator('.helios-legend[data-legend-kind="density"]')).toHaveCount(1);
    const read = await page.evaluate(() => [...document.querySelectorAll('.helios-legends-layer .helios-legend')].map((legend) => {
      const texts = [...legend.querySelectorAll('text')];
      const said = texts.filter((text) => text.getAttribute('aria-hidden') !== 'true').map((text) => text.textContent);
      const hidden = texts.filter((text) => text.getAttribute('aria-hidden') === 'true');
      return {
        kind: legend.dataset.legendKind,
        role: legend.getAttribute('role'),
        name: legend.getAttribute('aria-label'),
        said,
        // Every hidden text is an outline (it has a stroke) and stands just before the text it repeats.
        outlines: hidden.map((text) => [text.hasAttribute('stroke'), text.nextElementSibling?.textContent === text.textContent, text.nextElementSibling?.getAttribute('aria-hidden')]),
      };
    }));
    expect(read.map((legend) => [legend.kind, legend.role, legend.name]).sort()).toEqual([
      ['density', 'group', 'Density of nodes'],
      ['nodeColor', 'group', 'Node colour'],
    ]);
    for (const legend of read) {
      expect(legend.said.length, legend.kind).toBeGreaterThan(1);
      // With the outline on (the default) each text is drawn twice and read once.
      expect(legend.outlines.length, legend.kind).toBe(legend.said.length);
      expect(legend.outlines.every(([stroke, same, next]) => stroke && same && next !== 'true'), legend.kind).toBe(true);
    }
    // What the browser gives assistive technology: one group of that name, each text in it once.
    for (const legend of read) {
      const group = page.getByRole('group', { name: legend.name, exact: true });
      await expect(group).toHaveCount(1);
      expect((await group.ariaSnapshot()).trim(), legend.kind).toBe(`- group "${legend.name}": ${legend.said.join(' ')}`);
    }
  });

  test('continuous legend ramps preserve the native colormap between ticks', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&mode=2d&nodes=32&interface=studio');
    await waitForHelios(page);
    await page.evaluate(() => window.__heliosUI?.ready);

    await page.evaluate(async () => {
      // The palette picker of the interface (the 0.12 colormap picker), showing the colormap of each step.
      const picker = document.createElement('helios-palette-picker');
      picker.value = 'cmasher:prinsenvlag';
      window.__legendColormapPicker = { element: picker, setValue: (value) => { picker.value = value; } };
      document.body.appendChild(window.__legendColormapPicker.element);
      window.__helios.legends({ showNodeColor: false, continuousHeight: 256 });
    });

    for (const [kind, colormap] of [
      ['density', 'cmasher:prinsenvlag'],
      ['density', 'cmasher:iceburn'],
      ['nodeColor', 'CET_L08-NeonBurst'],
    ]) {
      await page.evaluate(({ kind, colormap }) => {
        const helios = window.__helios;
        window.__legendColormapPicker.setValue(colormap);
        if (kind === 'density') {
          helios.density({
            enabled: true,
            property: '_helios_visuals_size',
            compareProperty: 'Uniform',
            comparisonMode: 'logRatio',
            logRatioZScore: true,
            logRatioColormap: colormap,
          });
        } else {
          helios.densityEnabled(false);
          helios.nodeMapper.channel('color').from('$index').colormap(colormap, { domain: [0, 31] }).done();
          helios.legends({ showNodeColor: true });
        }
      }, { kind, colormap });

      await page.waitForFunction(async ({ kind, colormap }) => {
        const bar = document.querySelector(`.helios-legend[data-legend-kind="${kind}"] rect[fill^="url("]`);
        const id = /#([^)]*)/.exec(bar?.getAttribute('fill') ?? '')?.[1];
        const gradient = document.getElementById(id);
        const { colormapToInterpolator } = await import('/src/colors/colormaps.js');
        const firstColor = colormapToInterpolator(colormap)(0).slice(0, 3)
          .map((value) => Math.round(value * 255));
        return gradient?.firstElementChild?.getAttribute('stop-color')?.includes(firstColor.join(', '));
      }, { kind, colormap });
      await page.screenshot({ path: `test-results/native-legend-${kind}-${colormap.replace(':', '-')}.png` });

      const error = await page.evaluate(async ({ kind, colormap }) => {
        const legend = document.querySelector(`.helios-legend[data-legend-kind="${kind}"]`);
        const bar = legend?.querySelector('rect[fill^="url("]');
        const id = /#([^)]*)/.exec(bar.getAttribute('fill'))?.[1];
        const gradient = document.getElementById(id);
        const { colormapToInterpolator } = await import('/src/colors/colormaps.js');
        const interpolate = colormapToInterpolator(colormap);

        // Rasterize the exact gradient produced by the visible native legend.
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', '16');
        svg.setAttribute('height', '256');
        const defs = document.createElementNS(svg.namespaceURI, 'defs');
        defs.appendChild(gradient.cloneNode(true));
        svg.appendChild(defs);
        const rect = document.createElementNS(svg.namespaceURI, 'rect');
        rect.setAttribute('width', '16');
        rect.setAttribute('height', '256');
        rect.setAttribute('fill', bar.getAttribute('fill'));
        svg.appendChild(rect);
        const image = new Image();
        image.src = `data:image/svg+xml;base64,${btoa(new XMLSerializer().serializeToString(svg))}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 256;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const errors = [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875].map((t) => {
          const y = 255 - Math.round(t * 255);
          const actual = context.getImageData(8, y, 1, 1).data;
          const expected = interpolate(1 - (y + 0.5) / 256).slice(0, 3)
            .map((value) => Math.round(value * 255));
          return Math.max(...expected.map((value, index) => Math.abs(value - actual[index])));
        });
        return {
          maxError: Math.max(...errors),
          midpoint: gradient.querySelector('stop[offset="50%"]')?.getAttribute('stop-color'),
        };
      }, { kind, colormap });
      expect(error.maxError, `${colormap} native legend ramp`).toBeLessThanOrEqual(3);
      if (colormap === 'cmasher:iceburn') expect(error.midpoint).toBe('rgba(0, 0, 0, 1)');
    }
    await page.screenshot({ path: 'test-results/native-legend-colormap.png' });
  });

  test('renders default node color legend and keeps density legend inside the dock-adjusted view', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=800&interface=studio&documents=0');
    await waitForHelios(page);
    await page.waitForFunction(() => Boolean(window.__heliosUI));
    await page.evaluate(() => window.__heliosUI.ready);

    await page.waitForFunction(() => {
      const legends = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-legends-layer .helios-legend'));
      return legends.some((el) => el.dataset.legendKind === 'nodeColor');
    });

    await expect(page.locator('svg.helios-layer-svg .helios-legends-layer [data-legend-frame="true"]')).toHaveCount(0);

    await page.evaluate(() => {
      window.__helios.density({ enabled: true, property: 'weight' });
      window.__helios.requestRender();
    });

    await page.waitForFunction(() => {
      const legends = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-legends-layer .helios-legend'));
      return legends.some((el) => el.dataset.legendKind === 'density');
    });

    const legends = await readLegends(page);
    const densityLegend = legends.find((entry) => entry.kind === 'density');
    expect(densityLegend).toBeTruthy();

    const metrics = await page.evaluate(() => ({
      width: window.__helios.size.width,
      // What the workspace tells the engine its docks cover.
      insets: window.__heliosUI.insets,
    }));
    expect(densityLegend.x + densityLegend.width).toBeLessThanOrEqual(metrics.width - metrics.insets.right + 1);
  });

  test('legend visibility can be toggled from the legends panel', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=800&interface=studio&documents=0');
    await waitForHelios(page);
    await page.waitForFunction(() => Boolean(window.__heliosUI));
    // The Legends section of Mapping & style, as a panel of its own.
    await page.evaluate(async () => {
      await window.__heliosUI.ready;
      window.__heliosUI.open('legends');
    });

    await page.waitForFunction(() => {
      const legends = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-legends-layer .helios-legend'));
      return legends.length > 0;
    });

    const legendsPanel = page.locator('helios-panel').filter({ has: page.getByRole('heading', { name: 'Legends', exact: true }) }).first();
    await expect(legendsPanel).toBeVisible();

    const visibleRow = legendsPanel.getByRole('switch', { name: 'Show legends', exact: true });
    await visibleRow.click();

    await page.waitForFunction(() => {
      const legends = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-legends-layer .helios-legend'));
      return legends.length === 0;
    });
  });
});
