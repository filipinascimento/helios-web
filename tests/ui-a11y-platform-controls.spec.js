// What Chrome gives the macOS accessibility interface (what VoiceOver reads) for a number field: the text of its
// value is the text the field shows, also while a draft is typed. ui-a11y-platform.js; Google Chrome on macOS only.
import { test, expect } from '@playwright/test';
import { openGallery } from './ui-helpers.js';
import { PlatformTree, platformTreeHere } from './ui-a11y-platform.js';

// The stepper with a name, focused or not.
const stepper = (nodes, name) => nodes.find((node) => node.role === 'AXIncrementor' && node.attributes.AXTitle === name) ?? null;

test.describe('the platform\'s tree: number fields', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!platformTreeHere(testInfo), 'chrome://accessibility with the mac interface: Google Chrome on macOS');
  });

  test('a number field says the text it shows: rounded at rest, in full with the focus, and after a step', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'long' });
    const tree = await PlatformTree.open(page);
    const input = page.getByRole('spinbutton', { name: 'Scale' });
    // At rest the field shows four significant digits.
    await expect(input).toHaveValue('0.1235');
    expect(stepper(await tree.read(), 'Scale').attributes.AXValueDescription).toBe('0.1235');
    // With the focus it shows the number in full, and that is what is said.
    await input.focus();
    await expect(input).toHaveValue('0.123456789');
    let node = PlatformTree.focused(await tree.read());
    expect(node.role).toBe('AXIncrementor');
    expect(node.attributes.AXValueDescription).toBe('0.123456789');
    // A step: the text shown is the text said.
    await page.keyboard.press('ArrowUp');
    const stepped = await input.inputValue();
    expect(stepped).not.toBe('0.123456789');
    node = PlatformTree.focused(await tree.read());
    expect(node.attributes.AXValueDescription).toBe(stepped);
    await tree.close();
  });

  test('a number field with a unit says the unit where it shows it', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'unit' });
    const tree = await PlatformTree.open(page);
    const input = page.getByRole('spinbutton', { name: 'Width' });
    await expect(input).toHaveValue('12 px');
    expect(stepper(await tree.read(), 'Width').attributes.AXValueDescription).toBe('12 px');
    await input.focus();
    await expect(input).toHaveValue('12');
    expect(PlatformTree.focused(await tree.read()).attributes.AXValueDescription).toBe('12');
    await tree.close();
  });

  test('a number field that is being edited says its draft, is invalid while the draft is not a number, and says its value again after Escape and after Enter', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'limits' });
    const tree = await PlatformTree.open(page);
    const input = page.getByRole('spinbutton', { name: 'Opacity' });
    await input.focus();
    await expect(input).toHaveValue('0.8');
    const focused = async () => PlatformTree.focused(await tree.read()).attributes;
    expect(await focused()).toMatchObject({ AXValueDescription: '0.8', AXInvalid: 'false' });
    // A draft that is a number, not committed.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('0.45');
    expect(await page.evaluate(() => window.__ui.element.value)).toBe(0.8);
    expect(await focused()).toMatchObject({ AXValueDescription: '0.45', AXInvalid: 'false' });
    // A draft that is not a number.
    await page.keyboard.type('x');
    let attributes = await focused();
    expect(attributes).toMatchObject({ AXValueDescription: '0.45x', AXInvalid: 'true' });
    // Escape: the value from before the edit.
    await page.keyboard.press('Escape');
    await expect(input).toHaveValue('0.8');
    expect(await focused()).toMatchObject({ AXValueDescription: '0.8', AXInvalid: 'false' });
    // A draft, then Enter: the committed value.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('x');
    attributes = await focused();
    expect(attributes).toMatchObject({ AXValueDescription: 'x', AXInvalid: 'true' });
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('0.25');
    expect(await focused()).toMatchObject({ AXValueDescription: '0.25', AXInvalid: 'false' });
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__ui.element.value)).toBe(0.25);
    expect(await focused()).toMatchObject({ AXValueDescription: '0.25', AXInvalid: 'false' });
    await tree.close();
  });

  test('the field of a value control says its draft too, and the slider beside it follows the draft', async ({ page }) => {
    await openGallery(page, { component: 'value-control', state: 'default' });
    const tree = await PlatformTree.open(page);
    const field = page.getByRole('spinbutton', { name: 'Node size' });
    await field.focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('2.5');
    expect(await page.evaluate(() => window.__ui.element.value)).toBe(1);
    let nodes = await tree.read();
    expect(PlatformTree.focused(nodes).attributes).toMatchObject({ AXTitle: 'Node size', AXValueDescription: '2.5', AXInvalid: 'false' });
    expect(nodes.find((node) => node.role === 'AXSlider' && node.attributes.AXTitle === 'Node size slider').attributes.AXValueDescription).toBe('2.5');
    await page.keyboard.type('q');
    expect(PlatformTree.focused(await tree.read()).attributes).toMatchObject({ AXValueDescription: '2.5q', AXInvalid: 'true' });
    await page.keyboard.press('Escape');
    nodes = await tree.read();
    expect(PlatformTree.focused(nodes).attributes).toMatchObject({ AXValueDescription: '1', AXInvalid: 'false' });
    expect(nodes.find((node) => node.role === 'AXSlider' && node.attributes.AXTitle === 'Node size slider').attributes.AXValueDescription).toBe('1');
    await tree.close();
  });

  test('the two fields of an interval say their drafts too', async ({ page }) => {
    await openGallery(page, { component: 'interval', state: 'default' });
    const tree = await PlatformTree.open(page);
    for (const name of ['Minimum', 'Maximum']) {
      const end = page.getByRole('spinbutton', { name, exact: true });
      await end.focus();
      const committed = await end.inputValue();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('7');
      expect(PlatformTree.focused(await tree.read()).attributes, name).toMatchObject({ AXTitle: name, AXValueDescription: '7', AXInvalid: 'false' });
      await page.keyboard.type('z');
      expect(PlatformTree.focused(await tree.read()).attributes, name).toMatchObject({ AXValueDescription: '7z', AXInvalid: 'true' });
      await page.keyboard.press('Escape');
      expect(PlatformTree.focused(await tree.read()).attributes, name).toMatchObject({ AXValueDescription: committed, AXInvalid: 'false' });
    }
    await tree.close();
  });
});
