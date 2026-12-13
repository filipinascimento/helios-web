# Helios UI component library and workspace shell

**Status:** proposed on 2026-12-11, revised on 2026-12-12. Nothing here is implemented yet. Section 3 lists the decisions; D3 and D4 are confirmed.

This file is the overview. The folder [helios_ui/](README.md) holds the detailed specifications: one file per component family with examples, reference images from the mockup, measured sizes and the checks an implementer runs. Where a detail file and this overview differ, the detail file is right: it was written later, against the source. The differences found are listed in [section 15](#15-what-the-detail-files-changed).

| Detail file | Subject |
| --- | --- |
| [00](00_conventions.md) | conventions and templates |
| [01](01_architecture.md) | architecture and the base classes |
| [02](02_themes_and_tokens.md) | themes and tokens |
| [03](03_controls.md), [04](04_settings.md) | controls; setting rows, marks, groups |
| [05](05_panels.md), [06](06_windows_and_overlays.md), [07](07_docks_and_arrangement.md), [08](08_bars_and_tools.md) | panels; windows and overlays; docks and arrangement; bars, tools and commands |
| [09](09_data_and_charts.md), [10](10_editors.md) | data components and charts; editors |
| [11](11_views_project_and_data.md), [12](12_views_appearance_and_output.md) | the eight built-in views, control by control |
| [13](13_shell_and_documents.md) | the shell and documents |
| [14](14_compatibility.md) | compatibility with 0.12 |
| [15](15_extending_and_reuse.md) | extending and reuse outside the workspace |
| [16](16_testing.md), [17](17_phases_and_tasks.md) | testing; phases and tasks |

The [Studio workspace prototype](https://dev.heliosweb.io/concepts/workspace/studio/) becomes the Helios UI. Its panels, windows, docks, bars, controls and editors are rebuilt inside `helios-web` as a library of custom elements, one component per file, all derived from one abstract base class and all styled through theme tokens. The library replaces the current `HeliosUI` and its panels, and the app at `docs/app` is rebuilt on it.

## Contents

1. [Where we start](#1-where-we-start)
2. [Goals and limits](#2-goals-and-limits)
3. [Decisions to confirm](#3-decisions-to-confirm)
4. [Architecture](#4-architecture)
5. [Component catalogue](#5-component-catalogue)
6. [Feature parity](#6-feature-parity)
7. [Changes needed in the core](#7-changes-needed-in-the-core)
8. [Testing](#8-testing)
9. [Documentation and types](#9-documentation-and-types)
10. [Phases](#10-phases)
11. [Projects that use the current UI](#11-projects-that-use-the-current-ui)
12. [Risks](#12-risks)
13. [Earlier plans this one replaces](#13-earlier-plans-this-one-replaces)
14. [Appendices](#14-appendices)
15. [What the detail files changed](#15-what-the-detail-files-changed)

---

## 1. Where we start

The baseline for the port is `helios-web` `origin/dev` at `489f14a` (version 0.12.1). The local checkout this plan was written beside was at `af8c120` (0.11.1), 67 commits behind. Line counts below are from `origin/dev` unless marked.

### The current UI (`src/ui`, about 28,000 lines)

| Part | Size | What it is |
| --- | --- | --- |
| `HeliosUI.js` | 9,636 lines | One class. Builds the Data, Scene, Filter, Metrics and Debug panels inline. About 2,000 lines after `createMappersPanel` returns appear to be unreachable. |
| `panels/MappersPanel.js` | 5,557 lines | The mapper editor. It holds the engine wiring that the new mapping view must reuse. |
| `panels/` (others) | about 7,000 lines | `Panel`, `PanelManager`, `PanelStack`, `TabbedPanel`, Camera, Layout, Legends, Selection, Inspector, `AttributeRuleEditor`, `panelSchema`. |
| `controls/` | 15 files | Function factories and classes with no shared base: sliders, toggles, range, colormap picker, light direction, tooltips, assignment table. |
| `style/defaultStyles.js` | 3,084 lines | One CSS string injected into `<head>`. Light and dark only. |
| `web-components/` | 2 files | `<helios-panel>`, a light-DOM custom element. |

The canvas toolbar is not in `src/ui`. It lives in the core file `src/Helios.js` (about lines 12,445 to 12,980) as the `quickControls` option, with its own `--helios-quick-*` variables.

What already works in our favour:

- `helios.states` is the live state manager. Entries carry a default, a binding to the engine, a scope and UI metadata (`label`, `controller`, `min`, `max`, `step`, `debounceMs`). It reports `status(key)` as default, partial or changed, and resets a key or prefix.
- `helios.storage` handles sessions, autosave, thumbnails, the resume list and portable network files.
- Behaviors (`LayoutBehavior`, `MappersBehavior`, `SelectionBehavior` and the others) already separate logic from panels.
- `InterfaceBehavior` already owns the responsive mode (desktop, compact, fullscreen).
- `panelSchema.js` already describes panels as sections of state keys.
- `npm run types:generate` builds `src/index.d.ts` from JSDoc.

### The Studio prototype (`heliosweb-dev/concepts/workspace/studio`, 11,462 lines)

40 JavaScript modules, 12 stylesheets and one page, with no build step. It has 27 test scripts (two run in Node, the rest in a browser) plus a smoke test.

What it adds over the current UI: docks on four sides with row priority, floating windows with a resize grip, adaptive tabs, pinning, a placement menu, detachable sections, a phone sheet, scroll arrows, setting marks with reset, the mapping board with cables, virtual data tables, an inspector grid, a rule builder, a registry of analysis methods with charts, import from tables and generators, a workspace library, named arrangements, glass and solid surfaces, a navigation rail and the L-shaped canvas toolbar with the 2D/3D button.

What stops it from being a library today:

- **One instance per page.** Registries, the IndexedDB handle, the media query, custom element definitions and id counters are module singletons. `studio.js` looks up 29 fixed element ids. State is written to `body` classes and `body` data attributes.
- **Global CSS.** Rules are keyed on ids, on `body` and `:root`, and on the names of the built-in panels. About 290 colours are literals. Seven variables are used but never defined (`--text`, `--line`, `--raised`, `--blue`, `--amber`, `--switch-width`, `--bottom-space`).
- **Dark only.** There is no light theme.
- **No shared state with the engine.** Settings live in the prototype's own key and value store. Most mapping and style controls are saved with the workspace but never reach the renderer: the whole mapping editor, node scale, edge geometry, label typography, density settings, legend channels and emphasis styles.
- **Its own documents.** Workspaces are stored in a private IndexedDB database and a private file format, separate from `helios.storage` sessions.
- **English copy is inline** in every module.

### Who uses the current UI

The app is `helios-web/docs/app/main.js`. `heliosweb.io` publishes it at `/app/` and `heliosweb-dev` publishes the `dev` branch build at `dev.heliosweb.io/app/`. Section 11 lists every other project that depends on `HeliosUI`, its class names or its variables.

---

## 2. Goals and limits

### Goals

1. **One component per file.** Each has its own class, its own stylesheet module, its own tests and its own page in the gallery.
2. **One abstract root.** Every component derives from `HeliosElement`. Four abstract families sit under it: controls, surfaces (panels and windows), bars and views.
3. **Reusable outside the shell.** A slider, a panel or the mapping board works alone on a page, with or without a Helios instance.
4. **Customizable at six levels**: tokens, themes, documented class hooks, registries, subclassing and full replacement of a component. Section 4.11 has the details.
5. **Themes as data.** Dark (the Studio look), light and high contrast ship in the package. A host defines its own with one call.
6. **Several instances on one page**, each with its own registry, theme and state.
7. **Bound to `helios.states`.** A control names a state key and receives its label, range, default, mark and reset from the state entry.
8. **Feature parity before removal.** Every control of the current UI has a home in the new one, checked by an automated inventory test.
9. **The app runs on the same public API** a third party would use.
10. **Usable in a host's own layout.** Built-in panels and the toolbar can be mounted in elements the host owns, beside the canvas or elsewhere on the page, and stay bound to the Helios instance: values, marks, reset and saving work as they do in the workspace ([15, section 4](15_extending_and_reuse.md)).
11. **Variations by subclass.** Every component and every built-in panel is a class with documented override points. A subclass registered under the same id takes the built-in's place ([15, sections 8 and 9](15_extending_and_reuse.md)).
12. **One standard for new parts.** A new control, panel, tool, analysis method, theme or plugin follows the same template, tests and definition of done as a built-in one ([15, section 13](15_extending_and_reuse.md)).
13. **The 0.12 API keeps working**, deprecated, until 1.0 (D3; [14](14_compatibility.md)).

### Limits

- No UI framework and no new runtime dependency. The package keeps its three dependencies.
- No change to rendering, picking, layout or the WASM core beyond the items in section 7.
- No dense JavaScript copies of graph data. Tables and pickers read WASM buffers inside `withBufferAccess` and never keep a view across an allocation.
- New features beyond the prototype and the current UI wait until after the switch. Table sorting, inline cell editing, a command palette and settings undo are in this group.

---

## 3. Decisions to confirm

Each has a recommendation. The plan below assumes the recommendation.

| # | Decision | Recommendation | Why |
| --- | --- | --- | --- |
| D1 | Element model | Custom elements in the light DOM, written without a framework. One optional shadow root around the whole shell (`isolate: true`). | ARIA references (`aria-controls`, `aria-labelledby`, `popovertarget`) do not cross shadow roots, and the prototype uses them between components everywhere. A shadow root at the shell boundary still protects an embed from host CSS. |
| D2 | Names | Keep `HeliosUI`, `src/ui`, the `helios-` tag prefix and the `--helios-ui-*` token names. Add the entry `helios-web/ui`. | `helios-desktop` reads those variables for native dialogs and a dozen projects override them. |
| D3 | Compatibility | **Confirmed 2026-12-12.** The whole 0.12 `HeliosUI` API keeps working as a deprecated layer of thin adapters over the new components. The old implementation is deleted. Each deprecated call logs one console warning that names its replacement. The adapters are removed in 1.0. [14_compatibility.md](14_compatibility.md) specifies every adapter. | Existing projects upgrade without edits and migrate when they choose. |
| D4 | Release steps | **Confirmed 2026-12-12.** One switch. Work lands on `dev` with the app's new interface behind a flag. Version 0.13.0 makes the new interface the default, deletes the old implementation and ships the deprecated adapters. Version 1.0 removes the adapters. | No release has two interface implementations in it. |
| D5 | Prototype | Stop adding features to the Studio prototype when the port starts. It stays online as the design reference until the app switches. A design change is made in the library once the component has been ported, and in the prototype before that. | Two diverging copies would double every change. |
| D6 | Settings with no engine effect | A control ships only when a `helios.states` key backs it. Section 6 tracks each one. | The prototype can save values that change nothing. The app cannot. |
| D7 | Meaning of the setting mark | The mark shows that the key has an override, as `helios.states` defines it. The prototype shows it when the value differs from the default. | One rule for marks, reset, dirty state and persistence. Typing the default back by hand leaves the mark on until reset. |
| D8 | Documents | The workspace library becomes a view over `helios.storage` sessions. The portable file is the existing portable network file with visualization state attached. The prototype's database and its `.helios-workspace` container are dropped. | One store and one file format. Panel arrangement travels as `ui.*` state keys. |
| D9 | Light theme | Design a light theme in phase 1. | The current UI has light and dark, and Helios auto-theme switches between them. |

---

## 4. Architecture

### 4.1 Layers

```
6  App            docs/app/main.js                      composes the shell from options
5  Shell          HeliosUI, <helios-workspace>          presets, arrangement, documents, commands
4  Views          Scene, Layout, Mapping, Data, ...     Helios-bound panel contents
3  Containers     panels, windows, docks, bars          know nothing about graphs
2  Controls       slider, switch, select, table, ...    know nothing about Helios
1  Core           HeliosElement, context, styles        base class and services
0  Theme          tokens and themes                     CSS custom properties
```

A layer imports only from the layers below it. Layers 0 to 3 never import `Helios`. They receive a settings store and other services through context (section 4.6), so they also work on a page with no graph.

### 4.2 Source layout

New code goes into folders that do not collide with the current ones (`controls/`, `panels/`, `state/`, `style/`, `utils/`, `web-components/`). The old folders are deleted at the switch and nothing has to move.

```
src/ui/
  index.js                      entry for helios-web/ui
  HeliosUI.js                   shell facade (replaces the current file at the switch)
  core/
    HeliosElement.js            abstract base element
    properties.js               properties, attribute reflection, batched updates
    define.js                   registration that survives two copies of the library
    context.js                  context protocol and <helios-scope>
    styles.js                   css tag, constructable sheets, adoption per root
    dom.js  ids.js  strings.js  icons.js
    focus.js                    roving tabindex, focus return
    pointer.js                  drag sessions with threshold, capture and cancel
    overlay.js                  overlay layer per scope, anchoring
    layoutMode.js               container size to desktop | narrow | phone
    timing.js                   frame throttle, trailing throttle, debounce
    registry.js                 UIRegistry
    settings/                   SettingsStore, MemorySettings, HeliosStatesStore, controllerResolver
  theme/
    tokens.js                   token names, types, defaults, descriptions
    base.styles.js              token declarations and the scoped reset
    themes/                     dark.js  light.js  highContrast.js
    Theme.js                    defineTheme, applyTheme, ThemeManager
  components/
    controls/                   HeliosControl.js (abstract) and one file per control
    settings/                   setting, row, group, mark, disclosure, schema view, builder
    surfaces/                   HeliosSurface.js (abstract), panel, header, section, columns, scroll area
    windows/                    window, window manager, dialog, drawer, popover, menu, tooltip, notice, sheet
    docks/                      arrangement model, dock, row, resizer, row ends, drag, guide
    bars/                       HeliosBar.js (abstract), toolbar, canvas toolbar, rail, tab bar, status bar
    data/                       data table, attribute list, inspector grid, rule builder, attribute picker
    charts/                     histogram, trace, distribution, profile, community
    editors/                    palette picker, direction globe, mapping board, channel editor, assignment table, layout monitor
  views/
    HeliosView.js               abstract view
    workspace/ data/ inspect/ analyze/ mapping/ layout/ scene/ export/ debug/
    analysis/                   AnalysisRegistry.js, methods/, results/
    builtin.js                  registerBuiltinViews(registry)
  workspace/
    HeliosWorkspace.js          shell root element
    presets.js  arrangements.js  commands.js
    documents/                  DocumentCatalog.js, SessionCatalog.js, library drawer, home view
```

Each component is a pair of files: `Name.js` holds the class and `Name.styles.js` exports its stylesheet. Styles are JavaScript modules because the unit tests import source files with Node's test runner, which cannot load `.css`.

### 4.3 The abstract classes

```js
export class HeliosElement extends HTMLElement {
  static tag = null;          // 'helios-slider'
  static styles = [];         // sheets adopted into the element's root, once per root
  static properties = {};     // { value: { type: Number, attribute: 'value', reflect: true } }
  static define(registry) {}  // registers the tag; see 4.6 for collisions

  render() {}                 // build the DOM once
  update(changed) {}          // patch after property changes, batched per microtask
  connected() {}              // every time the element is attached
  disconnected() {}

  get signal() {}             // AbortSignal for this attachment
  listen(target, type, fn) {} // listener removed on detach
  context(key) {}             // nearest provider of a service
  emit(type, detail) {}       // bubbling, composed CustomEvent
  t(key, params) {}           // copy from the strings catalogue
  uid(suffix) {}              // id scoped to this instance, for ARIA wiring
}
```

Constructing `HeliosElement` directly throws. The four families below are abstract in the same way.

| Abstract class | Adds | Concrete classes |
| --- | --- | --- |
| `HeliosControl` | `value`, `label`, `disabled`, `key`, `status`, `reset()`, `input` and `change` events, state binding | every control and editor |
| `HeliosSurface` | `heading`, `icon`, surface material (glass or solid), header and body regions, scroll hints, `open()` and `close()` | panel, window, sheet, drawer, dialog, popover |
| `HeliosBar` | `orientation`, an item list, roving focus, overflow rule, groups | toolbar, canvas toolbar, navigation rail, tab bar, status bar, panel header |
| `HeliosView` | `static id`, `title`, `tabs`, `sections`, `requires`, `activate({ tab, signal })`, declared state keys | every built-in panel content |

Logic that needs no DOM lives in plain classes and functions beside the elements: `ArrangementModel`, `TableWindow`, slider scale mathematics, tab overflow rules, cable physics, theme resolution. These are unit tested in Node. Elements stay thin.

### 4.4 Styling rules

1. Each component's sheet is adopted into the root that contains it (the document or a shadow root), once per root. No `<style>` tag is injected into `<head>`.
2. Every element sets a stable class on itself, `helios-<name>`. Selectors use that class and never the tag name or an id. Inner parts use `helios-<name>__<part>`. Modifiers go inside `:where()`, so every rule has the specificity of one class and a host overrides it with one class.
3. State is exposed as attributes: `data-state`, `data-dock`, `data-layout`, `aria-*`.
4. A stylesheet contains no colour literal and no literal size that a token covers. A test scans for them.
5. No `!important`. No rule on `body`, `:root`, `html` or bare element names.
6. Layout mode comes from the size of the workspace element (section 4.9) and is written as `data-layout` on it. Viewport media queries are not used for layout. Media queries stay for `pointer: coarse`, `prefers-reduced-motion`, `prefers-reduced-transparency` and `forced-colors`.
7. Transient layers (tooltips, drag guides, menus) are appended to the overlay layer of their scope and never to `document.body`.

### 4.5 Themes

Tokens are CSS custom properties in three tiers.

| Tier | Example | Who sets it |
| --- | --- | --- |
| Semantic | `--helios-ui-bg`, `--helios-ui-fg`, `--helios-ui-muted`, `--helios-ui-accent`, `--helios-ui-border`, `--helios-ui-focus-ring`, `--helios-ui-radius`, `--helios-ui-font` | the theme |
| Scale | spacing, control height, touch target, tool size, blur, surface opacity, shadow, motion duration, z layers | the theme and the density setting |
| Component | `--helios-ui-slider-track`, `--helios-ui-panel-header-height`, `--helios-ui-cable-color` | default to semantic tokens; a host overrides one component |

The 38 existing `--helios-ui-*` names keep their meaning (appendix A). Studio variables are renamed into the same namespace (appendix A).

```js
import { defineTheme } from 'helios-web/ui';

defineTheme('lab', {
  extends: 'dark',
  scheme: 'dark',
  tokens: { accent: '#00d4ff', radius: '10px' },
  surface: { material: 'glass', blur: 14, opacity: 0.72 },
  density: 'compact',
});

ui.setTheme('lab');
```

- Built-in themes: `dark`, `light`, `high-contrast` and `auto`, which follows `prefers-color-scheme`.
- A theme applies to any subtree through `data-helios-theme`, so one panel can differ from the rest.
- The surface material is `glass`, `solid` or `auto`. `auto` follows `prefers-reduced-transparency`.
- The theme name is the state key `ui.theme`, which already exists and already drives the canvas background defaults.
- A Node test computes contrast ratios for the token pairs of each built-in theme.

### 4.6 Context and several instances

No component looks anything up in the document. A component asks for a service with a bubbling context request, and the nearest provider answers.

| Context | Provider | Used for |
| --- | --- | --- |
| `settings` | workspace or `<helios-scope>` | read, write, reset and subscribe to keys |
| `helios` | workspace or `<helios-scope>` | views only |
| `registry` | workspace | panels, tools, commands, control kinds, methods, icons |
| `theme`, `strings`, `overlay` | workspace or scope | tokens, copy, transient layers |
| `panel` | panel | the view's current tab and lifetime signal |

`<helios-scope>` binds a subtree to a Helios instance without the shell:

```html
<helios-scope id="scope">
  <helios-panel heading="Size">
    <helios-setting key="behaviors.appearance.nodeSizeScale"></helios-setting>
  </helios-panel>
</helios-scope>
<script type="module">
  import { defineHeliosUI } from 'helios-web/ui';
  defineHeliosUI();
  document.querySelector('#scope').helios = helios;
</script>
```

Rules that keep instances independent:

- Registries are objects owned by a workspace. A default registry holds the built-ins, and a workspace inherits from it unless it is given its own.
- Ids come from `uid()`, which prefixes the instance.
- Nothing is defined or registered at import. `defineHeliosUI()` registers the elements and the shell calls it.
- Two copies of the library on one page (two bundle versions in a notebook) must not crash. `define.js` registers a class under a suffixed tag when the plain tag is taken by a different build. Components create children through the registry and never by tag string. Styles never select by tag, so the suffix is invisible.

### 4.7 Settings and state binding

Controls bind to a `SettingsStore`:

```
get(key)  set(key, value, { source })  reset(keyOrPrefix)  status(keyOrPrefix)  entry(key)  subscribe(keyOrPrefix, fn)
```

- `HeliosStatesStore` adapts `helios.states` and is what the shell provides.
- `MemorySettings` is a plain store for pages without Helios and for tests.

A bound control reads its label, range, step, controller kind and debounce from `entry(key).ui`. It writes with `source: 'ui'`. It shows the mark from `status(key)` and resets with `reset(key)`. A group or panel mark asks `status(prefix)` and gets default, partial or changed.

Three ways to build a panel's content, from least to most code:

1. **Schema.** `<helios-settings-view>` renders a panel schema, which is sections of state keys. The existing `SCENE_PANEL_SCHEMA` and its siblings are the starting set. The control for each key is chosen by `controllerResolver` from the entry's metadata. A host can register a new controller kind.
2. **Builder.** `ui.row`, `ui.group`, `ui.number`, `ui.segment` and the rest of the prototype's controls API stay as a thin builder over the elements, so views port with little rewriting.
3. **Elements.** Compose the components directly.

Settings that belong to the interface (arrangement, open tabs, pinned panels, dock sizes, theme, surface) are registered under `ui.*` in `helios.states`. Sessions and portable files then carry them with no extra code.

### 4.8 Registries and extension contracts

| Registry | Contribution | Kept from the prototype |
| --- | --- | --- |
| `ui.panels` | `{ id, name, shortName, group, icon, tabs, sections, width, requires, render({ body, tab, ui, helios, signal }) }` or `view: SomeHeliosView` | The `registerPanel` contract, with unregister added |
| `ui.tools` | `{ id, group: 'edit' \| 'select' \| 'view', icon, label, pressed(h), enabled(h), run(h), menu }` | new |
| `ui.commands` | `{ id, label, shortcut, run }` | new, starts with save and the tool actions |
| `ui.analysis` | `{ id, label, group, parameters, run(net, params, ctx), renderResult, channels }` | The `registerAnalysisMethod` contract, unchanged |
| `ui.controls` | controller kind to component class | new |
| `ui.icons`, `ui.strings`, themes | name to path, key to copy, name to theme | new |

The two examples in the prototype's `extensions.md` (a panel and a metric with a parameter) must run unchanged apart from the import path. A test executes them, as `tests/studio-extension-guide.mjs` does today.

`requires` names capabilities such as `editing`, `storage` or `selection`. The shell hides a contribution whose capability is missing. That replaces the options `showNetworkFileActions`, `showPersistenceSync` and `showSessionTab`.

### 4.9 Arrangement and responsive modes

`ArrangementModel` is a plain class with no DOM. It holds:

- four docks, each with a size and an ordered panel list
- floating windows with position, size and stacking order
- row-end priorities for the top and bottom rows
- per panel: active tab, pinned, detached sections
- the focused panel

Its operations are open, close, place, move, reorder, resize, float, pin, detach and restore. It serializes to a versioned object stored at `ui.arrangement`. It reads the current `uiState` shape (`{ theme, panels, dockOrder, interface }`) so saved sessions open.

Layout mode:

- `layoutMode.js` observes the workspace element and reports `desktop`, `narrow` or `phone`, plus `touch`.
- `InterfaceBehavior` stays the owner of the mode. Its `fullscreen` mode maps to the phone sheet and `compact` to narrow. It gains a height input, because the prototype treats a short landscape window as a phone.
- A widget 600 pixels wide inside a wide notebook gets the phone layout, because the rule follows the container.

Canvas:

- The shell mounts in the Helios overlay layer above the canvas, as the current UI does.
- Docks report their insets to Helios, so fit and legends stay inside the visible area.
- The `container` option still mounts the UI elsewhere, for a sidebar outside the graph.

### 4.10 Documents

| Prototype | Library |
| --- | --- |
| Library drawer, home view | lists `helios.storage.listSessionSummaries()` with thumbnails |
| Save, recovery draft, saved indicator | `saveSession`, autosave, `pendingStateChangeCount()` |
| History and previous version | session journal and the resume list |
| Rename, duplicate, new | session nickname, `startNewSession`, snapshot and restore |
| Download workspace | portable network file with visualization state |
| Examples | a host-supplied list of sample networks |

The views talk to a `DocumentCatalog` interface. `SessionCatalog` implements it over `helios.storage`. Desktop and Mac hosts, which save to files themselves, supply their own. With storage off, the library drawer, the save indicator and the history tab are not shown, as the current UI hides its session chrome today.

### 4.11 How a host customizes

| Level | Mechanism | Example |
| --- | --- | --- |
| 1 | Tokens | `--helios-ui-accent: #00d4ff` on any ancestor |
| 2 | Themes | `defineTheme('lab', { extends: 'dark', ... })` |
| 3 | Class and attribute hooks | `.helios-panel__header`, `[data-dock="left"]`, documented per component |
| 4 | Composition | choose panels and tools, register new ones, set an arrangement, replace strings and icons |
| 5 | Subclassing | `class LabPanel extends HeliosPanel { renderHeader() { ... } }` |
| 6 | Replacement | `ui.controls.set('slider', LabSlider)`: every schema-driven slider becomes the host's |

### 4.12 Public API and packaging

```js
import { Helios } from 'helios-web';
import { HeliosUI } from 'helios-web/ui';

const ui = new HeliosUI({
  helios,
  preset: 'studio',        // 'studio' | 'panels' | 'viewer' | 'none'
  theme: 'auto',
  surface: 'auto',
  panels: ['data', 'inspect', 'mapping', 'layout', 'scene', 'export'],
  tools: { edit: true, links: false },
  documents: true,
  arrangement: 'explore',
  isolate: false,
});

ui.panels.register({ id: 'lab.counts', name: 'Network counts', group: 'Data', render({ body, helios, signal }) { /* ... */ } });
ui.open('lab.counts', { dock: 'right' });
ui.tools.register({ id: 'lab.snapshot', group: 'view', icon: 'camera', label: 'Snapshot', run: (h) => { /* ... */ } });
ui.createPanel({ id: 'legend-notes', title: 'Notes', content: element, dock: 'right' });
```

- **Presets.** `studio` is the full workspace. `panels` gives docked and floating panels with no rail, for small embeds. `viewer` gives the canvas toolbar only.
- **`Helios({ ui: true })`** creates the `studio` preset. `ui: { panels: [...] }` limits the panels. Old panel names map to new ones (appendix C).
- **Entries.** `package.json` gains `"./ui"`. The build gets a second entry so that a page with `ui: false` does not load the interface. The root keeps exporting `HeliosUI` and the other 0.12 interface names until 1.0, as deprecated exports.
- **Deprecated layer.** `src/ui/compat/` holds the adapters for the 0.12 API: the `create<Name>Panel()` factories, `panelManager`, `bindHeliosAccessor`, `UIAttribute`, `TabbedPanel`, `PanelStack`, the control factories and the deep-import paths. See [14_compatibility.md](14_compatibility.md).
- **Contract kept for the core:** `ui.serializeState()`, `ui.restoreState()`, `ui.getViewportWidth()`, `ui.applyInterfaceBehaviorState()`, `ui.setTheme()`, `ui.destroy()`.

---

## 5. Component catalogue

"From" names the prototype module. "Replaces" names the part of the current UI.

### 5.1 Controls (`components/controls`)

| Component | Purpose | From | Replaces |
| --- | --- | --- | --- |
| `HeliosButton` | action, quiet and danger buttons | `catalog.button` | `.helios-ui-button` |
| `HeliosIconButton` | icon button with tooltip and pressed state | canvas tools, pin, place, close | |
| `HeliosSwitch` | on and off | `controls.toggle` | `createToggleControl` |
| `HeliosModeSwitch` | two named states, asynchronous apply, busy state | `controls.modeSwitch` | segmented toggle for two-way choices |
| `HeliosSegmented` | one of a few options | `controls.segment` | `createSegmentedToggleControl` |
| `HeliosSelect` | one of many options | `controls.select` | `createSelectControl` |
| `HeliosSlider` | linear or logarithmic track, fine steps | `numberRange` | slider internals |
| `HeliosNumberField` | typed number, scientific notation | `controls.number` | number inputs |
| `HeliosValueControl` | slider with number field, suggested and hard ranges | `.value-control` | `createSliderRow`, `SuggestedSliderControls`, `LogSliderControls` |
| `HeliosInterval` | two-ended range, optional histogram behind | `controls.interval` | `TwoHandleRange` |
| `HeliosTextField`, `HeliosSearchField` | text and search | `controls.text` | text inputs |
| `HeliosColorField` | colour with optional alpha | `controls.color` | colour swatches |
| `HeliosCheckList` | categories with counts, All and None | new | filter checklist |
| `HeliosVectorField` | X, Y, Z or azimuth and elevation | `light-direction.js` | light direction fields |

### 5.2 Setting structure (`components/settings`)

| Component | Purpose | From | Replaces |
| --- | --- | --- | --- |
| `HeliosSetting` | label, mark and the control resolved from a state key | `ui.row` with `tracked` | `bindHeliosAccessor` with `createSliderRow` |
| `HeliosSettingRow` | the label and control columns | `controls.row` | `createAlignedRowEl`, label column fitting |
| `HeliosSettingGroup` | titled group with a group mark | `controls.group` | `PanelStack` |
| `HeliosSettingMark` | changed mark and reset | `.setting-mark` | `createDirtyIndicator`, schema indicator |
| `HeliosDisclosure` | secondary settings | `controls.more` | collapsible subpanels |
| `HeliosSettingsView` | renders a panel schema | new | schema-driven panels |
| `SettingsBuilder` | the `ui.*` builder | `createControls` | |

### 5.3 Panels (`components/surfaces`)

| Component | Purpose | From | Replaces |
| --- | --- | --- | --- |
| `HeliosPanel` | header, body, sections; closable, pinnable, collapsible, movable, resizable as options | `.module` | `Panel`, `HeliosPanelElement` |
| `HeliosPanelHeader` | identity, tabs, actions | `.module-head` | panel header |
| `HeliosTabBar` (in `bars/`) | inline, stacked or icon-only tabs with captions | `adaptive-tabs.js` | `TabbedPanel` |
| `HeliosSection` | a section that can open as its own panel | `controls.part` | |
| `HeliosColumns` | content in lanes when the panel is wide | `column-layout.js` | |
| `HeliosScrollArea` | scrolling region with arrows at hidden edges | `scroll-hints.js` | |

### 5.4 Windows and overlays (`components/windows`)

| Component | Purpose | From | Replaces |
| --- | --- | --- | --- |
| `HeliosWindow` | floating frame: drag, resize grip, keep in view, stacking | floating `.module`, `float-resize.js` | free panels |
| `WindowManager` | stacking order and focus | `studio.js` | `PanelManager` z-order |
| `HeliosSheet` | phone sheet with grip and sizes | `phone-sheet.js` | fullscreen flow |
| `HeliosDialog` | modal dialog | `#dialog` | `.helios-ui-dialog` |
| `HeliosDrawer` | drawer anchored to a trigger | `#workspace-drawer` | |
| `HeliosPopover`, `HeliosMenu`, `HeliosMenuItem` | menus and small popovers | dimension menu, links, placement | resume menu, colormap popover |
| `HeliosTooltip` | hints and tab captions | `.tab-caption` | `createTooltipManager` |
| `HeliosNotice` | status message | `#notice` | |

### 5.5 Docks (`components/docks`)

| Component | Purpose | From | Replaces |
| --- | --- | --- | --- |
| `ArrangementModel` | layout state and operations | `place`, `arrangeSnapshot`, `restore` in `studio.js` | `PanelManager` state, `docking.js` |
| `HeliosDock` | left and right columns | `#left`, `#right` | `.helios-ui-dock--left` and `--right` |
| `HeliosDockRow` | top and bottom rows | `#top`, `#bottom`, `dock-slots.js`, `horizontal-panels.css` | none (disabled today) |
| `HeliosDockResizer` | dividers with keyboard support | `dock-resize.js` | resize handle, `resize.js` |
| `HeliosRowEnds` | which dock wins a corner | `row-ends.js` | |
| `DockDrag`, `HeliosDockGuide` | drag to dock, edge push, markers, preview | `panel-drag.js` | drag and reorder in `PanelManager` |

### 5.6 Bars (`components/bars`)

| Component | Purpose | From | Replaces |
| --- | --- | --- | --- |
| `HeliosToolbar` | generic toolbar, horizontal or vertical | | |
| `HeliosCanvasToolbar` | the L: edit row, view column, corner mark, selection chip, 2D/3D menu | `canvas-tools.js` | `quickControls` in `Helios.js` |
| `HeliosNavigationRail` | panel launcher; a strip on phones | `#library`, `#nav` | fullscreen panel navigation, dock side toggle |
| `HeliosStatusBar` | counts, selection, save state | `#context`, `#save` | stat chips, sync status |

### 5.7 Data and charts (`components/data`, `components/charts`)

| Component | Purpose | From | Replaces |
| --- | --- | --- | --- |
| `HeliosDataTable` with `TableWindow` and `NetworkTableSource` | virtual rows over WASM buffers, search, selection | `data-table.js` | none |
| `HeliosAttributeList` | attributes with type, dimension, samples | `network-views.js` | Data, Attributes tab |
| `HeliosInspectorGrid` | selected element or mixed values, editable | `network-views.js` | `InspectorPanel` |
| `HeliosRuleBuilder` | attribute rules for selection and filters | `ruleBuilder` | `AttributeRuleEditor` |
| `HeliosAttributePicker` | attribute select with field colours | `fields.js` | attribute selects |
| `HeliosHistogram`, `HeliosDistribution`, `HeliosProfileChart`, `HeliosCommunityChart` | result charts | `analysis-results.js` | mapper distributions, metric outputs |
| `HeliosTrace` | small time series | temperature trace | `buildSparklinePath` |

### 5.8 Editors (`components/editors`)

| Component | Purpose | From | Replaces |
| --- | --- | --- | --- |
| `HeliosPalettePicker` | searchable palettes and colormaps | `palette-picker.js` | `ColormapPickerControl` |
| `HeliosDirectionGlobe` | unit vector on a globe, light and axis modes | `light-direction.js`, `orbit-globe.js` | `LightDirectionControl`, orbit axis pad |
| `HeliosMappingBoard` with `MappingCords` | attributes and channels joined by cables | `mapping-board.js`, `mapping-cords.js` | channel select |
| `HeliosChannelEditor` | one channel's mapper | `mapping()` in `style-views.js` | `MappersPanel` editors |
| `HeliosAssignmentTable` | discrete assignments | category editors | `DiscreteAssignmentTable` |
| `HeliosLayoutMonitor` | run state, pause, reheat, temperature | `LayoutMonitor` | layout status sparkline |

### 5.9 Views (`views`)

| Id | Name | Tabs | Sections that detach | Absorbs | Engine side |
| --- | --- | --- | --- | --- | --- |
| `workspace` | Workspace | Overview, Import, History | | Session tab, resume prompt | `helios.storage` |
| `data` | Network data | Network, Nodes, Edges, Attributes | | Data: stats, attributes | network API |
| `inspect` | Inspect & select | Inspector, Selection, Filters, Interaction styles | Filters | Inspector, Selection, Filter | selection, hover and filter behaviors |
| `analyze` | Analyze | Analysis | | Metrics | network measures |
| `mapping` | Mapping & style | Nodes, Edges, Labels, Density, Legends | Legends | Mappers, Legends, Scene labels | mappers, labels and legends behaviors |
| `layout` | Layout | Layout | | Layout | `LayoutBehavior` |
| `scene` | Scene & effects | Scene, Camera, Rendering | Shading, Ambient occlusion, Camera | Scene, Camera | `AppearanceBehavior`, camera controls |
| `export` | Export | Figure, Network, Workspace | | Data: figure, network save | `ExporterBehavior`, storage |
| `debug` | Diagnostics | | | Debug | `debugStats`. In the detail files this is a fold of the History tab of `workspace`, not a view of its own; `ui.open('debug')` opens it ([11](11_views_project_and_data.md)). |

The prototype ids `explore`, `style`, `motion` and `output` become `inspect`, `mapping`, `layout` and `export`, so ids match the names.

### 5.10 Shell (`workspace`)

`HeliosWorkspace` is the root element. `HeliosUI` is the class a host constructs. Presets, named arrangements (Explore, Inspect data, Design a figure, Reset, Undo), commands and the document views complete it.

---

## 6. Feature parity

### 6.1 In the current UI and missing from the prototype

These have to be built during the port.

- Light theme, and switching with Helios auto-theme.
- Hints on controls, from the state entry's description.
- Panel collapse, which downstream panels use.
- Mid-width layout: side docks merged onto one side, with a side switch.
- The panel fading while a control is being adjusted on a phone, so the graph stays visible.
- Marks at tab, section and panel level, including the partial state.
- Mapper engine wiring: constant, passthrough, node to edge, linear, colormap, categorical and custom mappers; transforms; domains with a histogram; clamps; assignment tables; edge endpoint modes; label channels; position.
- Density: comparison, log ratio, z-score, support, focus, palette filter.
- Legends: the click action, titles and placements exist in the engine and have no control in the 0.12 interface either ([12, section 2.6](12_views_appearance_and_output.md)); the new Legends tab adds the click action and leaves the other two to code.
- Selection styles per state (selected, hover, highlight, others): size, opacity gain, outline, tint, blend, discard, visibility boost, automatic colour.
- Hover label source. Saving a selection under a new name.
- Filters: category checklist with counts, minimum component size, render or layout scope.
- Metrics: the advanced parameters (iterations, tolerance, chunking, timeouts, encodings).
- Figure export: presets, custom size, supersampling, frame, alpha, legend scale, SVG content and its warnings, throttled preview.
- Network files: formats, base name, the GML and GT warning, sync status, automatic sync, the open and replace confirmations.
- Sessions: resume prompt and chooser, session list with delete.
- Debug counters.
- Options: `container`, `layerName`, `allowDrag`, `labelColumn`, `persistenceIndicators`, `interface` breakpoints.

### 6.2 Prototype settings and their state keys

| Prototype settings | Bound today | State keys to use | Work |
| --- | --- | --- | --- |
| Scene: dimension, background, blend, shading, occlusion, rendering | yes, by accessor | `scene.dimension`, `behaviors.appearance.*` | bind by key |
| Camera | yes | `camera.controls.*`, `camera.pose` | bind by key |
| Layout parameters, run state, pause on input | yes | `behaviors.layout.layoutType`, `.parameters`, `.pauseOnInteraction`, `.running` | bind by key; rows come from the layout descriptor |
| Labels: visibility | yes | `behaviors.labels.mode` | bind by key |
| Labels: source, budget, typography | no | `behaviors.labels.*` | bind by key |
| Node scale, edge geometry, arrowheads | no | `behaviors.appearance.nodeSizeScale`, `edgeRouting`, `edgeArrowHead` and their siblings | bind by key; all are registered |
| Mapping editor, all channels | no | the channel model over `MappersBehavior` | wire (phase 8) |
| Density | on/off only | `density.*`, to register (C5d): the engine does not persist these options today | register, then bind |
| Legends | on/off only | `behaviors.legends.*` | bind by key |
| Emphasis styles | no | `behaviors.hover.*` and the ten state styles, to register (C5c) | register, then bind |
| Filters, selection rules | yes | `behaviors.filters.*`, `behaviors.selection.*` | bind by key |
| Figure options | yes | `behaviors.exporter.*`, to register (C5e) | register, then bind |
| Analysis parameters | yes | interface state `analysis.metric`, `analysis.<method>.<key>`, `analysis.lastRun` | kept per session by the settings store |
| Interface theme | no | `ui.theme` | bind by key |

### 6.3 The automated gate

A test lists every entry of `helios.states` that carries UI metadata and fails if a key is neither declared by a registered view nor on a short list of intentionally hidden keys. Removing the old UI is blocked until it passes.

---

## 7. Changes needed in the core

| # | Change | Why |
| --- | --- | --- |
| C1 | Move the quick controls out of `Helios.js`. The `quickControls` option creates `HeliosCanvasToolbar`. | One toolbar, themed and extensible like the rest. Removes about 550 lines and a private stylesheet from the core. |
| C2 | Give the interface a public host interface in place of private members: confirmation hooks for loading a network and for leaving an unsynced session, the last loaded file's name and format, the theme defaults. | `HeliosUI` reads or installs about a dozen `_private` members today. |
| C3 | Move `shallowCloneChannelConfig` from `src/ui/utils` into `src/behaviors`. | `MappersBehavior` imports from the UI, the wrong direction. |
| C4 | `InterfaceBehavior` takes a height and a container size. | Phone layout in short windows and in small embeds. |
| C5 | A state metadata audit, in five parts: ranges and controllers on existing entries; `editing.enabled` and the interaction render order; the hover settings and the ten state styles; the density options and the legend click action; the figure options. | D6. Detail in [17, section 3](17_phases_and_tasks.md#3-engine-changes). |
| C6 | Update `createDefaultUIState` and the `uiState` payload for the new arrangement, reading the old shape. | Saved sessions keep opening. |
| C7 | A public accessor for the camera basis vectors. | The camera view reads `h.renderer.camera` internals. |
| C8 | Move the file-drop overlay styles into the core. | They live in the UI stylesheet that will be deleted. |
| C9 | Deprecate the 0.12 accessor-based binding plumbing (`ui:binding-change`, `UI_BINDINGS` and `bindHeliosAccessor`) at the switch; remove it in 1.0. Binding itself stays: every control binds to a `helios.states` key (section 4). | State keys do the same job with one mechanism. They cannot leave at the switch: the deprecated layer and `helios-mac` use them (D3). |
| C10 | `registerColormap(key, descriptor)`. | A host can add a palette. |
| C11 | An optional `group` on the bindings of a layout descriptor. | The Layout view groups parameters without matching labels. |
| C12 | Sessions keep an explicit save apart from the autosaved draft, and optionally the previous explicit save. | "Saved", "Draft" and "Restore last save" need it. |
| C13 | The new toolbar keeps the `.helios-quick-controls` class and `data-helios-quick-control` for one release. | Host styles and the library's own tests select by them. Part of C1. |

Each change lands with the phase that needs it and brings its own tests. None of them touches the native (C) code.

---

## 8. Testing

Detail: [16_testing.md](16_testing.md). It supersedes this section where they differ.

| Kind | Where | What |
| --- | --- | --- |
| Unit, Node | `tests/ui-*.test.js` | arrangement model, table window, slider scales, tab overflow, cable physics, theme resolution and contrast, registries, controller resolution, state binding against `MemorySettings` and a real `HeliosStateManager` |
| Component, Playwright | `tests/ui-*.spec.js` on `tests/fixtures/ui-gallery.html` | each component alone: geometry, keyboard, roles and names, every theme, phone size. Chromium, WebKit and Firefox, plus Chromium with classic scrollbars |
| Integration, Playwright | the app with the new shell | the 27 Studio scripts and the 23 current UI specs, ported |
| Source guards, Node | `tests/ui-source-rules.test.js` | no colour literal in a stylesheet; no `document.getElementById`, `document.body` or bare `window.addEventListener` outside `core/`; no `customElements.define` outside `core/define.js`; one element class per file; every component exported and present in the gallery |
| Parity | section 6.3 | every state key has a control |
| Types | `npm run types:check` | the declarations build from JSDoc |
| Performance | `scripts/performance` | time to interactive with the shell; frame time with docks open and closed on the million-node case; the table renders fewer than 30 rows and reads buffers a bounded number of times |

Conventions:

- The repository prefers tolerant checks, so tests assert alignment, spans, roles and state. They do not compare screenshots.
- Existing `data-testid` values move to the equivalent new control. About 58 are used by current specs.
- New hooks are roles and names first, then `data-helios-panel`, `data-dock` and `data-tab`. They are documented as a contract.
- A test loads two copies of the bundle on one page.
- A test mounts two workspaces on one page with different themes.

Definition of done for a component:

- its own class file and stylesheet file
- JSDoc marked `@public`
- a gallery entry
- a unit test for its logic and a browser test for its behaviour in three engines
- keyboard operation and ARIA roles
- tokens only, copy from the strings catalogue, no global lookup
- a line in `CHANGES.md` when users can see the change

---

## 9. Documentation and types

- `docs/UI.md` becomes `docs/ui/`: overview, quick start, theming, extending (panels, tools, methods, controls), embedding, accessibility, test hooks, and migrating from the 0.12 UI.
- The component reference is generated from JSDoc by the pipeline that already builds the API pages on heliosweb.io.
- `docs/ui-gallery/` is the live gallery. It ships in the package. Publishing it on dev.heliosweb.io needs one copy step in `heliosweb-dev/package_app.py`.
- `extensions.md` moves into `docs/ui/extending.md` and stays executable by a test.
- The design notebook and the interface audit stay in `heliosweb-dev` as history, linked from the new docs.
- `src/index.d.ts` is generated. The new entry needs its own declaration output from `scripts/generate-types.mjs`.

---

## 10. Phases

Detail, with tasks: [17_phases_and_tasks.md](17_phases_and_tasks.md).

Sizes count reviewable changes: S is up to 3, M is 4 to 8, L is 9 to 15, XL is more than 15. Phases 7 to 10 can run side by side after phase 6, because they touch separate folders.

```
0 ── 1 ── 2 ── 3 ── 4 ── 6 ──┬── 7 ──┐
               └── 5 ────┘   ├── 8 ──┤
                             ├── 9 ──┼── 11 ── 12
                             └── 10 ─┘
```

### Phase 0: prepare (S)

- Bring the local checkout to `origin/dev`. Confirm the decisions in section 3.
- Create the folders, `src/ui/index.js`, the second build entry and the `./ui` export.
- Create the gallery page, the test fixture, the browser test projects and the source-rule test.
- Write the parity list (section 6) as a fixture the parity test reads.
- **Done when** an empty element built on a stub base class renders in the gallery in three engines and the package builds with both entries.

### Phase 1: core and themes (M)

- `HeliosElement`, properties, `define`, context and `<helios-scope>`, styles, ids, strings, icons, focus, pointer, overlay, layout mode, timing, registry.
- Tokens, the dark theme taken from the prototype, a first light theme (D9), high contrast, `ThemeManager`, surface material, density.
- **Tests:** unit tests for each core module; the two-copies test; the contrast test; the gallery token page.
- **Done when** the source-rule test passes on the new tree and a host can define and apply a theme to a subtree.

### Phase 2: controls and settings (L)

- Every control in 5.1, the setting structure in 5.2, `SettingsStore`, `HeliosStatesStore`, `MemorySettings`, `controllerResolver`, the builder.
- The direction globe and the palette picker (5.8), which are controls.
- **Ported tests:** `setting-marks`, `light-direction`, `camera-orbit` (globe parts), `mapping-layers` (segment focus), the column checks of `layout-monitor`; the unit tests for toggle, segmented, log slider and colormap preview.
- **Done when** a gallery page bound to a real Helios instance renders every state entry that has a controller, and a test round-trips each one: set, mark shown, reset, mark gone.
- Measure the size of both bundles and set a budget.

### Phase 3: panels, windows and overlays (L)

- Everything in 5.3 and 5.4.
- `ui.createPanel` on the new components, without docking.
- **Ported tests:** `adaptive-tabs`, `scroll-hints`, `inner-scroll`, `float-fit`, `phone-sheet`, `studio-panel`.
- **Done when** the builder-skill template runs on the new panel in a branch. That is the first check of the small-host case.

### Phase 4: docking and arrangement (L)

- Everything in 5.5, the insets reported to Helios, layout modes through `InterfaceBehavior` (C4), the arrangement stored at `ui.arrangement` (C6), the named arrangements with undo.
- **Ported tests:** `dock-geometry`, `dock-push`, `dock-stability`, `row-ends`, `horizontal-panels`; `ui-docking` and `ui-resize` keep passing unchanged; `interfaceMobileUi` is replaced by the checks of the sheet and of the layout mode.
- **Done when** an arrangement survives a reload through a session, and frame time with docks open matches docks closed on the million-node case.

### Phase 5: bars and commands (M)

- Everything in 5.6, the tools registry, the commands registry with shortcuts, configurable links in the corner menu.
- C1: the `quickControls` option creates the new toolbar. The old toolbar code leaves `Helios.js`.
- **Ported tests:** `dimension-tool`, `network-overview`, the toolbar parts of the smoke test, and the toolbar and editing-tool specs already in `helios-web`.
- **Done when** the current app, still on the old panels, runs with the new toolbar and no test changes behaviour. This is the first piece users see.

### Phase 6: shell and first views (L)

- `HeliosWorkspace`, the new `HeliosUI`, presets, built-in registration.
- The app gains `?interface=studio` on the `dev` branch. For embeds, `Helios({ ui: { preset: 'studio' } })` selects the new shell. Until the switch in phase 11, a call without `preset` creates the old UI.
- Views whose settings already have state keys: `scene` (Scene, Camera, Rendering), `layout` with its monitor, and the label and legend settings.
- **Review gate**, taken from the workspace plan:
  1. Save, close and reopen, then compare the view and the selection.
  2. Switch arrangements while a GPU layout runs and a node is selected.
  3. Run on WebGPU and WebGL2.
  4. Compare frame time and memory with the current app on the million-node case.
  5. Mount one view in a headless embed with no shell.

### Phase 7: data, inspection, selection, filters (L)

- `data` and `inspect` views, the data table with a column chooser, the attribute list, the inspector grid with editing, the rule builder, saved selections, the category checklist, interaction styles wired to the selection and hover behaviors.
- **Ported tests:** `data-table`, `selection-filters`, `attribute-types`, `controls-filter`, `basic-selection-panel`.

### Phase 8: mapping (XL)

- The mapping board, the channel editor wired to `MappersBehavior`, the assignment table, density, label channels, legends, node scale and edge geometry.
- `MappersPanel.js` is the reference for engine behaviour. Each mapper type gets a test before its editor is written.
- **Ported tests:** `mapping-cables`, `mapping-connectors`, `mapping-layers`, the eight mapper specs, `density-map`, `legends-overlay`.

### Phase 9: analysis, export, import (L)

- The analysis registry with the seven built-in methods at full parameter parity, result charts, export of figures and networks, import from files, tables and generators, the open and replace confirmations (C2).
- **Ported tests:** `analysis`, the extension guide test, `docs-basic-metrics-panel`, `figure-export`, `figure-export-availability`, `network-io`.

### Phase 10: documents (L)

- `DocumentCatalog`, `SessionCatalog`, the library drawer, the home view, overview, history, the save indicator, the resume flow, the storage-off behaviour, the capability flags for desktop, Mac and widget.
- **Ported tests:** `workspace-navigation`, `interface-persistence`, `ui-responsiveness`.
- **Review gate:** aborted writes, quota errors, duplicate names, edits in two tabs, an embed with storage off.

### Phase 11: switch (M)

1. Parity test green. Manual pass against the interface audit.
2. Accessibility pass: keyboard only, a screen reader on the main flows, forced colours, reduced motion.
3. Full test matrix: unit, headless, headed and headed WebGPU.
4. The app defaults to the new shell. `ui: true` maps to it.
5. Add the deprecated layer (`src/ui/compat/`) and its tests, which run the 0.12 calls that downstream projects use.
6. Delete the old implementation: the current `HeliosUI.js`, `panels/`, `state/`, `style/`, `utils/`, `web-components/` and `panelIcons.js`. The old source paths stay as deprecated re-exports ([14, section 9](14_compatibility.md#9-control-factories-and-source-paths)). Apply C8. Mark the names of C9 deprecated.
7. Update the root exports, `publicApiSurface.test.js`, the generated declarations, the docs and `CHANGES.md`. Release 0.13.0.

### Phase 12: other projects (M)

Section 11. Most of it happens outside this repository and can start once 0.13 is published.

---

## 11. Projects that use the current UI

| Project | Depends on | Change |
| --- | --- | --- |
| `helios-web/docs/app` | `new HeliosUI`, nine `create*Panel` calls, `window.__heliosUI`, `window.__heliosSelectionPanel` | Rebuilt in phases 6 to 11. Keep `window.__heliosUI`. |
| `heliosweb.io` | `build_docs.py` rewrites one exact import line of the app; a validator checks `.helios-ui-panel[data-panel-id]`; a test looks for the string `HeliosUI`; API pages for the old classes; guides using `ui: { panels }` | Update the rewrite, the validator, the test, the reference list and the guides. |
| `heliosweb-dev` | `smoke.mjs` reads `__heliosSelectionPanel` and counts `helios-panel`; the panel study uses `panelManager` | Update the smoke test. Archive or port the panel study. Replace the Studio page with a redirect to the app after the switch. Move the deploy test list to `helios-web`. Publish the gallery. |
| `helios-cli` | the app's panel set with three `show*` flags | Move to `preset` and capabilities. |
| `helios-desktop` | reads `.helios-ui`, `data-theme` and seven `--helios-ui-*` variables for native dialogs | Names kept (D2). Verify its test. |
| `helios-mac` | the panel set; listens to `ui:binding-change`; build script copies from a path that no longer exists | Move to the new shell. Fix the path. |
| `helios-widget` | the `ui` option; CSS overriding `.helios-ui-*` with `!important`; an alias to a path that no longer exists | Use tokens or `isolate`. Fix the alias. |
| `helios-web-builder-skill` | teaches `HeliosUI`, `createPanel` and `.helios-ui-*` classes; two templates | Rewrite the references and templates. |
| About 12 standalone visualizations | `createPanel`; deep imports of `src/ui/controls/*`; class and variable overrides | Those pinned to a published version keep working. The four aliased to the monorepo source (`funding_viz`, `rogers_Viz`, `techbridge_viz`, `scientist_patients`) move to the public controls. |
| `helios-native` | lists `HeliosUI.js` in its parity matrix | Update the reference. |

---

## 12. Risks

| Risk | Response |
| --- | --- |
| The mapping editor is the largest piece, and its engine wiring exists only inside a 5,557-line panel. | Phase 8 starts from tests of each mapper type against `MappersBehavior`. The board and the editor come after. |
| Two interface systems in the source tree while the port is under way. | The new one has its own entry and folders. The old implementation is deleted at the switch, in the same release that makes the new one the default. |
| The deprecated layer cannot reproduce the old DOM. | CSS that targets `.helios-ui-*` classes and code that queries inside old panels stop matching. The migration guide lists each old class with its replacement, and the widget and the affected visualizations are fixed in phase 12. |
| Host CSS leaking into light-DOM components. | Single-class selectors beat element resets. `isolate` covers hostile pages. The widget is the test case. |
| Popover, container queries and `color-mix` set a browser floor. | Record the floor in the docs (Safari 17, Firefox 125, Chromium 114 or later). Test three engines on every component. |
| Settings without state keys delay views. | C5 is scheduled inside each view's phase. D6 keeps unbacked controls out. |
| Large graphs: tables and pickers reading attributes. | One adapter (`NetworkTableSource`) touches WASM buffers, always inside `withBufferAccess`, with the existing million-row test. |
| The prototype and the library drift apart. | D5. |
| Downstream projects break at the switch. | D3 keeps the 0.12 API working until 1.0. Section 11 is the checklist. |
| The light theme needs design judgment the prototype never exercised. | Draft it in phase 1 and review it in the gallery before any view depends on it. |

---

## 13. Earlier plans this one replaces

| Plan | Relation |
| --- | --- |
| [Optional controls interface](controls-interface-notes.md) | Realized by sections 4.5 to 4.8. Archive as superseded when phase 2 lands. |
| [Horizontal docking](horizontal_dock_layout_plan.md) | Superseded by phase 4, which ports the prototype's working top and bottom rows. |
| [Mapper editor](mapper_editor_plan.md) | Its remaining steps (rules editor, custom function editor) move into phase 8 or after the switch. |
| Network editing and area selection (on `origin/dev`) | Its toolbar becomes the tools registry in phase 5. |
| [A workspace for Helios](https://github.com/filipinascimento/heliosweb-dev/blob/main/concepts/workspace/plan.md) | This plan carries out its stages 2 to 4 and reuses its review gates. |
| [State and storage replacement](helios-state-storage-replacement.md) | Unchanged. This plan builds on it. |

---

## 14. Appendices

### A. Tokens

The complete list, with values for each theme, is in [02_themes_and_tokens.md](02_themes_and_tokens.md); old names are in its section 11. The table below is the first sketch and is kept for the mapping from the prototype's variable names.

Existing names, kept: `font`, `font-size`, `radius`, `gap`, `border`, `shadow`, `blur`, `z`, `label-col`, `rule-keyword-width`, `danger`, `status-success`, `status-running`, `status-error`, `status-info`, `accent`, `accent-hover`, `accent-active`, `accent-contrast`, `focus-ring`, `control-bg`, `control-bg-hover`, `control-border`, `bg`, `bg-solid`, `dock-fill`, `fg`, `muted`, `text`, `text-outline`, `slider-track`, `slider-track-h`, `slider-thumb`, `slider-fill`, `range2-thumb`, `range2-marker-w`, `left-dock-width`, `right-dock-width`. All carry the prefix `--helios-ui-`.

Prototype variables and their new names:

| Prototype | Library |
| --- | --- |
| `--surface` | `--helios-ui-bg-solid` |
| `--rule` | `--helios-ui-border` (confirm in phase 1 whether the existing token is a colour or a border shorthand) |
| `--muted`, `--accent` | `--helios-ui-muted`, `--helios-ui-accent` |
| `--cyan` | `--helios-ui-active` (new) |
| `--bright` | `--helios-ui-fg-strong` (new) |
| `--chrome`, `--chrome-line` | `--helios-ui-chrome`, `--helios-ui-chrome-border` (new) |
| `--touch-target`, `--touch-field` | `--helios-ui-touch-target`, `--helios-ui-touch-field` (new) |
| `--tool-size` | `--helios-ui-tool-size` (new; replaces `--helios-quick-size`) |
| `--studio-panel-blur`, `--studio-panel-opacity` | `--helios-ui-blur`, `--helios-ui-surface-opacity` (new) |
| `--slider-track`, `--slider-fill` | the existing slider tokens |
| `--scroll-hint-scrim`, `-chip`, `-ink` | `--helios-ui-scroll-hint-*` (new) |
| `--column-min` | `--helios-ui-column-min` (new) |
| `--socket`, `--wire`, `--field-color`, `--document-color` | component tokens of the mapping board, attribute picker and library |

The seven undefined variables listed in section 1 are fixed as their components are ported. The `--helios-quick-*` variables are removed with C1 and named in the migration guide.

### B. Old API to new API

The complete table is [14_compatibility.md](14_compatibility.md). This is its short form.

Every entry in the left column keeps working until 1.0 through the deprecated layer, apart from the `.helios-ui-*` class names. The right column is what new code should use.

| 0.12 | New |
| --- | --- |
| `new HeliosUI({ helios, theme, allowDrag })` | `new HeliosUI({ helios, theme, preset })`; dragging is a panel option |
| `ui.createPanel({ id, title, content, dock, position, width })` | same call, kept |
| `ui.createDemoPanel()` (deprecated, kept until 1.0) | panels `scene`, `data`, `export` |
| `ui.createMappersPanel()`, `createLegendsPanel()` | panel `mapping`; section `legends` |
| `ui.createLayoutPanel()`, `createCameraPanel()` | panel `layout`; section `camera` of `scene` |
| `ui.createFilterPanel()`, `createSelectionPanel()`, `createInspectorPanel()` | panel `inspect`; section `filters` |
| `ui.createMetricsPanel()`, `createDebugPanel()` | panels `analyze`, `debug` |
| `ui.bindHeliosAccessor(name, opts)`, `UIAttribute` | `<helios-setting key="...">` or `ui.settings` |
| `TabbedPanel`, `PanelStack` | tabs on a panel; `HeliosSettingGroup`, `HeliosDisclosure` |
| `createSliderRow`, `LogSliderControls`, `TwoHandleRange`, `createToggleControl`, `ColormapPickerControl` | `HeliosValueControl`, `HeliosInterval`, `HeliosSwitch`, `HeliosPalettePicker` |
| `createTooltipManager`, `createFpsThrottle` | `HeliosTooltip`, `core/timing.js` |
| `*_PANEL_SCHEMA`, `panelSchema*` helpers | kept; rendered by `HeliosSettingsView` |
| `defineHeliosWebComponents`, `ensureDefaultStyles` | `defineHeliosUI`; styles are adopted automatically |
| `ui.setTheme('light')`, `ui.toggleTheme()` | kept; `ui.theme` stays the theme name, a string |
| `.helios-ui-*` classes | `.helios-<component>` classes, listed per component |
| `--helios-ui-*` variables | kept |

### C. Panel names for `Helios({ ui: { panels } })`

With the mockup's own names added, in [14, section 6.2](14_compatibility.md#62-panel-names).

| Old name | Opens |
| --- | --- |
| `demo`, `scene` | `scene` |
| `data` | `data`, `export`, `workspace` |
| `mappers` | `mapping` |
| `legends` | section `legends` as its own panel |
| `layout` | `layout` |
| `camera` | section `camera` as its own panel |
| `filter`, `filters` | section `filters` as its own panel |
| `selection`, `inspector` | `inspect` |
| `metrics` | `analyze` |
| `debug` | `debug` |

### D. Defects found in the current UI while mapping it

Recorded here so they are not carried over. Each should be confirmed before it is cited elsewhere.

- `styles: null` does not disable stylesheet injection, although `docs/UI.md` says it does. Only `false` does.
- The session tab refers to a variable named `persistence` that is not declared. It throws when a storage manager lacks the session list methods.
- About 2,000 lines of `HeliosUI.js` after `createMappersPanel` returns look unreachable.
- `analysis.css` in the prototype draws borders with `--line`, which is never defined.

---

## 15. What the detail files changed

Found while writing the specifications against the mockup's source and the 0.12 source. Each is specified in the file named.

| Change | Where |
| --- | --- |
| Groups of settings have ids (`ui.group({ id, title }, ...)`, the `group-id` attribute), so a host can add to, hide or reorder parts of a built-in panel | [04, section 5](04_settings.md); [11, section 1](11_views_project_and_data.md#1-heliosview); [15, section 7](15_extending_and_reuse.md) |
| Eight built-in views, not nine: Diagnostics is a fold of the History tab of `workspace`, and `ui.open('debug')` opens it | [11, section 2](11_views_project_and_data.md#2-workspace-view-workspace) |
| `ui.open(id, { tab, pin, place, params })`: `params` reach the view (a channel, a fold to reveal) | [05, section 8](05_panels.md) |
| Views redraw for named reasons, at most once per frame, keeping scroll, open folds and focus; tabs have loading and error states | [11, section 1](11_views_project_and_data.md#1-heliosview) |
| A capability `network`, false in an empty workspace; an empty workspace with a welcome | [01, section 8.3](01_architecture.md#83-capabilities); [13, section 4](13_shell_and_documents.md#4-start-up-readiness-and-the-empty-workspace) |
| Registry collections `generators` and `presets`; commands `workspace.open`, `workspace.new`, `network.generate`, `network.import-tables` | [01, section 8](01_architecture.md#8-registries); [08, section 8](08_bars_and_tools.md#8-commands-and-shortcuts) |
| Workspace options `styles`, `marks`, `arrangeable`, `files`, `examples`, `mapping`, `shortcuts`, `storageKey` | [13, section 1](13_shell_and_documents.md#1-heliosui) |
| `ui.theme` stays a string, as the engine reads it; a theme is chosen with `ui.setTheme(name)` | [14, section 5](14_compatibility.md#5-members-of-heliosui) |
| The preset of a direct `new HeliosUI({ helios })` is settled at the end of the microtask queue: `panels` if a 0.12 factory was called, else `studio` | [14, section 2](14_compatibility.md#2-what-a-012-page-looks-like-after-the-switch) |
| The deprecated layer keeps the JavaScript contract and a short list of class names, not the DOM inside panels; the library's 55 interface tests are grouped into unchanged, locator-only ports and replaced | [14, sections 10 and 13](14_compatibility.md#13-the-librarys-own-tests) |
| Documents: a controller over a `DocumentCatalog`; save states with revisions; deleting a document; a notice in place of the resume prompt; the mockup's `.helios-workspace` files are read, never written | [13, sections 5 to 9](13_shell_and_documents.md#5-the-document-model) |
| Engine changes: C5 in five parts, C9 moved to 1.0, C10 to C13 added | section 7; [17, section 3](17_phases_and_tasks.md#3-engine-changes) |
| 792 numbered checks, each named in a test title; five generated test suites; size budgets measured against 0.12 | [16](16_testing.md) |
| Three earlier claims were wrong and are corrected in the detail files: the 0.12 interface has no control for legend titles or placements; the inspector has no placement rule (`inspectorPlacement.test.js` tests the edit tool); `ui:binding-change` cannot be retired at the switch | [12](12_views_appearance_and_output.md); [09](09_data_and_charts.md); [14, section 8](14_compatibility.md#8-state-helpers-and-binding-events) |
