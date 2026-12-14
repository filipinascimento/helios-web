// Surfaces and the dialog: docs/ui/spec/05_panels.md, section 1, and
// docs/ui/spec/06_windows_and_overlays.md, sections 4 and 10.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery, watchPage } from './ui-helpers.js';

const box = (page) => page.locator('dialog.helios-dialog__box');
const result = (page) => page.locator('.gallery-result');
const opener = (page) => page.locator('.helios-button').first();

test.describe('surfaces: the base class', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('panels-surface-01: the surface class is abstract', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(() => {
      const { HeliosSurface, defineElement } = window.__ui.lib;
      const declared = Object.hasOwn(HeliosSurface, 'abstract') && HeliosSurface.abstract === true && HeliosSurface.tag === null;
      let defining = null;
      try { defineElement(HeliosSurface); } catch (error) { defining = error.constructor.name; }
      let constructing = null;
      // eslint-disable-next-line no-new
      try { new HeliosSurface(); } catch (error) { constructing = error.constructor.name; }
      return { declared, defining, constructing };
    });
    expect(result.declared).toBe(true);
    expect(result.defining).not.toBeNull();
    expect(result.constructing).toBe('TypeError');
  });

  test('panels-surface-03: cancelling helios-before-close keeps the surface open, and helios-close does not fire', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'content' });
    await opener(page).click();
    await expect(box(page)).toBeVisible();
    const kept = await page.evaluate(() => {
      const dialog = document.querySelector('.helios-dialog');
      window.events = [];
      window.block = true;
      dialog.addEventListener('helios-before-close', (event) => {
        window.events.push(`before:${event.detail.reason}`);
        if (window.block) event.preventDefault();
      });
      dialog.addEventListener('helios-close', (event) => window.events.push(`close:${event.detail.reason}`));
      return { closed: dialog.close('api'), opened: dialog.opened };
    });
    expect(kept).toEqual({ closed: false, opened: true });
    await page.keyboard.press('Escape');
    await expect(box(page)).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(box(page)).toBeVisible();
    expect(await page.evaluate(() => window.events)).toEqual(['before:api', 'before:escape', 'before:action']);
    await page.evaluate(() => { window.block = false; });
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(box(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.events.slice(3))).toEqual(['before:action', 'close:action']);
    await expect(result(page)).toHaveText('"done"');
  });

  test('panels-surface-04: a wheel over a surface does not reach what is behind it', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'tall' });
    await page.evaluate(() => {
      window.wheels = 0;
      document.addEventListener('wheel', () => { window.wheels += 1; });
    });
    await opener(page).click();
    await expect(box(page)).toBeVisible();
    const place = await page.locator('.helios-dialog__body').boundingBox();
    await page.mouse.move(place.x + place.width / 2, place.y + place.height / 2);
    await page.mouse.wheel(0, 120);
    await expect.poll(() => page.locator('.helios-dialog__body').evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.wheels)).toBe(0);
  });

  test('open and close report through the property, the attribute and the events', async ({ page }) => {
    await openGallery(page);
    const log = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const scope = new lib.HeliosScope();
      stage.append(scope);
      const dialog = lib.createElement(document, lib.HeliosDialog, { heading: 'Notes' }, ['Some text']);
      scope.append(dialog);
      await dialog.updateComplete;
      const events = [];
      for (const type of ['helios-open', 'helios-before-close', 'helios-close']) dialog.addEventListener(type, () => events.push(type));
      const before = { opened: dialog.opened, attribute: dialog.hasAttribute('data-open'), shown: dialog.dialogElement.open };
      await dialog.open();
      await dialog.updateComplete;
      const during = { opened: dialog.opened, attribute: dialog.hasAttribute('data-open'), shown: dialog.dialogElement.open, parent: dialog.parentElement === scope };
      const closed = dialog.close();
      await dialog.updateComplete;
      const after = { closed, opened: dialog.opened, attribute: dialog.hasAttribute('data-open'), shown: dialog.dialogElement.open, parent: dialog.parentElement === scope };
      // The property opens and closes it too.
      dialog.opened = true;
      await dialog.updateComplete;
      const byProperty = dialog.dialogElement.open;
      dialog.opened = false;
      await dialog.updateComplete;
      return { before, during, after, byProperty, shownAtEnd: dialog.dialogElement.open, events };
    });
    expect(log.before).toEqual({ opened: false, attribute: false, shown: false });
    // A dialog written in the page stays where it is.
    expect(log.during).toEqual({ opened: true, attribute: true, shown: true, parent: true });
    expect(log.after).toEqual({ closed: true, opened: false, attribute: false, shown: false, parent: true });
    expect(log.byProperty).toBe(true);
    expect(log.shownAtEnd).toBe(false);
    expect(log.events).toEqual(['helios-open', 'helios-before-close', 'helios-close', 'helios-open', 'helios-close']);
  });

  test('a chosen material is written on the surface, and auto leaves it to where the surface is', async ({ page }) => {
    await openGallery(page);
    const materials = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const scope = new lib.HeliosScope();
      stage.append(scope);
      const dialog = lib.createElement(document, lib.HeliosDialog, { heading: 'Notes', material: 'solid' });
      scope.append(dialog);
      await dialog.open();
      await dialog.updateComplete;
      const read = () => {
        const style = getComputedStyle(dialog.dialogElement);
        return { attribute: dialog.dialogElement.getAttribute('data-material'), filter: style.backdropFilter || style.webkitBackdropFilter, background: style.backgroundColor };
      };
      const solid = read();
      dialog.material = 'glass';
      await dialog.updateComplete;
      const glass = read();
      dialog.material = 'auto';
      await dialog.updateComplete;
      const auto = read();
      // The scope's material reaches a surface that follows it.
      scope.setAttribute('data-surface', 'solid');
      const followed = read();
      dialog.close();
      return { solid, glass, auto, followed };
    });
    expect(materials.solid.attribute).toBe('solid');
    expect(materials.solid.filter).toBe('none');
    expect(materials.glass.attribute).toBe('glass');
    expect(materials.glass.filter).toContain('blur');
    expect(materials.glass.background).not.toBe(materials.solid.background);
    expect(materials.auto.attribute).toBeNull();
    expect(materials.auto.background).toBe(materials.glass.background);
    expect(materials.followed).toEqual({ attribute: null, filter: 'none', background: materials.solid.background });
  });
});

