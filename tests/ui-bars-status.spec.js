import { expect, test } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

// The status bar (08, section 7): the counts, the selection and the save state.

const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

// A status bar in a scope, with an instance and a document the test changes: `window.__s`.
async function mountStatus(page, { props = {}, documents = 'saved', commands = false, capabilities = null, width = 0 } = {}) {
  // The page is loaded by mountCustom: what the builder reads is there before.
  await page.addInitScript((options) => { window.__statusOptions = options; }, { documents, commands, capabilities, props });
  await mountCustom(page, ({ lib, el, scope }) => {
    const options = window.__statusOptions;
    const listeners = new Map();
    const hear = (type, handler) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
      return () => listeners.get(type).delete(handler);
    };
    const state = { selectedNodes: new Set(), selectedEdges: new Set() };
    const s = { calls: [], running: false, listeners };
    const network = { nodeCount: 77, edgeCount: 254, on: (type, handler) => hear(`network/${type}`, handler) };
    const helios = {
      network,
      behaviors: { has: (name) => name === 'selection', get: (name) => (name === 'selection' ? { state } : null) },
      scheduler: { getLayoutState: () => (s.running ? 'running' : 'stopped') },
      on: hear,
    };
    s.fire = (type) => { for (const handler of [...(listeners.get(type) ?? [])]) handler({ type }); };
    s.select = (nodes, edges = 0) => {
      state.selectedNodes = new Set(Array.from({ length: nodes }, (_, index) => index));
      state.selectedEdges = new Set(Array.from({ length: edges }, (_, index) => index));
      s.fire('selection:changed');
    };
    s.count = (nodes, edges) => {
      Object.assign(network, { nodeCount: nodes, edgeCount: edges });
      s.fire('network/topology:changed');
    };
    if (options.documents) {
      const model = new EventTarget();
      model.state = options.documents;
      model.modified = null;
      model.current = () => ({ id: 'demo', name: 'Demo', saved: model.modified ? { modified: model.modified } : null });
      model.save = async () => { s.calls.push(['documents.save']); };
      s.documents = model;
      s.setState = (next, modified = null) => {
        model.state = next;
        model.modified = modified;
        model.dispatchEvent(new Event('helios-save-state'));
      };
      scope.documents = model;
    }
    if (options.commands) {
      const collection = new lib.CommandCollection();
      collection.set({ id: 'workspace.save', label: 'Save workspace', shortcut: 'Mod+S', run: (argument) => { s.calls.push(['workspace.save', argument?.source?.localName ?? null]); } });
      scope.commands = collection;
      scope.shortcuts = new lib.Shortcuts({ commands: collection, apple: false });
      s.commands = collection;
    }
    scope.helios = helios;
    scope.capabilities = { helios: true, network: true, selection: true, ...(options.capabilities ?? {}) };
    s.helios = helios;
    s.scope = scope;
    s.bar = el(lib.HeliosStatusBar, options.props);
    window.__s = s;
    return s.bar;
  }, { width });
  await frames(page);
}

// What the bar shows.
const read = (page) => page.evaluate(() => {
  const { bar } = window.__s;
  const facts = bar.querySelector('.helios-status-bar__facts');
  const save = bar.saveElement;
  return {
    items: [...facts.children].filter((item) => !item.hidden).map((item) => [item.dataset.itemId, item.querySelector('.helios-status-bar__value').textContent]),
    heading: bar.itemElement('counts')?.querySelector('.helios-status-bar__heading')?.textContent ?? null,
    save: save.hidden ? null : {
      word: save.querySelector('.helios-status-bar__save-word').textContent,
      state: save.dataset.state,
      name: save.getAttribute('aria-label'),
      icon: save.querySelector('svg')?.dataset.icon ?? null,
      busy: save.getAttribute('aria-busy'),
    },
  };
});

// The live region is written at most every 250 milliseconds: wait for what a change ends in.
const settled = (page, expected) => expect.poll(async () => (await read(page)).items).toEqual(expected);

