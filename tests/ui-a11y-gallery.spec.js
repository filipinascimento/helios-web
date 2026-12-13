// The accessibility walk over the component gallery: docs/ui/spec/16_testing.md, section 7 (roles and names,
// preferences). Every state of every gallery entry is mounted alone; the walk of tests/ui-a11y-walk.js checks
// its focusable and interactive elements.
import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';
import { compareGaps, sortFindings, walk } from './ui-a11y-walk.js';

// Real gaps found by the walk: `entry/state | element | problem`. The test fails on a new gap, and when a listed
// one is fixed (remove it here then).
const KNOWN_GAPS = Object.freeze([
  'panel-header/compact | helios-tab-bar > button.helios-tab-bar__tab | tab controls no panel',
  'panel-header/inline | helios-tab-bar > button.helios-tab-bar__tab | tab controls no panel',
  'panel-header/stacked | helios-tab-bar > button.helios-tab-bar__tab | tab controls no panel',
  'panel-header/tabs | helios-tab-bar > button.helios-tab-bar__tab | tab controls no panel',
  'tab-bar/fixed | helios-tab-bar > button.helios-tab-bar__tab | tab controls no panel',
  'tab-bar/icons | helios-tab-bar > button.helios-tab-bar__tab | tab controls no panel',
  'tab-bar/labels | helios-tab-bar > button.helios-tab-bar__tab | tab controls no panel',
  'tab-bar/states | helios-tab-bar > button.helios-tab-bar__tab | tab controls no panel',
  'tab-bar/text | helios-tab-bar > button.helios-tab-bar__tab | tab controls no panel',
]);

