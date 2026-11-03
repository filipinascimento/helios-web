import assert from 'node:assert/strict';
import test from 'node:test';
import { SvgLabelRenderer } from '../src/labels/SvgLabelRenderer.js';

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.attributes = new Map();
    this.attributeWrites = new Map();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.dataset = {};
    this.replaceChildrenCalls = 0;
    this.textContent = '';
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    this.attributeWrites.set(name, (this.attributeWrites.get(name) ?? 0) + 1);
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  appendChild(child) {
    child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  replaceChildren(...children) {
    this.replaceChildrenCalls += 1;
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    for (const child of children) this.appendChild(child);
  }

  remove() {
    if (!this.parentNode) return;
    const index = this.parentNode.children.indexOf(this);
    if (index >= 0) this.parentNode.children.splice(index, 1);
    this.parentNode = null;
  }
}

function createFakeDocument() {
  return {
    createElementNS(_namespace, tagName) {
      return new FakeElement(tagName);
    },
    createElement(tagName) {
      const element = new FakeElement(tagName);
      if (tagName === 'canvas') element.getContext = () => null;
      return element;
    },
  };
}

function entry(overrides = {}) {
  return {
    identityEpoch: 1,
    id: 7,
    state: 'visible',
    x: 100,
    y: 50,
    opacity: 1,
    fontSizePx: 12,
    lineHeightPx: 15,
    widthPx: 80,
    heightPx: 15,
    lines: ['Tracked label'],
    ...overrides,
  };
}

test('font weight is included in text metrics and state paint clears back to inherited values', (t) => {
  const originalDocument = globalThis.document;
  const context = { font: '', measureText() { return { width: this.font.startsWith('bold') ? 80 : 40 }; } };
  globalThis.document = createFakeDocument();
  globalThis.document.createElement = () => ({ getContext: () => context });
  t.after(() => { globalThis.document = originalDocument; });
  const renderer = new SvgLabelRenderer(new FakeElement('svg'));
  const normal = renderer.measureCandidates([{ id: 7, semanticBand: 0 }], new Map([[7, 'Label']]), { fontFamily: 'Arial' })[0];
  const bold = renderer.measureCandidates([{ id: 7, semanticBand: 1 }], new Map([[7, 'Label']]), { fontFamily: 'Arial' })[0];
  assert.equal(normal.widthPx, 44);
  assert.equal(bold.widthPx, 84, 'bold must not reuse the normal font cache entry');
  renderer.render([{ ...entry(), ...bold }], { fontFamily: 'Arial' });
  const node = renderer.group.children[0];
  assert.equal(node.getAttribute('font-weight'), 'bold');
  renderer.render([{ ...entry(), ...bold, x: 120 }], { fontFamily: 'Arial' });
  assert.equal(node.attributeWrites.get('font-weight'), 1, 'tracking does not rewrite state paint');
  renderer.render([{ ...entry(), ...normal }], { fontFamily: 'Arial' });
  assert.equal(node.getAttribute('font-weight'), null, 'return to inherited original font weight');
  renderer.destroy();
});

