import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BehaviorManager,
  BehaviorRegistry,
  InterfaceBehavior,
  createDefaultBehaviorRegistry,
} from '../src/behaviors/index.js';

class MockStorageService {
  constructor() {
    this.capabilities = {
      persistent: true,
      sessions: true,
      network: false,
      remote: false,
    };
    this.requestedSessionId = null;
    this.explicitSessionInvalid = false;
    this.preferences = {
      theme: null,
      autosave: false,
      responsive: {
        compactDockSide: null,
        preferredMode: null,
        lastViewportClass: null,
      },
    };
    this.calls = {
      loadPreferences: 0,
      updatePreferences: [],
      getRestorableSession: 0,
      getResumePrompt: 0,
      restoreSession: [],
      resumeSession: [],
      markSessionFinished: [],
      deleteSession: [],
    };
    this.restorableSession = null;
  }

  async loadPreferences() {
    this.calls.loadPreferences += 1;
    return {
      ...this.preferences,
      responsive: { ...this.preferences.responsive },
    };
  }

  async updatePreferences(patch = {}) {
    this.calls.updatePreferences.push(patch);
    this.preferences = {
      ...this.preferences,
      ...(patch && typeof patch === 'object' ? patch : {}),
      responsive: {
        ...this.preferences.responsive,
        ...((patch && typeof patch.responsive === 'object') ? patch.responsive : {}),
      },
    };
    return this.preferences;
  }

  async getRestorableSession() {
    this.calls.getRestorableSession += 1;
    return this.restorableSession;
  }

  async getResumePrompt() {
    this.calls.getResumePrompt += 1;
    const session = this.restorableSession;
    if (!session?.payload?.session?.id) return null;
    return {
      visible: true,
      sessionId: session.payload.session.id,
      updatedAt: session.payload.session.updatedAt ?? null,
      networkSource: session.payload.networkSource ?? null,
      sessions: [{
        id: session.payload.session.id,
        updatedAt: session.payload.session.updatedAt ?? null,
        networkSource: session.payload.networkSource ?? null,
        label: session.payload.networkSource?.name ?? session.payload.session.id,
      }],
    };
  }

  async resumeSession(id, options = {}) {
    this.calls.resumeSession.push({ id, options });
    return { restored: id };
  }

  async restoreSession(id, options = {}) {
    this.calls.restoreSession.push({ id, options });
    return { restored: id };
  }

  async markSessionFinished(id) {
    this.calls.markSessionFinished.push(id);
    return { finished: id };
  }

  async deleteSession(id) {
    this.calls.deleteSession.push(id);
    return true;
  }
}
class MockUI {
  constructor(width = 1440) {
    this.width = width;
    this.applied = [];
  }

  getViewportWidth() {
    return this.width;
  }

  applyInterfaceBehaviorState(snapshot) {
    this.applied.push({
      dockSide: snapshot.dockSide,
      mode: snapshot.mode,
      controlsOpen: snapshot.controlsOpen,
      activePanelId: snapshot.activePanelId,
      focused: snapshot.focused,
      interfaceVisible: snapshot.interfaceVisible,
      resumePrompt: snapshot.resumePrompt ? { ...snapshot.resumePrompt } : null,
    });
  }
}

class MockHelios extends EventTarget {
  constructor({ width = 1440 } = {}) {
    super();
    this.storage = new MockStorageService();
    this.ui = new MockUI(width);
  }

  on(type, handler, options) {
    this.addEventListener(type, handler, options);
    return () => this.removeEventListener(type, handler, options);
  }
}

function attachInterfaceBehavior(options = {}) {
  const helios = new MockHelios({ width: options.width ?? 1440 });
  if (options.preferences) {
    helios.storage.preferences = {
      ...helios.storage.preferences,
      ...options.preferences,
      responsive: {
        ...helios.storage.preferences.responsive,
        ...(options.preferences?.responsive ?? {}),
      },
    };
  }
  helios.storage.restorableSession = options.restorableSession ?? null;
  const registry = new BehaviorRegistry().register('interface', InterfaceBehavior);
  const manager = new BehaviorManager(helios, registry);
  manager.setUI(helios.ui);
  const behavior = manager.use('interface', options.behaviorOptions ?? {});
  behavior.bindUI(helios.ui);
  return { helios, manager, behavior };
}

