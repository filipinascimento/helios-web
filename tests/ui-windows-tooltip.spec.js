// The tooltip written in the page, and the service behind it:
// docs/ui/spec/06_windows_and_overlays.md, section 8.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 2) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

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

  test('the element is never shown; its anchor is named or described by it', async ({ page }) => {
    await mountCustom(page, desk());
    const state = await page.evaluate(() => {
      const tip = (id) => document.getElementById(id);
      return {
        shown: ['fit-tip', 'opacity-tip', 'edge-tip'].map((id) => tip(id).getClientRects().length),
        roles: ['fit-tip', 'opacity-tip'].map((id) => tip(id).getAttribute('role')),
        anchors: [tip('fit-tip').anchorElement.id, tip('opacity-tip').anchorElement.id, tip('edge-tip').anchorElement.id],
        // A name: the anchor without one is named by the element.
        fit: [document.getElementById('fit').getAttribute('aria-labelledby'), document.getElementById('fit').getAttribute('aria-describedby')],
        // A hint: the anchor is described by it. The text given as a property is written in the element.
        opacity: [document.getElementById('opacity').getAttribute('aria-describedby'), document.getElementById('opacity').getAttribute('aria-labelledby'), tip('opacity-tip').textContent],
        // An anchor that has a name keeps it.
        edge: [document.getElementById('edge').getAttribute('aria-label'), document.getElementById('edge').getAttribute('aria-labelledby'), document.getElementById('edge').getAttribute('aria-describedby')],
        titles: document.querySelectorAll('#desk [title]').length,
      };
    });
    expect(state).toEqual({
      shown: [0, 0, 0],
      roles: [null, null],
      anchors: ['fit', 'opacity', 'edge'],
      fit: ['fit-tip', null],
      opacity: ['opacity-tip', null, 'How much of each edge shows'],
      edge: ['Open', null, null],
      titles: 0,
    });
    // The accessibility tree has the names and the description.
    await expect(page.getByRole('button', { name: 'Fit network' })).toHaveCount(1);
    await expect(page.locator('#opacity')).toHaveAccessibleDescription('How much of each edge shows');
  });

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

  test('windows-tooltip-04: the tooltip of a tool at the edge of the scope stays inside the scope', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => document.getElementById('edge-tip').show());
    await expect(page.getByRole('tooltip')).toHaveText('Open in a new window');
    const now = await bubble(page);
    expect(now.anchor).toBe('edge');
    // Wider than the room beside its anchor: kept 4 pixels inside.
    expect(now.box.width).toBeGreaterThan(60);
    expect(Math.round(now.desk.right - now.box.right)).toBe(4);
    expect(now.box.left).toBeGreaterThanOrEqual(now.desk.left + 4);
    expect(Math.round(now.box.top - now.anchorBox.bottom)).toBe(4);
    // hide() hides the one it shows, and only that one.
    await page.evaluate(() => document.getElementById('fit-tip').hide());
    await expect(page.getByRole('tooltip')).toHaveCount(1);
    await page.evaluate(() => document.getElementById('edge-tip').hide());
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });

  test('windows-tooltip-03: a touch tap shows no tooltip', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 900, height: 700 } });
    const page = await context.newPage();
    const touchWatch = watchPage(page);
    try {
      await mountCustom(page, desk());
      const box = await page.locator('#fit').boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(800);
      await expect(page.getByRole('tooltip')).toHaveCount(0);
      // The same control still shows it for a pointer that hovers.
      await page.evaluate(() => document.getElementById('fit-tip').show());
      await expect(page.getByRole('tooltip')).toHaveText('Fit network');
      touchWatch.assertClean();
    } finally {
      await context.close();
    }
  });

  test('what changes: the text, the kind, the anchor, disabled, and removal', async ({ page }) => {
    await mountCustom(page, desk());
    const result = await page.evaluate(async () => {
      const tip = document.getElementById('fit-tip');
      const fit = document.getElementById('fit');
      const before = document.getElementById('before');
      const service = window.__tooltips;
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const aria = (element) => [element.getAttribute('aria-labelledby'), element.getAttribute('aria-describedby')];
      const out = {};
      // The text written in the element is read when the tooltip opens.
      tip.textContent = 'Fit the whole network';
      tip.show();
      out.content = service.element.textContent;
      // The property wins, and is written in the element.
      tip.text = 'Fit';
      await tip.updateComplete;
      tip.show();
      out.property = [service.element.textContent, tip.textContent];
      // Another kind: the anchor is described instead of named, and the tooltip opens above.
      tip.kind = 'hint';
      await tip.updateComplete;
      out.hint = aria(fit);
      tip.show();
      out.hintPlace = [service.element.dataset.kind, service.element.getBoundingClientRect().bottom < fit.getBoundingClientRect().top];
      // A side of its own.
      tip.placement = 'right';
      await tip.updateComplete;
      tip.show();
      out.right = Math.round(service.element.getBoundingClientRect().left - fit.getBoundingClientRect().right);
      // An anchor that is described already keeps its other descriptions.
      before.setAttribute('aria-describedby', 'elsewhere');
      tip.anchor = before;
      await tip.updateComplete;
      out.moved = [aria(fit), aria(before), service.anchor];
      tip.show();
      out.movedShown = service.anchor === before;
      // Disabled: nothing is shown, and nothing describes the anchor.
      tip.disabled = true;
      await tip.updateComplete;
      out.disabled = [aria(before), service.anchor];
      tip.show();
      out.disabledShown = service.anchor;
      before.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
      await new Promise((resolve) => setTimeout(resolve, 650));
      out.disabledHover = service.anchor;
      tip.disabled = false;
      await tip.updateComplete;
      out.enabled = aria(before);
      // Removed while it shows: hidden, and the anchor is as it was.
      tip.show();
      tip.remove();
      await frame();
      out.removed = [service.anchor, aria(before)];
      // Back in the page without an anchor: its parent is the anchor.
      tip.anchor = null;
      fit.append(tip);
      await tip.updateComplete;
      await frame();
      out.parent = [tip.anchorElement === fit, aria(fit)];
      return out;
    });
    expect(result).toEqual({
      content: 'Fit the whole network',
      property: ['Fit', 'Fit'],
      hint: [null, 'fit-tip'],
      hintPlace: ['hint', true],
      right: 8,
      moved: [[null, null], [null, 'elsewhere fit-tip'], null],
      movedShown: true,
      disabled: [[null, 'elsewhere'], null],
      disabledShown: null,
      disabledHover: null,
      enabled: [null, 'elsewhere fit-tip'],
      removed: [null, [null, 'elsewhere']],
      parent: [true, [null, 'fit-tip']],
    });
  });

  // A scope of the library: a button with a tooltip written as an attribute, an icon button, a switch with a hint
  // and a button with a tooltip element, all in the scope's own overlay layer.
  const anchors = () => `({ lib, el }) => {
    const box = el('div', { style: { display: 'flex', gap: '40px', padding: '120px 60px' } },
      el('button', { id: 'fold', type: 'button', text: '>', tabIndex: 0, attrs: { 'aria-label': 'Expand navigation', 'data-helios-tooltip': 'Expand navigation' } }),
      el(lib.HeliosIconButton, { id: 'run', icon: 'play', label: 'Run layout' }),
      el(lib.HeliosSwitch, { id: 'shade', label: 'Shading', hint: 'Lights the nodes from one side.' }),
      el('button', { id: 'plain', type: 'button', text: 'p', tabIndex: 0 }, el(lib.HeliosTooltip, { id: 'plain-tip', text: 'First text' })),
      el('button', { id: 'corner', type: 'button', text: 'c', tabIndex: 0, attrs: { 'aria-label': 'Selection tools' } }),
    );
    return box;
  }`;
  // The tooltip that is shown: its text, its anchor, and whether it is centred on its anchor (a name) within a pixel.
  const shown = (page) => page.evaluate(() => {
    const service = window.__tooltips;
    const tip = service.element;
    if (!tip) return null;
    window.__tip ??= tip;
    const box = tip.getBoundingClientRect();
    const anchor = service.anchor.getBoundingClientRect();
    return { text: tip.textContent, anchor: service.anchor.id, kind: tip.dataset.kind, same: tip === window.__tip, centred: Math.abs((box.left + box.right) / 2 - (anchor.left + anchor.right) / 2) <= 1, count: document.querySelectorAll('[role="tooltip"]').length };
  });

  test('windows-tooltip-07: a tooltip that is shown follows a text that changes, in place, and closes when its anchor has none', async ({ page }) => {
    await mountCustom(page, anchors());
    // The tooltip service of the scope.
    await page.evaluate(() => { window.__tooltips = window.__ui.lib.contextOf(window.__ui.scope, 'tooltips'); });
    const settle = () => page.evaluate(async () => {
      await Promise.all([...document.querySelectorAll('helios-icon-button, helios-switch, helios-tooltip')].map((element) => element.updateComplete));
      // A change of an attribute is observed, and reported after the task that made it.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // A tooltip written as an attribute: the button that folds the navigation changes its name when it is pressed.
    await page.keyboard.press('Tab');
    await expect(page.locator('#fold')).toBeFocused();
    expect(await shown(page)).toEqual({ text: 'Expand navigation', anchor: 'fold', kind: 'name', same: true, centred: true, count: 1 });
    await page.evaluate(() => {
      const fold = document.getElementById('fold');
      fold.setAttribute('aria-label', 'Collapse navigation');
      fold.setAttribute('data-helios-tooltip', 'Collapse navigation');
    });
    await settle();
    expect(await shown(page), 'the same tooltip, with the new text, placed again').toEqual({ text: 'Collapse navigation', anchor: 'fold', kind: 'name', same: true, centred: true, count: 1 });
    // The kind is read again with the text.
    await page.evaluate(() => {
      const fold = document.getElementById('fold');
      fold.setAttribute('data-helios-tooltip-kind', 'hint');
      fold.setAttribute('data-helios-tooltip', 'Shows the names of the panels beside their icons.');
    });
    await settle();
    expect(await shown(page)).toMatchObject({ text: 'Shows the names of the panels beside their icons.', kind: 'hint', same: true, count: 1 });
    expect(await page.evaluate(() => window.__tooltips.element.getBoundingClientRect().bottom < document.getElementById('fold').getBoundingClientRect().top), 'a hint opens above').toBe(true);
    // No tooltip any more: it closes.
    await page.evaluate(() => document.getElementById('fold').removeAttribute('data-helios-tooltip'));
    await settle();
    expect(await shown(page)).toBe(null);
    await expect(page.locator('#fold')).toBeFocused();

    // An icon button: its name is its tooltip, and follows the name; a hint takes its place, and leaves it again.
    await page.keyboard.press('Tab');
    await expect(page.locator('#run')).toBeFocused();
    expect(await shown(page)).toMatchObject({ text: 'Run layout', anchor: 'run', kind: 'name', centred: true });
    await page.evaluate(() => { document.getElementById('run').label = 'Pause layout'; });
    await settle();
    expect(await shown(page)).toMatchObject({ text: 'Pause layout', anchor: 'run', same: true, centred: true, count: 1 });
    await expect(page.getByRole('button', { name: 'Pause layout' })).toBeFocused();
    await page.evaluate(() => { document.getElementById('run').hint = 'Pause'; });
    await settle();
    expect(await shown(page)).toMatchObject({ text: 'Pause', anchor: 'run', same: true, centred: true });
    await page.evaluate(() => { document.getElementById('run').hint = ''; });
    await settle();
    expect(await shown(page)).toMatchObject({ text: 'Pause layout', anchor: 'run', same: true });

    // A control: its hint is its tooltip and its description; both follow, and the tooltip closes with the hint.
    await page.keyboard.press('Tab');
    const shade = page.getByRole('switch', { name: 'Shading' });
    await expect(shade).toBeFocused();
    expect(await shown(page)).toMatchObject({ text: 'Lights the nodes from one side.', anchor: 'shade', kind: 'hint' });
    await page.evaluate(() => { document.getElementById('shade').hint = 'Lights the nodes from above.'; });
    await settle();
    expect(await shown(page)).toMatchObject({ text: 'Lights the nodes from above.', anchor: 'shade', kind: 'hint', same: true, count: 1 });
    await expect(shade).toHaveAttribute('aria-description', 'Lights the nodes from above.');
    await page.evaluate(() => { document.getElementById('shade').hint = ''; });
    await settle();
    expect(await shown(page)).toBe(null);
    await expect(shade).not.toHaveAttribute('aria-description');
    // A hint that comes back is shown the next time the focus arrives.
    await page.evaluate(() => { document.getElementById('shade').hint = 'Lights the nodes.'; });
    await settle();
    expect(await shown(page)).toBe(null);

    // A tooltip element: its text.
    await page.keyboard.press('Tab');
    await expect(page.locator('#plain')).toBeFocused();
    expect(await shown(page)).toMatchObject({ text: 'First text', anchor: 'plain' });
    await page.evaluate(() => { document.getElementById('plain-tip').text = 'Second text'; });
    await settle();
    expect(await shown(page)).toMatchObject({ text: 'Second text', anchor: 'plain', same: true, count: 1 });
    // Without the property the text is what is written in the element, and that is followed too.
    await page.evaluate(() => { document.getElementById('plain-tip').text = ''; });
    await settle();
    expect(await shown(page)).toMatchObject({ text: 'Second text', anchor: 'plain' });
    await page.evaluate(() => { document.getElementById('plain-tip').textContent = 'Third text'; });
    await settle();
    expect(await shown(page)).toMatchObject({ text: 'Third text', anchor: 'plain', same: true, count: 1 });
    await page.evaluate(() => { document.getElementById('plain-tip').firstChild.data = 'Fourth text'; });
    await settle();
    expect(await shown(page)).toMatchObject({ text: 'Fourth text', anchor: 'plain', same: true, count: 1 });

    // A tooltip attached by an owner that reads an attribute of the anchor names the attribute, and is followed too.
    await page.evaluate(() => {
      const corner = document.getElementById('corner');
      window.__release = window.__tooltips.attach(corner, { text: () => corner.getAttribute('aria-label') ?? '', kind: 'name', attributes: ['aria-label'] });
    });
    await page.keyboard.press('Tab');
    await expect(page.locator('#corner')).toBeFocused();
    expect(await shown(page)).toMatchObject({ text: 'Selection tools', anchor: 'corner' });
    await page.evaluate(() => document.getElementById('corner').setAttribute('aria-label', 'Drawing tools'));
    await settle();
    expect(await shown(page)).toMatchObject({ text: 'Drawing tools', anchor: 'corner', same: true, centred: true });
    // An owner whose text comes from elsewhere says when it changed; a call for another element does nothing.
    await page.evaluate(() => {
      const corner = document.getElementById('corner');
      window.__release();
      window.__words = 'One';
      window.__release = window.__tooltips.attach(corner, { text: () => window.__words });
      window.__tooltips.show(corner, { text: () => window.__words });
      window.__words = 'Two';
      window.__tooltips.refresh(document.getElementById('plain'));
    });
    expect(await shown(page)).toMatchObject({ text: 'One', anchor: 'corner' });
    await page.evaluate(() => window.__tooltips.refresh(document.getElementById('corner')));
    expect(await shown(page)).toMatchObject({ text: 'Two', anchor: 'corner', same: true });
    await page.evaluate(() => {
      window.__words = '';
      window.__tooltips.refresh();
    });
    expect(await shown(page)).toBe(null);
  });
});