// Under `forcedColors: 'active'`: controls with no border and no outline.
const KNOWN_FORCED_GAPS = Object.freeze([
  'attribute-list/actions | helios-attribute-list > button.helios-attribute-list__name | no boundary in forced colours',
  'attribute-list/bound | helios-attribute-list > button.helios-attribute-list__name | no boundary in forced colours',
  'attribute-list/default | helios-attribute-list > button.helios-attribute-list__name | no boundary in forced colours',
  'attribute-list/network | helios-attribute-list > button.helios-attribute-list__name | no boundary in forced colours',
  'attribute-list/noValues | helios-attribute-list > button.helios-attribute-list__name | no boundary in forced colours',
  'data-table/actions | helios-data-table > button.helios-data-table__id | no boundary in forced colours',
  'data-table/default | helios-data-table > button.helios-data-table__id | no boundary in forced colours',
  'data-table/many | helios-data-table > button.helios-data-table__id | no boundary in forced colours',
  'data-table/plain | helios-data-table > button.helios-data-table__id | no boundary in forced colours',
  'direction-globe/angles | helios-direction-globe > button.helios-direction-globe__globe | no boundary in forced colours',
  'direction-globe/axis | helios-direction-globe > button.helios-direction-globe__globe | no boundary in forced colours',
  'direction-globe/axisBack | helios-direction-globe > button.helios-direction-globe__globe | no boundary in forced colours',
  'direction-globe/back | helios-direction-globe > button.helios-direction-globe__globe | no boundary in forced colours',
  'direction-globe/basis | helios-direction-globe > button.helios-direction-globe__globe | no boundary in forced colours',
  'direction-globe/bound | helios-direction-globe > button.helios-direction-globe__globe | no boundary in forced colours',
  'direction-globe/default | helios-direction-globe > button.helios-direction-globe__globe | no boundary in forced colours',
  'direction-globe/disabled | helios-direction-globe > button.helios-direction-globe__globe | no boundary in forced colours',
  'dock-row/corners | helios-row-ends > button.helios-row-ends__grip | no boundary in forced colours',
  'document-list/bare | helios-document-list > button.helios-document-list__manage | no boundary in forced colours',
  'document-list/bare | helios-document-list > button.helios-document-list__open | no boundary in forced colours',
  'document-list/default | helios-document-list > button.helios-document-list__manage | no boundary in forced colours',
  'document-list/default | helios-document-list > button.helios-document-list__open | no boundary in forced colours',
  'inspector-grid/default | helios-inspector-grid > button.helios-inspector-grid__name | no boundary in forced colours',
  'inspector-grid/edge | helios-inspector-grid > button.helios-inspector-grid__name | no boundary in forced colours',
  'inspector-grid/readOnly | helios-inspector-grid > button.helios-inspector-grid__name | no boundary in forced colours',
  'inspector-grid/search | helios-inspector-grid > button.helios-inspector-grid__name | no boundary in forced colours',
  'inspector-grid/several | helios-inspector-grid > button.helios-inspector-grid__name | no boundary in forced colours',
  'inspector-grid/vector | helios-inspector-grid > button.helios-inspector-grid__name | no boundary in forced colours',
  'navigation-rail/default | helios-navigation-rail > button.helios-navigation-rail__arrange | no boundary in forced colours',
  'navigation-rail/default | helios-navigation-rail > button.helios-navigation-rail__fold | no boundary in forced colours',
  'navigation-rail/default | helios-navigation-rail > button.helios-navigation-rail__item | no boundary in forced colours',
  'navigation-rail/empty | helios-navigation-rail > button.helios-navigation-rail__arrange | no boundary in forced colours',
  'navigation-rail/empty | helios-navigation-rail > button.helios-navigation-rail__fold | no boundary in forced colours',
  'navigation-rail/empty | helios-navigation-rail > button.helios-navigation-rail__item | no boundary in forced colours',
  'navigation-rail/expanded | helios-navigation-rail > button.helios-navigation-rail__arrange | no boundary in forced colours',
  'navigation-rail/expanded | helios-navigation-rail > button.helios-navigation-rail__fold | no boundary in forced colours',
  'navigation-rail/expanded | helios-navigation-rail > button.helios-navigation-rail__item | no boundary in forced colours',
  'navigation-rail/host | helios-navigation-rail > button.helios-navigation-rail__arrange | no boundary in forced colours',
  'navigation-rail/host | helios-navigation-rail > button.helios-navigation-rail__fold | no boundary in forced colours',
  'navigation-rail/host | helios-navigation-rail > button.helios-navigation-rail__item | no boundary in forced colours',
  'navigation-rail/plain | helios-navigation-rail > button.helios-navigation-rail__arrange | no boundary in forced colours',
  'navigation-rail/plain | helios-navigation-rail > button.helios-navigation-rail__fold | no boundary in forced colours',
  'navigation-rail/plain | helios-navigation-rail > button.helios-navigation-rail__item | no boundary in forced colours',
  'navigation-rail/short | helios-navigation-rail > button.helios-navigation-rail__arrange | no boundary in forced colours',
  'navigation-rail/short | helios-navigation-rail > button.helios-navigation-rail__fold | no boundary in forced colours',
  'navigation-rail/short | helios-navigation-rail > button.helios-navigation-rail__item | no boundary in forced colours',
  'navigation-rail/strip | helios-navigation-rail > button.helios-navigation-rail__arrange | no boundary in forced colours',
  'navigation-rail/strip | helios-navigation-rail > button.helios-navigation-rail__item | no boundary in forced colours',
  'navigation-rail/strip | helios-status-bar > button.helios-status-bar__save | no boundary in forced colours',
  'stat-list/actions | helios-stat-list > button.helios-stat-list__action | no boundary in forced colours',
  'window/cascade | helios-window > button.helios-window__grip | no boundary in forced colours',
  'window/host | helios-window > button.helios-window__grip | no boundary in forced colours',
  'window/panel | helios-window > button.helios-window__grip | no boundary in forced colours',
  'window/sized | helios-window > button.helios-window__grip | no boundary in forced colours',
]);

// Only in one engine: WebKit draws no border on a plain native button under forced colours (the buttons of the
// tooltip entry are the gallery's own anchors, not a component).
const KNOWN_FORCED_GAPS_BY_ENGINE = Object.freeze({
  webkit: [
    'tooltip/edge | helios-scope > button | no boundary in forced colours',
    'tooltip/hint | helios-scope > button | no boundary in forced colours',
    'tooltip/name | helios-scope > button | no boundary in forced colours',
  ],
});

// Under `reducedMotion: 'reduce'`: transitions and animations that still run.
const KNOWN_MOTION_GAPS = Object.freeze([
]);

async function mount(page, entryId, stateId) {
  return page.evaluate(async ([entryId, stateId]) => {
    const { mountState, stage } = window.__ui;
    stage.replaceChildren();
    const mounted = mountState(stage, entryId, stateId, { theme: 'dark', size: 'pointer' });
    await mounted.element.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return true;
  }, [entryId, stateId]);
}

