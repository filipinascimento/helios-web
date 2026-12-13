// The deprecated 0.12 surface of HeliosUI in a page: the panel factories, the
// panel object, the panel manager and the accessor bindings.
// docs/ui/spec/14_compatibility.md, sections 5 to 8 (compat-api-01 to -05,
// compat-layer-02 for these names). Run with HeliosUI.deprecations = 'warn'.
import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance on the engine fixture; the test makes the interface, as `window.__shell`.
async function engine(page, { width = 1300, height = 800 } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
}

const FACTORIES = [
  ['createDemoPanel', 'helios-ui-demo', 'scene', "ui.open('scene'), and ui.open('data') for the Data panel"],
  ['createMappersPanel', 'helios-ui-mappers', 'mapping', "ui.open('mapping')"],
  ['createLayoutPanel', 'helios-ui-layout', 'layout', "ui.open('layout')"],
  ['createLegendsPanel', 'helios-ui-legends', 'legends', "ui.open('legends')"],
  ['createCameraPanel', 'helios-ui-camera', 'camera', "ui.open('camera')"],
  ['createSelectionPanel', 'helios-ui-selection', 'inspect', "ui.open('inspect', { tab: 'select' })"],
  ['createInspectorPanel', 'helios-ui-inspector', 'inspect', "ui.open('inspect', { tab: 'inspect' })"],
  ['createFilterPanel', 'helios-ui-filter', 'filters', "ui.open('filters')"],
  ['createMetricsPanel', 'helios-ui-metrics', 'analyze', "ui.open('analyze')"],
  ['createDebugPanel', 'helios-ui-debug', 'workspace', "ui.open('workspace', { tab: 'debug' })"],
];

