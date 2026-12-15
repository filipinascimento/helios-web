// The accessibility pass over the built-in views: docs/ui/spec/16_testing.md, section 7. Each view, each tab, on
// the studio preset over a real Helios instance: the walk of tests/ui-a11y-walk.js (names, references, tabs,
// dialogs), the Tab order from the panel header, 200% zoom (1280 by 720 at a scale of 2: a viewport of 640 by 360
// CSS pixels with deviceScaleFactor 2), forced colours and reduced motion.
//
// F6 between panels (panels-panel-10 in tests/ui-commands.spec.js), the rail's arrow keys (tests/ui-bars-rail.spec.js)
// and Escape in overlays (tests/ui-windows-*.spec.js) are tested there and not here.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';
import { compareGaps, sortFindings, walk } from './ui-a11y-walk.js';

// Real gaps: `view/tab | element | problem`. A test fails on a new gap, and when a listed one is fixed (remove it).
const KNOWN_GAPS = Object.freeze({
  names: [
  ],
  keyboard: [
  ],
  zoom: [
    'mapping/nodes | helios-palette-picker > button.helios-palette-picker__trigger | clipped at 200% (text cut)',
  ],
  forced: [
  ],
  motion: [
  ],
});

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// The engine with the studio preset over it. The interface is `window.__shell`. Returns the views and their tabs.
async function openStudio(page, { width = 1280, height = 720 } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  return page.evaluate(async () => {
    const { lib, helios } = window.__ui;
    const ui = new lib.HeliosUI({
      helios, preset: 'studio', documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false, drafts: false },
    });
    window.__shell = ui;
    await ui.ready;
    return lib.BUILTIN_VIEWS.map((View) => [View.id, Object.keys(View.tabs ?? {})]);
  });
}

// Opens a view on a tab and marks its panel with `data-a11y-panel`.
async function show(page, id, tab) {
  await page.evaluate(async ([id, tab]) => {
    const ui = window.__shell;
    for (const old of document.querySelectorAll('[data-a11y-panel]')) old.removeAttribute('data-a11y-panel');
    ui.open(id, { tab });
    const panel = ui.panel(id);
    await panel.updateComplete;
    panel.dataset.a11yPanel = '';
  }, [id, tab]);
  await frames(page, 4);
  // The tab asked for is the one shown.
  const selected = await page.evaluate(() => document.querySelector('[data-a11y-panel] [role="tab"][aria-selected="true"]')?.textContent.trim() ?? null);
  return selected;
}

// The engine and the browser may warn about things that are not the interface's.
function expectQuiet(watch) {
  const browserNote = (text) => text.startsWith('[.WebGL-') || text.includes('GPU stall due to ReadPixels')
    // Firefox's performance note about a position that follows scrolling (reported, not an accessibility gap).
    || text.includes('scroll-linked positioning effect');
  expect(watch.warnings.filter((text) => !browserNote(text))).toEqual([]);
  watch.assertClean();
}

function expectGaps(findings, known) {
  const { added, fixed } = compareGaps(findings, known);
  expect(added, 'new gaps').toEqual([]);
  expect(fixed, 'gaps fixed: remove them from KNOWN_GAPS').toEqual([]);
}

function print(findings) {
  if (process.env.A11Y_PRINT) console.log(sortFindings([...new Set(findings)]).join('\n'));
}

