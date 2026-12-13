// The class names and attributes of 0.12 that the new components keep: docs/ui/spec/14_compatibility.md,
// section 10. compat-css-01: each kept class is on the element its row names, `data-theme` follows the theme, and a
// host style sheet written for 0.12 reaches the workspace, a panel, a row and a button. compat-css-02: the selector
// of the heliosweb.io validator and the selectors helios-desktop reads find their elements in an interface over a
// real Helios instance. That the library's own sheets do not select by these names is tests/ui-compat-css.test.js.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

// A host style sheet as a 0.12 page wrote it: each rule leaves a mark that getComputedStyle reads.
const HOST_SHEET = `
  .helios-ui[data-theme="light"] { --host-root: light; }
  .helios-ui[data-theme="dark"] { --host-root: dark; }
  .helios-ui-panel { --host-panel: panel; }
  .helios-ui-panel__header { --host-header: header; }
  .helios-ui-panel__title { text-transform: uppercase; }
  .helios-ui-panel__actions { --host-actions: actions; }
  .helios-ui-panel__body { --host-body: body; }
  .helios-ui-row { --host-row: row; }
  .helios-ui-label { --host-label: label; }
  .helios-ui-label__title { letter-spacing: 3px; }
  .helios-ui-button { --host-button: button; }
  .helios-ui-select { --host-select: select; }
  .helios-ui-number { --host-number: number; }
  .helios-ui-text { --host-text: text; }
`;

// An interface in a host element, with one panel of host content: a scope without a theme, a row with a mark, and
// the four controls whose 0.12 classes are kept.
async function mountInterface(page) {
  await openGallery(page);
  await page.evaluate(async (sheet) => {
    const { lib, stage } = window.__ui;
    const style = document.createElement('style');
    style.textContent = sheet;
    document.head.append(style);
    const host = document.createElement('div');
    Object.assign(host.style, { position: 'relative', flex: 'none', inlineSize: '900px', blockSize: '560px', overflow: 'hidden' });
    stage.append(host);
    lib.HeliosUI.deprecations = 'throw';
    const ui = new lib.HeliosUI({ preset: 'panels', container: host, theme: 'light' });
    ui.settings.register('lab.size', { type: 'number', default: 1, ui: { label: 'Sample size', controller: 'number' } });
    const el = (tag, props, ...children) => lib.createElement(document, tag, props, children);
    const content = el(lib.HeliosScope, { class: 'lab-scope' },
      el(lib.HeliosSetting, { key: 'lab.size' }),
      el(lib.HeliosSettingRow, { label: 'Pick' }, el(lib.HeliosSelect, { label: 'Pick', options: [['a', 'A'], ['b', 'B']], value: 'a' })),
      el(lib.HeliosSettingRow, { label: 'Name' }, el(lib.HeliosTextField, { label: 'Name', value: 'x' })),
      el(lib.HeliosButton, { label: 'Apply' }));
    window.__lab = { ui, host, content };
    ui.createPanel({ id: 'lab-panel', title: 'Lab', content, dock: 'top-right' });
    await ui.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, HOST_SHEET);
}

const frames = (page, count = 2) => page.evaluate((count) => new Promise((resolve) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
  step(count);
}), count);