test.describe('the 0.12 panel factories and the panel object', () => {
  test('compat-api-01: each factory returns the panel object with its 0.12 id and parts; a second call returns the same object; each warns once and names its replacement', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async (factories) => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop' });
      window.__shell = ui;
      const out = {};
      for (const [method] of factories) {
        const panel = ui[method]();
        const again = ui[method]();
        out[method] = {
          id: panel.id,
          same: again === panel,
          element: panel.element.localName,
          newId: panel.element.panelId,
          dataId: panel.element.getAttribute('data-panel-id'),
          body: panel.body instanceof HTMLElement && panel.element.contains(panel.body),
          header: panel.header instanceof HTMLElement && panel.element.contains(panel.header),
          actions: panel.actionsEl instanceof HTMLElement && panel.header.contains(panel.actionsEl),
          found: ui.panel(panel.id) === panel.element,
        };
      }
      await ui.ready;
      for (const [method] of factories) out[method].title = ui[method]().title.length > 0;
      out.preset = ui.preset.id;
      out.rail = ui.navigationRail;
      return out;
    }, FACTORIES);
    expect(result.preset).toBe('panels');
    expect(result.rail).toBe(null);
    for (const [method, legacyId, key] of FACTORIES) {
      expect(result[method], method).toEqual({ id: legacyId, same: true, element: 'helios-panel', newId: key, dataId: legacyId, body: true, header: true, actions: true, title: true, found: true });
    }
    for (const [method, , , instead] of FACTORIES) {
      const notices = watch.warnings.filter((text) => text.startsWith(`[helios-web] ui.${method}() is deprecated`));
      expect(notices, method).toEqual([`[helios-web] ui.${method}() is deprecated and will be removed in 1.0. Use ${instead}. See https://heliosweb.io/docs/ui/migrating`]);
    }
    watch.assertClean();
  });

  test('compat-api-01 (where they open): the 0.12 docks, pinned, the Data panel with Export and Workspace collapsed beside it, Metrics and Debug collapsed', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'silent';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop' });
      window.__shell = ui;
      const scene = ui.createDemoPanel();
      ui.createLayoutPanel();
      ui.createCameraPanel();
      ui.createMetricsPanel();
      await ui.ready;
      const model = ui.arrangement;
      return {
        left: model.keys('left'),
        right: model.keys('right'),
        pinned: model.openKeys().every((key) => model.panel(key).pinned),
        collapsed: model.openKeys().filter((key) => model.panel(key).collapsed),
        data: [scene.dataPanel?.id, scene.dataPanel?.element.panelId, scene.dataPanel?.element.getAttribute('data-panel-id')],
      };
    });
    expect(result).toEqual({
      left: ['data', 'export', 'workspace', 'scene', 'analyze'],
      right: ['layout', 'camera'],
      pinned: true,
      collapsed: ['export', 'workspace', 'analyze'],
      data: ['helios-ui-data', 'data', 'helios-ui-data'],
    });
    watch.assertClean();
  });

  test('compat-api-01 (rule 1): the common options: id as an alias, title, dock, position, collapsed, width, onDestroy and onDockChange', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'silent';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop' });
      window.__shell = ui;
      const events = [];
      const layout = ui.createLayoutPanel({ id: 'lab-layout', title: 'Motion', dock: 'left', width: 360, onDockChange: (panel) => events.push(`dock:${panel.id}`), onDestroy: () => events.push('destroyed') });
      const camera = ui.createCameraPanel({ dock: 'free', position: { x: 200, y: 120 }, collapsed: true });
      await ui.ready;
      const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      await settle();
      const out = {
        layout: [layout.id, layout.element.getAttribute('data-panel-id'), layout.element.panelId, layout.title, ui.arrangement.dockOf('layout'), ui.arrangement.state.sideWidths.left],
        found: [ui.panel('lab-layout') === layout.element, ui.panel('helios-ui-layout') === layout.element],
        camera: [ui.arrangement.dockOf('camera'), ui.arrangement.panel('camera').x, ui.arrangement.panel('camera').y, camera.element.collapsed],
      };
      ui.arrangement.move('layout', 'right');
      out.events = [...events];
      layout.destroy();
      out.destroyed = [ui.isOpen('layout'), layout.destroyed, events.at(-1), ui.panels.has('layout')];
      // Called again after destroy(), the factory makes a new object.
      out.again = ui.createLayoutPanel() !== layout;
      return out;
    });
    expect(result).toEqual({
      layout: ['lab-layout', 'lab-layout', 'layout', 'Motion', 'left', 360],
      found: [true, true],
      camera: ['float', 200, 120, true],
      events: ['dock:lab-layout'],
      destroyed: [false, true, 'destroyed', true],
      again: true,
    });
    watch.assertClean();
  });

  test('compat-api-02: createSelectionPanel then createInspectorPanel give one panel, two objects, and the panel manager finds it under both ids', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'silent';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop' });
      window.__shell = ui;
      const selection = ui.createSelectionPanel();
      const tabAfterSelection = ui.arrangement.panel('inspect').tab;
      const inspector = ui.createInspectorPanel();
      await ui.ready;
      const manager = ui.panelManager;
      return {
        objects: selection !== inspector,
        onePanel: selection.element === inspector.element,
        open: ui.arrangement.openKeys().filter((key) => key === 'inspect').length,
        ids: [selection.id, inspector.id],
        tabs: [tabAfterSelection, ui.arrangement.panel('inspect').tab],
        manager: [manager.getPanel('helios-ui-selection') === selection, manager.getPanel('helios-ui-inspector') === inspector],
        panel: [ui.panel('helios-ui-selection') === selection.element, ui.panel('helios-ui-inspector') === selection.element],
        all: manager.getPanels().length,
      };
    });
    expect(result).toEqual({ objects: true, onePanel: true, open: 1, ids: ['helios-ui-selection', 'helios-ui-inspector'], tabs: ['select', 'inspect'], manager: [true, true], panel: [true, true], all: 2 });
    watch.assertClean();
  });

  test('compat-api-03: createDemoPanel({ showNetworkFileActions: false }) shows no control that opens or saves a file', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'silent';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop' });
      window.__shell = ui;
      const before = ui.capabilities.has('files');
      ui.createDemoPanel({ showNetworkFileActions: false, showPersistenceSync: false, showSessionTab: false });
      await ui.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const tabs = (key) => [...(ui.panel(key)?.querySelectorAll('[role="tab"]') ?? [])].map((tab) => tab.textContent.trim());
      return {
        before,
        files: ui.capabilities.has('files'),
        sync: ui.capabilities.has('sync'),
        sessions: ui.capabilities.has('sessions'),
        commands: ['network.open', 'network.save', 'workspace.import'].map((id) => (ui.commands.has?.(id) ? ui.commands.enabled(id) : false)),
        workspaceTabs: tabs('workspace'),
        exportTabs: tabs('export'),
        fileInputs: ui.element.querySelectorAll('input[type="file"]').length,
      };
    });
    expect(result.before).toBe(true);
    expect(result).toMatchObject({ files: false, sync: false, sessions: false, commands: [false, false, false], fileInputs: 0 });
    expect(result.workspaceTabs).not.toContain('Import');
    expect(result.exportTabs).not.toContain('Network');
    expect(result.exportTabs).not.toContain('Workspace');
    watch.assertClean();
  });

  test('compat-api-04: createPanel with a corner dock shows the content in the right dock; setCollapsed and destroy work (also checked in ui-workspace-panels.spec.js)', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop' });
      window.__shell = ui;
      const content = document.createElement('p');
      content.textContent = 'Thirty-six nodes';
      let destroyed = 0;
      const panel = ui.createPanel({ id: 'lab-overview', title: 'Overview', content, dock: 'top-right', onDestroy: () => { destroyed += 1; } });
      await ui.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const out = {
        dock: ui.arrangement.dockOf('lab-overview'),
        inRightDock: ui.element.frame.docks.right.contains(panel.element),
        shown: content.isConnected && content.getClientRects().length > 0,
        dataId: panel.element.getAttribute('data-panel-id'),
        manager: ui.panelManager.getPanel('lab-overview') === panel,
      };
      panel.setCollapsed(true);
      out.collapsed = [panel.element.collapsed, panel.collapsed()];
      panel.destroy();
      out.destroyed = [destroyed, panel.element.isConnected, ui.panels.has('lab-overview')];
      return out;
    });
    expect(result).toEqual({ dock: 'right', inRightDock: true, shown: true, dataId: 'lab-overview', manager: true, collapsed: [true, true], destroyed: [1, false, false] });
    watch.assertClean();
  });
});

