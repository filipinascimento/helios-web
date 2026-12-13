import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { Helios } from '../src/index.js';

class FakeClassList {
  constructor() {
    this.values = new Set();
  }

  toggle(name, force) {
    const enabled = force === undefined ? !this.values.has(name) : force === true;
    if (enabled) this.values.add(name);
    else this.values.delete(name);
    return enabled;
  }

  contains(name) {
    return this.values.has(name);
  }
}

class FakeStyle {
  constructor() {
    this.values = {};
  }

  setProperty(name, value) {
    this.values[name] = value;
  }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = new FakeStyle();
    this.classList = new FakeClassList();
    this.attributes = {};
    this.listeners = new Map();
    this.textContent = '';
    this.innerHTML = '';
    this.title = '';
    this.type = '';
  }

  set className(value) {
    this._className = String(value ?? '');
    this.classList = new FakeClassList();
    for (const token of this._className.split(/\s+/).filter(Boolean)) {
      this.classList.values.add(token);
    }
  }

  get className() {
    return this._className ?? '';
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (!this.parentNode) return;
    const siblings = this.parentNode.children;
    const index = siblings.indexOf(this);
    if (index >= 0) siblings.splice(index, 1);
    this.parentNode = null;
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  getAttribute(name) {
    return this.attributes[name] ?? null;
  }

  contains(node) {
    if (node === this) return true;
    return this.children.some((child) => child === node || child.contains?.(node));
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
  }

  removeEventListener(type, handler) {
    this.listeners.get(type)?.delete(handler);
  }

  click() {
    for (const handler of this.listeners.get('click') ?? []) {
      handler({ type: 'click', button: 0, target: this });
    }
  }

  querySelector(selector) {
    const quickControlMatch = selector.match(/^\[data-helios-quick-control="([^"]+)"\]$/);
    if (quickControlMatch) {
      return this._find((node) => node.dataset?.heliosQuickControl === quickControlMatch[1]);
    }
    const urlMatch = selector.match(/^\[data-url="([^"]+)"\]$/);
    if (urlMatch) {
      return this._find((node) => node.dataset?.url === urlMatch[1]);
    }
    const classMatch = selector.match(/^\.([A-Za-z0-9_-]+)$/);
    if (classMatch) {
      return this._find((node) => node.classList?.contains?.(classMatch[1]));
    }
    return null;
  }

  _find(predicate) {
    for (const child of this.children) {
      if (predicate(child)) return child;
      const nested = child._find?.(predicate);
      if (nested) return nested;
    }
    return null;
  }
}

class FakeDocument {
  constructor() {
    this.openedUrls = [];
    this.defaultView = {
      open: (url, target, features) => {
        const record = { url, target, features, opener: {} };
        this.openedUrls.push(record);
        return record;
      },
    };
  }

  createElement(tagName) {
    return new FakeElement(tagName, this);
  }
}

function createHarness() {
  const document = new FakeDocument();
  const root = document.createElement('div');
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300 });
  let layoutState = 'running';
  const helios = Object.create(Helios.prototype);
  helios.options = { editing: false };
  helios._baseOverlayInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  helios._quickControlsOverlayInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  helios._overlayInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  helios._quickControls = null;
  helios._quickControlsHolds = new Set();
  helios._quickControlsConfig = {
    enabled: true,
    autoFit: true,
    layout: true,
    zoom: true,
    reserveLegendSpace: true,
    theme: 'dark',
    buttonSize: 34,
    gap: 6,
    margin: 12,
    legendOffset: 64,
    zoomFactor: 1.25,
  };
  helios._cameraControlConfig = { autoFit: true, animation: true };
  helios.layers = {
    root,
    canvas,
    viewportInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    addLayer(_name, element) {
      root.appendChild(element);
    },
    removeLayer(_name) {
      helios._quickControls?.root?.remove?.();
    },
  };
  helios.scheduler = {
    renderRequests: 0,
    getLayoutState: () => layoutState,
    requestRender() {
      this.renderRequests += 1;
    },
  };
  helios.renderer = {
    camera: {
      mode: '2d',
      zoom: 1,
      viewport: { width: 400, height: 300 },
      zoom2DAtClientPoint(_x, _y, scale) {
        this.zoom *= scale;
        return true;
      },
    },
  };
  helios.on = () => () => {};
  helios.mode = () => '2d';
  helios.cameraControls = (patch) => {
    if (patch === undefined) return { ...helios._cameraControlConfig };
    helios._cameraControlConfig = { ...helios._cameraControlConfig, ...patch };
    return helios;
  };
  helios.requestFrameNetworkCalls = [];
  helios.requestFrameNetwork = (options) => {
    helios.requestFrameNetworkCalls.push(options);
    return helios;
  };
  helios._scheduleCameraMove = () => {};
  helios.setCameraPoseCalls = [];
  helios.setCameraPose = (pose, options) => {
    helios.setCameraPoseCalls.push({ pose, options });
    if (Number.isFinite(pose?.zoom)) helios.renderer.camera.zoom = pose.zoom;
    if (Number.isFinite(pose?.distance)) helios.renderer.camera.distance = pose.distance;
    if (options?.source === 'ui') helios._cameraControlConfig.autoFit = false;
    helios.scheduler.requestRender();
    return helios;
  };
  helios.startLayout = () => {
    layoutState = 'running';
    return helios;
  };
  helios.stopLayout = () => {
    layoutState = 'stopped';
    return helios;
  };
  return { helios, root, document };
}

