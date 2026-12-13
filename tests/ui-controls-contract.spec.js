// The checks every control passes (docs/ui/spec/03_controls.md, section 17).
// Each control's gallery entry declares how to build it, find it and change
// it with the keyboard; the same checks then run for all of them.
import { test, expect } from '@playwright/test';
import { entries } from '../docs/ui-gallery/entries/index.js';
import { openGallery, watchPage } from './ui-helpers.js';

const controls = entries.filter((entry) => entry.contract);

async function mount(page, id, options = {}) {
  await openGallery(page);
  await page.evaluate(async ({ id, options }) => {
    const ui = window.__ui;
    Object.assign(ui, ui.mountContract(ui.stage, id, options));
    await ui.element.updateComplete;
    window.seen = [];
    for (const type of ['input', 'change']) {
      ui.element.addEventListener(type, (event) => {
        if (event.target === ui.element) window.seen.push({ type, value: event.detail.value, same: JSON.stringify(event.detail.value) === JSON.stringify(ui.element.value) });
      });
    }
  }, { id, options });
}

// The part that takes the keyboard: the control itself, or the part its entry names.
function target(page, contract) {
  const { role, name } = contract.focus ?? contract;
  return page.getByRole(role, { name }).first();
}

// One change made by the user, with the keyboard alone. Returns how many commits it makes.
async function userChange(page, contract) {
  const part = target(page, contract);
  if (contract.choose) {
    await part.selectOption({ label: contract.choose });
    return 1;
  }
  await part.focus();
  if (contract.type) await page.keyboard.type(contract.type);
  for (const key of contract.keys) await page.keyboard.press(key);
  // A control whose keys together make one choice says so with `commits`.
  return contract.commits ?? (contract.keys.length || 1);
}

const changes = (page) => page.evaluate(() => window.seen.filter((event) => event.type === 'change'));
const settled = (page) => page.evaluate(() => window.__ui.element.updateComplete);