test.describe('the panel manager and the state of the interface', () => {
  test('docks-compat-03: panelManager.getDockInsets() equals ui.insets, and onDockMetricsChange follows it', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels' });
      window.__shell = ui;
      await ui.ready;
      const seen = [];
      const stop = ui.panelManager.onDockMetricsChange((insets) => seen.push(insets.right));
      ui.createLayoutPanel();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const out = { equal: JSON.stringify(ui.panelManager.getDockInsets()) === JSON.stringify(ui.insets), right: ui.insets.right, seen: [...seen] };
      stop();
      ui.panelManager.setResponsivePresentation({ mode: 'fullscreen' });
      out.layout = ui.element.layout.mode;
      return out;
    });
    expect(result.equal).toBe(true);
    expect(result.right).toBeGreaterThan(200);
    expect(result.seen.length).toBeGreaterThan(1);
    expect(result.seen.at(-1)).toBe(result.right);
    expect(result.layout).toBe('desktop');
    expect(watch.warnings.filter((text) => text.startsWith('[helios-web] ui.panelManager is deprecated'))).toHaveLength(1);
    expect(watch.warnings.filter((text) => text.includes('ui.panelManager.setResponsivePresentation() is deprecated and will be removed in 1.0. It does nothing in this version.'))).toHaveLength(1);
    watch.assertClean();
  });

  test('serializeState writes the new shape and the 0.12 part under the 0.12 ids; restoreState reads both shapes', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'silent';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop' });
      window.__shell = ui;
      ui.createLayoutPanel();
      ui.createCameraPanel({ dock: 'free', position: { x: 300, y: 80 } });
      await ui.ready;
      const saved = JSON.parse(JSON.stringify(ui.serializeState()));
      const out = {
        keys: Object.keys(saved).sort(),
        theme: saved.theme === ui.theme,
        version: saved.arrangement.version,
        legacy: Object.keys(saved.panels),
        dockOrder: saved.dockOrder,
        camera: saved.panels['helios-ui-camera'],
      };
      // The 0.12 shape: the camera in the left dock, the layout floating.
      ui.restoreState({ panels: { 'helios-ui-camera': { dock: 'top-left', collapsed: true }, 'helios-ui-layout': { dock: 'free', position: { x: 40, y: 50 } } }, dockOrder: { left: ['helios-ui-camera'] } });
      out.after012 = [ui.arrangement.dockOf('camera'), ui.arrangement.panel('camera').collapsed, ui.arrangement.dockOf('layout'), ui.arrangement.panel('layout').x];
      ui.restoreState(saved);
      out.afterNew = [ui.arrangement.dockOf('camera'), ui.arrangement.dockOf('layout')];
      return out;
    });
    expect(result).toEqual({
      keys: ['arrangement', 'dockOrder', 'interface', 'panels', 'theme'],
      theme: true,
      version: 2,
      legacy: ['helios-ui-layout', 'helios-ui-camera'],
      dockOrder: { left: [], right: ['helios-ui-layout'] },
      camera: { id: 'helios-ui-camera', dock: 'free', position: { x: 300, y: 80 }, lastFreePosition: { x: 300, y: 80 }, width: 322, collapsed: false },
      after012: ['left', true, 'float', 40],
      afterNew: ['float', 'right'],
    });
    watch.assertClean();
  });
});

