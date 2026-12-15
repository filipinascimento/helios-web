import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

// Mounts an element built in the page inside a new scope. `build` gets `{ lib, el, scope, settings }`.
async function mountCustom(page, build, { size = 'pointer', settings = {} } = {}) {
  await openGallery(page);
  await page.evaluate(async ({ build, size, settings }) => {
    const ui = window.__ui;
    const { lib } = ui;
    const store = new lib.MemorySettings(settings);
    const scope = new lib.HeliosScope();
    scope.settings = store;
    scope.theme = 'dark';
    if (size === 'touch') scope.setAttribute('data-touch', '');
    const el = (tag, props, ...children) => lib.createElement(document, tag, props, children);
    // eslint-disable-next-line no-new-func
    const element = await new Function('context', `return (${build})(context);`)({ lib, el, scope, settings: store });
    scope.append(element);
    ui.stage.append(scope);
    Object.assign(ui, { scope, element, settings: store });
    await element.updateComplete;
  }, { build: build.toString(), size, settings });
}

const box = (page, selector = null) => page.evaluate((selector) => {
  const element = selector ? window.__ui.element.querySelector(selector) : window.__ui.element;
  const rect = element.getBoundingClientRect();
  return { width: rect.width, height: rect.height, left: rect.left, right: rect.right, top: rect.top };
}, selector);