test('default behavior registry includes InterfaceBehavior', () => {
  const registry = createDefaultBehaviorRegistry();
  assert.equal(registry.has('interface'), true);
});

test('interface behavior attaches and exposes dock-side public accessors', async () => {
  const { helios, manager, behavior } = attachInterfaceBehavior();
  await behavior.ensurePersistenceReady();

  assert.ok(behavior instanceof InterfaceBehavior);
  assert.equal(manager.get('interface'), behavior);
  assert.equal(behavior.dockSide(), 'left');

  behavior.dockSide('right');

  assert.equal(behavior.dockSide(), 'right');
  assert.equal(helios.storage.calls.updatePreferences.at(-1).responsive.compactDockSide, 'right');
});

test('interface behavior can switch compact dock side back from right to left', async () => {
  const { helios, behavior } = attachInterfaceBehavior();
  await behavior.ensurePersistenceReady();

  behavior.dockSide('right');
  behavior.dockSide('left');

  assert.equal(behavior.dockSide(), 'left');
  assert.equal(helios.storage.calls.updatePreferences.at(-1).responsive.compactDockSide, 'left');
});

test('interface behavior transitions across desktop, compact, and fullscreen breakpoints', async () => {
  const { behavior } = attachInterfaceBehavior();
  await behavior.ensurePersistenceReady();

  behavior.setViewportWidth(1360);
  assert.equal(behavior.mode(), 'desktop');

  behavior.setViewportWidth(960);
  assert.equal(behavior.mode(), 'compact');

  behavior.setViewportWidth(640);
  assert.equal(behavior.mode(), 'fullscreen');
});

test('compact mode keeps side-docked controls policy on one preferred side', async () => {
  const { helios, behavior } = attachInterfaceBehavior({ width: 920 });
  await behavior.ensurePersistenceReady();
  behavior.setViewportWidth(920);
  behavior.dockSide('right');

  const lastApplied = helios.ui.applied.at(-1);
  assert.equal(lastApplied.mode, 'compact');
  assert.equal(lastApplied.dockSide, 'right');
  assert.equal(lastApplied.controlsOpen, false);
});

test('fullscreen controls mode supports an active focused control state', async () => {
  const { helios, behavior } = attachInterfaceBehavior({ width: 640 });
  await behavior.ensurePersistenceReady();
  behavior.setViewportWidth(640);
  behavior.openControlsSurface();
  behavior.activateControl('selection');

  const lastApplied = helios.ui.applied.at(-1);
  assert.equal(lastApplied.mode, 'fullscreen');
  assert.equal(lastApplied.controlsOpen, true);
  assert.equal(lastApplied.activePanelId, 'selection');
  assert.equal(lastApplied.focused, true);
});

test('compact mode ignores active-control focus requests', async () => {
  const { helios, behavior } = attachInterfaceBehavior({ width: 920 });
  await behavior.ensurePersistenceReady();
  behavior.setViewportWidth(920);
  behavior.activateControl('selection');

  const lastApplied = helios.ui.applied.at(-1);
  assert.equal(lastApplied.mode, 'compact');
  assert.equal(lastApplied.controlsOpen, false);
  assert.equal(lastApplied.activePanelId, null);
  assert.equal(lastApplied.focused, false);
});

test('returning to desktop clears fullscreen control focus and launcher state', async () => {
  const { helios, behavior } = attachInterfaceBehavior({ width: 640 });
  await behavior.ensurePersistenceReady();
  behavior.setViewportWidth(640);
  behavior.openControlsSurface();
  behavior.activateControl('selection');
  behavior.setViewportWidth(1440);

  const lastApplied = helios.ui.applied.at(-1);
  assert.equal(behavior.mode(), 'desktop');
  assert.equal(lastApplied.mode, 'desktop');
  assert.equal(lastApplied.controlsOpen, false);
  assert.equal(lastApplied.activePanelId, null);
  assert.equal(lastApplied.focused, false);
});

test('interface behavior restores persisted dock-side preferences', async () => {
  const { behavior } = attachInterfaceBehavior({
    preferences: {
      responsive: {
        compactDockSide: 'right',
      },
    },
  });
  await behavior.ensurePersistenceReady();

  assert.equal(behavior.dockSide(), 'right');
});