// Runs in the page: marks the controls of the panel that Tab stops at, in document order, and returns their
// labels. Controls of a roving group (tabindex -1 but one) are reached with the arrow keys, not here.
function tagStops() {
  const panel = document.querySelector('[data-a11y-panel]');
  const header = panel.querySelector('.helios-panel__header') ?? panel.firstElementChild;
  for (const old of document.querySelectorAll('[data-a11y-stop]')) old.removeAttribute('data-a11y-stop');
  const stops = [...panel.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')].filter((element) => element.tabIndex >= 0
    && !element.disabled && !(element.localName === 'input' && element.type === 'hidden') && !element.closest('[inert], [aria-hidden="true"]')
    && (element.checkVisibility ? element.checkVisibility({ visibilityProperty: true }) : element.getClientRects().length > 0)
    && !header.contains(element));
  const label = (element) => {
    let host = element.parentElement;
    while (host && !host.localName.startsWith('helios-')) host = host.parentElement;
    const own = `${element.localName}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
    return `${host ? `${host.localName} > ` : ''}${own}`;
  };
  stops.forEach((element, index) => { element.dataset.a11yStop = String(index); });
  // The start: the panel header, made focusable for the test if nothing in it is.
  const start = [...header.querySelectorAll('button, [tabindex]')].find((element) => element.tabIndex >= 0 && !element.disabled && element.getClientRects().length);
  if (start) start.focus();
  else { header.tabIndex = -1; header.focus(); }
  return stops.map(label);
}

test.describe('accessibility of the built-in views', () => {
  test.describe.configure({ timeout: 300_000 });

  test('names, references, tabs and dialogs in every tab of every view', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    const views = await openStudio(page);
    const findings = [];
    let count = 0;
    let tabs = 0;
    for (const [id, list] of views) {
      for (const tab of list) {
        await show(page, id, tab);
        const result = await walk(page, { root: '[data-a11y-panel]', where: `${id}/${tab}` });
        count += result.count;
        tabs += 1;
        findings.push(...result.findings);
      }
    }
    // The workspace around the panels: the rail, the canvas toolbar, the status bar.
    await page.evaluate(() => { window.__shell.workspace?.setAttribute?.('data-a11y-shell', ''); document.querySelector('.helios-workspace')?.setAttribute('data-a11y-shell', ''); });
    const shell = await walk(page, { root: '[data-a11y-shell]', where: 'workspace' });
    count += shell.count;
    findings.push(...shell.findings);
    console.log(`names: ${views.length} views, ${tabs} tabs, the workspace, ${count} elements`);
    print(findings);
    expectGaps(findings, KNOWN_GAPS.names);
    expectQuiet(watch);
  });

  test('Tab from the panel header reaches every control of each tab, the first and the last included', async ({ page, browserName }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    const views = await openStudio(page);
    // Safari moves to buttons with Tab only when the system setting allows it; Option+Tab moves to every control.
    const key = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    const findings = [];
    let count = 0;
    for (const [id, list] of views) {
      for (const tab of list) {
        await show(page, id, tab);
        const stops = await page.evaluate(tagStops);
        count += stops.length;
        const reached = new Set();
        for (let press = 0; press < stops.length * 2 + 20; press += 1) {
          await page.keyboard.press(key);
          const at = await page.evaluate(() => {
            const active = document.activeElement;
            if (!active?.closest('[data-a11y-panel]')) return 'out';
            return active.dataset.a11yStop ?? 'other';
          });
          if (at === 'out') break;
          if (at !== 'other') reached.add(Number(at));
        }
        // A roving group makes its other items -1 once focus enters it: they are reached with the arrow keys.
        const roving = new Set(await page.evaluate(() => [...document.querySelectorAll('[data-a11y-stop]')]
          .filter((element) => element.tabIndex < 0).map((element) => Number(element.dataset.a11yStop))));
        stops.forEach((label, index) => {
          if (reached.has(index) || roving.has(index)) return;
          const which = index === 0 ? 'the first control' : index === stops.length - 1 ? 'the last control' : 'a control';
          findings.push(`${id}/${tab} | ${label} | not reached by Tab (${which})`);
        });
        if (!stops.length) findings.push(`${id}/${tab} | panel | no control reached by Tab`);
      }
    }
    console.log(`keyboard: ${count} stops`);
    print(findings);
    expectGaps([...new Set(findings)], KNOWN_GAPS.keyboard);
    expectQuiet(watch);
  });

  for (const [mode, media] of [['forced', { forcedColors: 'active' }], ['motion', { reducedMotion: 'reduce' }]]) {
    const title = mode === 'forced'
      ? 'under forced colours every control that draws a box keeps a visible border or outline'
      : 'under reduced motion no element of a panel runs an animation or a transition longer than 0.01 s';
    test(title, async ({ page, browserName }) => {
      const watch = watchPage(page);
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.emulateMedia(media);
      const views = await openStudio(page);
      const applies = await page.evaluate((mode) => matchMedia(mode === 'forced' ? '(forced-colors: active)' : '(prefers-reduced-motion: reduce)').matches, mode);
      test.skip(!applies, `${browserName} does not emulate this preference`);
      const findings = [];
      let count = 0;
      for (const [id, list] of views) {
        for (const tab of list) {
          await show(page, id, tab);
          const result = await walk(page, { root: '[data-a11y-panel]', where: `${id}/${tab}`, mode });
          count += result.count;
          findings.push(...result.findings);
        }
      }
      console.log(`${mode}: ${count} elements`);
      print(findings);
      expectGaps(findings, KNOWN_GAPS[mode]);
      expectQuiet(watch);
    });
  }

  test.describe('at 200% zoom', () => {
    // 1280 by 720 at 200%: the page lays out in 640 by 360 CSS pixels, drawn at a scale of 2.
    test.use({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 2 });

    test('no panel scrolls sideways, and no control is clipped by the panel, overlaps another or breaks a short word', async ({ page }) => {
      const watch = watchPage(page);
      const views = await openStudio(page, { width: 640, height: 360 });
      const findings = [];
      let count = 0;
      for (const [id, list] of views) {
        for (const tab of list) {
          await show(page, id, tab);
          if (process.env.A11Y_SHOT) await page.screenshot({ path: `${process.env.A11Y_SHOT}/${id}-${tab}.png` });
          const result = await page.evaluate((where) => {
            const panel = document.querySelector('[data-a11y-panel]');
            const out = [];
            const details = [];
            const rendered = (element) => (element.checkVisibility ? element.checkVisibility({ visibilityProperty: true }) : element.getClientRects().length > 0);
            const label = (element) => {
              let host = element.parentElement;
              while (host && !host.localName.startsWith('helios-')) host = host.parentElement;
              const own = `${element.localName}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
              return `${host && !own.startsWith(`${host.localName}.`) ? `${host.localName} > ` : ''}${own}`;
            };
            // A horizontal scrollbar: the panel, or anything in it, scrolls sideways.
            for (const element of [panel, ...panel.querySelectorAll('*')]) {
              if (!rendered(element)) continue;
              const style = getComputedStyle(element);
              if (/(auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1) {
                out.push(`${where} | ${label(element)} | horizontal scrollbar at 200%`);
                details.push(`scrollWidth ${element.scrollWidth} > clientWidth ${element.clientWidth}`);
              }
            }
            const controls = [...panel.querySelectorAll('button, a[href], input, select, textarea, [role="switch"], [role="slider"], [role="radio"], [role="checkbox"], [role="combobox"], [role="spinbutton"], [role="tab"], [tabindex]:not([tabindex="-1"])')]
              .filter((element) => rendered(element) && !element.closest('[aria-hidden="true"]') && Number(getComputedStyle(element).opacity) > 0)
              .filter((element) => { const r = element.getBoundingClientRect(); return r.width > 1 && r.height > 1; });
            // Clipped: a part of the control lies outside the panel, or outside an element between them that hides
            // its overflow on that axis (a scrolling axis is not clipping: the control can be scrolled to).
            for (const element of controls) {
              const r = element.getBoundingClientRect();
              let clipped = false;
              let scrollsX = false;
              let scrollsY = false;
              for (let node = element.parentElement; node && !clipped; node = node === panel ? null : node.parentElement) {
                const style = getComputedStyle(node);
                const box = node.getBoundingClientRect();
                // Once a scrolling box lies between the control and this one, the control can be scrolled to.
                const hidesX = !scrollsX && (node === panel || /(hidden|clip)/.test(style.overflowX));
                const hidesY = !scrollsY && /(hidden|clip)/.test(style.overflowY);
                if (/(auto|scroll)/.test(style.overflowX)) scrollsX = true;
                if (/(auto|scroll)/.test(style.overflowY)) scrollsY = true;
                if (hidesX && (r.left < box.left - 0.5 || r.right > box.right + 0.5)) clipped = `x by ${label(node)} [${Math.round(box.left)},${Math.round(box.right)}] control [${Math.round(r.left)},${Math.round(r.right)}]`;
                if (hidesY && (r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5)) clipped = `y by ${label(node)} [${Math.round(box.top)},${Math.round(box.bottom)}] control [${Math.round(r.top)},${Math.round(r.bottom)}]`;
              }
              // The text of a control cut short (an ellipsis or a hidden overflow) is clipped too.
              const cut = [element, ...element.querySelectorAll('*')].find((node) => {
                if (!node.textContent.trim() || !rendered(node)) return false;
                const style = getComputedStyle(node);
                return /(hidden|clip)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1;
              });
              if (cut && !clipped) clipped = `text cut in ${label(cut)}: "${cut.textContent.trim().slice(0, 40)}"`;
              if (clipped) out.push(`${where} | ${label(element)} | clipped at 200%${clipped.startsWith('text') ? ' (text cut)' : ''}`), details.push(clipped);
            }
            // A short word of a control drawn in pieces: the control was squeezed until its text broke inside a word.
            // (A long token, such as the name of an attribute, may be broken: nothing else makes it fit.)
            for (const element of controls) {
              const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
              const broken = [];
              for (let text = walker.nextNode(); text; text = walker.nextNode()) {
                const holder = text.parentElement;
                if (!rendered(holder) || holder.closest('.helios-visually-hidden')) continue;
                const held = holder.getBoundingClientRect();
                if (held.width <= 2 || held.height <= 2) continue;
                for (const match of text.data.matchAll(/(?<![\p{L}\p{N}_])\p{L}{2,12}(?![\p{L}\p{N}_])/gu)) {
                  const range = document.createRange();
                  range.setStart(text, match.index);
                  range.setEnd(text, match.index + match[0].length);
                  if (new Set([...range.getClientRects()].map((piece) => Math.round(piece.top))).size > 1) broken.push(match[0]);
                }
              }
              if (broken.length) out.push(`${where} | ${label(element)} | a word is broken at 200%`), details.push(broken.join(', '));
            }
            // What shows of a control: its box cut by every box between it and the panel that clips its overflow,
            // except the panel's own scrolling content, which every control can be scrolled into.
            const content = panel.querySelector('.helios-panel__content');
            const visible = (element) => {
              const r = element.getBoundingClientRect();
              let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
              for (let node = element.parentElement; node && node !== content; node = node === panel ? null : node.parentElement) {
                if (content?.contains(node) && node.parentElement === content) continue;
                const style = getComputedStyle(node);
                const box = node.getBoundingClientRect();
                if (node === panel || style.overflowX !== 'visible') { left = Math.max(left, box.left); right = Math.min(right, box.right); }
                if (node === panel || style.overflowY !== 'visible') { top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom); }
              }
              return { left, top, right, bottom };
            };
            // Overlap: two controls, neither inside the other, share more than one square pixel of what shows.
            for (let a = 0; a < controls.length; a += 1) {
              for (let b = a + 1; b < controls.length; b += 1) {
                const [one, two] = [controls[a], controls[b]];
                if (one.contains(two) || two.contains(one) || one.closest('label')?.contains(two) || two.closest('label')?.contains(one)) continue;
                const p = visible(one);
                const q = visible(two);
                const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
                const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
                if (w > 1 && h > 1) {
                  out.push(`${where} | ${label(one)} + ${label(two)} | overlaps at 200%`);
                  details.push(`${(one.getAttribute('aria-label') || one.textContent).trim().slice(0, 30)} / ${(two.getAttribute('aria-label') || two.textContent).trim().slice(0, 30)}`);
                }
              }
            }
            return { count: controls.length, findings: out, details };
          }, `${id}/${tab}`);
          count += result.count;
          findings.push(...result.findings);
          if (process.env.A11Y_PRINT) result.findings.forEach((item, index) => console.log(`  detail: ${item} :: ${result.details[index] ?? ''}`));
        }
      }
      console.log(`zoom: ${count} controls`);
      print(findings);
      expectGaps([...new Set(findings)], KNOWN_GAPS.zoom);
      expectQuiet(watch);
    });
  });
});
