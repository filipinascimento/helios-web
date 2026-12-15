// The tooltip written in the page, and the service behind it:
// docs/ui/spec/06_windows_and_overlays.md, section 8.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

// A scope with a box, an overlay layer and a tooltip service of its own.
// Three anchors: an icon-only button, a labelled field, and a tool at the end edge.
const desk = () => `({ lib, el }) => {
  const box = el('div', { id: 'desk', style: { position: 'relative', inlineSize: '600px', blockSize: '300px', overflow: 'hidden' } });
  const layer = new lib.OverlayLayer({ host: box });
  lib.provide(box, 'overlay', layer);
  lib.provide(box, 'tooltips', layer.tooltips);
  const at = (top, side, value) => ({ position: 'absolute', insetBlockStart: top + 'px', [side]: value + 'px', inlineSize: '40px', blockSize: '26px', padding: '0' });
  box.append(
    el('button', { id: 'before', type: 'button', text: 'b', tabIndex: 0, style: at(100, 'insetInlineStart', 20) }),
    el('button', { id: 'fit', type: 'button', text: '⤢', tabIndex: 0, style: at(100, 'insetInlineStart', 100) }),
    el(lib.HeliosTooltip, { id: 'fit-tip', anchor: 'fit', kind: 'name' }, 'Fit network'),
    el('button', { id: 'opacity', type: 'button', text: 'o', tabIndex: 0, style: at(100, 'insetInlineStart', 200) },
      el(lib.HeliosTooltip, { id: 'opacity-tip', text: 'How much of each edge shows' })),
    el('button', { id: 'edge', type: 'button', text: '↗', tabIndex: 0, 'aria-label': 'Open', style: at(100, 'insetInlineEnd', 2) }),
    el(lib.HeliosTooltip, { id: 'edge-tip', anchor: 'edge', kind: 'name', text: 'Open in a new window' }),
  );
  window.__desk = box;
  window.__tooltips = layer.tooltips;
  return box;
}`;

const bubble = (page) => page.evaluate(() => {
  const tip = window.__tooltips.element;
  if (!tip) return null;
  const rect = (element) => { const box = element.getBoundingClientRect(); return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height }; };
  return { text: tip.textContent, kind: tip.dataset.kind, role: tip.getAttribute('role'), box: rect(tip), anchor: window.__tooltips.anchor.id, anchorBox: rect(window.__tooltips.anchor), desk: rect(window.__desk) };
});

test.describe('tooltip', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 700 });
  });
  test.afterEach(() => watch.assertClean());

  test('windows-tooltip-01 and -02: hovering shows the tooltip after a moment; keyboard focus shows it at once; Escape hides it', async ({ page }) => {
    await mountCustom(page, desk());
    const tooltip = page.getByRole('tooltip');
    // Hover: not at once, then with the name, below the anchor, centred, 4 pixels away.
    await page.locator('#fit').hover();
    await page.waitForTimeout(150);
    await expect(tooltip).toHaveCount(0);
    await expect(tooltip).toHaveText('Fit network');
    let now = await bubble(page);
    expect(now.kind).toBe('name');
    expect(Math.round(now.box.top - now.anchorBox.bottom)).toBe(4);
    expect(Math.abs((now.box.left + now.box.right) / 2 - (now.anchorBox.left + now.anchorBox.right) / 2)).toBeLessThanOrEqual(1);
    // One tooltip for the scope, in its overlay layer.
    expect(await page.evaluate(() => [document.querySelectorAll('[role="tooltip"]').length, document.querySelector('[role="tooltip"]').parentNode.className])).toEqual([1, 'helios-overlay-layer']);
    // The pointer leaves: hidden.
    await page.mouse.move(5, 5);
    await expect(tooltip).toHaveCount(0);

    // Keyboard focus: at once. A hint opens above, 8 pixels away.
    await page.locator('#fit').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#opacity')).toBeFocused();
    now = await bubble(page);
    expect(now?.text).toBe('How much of each edge shows');
    expect(now.kind).toBe('hint');
    expect(now.role).toBe('tooltip');
    expect(Math.round(now.anchorBox.top - now.box.bottom)).toBe(8);
    // Escape hides it, and focus stays.
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
    await expect(page.locator('#opacity')).toBeFocused();
    // Focus that moves on shows the next one, and a press hides it.
    await page.keyboard.press('Tab');
    await expect(tooltip).toHaveText('Open in a new window');
    await page.mouse.click(300, 250);
    await expect(tooltip).toHaveCount(0);
  });

  test('a tooltip the pointer brought does not stay behind when the browser never says that the pointer left', async ({ page }) => {
    await mountCustom(page, desk());
    const tooltip = page.getByRole('tooltip');
    await page.locator('#fit').hover();
    await expect(tooltip).toHaveText('Fit network');
    // Chromium sends no boundary events after the text under the pointer was replaced: the same, in every browser.
    await page.evaluate(() => {
      window.__stop = new AbortController();
      for (const type of ['pointerout', 'pointerleave', 'mouseout', 'mouseleave']) {
        window.addEventListener(type, (event) => event.stopImmediatePropagation(), { capture: true, signal: window.__stop.signal });
      }
    });
    // Moving inside the anchor keeps it; moving elsewhere hides it.
    const box = await page.locator('#fit').boundingBox();
    await page.mouse.move(box.x + 6, box.y + 6);
    await page.mouse.move(box.x + 12, box.y + 9);
    await expect(tooltip).toHaveText('Fit network');
    await page.mouse.move(box.x + 30, box.y + 120, { steps: 3 });
    await expect(tooltip).toHaveCount(0);
    await page.evaluate(() => { window.__stop.abort(); });

    // A tooltip the keyboard brought belongs to the focus: the pointer moving elsewhere leaves it.
    await page.locator('#before').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#fit')).toBeFocused();
    await expect(tooltip).toHaveText('Fit network');
    await page.mouse.move(box.x + 40, box.y + 150, { steps: 3 });
    await page.mouse.move(box.x + 60, box.y + 160, { steps: 3 });
    await expect(tooltip).toHaveText('Fit network');
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
  });
});