test.describe('windows: dialog', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('the dialog is a modal dialog named by its title, with the measures of the specification', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'confirm' });
    await opener(page).click();
    const dialog = page.getByRole('dialog', { name: 'Restore defaults' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { level: 2, name: 'Restore defaults' })).toBeVisible();
    await expect(dialog.getByText('Restore 12 settings in Shading to their defaults?')).toBeVisible();
    // A confirmation is described by its message.
    await expect(dialog).toHaveAccessibleDescription('Restore 12 settings in Shading to their defaults?');
    await expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeVisible();
    const measures = await box(page).evaluate((node) => {
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      const heading = getComputedStyle(node.querySelector('.helios-dialog__heading'));
      return {
        modal: node.matches(':modal'),
        width: rect.width,
        padding: style.padding,
        radius: style.borderRadius,
        centred: Math.abs((rect.left + rect.right) / 2 - window.innerWidth / 2) < 1 && Math.abs((rect.top + rect.bottom) / 2 - window.innerHeight / 2) < 1,
        heading: heading.fontSize,
        classes: [node.className, node.querySelector('header').className, node.querySelector('footer').className],
        inLayer: node.parentElement.parentElement.className,
        backdrop: getComputedStyle(node, '::backdrop').backgroundColor,
      };
    });
    expect(measures).toEqual({
      modal: true,
      width: 390,
      padding: '16px',
      radius: '12px',
      centred: true,
      heading: '17px',
      classes: ['helios-dialog__box helios-ui-dialog helios-surface', 'helios-dialog__title helios-ui-dialog__title', 'helios-dialog__actions helios-ui-dialog__actions'],
      inLayer: 'helios-overlay-layer',
      backdrop: 'rgba(13, 18, 23, 0.56)',
    });
    await page.keyboard.press('Escape');
    await expect(box(page)).toHaveCount(0);
  });

  test('windows-dialog-01: confirm resolves true on the confirming action, false on Cancel, on Escape, on the close button and on a backdrop press', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'confirm' });
    await opener(page).click();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(result(page)).toHaveText('true');
    await expect(box(page)).toHaveCount(0);

    await opener(page).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(result(page)).toHaveText('false');

    await page.evaluate(() => { document.querySelector('.gallery-result').textContent = ''; });
    await opener(page).click();
    await expect(box(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(result(page)).toHaveText('false');
    await expect(box(page)).toHaveCount(0);

    await page.evaluate(() => { document.querySelector('.gallery-result').textContent = ''; });
    await opener(page).click();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await expect(result(page)).toHaveText('false');

    await page.evaluate(() => { document.querySelector('.gallery-result').textContent = ''; });
    await opener(page).click();
    await expect(box(page)).toBeVisible();
    // A press inside, on the padding, does not close it.
    const place = await box(page).boundingBox();
    await page.mouse.click(place.x + 4, place.y + place.height - 4);
    await expect(box(page)).toBeVisible();
    await expect(result(page)).toHaveText('');
    await page.mouse.click(place.x - 30, place.y - 30);
    await expect(result(page)).toHaveText('false');
    await expect(box(page)).toHaveCount(0);
  });

  test('windows-dialog-02: while a dialog is open, Tab never reaches an element behind it', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'content' });
    await opener(page).click();
    await expect(box(page)).toBeVisible();
    const seen = [];
    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press('Tab');
      seen.push(await page.evaluate(() => {
        const active = document.activeElement;
        if (!active || active === document.body) return 'outside the page';
        return active.closest('dialog.helios-dialog__box') ? 'dialog' : `behind: ${active.className}`;
      }));
    }
    // Focus may leave to the browser's own interface, and never goes to the page behind.
    expect(seen.filter((where) => where.startsWith('behind'))).toEqual([]);
    expect(seen.filter((where) => where === 'dialog').length).toBeGreaterThan(8);
    // The page behind does not take a press either.
    expect(await opener(page).evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return top === node || node.contains(top);
    })).toBe(false);
    await page.getByRole('button', { name: 'Done' }).click();
  });

  test('windows-dialog-03: closing returns focus to the button that opened the dialog', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'confirm' });
    for (const close of [
      () => page.getByRole('button', { name: 'Cancel' }).click(),
      () => page.keyboard.press('Escape'),
      () => page.getByRole('button', { name: 'Restore', exact: true }).press('Enter'),
    ]) {
      await opener(page).focus();
      await page.keyboard.press('Enter');
      await expect(box(page)).toBeVisible();
      await expect(opener(page)).not.toBeFocused();
      await close();
      await expect(box(page)).toHaveCount(0);
      await expect(opener(page)).toBeFocused();
    }
  });

  test('focus starts on the confirming action, on Cancel when the action destroys, on the first field of the content, and on the marked action', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'confirm' });
    await opener(page).click();
    await expect(page.getByRole('button', { name: 'Restore', exact: true })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveAttribute('data-variant', 'primary');
    await page.keyboard.press('Escape');

    await openGallery(page, { component: 'dialog', state: 'danger' });
    await opener(page).click();
    // A confirmation that destroys is an alert dialog; one that does not is a dialog.
    await expect(page.getByRole('alertdialog')).toHaveCount(1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveAttribute('data-variant', 'danger');
    // Enter on Cancel cancels.
    await page.keyboard.press('Enter');
    await expect(result(page)).toHaveText('false');

    await openGallery(page, { component: 'dialog', state: 'content' });
    await opener(page).click();
    await expect(page.getByRole('slider', { name: 'Opacity slider' })).toBeFocused();
    await page.keyboard.press('Escape');

    await openGallery(page, { component: 'dialog', state: 'required' });
    await opener(page).click();
    await expect(page.getByRole('button', { name: 'Save' })).toBeFocused();
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('windows-dialog-04: a dialog opened from a light scope on a dark page is light', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'confirm', theme: 'dark' });
    await opener(page).click();
    const dark = await box(page).evaluate((node) => getComputedStyle(node).color);
    await page.keyboard.press('Escape');
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosButton, {
      label: 'Ask',
      on: { click: (event) => lib.HeliosDialog.confirm(event.currentTarget, { heading: 'Light', message: 'A question.' }) },
    }), { theme: 'light' });
    await page.getByRole('button', { name: 'Ask' }).click();
    await expect(box(page)).toBeVisible();
    const light = await box(page).evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        color: style.color,
        scheme: style.colorScheme,
        theme: node.closest('[data-helios-theme]')?.getAttribute('data-helios-theme'),
        backdrop: getComputedStyle(node, '::backdrop').backgroundColor,
      };
    });
    expect(light.theme).toBe('light');
    expect(light.scheme).toBe('light');
    expect(light.color).not.toBe(dark);
    expect(light.backdrop).toBe('rgba(31, 35, 40, 0.35)');
    await page.keyboard.press('Escape');
  });

  test('windows-dialog-05: prompt returns the typed text on Enter and on OK, and null on Escape and on Cancel', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'prompt' });
    await opener(page).click();
    const field = page.getByRole('textbox', { name: 'Name' });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Selection 1');
    // The text is selected: typing replaces it.
    await page.keyboard.type('Hubs');
    await page.keyboard.press('Enter');
    await expect(result(page)).toHaveText('"Hubs"');
    await expect(box(page)).toHaveCount(0);

    await opener(page).click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Bridges');
    await page.getByRole('button', { name: 'OK' }).click();
    await expect(result(page)).toHaveText('"Bridges"');

    await opener(page).click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Not kept');
    await page.keyboard.press('Escape');
    await expect(result(page)).toHaveText('null');

    await opener(page).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(result(page)).toHaveText('null');
    await expect(opener(page)).toBeFocused();
  });

  test('windows-dialog-06: two confirmations asked in one task are shown one after the other and resolve separately', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'confirm' });
    await page.evaluate(() => {
      const { lib, scope } = window.__ui;
      window.answers = [];
      lib.HeliosDialog.confirm(scope, { heading: 'First', message: 'One?' }).then((value) => window.answers.push(['first', value]));
      lib.HeliosDialog.confirm(scope, { heading: 'Second', message: 'Two?' }).then((value) => window.answers.push(['second', value]));
    });
    await expect(page.getByRole('dialog', { name: 'First' })).toBeVisible();
    expect(await page.locator('.helios-dialog').count()).toBe(1);
    await expect(page.getByRole('dialog', { name: 'Second' })).toHaveCount(0);
    await page.getByRole('button', { name: 'OK' }).click();
    await expect(page.getByRole('dialog', { name: 'Second' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'First' })).toHaveCount(0);
    expect(await page.evaluate(() => window.answers)).toEqual([['first', true]]);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(box(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.answers)).toEqual([['first', true], ['second', false]]);
  });

  test('windows-dialog-07: with tall content the title and the actions stay in view and the body scrolls', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 500 });
    await openGallery(page, { component: 'dialog', state: 'tall' });
    await opener(page).click();
    await expect(box(page)).toBeVisible();
    const places = await box(page).evaluate((node) => {
      const rect = (element) => {
        const { top, bottom, height } = element.getBoundingClientRect();
        return { top, bottom, height };
      };
      const body = node.querySelector('.helios-dialog__body');
      return {
        viewport: window.innerHeight,
        box: rect(node),
        title: rect(node.querySelector('.helios-dialog__title')),
        actions: rect(node.querySelector('.helios-dialog__actions')),
        scrolls: body.scrollHeight > body.clientHeight + 100,
        boxScrolls: node.scrollHeight > node.clientHeight + 1,
      };
    });
    expect(places.box.height).toBeCloseTo(places.viewport * 0.86, 0);
    expect(places.title.top).toBeGreaterThanOrEqual(places.box.top);
    expect(places.actions.bottom).toBeLessThanOrEqual(places.box.bottom);
    expect(places.actions.bottom).toBeLessThanOrEqual(places.viewport);
    expect(places.scrolls).toBe(true);
    expect(places.boxScrolls).toBe(false);
    // The body says where more content is: a hint at the bottom, then at both edges, then at the top.
    const hints = () => box(page).evaluate((node) => [...node.querySelectorAll(':scope > .helios-scroll-hint')].filter((hint) => !hint.hidden).map((hint) => hint.dataset.edge).sort());
    const settle = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
    await settle();
    expect(await hints()).toEqual(['down']);
    await box(page).evaluate((node) => { node.querySelector('.helios-dialog__body').scrollTop = 120; });
    await settle();
    expect(await hints()).toEqual(['down', 'up']);
    await box(page).evaluate((node) => { const body = node.querySelector('.helios-dialog__body'); body.scrollTop = body.scrollHeight; });
    await settle();
    expect(await hints()).toEqual(['up']);
    // The hints lie inside the dialog and are hidden from assistive technology.
    expect(await box(page).evaluate((node) => {
      const hint = node.querySelector(':scope > .helios-scroll-hint:not([hidden])');
      const inside = hint.getBoundingClientRect();
      const outer = node.getBoundingClientRect();
      return [hint.getAttribute('aria-hidden'), inside.top >= outer.top && inside.bottom <= outer.bottom];
    })).toEqual(['true', true]);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(result(page)).toHaveText('"closed"');
  });

  test('a dialog that is not dismissible has no close button and stays on Escape and on a press outside', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'required' });
    await opener(page).click();
    await expect(box(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close dialog' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(box(page)).toBeVisible();
    const place = await box(page).boundingBox();
    await page.mouse.click(place.x - 30, place.y - 30);
    await expect(box(page)).toBeVisible();
    await page.getByRole('button', { name: 'Discard' }).click();
    await expect(result(page)).toHaveText('"discard"');
  });

  test('windows-all-02: removing the scope with a confirmation shown and another waiting resolves both false and leaves nothing behind', async ({ page }) => {
    // A scope with a theme has an overlay layer of its own.
    await openGallery(page, { component: 'dialog', state: 'confirm', theme: 'dark' });
    await page.evaluate(() => {
      const { lib, scope } = window.__ui;
      window.answers = [];
      lib.HeliosDialog.confirm(scope, { heading: 'First' }).then((value) => window.answers.push(['first', value]));
      lib.HeliosDialog.confirm(scope, { heading: 'Second' }).then((value) => window.answers.push(['second', value]));
    });
    await expect(page.getByRole('dialog', { name: 'First' })).toBeVisible();
    await page.evaluate(() => window.__ui.scope.remove());
    await expect.poll(() => page.evaluate(() => [...window.answers].sort())).toEqual([['first', false], ['second', false]]);
    expect(await page.evaluate(() => document.querySelectorAll('.helios-dialog, dialog, .helios-overlay-layer').length)).toBe(0);
  });

  test('outside a scope a dialog is shown in the layer of the document, and a waiting one is cancelled by close()', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'confirm' });
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const first = lib.HeliosDialog.open(stage, { heading: 'First', actions: [{ id: 'ok', label: 'OK' }] });
      const second = lib.HeliosDialog.open(stage, { heading: 'Second' });
      const waiting = { opening: second.opening, opened: second.opened, connected: second.isConnected };
      const closedSecond = second.close();
      const value = await second.closed;
      const where = first.parentElement.className + ' in ' + first.parentElement.parentElement.localName;
      first.finish('ok');
      return { waiting, closedSecond, value, where, firstValue: await first.closed, returnValue: first.returnValue, left: document.querySelectorAll('.helios-dialog').length };
    });
    expect(result).toEqual({
      waiting: { opening: true, opened: false, connected: false },
      closedSecond: true,
      value: undefined,
      where: 'helios-overlay-layer in body',
      firstValue: 'ok',
      returnValue: 'ok',
      left: 0,
    });
  });

  test('a host replaces the dialog of its scope through the registry', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      class LabDialog extends lib.HeliosDialog {
        static tag = 'lab-dialog';
      }
      const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
      registry.components.set('dialog', LabDialog);
      const scope = new lib.HeliosScope();
      scope.registry = registry;
      const mark = lib.createElement(document, lib.HeliosSettingMark, { state: 'changed' });
      scope.append(mark);
      stage.append(scope);
      await mark.updateComplete;
      const service = mark.context('dialogs');
      const pending = service.confirm(mark, { heading: 'Lab' });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const shown = document.querySelector('lab-dialog');
      const tag = shown?.localName;
      const classes = shown?.className;
      shown.finish('confirm');
      return { tag, classes, answer: await pending, isDefault: lib.defaultRegistry.components.get('dialog') === lib.HeliosDialog };
    });
    expect(result).toEqual({ tag: 'lab-dialog', classes: 'lab-dialog helios-dialog', answer: true, isDefault: true });
  });
});