// Marks the elements of the mounted state that open something on a click, and returns them. Runs in the page.
function tagOpeners(entryId) {
  const stage = window.__ui.stage;
  const found = [...stage.querySelectorAll('[aria-haspopup]:not([aria-haspopup="false"]), button')]
    .filter((element) => (element.matches('[aria-haspopup]') || entryId === 'dialog') && !element.disabled
      && element.getAttribute('aria-expanded') !== 'true' && element.checkVisibility());
  for (const old of stage.querySelectorAll('[data-a11y-opener]')) old.removeAttribute('data-a11y-opener');
  return found.slice(0, 4).map((element, index) => {
    element.dataset.a11yOpener = '';
    return { index, text: (element.textContent || element.getAttribute('aria-label') || element.localName).trim().slice(0, 40) };
  });
}

const statesOf = (page) => page.evaluate(() => window.__ui.entries.flatMap((entry) => Object.keys(entry.states).map((state) => [entry.id, state])));

test.describe('accessibility walk of the gallery', () => {
  test.describe.configure({ timeout: 240_000 });

  test('every focusable element has a name, references resolve, tabs have panels, dialogs have names', async ({ page }) => {
    const watch = watchPage(page);
    await openGallery(page);
    const states = await statesOf(page);
    const findings = [];
    let count = 0;
    let opens = 0;
    for (const [entryId, stateId] of states) {
      await mount(page, entryId, stateId);
      const result = await walk(page, { root: 'body', where: `${entryId}/${stateId}` });
      count += result.count;
      findings.push(...result.findings);
      // What opens on a click (a menu, a list, a dialog) is walked open, each from a fresh mount.
      const openers = await page.evaluate(tagOpeners, entryId);
      for (const opener of openers) {
        await mount(page, entryId, stateId);
        const button = page.locator('[data-a11y-opener]').nth(opener.index);
        await page.evaluate(tagOpeners, entryId);
        await button.click();
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const opened = await walk(page, { root: 'body', where: `${entryId}/${stateId} opened by "${opener.text}"` });
        count += opened.count;
        opens += 1;
        findings.push(...opened.findings);
        await page.keyboard.press('Escape');
      }
    }
    console.log(`walked ${states.length} states and ${opens} opened overlays, ${count} elements`);
    if (process.env.A11Y_PRINT) console.log(sortFindings([...new Set(findings)]).join('\n'));
    const { added, fixed } = compareGaps(findings, KNOWN_GAPS);
    expect(added, 'new gaps').toEqual([]);
    expect(fixed, 'gaps fixed: remove them from KNOWN_GAPS').toEqual([]);
    watch.assertClean();
  });

  // theme-14 and theme-13 over the whole gallery: what the views spec checks per panel.
  for (const [mode, media, known] of [
    ['forced', { forcedColors: 'active' }, KNOWN_FORCED_GAPS],
    ['motion', { reducedMotion: 'reduce' }, KNOWN_MOTION_GAPS],
  ]) {
    const title = mode === 'forced'
      ? 'under forced colours every control that draws a box keeps a visible border or outline'
      : 'under reduced motion nothing runs an animation or a transition longer than 0.01 s';
    test(title, async ({ page, browserName }) => {
      const watch = watchPage(page);
      await openGallery(page);
      await page.emulateMedia({ colorScheme: 'dark', ...media });
      const applies = await page.evaluate((mode) => matchMedia(mode === 'forced' ? '(forced-colors: active)' : '(prefers-reduced-motion: reduce)').matches, mode);
      test.skip(!applies, `${browserName} does not emulate this preference`);
      const states = await statesOf(page);
      const findings = [];
      let count = 0;
      for (const [entryId, stateId] of states) {
        await mount(page, entryId, stateId);
        const result = await walk(page, { root: 'body', where: `${entryId}/${stateId}`, mode });
        count += result.count;
        findings.push(...result.findings);
      }
      console.log(`${mode}: walked ${states.length} states, ${count} elements`);
      if (process.env.A11Y_PRINT) console.log(sortFindings([...new Set(findings)]).join('\n'));
      const extra = mode === 'forced' ? KNOWN_FORCED_GAPS_BY_ENGINE[browserName] ?? [] : [];
      const { added, fixed } = compareGaps(findings, [...known, ...extra]);
      expect(added, 'new gaps').toEqual([]);
      expect(fixed, 'gaps fixed: remove them from the list').toEqual([]);
      watch.assertClean();
    });
  }
});