test.describe('status bar', () => {
  test('anatomy: a group named "Status" with the facts as one live region and the save button beside it', async ({ page }) => {
    const watch = watchPage(page);
    await mountStatus(page);
    expect(await page.evaluate(() => {
      const { bar } = window.__s;
      const facts = bar.querySelector('.helios-status-bar__facts');
      return {
        tag: bar.localName,
        role: [bar.getAttribute('role'), bar.getAttribute('aria-label')],
        live: [facts.getAttribute('role'), facts.getAttribute('aria-live'), facts.getAttribute('aria-atomic')],
        saveOutside: !facts.contains(bar.saveElement) && bar.saveElement.localName === 'button',
        order: [...facts.parentNode.children].map((part) => part.className.split('__')[1]),
        stops: bar.querySelectorAll('[tabindex="0"], button:not([tabindex="-1"])').length,
      };
    })).toEqual({
      tag: 'helios-status-bar',
      role: ['group', 'Status'],
      live: ['status', 'polite', 'false'],
      saveOutside: true,
      order: ['facts', 'save'],
      stops: 1,
    });
    expect(await read(page)).toEqual({
      items: [['counts', '77 nodes · 254 edges'], ['selection', '0 selected']],
      heading: 'Network',
      save: { word: 'Saved', state: 'saved', name: 'Saved. Save workspace', icon: 'check', busy: null },
    });
    await expect(page.getByRole('status')).toContainText('77 nodes · 254 edges');
    await expect(page.getByRole('button', { name: 'Saved. Save workspace', exact: true })).toBeVisible();

    // One of each, and numbers as the reader's language groups them.
    await page.evaluate(() => { window.__s.count(1, 1); });
    await settled(page, [['counts', '1 node · 1 edge'], ['selection', '0 selected']]);
    await page.evaluate(() => { window.__s.count(12840, 96311); window.__s.select(1200, 34); });
    await settled(page, [['counts', `${(12840).toLocaleString()} nodes · ${(96311).toLocaleString()} edges`], ['selection', `${(1234).toLocaleString()} selected`]]);
    // The counts and the save state in tabular figures, in one line.
    expect(await page.evaluate(() => getComputedStyle(window.__s.bar.itemElement('counts')).fontVariantNumeric)).toContain('tabular-nums');
    watch.assertClean();
  });

  test('bars-status-02: the selection count is nodes and edges together, and "0 selected" when cleared; an empty workspace shows zeros', async ({ page }) => {
    const watch = watchPage(page);
    await mountStatus(page);
    await page.evaluate(() => { window.__s.select(3, 2); });
    await settled(page, [['counts', '77 nodes · 254 edges'], ['selection', '5 selected']]);
    await page.evaluate(() => { window.__s.select(0); });
    await settled(page, [['counts', '77 nodes · 254 edges'], ['selection', '0 selected']]);

    // No network: nothing of the one before is shown.
    await page.evaluate(() => {
      window.__s.select(4);
      window.__s.scope.capabilities = { helios: true, network: false, selection: true };
    });
    await settled(page, [['counts', '0 nodes · 0 edges'], ['selection', '0 selected']]);
    await page.evaluate(() => { window.__s.scope.capabilities = { helios: true, network: true, selection: true }; });
    await settled(page, [['counts', '77 nodes · 254 edges'], ['selection', '4 selected']]);
    watch.assertClean();
  });

  test('bars-status-03: each save state gives its word, its tooltip and data-state; the icon is a check only when saved', async ({ page }) => {
    const watch = watchPage(page);
    await mountStatus(page);
    // The name ends in the action in every state: it is found by that part.
    const save = page.getByRole('button', { name: 'Save workspace' });
    const tip = async () => {
      await page.mouse.move(2, 2);
      await expect(page.getByRole('tooltip')).toHaveCount(0);
      await save.hover();
      const tooltip = page.getByRole('tooltip');
      await expect(tooltip).toBeVisible();
      return tooltip.textContent();
    };
    const stamp = Date.UTC(2026, 0, 12, 14, 30, 5);
    const at = await page.evaluate((time) => new Date(time).toLocaleTimeString(), stamp);
    const table = [
      ['saved', 'Saved', 'Saved. Save workspace', 'Workspace saved', 'check', null],
      ['dirty', 'Unsaved', 'Unsaved. Save workspace', 'Unsaved changes · Save workspace', 'save', null],
      ['draft', 'Draft', 'Draft. Save workspace', 'Local recovery draft kept · Save workspace', 'save', null],
      ['saving', 'Saving…', 'Saving… Save workspace', 'Saving workspace…', 'save', 'true'],
      ['error', 'Retry save', 'Retry save. Save workspace', 'Save failed · Retry', 'save', null],
    ];
    for (const [state, word, name, hint, icon, busy] of table) {
      await page.evaluate((next) => { window.__s.setState(next); }, state);
      expect((await read(page)).save).toEqual({ word, state, name, icon, busy });
      await expect(save).toHaveText(word);
      // The state reaches a screen reader as the description of the button.
      await expect(save).toHaveAccessibleDescription(hint);
      expect(await tip()).toBe(hint);
    }
    // A save that has a time says it.
    await page.evaluate((time) => { window.__s.setState('saved', time); }, stamp);
    expect(await tip()).toBe(`Workspace saved at ${at}`);

    // The button is the same element through every state, and its icon the same drawing.
    expect(await page.evaluate(() => {
      const { bar } = window.__s;
      const before = [bar.saveElement, bar.saveElement.querySelector('svg')];
      window.__s.setState('dirty');
      window.__s.setState('saved');
      return [bar.saveElement === before[0], bar.saveElement.querySelector('svg') === before[1], bar.saveElement.querySelectorAll('svg').length];
    })).toEqual([true, true, 1]);

    // Pressing it saves: a bar that stands alone asks the documents.
    await save.click();
    await expect.poll(() => page.evaluate(() => window.__s.calls)).toEqual([['documents.save']]);

    // Without documents there is nothing to save: no button, and the facts stay.
    await page.evaluate(async () => {
      window.__s.scope.documents = null;
      await window.__s.bar.updateComplete;
    });
    await frames(page);
    expect((await read(page)).save).toBe(null);
    await expect(save).toHaveCount(0);
    expect((await read(page)).items).toEqual([['counts', '77 nodes · 254 edges'], ['selection', '0 selected']]);
    watch.assertClean();
  });

  test('in a workspace the save item runs the command, and its tooltip shows the shortcut', async ({ page }) => {
    const watch = watchPage(page);
    await mountStatus(page, { documents: 'dirty', commands: true });
    const save = page.getByRole('button', { name: 'Save workspace' });
    await save.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Unsaved changes · Save workspace (Ctrl+S)');
    await save.click();
    await expect.poll(() => page.evaluate(() => window.__s.calls)).toEqual([['workspace.save', 'helios-status-bar']]);
    // The shortcut is no part of the name.
    await expect(save).toHaveAttribute('aria-label', 'Unsaved. Save workspace');
    // bars-commands-05: on a platform of Apple the tooltip shows the key as its keyboards do.
    await page.mouse.move(600, 500);
    await page.evaluate(async () => {
      const { bar, commands } = window.__s;
      const scope = bar.closest('helios-scope');
      scope.shortcuts = new window.__ui.lib.Shortcuts({ commands, apple: true });
      await bar.updateComplete;
    });
    await frames(page);
    await save.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Unsaved changes · Save workspace (⌘S)');
    watch.assertClean();
  });

  test('bars-status-05: a selection that changes 500 times in a second writes the live region at most four times a second', async ({ page }) => {
    const watch = watchPage(page);
    await mountStatus(page);
    const result = await page.evaluate(async () => {
      const { bar } = window.__s;
      const facts = bar.querySelector('.helios-status-bar__facts');
      await new Promise((resolve) => setTimeout(resolve, 300));
      let writes = 0;
      const seen = new MutationObserver((records) => { writes += records.length; });
      seen.observe(facts, { subtree: true, childList: true, characterData: true, attributes: true });
      const start = performance.now();
      for (let step = 1; step <= 500; step += 1) {
        window.__s.select(step);
        if (step % 5 === 0) await new Promise((resolve) => setTimeout(resolve, 1));
      }
      const elapsed = performance.now() - start;
      await new Promise((resolve) => setTimeout(resolve, 400));
      seen.disconnect();
      return { writes, elapsed, text: bar.itemElement('selection').textContent };
    });
    // One write at once, then one per interval of 250 milliseconds, and the last value at the end.
    expect(result.writes).toBeGreaterThanOrEqual(2);
    expect(result.writes).toBeLessThanOrEqual(Math.ceil(result.elapsed / 250) + 2);
    expect(result.text).toBe('500 selected');
    watch.assertClean();
  });

  test('bars-status-06: an item of the host is drawn again when what it watches changes, and only it', async ({ page }) => {
    const watch = watchPage(page);
    await mountStatus(page, { documents: null });
    await page.evaluate(async () => {
      const s = window.__s;
      s.settings = window.__ui.settings;
      s.settings.register('lab.sample', { type: 'number', default: 4 });
      s.drawn = [];
      s.signals = [];
      s.badge = document.createElement('b');
      s.items = {
        sample: {
          id: 'lab.sample',
          watch: ['lab.sample'],
          render: ({ settings, signal, t }) => {
            s.drawn.push('sample');
            s.signals.push(signal);
            return `Sample ${settings.get('lab.sample')} of 12 · ${t('status.network')}`;
          },
        },
        moved: {
          id: 'lab.moved',
          watch: ['camera:move'],
          render: ({ helios }) => {
            s.drawn.push('moved');
            s.badge.textContent = `moved ${(s.moves = (s.moves ?? 0) + 1)} · ${helios === s.helios}`;
            return s.badge;
          },
        },
      };
      s.bar.content = ['counts', s.items.sample, s.items.moved];
      await s.bar.updateComplete;
    });
    await settled(page, [['counts', '77 nodes · 254 edges'], ['lab.sample', 'Sample 4 of 12 · Network'], ['lab.moved', 'moved 1 · true']]);
    const kept = await page.evaluate(() => {
      const { bar } = window.__s;
      window.__s.kept = ['counts', 'lab.sample', 'lab.moved'].map((id) => bar.itemElement(id));
      window.__s.drawn.length = 0;
      window.__ui.settings.set('lab.sample', 7);
      return window.__s.kept.every(Boolean);
    });
    expect(kept).toBe(true);
    await settled(page, [['counts', '77 nodes · 254 edges'], ['lab.sample', 'Sample 7 of 12 · Network'], ['lab.moved', 'moved 1 · true']]);
    // Only the item that watches the key was drawn, and the signal of its drawing before is aborted.
    expect(await page.evaluate(() => [window.__s.drawn.splice(0), window.__s.signals.map((signal) => signal.aborted)])).toEqual([['sample'], [true, false]]);

    await page.evaluate(() => { window.__s.fire('camera:move'); });
    await settled(page, [['counts', '77 nodes · 254 edges'], ['lab.sample', 'Sample 7 of 12 · Network'], ['lab.moved', 'moved 2 · true']]);
    expect(await page.evaluate(() => {
      const { bar, kept, badge, drawn } = window.__s;
      return [drawn.splice(0), ['counts', 'lab.sample', 'lab.moved'].every((id, index) => bar.itemElement(id) === kept[index]), bar.itemElement('lab.moved').querySelector('b') === badge];
    })).toEqual([['moved'], true, true]);

    // An item that leaves: its signal is aborted, its watch ends, and the others stay as they are.
    await page.evaluate(async () => {
      const s = window.__s;
      s.bar.content = ['counts', s.items.moved];
      await s.bar.updateComplete;
      s.drawn.length = 0;
      window.__ui.settings.set('lab.sample', 9);
      await new Promise((resolve) => setTimeout(resolve, 320));
    });
    expect(await page.evaluate(() => {
      const { bar, kept, drawn, signals } = window.__s;
      return [drawn.includes('sample'), signals.at(-1).aborted, bar.itemElement('lab.sample'), bar.itemElement('counts') === kept[0], bar.itemElement('lab.moved') === kept[2]];
    })).toEqual([false, true, null, true, true]);
    watch.assertClean();
  });

  test('bars-status-07: the name of the save item is the word it shows and then "Save workspace", in each state', async ({ page }) => {
    const watch = watchPage(page);
    await mountStatus(page, { documents: 'dirty', commands: true });
    const names = [
      ['saved', 'Saved', 'Saved. Save workspace'],
      ['dirty', 'Unsaved', 'Unsaved. Save workspace'],
      ['draft', 'Draft', 'Draft. Save workspace'],
      ['saving', 'Saving…', 'Saving… Save workspace'],
      ['error', 'Retry save', 'Retry save. Save workspace'],
    ];
    for (const [state, word, name] of names) {
      await page.evaluate((next) => { window.__s.setState(next); }, state);
      const save = page.getByRole('button', { name, exact: true });
      await expect(save).toHaveCount(1);
      // What is read on the button is the start of what a screen reader and a voice command are given.
      await expect(save).toHaveText(word);
      expect(name.startsWith(word)).toBe(true);
      // The name is the label alone: the time and the shortcut are in the description.
      await expect(save).toHaveAttribute('aria-label', name);
      await expect(save).toHaveAccessibleDescription(/\(Ctrl\+S\)$/);
    }
    // Still one button, found by the action in every state.
    await expect(page.getByRole('button', { name: 'Save workspace' })).toHaveCount(1);
    watch.assertClean();
  });

  test('bars-status-08: a compact bar does not draw the facts and keeps them as the live region; the save item is all it takes room for', async ({ page }) => {
    const watch = watchPage(page);
    await mountStatus(page, { props: { orientation: 'vertical', saveFace: 'stacked' }, width: 157 });
    const measure = () => page.evaluate(() => {
      const { bar } = window.__s;
      const facts = bar.querySelector('.helios-status-bar__facts');
      const box = (element) => { const rect = element.getBoundingClientRect(); return { width: rect.width, height: rect.height }; };
      return {
        compact: bar.hasAttribute('compact'),
        hidden: facts.classList.contains('helios-visually-hidden'),
        live: [facts.getAttribute('role'), facts.getAttribute('aria-live'), facts.getAttribute('aria-atomic')],
        facts: box(facts),
        bar: box(bar),
        save: box(bar.saveElement),
        // In the page for a screen reader: not `hidden`, not `display: none`, not `aria-hidden`.
        read: facts.checkVisibility({ visibilityProperty: true }) && !facts.closest('[aria-hidden="true"], [hidden]'),
        text: [...facts.children].filter((item) => !item.hidden).map((item) => item.querySelector('.helios-status-bar__value').textContent),
        scroll: [document.documentElement.scrollWidth <= innerWidth, document.documentElement.scrollHeight <= innerHeight],
      };
    });
    const drawn = await measure();
    expect(drawn).toMatchObject({ compact: false, hidden: false, live: ['status', 'polite', 'false'], read: true, text: ['77 nodes · 254 edges', '0 selected'] });
    expect(drawn.facts.height).toBeGreaterThan(20);
    expect(drawn.bar.height).toBeGreaterThan(drawn.save.height + 20);

    await page.evaluate(async () => {
      const { bar } = window.__s;
      window.__s.kept = [bar.querySelector('.helios-status-bar__facts'), bar.itemElement('selection'), bar.saveElement];
      bar.compact = true;
      await bar.updateComplete;
    });
    await frames(page);
    const compact = await measure();
    // The same region with the same texts, one pixel that is clipped away; the bar is as tall as its save item.
    expect(compact).toMatchObject({ compact: true, hidden: true, live: ['status', 'polite', 'false'], read: true, text: ['77 nodes · 254 edges', '0 selected'], scroll: [true, true] });
    expect(compact.facts).toEqual({ width: 1, height: 1 });
    expect(Math.abs(compact.bar.height - compact.save.height)).toBeLessThanOrEqual(1);
    expect(compact.save).toEqual(drawn.save);

    // A change is written to the region that is not drawn, as to one that is.
    await page.evaluate(() => { window.__s.select(3, 2); });
    await settled(page, [['counts', '77 nodes · 254 edges'], ['selection', '5 selected']]);
    await expect(page.getByRole('status')).toContainText('5 selected');
    expect((await measure()).bar).toEqual(compact.bar);

    // Drawn again: the same elements.
    expect(await page.evaluate(async () => {
      const { bar, kept } = window.__s;
      bar.compact = false;
      await bar.updateComplete;
      const facts = bar.querySelector('.helios-status-bar__facts');
      return [facts === kept[0], bar.itemElement('selection') === kept[1], bar.saveElement === kept[2], facts.classList.contains('helios-visually-hidden')];
    })).toEqual([true, true, true, false]);
    await frames(page);
    expect((await measure()).facts).toEqual(drawn.facts);
    watch.assertClean();
  });

  test('content: the order of the items, the layout item, and the save item first', async ({ page }) => {
    const watch = watchPage(page);
    await mountStatus(page, { documents: 'draft', props: { content: ['save', 'selection', 'layout', 'counts', 'nonsense'] } });
    expect(await page.evaluate(() => [...window.__s.bar.querySelector('.helios-status-bar__facts').parentNode.children].map((part) => part.className.split('__')[1]))).toEqual(['save', 'facts']);
    // The layout says something only while it runs.
    expect((await read(page)).items).toEqual([['selection', '0 selected'], ['counts', '77 nodes · 254 edges']]);
    await page.evaluate(() => { window.__s.running = true; window.__s.fire('layout:start'); });
    await settled(page, [['selection', '0 selected'], ['layout', 'Layout running'], ['counts', '77 nodes · 254 edges']]);
    await page.evaluate(() => { window.__s.running = false; window.__s.fire('layout:stop'); });
    await settled(page, [['selection', '0 selected'], ['counts', '77 nodes · 254 edges']]);

    // The default again: the elements of the items that stay are kept.
    expect(await page.evaluate(async () => {
      const { bar } = window.__s;
      const before = [bar.itemElement('counts'), bar.itemElement('selection'), bar.saveElement];
      bar.content = null;
      await bar.updateComplete;
      const facts = bar.querySelector('.helios-status-bar__facts');
      return {
        kept: [bar.itemElement('counts') === before[0], bar.itemElement('selection') === before[1], bar.saveElement === before[2]],
        order: [...facts.children].map((item) => item.dataset.itemId),
        parts: [...facts.parentNode.children].map((part) => part.className.split('__')[1]),
        layout: bar.itemElement('layout'),
      };
    })).toEqual({ kept: [true, true, true], order: ['counts', 'selection'], parts: ['facts', 'save'], layout: null });
    watch.assertClean();
  });

  test('vertical, as in the rail: one fact under the other, the heading over the counts; the stacked face of the save item', async ({ page }) => {
    const watch = watchPage(page);
    await mountStatus(page, { props: { orientation: 'vertical', saveFace: 'stacked' }, width: 157 });
    const boxes = await page.evaluate(() => {
      const { bar } = window.__s;
      const box = (element) => { const rect = element.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }; };
      const counts = bar.itemElement('counts');
      return {
        heading: box(counts.querySelector('.helios-status-bar__heading')),
        counts: box(counts.querySelector('.helios-status-bar__value')),
        selection: box(bar.itemElement('selection')),
        save: box(bar.saveElement),
        icon: box(bar.saveElement.querySelector('svg')),
        word: box(bar.saveElement.querySelector('.helios-status-bar__save-word')),
        face: bar.saveElement.dataset.face,
        muted: getComputedStyle(bar.itemElement('selection')).fontSize,
      };
    });
    expect(boxes.heading.bottom).toBeLessThanOrEqual(boxes.counts.top);
    expect(boxes.counts.bottom).toBeLessThanOrEqual(boxes.selection.top);
    expect(boxes.selection.bottom).toBeLessThanOrEqual(boxes.save.top);
    // The word under the icon.
    expect(boxes.face).toBe('stacked');
    expect(boxes.icon.bottom).toBeLessThanOrEqual(boxes.word.top);
    expect(boxes.muted).toBe('12px');
    watch.assertClean();
  });
});
