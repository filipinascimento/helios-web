// The screen-reader pass over the main flows (plan, phase 11, item 2; docs/ui/spec/16_testing.md, section 7, and
// docs/ui/spec/reference/screen-reader-script.md). Each flow is driven with the keyboard alone on the studio preset
// over a real instance, and records what a screen reader is given at each step: what has focus, read from
// Chromium's own accessibility tree (CDP), and what live regions say (tests/ui-a11y-speech.js). A test asserts the
// lines that matter and that no step left a problem: a control with no name, focus left on the page, two controls
// of one named region with one role and name.
//
// Set A11Y_PRINT=1 to print each transcript. The tree is Chromium's: the flows skip in WebKit and Firefox, where
// the last describe block checks what needs no tree (focus, live regions, names) with the same keys.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';
import { listen } from './ui-a11y-speech.js';

const TREE = 'reads Chromium\'s accessibility tree';

// The engine with a network of 12 nodes that has a category (`kind`) and a number (`Degree`), and the studio preset
// over it, with documents in memory. `window.__shell` is the interface.
async function openStudio(page, { width = 1280, height = 720 } = {}) {
  await page.setViewportSize({ width, height });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async () => {
    const { lib, helios, AttributeType } = window.__ui;
    const network = helios.network;
    network.defineNodeAttribute('kind', AttributeType.String, 1);
    ['west', 'east', 'west', 'north', 'east', 'west', 'south', 'north', 'west', 'east', 'south', 'west']
      .forEach((kind, id) => network.setNodeStringAttribute('kind', id, kind));
    network.categorizeNodeAttribute('kind');
    network.defineNodeAttribute('Degree', AttributeType.Float, 1);
    network.defineEdgeAttribute('Weight', AttributeType.Float, 1);
    network.withBufferAccess(() => {
      network.getNodeAttributeBuffer('Degree').view.set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      const weight = network.getEdgeAttributeBuffer('Weight').view;
      for (let id = 0; id < 12; id += 1) weight[id] = 0.5 + id * 0.25;
    });
    const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false, drafts: false } });
    window.__shell = ui;
    await ui.ready;
  });
}

// The engine may warn about things that are not the interface's.
function expectQuiet(watch) {
  const browserNote = (text) => text.startsWith('[.WebGL-') || text.includes('GPU stall due to ReadPixels') || text.includes('scroll-linked positioning effect');
  expect(watch.warnings.filter((text) => !browserNote(text))).toEqual([]);
  watch.assertClean();
}

// The listener of the running test: its transcript is kept with the test, passed or failed, and printed when asked.
let heard = null;
async function listenTo(page, options) {
  heard = await listen(page, options);
  return heard;
}
function keep(say) {
  const title = test.info().title.replace(/[^\w]+/g, '-').slice(0, 60);
  test.info().attachments.push({ name: `${title}.txt`, contentType: 'text/plain', body: Buffer.from(say.toString()) });
  if (process.env.A11Y_PRINT) console.log(`\n=== ${test.info().title}\n${say.toString()}\nproblems: ${JSON.stringify(say.problems)}`);
}
test.afterEach(() => {
  if (heard) keep(heard);
  heard = null;
});

const matches = (line, target) => (typeof target === 'string' ? line.includes(target) : target.test(line));

// Presses a key until the focused node reads as `target`; fails after `max` presses.
async function pressUntil(say, key, target, max = 40) {
  for (let count = 0; count < max; count += 1) {
    await say.press(key);
    if (matches(say.focusLine, target)) return;
  }
  throw new Error(`${key} did not reach ${target}; last: ${say.focusLine}`);
}

// From anywhere in the workspace: back to the rail's toolbar with Shift+Tab, then along it to a panel's button,
// and Enter, which moves focus into the panel.
async function openFromRail(say, name, { until } = {}) {
  const order = ['Workspace', 'Network data', 'Inspect & select', 'Analyze', 'Mapping & style', 'Layout', 'Scene & effects', 'Export'];
  const railButton = new RegExp(`^button "(${order.join('|')})"`);
  if (!railButton.test(say.focusLine)) await pressUntil(say, 'Shift+Tab', railButton);
  // The rail does not wrap: up to a button above the focused one, down to one below.
  const from = order.indexOf(railButton.exec(say.focusLine)[1]);
  if (!say.focusLine.startsWith(`button "${name}"`)) await pressUntil(say, order.indexOf(name) < from ? 'ArrowUp' : 'ArrowDown', `button "${name}"`, 12);
  return say.press('Enter', { until: until ?? `enter region "${name}"` });
}

// The lines of a step after the step heading.
const linesOf = (say, from) => say.lines.slice(from);

// The lines of the last step, read again until one of them is `target`: a live region that is written a moment
// after its cause (the status bar writes at most four times a second) is said with the step that caused it.
async function heardBy(say, target) {
  const lastStep = () => say.lines.slice(say.lines.findLastIndex((line) => line.startsWith('> ')) + 1);
  await expect.poll(async () => {
    await say.read();
    return lastStep().some((line) => matches(line, target));
  }, { message: `the last step said ${target}` }).toBe(true);
  return lastStep();
}

// What the live regions said, of some lines.
const statusOf = (lines) => lines.filter((line) => /^(status|alert)\b/.test(line));

