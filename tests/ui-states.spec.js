// The state entries of a real Helios instance, each with the control its entry
// asks for. The gate of Phase 2 (docs/ui/spec/17_phases_and_tasks.md): a
// gallery page bound to a real Helios instance shows every state entry that
// has a controller, and a generated test round-trips each: set, mark shown,
// reset, mark gone. Also core change C5a: the ranges, steps and controllers of
// the entries (docs/ui/spec/01_architecture.md, section 7.5).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

// The ends of the slider and the step of each number a view shows with a
// slider: the Range column of docs/ui/spec/12_views_appearance_and_output.md.
const SLIDERS = {
  'behaviors.appearance.nodeSizeScale': [0, 5, 0.05],
  'behaviors.appearance.nodeOpacityScale': [0, 2, 0.05],
  'behaviors.appearance.nodeOutlineWidthScale': [0, 4, 0.05],
  'behaviors.appearance.nodeSizeBase': [0, 10, 0.1],
  'behaviors.appearance.nodeOpacityBase': [0, 1, 0.01],
  'behaviors.appearance.nodeOutlineWidthBase': [0, 5, 0.05],
  'behaviors.appearance.edgeArrowScale': [0, 5, 0.05],
  'behaviors.appearance.edgeWidthScale': [0, 5, 0.05],
  'behaviors.appearance.edgeOpacityScale': [0, 2, 0.05],
  'behaviors.appearance.edgeWidthBase': [0, 5, 0.05],
  'behaviors.appearance.edgeOpacityBase': [0, 1, 0.01],
  'behaviors.appearance.edgeEndpointTrim': [0, 2, 0.01],
  'behaviors.appearance.semanticZoomExponent': [0, 2, 0.01],
  'behaviors.appearance.shadedDiffuseStrength': [0, 2, 0.02],
  'behaviors.appearance.shadedAmbientStrength': [0, 2, 0.02],
  'behaviors.appearance.shadedSpecularStrength': [0, 2, 0.02],
  'behaviors.appearance.shadedShininess': [1, 128, 1],
  'behaviors.appearance.ambientOcclusionStrength': [0, 5, 0.05],
  'behaviors.appearance.ambientOcclusionRadius': [1, 100, 0.1],
  'behaviors.appearance.ambientOcclusionBias': [0, 1, 0.01],
  'behaviors.appearance.ambientOcclusionIntensityScale': [0, 4, 0.05],
  'behaviors.appearance.ambientOcclusionIntensityShift': [0, 1, 0.02],
  'behaviors.appearance.edgeAdaptiveQualitySlowFrameThresholdMs': [4, 100, 1],
  'behaviors.appearance.edgeAdaptiveQualitySlowFrameConsecutiveFrames': [1, 60, 1],
  'behaviors.appearance.edgeAdaptiveQualityProbeIntervalMs': [100, 10000, 50],
  'behaviors.appearance.edgeAdaptiveQualityInteractionHoldMs': [0, 1000, 10],
  'camera.controls.autoFitIntervalMs': [100, 5000, 100],
  'camera.controls.animationDurationMs': [0, 2000, 10],
  'camera.controls.orbitSpeed': [0, 1, 0.01],
};

async function openStates(page, query = 'renderer=webgl') {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`/tests/fixtures/ui-states.html?${query}`);
  await page.waitForFunction(() => window.__ui?.error || window.__ui?.view, null, { timeout: 30000 });
  const error = await page.evaluate(() => window.__ui.error ?? null);
  expect(error, error ?? '').toBeNull();
  await page.evaluate(() => window.__ui.ready);
}

