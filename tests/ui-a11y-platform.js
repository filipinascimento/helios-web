// What Google Chrome gives the macOS accessibility interface, which is what VoiceOver reads.
//
// Chrome draws that tree on its own page `chrome://accessibility` (API type "mac"): one line for a node, with the
// attributes the interface answers (`AXRole`, `AXTitle`, `AXValue`, `AXValueDescription`, `AXSelected`, …). The
// DevTools protocol's tree, which `ui-a11y-speech.js` reads, is another view of the same page and is not always the
// same: 18_as_built.md, "The spoken value of a slider in Chrome 158". The page exists in Google Chrome only, and its
// mac form on macOS only: a test that reads it skips elsewhere (`platformTreeHere`).
//
// What this cannot read: a description (`aria-description`, `aria-describedby`). Chrome gives it to VoiceOver as
// custom content, which the page does not print; `AXHelp` holds a `title` only.

const TOOL = 'chrome://accessibility';
const EMPTY = new Set(['NULL', '_const_NULL', '(null)']);

/**
 * Whether the platform's tree can be read in this run: Google Chrome on macOS.
 * @param {import('@playwright/test').TestInfo} testInfo
 * @returns {boolean}
 */
export function platformTreeHere(testInfo) {
  return process.platform === 'darwin' && testInfo.project.use.channel === 'chrome';
}

// One line of the tree: its depth, its role and its attributes. A value is a number, a quoted text (which may hold
// quotes of its own: it ends at a quote that is followed by the next attribute or by the end of the line), or a list.
function parseLine(line) {
  const match = /^((?:\+\+)*)(\S+)(.*)$/.exec(line);
  if (!match) return null;
  const rest = match[3];
  const attributes = {};
  const key = /\s+([A-Za-z][A-Za-z0-9]*)=/y;
  let at = 0;
  while (at < rest.length) {
    key.lastIndex = at;
    const found = key.exec(rest);
    if (!found) break;
    at = key.lastIndex;
    let end;
    let value;
    if (rest[at] === "'") {
      end = at + 1;
      for (;;) {
        end = rest.indexOf("'", end);
        if (end < 0) { end = rest.length; break; }
        const after = rest.slice(end + 1);
        if (after === '' || /^\s+[A-Za-z][A-Za-z0-9]*=/.test(after)) break;
        end += 1;
      }
      value = rest.slice(at + 1, end);
      end += 1;
    } else if ('[{:'.includes(rest[at])) {
      let open = 0;
      end = rest.length;
      for (let index = at; index < rest.length; index += 1) {
        const char = rest[index];
        if (char === '[' || char === '{') open += 1;
        else if (char === ']' || char === '}') open -= 1;
        else if (char === ' ' && open <= 0 && /^\s+[A-Z][A-Za-z0-9]*=/.test(rest.slice(index))) { end = index; break; }
      }
      value = rest.slice(at, end);
    } else {
      end = rest.indexOf(' ', at);
      if (end < 0) end = rest.length;
      value = rest.slice(at, end);
    }
    if (!EMPTY.has(value)) attributes[found[1]] = value;
    at = end;
  }
  return { depth: match[1].length / 2, role: match[2], attributes, parent: null, children: [] };
}

/**
 * The nodes of a tree text, in document order, each with its parent and its children.
 * @param {string} text
 * @returns {{ depth: number, role: string, attributes: Record<string, string>, parent: object | null, children: object[] }[]}
 */
export function parsePlatformTree(text) {
  const nodes = [];
  const stack = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const node = parseLine(line);
    if (!node) continue;
    while (stack.length && stack.at(-1).depth >= node.depth) stack.pop();
    node.parent = stack.at(-1) ?? null;
    node.parent?.children.push(node);
    stack.push(node);
    nodes.push(node);
  }
  return nodes;
}

/**
 * A reader of the platform's tree of one page. Open it once for a test, and `read()` after every change of the page.
 */
export class PlatformTree {
  #page;
  #tool;

  constructor(page, tool) {
    this.#page = page;
    this.#tool = tool;
  }

  /**
   * @param {import('@playwright/test').Page} page - The page under test.
   * @returns {Promise<PlatformTree>}
   */
  static async open(page) {
    const tool = await page.context().newPage();
    await tool.goto(TOOL);
    await tool.locator('#apiType').selectOption('mac');
    await page.bringToFront();
    return new PlatformTree(page, tool);
  }

  // The row of the page under test on Chrome's page. The list is drawn once: a page that was opened or that went to
  // another address since is found after a reload.
  async #row() {
    const find = () => this.#tool.evaluateHandle((url) => {
      const rows = [...document.querySelectorAll('.row')].filter((row) => row.id.startsWith('page_') && !row.textContent.includes('chrome://accessibility'));
      return rows.find((row) => row.textContent.includes(url)) ?? null;
    }, this.#page.url());
    let row = (await find()).asElement();
    if (!row) {
      await this.#tool.reload();
      await this.#tool.locator('#apiType').selectOption('mac');
      row = (await find()).asElement();
    }
    if (!row) throw new Error(`chrome://accessibility lists no page at ${this.#page.url()}`);
    return row;
  }

  /**
   * The tree as it is now. Chrome answers after the page's accessibility was updated, so the text is read until two
   * readings in a row are the same.
   * @returns {Promise<ReturnType<typeof parsePlatformTree>>}
   */
  async read() {
    // Two frames, so that what the page changed in this task is in its tree.
    await this.#page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const row = await this.#row();
    let last = null;
    for (let turn = 0; turn < 40; turn += 1) {
      await (await row.$('[id$="showOrRefreshTree"]')).click();
      let text = '';
      for (let wait = 0; wait < 40 && !text.includes('AXWebArea'); wait += 1) {
        await this.#tool.waitForTimeout(50);
        text = await row.evaluate((element) => element.querySelector('pre, .accessibility-tree, [id$="tree"]')?.innerText ?? '');
      }
      if (text.includes('AXWebArea') && text === last) return parsePlatformTree(text);
      last = text;
    }
    throw new Error('the tree of chrome://accessibility did not settle');
  }

  /**
   * The node that has focus: the deepest one that says so, the page itself left out.
   * @param {ReturnType<typeof parsePlatformTree>} nodes
   */
  static focused(nodes) {
    return nodes.filter((node) => node.attributes.AXFocused === '1' && node.role !== 'AXWebArea').at(-1) ?? null;
  }

  /**
   * The texts under a node, in order.
   * @param {object} node
   * @returns {string[]}
   */
  static texts(node) {
    const out = [];
    const walk = (item) => {
      if (item.role === 'AXStaticText' && item.attributes.AXValue) out.push(item.attributes.AXValue);
      item.children.forEach(walk);
    };
    node.children.forEach(walk);
    return out;
  }

  async close() {
    await this.#tool.close();
  }
}