test.describe('accessor bindings', () => {
  test('compat-api-05: bindHeliosAccessor("nodeSizeScale") writes the engine and the Node scale row, and hears helios.nodeSizeScale(3)', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels' });
      window.__shell = ui;
      await ui.ready;
      ui.open('mapping', { tab: 'nodes', pin: true });
      const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      await settle();
      const attribute = ui.bindHeliosAccessor('nodeSizeScale');
      const heard = [];
      attribute.subscribe((value) => heard.push(value), { immediate: false });
      attribute.write(2);
      await settle();
      // The Node scale row: the setting of the key, and the control it drew.
      const row = [...ui.panel('mapping').querySelectorAll('*')].find((element) => element.key === 'behaviors.appearance.nodeSizeScale' && 'controlElement' in element);
      const rowValue = () => row?.controlElement?.value ?? null;
      const out = { engine: helios.nodeSizeScale(), setting: ui.settings.get('behaviors.appearance.nodeSizeScale'), row: rowValue(), value: attribute.value(), storageKey: attribute.meta.storageKey ?? null };
      helios.nodeSizeScale(3);
      await settle();
      out.heard = [...heard];
      out.after = [attribute.value(), ui.settings.get('behaviors.appearance.nodeSizeScale'), rowValue()];
      return out;
    });
    expect(result.engine).toBe(2);
    expect(result.setting).toBe(2);
    expect(result.value).toBe(2);
    expect(result.row).toBe(2);
    expect(result.heard).toEqual([2, 3]);
    expect(result.after).toEqual([3, 3, 3]);
    expect(watch.warnings.filter((text) => text.startsWith('[helios-web] ui.bindHeliosAccessor() is deprecated'))).toHaveLength(1);
    watch.assertClean();
  });
});

test.describe('notices of the deprecated names', () => {
  test('compat-layer-02 (factories, members, names): warn once with the replacement; silent says nothing; throw throws and does nothing', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'silent';
      const quiet = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels' });
      quiet.createLayoutPanel();
      quiet.open('mappers');
      void quiet.panelManager;
      await quiet.ready;
      quiet.destroy();
      lib.HeliosUI.deprecations = 'throw';
      const strict = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels' });
      window.__shell = strict;
      await strict.ready;
      const fails = (run) => { try { run(); return ''; } catch (error) { return error.message; } };
      const out = {
        factory: fails(() => strict.createCameraPanel()),
        opened: strict.isOpen('camera'),
        name: fails(() => strict.open('metrics')),
        analyze: strict.isOpen('analyze'),
        member: fails(() => strict.styles),
        current: fails(() => strict.open('layout')),
      };
      lib.HeliosUI.deprecations = 'warn';
      return out;
    });
    expect(result).toEqual({
      factory: "[helios-web] ui.createCameraPanel() is deprecated and will be removed in 1.0. Use ui.open('camera'). See https://heliosweb.io/docs/ui/migrating",
      opened: false,
      name: '[helios-web] The panel name "metrics" (in ui.open()) is deprecated and will be removed in 1.0. Use ui.open(\'analyze\'). See https://heliosweb.io/docs/ui/migrating',
      analyze: false,
      member: '[helios-web] ui.styles is deprecated and will be removed in 1.0. See https://heliosweb.io/docs/ui/migrating',
      current: '',
    });
    expect(watch.warnings.filter((text) => text.startsWith('[helios-web]'))).toEqual([]);
    watch.assertClean();
  });
});

