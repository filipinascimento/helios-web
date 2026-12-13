// The `helios-panel` element as the 0.12 guide uses it: docs/ui/spec/14_compatibility.md, section 7 ("The element")
// and section 10. compat-page-04: the standalone example of the guide (docs/UI.md, "Use <helios-panel> standalone")
// renders a themed panel with its content. The panel is made and filled through `bodyEl` before it is in the page,
// inside a `div.helios-ui` with `data-theme`, and takes the theme of that element.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

test.describe('the helios-panel element of 0.12', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1000, height: 700 });
  });
  test.afterEach(() => watch.assertClean());

  test('compat-page-04: the standalone helios-panel example of the guide renders a themed panel with its content', async ({ page }) => {
    // The system is dark: what is light comes from the element around the panel.
    await openGallery(page, { colorScheme: 'dark' });
    const read = () => page.evaluate(() => {
      const { lib } = window.__ui;
      const { uiRoot, panel } = window.__lab;
      const light = lib.resolveTheme('light').tokens;
      const dark = lib.resolveTheme('dark').tokens;
      const fg = getComputedStyle(panel).getPropertyValue('--helios-ui-fg').trim();
      const box = panel.getBoundingClientRect();
      const text = [...panel.bodyEl.childNodes].map((node) => node.textContent).join('');
      return {
        theme: fg === light.fg ? 'light' : fg === dark.fg ? 'dark' : fg,
        root: uiRoot.getAttribute('data-theme'),
        color: getComputedStyle(panel).color === getComputedStyle(uiRoot).color,
        heading: panel.headerElement.titleElement.textContent,
        text,
        shown: box.width > 0 && box.height > 0 && panel.bodyEl.getBoundingClientRect().height > 0,
        inside: panel.contains(panel.bodyEl) && panel.bodyEl === panel.bodyElement,
        classes: [panel.classList.contains('helios-ui-panel'), panel.bodyEl.classList.contains('helios-ui-panel__body'), Boolean(panel.querySelector('.helios-ui-panel__header .helios-ui-panel__title'))],
      };
    });

    await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      lib.defineHeliosUI();
      // The guide's example, word for word apart from the two calls that are now defineHeliosUI() and the styles
      // every element adopts when it is attached.
      const uiRoot = document.createElement('div');
      uiRoot.className = 'helios-ui';
      uiRoot.dataset.theme = 'light';
      stage.appendChild(uiRoot);

      const panel = document.createElement('helios-panel');
      panel.setAttribute('heading', 'My Panel');
      panel.style.left = '16px';
      panel.style.top = '16px';

      panel.bodyEl.appendChild(document.createTextNode('Hello!'));
      uiRoot.appendChild(panel);
      window.__lab = { uiRoot, panel };
      await panel.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    expect(await read()).toEqual({
      theme: 'light',
      root: 'light',
      color: true,
      heading: 'My Panel',
      text: 'Hello!',
      shown: true,
      inside: true,
      classes: [true, true, true],
    });

    // The host changes the theme of its root: the panel follows, with no call.
    await page.evaluate(() => { window.__lab.uiRoot.dataset.theme = 'dark'; });
    expect((await read()).theme).toBe('dark');

    // Inside a scope, the scope's theme wins over the host's root around it.
    const scoped = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const { uiRoot, panel } = window.__lab;
      uiRoot.dataset.theme = 'light';
      const scope = new lib.HeliosScope();
      scope.theme = 'dark';
      uiRoot.append(scope);
      scope.append(panel);
      await panel.updateComplete;
      return getComputedStyle(panel).getPropertyValue('--helios-ui-fg').trim() === lib.resolveTheme('dark').tokens.fg;
    });
    expect(scoped).toBe(true);
  });
});
