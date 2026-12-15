// What Chrome gives the macOS accessibility interface (what VoiceOver reads) about structure and roles: a menu and
// the other containers with their items, the heading of a group of settings, the bars of a dialog, the corner of the
// canvas toolbar, and groups without a name. The reader is ui-a11y-platform.js. Google Chrome on macOS only.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery } from './ui-helpers.js';
import { PlatformTree, platformTreeHere } from './ui-a11y-platform.js';
import { sortFindings, walk } from './ui-a11y-walk.js';

const classes = (node) => node.attributes.AXDOMClassList ?? '';
const hasClass = (node, name) => classes(node).includes(`'${name}'`);
const byClass = (nodes, name) => nodes.filter((node) => hasClass(node, name));
const within = (node) => {
  const out = [];
  const walk = (item) => { for (const child of item.children) { out.push(child); walk(child); } };
  walk(node);
  return out;
};
const title = (node) => node.attributes.AXTitle ?? node.attributes.AXDescription ?? '';
// A short line for a node, for a failure that reads as the tree does.
const line = (node) => `${node.role}${node.attributes.AXSubrole ? `/${node.attributes.AXSubrole}` : ''} '${title(node)}' ${classes(node)}`;
const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// The landmarks of a page. None of them belongs inside a dialog, a window, a popover, a sheet or a drawer.
const PAGE_LANDMARK = /^AXLandmark(Banner|ContentInfo|Main|Complementary)$/;
const BUTTON = /^AX(PopUp)?Button$/;
// Two nodes of one parent, the first before the second.
const follows = (first, second) => first.parent === second.parent && first.parent.children.indexOf(first) < first.parent.children.indexOf(second);

// The studio preset over the engine's fixture, as ui-a11y-views.spec.js opens it.
async function openStudio(page) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(() => window.__ui.create({}, { width: 1280, height: 720 }));
  await page.evaluate(async () => {
    const { lib, helios } = window.__ui;
    const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false, drafts: false } });
    window.__shell = ui;
    await ui.ready;
  });
}
async function showView(page, id, tab) {
  await page.evaluate(async ([id, tab]) => {
    const ui = window.__shell;
    ui.open(id, { tab });
    await ui.panel(id).updateComplete;
  }, [id, tab]);
  await frames(page, 4);
}

