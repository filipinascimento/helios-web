# The Helios interface

The interface of Helios Web is the library `helios-web/ui`: web components (custom elements without shadow DOM), the panels that control a Helios instance, and the workspace that holds them over the canvas. Since 0.13 the engine builds it by default. The renderer itself stays free of interface code: the engine loads the library with `import()` when an instance asks for an interface.

This page is the entry point. The guides are under [`docs/ui/`](./ui/README.md).

## What the engine builds

The `ui` option of `Helios` says which interface an instance gets. The interface is `helios.ui` once `helios.ready` resolves.

| `ui` option | Interface |
| --- | --- |
| left out | The `studio` preset, unless the engine option `debug` is `false`; then none. |
| `true`, or an object without `preset` | The `studio` preset. |
| `{ preset: 'viewer' }`, `'panels'`, `'none'`, or a preset you registered | That preset. |
| `false` | None. The canvas toolbar follows the engine option `quickControls`. |

The other keys of a `ui` object are the options of `HeliosUI` (`theme`, `panels`, `layout`, `toolbar`, `documents`, `isolate`, …): see [The workspace](./ui/workspace.md#options). A preset that is not registered rejects `helios.ready` with an error that names the registered ones.

## Presets

| Preset | What it shows |
| --- | --- |
| `studio` | The whole application: a navigation rail with every panel, docks on four sides of the graph, the canvas toolbar, shortcuts heard anywhere in the page. It opens the Workspace panel. When the instance keeps a session of its own (its option `session`), the sessions are documents: a list of workspaces, a save state, "Save workspace". |
| `panels` | Docks and the canvas toolbar, no rail; panels are opened by code. Built by the engine, it shows the `classic` arrangement: the panels of the 0.12 interface in the two side docks. |
| `viewer` | The canvas toolbar only. `panels: [...]` allows some panels. |
| `none` | Nothing over the canvas: you place panels in your own layout with `ui.mount`. |

Every option given beside the preset wins over it: `{ preset: 'studio', rail: false }` is the studio without a rail. See [Presets](./ui/workspace.md#presets).

## A first example

```js
import HeliosNetwork from 'helios-network';
import { Helios } from 'helios-web';

const network = await HeliosNetwork.create();
const helios = new Helios(network, {
  container: document.querySelector('#app'),
  ui: { preset: 'studio', theme: 'dark' },
});
await helios.ready;

const ui = helios.ui;
ui.open('mapping', { tab: 'nodes' });   // a panel, at one of its tabs
ui.open('legends');                    // a section that opens as a panel of its own
ui.arrange('inspect-data');            // a named arrangement of panels
ui.setTheme('light');
```

The built-in panels are `workspace`, `data`, `inspect`, `analyze`, `mapping`, `layout`, `scene` and `export`; [Panels and views](./ui/panels-and-views.md#the-built-in-panels) lists their tabs and sections. Every row of a panel is bound to a state key of the engine (`helios.states`): it follows changes made from code, shows a setting mark when the key was set, and is saved with the session.

## WebXR

On a secure page, open **Scene & effects → Camera**. The panel offers **Enter VR**
and **Enter AR** for the immersive modes the browser reports as supported.
Allow the browser to start the session. Use the device's exit control to return.

The graph starts three metres ahead. Helios checks a sample of the active
3D layout once at entry and recentres and scales down a close-up when
needed. Moving away reduces stereo disparity using the headset's own eye
poses and projections. A 2D layout stays flat. To explore depth,
switch to 3D before entering. Both eyes use the running Helios renderer and
its graph layers, including mapped sizes, outlines, edge routing, decorations,
shading and filters. Running layouts keep moving and paused layouts stay
paused. Helios advances layout and interpolation once per XR frame so both
eyes see the same positions.
Helios uses the same GPU picking pipeline to select nodes and edges.
Page elements such as SVG labels, legends and panels stay on the desktop.

| Action | Gesture |
| --- | --- |
| Toggle a node or edge in the Helios selection | Point and briefly tap the controller trigger. With a tracked hand, extend your index finger to aim, then pinch twice quickly with that hand. |
| Grab and move | Hold a trigger or pinch. Up close, the graph follows your grip or the point between your fingertips. At a distance, the ray grabs at a fixed depth. |
| Move, rotate and resize together | Grab with both hands. Move either point while holding the other still, turn your wrists, or change the distance between your hands. Release one hand to keep moving with the other. |
| Hold like a physical object | Squeeze a controller grip to attach the network directly to that controller. Both grips can hold it together. |
| Bring closer or move away | With both hands released, push a thumbstick up to bring the network within reach or down to move it away. Zoom starts from the current distance to the viewer. Within 0.6 metres and beyond 18 metres the stick changes size instead of moving farther in that direction. Move the stick horizontally to turn. |

The hand pointer starts at the index fingertip and hides when the finger
curls or a grab begins. A double pinch uses the aim just before the first
pinch. A single pinch, a long press and a two-hand grab leave selection
unchanged. Helios smooths small movements of the grip and fingertips
without filtering the headset pose.

The grab points are fixed in the network's coordinate system. If the layout
is running, individual nodes continue to move within it. Pause the layout to
keep a particular node under your hand.

The transform is local to the session. Selection changes remain in Helios.
VR uses the Helios background. AR leaves the background transparent and places
the graph relative to the initial viewer pose, without detecting surfaces.

For your own control, call `helios.enterXR(mode)` directly from the user gesture
after `helios.ready`. The default mode is `'immersive-vr'`. The other accepted
value is `'immersive-ar'`. The package also exports these values as `XRMode.VR` and `XRMode.AR`. The promise resolves when the session ends and
rejects if the request is denied, the device is unavailable, a session is
already starting or active, or presentation fails. Destroying Helios also
ends the session. WebGL 2 draws into the headset framebuffer directly,
using a separate viewport for each eye.
With WebGPU, each completed eye image passes through a canvas texture into
the WebXR WebGL layer. Stereo rendering and presentation add work and the
achievable frame rate depends on the device.

```js
const mode = 'immersive-vr';
button.hidden = !(await navigator.xr?.isSessionSupported(mode));
button.addEventListener('click', async () => {
  try {
    await helios.enterXR(mode);
  } catch (error) {
    statusElement.textContent = error.message;
  }
});
```

## Creating the interface yourself

Pass `ui: false` to the engine and construct `HeliosUI` from `helios-web/ui`. With a `container` the workspace fills that element (it must be positioned and have a size); without one it is a layer of the instance over its canvas, named `layerName` (`'ui'`).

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
```

The engine registers its colour maps for an interface it builds; an interface you construct needs the `registerPalettes` line. Without a preset, `new HeliosUI({ helios })` is the `studio`, unless `createPanel` or a 0.12 factory is called in the task that constructs it: then it is `panels`. Name the preset to avoid the guess.

The workspace tells the instance how much of the canvas its docks cover (`ui.insets`); `ui.setExtraInsets({ left: 200 })` adds room that elements of your page cover. `ui.destroy()` removes the interface.

## Panels in your own layout

The panels can stand in elements of your page, beside the graph. They read and write the same state as a panel over the canvas, and the session carries the tab and the collapsed state of each:

```js
import { HeliosUI } from 'helios-web/ui';

const ui = new HeliosUI({ helios, preset: 'none' });
const sidebar = document.querySelector('#sidebar');
ui.mount('scene', sidebar);
ui.mount('layout', sidebar, { collapsed: true });
ui.mount('mapping', sidebar, { section: 'legends', heading: 'Legend settings' });
ui.mountTools(document.querySelector('#tools'), { groups: ['view'] });

// Markup of your own is bound the same way:
// <aside id="mine"><helios-setting key="behaviors.legends.enabled"></helios-setting></aside>
ui.scope(document.querySelector('#mine'));
```

`ui.mount(id, container, options)` takes `tab`, `section`, `actions`, `collapsible`, `collapsed`, `heading`, `header`, `width` and `material`. It throws when the panel requires something that is missing (a network, for the Layout panel), and the message names it. See [Panels outside the canvas](./ui/panels-and-views.md#panels-outside-the-canvas).

Single controls work on any page, with or without a Helios instance: `defineHeliosUI()`, then markup such as `<helios-setting key="…">` inside a `<helios-scope>`. See [Quick start: single controls](./ui/README.md#quick-start-single-controls) and [Components](./ui/components.md).

## A panel of your own

`createPanel` shows content of yours in a panel, pinned in the dock it names:

```js
const panel = ui.createPanel({ id: 'overview', title: 'Overview', content, dock: 'right', width: 312 });
panel.body.append(more);
// ... later
panel.destroy();
```

A registered panel is listed in the rail and has tabs, sections and a place in saved arrangements; see [Writing a panel](./ui/panels-and-views.md#writing-a-panel).

## Themes

The built-in themes are `dark`, `light` and `high-contrast`; `'auto'` (the default) follows the system. `ui.setTheme(name)` and `ui.toggleTheme()` change it, and `ui.theme` is the theme in effect. Every colour and size is a `--helios-ui-*` token; see [Themes and styling](./ui/themes.md).

## The guides

| Page | What it covers |
| --- | --- |
| [Helios UI](./ui/README.md) | The three ways to use the library, with a quick start for each. |
| [The workspace](./ui/workspace.md) | `HeliosUI` options and members, presets, the rail, docks and arrangements, the canvas toolbar, commands and shortcuts, capabilities, notices and dialogs, layout modes, embedding in a page with hostile styles. |
| [Panels and views](./ui/panels-and-views.md) | The built-in panels, opening a panel, a tab or a section, panels outside the canvas, writing a panel. |
| [Settings and state](./ui/settings-and-state.md) | State keys, settings stores, setting rows and marks, bound controls, schemas, persistence. |
| [Components](./ui/components.md) | The catalogue of elements by family. |
| [Themes and styling](./ui/themes.md) | Themes, tokens, per-scope themes, icons and strings. |
| [Extending](./ui/extending.md) | New elements, tools, commands, analysis and mapping methods, generators, arrangements and presets. |
| [Documents](./ui/documents.md) | The document model, catalogues, the workspace list and files. |
| [Migrating from 0.12](./ui/migrating.md) | What 0.12 code does in 0.13, and the new equivalent of each part. |

How the engine draws labels, legends and density, which several panels configure, is in the [main documentation](./README.md#labels).

## The 0.12 API

The `HeliosUI` of 0.12, with its panel factories (`createDemoPanel()`, `createCameraPanel()` and the others), `UIAttribute`, `TabbedPanel`, `PanelStack`, `defineHeliosWebComponents()` and `ensureDefaultStyles()`, is kept as a deprecated layer over the new library until 1.0. `helios-web` still exports these names; `HeliosUI` is the new class, and a 0.12 page that constructs it and calls its factories in the same task gets the `panels` preset with the panels it asked for. Each deprecated name logs one notice per page that names its replacement; `HeliosUI.deprecations = 'throw'` finds every old call in a test.

[Migrating from 0.12](./ui/migrating.md) maps every 0.12 option, member, factory, panel name and helper to its replacement, and lists what is not kept.