test.describe('settings: the mark of a scope asks before it restores several settings', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('settings-mark-08: with more than one changed setting the mark asks, restores on Restore and keeps the values on Cancel', async ({ page }) => {
    await openGallery(page, { component: 'setting-mark', state: 'partial' });
    const mark = page.locator('.helios-setting-mark');
    const values = () => page.evaluate(() => ['demo.shading.enabled', 'demo.shading.diffuse', 'demo.shading.specular'].map((key) => window.__ui.settings.get(key)));
    await page.evaluate(() => window.__ui.settings.set('demo.shading.specular', 0.9));
    const before = await values();
    await mark.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Restore the defaults of Shading' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Restore 2 settings in Shading to their defaults?')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await values()).toEqual(before);
    await expect(mark).toBeVisible();
    await expect(mark).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Restore', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(mark).toBeHidden();
    expect(await page.evaluate(() => ['demo.shading.enabled', 'demo.shading.diffuse', 'demo.shading.specular'].map((key) => window.__ui.settings.status(key).state))).toEqual(['default', 'default', 'default']);
  });

  test('the mark of a group asks with the name of the group', async ({ page }) => {
    await openGallery(page, { component: 'setting-group', state: 'power' });
    await page.evaluate(() => {
      const keys = window.__ui.element.markElement.keys;
      window.changedKeys = keys.slice(0, 2);
      const settings = window.__ui.settings;
      for (const key of window.changedKeys) {
        const entry = settings.entry(key);
        settings.set(key, entry.type === 'boolean' ? !entry.default : entry.default + 0.25);
      }
    });
    await page.locator('.helios-setting-group__heading .helios-setting-mark').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Restore 2 settings in Shading to their defaults?')).toBeVisible();
    await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => window.changedKeys.map((key) => window.__ui.settings.status(key).state))).toEqual(['default', 'default']);
  });
});