test('interface behavior surfaces unfinished-session resume prompts and can resume', async () => {
  const { helios, behavior } = attachInterfaceBehavior({
    restorableSession: {
      payload: {
        session: { id: 'session-42', updatedAt: 1234 },
        networkSource: { name: 'demo.xnet', format: 'xnet' },
      },
    },
  });
  await behavior.ensurePersistenceReady();

  assert.equal(behavior.resumePrompt().sessionId, 'session-42');
  assert.equal(helios.ui.applied.at(-1).resumePrompt.sessionId, 'session-42');

  const restored = await behavior.resumeSession({ markFinished: false });
  assert.deepEqual(restored, { restored: 'session-42' });
  assert.deepEqual(helios.storage.calls.resumeSession, [{
    id: 'session-42',
    options: { markFinished: false },
  }]);
  assert.equal(behavior.resumePrompt(), null);
});

test('interface behavior does not serialize resume prompts as durable UI state', async () => {
  const { behavior } = attachInterfaceBehavior({
    restorableSession: {
      payload: {
        session: { id: 'session-ephemeral', updatedAt: 1234 },
        networkSource: { name: 'ephemeral.xnet', format: 'xnet' },
      },
    },
  });
  await behavior.ensurePersistenceReady();

  assert.equal(behavior.resumePrompt().sessionId, 'session-ephemeral');
  assert.equal(behavior.serializeInterfaceState().resumePrompt, null);
  assert.equal(behavior.serializeInterfaceState({ includeResumePrompt: true }).resumePrompt.sessionId, 'session-ephemeral');
});

test('interface behavior ignores stale serialized resume prompts for explicit URL sessions', async () => {
  const { helios, behavior } = attachInterfaceBehavior();
  helios.storage.requestedSessionId = 'valid-session';
  helios.storage.explicitSessionInvalid = false;

  behavior.restoreInterfaceState({
    resumePrompt: {
      visible: true,
      sessionId: 'stale-session',
      status: 'prompt',
      updatedAt: 1234,
      networkSource: { name: 'old.xnet' },
    },
  });

  assert.equal(behavior.resumePrompt(), null);
  assert.equal(helios.ui.applied.at(-1).resumePrompt, null);
});

test('interface behavior does not ask for resume when an explicit session is valid', async () => {
  const { helios, behavior } = attachInterfaceBehavior({
    restorableSession: {
      payload: {
        session: { id: 'other-session', updatedAt: 1234 },
        networkSource: { name: 'other.xnet' },
      },
    },
  });
  helios.storage.requestedSessionId = 'valid-session';
  helios.storage.explicitSessionInvalid = false;

  await behavior.ensurePersistenceReady();

  assert.equal(behavior.resumePrompt(), null);
  assert.equal(helios.storage.calls.getResumePrompt, 0);
  assert.equal(helios.ui.applied.at(-1).resumePrompt, null);
});

test('interface behavior can start fresh from a pending unfinished session prompt', async () => {
  const { helios, behavior } = attachInterfaceBehavior({
    restorableSession: {
      payload: {
        session: { id: 'session-9', updatedAt: 9876 },
        networkSource: { name: 'stale.xnet', format: 'xnet' },
      },
    },
  });
  await behavior.ensurePersistenceReady();
  await behavior.startFresh();

  assert.deepEqual(helios.storage.calls.markSessionFinished, []);
  assert.equal(behavior.resumePrompt(), null);
});

test('interface behavior can explicitly mark a pending session finished when starting fresh', async () => {
  const { helios, behavior } = attachInterfaceBehavior({
    restorableSession: {
      payload: {
        session: { id: 'session-finish', updatedAt: 9876 },
        networkSource: { name: 'stale.xnet', format: 'xnet' },
      },
    },
  });
  await behavior.ensurePersistenceReady();
  await behavior.startFresh({ markFinished: true });

  assert.deepEqual(helios.storage.calls.markSessionFinished, ['session-finish']);
  assert.equal(behavior.resumePrompt(), null);
});

