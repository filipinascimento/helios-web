// The state entries of a real Helios instance, each with the control its entry
// asks for. The gate of Phase 2 (docs/ui/spec/17_phases_and_tasks.md): a
// gallery page bound to a real Helios instance shows every state entry that
// has a controller, and a generated test round-trips each: set, mark shown,
// reset, mark gone. Also core change C5a: the ranges, steps and controllers of
// the entries (docs/ui/spec/01_architecture.md, section 7.5).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

async function openStates(page, query = 'renderer=webgl') {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`/tests/fixtures/ui-states.html?${query}`);
  await page.waitForFunction(() => window.__ui?.error || window.__ui?.view, null, { timeout: 30000 });
  const error = await page.evaluate(() => window.__ui.error ?? null);
  expect(error, error ?? '').toBeNull();
  await page.evaluate(() => window.__ui.ready);
}

test.describe('the state entries of a Helios instance', () => {

  test('states-03, core-settings-01: each entry round-trips: set through its control, mark shown, reset through the mark, mark gone', async ({ page }) => {
    test.setTimeout(120000);
    const watch = watchPage(page);
    await openStates(page);
    const rows = await page.evaluate(async () => {
      const { lib, helios, settings, view, controlledEntries } = window.__ui;
      const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const blank = (value) => (value === null || value === undefined ? '' : value);
      const same = (a, b) => {
        if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6;
        if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => same(item, b[index]));
        return Object.is(blank(a), blank(b));
      };
      // Another value the entry accepts.
      const other = (kind, entry, value) => {
        const meta = entry.ui ?? {};
        switch (kind) {
          case 'switch': return !value;
          case 'value': case 'number': {
            const step = Number.isFinite(meta.step) ? meta.step : 1;
            const high = Math.min(meta.max ?? Infinity, meta.sliderMax ?? Infinity);
            // An empty number takes a value of its own.
            if (value === null) return Math.max(meta.min ?? 1, 640);
            const next = value + step > high ? value - step : value + step;
            return Number(next.toFixed(6));
          }
          case 'select': case 'segmented': return lib.normalizeOptions(meta.options).find((option) => !same(option.value, value))?.value;
          case 'color':
            if (Array.isArray(value)) return [0.25, 0.5, 0.75, 1].slice(0, value.length);
            return typeof value === 'string' && value.length > 7 ? '#336699cc' : '#336699';
          case 'text': return `${value ?? ''}x`;
          case 'direction': return same(value, [0, 0, 1]) ? [1, 0, 0] : [0, 0, 1];
          default: return undefined;
        }
      };
      // One component of the light direction: the engine makes the vector of
      // unit length again, so the accessor returns another number than the one
      // set. No view shows these three keys; the globe edits the vector.
      const COMPONENTS = ['shadedLightDirectionX', 'shadedLightDirectionY', 'shadedLightDirectionZ'];
      const byKey = new Map([...view.querySelectorAll('helios-setting')].map((row) => [row.key, row]));
      const reports = [];
      for (const [, list] of controlledEntries(settings)) {
        for (const { key, kind, entry } of list) {
          const row = byKey.get(key);
          const control = row.controlElement;
          const mark = row.markElement;
          const report = { key, kind, problems: [] };
          const fail = (text) => report.problems.push(text);
          // A key the engine does not keep (the crop frame over the graph) has no "changed": it shows no mark, and the store resets it.
          const kept = entry.persist !== false;
          try {
            const next = other(kind, entry, settings.get(key));
            if (next === undefined) { fail('no other value to set'); reports.push(report); continue; }
            control.commit(next);
            await frames();
            if (!same(settings.get(key), next)) fail(`set ${JSON.stringify(next)}, the store holds ${JSON.stringify(settings.get(key))}`);
            if (!same(control.value, settings.get(key))) fail('after the set the control does not show the stored value');
            if (kept && settings.status(key).state !== 'changed') fail('after the set the key is not changed');
            if (mark.state !== (kept ? 'changed' : 'default')) fail(kept ? 'after the set the mark is not shown' : 'a key that is not kept shows a mark');
            const name = key.slice(key.lastIndexOf('.') + 1);
            if (key.startsWith('behaviors.appearance.') && typeof helios[name] === 'function' && !COMPONENTS.includes(name) && !same(helios[name](), next)) fail(`the engine holds ${JSON.stringify(helios[name]())}`);
            if (!kept) settings.reset(key, { source: 'ui' });
            else if (!mark.restore()) fail('the mark did not reset');
            await frames();
            if (settings.status(key).state !== 'default') fail('after the reset the key is not default');
            if (mark.state !== 'default') fail('after the reset the mark is still shown');
            if (!same(settings.get(key), entry.default)) fail(`after the reset the store holds ${JSON.stringify(settings.get(key))}, the default is ${JSON.stringify(entry.default)}`);
            if (!same(control.value, settings.get(key))) fail('after the reset the control does not show the stored value');
          } catch (error) {
            fail(`threw: ${error.message}`);
          }
          reports.push(report);
        }
      }
      return reports;
    });
    const failed = rows.filter((row) => row.problems.length);
    expect(failed, failed.map((row) => `${row.key} (${row.kind}): ${row.problems.join('; ')}`).join('\n')).toEqual([]);
    expect(rows.length).toBeGreaterThanOrEqual(120);
    // Every kind of control the entries ask for went through the loop.
    expect([...new Set(rows.map((row) => row.kind))].sort()).toEqual(['color', 'direction', 'number', 'segmented', 'select', 'switch', 'text', 'value']);
    watch.assertClean();
  });

  test('states-04: a user edit reaches the engine and comes back: slider, switch and globe', async ({ page }) => {
    const watch = watchPage(page);
    await openStates(page);
    const find = (key) => page.evaluateHandle((name) => [...window.__ui.view.querySelectorAll('helios-setting')].find((item) => item.key === name), key);

    // A number: typed into the field of the value control.
    const size = await find('behaviors.appearance.nodeSizeScale');
    await size.evaluate((item) => item.scrollIntoView({ block: 'center' }));
    const field = await size.evaluateHandle((item) => item.querySelector('input.helios-number-field__input, input[role="spinbutton"]'));
    await field.asElement().fill('2.5');
    await field.asElement().press('Enter');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.nodeSizeScale())).toBe(2.5);
    expect(await size.evaluate((item) => item.markElement.state)).toBe('changed');

    // The engine changes the value: the control follows and the mark stays right.
    await page.evaluate(() => window.__ui.helios.states.set('behaviors.appearance.nodeSizeScale', 3, { source: 'api' }));
    await expect.poll(() => size.evaluate((item) => item.controlElement.value)).toBe(3);

    // The mark, by keyboard: Enter opens its menu, and Enter chooses "Reset to default".
    await size.evaluate((item) => item.markElement.focus());
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Reset to default' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.nodeSizeScale())).toBe(1);
    expect(await size.evaluate((item) => item.markElement.state)).toBe('default');

    // A switch, by a click.
    const shaded = await find('behaviors.appearance.shadedEnabled');
    await shaded.evaluate((item) => item.scrollIntoView({ block: 'center' }));
    await (await shaded.evaluateHandle((item) => item.controlElement.focusTarget)).asElement().click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.shadedEnabled())).toBe(true);

    // The globe, by an arrow key: the light turns and stays of unit length.
    const light = await find('behaviors.appearance.shadedLightDirection');
    await light.evaluate((item) => item.scrollIntoView({ block: 'center' }));
    await light.evaluate((item) => item.controlElement.globeElement.focus());
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.shadedLightDirection()[0])).toBeGreaterThan(0.58);
    const length = await page.evaluate(() => Math.hypot(...window.__ui.helios.shadedLightDirection()));
    expect(length).toBeCloseTo(1, 6);
    expect(await light.evaluate((item) => item.controlElement.status)).toBe('changed');
    watch.assertClean();
  });
});
