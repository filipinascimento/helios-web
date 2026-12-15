// What Chrome gives the macOS accessibility interface (what VoiceOver reads), for the facts that the DevTools
// protocol's tree does not show or shows differently: ui-a11y-platform.js. Google Chrome on macOS only.
import { test, expect } from '@playwright/test';
import { openGallery } from './ui-helpers.js';
import { PlatformTree, platformTreeHere } from './ui-a11y-platform.js';

test.describe('the platform\'s tree: controls', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!platformTreeHere(testInfo), 'chrome://accessibility with the mac interface: Google Chrome on macOS');
  });

  test('a slider gives its value and the text of its value, not the position of its range input', async ({ page }) => {
    await openGallery(page, { component: 'slider', state: 'default' });
    const tree = await PlatformTree.open(page);
    const input = page.getByRole('slider').first();
    await input.focus();
    const asked = await input.evaluate((element) => ({
      text: element.getAttribute('aria-valuetext'),
      now: Number(element.getAttribute('aria-valuenow')),
      min: Number(element.getAttribute('aria-valuemin')),
      max: Number(element.getAttribute('aria-valuemax')),
      own: element.value,
    }));
    const node = PlatformTree.focused(await tree.read());
    expect(node.role).toBe('AXSlider');
    expect(node.attributes.AXValueDescription).toBe(asked.text);
    // The page prints whole numbers.
    expect(Number(node.attributes.AXMinValue)).toBe(Math.round(asked.min));
    expect(Number(node.attributes.AXMaxValue)).toBe(Math.round(asked.max));
    expect(Math.abs(Number(node.attributes.AXValue) - asked.now)).toBeLessThanOrEqual(1);
    // A press of an arrow key: the text follows.
    await page.keyboard.press('ArrowRight');
    const moved = await input.getAttribute('aria-valuetext');
    expect(moved).not.toBe(asked.text);
    expect(PlatformTree.focused(await tree.read()).attributes.AXValueDescription).toBe(moved);
    await tree.close();
  });
});