test.describe('what a screen reader is given on the main flows', () => {
  test.describe.configure({ timeout: 120_000 });

  test('1. start-up and the navigation rail: reaching it, moving in it, opening a panel and its tabs, closing it', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page);
    // What a rotor lists: the landmarks, the open panel as a region named by its title, and its heading.
    const outline = await say.outline();
    expect(outline).toEqual(expect.arrayContaining(['navigation "Workspace navigation"', 'toolbar "Workspace tools"', 'toolbar "Canvas tools"', 'region "Mapping & style"', 'heading 2 "Mapping & style"']));

    expect(await say.press('Tab')).toEqual(['enter navigation "Workspace navigation"', 'button "Expand navigation", collapsed']);
    expect(await say.press('Tab')).toEqual(['button "Manage workspaces · Untitled workspace", collapsed, has popup dialog']);
    // The panel buttons are one stop; the one of the focused panel is current.
    expect(await say.press('Tab')).toEqual(['enter toolbar "Workspace tools"', 'button "Mapping & style", current']);
    expect(await say.press('ArrowDown')).toEqual(['button "Layout"']);
    expect(await say.press('ArrowUp')).toEqual(['button "Mapping & style", current']);
    expect(await say.press('ArrowUp')).toEqual(['button "Analyze"']);
    expect(await say.press('ArrowUp')).toEqual(['button "Inspect & select"']);
    expect(await say.press('ArrowUp')).toEqual(['button "Network data"']);
    // Enter opens the panel, and focus follows into it: the region, the tab list and the selected tab are said.
    const opened = await say.press('Enter', { until: 'tab "Network"' });
    expect(opened).toEqual(['enter group "Right dock"', 'enter region "Network data"', 'enter tablist "Network data"', 'tab "Network", selected, 1 of 4']);
    expect(await say.press('ArrowRight')).toEqual(['tab "Nodes", selected, 2 of 4']);
    // The tab panel is named by its tab.
    expect(await say.press('Tab')).toEqual(['enter tabpanel "Nodes"', 'searchbox "Find by ID"']);
    expect(await say.press('Shift+Tab')).toEqual(['enter tablist "Network data"', 'tab "Nodes", selected, 2 of 4']);
    expect(await say.press('Shift+Tab')).toEqual(['button "Close Network data"']);
    expect(await say.press('Shift+Tab')).toEqual(['button "Arrange Network data"']);
    expect(await say.press('Shift+Tab')).toEqual(['button "Keep Network data open", not pressed']);
    expect(await say.press('Space')).toEqual(['now: button "Keep Network data open", pressed']);
    expect(await say.press('Space')).toEqual(['now: button "Keep Network data open", not pressed']);
    await say.press('Tab');
    expect(await say.press('Tab')).toEqual(['button "Close Network data"']);
    // Closing the panel gives focus back to the button that opened it.
    expect(await say.press('Enter')).toEqual(['enter navigation "Workspace navigation"', 'enter toolbar "Workspace tools"', 'button "Network data"']);
    expect(await page.evaluate(() => window.__shell.isOpen('data'))).toBe(false);
    // F6 goes to the open panels: none is open now, so focus stays.
    expect(await say.press('F6')).toEqual([]);
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });

  test('2. changing settings: a select, a slider, a number field that is invalid while its text is not a number, a switch, a colour', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page);
    await pressUntil(say, 'Tab', 'button "Mapping & style", current');
    await openFromRail(say, 'Layout', { until: 'combobox "Algorithm"' });
    expect(say.focusLine).toBe('combobox "Algorithm", value "Static (no layout)", collapsed, has popup menu, description "Active layout implementation."');
    // A native select: a letter chooses; the new value is said, and the layout monitor says the layout runs.
    const chosen = await say.press('f', { until: '"Running"' });
    // The group is drawn again for the new algorithm: its status arrives new (see the records).
    expect(chosen).toEqual(['enter group "Position nodes"', 'combobox "Algorithm", value "Force (worker)", collapsed, has popup menu, description "Active layout implementation."', 'status (new): "Running"']);
    await pressUntil(say, 'Tab', 'slider "Repulsion slider"');
    // What the slider asks to be said is its `aria-valuetext`, in every browser.
    const asked = () => page.evaluate(() => document.activeElement.getAttribute('aria-valuetext'));
    expect(await asked()).toBe('3');
    // The DevTools protocol's tree of Chromium 149 carries that text. That of Chrome 158 does not: it gives the
    // position of the range input there ("0.42…"), while Chrome's own tree has the text as `ariaValueText`
    // (18_as_built.md, "The spoken value of a slider in Chrome 158"). The line of the tree is checked where the
    // protocol carries the text; elsewhere the test says so.
    // The slider is the first stop of its row: it says the hint of the setting, which is the tooltip of the row.
    const carried = say.focusLine === 'slider "Repulsion slider", value "3", description "Layout parameter kRepulsion."';
    if (!carried) {
      expect(say.focusLine).toMatch(/^slider "Repulsion slider", value "0\.\d+", description "Layout parameter kRepulsion\."$/);
      test.info().annotations.push({ type: 'tree', description: `The accessibility tree of this browser does not carry aria-valuetext: ${say.focusLine}` });
    }
    await expect(page.getByRole('tooltip')).toHaveText('Layout parameter kRepulsion.');
    const moved = await say.press('ArrowRight');
    expect(await asked()).toMatch(/^3\.0\d+$/);
    if (carried) expect(moved).toEqual([expect.stringMatching(/^now: slider "Repulsion slider", value "3\.0\d+", description "Layout parameter kRepulsion\."$/)]);
    // The field of the same row says the text it shows, the number in full, and does not say the hint again.
    const [field] = await say.press('Tab');
    const shown = await page.evaluate(() => document.activeElement.value);
    expect(shown).toMatch(/^3\.0\d{3,}$/);
    expect(field).toBe(`spinbutton "Repulsion", value "${shown}"`);
    expect(await asked()).toBe(shown);
    // Text that is not a number is invalid while it is typed; Escape restores the value.
    await say.press('ControlOrMeta+a');
    expect(await say.press('x')).toEqual(['now: spinbutton "Repulsion", value "x", invalid']);
    // The first Escape closes the field's tooltip (Escape closes the topmost overlay only); the second cancels the edit.
    expect(await say.press('Escape')).toEqual([]);
    expect(await say.press('Escape')).toEqual([`now: ${field}`]);
    expect(await page.evaluate(() => window.__shell.isOpen('layout'))).toBe(true);
    // Stop the layout: Shift+Tab back to "Pause layout".
    await pressUntil(say, 'Shift+Tab', 'button "Pause layout"');
    await say.press('Enter', { until: /button "(Resume|Run) / });

    // The Scene tab: a switch and a colour.
    await openFromRail(say, 'Scene & effects', { until: 'tab "Scene"' });
    expect(await say.press('Tab')).toEqual(['enter tabpanel "Scene"', 'enter group "Canvas"', 'switch "Dimension 3D", off, description "Off selects 2D. On selects 3D."']);
    // The colour is named by its row and says its value.
    expect(await say.press('Tab')).toEqual([expect.stringMatching(/^button "Background #[0-9a-f]{6}", description "Scene background color\."$/)]);
    await pressUntil(say, 'Tab', 'switch "Enable shading"');
    const shading = await say.press('Space');
    expect(shading.at(-1)).toMatch(/switch "Enable shading", on/);
    expect(await page.evaluate(() => window.__ui.helios.states.get('behaviors.appearance.shadedEnabled'))).toBe(true);
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });

  test('3. selecting and inspecting: a row of the table selects and inspects, the Inspector names its element, an edit and an edit that fails', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page);
    await pressUntil(say, 'Tab', 'button "Mapping & style", current');
    await openFromRail(say, 'Network data', { until: 'tab "Network"' });
    await say.press('ArrowRight');
    await pressUntil(say, 'Tab', 'region "Scrollable node rows"');
    // The table of rows that can be selected is a grid: the arrow keys move the focus by rows.
    expect(await say.press('ArrowDown')).toEqual(['enter region "Scrollable node rows"', 'enter grid, 13 rows, 3 columns', 'row "0 west 1", row 2 of 13']);
    expect(await say.press('ArrowDown')).toEqual(['row "1 east 2", row 3 of 13']);
    // Enter selects the element and opens the Inspector, which takes focus in place of the panel that closed.
    await say.press('Enter', { until: 'tab "Inspector"' });
    // The status bar says the selection, once. The rail is collapsed: the count is not drawn, and it is said.
    const inspect = await heardBy(say, 'status: "1 selected"');
    expect(inspect.filter((line) => !statusOf([line]).length)).toEqual(['enter region "Inspect & select"', 'enter tablist "Inspect & select"', 'tab "Inspector", selected, 1 of 4']);
    expect(statusOf(inspect)).toEqual(['status: "1 selected"']);
    expect(await page.evaluate(() => {
      const bar = window.__shell.navigationRail.statusElement;
      const facts = bar.querySelector('.helios-status-bar__facts').getBoundingClientRect();
      return [window.__shell.navigationRail.expanded, bar.compact, facts.width, facts.height];
    })).toEqual([false, true, 1, 1]);
    expect(await page.evaluate(() => [...window.__ui.helios.behavior.selection.state.selectedNodes])).toEqual([1]);
    expect(await say.press('Tab')).toEqual(['enter tabpanel "Inspector"', 'switch "Edit network", off, description "Whether the network can be edited: nodes and edges added, removed and changed."']);
    expect((await say.press('Space')).at(-1)).toMatch(/switch "Edit network", on/);
    // The grid is a table named by its heading, with column headers.
    expect(await say.press('Tab')).toEqual(['enter table "Node 1", 3 rows, 3 columns', 'button "kind", row 2 of 3, column "Attribute"']);
    expect(await say.press('Tab')).toEqual(['combobox "kind", value "east", collapsed, has popup menu, row 2 of 3, column "Value"']);
    await say.press('Tab');
    expect(await say.press('Tab')).toEqual(['textbox "Degree", value "2", row 3 of 3, column "Value"']);
    await say.press('ControlOrMeta+a');
    await say.press('7');
    await say.press('Enter');
    expect(await page.evaluate(() => window.__ui.helios.network.withBufferAccess(() => window.__ui.helios.network.getNodeAttributeBuffer('Degree').view[1]))).toBe(7);
    // A write the engine refuses: the field is invalid and its message is its description.
    await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.setElementAttribute = () => { throw new Error('Degree is locked'); };
    });
    await say.press('ControlOrMeta+a');
    await say.press('9');
    const failed = await say.press('Enter');
    expect(failed.at(-1)).toBe('now: textbox "Degree", value "9", invalid, row 3 of 3, column "Value", description "Degree is locked"');
    // The Selection tab says the count of the selection.
    await pressUntil(say, 'Shift+Tab', 'tab "Inspector"');
    const selection = await say.press('ArrowRight');
    expect(selection).toEqual(expect.arrayContaining(['tab "Selection", selected, 2 of 4', 'status (new): "1 node · 0 edges"']));
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });

  test('4. filtering: the rule builder, the categories with their counts and "N of M selected", applying the filter', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page);
    await pressUntil(say, 'Tab', 'button "Mapping & style", current');
    await openFromRail(say, 'Inspect & select', { until: 'tab "Inspector"' });
    await say.press('ArrowRight');
    // The tab panel arrives with what the filter leaves and its counts (a status that is new is not always read:
    // see the records).
    expect(await say.press('ArrowRight')).toEqual(['tab "Filters", selected, 3 of 4', 'status (new): "Filter off: everything shown"', 'status (new): "0 of 4 selected"']);
    expect(await say.press('Tab')).toEqual(['enter tabpanel "Filters"', 'enter group "Filters"', 'button "Open Filters as a separate panel"']);
    expect(await say.press('Tab')).toEqual(['enter radiogroup "Filter elements"', 'radio "Nodes", checked, 1 of 2']);
    expect(await say.press('Tab')).toEqual(['switch "Enabled", off, description "Whether graph filters are active."']);
    expect(await say.press('Tab')).toEqual(['combobox "Attribute", value "kind", collapsed, has popup menu']);
    // The builder's controls are not described by the text of a settings key.
    expect(await say.press('Tab')).toEqual(['enter radiogroup "Choose by"', 'radio "List", checked, 1 of 2']);
    expect(await say.press('Tab')).toEqual(['enter group "Categories"', 'button "All"']);
    await say.press('Tab');
    // Each category is described by its count; checking one says the new summary.
    expect(await say.press('Tab')).toEqual(['checkbox "west", not checked, description "5 elements"']);
    expect(await say.press('Space')).toEqual(['now: checkbox "west", checked, description "5 elements"', 'status: "1 of 4 selected"']);
    expect(await say.press('Tab')).toEqual(['checkbox "east", not checked, description "3 elements"']);
    expect(await say.press('Space')).toEqual(['now: checkbox "east", checked, description "3 elements"', 'status: "2 of 4 selected"']);
    await pressUntil(say, 'Shift+Tab', 'button "All"');
    expect(await say.press('Enter')).toEqual(['status: "All 4 selected"']);
    expect(await say.press('Tab')).toEqual(['button "None"']);
    expect(await say.press('Enter')).toEqual(['status: "0 of 4 selected"']);
    await pressUntil(say, 'Tab', 'checkbox "west"');
    await say.press('Space');
    // Applying: the switch says its new state, and the status what that leaves. Without a rule, all of the network.
    await pressUntil(say, 'Shift+Tab', 'switch "Enabled"');
    expect(await say.press('Space', { until: 'status: "Filter on' })).toEqual(['now: switch "Enabled", on, description "Whether graph filters are active."', 'status: "Filter on: 12 of 12 nodes and 12 of 12 edges shown"']);
    expect(await page.evaluate(() => window.__ui.helios.states.get('behaviors.filters.enabled'))).toBe(true);
    // "Add filter" gives the filter its rule, and the status says what is left, once. Focus stays on the button.
    // Turning the switch off is not a step of this flow, which asserts that nothing warns: the engine warns then
    // (the filter behavior clears its rules without naming the state keys it changes). The line of that step,
    // "Filter off: everything shown", is asserted in the flows without the tree.
    await pressUntil(say, 'Tab', 'button "Add filter"');
    expect(await say.press('Enter', { until: 'status: "Filter on' })).toEqual(['status: "Filter on: 5 of 12 nodes and 1 of 12 edges shown"']);
    expect(await page.evaluate(() => window.__ui.helios.behavior.filters.state.nodeCount)).toBe(5);
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });

  test('5. mapping: the board, arming a visual, connecting an attribute, the channel editor and its assignments', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page);
    await pressUntil(say, 'Tab', 'button "Mapping & style", current');
    await openFromRail(say, 'Mapping & style', { until: 'tab "Nodes"' });
    expect(await say.press('Tab')).toEqual(['enter tabpanel "Nodes"', 'searchbox "Find mapping attribute"']);
    expect(await say.press('Tab')).toEqual(['enter group "Attributes"', 'button "Attribute kind", not pressed']);
    expect(await say.press('Tab')).toEqual(['enter group "Visuals"', 'button "Visual port, Color", not pressed, description "Choose or drag to an attribute"']);
    expect(await say.press('ArrowDown')).toEqual(['button "Visual port, Size", not pressed, description "Choose or drag to an attribute"']);
    await say.press('ArrowUp');
    // Enter arms the port: it is pressed. Enter on an attribute's port connects, and the board says so.
    expect(await say.press('Enter')).toEqual(['now: button "Visual port, Color", pressed, description "Choose or drag to an attribute"']);
    expect(await say.press('Shift+Tab')).toEqual(['enter group "Attributes"', 'button "Attribute kind", not pressed']);
    expect(await say.press('ArrowRight')).toEqual(['button "Attribute port, kind", not pressed, description "Choose or drag to a visual"']);
    const connected = await say.press('Enter', { until: 'status: "kind connected to Color"' });
    // The item that has focus says what it is connected to: its pressed state says only that its editor is shown.
    expect(connected).toEqual(['enter group "Visuals"', 'button "Color channel", pressed, description "Mapped from kind"', 'status: "kind connected to Color"']);
    expect(await say.press('ArrowDown')).toEqual(['button "Size channel", not pressed']);
    await say.press('ArrowUp');
    // The attribute says its side of the connection. On the way back: the mark of the visuals, which changed.
    expect(await say.press('Shift+Tab')).toEqual(['button "Visuals: changed from the defaults", collapsed, has popup menu']);
    expect(await say.press('Shift+Tab')).toEqual(['enter group "Attributes"', 'button "Attribute port, kind", not pressed, description "Connected to Color. Choose or drag to a visual"']);
    expect(await say.press('ArrowLeft')).toEqual(['button "Attribute kind", not pressed, description "Mapped to Color"']);
    // The channel editor: its source attribute, its palette, its assignments.
    await pressUntil(say, 'Tab', 'combobox "Source attribute"');
    expect(say.lines.at(-2)).toBe('enter group "Color mapping"');
    expect(say.focusLine).toBe('combobox "Source attribute", value "kind", collapsed, has popup menu');
    // The tooltip of the palette button, the palette and its family, is its description.
    expect(await say.press('Tab')).toEqual([expect.stringMatching(/^button "Choose palette, (.+)", collapsed, has popup dialog, description "\1 · .+"$/)]);
    expect(await say.press('Tab')).toEqual(['DisclosureTriangle "Category assignments", collapsed']);
    expect(await say.press('Enter')).toEqual(['now: DisclosureTriangle "Category assignments", expanded']);
    // The assignments are setting rows, not a table (10, section 7): each colour is named by its category and says its value.
    expect(await say.press('Tab')).toEqual(['enter group "Category assignments"', 'button "west #1f77b4"']);
    expect(await say.press('Tab')).toEqual(['spinbutton "Opacity of west", value "1"']);
    await pressUntil(say, 'Tab', /^button "east #[0-9a-f]{6}"$/, 4);
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });

  test('6. analyze: running a method, its progress, the result and its text alternative', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page);
    await pressUntil(say, 'Tab', 'button "Mapping & style", current');
    await openFromRail(say, 'Analyze', { until: 'combobox "Method"' });
    expect(say.focusLine).toBe('combobox "Method", value "Degree", collapsed, has popup menu');
    await pressUntil(say, 'Tab', 'button "Calculate"');
    const ran = await say.press('Enter', { until: /status: "Wrote degree/ });
    expect(ran).toEqual(['now: button "Replace degree", description "Recalculate and overwrite degree"', 'status: "Calculating…"', expect.stringMatching(/^status: "Wrote degree · \d+ ms"$/)]);
    expect(await say.press('Tab')).toEqual(['enter group "Result"', 'button "Result: changed from the defaults", collapsed, has popup menu']);
    expect(await say.press('Tab')).toEqual(['enter region "Analysis result"', 'button "Map to node color"']);
    // The chart of the result is an image with a name, and its numbers are text beside it (09, section 10.6).
    const result = await say.sayChildren('region', 'Analysis result', { deep: true });
    expect(result).toEqual(expect.arrayContaining(['heading "Degree", level 3', 'image "Node distribution"', 'DescriptionList ""']));
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });

  test('7. the data table: its counts and headers, moving by row, the column headings, and the search', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page);
    await pressUntil(say, 'Tab', 'button "Mapping & style", current');
    await openFromRail(say, 'Network data', { until: 'tab "Network"' });
    expect(await say.press('Tab')).toEqual(['enter tabpanel "Network"', 'enter group "Network summary"', 'button "Browse 12 nodes"']);
    // "Browse 12 nodes" shows the Nodes tab; focus goes to the tab, not to the page.
    expect(await say.press('Enter', { until: 'tab "Nodes"' })).toEqual(['enter tablist "Network data"', 'tab "Nodes", selected, 2 of 4']);
    await pressUntil(say, 'Tab', 'region "Scrollable node rows"');
    expect(await say.press('ArrowDown')).toEqual(['enter region "Scrollable node rows"', 'enter grid, 13 rows, 3 columns', 'row "0 west 1", row 2 of 13']);
    expect(await say.press('End')).toEqual(['row "11 west 12", row 13 of 13']);
    expect(await say.press('Home')).toEqual(['row "0 west 1", row 2 of 13']);
    // Space selects the row: the line that has focus says so, and the status bar says the selection.
    await say.press('Space');
    const picked = await heardBy(say, 'status: "1 selected"');
    expect(picked.filter((line) => !statusOf([line]).length)).toEqual(['now: row "0 west 1", selected, row 2 of 13']);
    expect(statusOf(picked)).toEqual(['status: "1 selected"']);
    // Space with Ctrl or Cmd takes it out of the selection again.
    await say.press('ControlOrMeta+Space');
    const dropped = await heardBy(say, 'status: "0 selected"');
    expect(dropped.filter((line) => !statusOf([line]).length)).toEqual(['now: row "0 west 1", row 2 of 13']);
    expect(await say.press('PageDown')).toEqual([expect.stringMatching(/^row "\d+ \w+ \d+", row \d+ of 13$/)]);
    // The column headings are buttons in their header cells: one opens the attribute in the Attributes tab.
    await pressUntil(say, 'Shift+Tab', 'button "kind"', 4);
    expect(say.focusLine).toBe('button "kind", row 1 of 13');
    const heading = await say.press('Enter', { until: 'tab "Attributes"' });
    expect(heading).toEqual(['enter tablist "Network data"', 'tab "Attributes", selected, 4 of 4']);
    // The search says how many rows are left.
    await say.press('ArrowLeft');
    await say.press('ArrowLeft');
    await pressUntil(say, 'Tab', 'searchbox "Find by ID"');
    // The search says how many rows are left (the range text is read out when the number of rows changes).
    const found = await say.press('1', { until: /^live: "/ });
    expect(found).toEqual(['now: searchbox "Find by ID", value "1"', 'live: "1 to 1 of 1"']);
    await pressUntil(say, 'Tab', 'region "Scrollable node rows"');
    expect(await say.press('ArrowDown')).toEqual(['enter region "Scrollable node rows"', 'enter grid, 2 rows, 3 columns', 'row "1 east 2", row 2 of 2']);
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });

  test('8. export, and notices: a notice is a live region with its text, and one that stays has a named Dismiss', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page);
    await pressUntil(say, 'Tab', 'button "Mapping & style", current');
    await openFromRail(say, 'Export', { until: 'tab "Figure"' });
    await pressUntil(say, 'Tab', 'button "Export"');
    // The figure is written: the status says its file, once, and focus stays on the button.
    const download = page.waitForEvent('download');
    const written = await say.press('Enter', { until: 'status: "Exported figure.png"' });
    expect((await download).suggestedFilename()).toBe('figure.png');
    expect(statusOf(written)).toEqual(['status: "Exported figure.png"']);
    expect(written.filter((line) => !statusOf([line]).length && !line.startsWith('now: button "Export"'))).toEqual([]);
    await say.read();
    expect(say.focusLine).toBe('button "Export"');
    // The figure cannot be drawn: the export fails, which the same status says.
    await page.evaluate(() => {
      window.__ui.helios.behavior.exporter.exportBlob = async () => { throw new Error('The figure could not be drawn.'); };
    });
    const exported = await say.press('Enter', { until: 'status: "The figure could not be drawn."' });
    expect(statusOf(exported)).toEqual(['status: "The figure could not be drawn."']);
    // Saving the workspace: a notice, and the save button tells its state. Its name begins with the word it
    // shows: what is read on the button is what a screen reader says first.
    await pressUntil(say, 'Shift+Tab', /^button "(Saved|Unsaved)\. Save workspace"/);
    expect(say.focusLine).toMatch(/^button "(Saved\. Save workspace", description "Workspace saved|Unsaved\. Save workspace", description "Unsaved changes · Save workspace)/);
    const saved = await say.press('ControlOrMeta+s', { until: 'Saved workspace' });
    expect(saved).toEqual(expect.arrayContaining(['status: "Saved workspace"']));
    // A notice that stays has a Dismiss button with a name, and is a live region.
    await page.evaluate(() => window.__shell.notify('Layout stopped', { duration: 0, id: 'a11y' }));
    const notice = page.locator('helios-notice', { hasText: 'Layout stopped' });
    await expect(notice).toHaveAttribute('role', 'status');
    await expect(notice.getByRole('button', { name: 'Dismiss' })).toBeVisible();
    await page.evaluate(() => window.__shell.notify('Export failed', { kind: 'error', id: 'a11y-error' }));
    await expect(page.getByRole('alert').filter({ hasText: 'Export failed' })).toHaveCount(1);
    await say.read();
    expect(say.lines).toEqual(expect.arrayContaining(['status: "Layout stopped Dismiss"', 'alert: "Export failed"']));
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });

  test('9. documents: the library, the dialogs (focus inside, Tab stays, Escape returns), the delete confirmation, the save state, a value refused', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page);
    await say.press('Tab');
    expect(await say.press('Tab')).toEqual(['button "Manage workspaces · Untitled workspace", collapsed, has popup dialog']);
    expect(await say.press('Enter')).toEqual(['enter dialog "Workspaces"', 'button "New workspace…"']);
    // "New workspace…": a modal dialog with the focus in it.
    expect(await say.press('Enter')).toEqual(['enter dialog "New workspace", modal', 'textbox "New workspace name", value "Untitled workspace"']);
    await say.press('ControlOrMeta+a');
    await page.keyboard.type('Second study');
    const created = await say.press('Enter', { until: /Created workspace/ });
    expect(created).toEqual(expect.arrayContaining(['status: "Created workspace"']));
    expect(say.focusLine).not.toBe('');

    // The library: the other workspace, its Manage dialog, Tab stays inside it.
    await pressUntil(say, 'Shift+Tab', 'button "Manage workspaces · Second study"');
    await say.press('Enter');
    await pressUntil(say, 'Tab', 'button "Manage Untitled workspace"', 8);
    expect(await say.press('Enter')).toEqual(['enter dialog "Manage workspace", modal', 'textbox "Workspace name", value "Untitled workspace"']);
    const inside = [];
    for (let press = 0; press < 9; press += 1) {
      const lines = await say.press('Tab');
      inside.push(...lines);
    }
    // Tab never leaves the dialog for the page behind it (the browser's own controls may take it between).
    expect(inside.filter((line) => line.startsWith('enter ') && line !== 'enter dialog "Manage workspace", modal')).toEqual([]);
    await pressUntil(say, 'Tab', 'button "Delete"', 9);
    // The confirmation that deletes is an alert dialog, said with its message.
    const ask = await say.press('Enter', { until: 'alertdialog' });
    expect(ask).toEqual(['enter alertdialog "Delete workspace", modal, description "Delete Untitled workspace? This cannot be undone."', 'button "Cancel"']);
    // Escape cancels; focus does not fall to the page.
    const cancelled = await say.press('Escape');
    expect(cancelled.join('\n')).not.toMatch(/the page/);
    expect(await page.evaluate(async () => (await window.__shell.documents.list()).length)).toBe(2);

    // The save state: the button says it.
    await pressUntil(say, 'Tab', /^button "[^"]*Save workspace"/);
    expect(say.focusLine).toMatch(/^button "Saved\. Save workspace", description "Workspace saved/);
    await pressUntil(say, 'Shift+Tab', 'button "Workspace", current');

    // "Generate network…" from the Workspace panel: a value out of range is invalid, described by its message.
    await openFromRail(say, 'Workspace', { until: 'tab "Overview"' });
    expect(await say.press('ArrowRight')).toEqual(['tab "Import", selected, 2 of 3']);
    await pressUntil(say, 'Tab', 'button "Generate network…"');
    expect(await say.press('Enter')).toEqual(['enter dialog "Generate network", modal', expect.stringMatching(/^combobox "Model", value "[^"]+", collapsed, has popup menu$/)]);
    await pressUntil(say, 'Tab', 'spinbutton "Nodes"', 8);
    await say.press('ControlOrMeta+a');
    await say.press('5');
    const refused = await say.press('Enter', { until: 'alert: "Use 6 to 10,000 nodes."' });
    expect(refused).toEqual(expect.arrayContaining(['alert: "Use 6 to 10,000 nodes."', 'now: spinbutton "Nodes", value "5", invalid, description "Use 6 to 10,000 nodes."']));
    // Escape closes the dialog and focus returns to its opener.
    expect(await say.press('Escape')).toEqual(['enter group "Right dock"', 'enter region "Workspace"', 'enter tabpanel "Import"', 'enter group "Create"', 'button "Generate network…"']);

    // "Import node & edge tables…": each file button says which table it chooses.
    expect(await say.press('ArrowUp')).toEqual([]);
    await pressUntil(say, 'Shift+Tab', 'button "Import node & edge tables…"', 4);
    expect(await say.press('Enter')).toEqual(['enter dialog "Import tables", modal', 'button "Choose file Nodes", description "No file chosen"']);
    expect(await say.press('Tab')).toEqual(['button "Choose file Edges", description "No file chosen"']);
    expect(await say.press('Escape')).toEqual(['enter group "Right dock"', 'enter region "Workspace"', 'enter tabpanel "Import"', 'enter group "Create"', 'button "Import node & edge tables…"']);
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });

  test('10. the canvas toolbar: a named toolbar of tools that say whether they are pressed', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page);
    await pressUntil(say, 'Tab', 'button "Lasso"');
    expect(say.lines.slice(-3)).toEqual(['enter toolbar "Canvas tools"', 'enter group "Selection and editing"', 'button "Lasso", not pressed']);
    expect(await say.press('ArrowRight')).toEqual(['button "Rectangle", not pressed']);
    expect(await say.press('ArrowRight')).toEqual(['button "Move nodes", not pressed']);
    expect(await say.press('ArrowRight')).toEqual(['button "Pointer", pressed']);
    expect(await say.press('Home')).toEqual(['button "Lasso", not pressed']);
    // Choosing a tool: it is pressed; the one it replaces is not, which is said when focus reaches it.
    expect(await say.press('Enter')).toEqual(['now: button "Lasso", pressed']);
    expect(await say.press('End')).toEqual(['button "Pointer", not pressed']);
    expect(await say.press('ArrowRight')).toEqual(['button "Helios Web menu", collapsed, has popup menu']);
    // The corner is of both arms: Home leads from it to the first tool of the row, End to the last of the column.
    // In an arm the two keys stay in the arm.
    expect(await say.press('Home')).toEqual(['enter group "Selection and editing"', 'button "Lasso", pressed']);
    expect(await say.press('End')).toEqual(['button "Pointer", not pressed']);
    expect(await say.press('ArrowRight')).toEqual(['button "Helios Web menu", collapsed, has popup menu']);
    expect(await say.press('End')).toEqual(['enter group "View"', 'button "Zoom out"']);
    expect(await say.press('Home')).toEqual(['button "Dimension: 2D", collapsed, has popup menu']);
    expect(await say.press('ArrowUp')).toEqual(['button "Helios Web menu", collapsed, has popup menu']);
    // The column of view tools under the corner, in a group of its own.
    expect(await say.press('ArrowDown')).toEqual(['enter group "View"', 'button "Dimension: 2D", collapsed, has popup menu']);
    const view = [];
    for (let press = 0; press < 6; press += 1) view.push(...await say.press('ArrowDown'));
    expect(view.length).toBeGreaterThan(0);
    expect(view.every((line) => /^button "[^"]+"/.test(line)), view.join('\n')).toBe(true);
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });

  test('11. the phone layout: the strip, the sheet and its grip, opening and closing', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', TREE);
    const watch = watchPage(page);
    await openStudio(page, { width: 390, height: 844 });
    const say = await listenTo(page);
    expect(await say.press('Tab')).toEqual(['enter navigation "Workspace navigation"', 'button "Manage workspaces · Untitled workspace", collapsed, has popup dialog']);
    expect(await say.press('Tab')).toEqual(['enter toolbar "Workspace tools"', 'button "Mapping & style", current']);
    // The part of the strip that scrolls is not a stop of its own.
    expect(await say.press('Tab')).toEqual(['button "Arrange workspace"']);
    await pressUntil(say, 'Tab', 'separator "Resize panel"');
    const grip = say.focusLine;
    expect(grip).toMatch(/^separator "Resize panel", value "\d+"$/);
    const higher = await say.press('ArrowUp');
    expect(higher).toEqual([expect.stringMatching(/^now: separator "Resize panel", value "\d+"$/)]);
    expect(Number(/value "(\d+)"/.exec(higher[0])[1])).toBeGreaterThan(Number(/value "(\d+)"/.exec(grip)[1]));
    expect(await say.press('Tab')).toEqual(['enter region "Mapping & style"', expect.stringMatching(/^button "Change sheet height · \w+"$/)]);
    expect(await say.press('Enter')).toEqual([expect.stringMatching(/^now: button "Change sheet height · \w+"$/)]);
    await pressUntil(say, 'Tab', 'button "Close Mapping & style"');
    // Closing the panel in the sheet gives focus back to its button in the strip.
    expect(await say.press('Enter')).toEqual(['enter navigation "Workspace navigation"', 'enter toolbar "Workspace tools"', 'button "Mapping & style"']);
    // Opening another from the strip: focus goes into the sheet.
    await pressUntil(say, 'ArrowRight', 'button "Layout"', 8);
    const opened = await say.press('Enter', { until: 'enter region "Layout"' });
    expect(opened).toEqual(['enter region "Layout"', 'enter group "Position nodes"', 'combobox "Algorithm", value "Static (no layout)", collapsed, has popup menu, description "Active layout implementation."']);
    expect(say.problems).toEqual([]);
    expectQuiet(watch);
  });
});

