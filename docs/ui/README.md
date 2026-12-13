# Helios UI

`helios-web/ui` is the interface library of Helios Web: a set of web components (custom elements without shadow DOM), the panels that control a Helios instance, and the workspace shell that holds them. It replaces the `HeliosUI` class of 0.12, which the root entry `helios-web` still exports until the switch (see [Migrating from 0.12](migrating.md)).

Importing the library defines nothing and draws nothing. Elements are defined when a page calls `defineHeliosUI()`, when it defines single classes with `defineElement()`, or when the library creates an element itself.

```js
import { HeliosUI, defineHeliosUI, defineElement, HeliosSwitch } from 'helios-web/ui';
```

Every control edits one value. Bound to a state key of the engine (`key="behaviors.labels.mode"`), it reads the key, writes it as the user edits, follows changes made elsewhere, shows whether the value differs from its default, and is saved with the session like every other engine setting. No panel code reads or writes the engine directly for a setting.

## Three ways to use it

| Use | You write | You get |
| --- | --- | --- |
| The whole workspace | `new Helios(network, { ui: { preset: 'studio' } })`, or `new HeliosUI({ helios })` | A navigation rail, docks on four sides of the graph, a canvas toolbar, the built-in panels, commands and shortcuts, and (when you ask for them) saved workspaces. |
| Panels in your own layout | `ui.mount(id, element)`, or `<helios-scope>` with `<helios-panel view="…">` | The built-in panels, or your own, standing in elements of your page and bound to the same state. |
| Single controls and components | `defineHeliosUI()` or `defineElement(Class)`, then markup such as `<helios-setting key="…">` | One switch, one slider, one data table or one chart on any page, with or without a Helios instance. |

### Quick start: the whole workspace

Let the engine create the interface:

```js
import HeliosNetwork from 'helios-network';
import { Helios } from 'helios-web';

const network = await HeliosNetwork.create();
const helios = new Helios(network, {
  container: document.querySelector('#app'),
  ui: { preset: 'studio' },
});
await helios.ready;
helios.ui.open('scene');
```

A `ui` object with a `preset` loads the library on demand and keeps the interface as `helios.ui`. The other keys of the object are the options of `HeliosUI` (see [The workspace](workspace.md)). A `ui` option without `preset` still creates the 0.12 interface in this version.

Or create it yourself:

```js
import HeliosNetwork from 'helios-network';
import { Helios, colormaps } from 'helios-web';
import { HeliosUI, registerPalettes } from 'helios-web/ui';

const network = await HeliosNetwork.create();
const helios = new Helios(network, { container: document.querySelector('#app'), ui: false });
await helios.ready;

const ui = new HeliosUI({ helios, preset: 'studio', theme: 'dark' });
registerPalettes(colormaps, ui.registry);   // the colour maps the mapping editors offer
await ui.ready;
ui.open('mapping', { tab: 'nodes' });
```

### Quick start: panels in your own layout

```js
import { Helios } from 'helios-web';
import { HeliosUI } from 'helios-web/ui';

const helios = new Helios(network, { container: document.querySelector('#graph'), ui: false });
await helios.ready;

const ui = new HeliosUI({ helios, preset: 'none' });
const sidebar = document.querySelector('#sidebar');
ui.mount('scene', sidebar, { tab: 'camera' });
ui.mount('layout', sidebar, { collapsed: true });
ui.mount('mapping', sidebar, { section: 'legends', heading: 'Legend settings' });
ui.mountTools(document.querySelector('#tools'), { groups: ['view'] });
```

With `preset: 'none'` the workspace draws nothing over the canvas: no docks, no rail, no toolbar. A panel that code opens with `ui.open(id)` floats in a window. See [Panels and views](panels-and-views.md#panels-outside-the-canvas).

### Quick start: single controls

```html
<helios-scope id="controls" theme="light">
  <helios-setting key="behaviors.appearance.nodeSizeScale"></helios-setting>
  <helios-setting key="behaviors.legends.enabled"></helios-setting>
  <helios-switch key="behaviors.hover.nodeHover"></helios-switch>
</helios-scope>
```

```js
import { defineHeliosUI } from 'helios-web/ui';

defineHeliosUI();
document.querySelector('#controls').helios = helios;
```

The scope gives the elements inside it the Helios instance, a settings store over `helios.states`, a theme and the strings. Without an instance, give the scope a `MemorySettings` store instead (see [Settings and state](settings-and-state.md#without-a-helios-instance)). For a small bundle, define only the classes you use (see [Components](components.md#define-only-what-you-use)).

## Pages

| Page | What it covers |
| --- | --- |
| [The workspace](workspace.md) | `HeliosUI` options and members, presets, the rail, docks and arrangements, the canvas toolbar, commands and shortcuts, capabilities, notices and dialogs, layout modes, readiness and events. |
| [Panels and views](panels-and-views.md) | The built-in panels, opening a panel, a tab or a section, panels outside the canvas, writing a panel, subclassing a built-in view. |
| [Settings and state](settings-and-state.md) | State keys, settings stores, setting rows and marks, bound controls, schemas, persistence, a store of your own. |
| [Components](components.md) | The catalogue of elements by family, defining only what you use, sizes and touch. |
| [Themes and styling](themes.md) | Built-in themes, tokens, custom and per-scope themes, surfaces, styles of a custom component, icons and strings. |
| [Extending](extending.md) | `HeliosElement`, `HeliosControl`, new tools, commands, analysis methods, mapping methods, generators, arrangements and presets, the registry, the context protocol, the source rules. |
| [Documents](documents.md) | The document model, catalogues, the empty workspace, the workspace list and files. |
| [Migrating from 0.12](migrating.md) | What 0.12 code keeps doing, the new equivalent of each part, and the timeline. |

Design notes: the specification the library was built from is in [spec/README.md](spec/README.md).