test.describe('the state entries of a Helios instance', () => {
  test('states-01: every entry that takes a control is shown, bound, with the value the engine holds', async ({ page }) => {
    const watch = watchPage(page);
    await openStates(page);
    const report = await page.evaluate(() => {
      const { helios, settings, view, controlledEntries } = window.__ui;
      const same = (a, b) => {
        if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6;
        if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => same(item, b[index]));
        return Object.is(a, b);
      };
      const rows = new Map([...view.querySelectorAll('helios-setting')].map((row) => [row.key, row]));
      const keys = [];
      const problems = [];
      for (const [, list] of controlledEntries(settings)) {
        for (const { key, kind } of list) {
          keys.push(key);
          const row = rows.get(key);
          const control = row?.controlElement;
          if (!control) { problems.push(`${key}: no control`); continue; }
          if (!control.bound) problems.push(`${key}: not bound`);
          if (control.blocked) problems.push(`${key}: disabled`);
          if (row.kind !== kind) problems.push(`${key}: ${row.kind}, not ${kind}`);
          // The store holds what the accessor of the same name returns.
          const name = key.slice(key.lastIndexOf('.') + 1);
          if (key.startsWith('behaviors.appearance.') && typeof helios[name] === 'function' && !same(settings.get(key), helios[name]())) {
            problems.push(`${key}: the store holds ${JSON.stringify(settings.get(key))}, the engine ${JSON.stringify(helios[name]())}`);
          }
          if (key.startsWith('camera.controls.') && !same(settings.get(key), helios.cameraControls()[name])) {
            problems.push(`${key}: the store holds ${JSON.stringify(settings.get(key))}, the engine ${JSON.stringify(helios.cameraControls()[name])}`);
          }
        }
      }
      return { keys, rows: rows.size, total: settings.entries().length, problems, sections: view.querySelectorAll('helios-setting-group').length };
    });
    expect(report.problems, report.problems.join('\n')).toEqual([]);
    expect(report.rows).toBe(report.keys.length);
    expect(report.keys.length).toBeGreaterThanOrEqual(120);
    expect(report.total).toBeGreaterThanOrEqual(176);
    expect(report.sections).toBeGreaterThanOrEqual(8);
    // The light direction and the orbit axis are globes, each in its mode.
    const modes = await page.evaluate(() => Object.fromEntries(['behaviors.appearance.shadedLightDirection', 'camera.controls.orbitAxis'].map((key) => {
      const control = [...window.__ui.view.querySelectorAll('helios-setting')].find((row) => row.key === key).controlElement;
      return [key, [control.localName, control.mode]];
    })));
    expect(modes).toEqual({
      'behaviors.appearance.shadedLightDirection': ['helios-direction-globe', 'light'],
      'camera.controls.orbitAxis': ['helios-direction-globe', 'axis'],
    });
    watch.assertClean();
  });

  test('states-02 (C5a): numbers carry limits, a slider range and a step; arrays and choices name their control', async ({ page }) => {
    await openStates(page);
    const entries = await page.evaluate(() => Object.fromEntries(window.__ui.settings.entries().map(([key, entry]) => [key, {
      type: entry.type, default: entry.default, ui: entry.ui, kind: window.__ui.lib.resolveControlKind(entry),
    }])));
    for (const [key, [low, high, step]] of Object.entries(SLIDERS)) {
      const { ui, kind } = entries[key];
      expect([key, ui.sliderMin, ui.sliderMax, ui.step, kind]).toEqual([key, low, high, step, 'value']);
      expect(ui.min, `${key}: the slider starts inside the limits`).toBeLessThanOrEqual(low);
      if (ui.max !== undefined) expect(ui.max, `${key}: the slider ends inside the limits`).toBeGreaterThanOrEqual(high);
    }
    for (const [key, { type, ui, kind, default: initial }] of Object.entries(entries)) {
      if (kind === 'none') continue;
      if (type === 'number' && kind !== 'select') {
        expect(Number.isFinite(ui.min), `${key} has a least value`).toBe(true);
        expect(ui.step > 0, `${key} has a step`).toBe(true);
        // A number that is empty until one is given (the width of a custom figure) has the default `null`.
        if (initial !== null) {
          expect(initial, `${key}: the default is inside the limits`).toBeGreaterThanOrEqual(ui.min);
          if (ui.max !== undefined) expect(initial, `${key}: the default is inside the limits`).toBeLessThanOrEqual(ui.max);
        }
      }
      if (kind === 'select' || kind === 'segmented') {
        expect(ui.options.length, `${key} lists its options`).toBeGreaterThan(1);
        expect(ui.options.map((option) => option.value), `${key}: the default is an option`).toContain(initial);
      }
    }
    // An engine clamp is a hard limit: a typed number cannot pass it.
    expect(entries['camera.controls.orbitSpeed'].ui).toMatchObject({ min: 0, max: 10 });
    expect(entries['behaviors.filters.minComponentSize'].ui).toMatchObject({ min: 1, step: 1 });
    // Arrays name their control.
    expect(entries['behaviors.appearance.shadedLightDirection'].kind).toBe('direction');
    expect(entries['camera.controls.orbitAxis'].kind).toBe('direction');
    for (const name of ['background', 'shadedLightColor', 'shadedAmbientTopColor', 'shadedAmbientBottomColor', 'shadedSpecularColor']) {
      expect([name, entries[`behaviors.appearance.${name}`].kind]).toEqual([name, 'color']);
    }
    // A choice with a fixed list gives it; the layouts are listed when the entry is read.
    expect(entries['behaviors.appearance.edgeRouting'].ui.options.map((option) => option.value)).toEqual(['off', 'offset', 'curved', 'clockwise']);
    expect(entries['camera.controls.orbitDirection'].ui.options).toEqual([{ value: 1, label: 'Clockwise' }, { value: -1, label: 'Counterclockwise' }]);
    expect(entries['behaviors.layout.layoutType'].ui.options.map((option) => option.value)).toContain('static');
    // No default is null where a reset would write it back through an accessor that rejects null.
    expect(entries['behaviors.appearance.background'].default).toHaveLength(4);
  });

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

  test('states-05: entries that share one engine value follow a write to any of them', async ({ page }) => {
    const watch = watchPage(page);
    await openStates(page);
    const read = (...keys) => page.evaluate((list) => list.map((key) => window.__ui.settings.get(key)), keys);
    const write = (key, value) => page.evaluate(([name, next]) => window.__ui.settings.set(name, next, { source: 'ui' }), [key, value]);
    const light = 'behaviors.appearance.shadedLightDirection';

    // The vector, then its components.
    await write(light, [0, 0, 1]);
    expect(await read(`${light}X`, `${light}Y`, `${light}Z`)).toEqual([0, 0, 1]);
    // One component: the engine makes the vector of unit length, and the others read it.
    await write(`${light}X`, 1);
    const [vector, z] = await read(light, `${light}Z`);
    expect(vector[0]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(vector[1]).toBeCloseTo(0, 6);
    expect(vector[2]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(z).toBeCloseTo(Math.SQRT1_2, 6);
    // The controls on the page show it: the globe, and the slider of a component.
    const shown = await page.evaluate(async (key) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const control = (name) => [...window.__ui.view.querySelectorAll('helios-setting')].find((row) => row.key === name).controlElement;
      return { globe: control(key).direction, z: control(`${key}Z`).value };
    }, light);
    expect(shown.globe[2]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(shown.z).toBeCloseTo(Math.SQRT1_2, 6);

    // The background under its two names.
    await write('behaviors.appearance.background', [0.2, 0.3, 0.4, 1]);
    expect(await page.evaluate(() => window.__ui.helios.states.get('behaviors.appearance.clearColor'))).toEqual([0.2, 0.3, 0.4, 1]);
    expect(await page.evaluate(() => window.__ui.helios.background())).toEqual([0.2, 0.3, 0.4, 1]);
    watch.assertClean();
  });

  test('states-07: the gallery has the page: the canvas of the instance beside its settings', async ({ page }) => {
    const watch = watchPage(page);
    await page.goto('/docs/ui-gallery/states.html?renderer=webgl');
    await expect.poll(() => page.locator('helios-settings-view helios-setting').count(), { timeout: 30000 }).toBeGreaterThanOrEqual(120);
    await expect(page.locator('#canvas canvas').first()).toBeVisible();
    // A setting of the page drives the canvas's instance: the mark shows after a change.
    const changed = await page.evaluate(async () => {
      const row = [...document.querySelectorAll('helios-setting')].find((item) => item.key === 'behaviors.appearance.nodeSizeScale');
      row.controlElement.commit(2);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return row.markElement.state;
    });
    expect(changed).toBe('changed');
    await page.goto('/docs/ui-gallery/index.html?only=switch');
    await expect(page.locator('.gallery-head a[href="./states.html"]')).toBeVisible();
    watch.assertClean();
  });

  test('states-06: in a settings view the globe takes the whole row and shows its label once', async ({ page }) => {
    await openStates(page);
    const report = await page.evaluate(() => {
      const row = [...window.__ui.view.querySelectorAll('helios-setting')].find((item) => item.key === 'behaviors.appearance.shadedLightDirection');
      row.scrollIntoView({ block: 'center' });
      const globe = row.controlElement;
      const labels = [...row.querySelectorAll('*')].filter((node) => node.children.length === 0 && node.textContent.trim() === 'Light Direction' && node.getClientRects().length > 0);
      const fields = globe.componentFields.map((field) => {
        const input = field.querySelector('input');
        return input.scrollWidth <= input.clientWidth;
      });
      return {
        layout: row.layout,
        labels: labels.length,
        marks: [...row.querySelectorAll('helios-setting-mark')].filter((mark) => mark.getClientRects().length > 0).length,
        widths: [Math.round(globe.getBoundingClientRect().width), Math.round(row.getBoundingClientRect().width)],
        fields,
      };
    });
    expect(report.layout).toBe('bare');
    expect(report.labels).toBe(1);
    expect(report.marks).toBe(1);
    expect(report.widths[0]).toBeGreaterThanOrEqual(report.widths[1] - 2);
    expect(report.fields, 'no component field cuts its number').toEqual([true, true, true]);
  });
});