// What needs no tree, in every engine: where focus goes, what the live regions say, the names of the controls the
// flows found ambiguous.
test.describe('the flows without the tree', () => {
  test.describe.configure({ timeout: 90_000 });

  test('the rail moves focus into a panel and back, a row of the table into the Inspector, and a checked category says the new count', async ({ page, browserName }) => {
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page, { cdp: false });
    // Safari moves to buttons with Tab only when a system setting allows it; Option+Tab moves to every control.
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    const focused = () => page.evaluate(() => {
      const active = document.activeElement;
      return active ? `${active.getAttribute('role') ?? active.localName} ${active.getAttribute('aria-label') ?? active.textContent.trim().slice(0, 40)}` : '';
    });
    // Tab to the rail's toolbar: no stop on the way that a reader could not name (Firefox stopped on the bar's
    // scrolling track before it had tabindex -1).
    const stops = [];
    for (let press = 0; press < 6 && await focused() !== 'button Mapping & style'; press += 1) {
      await page.keyboard.press(tab);
      stops.push(await focused());
    }
    expect(stops.filter((stop) => !/^button \S/.test(stop))).toEqual([]);
    expect(await focused()).toBe('button Mapping & style');
    // Up the rail to "Network data".
    for (let press = 0; press < 3; press += 1) await page.keyboard.press('ArrowUp');
    expect(await focused()).toBe('button Network data');
    await page.keyboard.press('Enter');
    await expect.poll(focused).toBe('tab Network');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press(`Shift+${tab}`);
    expect(await focused()).toBe('button Close Network data');
    await page.keyboard.press('Enter');
    await expect.poll(focused).toBe('button Network data');

    // A row of the table: Enter opens the Inspector, which has focus.
    await page.keyboard.press('Enter');
    await expect.poll(focused).toBe('tab Network');
    await page.keyboard.press('ArrowRight');
    await expect.poll(focused).toBe('tab Nodes');
    for (let press = 0; press < 6 && !(await focused()).startsWith('region'); press += 1) await page.keyboard.press(tab);
    await page.keyboard.press('ArrowDown');
    // The row itself has the focus.
    await expect.poll(() => page.evaluate(() => [document.activeElement.getAttribute('role'), document.activeElement.dataset.id])).toEqual(['row', '0']);
    await page.keyboard.press('Enter');
    await expect.poll(focused).toBe('tab Inspector');
    await expect(page.getByRole('table', { name: 'Node 0' })).toBeVisible();

    // The filter's categories: the summary is a live region.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect.poll(focused).toBe('tab Filters');
    const west = page.getByRole('checkbox', { name: 'west', exact: true });
    await west.focus();
    await page.keyboard.press('Space');
    await expect.poll(async () => { await say.read(); return say.lines; }).toContain('status: "1 of 4 selected"');
    watch.assertClean();
  });

  // What one step made the live regions say, after the time in which a second write of it would have come (the
  // status bar writes at most every 250 milliseconds; a view writes with the next frame).
  async function saidBy(page, say, label, action, expected) {
    await say.read();
    const from = say.lines.length;
    await say.step(label, action, expected.length ? { until: expected.at(-1) } : {});
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 600)));
    await say.read();
    return say.lines.slice(from).filter((line) => /^(status|alert)\b/.test(line));
  }

  test('the selection count is said once with the rail collapsed, expanded and as the strip of a phone', async ({ page }) => {
    const watch = watchPage(page);
    await openStudio(page);
    let say = await listenTo(page, { cdp: false });
    const select = (ids) => () => page.evaluate((ids) => {
      const selection = window.__ui.helios.behavior.selection;
      if (ids.length) selection.selectNodes(ids, { mode: 'replace' });
      else selection.clearSelection();
    }, ids);
    const rail = () => page.evaluate(() => {
      const { navigationRail } = window.__shell;
      const facts = navigationRail.statusElement.querySelector('.helios-status-bar__facts');
      const box = facts.getBoundingClientRect();
      // Drawn: with room of its own, and not clipped away.
      return { expanded: navigationRail.expanded, drawn: box.width > 1 && box.height > 1 && getComputedStyle(facts).clipPath === 'none', text: navigationRail.statusElement.itemElement('selection').textContent };
    });
    const expand = (expanded) => async () => {
      await page.evaluate(async (expanded) => {
        window.__shell.navigationRail.toggle(expanded);
        await window.__shell.navigationRail.updateComplete;
        await window.__shell.navigationRail.statusElement.updateComplete;
      }, expanded);
    };
    // Collapsed: the count is not drawn. It is said, once.
    expect(await rail()).toEqual({ expanded: false, drawn: false, text: '0 selected' });
    expect(await saidBy(page, say, 'select three nodes', select([1, 2, 3]), ['status: "3 selected"'])).toEqual(['status: "3 selected"']);
    expect(await rail()).toEqual({ expanded: false, drawn: false, text: '3 selected' });
    // Expanding the rail draws the count that was there: nothing is said of it again.
    expect(await saidBy(page, say, 'expand the rail', expand(true), [])).toEqual([]);
    expect(await rail()).toEqual({ expanded: true, drawn: true, text: '3 selected' });
    // Expanded: once, as before.
    expect(await saidBy(page, say, 'select two nodes', select([4, 5]), ['status: "2 selected"'])).toEqual(['status: "2 selected"']);
    expect(await saidBy(page, say, 'collapse the rail', expand(false), [])).toEqual([]);
    expect(await rail()).toEqual({ expanded: false, drawn: false, text: '2 selected' });
    expect(await saidBy(page, say, 'clear the selection', select([]), ['status: "0 selected"'])).toEqual(['status: "0 selected"']);
    keep(say);

    // The strip of a phone has room for the save item alone: the count is said there too, once.
    await openStudio(page, { width: 390, height: 844 });
    say = await listenTo(page, { cdp: false });
    expect(await page.evaluate(() => window.__shell.navigationRail.statusElement.compact)).toBe(true);
    expect((await rail()).drawn).toBe(false);
    expect(await saidBy(page, say, 'select one node', select([7]), ['status: "1 selected"'])).toEqual(['status: "1 selected"']);
    watch.assertClean();
  });

  test('a filter says what it leaves when it is applied and when it is turned off, and a figure that was written says its file; focus stays', async ({ page }) => {
    const watch = watchPage(page);
    await openStudio(page);
    const say = await listenTo(page, { cdp: false });
    await page.evaluate(async () => {
      window.__shell.open('inspect', { tab: 'filter' });
      await window.__shell.panel('inspect').updateComplete;
    });
    const panel = page.locator('helios-panel[panel-id="inspect"]');
    await expect(panel.getByRole('status').filter({ hasText: 'Filter' })).toHaveText('Filter off: everything shown');
    // The category "west" as the rule, and "Add filter" with the keyboard.
    await panel.getByRole('checkbox', { name: 'west', exact: true }).focus();
    await page.keyboard.press('Space');
    await panel.getByRole('button', { name: 'Add filter' }).focus();
    expect(await saidBy(page, say, 'Enter on "Add filter"', () => page.keyboard.press('Enter'), ['status: "Filter on: 5 of 12 nodes and 1 of 12 edges shown"']))
      .toEqual(['status: "Filter on: 5 of 12 nodes and 1 of 12 edges shown"']);
    await expect(panel.getByRole('button', { name: 'Add filter' })).toBeFocused();
    // The switch turned off: everything is shown again, which is said once.
    await panel.getByRole('switch', { name: 'Enabled' }).focus();
    expect(await saidBy(page, say, 'Space on "Enabled"', () => page.keyboard.press('Space'), ['status: "Filter off: everything shown"'])).toEqual(['status: "Filter off: everything shown"']);
    await expect(panel.getByRole('switch', { name: 'Enabled' })).toBeFocused();
    expect(await page.evaluate(() => window.__ui.helios.behavior.filters.state.enabled)).toBe(false);

    // Export: the status says the file that was written. Focus stays on "Export".
    await page.evaluate(async () => {
      window.__shell.open('export', { tab: 'figure' });
      await window.__shell.panel('export').updateComplete;
    });
    const exportButton = page.locator('helios-panel[panel-id="export"]').getByRole('button', { name: 'Export', exact: true });
    await expect(exportButton).toBeEnabled();
    await exportButton.focus();
    const download = page.waitForEvent('download');
    expect(await saidBy(page, say, 'Enter on "Export"', () => page.keyboard.press('Enter'), ['status: "Exported figure.png"'])).toEqual(['status: "Exported figure.png"']);
    expect((await download).suggestedFilename()).toBe('figure.png');
    await expect(exportButton).toBeFocused();
    watch.assertClean();
  });
});