test('setViewportSize publishes the mode the interface reports for its size, until a report without one', () => {
  const { behavior } = attachInterfaceBehavior();

  // By the breakpoints 900 is compact; an interface that is too low for its desktop layout says fullscreen.
  behavior.setViewportSize(900, 480, { mode: 'fullscreen' });
  assert.equal(behavior.mode(), 'fullscreen');
  assert.equal(behavior.isFullscreen(), true);
  assert.equal(behavior.viewportWidth(), 900);
  assert.equal(behavior.viewportHeight(), 480);

  // The reported mode holds when the mode is computed again, and when interface state is restored.
  behavior.recomputeMode({ silent: true });
  assert.equal(behavior.mode(), 'fullscreen');
  behavior.restoreInterfaceState({ mode: 'desktop', dockSide: 'right' });
  assert.equal(behavior.mode(), 'fullscreen');

  // A wide and tall interface reports desktop; a narrow desktop, compact.
  behavior.setViewportSize(1300, 800, { mode: 'desktop' });
  assert.equal(behavior.mode(), 'desktop');
  behavior.setViewportSize(1100, 800, { mode: 'compact' });
  assert.equal(behavior.mode(), 'compact');

  // Without a mode the breakpoints decide, as for a width alone; an unknown mode is no mode.
  behavior.setViewportSize(640, 900);
  assert.equal(behavior.mode(), 'fullscreen');
  behavior.setViewportSize(1300, 300, { mode: 'phone' });
  assert.equal(behavior.mode(), 'desktop');
  behavior.setViewportSize(900, 480, { mode: 'fullscreen' });
  behavior.setViewportWidth(900);
  assert.equal(behavior.mode(), 'compact');
  assert.equal(behavior.viewportHeight(), null);
});

test('restoring serialized interface state respects persisted dock side and recomputed viewport mode', async () => {
  const { helios, behavior } = attachInterfaceBehavior({ width: 680 });
  await behavior.ensurePersistenceReady();
  behavior.restoreInterfaceState({
    dockSide: 'right',
    controlsOpen: true,
    activePanelId: 'layout',
    focused: true,
  });

  const lastApplied = helios.ui.applied.at(-1);
  assert.equal(lastApplied.dockSide, 'right');
  assert.equal(lastApplied.mode, 'fullscreen');
  assert.equal(lastApplied.controlsOpen, true);
  assert.equal(lastApplied.activePanelId, 'layout');
});

// Moved unchanged from tests/interfaceMobileUi.test.js (docs/ui/spec/14_compatibility.md, section 13, group C):
// the engine's render viewport, with the fake DOM those two cases use.
import { LayerManager } from '../src/layers/LayerManager.js';

class FakeClassList {
  constructor(element) {
    this.element = element;
    this._set = new Set();
  }

  add(...names) {
    for (const name of names) this._set.add(name);
    this.element.className = Array.from(this._set).join(' ');
  }

  remove(...names) {
    for (const name of names) this._set.delete(name);
    this.element.className = Array.from(this._set).join(' ');
  }

  contains(name) {
    return this._set.has(name);
  }
}