test.describe('the platform\'s tree: structure and roles', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!platformTreeHere(testInfo), 'chrome://accessibility with the mac interface: Google Chrome on macOS');
  });

  test('a menu is a menu with its items as children: commands, choices, a row, a submenu, the menu of a mark, a long menu that scrolls', async ({ page }) => {
    test.slow();   // several pages, and a tree of the platform for each
    // The items of the gallery's menus, each as macOS gets it.
    const expectMenu = (nodes, name, items) => {
      const menu = byClass(nodes, 'helios-menu').find((node) => title(node) === name);
      expect(menu, `the menu "${name}"`).toBeTruthy();
      expect(line(menu)).toContain('AXMenu ');
      expect(menu.children.map((child) => `${child.role}:${child.role === 'AXStaticText' ? child.attributes.AXValue : title(child)}`)).toEqual(items);
      return menu;
    };
    await openGallery(page, { component: 'menu', state: 'commands' });
    let tree = await PlatformTree.open(page);
    expectMenu(await tree.read(), 'Document', ['AXMenuItem:Rename… F2', 'AXMenuItem:Duplicate', 'AXMenuItem:Export', 'AXSplitter:', 'AXMenuItem:Locked', 'AXMenuItem:Remove']);
    // The submenu of "Export".
    await page.getByRole('menuitem', { name: 'Export' }).click();
    await expect(page.getByRole('menu', { name: 'Export' })).toBeVisible();
    let nodes = await tree.read();
    expectMenu(nodes, 'Document', ['AXMenuItem:Rename… F2', 'AXMenuItem:Duplicate', 'AXMenuItem:Export', 'AXSplitter:', 'AXMenuItem:Locked', 'AXMenuItem:Remove']);
    expectMenu(nodes, 'Export', ['AXMenuItem:Picture…', 'AXMenuItem:Workspace file…']);
    await tree.close();

    await openGallery(page, { component: 'menu', state: 'choices' });
    tree = await PlatformTree.open(page);
    expectMenu(await tree.read(), 'View', ['AXStaticText:Labels', 'AXMenuItem:All nodes', 'AXMenuItem:Selected only', 'AXSplitter:', 'AXStaticText:Show', 'AXMenuItem:Legend', 'AXMenuItem:Density']);
    await tree.close();

    await openGallery(page, { component: 'menu', state: 'row' });
    tree = await PlatformTree.open(page);
    nodes = await tree.read();
    expectMenu(nodes, 'Dimensions', ['AXMenuItem:2D', 'AXMenuItem:3D']);
    // A list of links is a navigation, and its links are its children.
    const links = byClass(nodes, 'helios-menu').find((node) => title(node) === 'Links');
    expect(links.attributes.AXSubrole).toBe('AXLandmarkNavigation');
    expect(links.children.map((child) => `${child.role}:${title(child)}`)).toEqual(['AXLink:Documentation', 'AXLink:Source']);
    await tree.close();

    // The menu of a mark.
    await openGallery(page, { component: 'setting-mark', state: 'changed' });
    tree = await PlatformTree.open(page);
    await page.locator('.helios-setting-mark').click();
    await expect(page.getByRole('menu')).toBeVisible();
    expectMenu(await tree.read(), 'Changed from the default', ['AXMenuItem:Reset to default']);
    await tree.close();

    // A menu with more items than its place is high scrolls, and is a menu still.
    await mountCustom(page, ({ lib, el }) => {
      const box = el('div', { style: { position: 'relative', blockSize: '180px', inlineSize: '400px', overflow: 'hidden' } });
      lib.provide(box, 'overlay', new lib.OverlayLayer({ host: box }));
      const button = el(lib.HeliosButton, { text: 'Long' });
      box.append(button, el(lib.HeliosMenu, {
        anchor: button, dismissal: 'manual', focusOnOpen: false, opened: true, label: 'Long',
        items: Array.from({ length: 14 }, (unused, index) => ({ id: `item-${index}`, label: `Item ${index + 1}` })),
      }));
      return box;
    });
    await frames(page);
    const scrolls = await page.evaluate(() => {
      const menu = document.querySelector('.helios-menu');
      return [menu, ...menu.querySelectorAll('*')].filter((element) => element.scrollHeight > element.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(element).overflowY)).map((element) => element.className.split(' ')[0]);
    });
    expect(scrolls, 'the menu itself scrolls, nothing inside it').toEqual(['helios-menu']);
    tree = await PlatformTree.open(page);
    expectMenu(await tree.read(), 'Long', Array.from({ length: 14 }, (unused, index) => `AXMenuItem:Item ${index + 1}`));
    await tree.close();
  });

  test('the other containers have their items as children: a toolbar that does not scroll, a radio group, a list box; a tab list is a tab group that lists its tabs', async ({ page }) => {
    test.slow();   // several pages, and a tree of the platform for each
    const read = async (component, state) => {
      await openGallery(page, { component, state });
      const tree = await PlatformTree.open(page);
      const nodes = await tree.read();
      await tree.close();
      return nodes;
    };
    // A toolbar whose tools wrap: its track is nothing to a reader.
    let nodes = await read('toolbar', 'row');
    const toolbar = byClass(nodes, 'helios-toolbar')[0];
    expect([toolbar.role, title(toolbar)]).toEqual(['AXToolbar', 'View']);
    expect(toolbar.children.map((child) => `${child.role}:${title(child)}`)).toEqual(['AXPopUpButton:Dimension: 2D', 'AXCheckBox:Fit network', 'AXButton:Pause layout', 'AXButton:Zoom in', 'AXButton:Zoom out']);
    expect(byClass(nodes, 'helios-bar__track')).toEqual([]);
    // The choices of a segmented control and of the places of a panel are the radio buttons of a radio group.
    for (const [component, state, name, count] of [['segmented', 'default', 'Visibility', 3], ['dock-choices', 'default', 'Place', 5]]) {
      nodes = await read(component, state);
      const group = nodes.find((node) => node.role === 'AXRadioGroup');
      expect(title(group)).toBe(name);
      expect(group.children.map((child) => child.role)).toEqual(Array(count).fill('AXRadioButton'));
    }
    // The palettes of the palette picker are the options of a list box: Chrome gives an option as a text of the list.
    nodes = await read('palette-picker', 'open');
    const list = byClass(nodes, 'helios-palette-picker__list')[0];
    expect([list.role, list.attributes.AXRoleDescription, title(list)]).toEqual(['AXList', 'list box', 'Palettes']);
    expect(list.children.length).toBeGreaterThan(3);
    expect(list.children.every((child) => child.role === 'AXStaticText' && hasClass(child, 'helios-palette-picker__item'))).toBe(true);
    // A tab list is a tab group that knows its tabs. Its track scrolls, so it stands in the tree between them:
    // an element that scrolls or takes focus does.
    nodes = await read('tab-bar', 'labels');
    const tabs = byClass(nodes, 'helios-tab-bar')[0];
    expect([tabs.role, title(tabs)]).toEqual(['AXTabGroup', 'Scene & effects']);
    const buttons = within(tabs).filter((node) => node.attributes.AXSubrole === 'AXTabButton');
    expect(buttons.map(title)).toEqual(['Scene', 'Camera', 'Rendering']);
    expect((tabs.attributes.AXTabs ?? '').split(',').length, `AXTabs: ${tabs.attributes.AXTabs}`).toBe(buttons.length);
  });

  // The title bar and the button row of a dialog, a drawer, a popover, a window, a sheet and a panel are no landmarks
  // of the page. One test for each: a page and a tree apiece.
  for (const [component, state, surfaceClass, opener] of [
    // [component, state, the class of the surface, the name of the button that opens it]
    ['dialog', 'confirm', 'helios-dialog__box', 'Restore defaults…'],
    ['dialog', 'danger', 'helios-dialog__box', 'Delete workspace…'],
    ['dialog', 'content', 'helios-dialog__box', 'Arrange…'],
    ['drawer', 'beside', 'helios-drawer', null],
    ['popover', 'below', 'helios-popover', null],
    ['window', 'host', 'helios-window', null],
    ['window', 'panel', 'helios-window', null],
    ['sheet', 'half', 'helios-sheet', null],
    ['panel', 'side', 'helios-panel', null],
  ]) {
    test(`no landmark of the page inside a ${component} (${state}): its title bar is no banner, its button row no content information`, async ({ page }) => {
      await openGallery(page, { component, state });
      const tree = await PlatformTree.open(page);
      if (opener) {
        await page.getByRole('button', { name: opener }).click();
        await expect(page.locator(`.${surfaceClass}`).first()).toBeVisible();
      }
      const nodes = await tree.read();
      const surfaces = byClass(nodes, surfaceClass);
      expect(surfaces.length, 'the surface is in the tree').toBeGreaterThan(0);
      for (const surface of surfaces) {
        const landmarks = within(surface).filter((node) => PAGE_LANDMARK.test(node.attributes.AXSubrole ?? ''));
        expect(landmarks.map(line), `landmarks of a page inside ${line(surface)}`).toEqual([]);
      }
      // The title of a dialog is a heading still, and the buttons are there.
      if (component === 'dialog') {
        const [dialog] = surfaces;
        expect(within(dialog).filter((node) => node.role === 'AXHeading').map(title)).toEqual([dialog.attributes.AXTitle ?? dialog.attributes.AXDescription]);
        expect(byClass(within(dialog), 'helios-dialog__actions')[0].children.every((node) => node.role === 'AXButton')).toBe(true);
      }
      await tree.close();
    });
  }

  test('a heading is its title alone: the mark of a group and the button that opens it as a panel stand beside the heading, and the mark of a disclosure beside its button', async ({ page }) => {
    test.slow();   // several pages, and a tree of the platform for each
    // A group with a changed setting: the heading says "Shading" and no more, and the mark follows it.
    await openGallery(page, { component: 'setting-group', state: 'changed' });
    let tree = await PlatformTree.open(page);
    let nodes = await tree.read();
    let group = byClass(nodes, 'helios-setting-group')[0];
    let heading = within(group).find((node) => node.role === 'AXHeading');
    expect([heading.attributes.AXTitle, heading.attributes.AXValue]).toEqual(['Shading', '3']);
    expect(within(heading).filter((node) => BUTTON.test(node.role)).map(line)).toEqual([]);
    const mark = byClass(within(group), 'helios-setting-mark').find((node) => title(node) === 'Shading: changed from the defaults');
    expect(mark.role).toBe('AXPopUpButton');
    expect(follows(heading, mark), 'the mark follows the heading, beside it').toBe(true);
    await tree.close();

    // A group that opens as a panel of its own: the button follows the heading.
    await openGallery(page, { component: 'setting-group', state: 'detachable' });
    tree = await PlatformTree.open(page);
    nodes = await tree.read();
    group = byClass(nodes, 'helios-setting-group')[0];
    heading = within(group).find((node) => node.role === 'AXHeading');
    expect(heading.attributes.AXTitle).toBe('Shading');
    expect(within(heading).filter((node) => BUTTON.test(node.role)).map(line)).toEqual([]);
    const detach = byClass(within(group), 'helios-setting-group__detach')[0];
    expect([detach.role, title(detach)]).toEqual(['AXButton', 'Open Shading as a separate panel']);
    expect(follows(heading, detach)).toBe(true);
    await tree.close();

    // A disclosure with a changed setting inside: a button that says whether it is open, and the mark after it.
    await openGallery(page, { component: 'disclosure', state: 'changed' });
    tree = await PlatformTree.open(page);
    nodes = await tree.read();
    const toggle = byClass(nodes, 'helios-disclosure__summary')[0];
    expect([toggle.role, toggle.attributes.AXTitle, toggle.attributes.AXExpanded]).toEqual(['AXButton', 'Material & targets', '0']);
    expect(within(toggle).filter((node) => BUTTON.test(node.role)).map(line)).toEqual([]);
    const fold = byClass(nodes, 'helios-setting-mark').find((node) => title(node) === 'Material & targets: changed from the defaults');
    expect(fold.role).toBe('AXPopUpButton');
    expect(follows(toggle, fold), 'the mark follows the button of the disclosure, beside it').toBe(true);
    // Open: the button says so.
    await page.locator('.helios-disclosure__summary').click();
    await expect(page.locator('.helios-disclosure__content')).toBeVisible();
    expect(byClass(await tree.read(), 'helios-disclosure__summary')[0].attributes.AXExpanded).toBe('1');
    await tree.close();

    // In the views: no heading and no button holds a button.
    await openStudio(page);
    tree = await PlatformTree.open(page);
    for (const [id, tab] of [['scene', 'canvas'], ['inspect', 'select'], ['mapping', 'nodes']]) {
      await showView(page, id, tab);
      nodes = await tree.read();
      const holders = nodes.filter((node) => node.role === 'AXHeading' || BUTTON.test(node.role));
      expect(holders.length, `${id}/${tab}: headings and buttons in the tree`).toBeGreaterThan(5);
      const nested = holders.filter((node) => within(node).some((inner) => BUTTON.test(inner.role)));
      expect(nested.map(line), `${id}/${tab}: a heading or a button that holds a button`).toEqual([]);
    }
    await tree.close();
  });

  test('a group has a name: a group of settings without a heading is no group', async ({ page }) => {
    test.slow();   // several pages, and a tree of the platform for each
    const unnamed = (nodes) => nodes.filter((node) => node.attributes.AXSubrole === 'AXApplicationGroup' && !title(node));
    await openGallery(page, { component: 'setting-group', state: 'untitled' });
    let tree = await PlatformTree.open(page);
    let nodes = await tree.read();
    expect(unnamed(nodes).map(line)).toEqual([]);
    expect(await page.locator('.helios-setting-group').evaluate((group) => [group.getAttribute('role'), group.getAttribute('aria-labelledby')])).toEqual([null, null]);
    await tree.close();
    // With a heading it is a group named by it.
    await openGallery(page, { component: 'setting-group', state: 'plain' });
    tree = await PlatformTree.open(page);
    nodes = await tree.read();
    const group = byClass(nodes, 'helios-setting-group')[0];
    expect([group.attributes.AXSubrole, title(group)]).toEqual(['AXApplicationGroup', 'Shading']);
    await tree.close();

    // The views where the audit found groups without a name. The board of the mapping view is not walked here.
    await openStudio(page);
    tree = await PlatformTree.open(page);
    for (const [id, tab] of [['analyze', 'metrics'], ['export', 'figure'], ['inspect', 'inspect'], ['inspect', 'states'], ['data', 'fields'], ['layout', 'layout']]) {
      await showView(page, id, tab);
      nodes = await tree.read();
      expect(nodes.filter((node) => node.attributes.AXSubrole === 'AXApplicationGroup').length, `${id}/${tab}: groups in the tree`).toBeGreaterThan(0);
      expect(unnamed(nodes).map(line), `${id}/${tab}: groups without a name`).toEqual([]);
    }
    await tree.close();
  });

  test('the corner of the canvas toolbar is a button that shows and hides a list of links; a corner with actions opens a menu', async ({ page }) => {
    await openGallery(page, { component: 'canvas-toolbar', state: 'default' });
    let tree = await PlatformTree.open(page);
    const corner = (nodes) => byClass(nodes, 'helios-canvas-toolbar__corner')[0];
    let node = corner(await tree.read());
    // A button with a state, not a pop-up button; no word "menu" in its name.
    expect(node.role).toBe('AXButton');
    expect(node.attributes.AXTitle).toBe('Helios Web links');
    expect(node.attributes.AXExpanded).toBe('0');
    expect(node.attributes.AXHasPopup ?? '0').toBe('0');
    expect(node.attributes.AXPopupValue ?? 'false').toBe('false');
    await page.locator('.helios-canvas-toolbar__corner').click();
    await expect(page.getByRole('navigation', { name: 'Helios Web links' })).toBeVisible();
    let nodes = await tree.read();
    node = corner(nodes);
    expect(node.role).toBe('AXButton');
    expect(node.attributes.AXExpanded).toBe('1');
    expect(node.attributes.AXHasPopup ?? '0').toBe('0');
    // What it controls is the list of links.
    const list = byClass(nodes, 'helios-menu')[0];
    expect(list.attributes.AXSubrole).toBe('AXLandmarkNavigation');
    expect(list.attributes.AXTitle).toBe('Helios Web links');
    expect(list.children.map((child) => `${child.role}:${title(child)}`)).toEqual(['AXLink:Helios Web website', 'AXLink:Open the app', 'AXLink:Documentation', 'AXLink:Report a problem']);
    expect(await page.locator('.helios-canvas-toolbar__corner').getAttribute('aria-controls')).toBe(await page.locator('.helios-menu').getAttribute('id'));
    await tree.close();

    // A host's corner with an action among its items opens a menu, and says so.
    await openGallery(page, { component: 'canvas-toolbar', state: 'custom' });
    tree = await PlatformTree.open(page);
    node = corner(await tree.read());
    expect([node.role, node.attributes.AXTitle, node.attributes.AXPopupValue]).toEqual(['AXPopUpButton', 'Lab menu', 'menu']);
    await page.locator('.helios-canvas-toolbar__corner').click();
    await expect(page.getByRole('menu', { name: 'Lab menu' })).toBeVisible();
    nodes = await tree.read();
    expect(byClass(nodes, 'helios-menu')[0].role).toBe('AXMenu');
    await tree.close();
  });
});