test.describe('controls: buttons', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-button-01: 25 pixels high with a pointer, at least 36 in touch mode', async ({ page }) => {
    await openGallery(page, { component: 'button', state: 'default' });
    expect((await box(page)).height).toBe(25);
    await openGallery(page, { component: 'button', state: 'default', size: 'touch' });
    expect((await box(page)).height).toBeGreaterThanOrEqual(36);
  });

  test('controls-button-02: Enter and Space press once each; a disabled or busy button does nothing', async ({ page }) => {
    await openGallery(page, { component: 'button', state: 'default' });
    await page.evaluate(() => {
      window.presses = 0;
      document.addEventListener('helios-press', () => { window.presses += 1; });
    });
    const button = page.getByRole('button', { name: 'Run layout' });
    await button.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    expect(await page.evaluate(() => window.presses)).toBe(2);
    await button.click();
    expect(await page.evaluate(() => window.presses)).toBe(3);

    for (const state of ['disabled', 'busy']) {
      await openGallery(page, { component: 'button', state });
      const result = await page.evaluate(() => {
        let presses = 0;
        let clicks = 0;
        const { element } = window.__ui;
        document.addEventListener('helios-press', () => { presses += 1; });
        document.addEventListener('click', () => { clicks += 1; });
        element.click();
        for (const key of ['Enter', ' ']) element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        return { presses, clicks, disabled: element.getAttribute('aria-disabled'), busy: element.getAttribute('aria-busy'), tabIndex: element.tabIndex };
      });
      expect(result.presses, state).toBe(0);
      // A blocked button swallows the click, so a listener further out does not act on it.
      expect(result.clicks, state).toBe(0);
      // A busy button stays in the tab order, so focus is not lost while it works.
      if (state === 'busy') expect(result).toMatchObject({ busy: 'true', disabled: 'false', tabIndex: 0 });
      else expect(result).toMatchObject({ disabled: 'true', tabIndex: -1 });
    }
  });

  test('controls-button-03: with pressed, activation toggles aria-pressed', async ({ page }) => {
    await openGallery(page, { component: 'button', state: 'toggle' });
    const button = page.getByRole('button', { name: 'Pin' });
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await button.focus();
    await page.keyboard.press('Space');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    // A plain button has no pressed state at all.
    await openGallery(page, { component: 'button', state: 'default' });
    expect(await page.evaluate(() => window.__ui.element.hasAttribute('aria-pressed'))).toBe(false);
  });

  test('controls-button-04: a button with a command follows the command', async ({ page }) => {
    await mountCustom(page, ({ lib, el, scope }) => {
      const listeners = new Set();
      window.command = {
        enabled: false,
        ran: [],
        change(enabled) {
          this.enabled = enabled;
          for (const listener of listeners) listener();
        },
      };
      lib.provide(scope, 'commands', {
        enabled: () => window.command.enabled,
        run: (id) => window.command.ran.push(id),
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      });
      return el(lib.HeliosButton, { label: 'Run layout', command: 'layout.run' });
    });
    const button = page.getByRole('button', { name: 'Run layout' });
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await page.evaluate(() => window.__ui.element.click());
    expect(await page.evaluate(() => window.command.ran)).toEqual([]);
    await page.evaluate(() => window.command.change(true));
    await expect(button).toHaveAttribute('aria-disabled', 'false');
    await button.click();
    expect(await page.evaluate(() => window.command.ran)).toEqual(['layout.run']);
    await page.evaluate(() => window.command.change(false));
    await expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  test('a button shows an icon and keeps its own content', async ({ page }) => {
    await openGallery(page, { component: 'button', state: 'primary' });
    expect(await page.evaluate(() => {
      const { element } = window.__ui;
      return { icon: element.querySelector('svg.helios-icon')?.dataset.icon, text: element.textContent.trim(), variant: element.dataset.variant };
    })).toEqual({ icon: 'layout-run', text: 'Run force layout', variant: 'primary' });
    await openGallery(page, { component: 'button', state: 'content' });
    await expect(page.getByRole('button', { name: 'Save now' })).toBeVisible();
    expect(await page.evaluate(() => window.__ui.element.querySelector('strong')?.textContent)).toBe('now');
  });

  test('a row button fills its line, and its caption describes it without being part of its name', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el('div', { style: { inlineSize: '330px' } },
      el(lib.HeliosButton, { variant: 'row', label: 'Reset arrangement', caption: 'Restore the default positions' }),
      el(lib.HeliosButton, { variant: 'row', label: 'Undo arrangement' })));
    const reset = page.getByRole('button', { name: 'Reset arrangement', exact: true });
    await expect(reset).toHaveAccessibleDescription('Restore the default positions');
    await expect(page.getByRole('button', { name: 'Undo arrangement', exact: true })).toHaveAccessibleDescription('');
    const read = () => page.evaluate(() => [...window.__ui.element.children].map((button) => {
      const box = button.getBoundingClientRect();
      const label = button.querySelector('.helios-button__label').getBoundingClientRect();
      const caption = button.querySelector('.helios-button__caption');
      return {
        width: Math.round(box.width),
        tall: box.height >= 36,
        label: Math.round(label.left - box.left) <= 5,
        caption: caption ? [caption.textContent, Math.round(box.right - caption.getBoundingClientRect().right) <= 5] : null,
        described: button.getAttribute('aria-describedby') === (caption?.id ?? null),
      };
    }));
    expect(await read()).toEqual([
      { width: 330, tall: true, label: true, caption: ['Restore the default positions', true], described: true },
      { width: 330, tall: true, label: true, caption: null, described: true },
    ]);
    // The caption comes and goes with the property; the element is made once.
    expect(await page.evaluate(async () => {
      const [first, second] = window.__ui.element.children;
      const before = first.querySelector('.helios-button__caption');
      first.caption = 'Open';
      second.caption = 'New';
      await first.updateComplete;
      await second.updateComplete;
      const out = [first.querySelector('.helios-button__caption') === before, before.textContent, second.querySelector('.helios-button__caption').textContent, second.lastElementChild.className];
      first.caption = '';
      await first.updateComplete;
      out.push(first.querySelector('.helios-button__caption'), first.hasAttribute('aria-describedby'));
      return out;
    })).toEqual([true, 'Open', 'New', 'helios-button__caption', null, false]);
    // Pressed as any button.
    const pressed = page.evaluate(() => new Promise((resolve) => window.__ui.element.children[1].addEventListener('helios-press', () => resolve(true), { once: true })));
    await page.getByRole('button', { name: 'Undo arrangement', exact: true }).click();
    expect(await pressed).toBe(true);
  });

  test('controls-iconbutton-01: found by its label, with no visible text unless text is set', async ({ page }) => {
    await openGallery(page, { component: 'icon-button', state: 'header' });
    await expect(page.getByRole('button', { name: 'Close panel' })).toBeVisible();
    expect(await page.evaluate(() => window.__ui.element.innerText.trim())).toBe('');
    await openGallery(page, { component: 'icon-button', state: 'text' });
    await expect(page.getByRole('button', { name: 'Switch to three dimensions' })).toBeVisible();
    expect(await page.evaluate(() => window.__ui.element.innerText.trim())).toBe('3D');
    await openGallery(page, { component: 'icon-button', state: 'expanded' });
    await expect(page.getByRole('button', { name: 'More actions' })).toHaveAttribute('aria-expanded', 'true');
  });

  test('controls-iconbutton-02: 27 in a header, 35 as a tool, 39 as a tool in touch mode', async ({ page }) => {
    await openGallery(page, { component: 'icon-button', state: 'header' });
    expect(await box(page)).toMatchObject({ width: 27, height: 27 });
    await openGallery(page, { component: 'icon-button', state: 'tool' });
    expect(await box(page)).toMatchObject({ width: 35, height: 35 });
    await openGallery(page, { component: 'icon-button', state: 'tool', size: 'touch' });
    expect(await box(page)).toMatchObject({ width: 39, height: 39 });
    await openGallery(page, { component: 'icon-button', state: 'header', size: 'touch' });
    expect((await box(page)).height).toBeGreaterThanOrEqual(36);
  });

  test('controls-iconbutton-03: keyboard focus shows the tooltip and Escape hides it', async ({ page }) => {
    await openGallery(page, { component: 'icon-button', state: 'header' });
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Close panel' })).toBeFocused();
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText('Close panel');
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
    // The button keeps its name without the tooltip, and has no native title.
    expect(await page.evaluate(() => window.__ui.element.hasAttribute('title'))).toBe(false);
  });

  test('an icon button without a label is refused', async ({ page }) => {
    await openGallery(page);
    const message = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const scope = new lib.HeliosScope();
      stage.append(scope);
      const button = new lib.HeliosIconButton();
      button.icon = 'close';
      // An error thrown while an element connects is reported to the window, not to the caller.
      let reported = null;
      window.addEventListener('error', (event) => {
        reported = event.message;
        event.preventDefault();
      }, { once: true });
      scope.append(button);
      await new Promise((resolve) => { setTimeout(resolve, 50); });
      return reported;
    });
    expect(message).toMatch(/needs a label/);
    watch.errors.splice(0);
  });
});