// The quick controls are the canvas toolbar of the interface library, which the engine mounts where a page has
// custom elements: its markup, options and layout are tested in a browser (tests/ui-bars-canvas.spec.js,
// tests/ui-bars-compat.spec.js and tests/quick-controls-layout.spec.js). What stays here is what the engine does
// without a page.
test('without a page that has custom elements the engine mounts no toolbar and keeps no room for one', () => {
  const { helios, root } = createHarness();

  const controls = helios._setupQuickControls();

  assert.equal(controls, null);
  assert.equal(helios.quickControlsElement(), null);
  assert.equal(root.children.length, 0);
  assert.deepEqual(helios.overlayInsets(), { top: 0, right: 0, bottom: 0, left: 0 });

  // The insets a host gives are kept as they are.
  helios.overlayInsets({ top: 12, right: 100 });
  assert.deepEqual(helios.overlayInsets(), { top: 12, right: 100, bottom: 0, left: 0 });
});

test('bars-compat-05: the engine has no quick controls markup and no stylesheet for them', () => {
  const source = readFileSync(new URL('../src/Helios.js', import.meta.url), 'utf8');
  assert.equal(source.includes('helios-quick-controls__'), false);
  assert.equal(source.includes('--helios-quick-'), false);
  assert.equal(/createElement\(['"]button['"]\)[^\n]*quick/i.test(source), false);
  // The tools are those of the interface library: the module that drew the 0.12 buttons is gone.
  assert.equal(existsSync(new URL('../src/editing/toolbarControls.js', import.meta.url)), false);
  assert.equal(source.includes("from './ui/compat/quickControls.js'"), true);
});

test('quickControls() gives a copy of the option in force', () => {
  const { helios } = createHarness();

  const config = helios.quickControls();

  assert.equal(config.enabled, true);
  assert.equal(config.zoomFactor, 1.25);
  assert.equal(config.legendOffset, 64);
  config.enabled = false;
  assert.equal(helios.quickControls().enabled, true);
});

test('suspendQuickControls() gives a release that can be called once, in any order', () => {
  const { helios } = createHarness();
  let setups = 0;
  helios._setupQuickControls = () => { setups += 1; return null; };

  const first = helios.suspendQuickControls();
  const second = helios.suspendQuickControls();
  assert.equal(helios._quickControlsHolds.size, 2);
  first();
  first();
  assert.equal(setups, 0);
  second();
  // The toolbar returns when the last one who took it away gives it back.
  assert.equal(setups, 1);
  assert.equal(helios._quickControlsHolds.size, 0);

  // After the view was destroyed nothing is mounted again.
  const late = helios.suspendQuickControls();
  helios._destroyed = true;
  late();
  assert.equal(setups, 1);
});

test('zooming preserves the panned center even when the scale is clamped', () => {
  const { helios } = createHarness();
  const camera = helios.renderer.camera;
  Object.assign(camera, { pan2D: [80, -40, 0], zoom: 2, minZoom: 1.9, maxZoom: 2.1 });
  for (const [factor, expectedZoom] of [[1.25, 2.1], [1 / 1.25, 1.9]]) {
    assert.equal(helios.zoomBy(factor), true);
    const { pose } = helios.setCameraPoseCalls.at(-1);
    assert.equal(pose.zoom, expectedZoom);
    assert.deepEqual(Array.from(pose.pan2D), [40 * expectedZoom, -20 * expectedZoom, 0]);
    Object.assign(camera, { pan2D: pose.pan2D, zoom: pose.zoom });
  }
});

test('core startup spinner remains visible on light backgrounds', () => {
  const previousDocument = globalThis.document;
  const document = new FakeDocument();
  document.head = document.createElement('head');
  document.getElementById = () => null;
  globalThis.document = document;

  try {
    const overlayRoot = document.createElement('div');
    const helios = Object.create(Helios.prototype);
    helios.layers = { overlay: overlayRoot };

    const overlay = helios._createStartupOverlay({ loadingOverlay: true });
    const spinner = overlay.querySelector('.helios-startup-spinner');

    assert.ok(spinner);
    assert.equal(spinner.style.background, 'transparent');
    assert.equal(spinner.style.boxSizing, 'border-box');
    assert.match(spinner.style.border, /rgba\(94, 124, 185, 0\.24\)/);
    assert.equal(spinner.style.borderTopColor, 'var(--helios-startup-spinner-accent, #5e7cb9)');
  } finally {
    globalThis.document = previousDocument;
  }
});

test('zoomBy zooms about the centre within the camera limits, and says when nothing changed', () => {
  const { helios } = createHarness();
  const camera = helios.renderer.camera;
  Object.assign(camera, { pan2D: [80, -40, 0], zoom: 2, minZoom: 1, maxZoom: 2.5 });
  assert.equal(helios.zoomBy(1.25), true);
  let { pose, options } = helios.setCameraPoseCalls.at(-1);
  assert.equal(pose.zoom, 2.5);
  // The world point at the centre stays there: the pan grows with the zoom.
  assert.deepEqual(Array.from(pose.pan2D), [100, -50, 0]);
  assert.deepEqual(options, { source: 'ui' });
  Object.assign(camera, { pan2D: pose.pan2D, zoom: pose.zoom });
  const calls = helios.setCameraPoseCalls.length;
  // At the limit nothing changes.
  assert.equal(helios.zoomBy(2), false);
  assert.equal(helios.setCameraPoseCalls.length, calls);
  assert.equal(helios.zoomBy(0.8), true);
  ({ pose } = helios.setCameraPoseCalls.at(-1));
  assert.equal(pose.zoom, 2);
  assert.deepEqual(Array.from(pose.pan2D), [80, -40, 0]);
  assert.throws(() => helios.zoomBy(0), RangeError);
  assert.throws(() => helios.zoomBy(Number.NaN), RangeError);
  helios.renderer.camera = null;
  assert.equal(helios.zoomBy(1.25), false);
});
