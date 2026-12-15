# Panels and views

A panel is an entry of the `panels` collection of a registry: an id, a name, tabs, and what draws its content. The content is drawn by a render function, by a settings schema, or by a view class (a subclass of `HeliosView`). The workspace shows a panel in a dock, a window or the phone sheet; `ui.mount` and `<helios-panel>` show it in your page.

## The built-in panels

`new HeliosUI()` registers these in the default registry. They are listed in the rail in this order.

| Id | Title (rail label) | Group | Tabs | Sections | Needs |
| --- | --- | --- | --- | --- | --- |
| `workspace` | Workspace (Overview) | Project | `contents` Overview, `import` Import, `history` History | | `import` needs `files`; `history` needs `documents` |
| `data` | Network data (Data) | Data | `network` Network, `nodes` Nodes, `edges` Edges, `fields` Attributes | | `network` |
| `inspect` | Inspect & select (Inspector) | Data | `inspect` Inspector, `select` Selection, `filter` Filters, `states` Interaction styles | `filters` | `network`; `select` needs `selection` |
| `analyze` | Analyze | Data | `metrics` Analysis | | `network` |
| `mapping` | Mapping & style (Mapping) | View | `nodes` Nodes, `edges` Edges, `labels` Labels, `density` Density, `legends` Legends | `legends` | `network` |
| `layout` | Layout | View | `layout` Layout | | `network` |
| `scene` | Scene & effects (Scene) | View | `canvas` Scene, `camera` Camera, `advanced` Rendering | `shading`, `occlusion`, `camera` | `helios` |
| `export` | Export | Output | `figure` Figure, `network` Network, `workspace` Workspace | | `network`; `figure` needs `export`; `network` needs `files`; `workspace` needs `files` and `documents` |

What each shows:

- **Workspace**: the name of the current document, the counts of the network and the actions on it; importing a network file or a workspace file, or creating a network ("Import tables", "Generate"); the saves of the document; a Diagnostics fold where the instance has storage and the workspace has documents or the capability `debug` (at the end of Overview when History is not available).
- **Network data**: a summary of the network with the switch "Editable network" at the end of its line, then the metrics: the mean degree and every metric calculated in Analyze, each with its value, its output attribute, and a button that recalculates it when the network changed; tables of the nodes and the edges with search and "selected only"; the list of attributes with their types and samples. `ui.inspectField(scope, name)` opens it with one attribute chosen.
- **Inspect & select**: the values of the selected elements, editable; the current selection, rules that select, saved selections; filters, with a status that says what the filter leaves ("Filter on: 6 of 12 nodes and 3 of 12 edges shown", "Filter off: everything shown") when it is switched and when its result changes; the hover and selection styles. While its Inspector tab can be seen it keeps the engine's inspector picking on (`helios.retainInspectorPicking()`): a click on a node or an edge shows it without selecting it, whatever the picking scopes are, and "Select" selects it. A pick is shown until the selection changes to something not empty; while more than one node is selected, a click on a node or on empty canvas shows the selection. With `editable` left at `null` the tab has the switch "Edit network"; in the phone layout it has "Pick on graph", which lowers the sheet until a click on the graph (Escape or "Cancel" end it).
- **Analyze**: the analysis methods (degree, clustering, communities and more, plus the ones you register), their parameters, a run with progress, the result, and "Map to node colour or size". A run with an output writes `analysis.lastRun` and, as 0.12 did, `metrics.lastOutput` (`{ metric, attributes, updatedAt }`, saved with the network); the group "Result" has a mark over `metrics.*` that restores it.
- **Mapping & style**: the mapping board that connects attributes to visual channels, the editor of the selected channel, labels, the density layer, the legends. The heading "Visuals" of the board has a mark over the mappers of its scope (`mappers.node`, `mappers.edge`, `mappers.label`): it shows a changed channel and restores the channels to their defaults. Each item of the board says what it is connected to in its description, to a screen reader: an attribute "Mapped to Color and Size", a visual "Mapped from Score".
- **Layout**: the algorithm, its parameters as the layout describes them, a monitor with a trace of the layout's energy, start positions.
- **Scene & effects**: dimension, background, edge blending, the interface theme, shading, ambient occlusion, the camera, rendering quality.
- **Export**: a figure with a preview, the network in a file format, the portable workspace file. The status under "Export" says how an export ended, to a screen reader too: the file that was written ("Exported figure.png") or the message of a failure. "Download network" and "Download workspace" say the file they wrote in the same way ("Saved karate club.bxnet"); their failures are notices.