test.describe('controls: mode switch', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-modeswitch-02: at least 72 by 27, and 36 high in touch mode', async ({ page }) => {
    await openGallery(page, { component: 'mode-switch', state: 'off' });
    let size = await box(page);
    expect(size.width).toBeGreaterThanOrEqual(72);
    expect(size.height).toBeGreaterThanOrEqual(27);
    expect(size.height).toBeLessThan(36);
    await openGallery(page, { component: 'mode-switch', state: 'off', size: 'touch' });
    size = await box(page);
    expect(size.width).toBeGreaterThanOrEqual(72);
    expect(size.height).toBeGreaterThanOrEqual(36);
  });

  test('controls-modeswitch-03: two quick presses with a slow store apply both, in order', async ({ page }) => {
    await openGallery(page, { component: 'mode-switch', state: 'bound' });
    await page.evaluate(() => {
      const { settings, element } = window.__ui;
      window.writes = [];
      window.busy = 0;
      const set = settings.set.bind(settings);
      settings.set = (key, value, options) => new Promise((resolve) => {
        setTimeout(() => {
          window.writes.push(value);
          set(key, value, options);
          resolve();
        }, 200);
      });
      new MutationObserver((records) => {
        for (const record of records) {
          if (record.oldValue !== 'true' && element.getAttribute('aria-busy') === 'true') window.busy += 1;
        }
      }).observe(element, { attributes: true, attributeFilter: ['aria-busy'], attributeOldValue: true });
    });
    const control = page.getByRole('switch', { name: /^Dimension, / });
    await control.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    await expect(control).toHaveAttribute('aria-busy', 'true');
    await expect(control).not.toHaveAttribute('aria-busy', 'true', { timeout: 3000 });
    const result = await page.evaluate(() => ({
      writes: window.writes,
      busy: window.busy,
      stored: window.__ui.settings.get('demo.dimension'),
      value: window.__ui.element.value,
      checked: window.__ui.element.getAttribute('aria-checked'),
    }));
    expect(result.writes).toEqual(['3d', '2d']);
    expect(result.busy).toBe(1);
    expect(result.stored).toBe('2d');
    expect(result.value).toBe('2d');
    expect(result.checked).toBe('false');
  });

  test('controls-modeswitch-04: a rejected change returns the thumb to the applied option', async ({ page }) => {
    await openGallery(page, { component: 'mode-switch', state: 'bound' });
    await page.evaluate(() => {
      const { settings, element } = window.__ui;
      window.failures = [];
      element.addEventListener('helios-error', (event) => window.failures.push(event.detail.error.message));
      settings.set = () => new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('the layout could not change')), 60);
      });
    });
    const control = page.getByRole('switch', { name: /^Dimension, / });
    await control.click();
    await expect(control).toHaveAttribute('aria-checked', 'true');
    await expect(control).toHaveAttribute('aria-checked', 'false', { timeout: 3000 });
    await expect(control).not.toHaveAttribute('aria-busy', 'true');
    expect(await page.evaluate(() => ({ failures: window.failures, value: window.__ui.element.value, shown: window.__ui.element.dataset.shown }))).toEqual({
      failures: ['the layout could not change'],
      value: '2d',
      shown: 'off',
    });
  });

  test('controls-modeswitch-06: arrows, Home and End select; the name is "label, option"', async ({ page }) => {
    await openGallery(page, { component: 'mode-switch', state: 'off' });
    const value = () => page.evaluate(() => window.__ui.element.value);
    // The name says what "on" means: the label, then the second option.
    const control = page.getByRole('switch', { name: 'Dimension, 3D', exact: true });
    await expect(control).toHaveAttribute('aria-checked', 'false');
    await control.focus();
    await page.keyboard.press('ArrowRight');
    expect(await value()).toBe('3d');
    await expect(control).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('ArrowRight');
    expect(await value(), 'the second option stays at the end').toBe('3d');
    await page.keyboard.press('ArrowLeft');
    expect(await value()).toBe('2d');
    await page.keyboard.press('End');
    expect(await value()).toBe('3d');
    await page.keyboard.press('Home');
    expect(await value()).toBe('2d');
    await page.keyboard.press('Enter');
    expect(await value()).toBe('3d');
    await page.keyboard.press('Space');
    expect(await value()).toBe('2d');
    // The description says what each state selects, after the hint when the switch has one.
    await expect(control).toHaveAttribute('aria-description', 'Off selects 2D. On selects 3D.');
    await page.evaluate(async () => {
      window.__ui.element.hint = 'How many dimensions the layout has.';
      await window.__ui.element.updateComplete;
    });
    await expect(control).toHaveAttribute('aria-description', 'How many dimensions the layout has. Off selects 2D. On selects 3D.');
    await expect(control).toHaveAccessibleDescription('How many dimensions the layout has. Off selects 2D. On selects 3D.');
    await page.evaluate(async () => {
      window.__ui.element.hint = '';
      await window.__ui.element.updateComplete;
    });
    await expect(control).toHaveAttribute('aria-description', 'Off selects 2D. On selects 3D.');
  });

  test('a mode switch bound to a key takes its options and label from the entry', async ({ page }) => {
    await openGallery(page, { component: 'mode-switch', state: 'bound' });
    const control = page.getByRole('switch', { name: 'Dimension, 3D', exact: true });
    await expect(control).toBeVisible();
    expect(await page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-mode-switch__option')].map((option) => option.textContent))).toEqual(['2D', '3D']);
    await control.click();
    expect(await page.evaluate(() => window.__ui.settings.get('demo.dimension'))).toBe('3d');
    await expect(control).toHaveAttribute('data-state', 'changed');
    await page.evaluate(() => window.__ui.settings.set('demo.dimension', '2d'));
    await expect(control).toHaveAttribute('aria-checked', 'false');
    // The key still has an override, although it equals the default: the mark stays until a reset.
    await expect(control).toHaveAttribute('data-state', 'changed');
    await page.evaluate(() => window.__ui.settings.reset('demo.dimension'));
    await expect(control).toHaveAttribute('data-state', 'default');
  });
});

