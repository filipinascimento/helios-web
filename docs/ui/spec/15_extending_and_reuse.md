# Reusing and extending the Helios UI

This file is the standard for building on the library: how a host reuses components outside the workspace, places panels in its own layout, varies a built-in component, and creates new controls, panels, tools and themes. Each recipe is complete code that must run, and each is kept as an executable example that a test loads.

Read [00_conventions.md](00_conventions.md) and [01_architecture.md](01_architecture.md) first.

## Contents

1. [What a host can rely on](#1-what-a-host-can-rely-on)
2. [Three ways to use the library](#2-three-ways-to-use-the-library)
3. [Recipe: a control on any page](#3-recipe-a-control-on-any-page)
4. [Recipe: panels in your own layout](#4-recipe-panels-in-your-own-layout)
5. [Recipe: a new control](#5-recipe-a-new-control)
6. [Recipe: a new panel](#6-recipe-a-new-panel)
7. [Recipe: add to a built-in panel](#7-recipe-add-to-a-built-in-panel)
8. [Recipe: a variation of a built-in component](#8-recipe-a-variation-of-a-built-in-component)
9. [Recipe: a variation of a built-in panel](#9-recipe-a-variation-of-a-built-in-panel)
10. [Recipe: a tool, a command, an analysis method](#10-recipe-a-tool-a-command-an-analysis-method)
11. [Recipe: a theme](#11-recipe-a-theme)
12. [Recipe: a plugin](#12-recipe-a-plugin)
13. [The standard for a new component](#13-the-standard-for-a-new-component)
14. [Checks](#14-checks)

---

## 1. What a host can rely on

The library has a public surface and a private one. The public surface keeps working across minor versions. A change to it is listed in `CHANGES.md` and goes through a deprecation period.

| Public | Private |
| --- | --- |
| Every class exported from `helios-web/ui` | Files not exported from `src/ui/index.js` |
| Documented properties, attributes, methods and events | Fields that start with `#` |
| Override points listed under "Extending" in a component's specification | Any other method of a component |
| Host and part class names (`.helios-panel`, `.helios-panel__header`) | The DOM inside a component beyond its documented parts |
| State attributes (`data-state`, `data-dock`, `data-layout`, ARIA attributes) | Internal attributes that start with `data-h-` |
| Tokens that start with `--helios-ui-` | Computed values and intermediate variables |
| Registry entry shapes (`PanelSpec`, `ToolSpec` and the others in [architecture section 8](01_architecture.md#8-registries)) | The registry's storage |
| Context keys ([architecture section 6.2](01_architecture.md#62-context-keys)) | The context event's internals |
| String keys and icon names | |

Every class the library uses to build its own interface is exported. A host therefore builds with the same parts the workspace is made of, and nothing in the workspace depends on a private helper.

---

## 2. Three ways to use the library

| Level | What the host writes | What it gets |
| --- | --- | --- |
| **Workspace** | `new HeliosUI({ helios })` or `Helios({ ui: true })` | The whole interface over the canvas: rail, docks, windows, toolbar, panels |
| **Parts in the host's layout** | `new HeliosUI({ helios, preset: 'none' })`, then `ui.mount(...)` | Built-in panels and the toolbar placed in the host's own elements, bound to Helios, with their state saved |
| **Components** | `<helios-scope>` with any components inside, or components with no scope | Single controls, panels, tables and editors, bound to Helios or standing alone |

The three levels use the same classes. A project can start at the third level and move up, or mix them: a workspace over the canvas and one extra panel in a page sidebar.

---

## 3. Recipe: a control on any page

**Goal:** a slider and a switch in the host's own markup that drive the graph, show the changed mark, and are saved with the session.

```html
<div class="my-sidebar">
  <helios-scope id="scope">
    <helios-setting key="behaviors.appearance.nodeSizeScale" min="0.25" max="3" step="0.01"></helios-setting>
    <helios-setting key="behaviors.labels.fontSizeScale"></helios-setting>
    <helios-setting key="behaviors.appearance.shadedEnabled"></helios-setting>
  </helios-scope>
</div>
<div id="graph"></div>

<script type="module">
  import { Helios } from 'helios-web';
  import { defineHeliosUI } from 'helios-web/ui';

  defineHeliosUI();
  const helios = new Helios(network, { container: '#graph', ui: false });
  await helios.ready;
  document.querySelector('#scope').helios = helios;
</script>
```

What happens:

1. `<helios-scope>` adapts `helios.states` into a settings store and provides it to its subtree ([architecture 6.3](01_architecture.md#63-helios-scope)).
2. Each `<helios-setting>` reads its state entry. `behaviors.labels.fontSizeScale` already carries a label, a range of 0.25 to 8 and a step of 0.05, so the element needs no attributes. `behaviors.appearance.nodeSizeScale` has no range in its entry today, so the example gives one. After core change C5 the entry carries it.
3. A change writes the key with `source: 'ui'`. The engine applies it through the entry's binding.
4. The key has `scope: 'workspace'` and `persist: true`, so `helios.storage` saves it with the session. No code in the host does the saving.
5. A change made elsewhere (another control, `helios.states.set(...)`, a restored session) updates the control.

The same control with no Helios:

```html
<helios-value-control id="opacity" label="Opacity" min="0" max="1" step="0.01" value="0.8"></helios-value-control>
<script type="module">
  import { defineHeliosUI } from 'helios-web/ui';
  defineHeliosUI();
  document.querySelector('#opacity').addEventListener('change', (event) => {
    myChart.setOpacity(event.detail.value);
  });
</script>
```

And with a store of the host's own, which gives marks and reset without Helios:

```js
import { MemorySettings } from 'helios-web/ui';

const settings = new MemorySettings({
  'chart.opacity': { type: 'number', default: 0.8, ui: { label: 'Opacity', controller: 'slider', min: 0, max: 1, step: 0.01 } },
  'chart.grid':    { type: 'boolean', default: true, ui: { label: 'Grid', controller: 'toggle' } },
});
settings.subscribe('chart', ({ key, value }) => myChart.set(key, value));
document.querySelector('helios-scope').settings = settings;
```

---

## 4. Recipe: panels in your own layout

**Goal:** the built-in Scene and Layout panels in a sidebar beside the graph, and the canvas tools in the page's own header. No interface is drawn over the canvas. Tabs, collapsed panels and every setting survive a reload.

```html
<header class="my-header"><div id="tools"></div></header>
<main class="my-layout">
  <aside id="sidebar"></aside>
  <div id="graph"></div>
</main>

<script type="module">
  import { Helios } from 'helios-web';
  import { HeliosUI } from 'helios-web/ui';

  const helios = new Helios(network, { container: '#graph', ui: false });
  await helios.ready;

  const ui = new HeliosUI({ helios, preset: 'none', theme: 'light' });
  const sidebar = document.querySelector('#sidebar');
  ui.mount('scene', sidebar);
  ui.mount('layout', sidebar, { collapsed: true });
  ui.mountTools(document.querySelector('#tools'), { orientation: 'horizontal', groups: ['view'] });
</script>
```

### 4.1 The API

**New.** These members exist on `HeliosUI` for every preset.

| Member | Returns | Description |
| --- | --- | --- |
| `ui.mount(panelId, target, options?)` | the `HeliosPanel` element | Creates the panel for a registered id and appends it to `target`. The panel flows in the host's layout: it is not docked, floating or draggable. |
| `ui.unmount(panelId)` | | Removes a mounted panel. |
| `ui.mountTools(target, options?)` | the `HeliosToolbar` element | Creates a toolbar from the tools registry in `target`. |
| `ui.scope(target)` | the `HeliosScope` element | Wraps `target`'s content in a scope bound to this interface, for hand-written markup. |

`options` of `ui.mount`:

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `tab` | string | the panel's saved tab, else its first | The tab to show |
| `section` | string | none | Mount one section of the panel as its own panel, for example `'legends'` of `mapping` |
| `collapsible` | boolean | `true` | Whether the header collapses the panel |
| `collapsed` | boolean | the saved state, else `false` | Initial collapsed state |
| `heading` | string | the panel's name | Header text |
| `header` | boolean | `true` | `false` mounts the body only, for a host that draws its own header and tabs |
| `width` | number or string | `'100%'` | Width of the panel. The host's layout decides by default. |
| `material` | `'glass'`, `'solid'` | `'solid'` | A panel outside the canvas has nothing behind it to blur |

`options` of `ui.mountTools`: `orientation` (`'horizontal'` or `'vertical'`), `groups` (which tool groups, default all), `label`.

The same thing in markup, for a host that prefers elements:

```html
<helios-scope id="scope">
  <helios-panel view="scene"></helios-panel>
  <helios-panel view="mapping" section="legends" heading="Legend settings"></helios-panel>
  <helios-toolbar tools="view"></helios-toolbar>
</helios-scope>
<script type="module">
  import { defineHeliosUI, registerBuiltinViews } from 'helios-web/ui';
  defineHeliosUI();
  registerBuiltinViews();
  document.querySelector('#scope').helios = helios;
</script>
```

`registerBuiltinViews()` adds the eight built-in views to the default registry. `new HeliosUI(...)` calls it. A host that uses only controls never calls it and its bundle leaves the views out.

### 4.2 Rules

1. **Binding is identical.** A mounted panel gets the same `settings`, `helios`, `registry`, `theme` and `strings` contexts as a panel in the workspace. Its controls read and write the same state keys.
2. **Saved state.** A mounted panel has the place `external` in the arrangement model ([07_docks_and_arrangement.md](07_docks_and_arrangement.md)). The model stores its active tab and its collapsed state at `ui.arrangement`, and stores no position or size, because the host owns those. Sessions and portable files carry `ui.arrangement` like any other state key.
3. **Storage off.** With `session: false` on the Helios instance nothing is saved. Binding and marks still work.
4. **Several places, one instance.** Any number of scopes and mounted panels can bind to one Helios instance. They stay in step because each reads the same state manager.
5. **One panel, one place.** Mounting an id that is already mounted or open in the workspace moves it. To show the same view twice, mount it under a second id: `ui.panels.register({ ...ui.panels.get('scene'), id: 'scene-compact' })`.
6. **Overlays.** A menu, tooltip or dialog opened from a mounted panel appears in the overlay layer of the nearest scope, so it has the scope's theme ([architecture section 9](01_architecture.md#9-overlay-layer)).
7. **Canvas insets.** Panels outside the canvas report no insets. Fit and legends use the whole canvas.
8. **Capabilities.** A panel whose `requires` is not met cannot be mounted. `ui.mount` throws an error that names the missing capability.
9. **Layout mode.** A mounted panel has no workspace around it, so it never switches to the phone sheet. It uses touch sizes when the pointer is coarse. Its tabs still adapt to its width.
10. **Mixing.** `preset: 'studio'` and `ui.mount` can be used together: the workspace over the canvas and one more panel in a page sidebar.

### 4.3 What the current library offers and how it maps

**Current.** `new HeliosUI({ helios, container })` places the whole interface, with its docks, inside a host element ([UI.md 154-159](https://github.com/filipinascimento/helios-web/blob/489f14a/docs/UI.md#L154-L159)), and `<helios-panel>` can be used alone ([UI.md 220-262](https://github.com/filipinascimento/helios-web/blob/489f14a/docs/UI.md#L220-L262)). Both keep working:

| 0.12 | New |
| --- | --- |
| `new HeliosUI({ helios, container })` then `createLayoutPanel()` | unchanged through the deprecated layer; the new form is `ui.mount('layout', container)` |
| `<helios-panel heading="...">` with content appended to `bodyEl` | unchanged; `bodyEl` stays as an alias of the body region |
| `ui.bindHeliosAccessor('nodeSizeScale', { ... })` then a row factory | `<helios-setting key="behaviors.appearance.nodeSizeScale">` |

---

## 5. Recipe: a new control

**Goal:** a star rating control that works alone, binds to a state key, and can be chosen by the settings view for any key that asks for it.

Two files, as for every component.

```js
// lab/LabRating.styles.js
import { css } from 'helios-web/ui';

export const ratingStyles = css`
  .lab-rating { display: inline-flex; gap: var(--helios-ui-gap); color: var(--helios-ui-muted); }
  .lab-rating__star { cursor: pointer; inline-size: var(--helios-ui-control-height); block-size: var(--helios-ui-control-height); }
  .lab-rating__star:where([aria-checked="true"]) { color: var(--helios-ui-accent); }
  .lab-rating:where([aria-disabled="true"]) { opacity: var(--helios-ui-disabled-opacity); }
  .lab-rating__star:focus-visible { outline: 2px solid var(--helios-ui-focus-ring); }
`;
```

```js
// lab/LabRating.js
import { HeliosControl, rovingFocus } from 'helios-web/ui';
import { ratingStyles } from './LabRating.styles.js';

/**
 * A rating from 0 to `max`.
 * @public
 */
export class LabRating extends HeliosControl {
  static tag = 'lab-rating';
  static styles = [ratingStyles];
  static properties = {
    value: { type: Number, default: 0 },
    max: { type: Number, default: 5 },
  };

  #stars = [];

  render() {
    this.setAttribute('role', 'radiogroup');
  }

  connected() {
    rovingFocus(this, { selector: '.lab-rating__star', orientation: 'horizontal' });
    this.listen(this, 'click', (event) => {
      const star = event.target.closest('.lab-rating__star');
      if (star && !this.disabled) this.commit(Number(star.dataset.value));
    });
  }

  update(changed) {
    super.update(changed);                       // label, disabled, status, busy
    if (changed.has('max')) {
      this.#stars = Array.from({ length: this.max }, (_, index) => this.el('span', {
        class: 'lab-rating__star', role: 'radio', 'data-value': index + 1,
        'aria-label': this.t('rating.value', { value: index + 1 }), textContent: '★',
      }));
      this.replaceChildren(...this.#stars);
    }
    this.#stars.forEach((star, index) => star.setAttribute('aria-checked', String(index < this.value)));
  }
}
```

Use it:

```js
import { defineHeliosUI } from 'helios-web/ui';
import { LabRating } from './lab/LabRating.js';

defineHeliosUI();
LabRating.define();                                // registers <lab-rating>
ui.strings.set({ 'rating.value': '{value} stars' });
ui.controls.set('rating', LabRating);              // a state entry with ui.controller 'rating' now gets this control
```

What the base class gave the control without any code: binding to a `key`, the `status` attribute for the mark, `reset()`, `disabled` and `busy` handling, the `input` and `change` events, style adoption, cleanup of listeners, and the label as accessible name.

The contract a control must meet (the checks every control passes, from [03_controls.md](03_controls.md)):

| # | Requirement |
| --- | --- |
| 1 | `value` reflects the current value at all times, including during a drag |
| 2 | A user action calls `this.commit(value)` and nothing else writes the store |
| 3 | Setting `value` from code does not dispatch `input` or `change` |
| 4 | `disabled` and `busy` block input |
| 5 | The control has a role and an accessible name |
| 6 | It works with the keyboard alone |
| 7 | Its styles use tokens only and select by class only |

---

## 6. Recipe: a new panel

### 6.1 With a render function

**Goal:** a panel that shows the size of the network and updates when it changes. This is the first example of the mockup's [extensions.md](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/extensions.md#L7-L29). It must run in the library with only the import line changed.

```js
import { registerPanel } from 'helios-web/ui';        // the mockup imports './panel-registry.js'

registerPanel({
  id: 'network-counts',
  name: 'Network counts',
  shortName: 'Counts',
  group: 'Data',
  render({ body, helios, signal }) {
    const counts = document.createElement('output');
    const network = helios.network;
    const update = () => {
      counts.textContent = network.nodeCount + ' nodes · ' + network.edgeCount + ' edges';
    };
    update();
    body.append(counts);
    network.on('topology:changed', update, { signal });
  },
});
```

- `registerPanel(spec)` registers in the default registry, which every workspace inherits. `ui.panels.register(spec)` registers for one workspace only. Both return a function that removes the panel.
- The panel appears in the navigation under its group. It gets a header, a pin, a placement menu and one view, as the mockup's guide says. Set `tabs` to an object of named views for several; the active one arrives as `tab`.
- `render` runs each time the panel shows a tab. `body` is empty when it runs.
- `signal` aborts when the tab changes or the panel closes. Pass it to every listener.
- The context also carries `ui`, the settings builder ([04_settings.md](04_settings.md#9-settingsbuilder)), for a panel that wants rows, groups and bound controls:

```js
render({ body, ui }) {
  body.append(ui.group('Highlight',
    ui.row('Minimum degree', ui.number('lab.highlight.threshold', 3, { min: 0, max: 50, step: 1 })),
    ui.row('Highlight hubs', ui.toggle('lab.highlight.enabled', false))));
}
```

A key the builder has not seen before is registered for the panel, with the given initial value as its default, so it is saved with the session and has a mark ([04_settings.md](04_settings.md#93-keys)).

### 6.2 With its own settings

**Goal:** a panel with a setting of its own that is saved with the session and has a mark and a reset.

A panel's settings are state entries. The panel registers them once, then binds controls to their keys.

```js
const applyThreshold = (value) => highlightNodesAbove(helios, value);

const unregister = helios.states.register(null, 'lab.highlight', {
  threshold: {
    type: 'number', default: 3, scope: 'workspace', persist: true,
    description: 'Nodes with at least this many connections are highlighted.',
    ui: { label: 'Minimum degree', controller: 'slider', min: 0, max: 50, step: 1 },
    setter: applyThreshold,
  },
  enabled: {
    type: 'boolean', default: false, scope: 'workspace',
    ui: { label: 'Highlight hubs', controller: 'toggle' },
    setter: (on) => (on ? applyThreshold(helios.states.get('lab.highlight.threshold')) : clearHighlight(helios)),
  },
});

ui.panels.register({
  id: 'lab.hubs',
  name: 'Hubs',
  group: 'View',
  keys: ['lab.highlight'],
  schema: [
    { title: 'Highlight', items: ['lab.highlight.enabled', { key: 'lab.highlight.threshold', when: 'lab.highlight.enabled' }] },
  ],
});
```

- `helios.states.register(owner, prefix, entries)` is the library's existing call ([HeliosStateManager.js 256-337](https://github.com/filipinascimento/helios-web/blob/489f14a/src/state/HeliosStateManager.js#L256-L337)). It returns a function that unregisters the entries.
- A state entry describes a value and its binding. It must not say where the control goes; the state manager rejects an entry that does. Placement belongs to the panel's schema.
- `schema` is a third way to give a panel content, beside `render` and `view`: sections of state keys, drawn by `HeliosSettingsView`. `when` hides an item until another key is truthy.

### 6.3 As a view class

**Goal:** a panel with tabs, written as a class so that others can vary it.

```js
import { HeliosView } from 'helios-web/ui';

export class HubsView extends HeliosView {
  static tag = 'lab-hubs-view';
  static id = 'lab.hubs';
  static title = 'Hubs';
  static group = 'View';
  static icon = 'analyze';
  static tabs = { settings: 'Settings', list: 'List' };
  static keys = ['lab.highlight'];

  renderSettingsTab(ui) {
    return [this.renderHighlightGroup(ui)];
  }

  renderHighlightGroup(ui) {
    return ui.group('Highlight',
      ui.setting('lab.highlight.enabled'),
      ui.setting('lab.highlight.threshold', { when: 'lab.highlight.enabled' }));
  }

  async renderListTab(ui, { signal }) {
    const rows = await findHubs(this.helios, this.settings.get('lab.highlight.threshold'));
    if (signal.aborted) return [];
    return [ui.table(rows, ['Node', 'Degree'])];
  }

  refresh(reason) {
    if (reason === 'network' || reason === 'selection') this.activate({ tab: this.tab });
  }
}

ui.panels.register(HubsView);
```

`HeliosView` calls `render<Tab>Tab(ui, { signal })` for the active tab, with the tab id in Pascal case. A view with no tabs implements `renderContent(ui, { signal })`.

---

## 7. Recipe: add to a built-in panel

**Goal:** one more group in the Scene panel, after Shading, without replacing the panel.

**New.**

```js
const remove = ui.panels.extend('scene', {
  id: 'lab.fog',
  tab: 'canvas',
  after: 'shading',
  render({ ui: build }) {
    return build.group('Fog',
      build.setting('lab.fog.enabled'),
      build.setting('lab.fog.density', { when: 'lab.fog.enabled' }));
  },
});
```

| Field | Meaning |
| --- | --- |
| `id` | Unique id of the contribution |
| `tab` | The tab it appears in |
| `before`, `after` | The id of a group of the view to place it beside. Each view's specification lists its group ids. Without either, the contribution goes to the end of the tab. |
| `render(context)` | Returns one element or an array. Receives the same context as a panel's render function. |
| `requires` | Capabilities, as for a panel |

`ui.panels.configure(id, options)` changes a built-in panel without code:

```js
ui.panels.configure('scene', {
  hiddenTabs: ['advanced'],
  hiddenGroups: ['occlusion'],
  tabOrder: ['camera', 'canvas'],
  width: 360,
  name: 'Look',
});
```

Both calls return a function that undoes them, and both apply to one registry, so a second workspace on the page is not affected.

---

## 8. Recipe: a variation of a built-in component

**Goal:** a panel whose header shows a badge with the number of changed settings.

```js
import { HeliosPanel } from 'helios-web/ui';

export class LabPanel extends HeliosPanel {
  static tag = 'lab-panel';

  renderHeader() {
    const header = super.renderHeader();                 // the documented override point
    this.badge = this.el('span', { class: 'lab-panel__badge' });
    header.append(this.badge);
    return header;
  }

  update(changed) {
    super.update(changed);
    const status = this.context('settings')?.status(this.view?.constructor.keys?.[0] ?? '');
    this.badge.hidden = status?.state === 'default';
  }
}

ui.components.set('panel', LabPanel);                    // the workspace now builds its panels with LabPanel
```

Rules for subclassing:

1. Give the subclass its own `static tag`. Two classes cannot share a tag.
2. Override only the points listed under "Extending" in the component's specification, plus `render`, `update`, `connected` and `disconnected`, always calling `super`.
3. Add styles by setting `static styles = [myStyles]`. The parent's sheets are adopted first, so the subclass's rules win at equal specificity.
4. Add properties by setting `static properties`. They merge with the parent's.
5. `ui.components.set(kind, Class)` tells the workspace to use the subclass where it builds that kind itself. The kinds are: `panel`, `window`, `sheet`, `dock`, `dock-row`, `tab-bar`, `rail`, `canvas-toolbar`, `status-bar`, `dialog`, `menu`, `tooltip`, `setting`, `setting-group`, `setting-mark`. `ui.controls.set(kind, Class)` does the same for the control kinds of [architecture 7.5](01_architecture.md#75-choosing-a-control-for-a-key).

---

## 9. Recipe: a variation of a built-in panel

**Goal:** the Scene panel with a changed Shading group and no Rendering tab.

Every built-in view exposes one method per tab and one per group ([conventions section 6](00_conventions.md#6-template-for-one-view)).

```js
import { SceneView } from 'helios-web/ui';

export class LabSceneView extends SceneView {
  static tag = 'lab-scene-view';
  static tabs = { canvas: 'Scene', camera: 'Camera' };           // drops 'advanced'

  renderShadingGroup(ui) {
    const group = super.renderShadingGroup(ui);
    group.append(ui.setting('lab.rim.strength'));
    return group;
  }
}

ui.panels.register(LabSceneView);        // same id, 'scene': it takes the built-in's place in this workspace
```

The built-in view classes and their override points are listed in [11_views_project_and_data.md](11_views_project_and_data.md) and [12_views_appearance_and_output.md](12_views_appearance_and_output.md).

---

## 10. Recipe: a tool, a command, an analysis method

A tool in the canvas toolbar:

```js
ui.icons.set('lab-snapshot', 'M4 7h4l2-3h4l2 3h4v12H4zM15 13a3 3 0 1 0-6 0 3 3 0 0 0 6 0');

ui.tools.register({
  id: 'lab.snapshot',
  group: 'view',
  icon: 'lab-snapshot',
  label: 'Save a snapshot',
  enabled: (helios) => helios.network.nodeCount > 0,
  run: (helios) => saveSnapshot(helios),
});
```

A command with a shortcut:

```js
ui.commands.register({
  id: 'lab.snapshot',
  label: 'Save a snapshot',
  shortcut: 'Mod+Shift+S',                 // Mod is Ctrl, or Cmd on a Mac
  run: () => saveSnapshot(helios),
});
```

An analysis method. This is the second example of the mockup's [extensions.md](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/extensions.md#L33-L57) and must run with only the import lines changed:

```js
import { registerAnalysisMethod, distribution, renderDistribution } from 'helios-web/ui';

registerAnalysisMethod({
  id: 'degree-power',
  label: 'Degree to a power',
  group: 'Metrics',
  parameters: [
    { key: 'power', label: 'Exponent', type: 'number', initial: 2, min: 1, max: 4, step: 1 },
    { key: 'output', label: 'Output attribute', type: 'text', initial: 'degree_power' },
  ],
  run(network, { power, output }) {
    const { values } = network.measureDegree();
    for (let i = 0; i < values.length; i++) values[i] **= power;
    if (output) network.nodeAttribute(output, values, { type: 'float' });
    return distribution(values);
  },
  renderResult: renderDistribution,
});
```

Parameters support numbers, text, toggles and selects, `when(params)` for a control that depends on another parameter, and `advanced: true` for tuning, as in the mockup's guide.

The full contracts are in [08_bars_and_tools.md](08_bars_and_tools.md) and [09_data_and_charts.md](09_data_and_charts.md).

---

## 11. Recipe: a theme

```js
import { defineTheme } from 'helios-web/ui';

defineTheme('lab', {
  extends: 'dark',
  scheme: 'dark',
  tokens: {
    accent: '#00d4ff',
    'accent-contrast': '#00131a',
    radius: '10px',
    font: '"IBM Plex Sans", system-ui, sans-serif',
    'panel-header-height': '44px',
  },
  surface: { material: 'glass', blur: 14, opacity: 0.72 },
  density: 'compact',
});

ui.setTheme('lab');                                            // the whole interface
document.querySelector('#sidebar').dataset.heliosTheme = 'lab'; // or one subtree
```

A host that only wants to adjust a few values needs no theme:

```css
.my-sidebar {
  --helios-ui-accent: #00d4ff;
  --helios-ui-radius: 10px;
}
.my-sidebar .helios-panel__header { text-transform: uppercase; }
```

The token list, the three tiers and the built-in themes are in [02_themes_and_tokens.md](02_themes_and_tokens.md).

---

## 12. Recipe: a plugin

**New.** A plugin packages several contributions so that a host adds them with one call.

```js
// lab-plugin.js
import { LabRating } from './LabRating.js';
import { HubsView } from './HubsView.js';

export function labPlugin(ui, options = {}) {
  LabRating.define();
  const undo = [
    ui.controls.set('rating', LabRating),
    ui.panels.register(HubsView),
    ui.tools.register({ id: 'lab.snapshot', group: 'view', icon: 'camera', label: 'Snapshot', run: options.onSnapshot }),
    ui.strings.set({ 'rating.value': '{value} stars' }),
  ];
  return () => undo.forEach((remove) => remove());
}
```

```js
const remove = ui.use(labPlugin, { onSnapshot: (helios) => saveSnapshot(helios) });
```

- A plugin is a function that takes the interface and options and returns a function that undoes it.
- Every `register`, `set`, `extend` and `configure` call on a registry returns its own undo function, which makes the cleanup one line.
- `ui.destroy()` runs the undo function of every plugin.
- A plugin touches only the public surface of section 1.

---

## 13. The standard for a new component

Every component, built-in or third-party, follows the same steps. The source-rule test ([architecture section 19](01_architecture.md#19-checks-for-the-foundation)) enforces the ones a machine can check on the library's own code.

| Step | What to do | Enforced by |
| --- | --- | --- |
| 1 | Choose the family: control, surface, bar, view, or plain `HeliosElement` | review |
| 2 | Create `Name.js` with one class and `Name.styles.js` with its sheet | rules-08 |
| 3 | Set `static tag`, `static styles`, `static properties` | rules-09 |
| 4 | Build the DOM once in `render()`; patch in `update(changed)`; attach listeners in `connected()` with `this.listen` | rules-05 |
| 5 | Take services from context; never from the document or a module variable | rules-04, rules-13 |
| 6 | Style with tokens and class selectors only | rules-06, rules-07 |
| 7 | Read user-visible text with `this.t(key)` and add the keys to the catalogue | rules-12 |
| 8 | Give it a role, an accessible name and keyboard operation | browser test |
| 9 | Name the override points and document them under "Extending" | review |
| 10 | Export the class from `src/ui/index.js` | rules-10 |
| 11 | Add a gallery entry that shows every state | rules-11 |
| 12 | Write a Node test for its logic and a browser test for its behaviour in three engines | CI |
| 13 | Write JSDoc with `@public`, `@fires` and a description of each property | `npm run types:check` |

A third party follows steps 1 to 9 and 12. Steps 10, 11 and 13 apply to components that ship in the library.

The gallery (`docs/ui-gallery/`) is also the place to see every component alone, in every state and theme, and to copy its example code.

---

## 14. Checks

Each recipe is kept as a page under `docs/ui/examples/<name>/` and loaded by `tests/ui-examples.spec.js`.

| # | Check | How to verify |
| --- | --- | --- |
| extend-01 | Recipe 3: moving the slider in the host's sidebar changes `helios.states.get('behaviors.appearance.nodeSizeScale')`, shows the mark, and the value is present in `helios.storage.serializeSessionSnapshot()`. | Browser test |
| extend-02 | Recipe 3 without Helios: the `change` listener receives the value and no warning is logged. | Browser test |
| extend-03 | Recipe 4: `ui.mount('scene', sidebar)` puts a panel inside `#sidebar`; no element of the library is a descendant of the graph container. | DOM query |
| extend-04 | Recipe 4: switch the mounted panel to the Camera tab and collapse the Layout panel, save the session, reload, restore: the tab and the collapsed state are as left. | Browser test with storage on |
| extend-05 | Recipe 4: a control in the mounted panel and the same key in a workspace panel on the same page stay equal. | Browser test |
| extend-06 | Recipe 4: `ui.mount` of a panel whose capability is missing throws an error that names the capability. | Node or browser test |
| extend-07 | Recipe 5: `<lab-rating key="...">` writes its key, shows `data-state="changed"`, and `reset()` restores the default. A state entry with `ui.controller: 'rating'` renders `LabRating` in a settings view. | Browser test |
| extend-08 | The panel of recipe 6.1 and the analysis method of recipe 10 run from the text of `docs/ui/extending.md`. The test extracts the two code blocks from the document, as the mockup's test does. On a three-node path with exponent 2 the ends score 1 and the middle scores 4. | Port of `heliosweb-dev/tests/studio-extension-guide.mjs` |
| extend-09 | Recipe 6.2: the two registered keys appear in the panel, the threshold row is hidden until the switch is on, and unregistering removes the entries. | Browser test |
| extend-10 | Recipe 7: the Fog group appears after Shading in the Scene tab. Calling the returned function removes it. A second workspace on the page never shows it. | Browser test |
| extend-11 | Recipe 7: `configure` hides the Rendering tab and the Ambient occlusion group. | Browser test |
| extend-12 | Recipe 8: with `ui.components.set('panel', LabPanel)`, every panel the workspace opens is a `LabPanel`, and all panel checks of [05_panels.md](05_panels.md) still pass. | Run the panel test file against the subclass |
| extend-13 | Recipe 9: the subclassed Scene view has two tabs and the extra setting; the parity test still finds the built-in view's keys. | Browser test |
| extend-14 | Recipe 11: the `lab` theme changes the computed accent colour inside the scope and not outside it. | Computed style |
| extend-15 | Recipe 12: after the plugin's undo function runs, the registries are as they were before `ui.use`. | Compare `list()` output |
| extend-16 | Every class named in a recipe is exported from `helios-web/ui`. | Import test |