test('SVG tracking frames update motion without rewriting static label paint and content', (t) => {
  const originalDocument = globalThis.document;
  globalThis.document = createFakeDocument();
  t.after(() => { globalThis.document = originalDocument; });

  const svg = new FakeElement('svg');
  const renderer = new SvgLabelRenderer(svg, { maxDomNodes: 2 });
  const paint = {
    fontFamily: 'Inter, sans-serif',
    fill: '#ffffff',
    outlineColor: '#000000',
    outlineWidth: 3,
  };

  renderer.render([entry()], paint);
  const node = renderer._nodes.get('1:7');
  const initialTransformWrites = node.attributeWrites.get('transform');
  const initialOpacity = node.style.opacity;
  const initialContentWrites = node.replaceChildrenCalls;
  const initialGroupFillWrites = renderer.group.attributeWrites.get('fill');

  renderer.render([entry({
    anchorX: 100.5,
    anchorY: 47.25,
    offsetX: 4,
    offsetY: 6,
    offset: { x: -24, y: 9 },
    x: 104.5,
    y: 53.25,
  })], paint);

  assert.equal(node.getAttribute('transform'), 'translate(104.500 53.250)');
  assert.equal(node.getAttribute('data-identity-epoch'), '1');
  assert.equal(node.getAttribute('data-anchor-x'), '100.500');
  assert.equal(node.getAttribute('data-anchor-y'), '47.250');
  assert.equal(node.getAttribute('data-offset-x'), '-24.000');
  assert.equal(node.getAttribute('data-offset-y'), '9.000');
  assert.equal(node.attributeWrites.get('transform'), initialTransformWrites + 1);
  assert.equal(node.style.opacity, initialOpacity);
  assert.equal(node.attributeWrites.get('data-node-id'), 1);
  assert.equal(node.attributeWrites.get('data-label-state'), 1);
  assert.equal(node.attributeWrites.get('font-size'), 1);
  assert.equal(node.replaceChildrenCalls, initialContentWrites);
  assert.equal(renderer.group.attributeWrites.get('fill'), initialGroupFillWrites);
  assert.equal(node.getAttribute('fill'), null, 'paint is inherited from the label group');

  renderer.render([entry({ x: 104.5, y: 53.25, opacity: 0.4, state: 'exiting' })], {
    ...paint,
    fill: '#ff00ff',
  });

  assert.equal(node.style.opacity, '0.4');
  assert.equal(node.getAttribute('data-label-state'), 'exiting');
  assert.equal(node.attributeWrites.get('transform'), initialTransformWrites + 1);
  assert.equal(renderer.group.getAttribute('fill'), '#ff00ff');
  assert.equal(renderer.group.attributeWrites.get('fill'), initialGroupFillWrites + 1);
  renderer.destroy();
});

test('SVG nodes are never recycled across graph identities and preserve the DOM cap', (t) => {
  const originalDocument = globalThis.document;
  globalThis.document = createFakeDocument();
  t.after(() => { globalThis.document = originalDocument; });

  const svg = new FakeElement('svg');
  const renderer = new SvgLabelRenderer(svg, { maxDomNodes: 1 });
  renderer.render([entry()], {});
  const retired = renderer._nodes.get('1:7');

  renderer.render([], {});
  renderer.render([entry({ identityEpoch: 2, id: 8, x: 12, y: 34 })], {});

  const replacement = renderer._nodes.get('2:8');
  assert.notStrictEqual(replacement, retired);
  assert.equal(renderer._nodes.size, 1);
  assert.equal(renderer.group.children.length, 1);
  assert.equal(retired.parentNode, null);
  assert.equal(retired.getAttribute('data-node-id'), '7');
  assert.equal(replacement.getAttribute('data-node-id'), '8');
  assert.equal(replacement.getAttribute('transform'), 'translate(12.000 34.000)');
  renderer.destroy();
});

test('SVG replacement at the exact DOM cap renders in the same frame', (t) => {
  const originalDocument = globalThis.document;
  globalThis.document = createFakeDocument();
  t.after(() => { globalThis.document = originalDocument; });

  const svg = new FakeElement('svg');
  const renderer = new SvgLabelRenderer(svg, { maxDomNodes: 1 });
  renderer.render([entry({ identityEpoch: 1, id: 7 })], {});
  const retired = renderer._nodes.get('1:7');

  const rendered = renderer.render([entry({ identityEpoch: 1, id: 8, x: 18, y: 36 })], {});

  assert.equal(rendered, 1);
  assert.equal(renderer._nodes.has('1:7'), false);
  const replacement = renderer._nodes.get('1:8');
  assert.notStrictEqual(replacement, retired);
  assert.equal(renderer.group.children.length, 1);
  assert.equal(retired.parentNode, null);
  assert.equal(retired.getAttribute('data-node-id'), '7');
  assert.equal(replacement.getAttribute('data-node-id'), '8');
  assert.equal(replacement.getAttribute('transform'), 'translate(18.000 36.000)');
  renderer.destroy();
});