function parsePx(value, fallback = 0) {
  if (typeof value === 'string' && value.endsWith('px')) {
    const numeric = Number(value.slice(0, -2));
    if (Number.isFinite(numeric)) return numeric;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentElement = null;
    this.dataset = {};
    this.style = {};
    this.attributes = new Map();
    this.className = '';
    this.classList = new FakeClassList(this);
    this.eventListeners = new Map();
    this.hidden = false;
    this.textContent = '';
    this._rect = null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  appendChild(child) {
    if (child.parentElement) child.parentElement.removeChild(child);
    this.children.push(child);
    child.parentElement = this;
    return child;
  }

  insertBefore(child, before) {
    if (!before) return this.appendChild(child);
    if (child.parentElement) child.parentElement.removeChild(child);
    const index = this.children.indexOf(before);
    if (index === -1) return this.appendChild(child);
    this.children.splice(index, 0, child);
    child.parentElement = this;
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentElement = null;
    return child;
  }

  replaceChildren(...children) {
    for (const child of [...this.children]) this.removeChild(child);
    for (const child of children) this.appendChild(child);
  }

  remove() {
    this.parentElement?.removeChild(this);
  }

  addEventListener(type, handler) {
    const list = this.eventListeners.get(type) ?? [];
    list.push(handler);
    this.eventListeners.set(type, list);
  }

  removeEventListener(type, handler) {
    const list = this.eventListeners.get(type) ?? [];
    this.eventListeners.set(type, list.filter((entry) => entry !== handler));
  }

  dispatchEvent(event) {
    event.target = this;
    const list = this.eventListeners.get(event.type) ?? [];
    for (const handler of list) handler.call(this, event);
  }

  contains(node) {
    if (node === this) return true;
    return this.children.some((child) => child.contains(node));
  }

  get childElementCount() {
    return this.children.length;
  }

  getBoundingClientRect() {
    if (this._rect) {
      return {
        left: this._rect.left ?? 0,
        top: this._rect.top ?? 0,
        width: this._rect.width ?? 0,
        height: this._rect.height ?? 0,
        right: (this._rect.left ?? 0) + (this._rect.width ?? 0),
        bottom: (this._rect.top ?? 0) + (this._rect.height ?? 0),
      };
    }
    const parentRect = this.parentElement?.getBoundingClientRect?.() ?? {
      left: 0,
      top: 0,
      width: 0,
      height: 0,
    };
    const top = parsePx(this.style.top, 0);
    const right = parsePx(this.style.right, 0);
    const bottom = parsePx(this.style.bottom, 0);
    const left = parsePx(this.style.left, 0);
    const width = this.style.width != null && this.style.width !== ''
      ? parsePx(this.style.width, parentRect.width - left - right)
      : Math.max(0, parentRect.width - left - right);
    const height = this.style.height != null && this.style.height !== ''
      ? parsePx(this.style.height, parentRect.height - top - bottom)
      : Math.max(0, parentRect.height - top - bottom);
    return {
      left: parentRect.left + left,
      top: parentRect.top + top,
      width,
      height,
      right: parentRect.left + left + width,
      bottom: parentRect.top + top + height,
    };
  }
}

function createFakeDomEnvironment() {
  const window = {
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
  };

  const document = {
    defaultView: window,
    createElement(tagName) {
      return new FakeElement(tagName, document);
    },
    createElementNS(_ns, tagName) {
      return new FakeElement(tagName, document);
    },
    body: null,
    documentElement: null,
  };
  document.body = new FakeElement('body', document);
  document.documentElement = document.body;
  document.body._rect = { left: 0, top: 0, width: 1000, height: 640 };
  window.document = document;

  return { document, window };
}

test('one-sided compact mode shifts the effective render viewport to the remaining visible side', () => {
  const { document, window } = createFakeDomEnvironment();
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalResizeObserver = globalThis.ResizeObserver;
  globalThis.document = document;
  globalThis.window = window;
  globalThis.ResizeObserver = undefined;

  try {
    const host = document.createElement('div');
    host._rect = { left: 0, top: 0, width: 1000, height: 640 };
    document.body.appendChild(host);
    const layers = new LayerManager(host);

    layers.setViewportInsets({ left: 280, right: 0, top: 0, bottom: 0 });

    assert.equal(layers.viewport.style.left, '280px');
    assert.equal(layers.size.width, 720);
  } finally {
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    globalThis.ResizeObserver = originalResizeObserver;
  }
});

test('renderer viewport layers disable text selection without affecting external UI layers', () => {
  const { document, window } = createFakeDomEnvironment();
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalResizeObserver = globalThis.ResizeObserver;
  globalThis.document = document;
  globalThis.window = window;
  globalThis.ResizeObserver = undefined;

  try {
    const host = document.createElement('div');
    host._rect = { left: 0, top: 0, width: 1000, height: 640 };
    document.body.appendChild(host);
    const layers = new LayerManager(host);

    const uiLayer = document.createElement('div');
    layers.addLayer('ui', uiLayer);

    assert.equal(layers.viewport.style.userSelect, 'none');
    assert.equal(layers.viewport.style.webkitUserSelect, 'none');
    assert.equal(layers.canvas.style.userSelect, 'none');
    assert.equal(layers.svg.style.userSelect, 'none');
    assert.equal(layers.overlay.style.userSelect, 'none');
    assert.equal(uiLayer.style.userSelect ?? '', '');
  } finally {
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    globalThis.ResizeObserver = originalResizeObserver;
  }
});
