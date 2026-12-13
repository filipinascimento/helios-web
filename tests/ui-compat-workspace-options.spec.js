// The workspace properties that two deprecated options of 0.12 become: docs/ui/spec/14_compatibility.md, section 4.
// `persistenceIndicators: false` is `marks: false` (no setting mark is drawn), and `labelColumn` sets
// `--helios-ui-label-col` on the workspace (docs/ui/spec/04_settings.md, section 7).
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

// An interface with one panel of host content: two settings rows, one of them changed.
async function mountInterface(page) {
  await openGallery(page);
  await page.evaluate(async () => {
    const { lib, stage } = window.__ui;
    const host = document.createElement('div');
    Object.assign(host.style, { position: 'relative', flex: 'none', inlineSize: '900px', blockSize: '560px', overflow: 'hidden' });
    stage.append(host);
    lib.HeliosUI.deprecations = 'throw';
    const ui = new lib.HeliosUI({ preset: 'panels', container: host });
    for (const key of ['lab.size', 'lab.depth']) ui.settings.register(key, { type: 'number', default: 1, ui: { label: key, controller: 'number' } });
    ui.settings.set('lab.size', 4);
    const el = (tag, props, ...children) => lib.createElement(document, tag, props, children);
    const content = el('div', { class: 'lab-content' }, el(lib.HeliosSetting, { key: 'lab.size' }), el(lib.HeliosSetting, { key: 'lab.depth' }));
    window.__lab = { ui, content };
    ui.createPanel({ id: 'lab-panel', title: 'Lab', content, dock: 'top-right', width: 360 });
    await ui.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

const frames = (page, count = 2) => page.evaluate((count) => new Promise((resolve) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
  step(count);
}), count);

// The marks of the two rows: [shown, state] each.
const marks = (page) => page.evaluate(() => [...window.__lab.content.querySelectorAll('helios-setting-mark')].map((mark) => {
  const style = getComputedStyle(mark);
  return [style.display !== 'none' && style.visibility === 'visible', mark.state];
}));

test.describe('the workspace options of 0.12', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1200, height: 760 });
  });
  test.afterEach(() => watch.assertClean());

  test('marks: false draws no setting mark in the workspace, and true draws them again', async ({ page }) => {
    await mountInterface(page);
    expect(await marks(page)).toEqual([[true, 'changed'], [false, 'default']]);

    await page.evaluate(() => { window.__lab.ui.element.marks = false; });
    await frames(page);
    const off = await page.evaluate(() => [...window.__lab.content.querySelectorAll('helios-setting-mark')].map((mark) => [
      getComputedStyle(mark).display, mark.hidden, mark.hasAttribute('tabindex'), mark.getAttribute('aria-hidden'),
    ]));
    expect(off).toEqual([['none', true, false, 'true'], ['none', true, false, 'true']]);
    // A change while the marks are off draws nothing; the marks read the store again when they come back.
    await page.evaluate(() => window.__lab.ui.settings.set('lab.depth', 3));
    await frames(page);
    expect((await marks(page)).map(([shown]) => shown)).toEqual([false, false]);

    await page.evaluate(() => { window.__lab.ui.element.marks = true; });
    await frames(page);
    expect(await marks(page)).toEqual([[true, 'changed'], [true, 'changed']]);
  });

  test('labelColumn sets the label track of every row, a number is pixels, and null removes it', async ({ page }) => {
    await mountInterface(page);
    const widths = () => page.evaluate(() => ({
      property: window.__lab.ui.element.style.getPropertyValue('--helios-ui-label-col'),
      attribute: window.__lab.ui.element.getAttribute('label-column'),
      labels: [...window.__lab.content.querySelectorAll('.helios-setting-row__label')].map((label) => Math.round(label.getBoundingClientRect().width)),
    }));
    const start = await widths();
    expect(start.property).toBe('');
    expect(start.labels[0]).toBe(start.labels[1]);

    await page.evaluate(() => { window.__lab.ui.element.labelColumn = '160px'; });
    await frames(page);
    expect(await widths()).toEqual({ property: '160px', attribute: '160px', labels: [160, 160] });

    await page.evaluate(() => { window.__lab.ui.element.labelColumn = 120; });
    await frames(page);
    expect(await widths()).toEqual({ property: '120px', attribute: '120px', labels: [120, 120] });

    await page.evaluate(() => { window.__lab.ui.element.labelColumn = null; });
    await frames(page);
    expect(await widths()).toEqual({ property: '', attribute: null, labels: start.labels });
  });
});