test.describe('controls: segmented and select', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-segmented-01: one tab stop; arrows move selection and focus together and wrap', async ({ page }) => {
    await openGallery(page, { component: 'segmented', state: 'default' });
    const checked = () => page.evaluate(() => {
      const { element } = window.__ui;
      return {
        value: element.value,
        focused: document.activeElement?.textContent.trim(),
        inside: element.contains(document.activeElement),
        stops: [...element.querySelectorAll('[role="radio"]')].filter((radio) => radio.tabIndex === 0).length,
      };
    });
    // Something to tab to after the group: a text input, which every engine reaches with Tab.
    await page.evaluate(() => {
      const after = document.createElement('input');
      after.id = 'after';
      window.__ui.stage.append(after);
    });
    await page.keyboard.press('Tab');
    expect(await checked()).toEqual({ value: 'Auto labels', focused: 'Auto labels', inside: true, stops: 1 });
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id), 'the group is one tab stop').toBe('after');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('ArrowRight');
    expect(await checked()).toEqual({ value: 'All labels', focused: 'All labels', inside: true, stops: 1 });
    await page.keyboard.press('ArrowDown');
    expect((await checked()).value).toBe('Hidden');
    await page.keyboard.press('ArrowRight');
    expect(await checked(), 'the end wraps to the start').toEqual({ value: 'Auto labels', focused: 'Auto labels', inside: true, stops: 1 });
    await page.keyboard.press('ArrowLeft');
    expect((await checked()).value, 'the start wraps to the end').toBe('Hidden');
    await page.keyboard.press('Home');
    expect((await checked()).value).toBe('Auto labels');
    await page.keyboard.press('End');
    expect((await checked()).value).toBe('Hidden');
  });

  test('controls-segmented-01: arrows follow the direction of the text', async ({ page }) => {
    await openGallery(page, { component: 'segmented', state: 'default', dir: 'rtl' });
    await page.getByRole('radio', { name: 'Auto labels' }).focus();
    await page.keyboard.press('ArrowLeft');
    expect(await page.evaluate(() => window.__ui.element.value)).toBe('All labels');
  });

  test('controls-segmented-02: a radio group found by name, with exactly one radio checked', async ({ page }) => {
    await openGallery(page, { component: 'segmented', state: 'default' });
    const group = page.getByRole('radiogroup', { name: 'Visibility' });
    await expect(group).toBeVisible();
    await expect(group.getByRole('radio')).toHaveCount(3);
    await expect(group.getByRole('radio', { checked: true })).toHaveCount(1);
    await group.getByRole('radio', { name: 'Hidden' }).click();
    await expect(group.getByRole('radio', { checked: true })).toHaveCount(1);
    await expect(group.getByRole('radio', { name: 'Hidden' })).toHaveAttribute('aria-checked', 'true');
    // A group with no label is named by its options.
    await openGallery(page, { component: 'segmented', state: 'unnamed' });
    await expect(page.getByRole('radiogroup', { name: 'World / Camera' })).toBeVisible();
  });

  test('controls-segmented-02: a disabled option is skipped', async ({ page }) => {
    await openGallery(page, { component: 'segmented', state: 'icons' });
    await page.getByRole('radio', { name: 'SVG' }).click();
    await page.keyboard.press('ArrowRight');
    expect(await page.evaluate(() => window.__ui.element.value), 'PDF is disabled, so the next is PNG').toBe('png');
    await page.evaluate(() => window.__ui.element.querySelector('[aria-disabled="true"]').click());
    expect(await page.evaluate(() => window.__ui.element.value)).toBe('png');
  });

  test('controls-segmented-01: a group that is given its options after it was drawn is one tab stop too, and none while disabled', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosSegmented, { label: 'Coordinates' }));
    const stops = () => page.evaluate(() => {
      const { element } = window.__ui;
      return [element, ...element.querySelectorAll('*')].filter((node) => node.tabIndex >= 0).map((node) => node.getAttribute('role'));
    });
    // With no option the group itself takes the focus.
    expect(await stops()).toEqual(['radiogroup']);
    await page.evaluate(async () => {
      window.__ui.element.options = ['XYZ', 'Angles'];
      await window.__ui.element.updateComplete;
    });
    expect(await stops(), 'the selected segment is the stop, not the group around it').toEqual(['radio']);
    await page.evaluate(async () => {
      window.__ui.element.disabled = true;
      await window.__ui.element.updateComplete;
    });
    expect(await stops()).toEqual([]);
  });

  test('the tooltip of a segment is its description too, unless it repeats the name of the segment', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosSegmented, {
      label: 'Coordinates',
      options: [
        { value: 'xyz', label: 'XYZ', hint: 'Cartesian components (X, Y, Z)' },
        { value: 'angles', label: 'Az·El', ariaLabel: 'Azimuth and elevation', hint: 'Azimuth and elevation' },
        { value: 'none', label: 'None' },
      ],
    }));
    const radios = page.getByRole('radio');
    await expect(radios.nth(0)).toHaveAttribute('aria-description', 'Cartesian components (X, Y, Z)');
    await expect(radios.nth(1)).not.toHaveAttribute('aria-description');
    await expect(radios.nth(2)).not.toHaveAttribute('aria-description');
    // The focus shows the same text.
    await page.keyboard.press('Tab');
    await expect(radios.nth(0)).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveText('Cartesian components (X, Y, Z)');
  });

  test('controls-segmented-03: three long options fit a 120 pixel container', async ({ page }) => {
    await openGallery(page, { component: 'segmented', state: 'narrow' });
    const size = await box(page);
    expect(size.width).toBeLessThanOrEqual(120);
    expect(await page.evaluate(() => window.__ui.element.scrollWidth <= window.__ui.element.clientWidth + 1)).toBe(true);
  });

  test('controls-segmented-05: options that do not fit in one row take more rows and no word is broken; a word wider than the control is', async ({ page }) => {
    // Where each option is, and in how many pieces each of its words is drawn.
    const read = () => page.evaluate(() => {
      const control = window.__ui.element.querySelector('.helios-segmented__option').parentElement;
      const box = control.getBoundingClientRect();
      const options = [...control.querySelectorAll('.helios-segmented__option')].map((option) => {
        const rect = option.getBoundingClientRect();
        const text = option.querySelector('.helios-segmented__label').firstChild;
        const pieces = [];
        for (const match of text.data.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(text, match.index);
          range.setEnd(text, match.index + match[0].length);
          pieces.push(new Set([...range.getClientRects()].map((piece) => Math.round(piece.top))).size);
        }
        return { top: Math.round(rect.top), left: rect.left, right: rect.right, pieces, cut: option.scrollWidth > option.clientWidth + 1 };
      });
      return { left: box.left, right: box.right, width: box.width, options };
    });
    await mountCustom(page, ({ lib, el }) => el('div', { style: { inlineSize: '125px' } },
      el(lib.HeliosSegmented, { label: 'Visibility', options: ['Off', 'Auto', 'Selected only'], value: 'Auto' })));
    await expect(page.getByRole('radio', { name: 'Selected only' })).toBeVisible();
    let state = await read();
    expect(state.width).toBeLessThanOrEqual(125);
    // Two rows: the two short options, then the long one, which is as wide as the control inside its border.
    expect(state.options.map((option) => option.top)).toEqual([state.options[0].top, state.options[0].top, state.options[2].top]);
    expect(state.options[2].top).toBeGreaterThan(state.options[0].top);
    expect(Math.abs(state.options[2].left - state.left - 1)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(state.right - state.options[2].right - 1)).toBeLessThanOrEqual(0.5);
    expect(state.options.flatMap((option) => option.pieces)).toEqual([1, 1, 1, 1]);
    expect(state.options.some((option) => option.cut)).toBe(false);
    // One word that is wider than the control: it is broken, and nothing of it is cut off.
    await mountCustom(page, ({ lib, el }) => el('div', { style: { inlineSize: '90px' } },
      el(lib.HeliosSegmented, { label: 'Visibility', options: ['Supercalifragilistic', 'B'], value: 'B' })));
    await expect(page.getByRole('radio', { name: 'Supercalifragilistic' })).toBeVisible();
    state = await read();
    expect(state.width).toBeLessThanOrEqual(90);
    expect(state.options[0].pieces[0]).toBeGreaterThan(1);
    expect(state.options.some((option) => option.cut)).toBe(false);
  });

  test('controls-select-01: 26 pixels high with a pointer, 34 in touch mode', async ({ page }) => {
    await openGallery(page, { component: 'select', state: 'default' });
    expect((await box(page, '.helios-select__input')).height).toBe(26);
    await openGallery(page, { component: 'select', state: 'default', size: 'touch' });
    expect((await box(page, '.helios-select__input')).height).toBe(34);
    expect((await box(page)).height).toBeGreaterThanOrEqual(36);
  });

  test('controls-select-02: choosing among numeric options writes a number', async ({ page }) => {
    await openGallery(page, { component: 'select', state: 'numeric' });
    const select = page.getByRole('combobox', { name: 'Supersampling' });
    const shown = () => page.evaluate(() => window.__ui.element.querySelector('select').selectedOptions[0].textContent);
    expect(await shown()).toBe('2×');
    await select.selectOption({ label: '4×' });
    expect(await shown()).toBe('4×');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.samples'))).toBe(4);
    expect(await page.evaluate(() => window.__ui.element.value)).toBe(4);
  });

  test('controls-select-03: a value absent from the options is shown and kept until another is chosen', async ({ page }) => {
    await openGallery(page, { component: 'select', state: 'unknown' });
    const select = page.getByRole('combobox', { name: 'Blending' });
    const shown = () => page.evaluate(() => {
      const input = window.__ui.element.querySelector('select');
      return { value: window.__ui.element.value, text: input.selectedOptions[0]?.textContent, options: input.options.length };
    });
    expect(await shown()).toEqual({ value: 'screen', text: 'screen (not available)', options: 4 });
    await select.selectOption({ label: 'Additive' });
    expect(await shown()).toEqual({ value: 'additive', text: 'Additive', options: 3 });
  });

  test('controls-select-04: setOptions keeps the selection when it is still present', async ({ page }) => {
    await openGallery(page, { component: 'select', state: 'default' });
    const result = await page.evaluate(async () => {
      const { element } = window.__ui;
      element.value = 'additive';
      await element.updateComplete;
      const input = element.querySelector('select');
      element.setOptions([['additive', 'Additive'], ['screen', 'Screen']]);
      await element.updateComplete;
      const kept = { value: element.value, shown: input.selectedOptions[0].textContent, same: input === element.querySelector('select') };
      element.setOptions(['multiply', 'screen']);
      await element.updateComplete;
      return { kept, gone: { value: element.value, shown: input.selectedOptions[0].textContent } };
    });
    expect(result.kept).toEqual({ value: 'additive', shown: 'Additive', same: true });
    expect(result.gone).toEqual({ value: 'multiply', shown: 'multiply' });
  });

  test('a select shows groups, a placeholder and the bound entry', async ({ page }) => {
    await openGallery(page, { component: 'select', state: 'groups' });
    expect(await page.evaluate(() => [...window.__ui.element.querySelectorAll('optgroup')].map((group) => [group.label, group.children.length]))).toEqual([['Dynamic', 2], ['Static', 2]]);
    await openGallery(page, { component: 'select', state: 'placeholder' });
    expect(await page.evaluate(() => window.__ui.element.querySelector('select').selectedOptions[0].textContent)).toBe('Choose…');
    await openGallery(page, { component: 'select', state: 'bound' });
    const select = page.getByRole('combobox', { name: 'Blending' });
    expect(await page.evaluate(() => window.__ui.element.querySelector('select').selectedOptions[0].textContent)).toBe('Alpha');
    await select.selectOption({ label: 'Weighted' });
    expect(await page.evaluate(() => window.__ui.settings.get('demo.blending'))).toBe('weighted');
  });
});