// The same rules in the page, in every browser: the walk of ui-a11y-walk.js holds the gallery and the views to them
// (ui-a11y-gallery.spec.js, ui-a11y-views.spec.js). Here the walk itself is shown to find what breaks them.
test.describe('structure, in the page: the rules of the walk', () => {
  test('the walk finds a group that nothing names, a control inside a heading and a control inside a button, and nothing in what is built well', async ({ page }) => {
    await openGallery(page, {});
    await page.evaluate(() => {
      window.__ui.stage.innerHTML = `
        <div role="group" class="bare"><button class="one">One</button></div>
        <div role="group" class="hollow" aria-labelledby="lab-hollow"><span id="lab-hollow"></span><button class="two">Two</button></div>
        <fieldset class="set"><button class="three">Three</button></fieldset>
        <h3 class="title">Title <button class="four">Four</button></h3>
        <div role="heading" aria-level="3" class="aria-title">Title <span role="button" tabindex="0" class="five">Five</span></div>
        <button class="outer">Outer <span role="button" tabindex="0" class="six">Six</span></button>
        <details><summary class="line">Line <span role="button" tabindex="0" class="seven">Seven</span></summary></details>
        <div role="group" class="labelled" aria-label="Labelled"><button class="eight">Eight</button></div>
        <div role="group" class="headed" aria-labelledby="lab-headed"><h3 id="lab-headed">Headed</h3><button class="nine">Nine</button></div>
        <fieldset class="legend"><legend>Set</legend><button class="ten">Ten</button></fieldset>
        <div role="group" class="unseen" hidden><button class="eleven">Eleven</button></div>`;
    });
    const result = await walk(page, { root: '#stage', where: 'lab' });
    expect(sortFindings(result.findings)).toEqual([
      'lab | div.bare[role=group] | group with no name',
      'lab | div.hollow[role=group] | group with no name',
      'lab | fieldset.set | group with no name',
      'lab | button.four | control inside a heading',
      'lab | span.five[role=button] | control inside a heading',
      'lab | span.seven[role=button] | control inside a button',
      'lab | span.six[role=button] | control inside a button',
    ]);
  });

  test('a group of settings and a disclosure pass the walk with a changed mark and a detach button beside the title', async ({ page }) => {
    for (const [component, state] of [['setting-group', 'changed'], ['setting-group', 'detachable'], ['setting-group', 'untitled'], ['setting-group', 'nested'], ['disclosure', 'changed'], ['disclosure', 'open']]) {
      await openGallery(page, { component, state });
      const result = await walk(page, { root: '#stage', where: `${component}/${state}` });
      expect(result.count, `${component}/${state}: controls walked`).toBeGreaterThan(0);
      expect(result.findings.filter((finding) => /group with no name|control inside/.test(finding)), `${component}/${state}`).toEqual([]);
    }
    // In the page too: nothing that a reader can reach stands in a heading or in a button, in either component.
    await openGallery(page, { component: 'setting-group', state: 'nested' });
    await page.evaluate(async () => {
      window.__ui.settings.set('demo.shading.diffuse', 1.4);
      await window.__ui.element.updateComplete;
    });
    expect(await page.evaluate(() => {
      const pressable = 'button, a[href], input, select, textarea, [role="button"], [tabindex]';
      return [...document.querySelectorAll('#stage :is(h1, h2, h3, h4, h5, h6, [role="heading"], button, summary, [role="button"])')]
        .filter((holder) => [...holder.querySelectorAll(pressable)].some((inner) => !inner.closest('[aria-hidden="true"]') && inner.checkVisibility()))
        .map((holder) => holder.className);
    })).toEqual([]);
  });
});