test('multiline wrapping enforces row width for long tokens and preserves explicit newlines', () => {
  const renderer = new SvgLabelRenderer(null);
  const wrap = (text, maxChars, maxRows) => renderer.measureCandidates([{ id: 1 }], new Map([[1, text]]), { maxChars, maxRows })[0]?.lines ?? [];
  assert.deepEqual(wrap('node-1234', 2, 2), ['no', 'd…']);
  assert.deepEqual(wrap('node-1234', 3, 3), ['nod', 'e-1', '234']);
  assert.deepEqual(wrap('node-1234', 4, 2), ['node', '-12…']);
  assert.deepEqual(wrap('one two three four', 7, 2), ['one two', 'three…']);
  assert.deepEqual(wrap('abcdefgh', 2, 1), ['a…']);
  assert.deepEqual(wrap('ab', 1, 2), ['a', 'b']);
  assert.deepEqual(wrap('abc', 1, 2), ['a', '…']);
  assert.deepEqual(wrap('First\r\nSecond\nThird', 0, 2), ['First', 'Second…']);
  assert.deepEqual(wrap('a\n\nb', 0, 3), ['a', '', 'b']);
  assert.deepEqual(wrap('👩‍🔬éX', 1, 3), ['👩‍🔬', 'é', 'X']);
  assert.deepEqual(wrap('  ', 2, 2), []);
  renderer.destroy();
});


test('SVG diagnostic updates keep every value current without rewriting unchanged fields', (t) => {
  const originalDocument = globalThis.document;
  globalThis.document = createFakeDocument();
  t.after(() => { globalThis.document = originalDocument; });
  const renderer = new SvgLabelRenderer(new FakeElement('svg'));
  const writes = [];
  renderer.group.dataset = new Proxy({}, { set(target, key, value) {
    writes.push(key); target[key] = value; return true;
  } });
  renderer.setDiagnostics({ tickNow: 1, targetCount: 120, targetCoverage: 0.12345 });
  assert.equal(Object.keys(renderer.group.dataset).length, 36);
  writes.length = 0;
  renderer.setDiagnostics({ tickNow: 2, targetCount: 120, targetCoverage: 0.12345 });
  assert.deepEqual(writes, ['labelTickNow']);
  assert.equal(renderer.group.dataset.labelTargetCount, '120');
  assert.equal(renderer.group.dataset.labelTargetCoverage, '0.1235');
  writes.length = 0;
  renderer.setDiagnostics({ tickNow: 2, targetCount: 120, targetCoverage: 0.123451 });
  assert.deepEqual(writes, [], 'rounded diagnostic output remains identical');
  renderer.setDiagnostics({ tickNow: 3, targetCount: 80, quiescent: true, layoutActive: true });
  assert.equal(renderer.group.dataset.labelTargetCount, '80');
  assert.equal(renderer.group.dataset.labelTargetCoverage, '0.0000');
  assert.equal(renderer.group.dataset.labelQuiescent, 'true');
  assert.equal(renderer.group.dataset.labelLayoutActive, 'true');
  renderer.destroy();
});

test('SVG anchor motion preserves exact offset metadata without rewriting it', (t) => {
  const originalDocument = globalThis.document;
  globalThis.document = createFakeDocument();
  t.after(() => { globalThis.document = originalDocument; });
  const renderer = new SvgLabelRenderer(new FakeElement('svg'));
  renderer.render([entry({ anchorX: 100, anchorY: 50, offset: { x: 2, y: 3 } })]);
  const node = renderer.group.children[0];
  const before = new Map(node.attributeWrites);
  renderer.render([entry({ x: 110.1234, anchorX: 108.1234, anchorY: 50, offset: { x: 2, y: 3 } })]);
  assert.equal(node.getAttribute('data-anchor-x'), '108.123');
  assert.equal(node.attributeWrites.get('data-anchor-x'), before.get('data-anchor-x') + 1);
  for (const name of ['data-anchor-y', 'data-offset-x', 'data-offset-y']) {
    assert.equal(node.attributeWrites.get(name), before.get(name), name);
  }
  renderer.render([entry({ anchorX: NaN, anchorY: Infinity, offset: { x: -1.23456, y: 0 } })]);
  assert.equal(node.getAttribute('data-anchor-x'), 'nan');
  assert.equal(node.getAttribute('data-anchor-y'), 'nan');
  assert.equal(node.getAttribute('data-offset-x'), '-1.235');
  assert.equal(node.getAttribute('data-offset-y'), '0.000');
  renderer.destroy();
});