test.describe('the class names and attributes of 0.12', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1200, height: 760 });
  });
  test.afterEach(() => watch.assertClean());

  test('compat-css-01: each kept class is on its element, data-theme follows the theme, and a host sheet of 0.12 reaches them', async ({ page }) => {
    await mountInterface(page);
    const read = () => page.evaluate(() => {
      const { ui, content } = window.__lab;
      const workspace = ui.element;
      const panel = content.closest('helios-panel');
      const header = panel.headerElement;
      const scope = content;
      const row = content.querySelector('helios-setting');
      const number = row.querySelector('helios-number-field');
      const select = content.querySelector('helios-select');
      const text = content.querySelector('helios-text-field');
      const button = content.querySelector(':scope > helios-button');
      const value = (element, name) => getComputedStyle(element).getPropertyValue(name).trim();
      return {
        workspace: [workspace.classList.contains('helios-ui'), workspace.getAttribute('data-theme'), value(workspace, '--host-root')],
        scope: [scope.classList.contains('helios-ui'), scope.getAttribute('data-theme'), value(scope, '--host-root')],
        panel: [panel.classList.contains('helios-ui-panel'), panel.getAttribute('data-panel-id'), value(panel, '--host-panel')],
        header: [header.classList.contains('helios-ui-panel__header'), value(header, '--host-header')],
        title: [header.titleElement.classList.contains('helios-ui-panel__title'), getComputedStyle(header.titleElement).textTransform, header.titleElement.textContent],
        actions: [header.actionsElement.classList.contains('helios-ui-panel__actions'), value(header.actionsElement, '--host-actions')],
        body: [panel.bodyElement.classList.contains('helios-ui-panel__body'), panel.bodyElement.contains(content), value(panel.bodyElement, '--host-body')],
        row: [row.classList.contains('helios-ui-row'), value(row, '--host-row')],
        label: [row.querySelector('.helios-setting-row__label').classList.contains('helios-ui-label'), value(row.querySelector('.helios-setting-row__label'), '--host-label')],
        labelTitle: [row.querySelector('.helios-setting-row__text').classList.contains('helios-ui-label__title'), getComputedStyle(row.querySelector('.helios-setting-row__text')).letterSpacing],
        button: [button.classList.contains('helios-ui-button'), value(button, '--host-button')],
        select: [select.classList.contains('helios-ui-select'), value(select, '--host-select')],
        number: [number.classList.contains('helios-ui-number'), value(number, '--host-number')],
        text: [text.classList.contains('helios-ui-text'), value(text, '--host-text')],
      };
    });
    expect(await read()).toEqual({
      workspace: [true, 'light', 'light'],
      scope: [true, 'light', 'light'],
      panel: [true, 'lab-panel', 'panel'],
      header: [true, 'header'],
      title: [true, 'uppercase', 'Lab'],
      actions: [true, 'actions'],
      body: [true, true, 'body'],
      row: [true, 'row'],
      label: [true, 'label'],
      labelTitle: [true, '3px'],
      button: [true, 'button'],
      select: [true, 'select'],
      number: [true, 'number'],
      text: [true, 'text'],
    });

    // The theme changes: the workspace and the scope inside it name the theme in effect, never 'auto'.
    await page.evaluate(() => window.__lab.ui.setTheme('dark'));
    await frames(page);
    const themed = () => page.evaluate(() => {
      const { ui, content } = window.__lab;
      return [ui.element.getAttribute('data-theme'), content.getAttribute('data-theme'), getComputedStyle(content).getPropertyValue('--host-root').trim()];
    });
    expect(await themed()).toEqual(['dark', 'dark', 'dark']);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() => window.__lab.ui.setTheme('auto'));
    await frames(page);
    expect(await themed()).toEqual(['light', 'light', 'light']);
    await page.emulateMedia({ colorScheme: 'dark' });
    await frames(page);
    expect(await themed()).toEqual(['dark', 'dark', 'dark']);

    // A scope with a theme of its own names its own theme.
    const own = await page.evaluate(async () => {
      const { content } = window.__lab;
      content.theme = 'light';
      await content.updateComplete;
      const first = content.getAttribute('data-theme');
      content.theme = '';
      await content.updateComplete;
      return [first, content.getAttribute('data-theme')];
    });
    expect(own).toEqual(['light', 'dark']);
  });

  test('data-panel-id holds the id a host gave, else the panel id, and follows the panel id', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const scope = new lib.HeliosScope();
      scope.theme = 'dark';
      stage.append(scope);
      const spec = (id) => ({ id, name: id, render({ body }) { body.append(id); } });
      const plain = lib.createElement(document, lib.HeliosPanel, { view: spec('lab.alpha') });
      const named = lib.createElement(document, lib.HeliosPanel, { view: spec('lab.beta'), dataset: { panelId: 'helios-ui-beta' } });
      scope.append(plain, named);
      await plain.updateComplete;
      await named.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const first = [plain.dataset.panelId, named.dataset.panelId, plain.matches('.helios-ui-panel[data-panel-id]')];
      plain.panelId = 'lab.gamma';
      named.panelId = 'lab.delta';
      await plain.updateComplete;
      await named.updateComplete;
      return [...first, plain.dataset.panelId, named.dataset.panelId];
    });
    expect(result).toEqual(['lab.alpha', 'helios-ui-beta', true, 'lab.gamma', 'helios-ui-beta']);
  });

  test('compat-css-02: the validator selector and the selectors helios-desktop reads find their elements over a real instance', async ({ page }) => {
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(() => window.__ui.create({}, { width: 1100, height: 700 }));
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'throw';
      const ui = new lib.HeliosUI({ helios, preset: 'studio', theme: 'light' });
      window.__lab = { ui };
      await ui.ready;
      ui.open('layout');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // The validator of heliosweb.io: every panel answers to .helios-ui-panel[data-panel-id].
      const panels = [...document.querySelectorAll('.helios-ui-panel[data-panel-id]')].map((panel) => panel.getAttribute('data-panel-id'));
      const all = document.querySelectorAll('helios-panel').length;
      // helios-desktop reads the theme from the root of the interface, and the parts of a dialog.
      const root = document.querySelector('.helios-ui[data-theme]');
      const answer = ui.dialogs.confirm({ heading: 'Remove', message: 'Remove the network?' });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const dialog = document.querySelector('.helios-ui-dialog');
      const parts = ['__title', '__body', '__actions'].map((part) => Boolean(dialog?.querySelector(`.helios-ui-dialog${part}`)));
      dialog.querySelector('.helios-ui-dialog__actions helios-button').click();
      const answered = await answer;
      return { panels, all, root: [root === ui.element, root?.getAttribute('data-theme')], parts, answered };
    });
    expect(result.panels).toContain('layout');
    expect(result.panels).toHaveLength(result.all);
    expect(result.root).toEqual([true, 'light']);
    expect(result.parts).toEqual([true, true, true]);
    expect(result.answered).toBe(false);
  });
});
