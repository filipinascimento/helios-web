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
});