A section is a group of a tab that can also open as a panel of its own: `ui.open('legends')` shows the Legends group of Mapping & style alone. While both panels are open, the group lives in the section's panel and the owner shows a placeholder.

Earlier names are accepted wherever a panel id is, with one deprecation notice per name: `explore` is `inspect`, `style` is `mapping`, `motion` is `layout`, `output` is `export`, and `home` and `documents` are `workspace`. The 0.12 names are read too: `demo` is `scene`, `mappers` is `mapping`, `filter` is the section `filters`, `metrics` is `analyze`, `selection` and `inspector` are `inspect` at its tabs `select` and `inspect`, and `debug` opens `workspace` with Diagnostics open. See [Migrating from 0.12](migrating.md#panel-factories-and-panel-names).

## Opening panels, tabs and sections

```js
ui.open('scene');                                    // its last tab, else its first
ui.open('scene', { tab: 'camera' });
ui.open('scene', { tab: 'camera', params: { focus: 'orbit-axis' } });   // opens the orbit fold
ui.open('mapping', { params: { channel: 'size' } }); // selects a channel of the board
ui.open('legends', { place: 'left', pin: true });    // a section, as a panel
ui.inspectField('node', 'degree');
ui.toggle('layout');
ui.close('layout');                                  // its tab, place and width are kept
ui.isOpen('scene');
ui.panel('scene').collapsed = true;
```

`params` says what to show inside the tab; the view reads it. A panel whose `params` change draws its tab again. A tab whose capabilities are missing is not listed; when the shown tab loses its capability, the first usable tab is shown.

## Changing a panel without code

`ui.panels.configure(id, options)` hides tabs and groups, orders the tabs, and sets the width and the names. `ui.panels.extend(id, contribution)` adds a group to a tab. Both apply to the registry and its children, need no subclass, and return the function that undoes them. The panel need not be registered yet.

```js
const undo = ui.panels.configure('scene', {
  hiddenTabs: ['advanced'],
  hiddenGroups: ['occlusion'],
  tabOrder: ['camera', 'canvas'],
  width: 360,
  name: 'Appearance',
  shortName: 'Look',
});

const remove = ui.panels.extend('scene', {
  id: 'lab.fog',
  tab: 'canvas',
  after: 'shading',
  render: ({ ui: build }) => build.group('Fog', build.setting('lab.fog.enabled')),
});
```

A contribution is `{ id, tab?, before?, after?, requires?, render }`. `before` and `after` name a group id of the view; without them the group goes to the end of the tab. `render` receives the same context a render function receives (below) and returns what to draw. Contributions and hidden groups apply to view classes; a panel drawn by a render function ignores them. The last tab of a panel is never hidden.

## Panels outside the canvas

### `ui.mount`

`ui.mount(id, container, options)` shows a registered panel in an element of your page. The panel stands in a `<helios-scope>` that the workspace places inside `container` and keeps bound to the interface: the same instance, settings, registry, strings and theme. Its tab and whether it is collapsed are kept with the arrangement; its position and size are your layout's.

| Option | Default | Meaning |
| --- | --- | --- |
| `tab` | the tab it had, else its first | The tab to show. |
| `section` | none | Mounts one section as a panel of its own: `'legends'` of `mapping`. |
| `actions` | none | The header buttons the panel keeps: `'close'`, `'pin'`, `'arrange'`. |
| `collapsible` | `true` | Whether the header collapses the panel. |
| `collapsed` | `false` | Whether a panel that has no saved state starts collapsed. A panel shown before is as it was left. |
| `heading` | the panel's name | The text of the header. |
| `header` | `true` | `false` (or `'none'`) mounts the body alone; `'tabs'` keeps only the tabs. |
| `width` | `'100%'` | Pixels or a CSS length. |
| `material` | `'solid'` | `'glass'` or `'auto'`. A panel outside the canvas has nothing behind it to blur. |

`mount` throws, before anything is made, when the panel needs a capability that is missing (`network` before a network is open); the message names it. Mounting a panel that is open elsewhere moves it. `ui.unmount(id)` takes it away.

`ui.scope(target)` wraps the content of one of your elements in a bound `<helios-scope>`, so that markup you wrote (`<helios-setting key="…">`, a control with a `key`, a `<helios-panel view="scene">`) reads and writes the same state as the interface. The scope has `display: contents`; your layout is unchanged. `ui.destroy()` puts the content back.

### Without `HeliosUI`

A `<helios-panel>` inside a `<helios-scope>` draws a registered panel by its id, a panel specification, or a view class:

```html
<helios-scope id="side">
  <helios-panel view="scene" tab="camera"></helios-panel>
  <helios-panel view="layout" collapsible collapsed></helios-panel>
</helios-scope>
```

```js
import { defineHeliosUI, registerBuiltinViews } from 'helios-web/ui';

defineHeliosUI();
registerBuiltinViews();          // the built-in panels, in the default registry
document.querySelector('#side').helios = helios;
```

A view element also draws on its own, in a scope, with no panel around it:

```html
<helios-scope id="camera-only">
  <helios-scene-view tab="camera"></helios-scene-view>
</helios-scope>
```

Main properties of `<helios-panel>`: `view`, `section`, `tab`, `params`, `collapsed`, `collapsible`, `closable`, `pinnable`, `pinned`, `header` (`full`, `tabs`, `none`), `heading`, `icon`, `material`, `width`. Methods `open()`, `close()`, `show(tab)`. Events `helios-tab-change`, `helios-collapse-change`, `helios-close`, `helios-state-change`. A panel follows the network of its instance by itself.

In a page where another class already holds the tag `helios-panel` (a second copy of the library, for example), the new class is registered as `helios-panel-2`, with a warning about a second copy.

## Writing a panel

### A render function

The shortest panel: register an id, a name and a function that fills the body.

```js
ui.panels.register({
  id: 'lab.notes',
  name: 'Notes',
  shortName: 'Notes',
  group: 'Project',
  icon: 'data',
  width: 320,
  render({ body, ui: build, signal }) {
    const text = document.createElement('p');
    text.textContent = 'Notes about this network.';
    body.append(
      text,
      build.group('Display',
        build.row('Font size', build.number('lab.notes.fontSize', 13, { min: 8, max: 32, step: 1 })),
        build.row('Wrap lines', build.toggle('lab.notes.wrap', true))),
    );
    const timer = setInterval(() => {}, 1000);
    signal.addEventListener('abort', () => clearInterval(timer));
  },
});
ui.open('lab.notes', { place: 'left' });
```

The render context is `{ body, tab, ui, helios, settings, signal, panel, params }`. `ui` is a settings builder (see [Settings and state](settings-and-state.md#the-settings-builder)); a key it is given that no entry has becomes an implicit entry of the panel, so the value is saved, has a mark and resets with no registration code. `signal` aborts when another tab is shown, the tab is drawn again, or the panel closes. The function may return a cleanup function, or a promise of one. A render function is drawn again when the instance shows another network, at most once per frame, with the scroll position kept.

Fields of a panel specification:

| Field | Meaning |
| --- | --- |
| `id`, `name` | Required. The id (`'lab.notes'`; prefix yours) and the title. |
| `shortName` | The rail label. Default: `name`. |
| `group` | The rail group: `'Project'`, `'Data'`, `'View'`, `'Output'`, or yours. Default `'View'`. |
| `icon`, `iconPath` | An icon name, or path data for a 24 by 24 box. |
| `tabs`, `tabIcons` | Tab id to label, and to icon. Without tabs the panel has one tab, `main`, and no tab bar. |
| `openTab` | The tab shown first. |
| `sections` | `{ id: { name, tab } }`: groups that can open as panels of their own. |
| `columns` | `true`, or `{ tab: true }`: the groups flow into columns in a top or bottom dock. |
| `width` | The preferred width, 240 to 650 pixels. |
| `requires`, `tabRequires` | Capabilities the panel, or one tab, needs. |
| `order` | The place in the rail. |
| `keys` | The prefixes of the settings keys the panel owns, when they are not its id. |
| `resolveTab(tab, context)` | Maps an old or virtual tab id to a real one. |
| `render`, `schema`, `view` | What draws the content: a function, a settings schema, or a view class. |

### A settings schema

A panel that is only settings can be data:

```js
ui.panels.register({
  id: 'lab.hubs',
  name: 'Hubs',
  schema: {
    id: 'lab.hubs',
    sections: [
      {
        id: 'highlight',
        title: 'Highlight',
        items: [
          'behaviors.appearance.nodeSizeScale',
          { key: 'behaviors.legends.enabled', label: 'Show legends' },
          { type: 'disclosure', title: 'More', items: ['behaviors.hover.nodeHover'] },
          { type: 'note', text: 'Hubs are nodes with many connections.' },
        ],
      },
    ],
  },
});
```

The schema is drawn by `HeliosSettingsView`; see [Settings and state](settings-and-state.md#schemas).

### A view class

A view class describes its panel with static fields and draws each tab with a method. It is the form of every built-in panel, and the one that a subclass, `extend` and `configure` can change group by group.

```js
import { HeliosView } from 'helios-web/ui';

class HubsView extends HeliosView {
  static tag = 'lab-hubs-view';
  static id = 'lab.hubs';
  static title = 'Hubs';
  static shortName = 'Hubs';
  static group = 'Data';
  static icon = 'analyze';
  static tabs = { settings: 'Settings', about: 'About' };
  static sections = { highlight: { name: 'Highlight', tab: 'settings' } };
  static requires = ['network'];
  static tabRequires = { about: ['editing'] };
  static refreshOn = ['network', 'topology', 'capabilities'];
  static width = 340;
  static order = 60;

  renderSettingsTab(ui, context) {
    return [this.renderHighlightGroup(ui, context), this.renderColoursGroup(ui, context)];
  }

  renderHighlightGroup(ui) {
    return ui.part('highlight', 'Highlight',
      ui.row('Enabled', ui.toggle('lab.hubs.enabled', false)),
      ui.row('Threshold', ui.number('lab.hubs.threshold', 3, { min: 0, max: 50, step: 1 })));
  }

  renderColoursGroup(ui, { signal }) {
    const fill = ui.row('Hub colour', ui.color('lab.hubs.color', '#ffb000'));
    this.watch(['lab.hubs.enabled'], (get) => { fill.hidden = !get('lab.hubs.enabled'); }, signal);
    return ui.group({ id: 'colours', title: 'Colours' }, fill);
  }

  async renderAboutTab(ui, { signal }) {
    const response = await fetch('/hubs/about.txt');
    const text = await response.text();
    if (signal.aborted) return null;
    return ui.group('About', ui.note(text));
  }

  refresh(reason, detail) {
    if (reason === 'topology') {
      // patch what depends on the topology here, instead of drawing the tab again
      return;
    }
    super.refresh(reason, detail);
  }
}

ui.panels.register(HubsView);
ui.open('lab.hubs');
```

Static fields: `tag` (required: a custom element name of yours), `id`, `title`, and the fields of a panel specification above (`shortName`, `group`, `icon`, `iconPath`, `tabs`, `tabIcons`, `openTab`, `sections`, `columns`, `width`, `requires`, `tabRequires`, `order`, `keys`, `resolveTab`), plus `refreshOn`.

How a view draws:

- **Tabs.** One method per tab: `render<Tab>Tab(ui, context)`, the tab id in Pascal case (`renderCameraTab` for `camera`, `renderNodeStylesTab` for `node-styles`). A view without tabs writes `renderContent(ui, context)`. A method returns an element, an array of elements, or a promise of either. `context` is `{ signal, tab, params, view, panel, helios, settings }`.
- **Groups.** By convention each group has its own method, `render<Group>Group(ui, context)`, and an id (`ui.group({ id, title }, …)` or `ui.part(id, title, …)`). A subclass then replaces one group and keeps the rest, `extend` places contributions beside a group, and `configure({ hiddenGroups })` hides one.
- **Sections.** `renderSection(id)` calls `render<Section>Group` when the view has it, without drawing the whole tab.
- **Async tabs.** Nothing is shown for 150 milliseconds, then "Loading…". Check `signal.aborted` after every `await`: a tab that was left while it drew appends nothing.
- **Errors.** A tab that throws shows "{name} could not be shown", the message and "Try again".
- **Missing capabilities.** A view whose `requires` are not met draws "Open a network to use {name}." or "{name} is not available here.", and draws its tab when the capability arrives.

What causes a redraw. A bound control follows its key by itself, so a view is built once and patched; it is drawn again only when its structure may differ. `refresh(reason, detail)` draws the active tab again when `reason` is one of `static refreshOn` (default `['network', 'capabilities']`), at most once per frame, never while the panel is hidden or collapsed, and keeps the scroll position, the open folds and the focused control. The reasons a view is given:

| Reason | When |
| --- | --- |
| `network` | The instance shows another network. |
| `attributes` | An attribute was defined or removed (names starting with `_` are ignored). |
| `topology` | Nodes or edges were added or removed. |
| `selection` | The selection changed. |
| `dimension` | 2D and 3D switched. |
| `editing` | Editing was turned on or off. |
| `capabilities` | What the scope can do changed. |
| `document` | The document was opened, renamed, saved or reverted (`detail` is `{ reason, id }`). |

Override `refresh` to patch finely instead of redrawing, and call `redraw()` to draw again whatever the reason. `this.watch(keys, run, signal)` runs `run(get)` now and whenever one of the keys changes, until the signal aborts: the way to show, hide or fill a part in place. A view reads `this.helios`, `this.settings`, `this.registry`, `this.panel`, `this.workspace` and `this.tabSignal`.

## Subclassing a built-in view

Every built-in view draws its tabs from group methods (the list is in each class's source: `HeliosSceneView` has `renderCanvasGroup`, `renderShadingGroup`, `renderOcclusionGroup`, `renderCameraGroup`, `renderRenderingGroup`, `renderEdgesGroup`; `HeliosLayoutView` has `renderPositionGroup`, `renderInteractionGroup`, `renderBinding` and `groupOfBinding`; and so on). A subclass overrides one method and keeps the rest, then takes the place of the built-in panel under the same id.

```js
import { HeliosSceneView } from 'helios-web/ui';

class LabSceneView extends HeliosSceneView {
  static tag = 'lab-scene-view';

  // Change a group: add a row and remove one.
  renderCanvasGroup(ui, context) {
    const group = super.renderCanvasGroup(ui, context);
    // ui.setting(key) returns the row the builder made for that key in this draw.
    ui.setting('behaviors.appearance.edgeTransparencyMode').remove();
    group.contentRoot.append(ui.setting('behaviors.appearance.nodeSizeScale', { label: 'Node size' }));
    return group;
  }

  // Reorder the groups of a tab, and leave one out.
  renderCanvasTab(ui, context) {
    return [this.renderShadingGroup(ui, context), this.renderCanvasGroup(ui, context)];
  }

  // Add a group of your own.
  renderCameraTab(ui, context) {
    return [
      ...[super.renderCameraTab(ui, context)].flat(),
      ui.group({ id: 'lab-presets', title: 'Presets' }, ui.action('Top view', () => console.log('top'))),
    ];
  }
}

ui.panels.set(LabSceneView);         // this interface only
// defaultRegistry.panels.set(LabSceneView);   // every interface made afterwards
```

`panels.set` replaces the entry of the same id in that registry; the class in the default registry is untouched, so other interfaces keep the built-in view. A panel that is open when its entry is replaced draws again with the new class. To remove a built-in panel from one interface, `ui.panels.unregister('analyze')` hides it there.

For the Layout view, `groupOfBinding(binding)` decides which group a layout parameter goes to and `renderBinding(ui, binding, context)` draws one parameter (return `null` to leave it out):

```js
import { HeliosLayoutView } from 'helios-web/ui';

class LabLayoutView extends HeliosLayoutView {
  static tag = 'lab-layout-view';

  groupOfBinding(binding) {
    return binding.key === 'damping' ? 'forces' : super.groupOfBinding(binding);
  }

  renderBinding(ui, binding, context) {
    if (binding.key === 'eta') return null;
    return super.renderBinding(ui, binding, context);
  }
}

ui.panels.set(LabLayoutView);
```