for (const entry of controls) {
  const { contract } = entry;

  test.describe(`controls-all: ${entry.id}`, () => {
    let watch;
    test.beforeEach(({ page }) => { watch = watchPage(page); });
    test.afterEach(() => watch.assertClean());

    test('controls-all-01: it has a role and an accessible name', async ({ page }) => {
      await mount(page, entry.id);
      await expect(page.getByRole(contract.role, { name: contract.name }).first()).toBeVisible();
      if (contract.focus) await expect(target(page, contract)).toBeVisible();
    });

    test('controls-all-02: assigning value from code dispatches neither input nor change', async ({ page }) => {
      await mount(page, entry.id);
      const result = await page.evaluate(async (other) => {
        const { element } = window.__ui;
        element.value = other;
        await element.updateComplete;
        return { seen: window.seen.length, value: element.value };
      }, contract.other);
      expect(result.seen).toBe(0);
      expect(result.value).toEqual(contract.other);
    });

    test('controls-all-03, -06: a change made with the keyboard dispatches change once per commit', async ({ page }) => {
      await mount(page, entry.id);
      const before = await page.evaluate(() => window.__ui.element.value);
      const commits = await userChange(page, contract);
      await settled(page);
      const seen = await changes(page);
      expect(seen).toHaveLength(commits);
      expect(seen.every((event) => event.same), 'detail.value equals element.value').toBe(true);
      expect(await page.evaluate(() => window.__ui.element.value)).not.toEqual(before);
    });

    test('controls-all-04: disabled blocks pointer and keyboard changes and leaves no tab stop', async ({ page }) => {
      await mount(page, entry.id, { props: { disabled: true } });
      const before = await page.evaluate(() => window.__ui.element.value);
      const stops = await page.evaluate(() => {
        const { element } = window.__ui;
        return [element, ...element.querySelectorAll('*')]
          .filter((node) => node.tabIndex >= 0 && !node.disabled && node.getAttribute('aria-disabled') !== 'true')
          .map((node) => `${node.localName}.${node.className}`);
      });
      expect(stops).toEqual([]);
      const box = await page.evaluate(() => {
        const rect = window.__ui.element.getBoundingClientRect();
        return { x: rect.left + rect.width * 0.8, y: rect.top + rect.height / 2 };
      });
      await page.mouse.click(box.x, box.y);
      await page.evaluate((keys) => {
        const { element } = window.__ui;
        for (const part of [element, ...element.querySelectorAll('input, select, textarea, button, [role]')]) {
          for (const key of keys) part.dispatchEvent(new KeyboardEvent('keydown', { key: key === 'Space' ? ' ' : key, bubbles: true, cancelable: true }));
        }
      }, contract.keys);
      await settled(page);
      expect(await page.evaluate(() => window.seen.length)).toBe(0);
      expect(await page.evaluate(() => window.__ui.element.value)).toEqual(before);
    });

    test('controls-all-05, -11: bound to a key, it writes the key, follows the store and resets', async ({ page }) => {
      await mount(page, entry.id, { bound: true });
      await page.evaluate(() => {
        const { settings } = window.__ui;
        window.writes = [];
        const set = settings.set.bind(settings);
        settings.set = (key, value, options) => {
          window.writes.push({ key, shared: value !== null && typeof value === 'object' && value === window.__ui.element.value });
          return set(key, value, options);
        };
      });
      const state = () => page.evaluate(() => {
        const { element, settings, CONTRACT_KEY } = window.__ui;
        const stored = settings.get(CONTRACT_KEY);
        return { value: element.value, stored, state: element.getAttribute('data-state'), status: element.status, shared: stored !== null && typeof stored === 'object' && stored === element.value };
      });
      expect((await state()).state).toBe('default');

      // A user change writes the key.
      await userChange(page, contract);
      await settled(page);
      let now = await state();
      expect(now.stored).toEqual(now.value);
      expect(now.stored).not.toEqual(contract.setting.default);
      expect(now.state).toBe('changed');
      expect(now.shared, 'the stored value is not the control\'s own object').toBe(false);
      const writes = await page.evaluate(() => window.writes);
      expect(writes.length).toBeGreaterThan(0);
      expect(writes.every((write) => write.key === 'demo.contract' && !write.shared)).toBe(true);

      // A store change updates the control, without an event.
      const eventsBefore = await page.evaluate(() => window.seen.length);
      const passed = await page.evaluate(async (other) => {
        const { element, settings, CONTRACT_KEY } = window.__ui;
        window.given = other;
        settings.set(CONTRACT_KEY, window.given);
        await element.updateComplete;
        return window.given !== null && typeof window.given === 'object' && element.value === window.given;
      }, contract.other);
      now = await state();
      expect(now.value).toEqual(contract.other);
      expect(now.state).toBe('changed');
      expect(passed, 'the control does not keep the array it was given').toBe(false);
      expect(await page.evaluate(() => window.seen.length)).toBe(eventsBefore);

      // reset() restores the default.
      await page.evaluate(async () => {
        window.__ui.element.reset();
        await window.__ui.element.updateComplete;
      });
      now = await state();
      expect(now.stored).toEqual(contract.setting.default);
      expect(now.value).toEqual(contract.setting.default);
      expect(now.state).toBe('default');
      expect(now.status).toBe('default');
    });

    test('controls-all-08: removed and added again, it still commits once', async ({ page }) => {
      await mount(page, entry.id);
      await page.evaluate(async () => {
        const { element } = window.__ui;
        const parent = element.parentNode;
        for (let round = 0; round < 3; round += 1) {
          element.remove();
          parent.append(element);
        }
        await element.updateComplete;
      });
      const commits = await userChange(page, contract);
      await settled(page);
      expect(await changes(page)).toHaveLength(commits);
    });

    test('controls-all-09: it works inside a shadow root', async ({ page }) => {
      await mount(page, entry.id, { shadow: true });
      const styled = await page.evaluate(() => {
        const { element, root } = window.__ui;
        return {
          inShadow: element.getRootNode() === root,
          sheets: root.adoptedStyleSheets.length,
          token: getComputedStyle(element).getPropertyValue('--helios-ui-fg').trim(),
          documentSheets: document.adoptedStyleSheets.length,
        };
      });
      expect(styled.inShadow).toBe(true);
      expect(styled.sheets).toBeGreaterThan(1);
      expect(styled.token).not.toBe('');
      await expect(target(page, contract)).toBeVisible();
      const commits = await userChange(page, contract);
      await settled(page);
      expect(await changes(page)).toHaveLength(commits);
    });

    test('controls-all-10: in touch mode the pointer target is at least 36 pixels', async ({ page }) => {
      await mount(page, entry.id, { size: 'touch' });
      const sizes = await page.evaluate(() => {
        const { element } = window.__ui;
        // A list is a column of targets; every other control is one row.
        const rows = element.matches('.helios-check-list') ? [...element.children] : [element];
        return rows.map((row) => row.getBoundingClientRect().height);
      });
      for (const size of sizes) expect(size).toBeGreaterThanOrEqual(36);
    });
  });
}