test.describe('the other members and options of 0.12', () => {
  test('createTabbedPanel shows a TabbedPanel in a panel of the host, and ends the choice of the preset; the view options of createMappersPanel and createInspectorPanel reach their views', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop' });
      window.__shell = ui;
      const one = document.createElement('p');
      one.textContent = 'First';
      const two = document.createElement('p');
      two.textContent = 'Second';
      const changes = [];
      let ended = 0;
      const panel = ui.createTabbedPanel({ id: 'lab-tabs', title: 'Lab', dock: 'top-right', tabs: [{ id: 'one', title: 'One', content: one }, { id: 'two', title: 'Two', content: two }], onActiveChanged: (id) => changes.push(id), onDestroy: () => { ended += 1; } });
      const mapping = ui.createMappersPanel({ defaultNodeChannel: 'size' });
      const inspector = ui.createInspectorPanel({ editable: true });
      await ui.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const out = {
        preset: ui.preset.id,
        dock: ui.arrangement.dockOf('lab-tabs'),
        tabs: panel.tabs instanceof Object && panel.body.contains(panel.tabs.element),
        shown: one.isConnected,
        params: [mapping.element.params?.defaultNodeChannel, inspector.element.params?.editable],
      };
      panel.destroy();
      out.ended = [ended, ui.panels.has('lab-tabs')];
      return out;
    });
    expect(result).toEqual({ preset: 'panels', dock: 'right', tabs: true, shown: true, params: ['size', true], ended: [1, false] });
    expect(watch.warnings.filter((text) => text.startsWith('[helios-web] ui.createTabbedPanel() is deprecated'))).toHaveLength(1);
    watch.assertClean();
  });

  test('the options styles, marks and persistenceIndicators are reflected; marks: false gives no state indicator; a deprecated token set on the page is named once', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      document.documentElement.style.setProperty('--helios-ui-text', '#ffffff');
      const plain = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels' });
      await plain.ready;
      const out = { plain: [plain.styles, plain.persistenceIndicators, plain.createStateIndicator('appearance.background')?.localName ?? null] };
      plain.destroy();
      const bare = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels', styles: false, marks: false });
      window.__shell = bare;
      await bare.ready;
      out.bare = [bare.styles, bare.persistenceIndicators, bare.createStateIndicator('appearance.background'), bare.element.marks];
      document.documentElement.style.removeProperty('--helios-ui-text');
      return out;
    });
    expect(result).toEqual({ plain: ['default', true, 'helios-setting-mark'], bare: [false, false, null, false] });
    expect(watch.warnings.filter((text) => text.includes('styles: false of HeliosUI is ignored'))).toHaveLength(1);
    expect(watch.warnings.filter((text) => text.startsWith('[helios-web] The token --helios-ui-text is deprecated'))).toEqual([
      '[helios-web] The token --helios-ui-text is deprecated and will be removed in 1.0. Use --helios-ui-fg. See https://heliosweb.io/docs/ui/migrating',
    ]);
    watch.assertClean();
  });

  test('the interface behavior: bound to the interface, the width it reads is the interface\'s, and with breakpoints its mode sets the layout mode', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page, { width: 1000, height: 700 });
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      const ui = new lib.HeliosUI({ helios, preset: 'panels', interface: { compactBreakpoint: 1100, fullscreenBreakpoint: 1050 } });
      window.__shell = ui;
      await ui.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const behavior = ui.interfaceBehavior;
      const out = {
        bound: helios.behaviors.ui === ui && behavior === helios.behaviors.get('interface'),
        width: ui.getViewportWidth(),
        mode: behavior.mode(),
        layout: [ui.element.layoutMode, ui.element.getAttribute('data-layout'), ui.element.getAttribute('data-interface-mode')],
        saved: ui.serializeState().interface.mode,
      };
      behavior.update({ fullscreenBreakpoint: 600 });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      out.after = [behavior.mode(), ui.element.layoutMode, ui.element.getAttribute('data-layout')];
      ui.destroy();
      out.released = helios.behaviors.ui;
      return out;
    });
    expect(result).toEqual({
      bound: true,
      width: 1000,
      mode: 'fullscreen',
      layout: ['phone', 'phone', 'fullscreen'],
      saved: 'fullscreen',
      after: ['compact', 'desktop', 'desktop'],
      released: null,
    });
    watch.assertClean();
  });
});
