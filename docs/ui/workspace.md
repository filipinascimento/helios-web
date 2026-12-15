# The workspace

`HeliosUI` is the object a host holds. It owns a registry, a settings store and a `<helios-workspace>` element: the root that every panel, window, menu and notice of the interface is shown in. Which parts the workspace has (the navigation rail, the docks, the canvas toolbar) is what its preset says.

```js
import { HeliosUI } from 'helios-web/ui';

const ui = new HeliosUI({ helios, preset: 'studio' });
await ui.ready;
ui.open('scene', { tab: 'camera' });
```

`new HeliosUI()` defines the library's elements and registers the built-in panels in the default registry, so a page that uses it needs no other set-up call.

## Where the workspace stands

- With a Helios instance and no `container`, the workspace is a layer of the instance, named `layerName` (`'ui'`), over its canvas.
- With `container`, it fills that element. The element must be positioned (`position: relative`) and have a size; the library warns once when it is not positioned.
- With neither, nothing is mounted: place `ui.element` yourself (with `isolate: true`, place `ui.isolationHost`).

With `isolate: true` the workspace stands in the open shadow root of one host element, `<div class="helios-ui-isolate">`, and the host goes where the workspace would go. See [Embedding in a page with hostile styles](#embedding-in-a-page-with-hostile-styles).

An instance has one interface. A second `HeliosUI` on the same instance with the same layer name throws; destroy the first, or give the second a `container`.

While the workspace is in the page it names the canvas the network is drawn in for assistive technology: the canvas of the instance has `role="img"` and the name "Network view" (the string `workspace.canvas`). Give the canvas your own `aria-label` (or `aria-labelledby`) before you create the interface to name it yourself, for example with the title of the network; the workspace keeps a name that is there, and takes off what it wrote when it is destroyed. Nothing the engine draws or hears changes.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `helios` | none | The Helios instance. Without it the interface keeps its settings in a `MemorySettings` store and shows panels in `container`. |
| `container` | a layer of `helios` | The element the workspace is mounted in. |
| `layerName` | `'ui'` | The engine layer the workspace is mounted in when there is no `container`. |
| `document` | the container's document | The document elements are created in. |
| `preset` | see [Presets](#presets) | `'studio'`, `'panels'`, `'viewer'`, `'none'`, a preset you registered, or a preset object. |
| `theme` | `'auto'` | A theme name, or `'auto'` (follows the system). See [Themes](themes.md). |
| `layout` | `'auto'` | `'desktop'` or `'phone'` forces a layout mode; `'auto'` follows the size of the workspace. |
| `arrangeable` | `true` | `false`: the user cannot move or resize panels. |
| `arrangement` | what the preset says | The arrangement of a workspace that has none yet, and what "Reset arrangement" returns to: an id (`'explore'`, `'inspect-data'`, `'design-figure'`, `'classic'`, or one you registered), or `{ panels: [{ key, dock }] }`. |
| `panels` | every panel (none for `viewer`) | The panel ids the rail lists and that may open, or `false` for none. A panel made with `createPanel` may always open. |
| `rail` | what the preset says | `true`, `false`, or `{ brand, panelFilter, actions, showStatus, label }`. See [The navigation rail](#the-navigation-rail). |
| `toolbar` | what the engine's `quickControls` option says | `false`, or `{ corner, chip, zoomFactor, reserveLegendSpace, rowTools, columnTools, label }`. See [The canvas toolbar](#the-canvas-toolbar). |
| `tools` | all groups | `{ edit, select, view, links }`: `false` leaves a group of the canvas toolbar out. |
| `shortcuts` | `'host'` for a layer, `'element'` in a container | Where command shortcuts are heard: `'host'`, `'element'`, `'document'`, `'workspace'`, or `false`. |
| `capabilities` | read from the instance | Capabilities to set over what the instance says: `{ files: false }`. |
| `registry` | a child of the default registry | A registry to use instead. |
| `strings` | none | Replacements for built-in strings: `{ 'panel.close': 'Dismiss {name}' }`. |
| `files` | the browser's file chooser and downloads | `{ open({ accept, purpose }), save(blob, name, { purpose }) }`. See [Documents](documents.md#files-and-host-hooks). |
| `documents` | what the preset says | `true`, a catalogue, or `{ catalog, drafts, confirmLeave, draftDelay }`; `false` for none. Without the option the `studio` has documents when the instance keeps a session of its own, and no other preset has. See [Documents](documents.md). |
| `examples` | none | Sample networks the document list offers. Read only with `documents`. |
| `storageKey` | `'helios-ui'` | The prefix of what the interface keeps in the browser outside the documents. |
| `isolate` | `false` | `true` puts the whole workspace in one open shadow root, on a host element that fills the container or is the engine layer. The page's style sheets do not reach the interface and its sheets do not reach the page. See [Embedding in a page with hostile styles](#embedding-in-a-page-with-hostile-styles). |

An option this version does not apply is named in one console warning, so that a host does not believe it took effect.

## Members

| Member | What it is |
| --- | --- |
| `element` | The `<helios-workspace>` element. |
| `ready` | A promise that settles when the workspace has built its parts, shown its arrangement and, with documents, opened the document to show. |
| `preset` | The preset in force, with every part filled in (a copy). |
| `helios`, `container`, `layerName` | The instance, the element the workspace is mounted in (with `isolate: true`, the element the isolation host stands in), the layer name. |
| `isolationHost` | With `isolate: true`, the `<div class="helios-ui-isolate">` whose open shadow root holds the workspace; `null` without the option. |
| `registry`, `panels`, `tools`, `commands`, `controls`, `components`, `analysis`, `generators`, `arrangements`, `themes`, `strings`, `icons` | The registry and its collections. See [Extending](extending.md#the-registry). |
| `shortcuts` | The shortcut bindings: `list()` gives every one, for a help view. |
| `capabilities` | What the instance and the host make possible. See [Capabilities](#capabilities). |
| `settings` | The settings store: over `helios.states`, or a `MemorySettings` without an instance. |
| `arrangement` | The `ArrangementModel`: which panels are open and where. |
| `documents` | The `DocumentController`, or `null` without the `documents` option and until `ready` settles. |
| `files` | The file service: `open({ accept, purpose })`, `save(blob, name, { purpose })`. |
| `surface` | The `SurfaceManager`: glass or solid surfaces. See [Themes](themes.md#surfaces). |
| `theme` | The theme in effect, never `'auto'`. |
| `canvasToolbar`, `navigationRail` | The `<helios-canvas-toolbar>` and `<helios-navigation-rail>` elements, or `null`. |
| `insets` | The room the interface covers at each edge of the canvas, in pixels. |
| `arrangeable` | Whether the user can move and resize panels. |
| `dialogs`, `menus` | `dialogs.confirm`, `dialogs.prompt`, `dialogs.open`, and `menus.open`. See [Notices, dialogs and menus](#notices-dialogs-and-menus). |

| Method | What it does |
| --- | --- |
| `open(id, { tab, pin, place, x, y, params })` | Opens a panel, or shows another tab of an open one. |
| `close(id)`, `toggle(id, options)`, `isOpen(id)` | Closes, toggles, asks. |
| `panel(id)` | The `helios-panel` element of an open panel. |
| `inspectField(scope, name)` | Opens Network data at its Attributes tab with one attribute chosen. |
| `mount(id, container, options)`, `unmount(id)` | Places a panel in an element of your page. See [Panels and views](panels-and-views.md#panels-outside-the-canvas). |
| `scope(target)` | Binds markup you wrote to this interface. |
| `mountTools(container, options)` | Places a toolbar of the registered tools in your page. |
| `arrange(idOrSpec)`, `resetArrangement()`, `openArrangeDialog(panelId?)` | Arrangements. See [Docks and arrangements](#docks-and-arrangements). |
| `setTheme(name, { source })`, `toggleTheme()` | Chooses a theme; switches between light and dark. |
| `notify(message, options)` | Shows a notice. |
| `setExtraInsets(insets)` | Adds room your own elements cover over the canvas. |
| `createPanel(options)` | Shows content of yours in a panel (kept from 0.12; see [Migrating](migrating.md#createpanel)). |
| `destroy()` | Removes the interface, its panels and its engine layer. |

## Presets

A preset says which parts the workspace has. Every option of the same name given to `HeliosUI` wins over the preset: `{ preset: 'studio', rail: false }` is the studio without a rail.

| Preset | Rail | Docks | Canvas toolbar | Panels | Arrangement | Shortcuts heard | Use |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `studio` | yes, with the status and the save state | yes | yes | all | `explore` (opens the "Mapping & style" panel) | anywhere in the page | The whole application. |
| `panels` | no | yes | yes | all, opened by code | none | inside the workspace and its canvas | Panels over the canvas, as a 0.12 embed. |
| `viewer` | no | (empty) | yes | none | none | inside the workspace | A figure with its toolbar. Give `panels: [...]` to allow some. |
| `none` | no | no | no | all, placed by you | none | none | Your layout, with `ui.mount`. An opened panel floats in a window. |

When you name no preset, the interface is `studio`, unless `createPanel`, `createTabbedPanel` or a 0.12 `create<Name>Panel` factory is called in the same task that constructs it, as a page written for 0.12 does: then it is `panels`. A `createPanel` call later, on such a `studio` workspace, opens the panel in that workspace and warns once. Name the preset to avoid the guess.

A preset is an object `{ id, frame, rail, docks, toolbar, status, documents, arrangement, panels, shortcuts }`; `frame: false` means no docks, rows or sheet. Pass one directly, or register it (see [Extending](extending.md#a-new-preset)):

```js
const ui = new HeliosUI({ helios, preset: { id: 'kiosk', rail: true, toolbar: false, panels: ['scene', 'layout'] } });
```

The `documents` part of a preset is read when the `documents` option is not given: a preset with `documents: true` (the `studio`) has documents when the instance keeps a session of its own (its option `session`). Give the `documents` option to decide it yourself.

## The navigation rail

The rail is a column at the start edge with one button per panel, grouped (`Project`, `Data`, `View`, `Output`, or a group of yours), then action buttons, then "Arrange workspace" and the status bar at its foot. On a phone it is a strip along the bottom.

```js
const ui = new HeliosUI({
  helios,
  rail: {
    brand: { icon: 'workspace', label: 'Lab' },
    panelFilter: (spec) => spec.id !== 'analyze',
    showStatus: true,
  },
});
```

- A panel whose `requires` names a missing capability other than `network` has no button. Panels that need a network are disabled while there is none.
- `actions` is a list of `{ id, command, icon, iconPath, label, shortLabel, requires }`. `RAIL_ACTIONS` is the default list (open and save network); pass `[...RAIL_ACTIONS, mine]` to add one.
- Pressing a button dispatches `helios-rail-select` (`{ kind, id, tab, spec }`, cancelable) and then runs `panel.open` with `focus: true`, the action's command, or `arrange.open`. Cancel the event to show panels somewhere else.
- Keyboard focus follows the panel: a panel opened from the rail takes it (its selected tab, which a screen reader says with the panel's name); a panel that is closed while it has focus gives it back to its button in the rail; a panel opened from inside another in its place (Enter on a row of the data table opens the Inspector) takes it.
- The rail has one width, the narrow column with a short name under each icon. It has no wider form.
- The status bar at the foot draws its save item. The counts and the selection are not drawn in the rail or in the phone strip and are still announced: the bar is `compact` there, which keeps them in the page as a polite live region, so a screen reader hears "3 selected" once in every layout. The save item's accessible name is the word it shows and then the action ("Unsaved. Save workspace"), and its description has the time of the last save and the shortcut.
- The workspace switch (see [Documents](documents.md#the-workspace-switch-list-and-manage-dialog)) stands in the rail while the workspace has documents.

## Docks and arrangements

Panels stand in six places, called docks: `left` and `right` (columns beside the graph), `top` and `bottom` (rows above and below it), `float` (windows), and `external` (an element of your page, through `ui.mount`). On a phone every panel is shown in a bottom sheet, one at a time.

```js
ui.open('mapping', { place: 'left', pin: true });
ui.open('data', { tab: 'nodes', place: 'bottom' });
ui.open('layout', { place: 'float', x: 40, y: 40 });
```

- A panel opens where the user last left it, else in `place`, else in the right dock.
- **Links keep what is open.** A control inside one panel that leads to another (an attribute's name in the Inspector, "Map to node color", the selection chip of the canvas toolbar) runs `panel.open` with `keep: true`: the panel the link is in stays open, the target opens where it was saved (docked, if it was docked) or stays where it is when it is open already, is scrolled into view, and is outlined for about a second (`HeliosPanel.flash()`, the attribute `data-flash`). The rail does not pass `keep`: a panel opened from the rail takes the place of the panels that are not pinned. From code: `ui.open(id, { keep: true, highlight: true })`.
- Opening a panel closes the open panels that are not pinned. `pin: true` keeps it open when others open.
- The user drags a panel by its header to another dock, resizes docks with the dividers, and uses the arrange button of a panel (or "Arrange workspace") for the same with the keyboard.
- `arrangeable: false` takes the dividers, the drag handles and the arrange buttons away.

`ui.arrangement` is the model the page is drawn from. `open`, `close`, `move`, `reorder`, `resizeSide`, `resizeRow`, `resizeWindow`, `setPinned`, `setCollapsed`, `setTab`, `apply`, `undo`, `snapshot` and `restore` are its operations; `subscribe(listener)` follows it. With a settings store the arrangement is kept in the key `ui.arrangement`, so a session carries it.

### Named arrangements

An arrangement is a set of panels in places, applied in one step.

| Id | Name | Panels |
| --- | --- | --- |
| `explore` | Explore | `mapping` (Nodes tab) on the right |
| `inspect-data` | Inspect data | `data` (Nodes tab) in the bottom row, `inspect` on the right |
| `design-figure` | Design a figure | `mapping` (Nodes tab) on the left, `export` (Figure tab) on the right |

```js
ui.arrange('inspect-data');
ui.arrangements.register({
  id: 'lab.compare',
  name: 'Compare',
  caption: 'Table below the graph',
  panels: [{ key: 'data', dock: 'bottom', tab: 'nodes' }, { key: 'analyze', dock: 'right' }],
});
ui.arrange('lab.compare');
ui.arrangement.undo();          // back to what was there before
ui.resetArrangement();          // the default arrangement, with default widths and heights
```

A panel of an arrangement is `{ key, dock, tab?, width?, pinned? }`, where `dock` is one of `left`, `right`, `top`, `bottom`, `float`. An arrangement that names a place that does not exist is refused when it is registered. Registered arrangements are listed in the "Arrange workspace" dialog, yours first. Replace a built-in one with `ui.arrangements.set({ id: 'explore', ... })`.

## The canvas toolbar

The canvas toolbar stands over the graph: a row with the edit and select tools at the top left, a column with the view tools at the right, a corner button that shows a list of links, and a chip "Inspect N" under the row while something is selected.

| Group | Tools (ids) |
| --- | --- |
| `edit` | `edit.delete`, `edit.add-node`, `edit.add-edge` |
| `select` | `select.lasso`, `select.rectangle`, `select.move`, `select.pointer` |
| `view` | `view.dimension`, `view.fit`, `view.layout`, `view.zoom-in`, `view.zoom-out` |

```js
const ui = new HeliosUI({
  helios,
  toolbar: { zoomFactor: 1.5, chip: false, corner: false },
  tools: { edit: false },
});
```

- `toolbar` options: `corner` (`false`, or `{ label, icon, menuLabel, items }` for your own links; with an action among the items it is the button of a menu), `chip`, `zoomFactor`, `reserveLegendSpace`, `rowTools` and `columnTools` (lists of groups), `label`.
- `tools: { edit, select, view, links }` says the same in groups; `toolbar` comes first where both speak.
- Without a `toolbar` option the interface follows the engine's `quickControls` option: `quickControls: false` means no toolbar, and its `autoFit`, `layout` and `zoom` parts remove those tools.
- While the workspace shows its toolbar, the engine shows none of its own. With `toolbar: false` the engine keeps its own toolbar.
- Pressing the chip dispatches `helios-inspect` (`{ nodes, edges }`, cancelable) and then opens the Inspector.
- The toolbar is one stop in the Tab order. The arrow keys move along the row and the column and around the corner; Home and End go to the first and the last tool of the arm that has focus. From the corner, which joins the two arms, Home goes to the first tool of the row and End to the last of the column.
- `ui.mountTools(element, { groups, ids, orientation, label, overflow, size, material, options })` places a `<helios-toolbar>` of the same tools in your page.

Add a tool with `ui.tools.register(spec)` (see [Extending](extending.md#a-new-tool)). Replace the toolbar class with `ui.components.set('canvas-toolbar', MyToolbar)`.

## Commands and shortcuts

A command is a named action. A tool, a button, a menu item and a shortcut run commands, so one action has one implementation and one rule for when it is enabled. Each workspace has its own commands, bound to its instance, its arrangement and its panels.

```js
ui.commands.register({
  id: 'lab.snapshot',
  label: 'Save a snapshot',
  shortcut: 'Mod+Shift+S',
  enabled: () => helios.network != null,
  run: () => console.log('snapshot'),
});
await ui.commands.run('lab.snapshot');
ui.commands.enabled('selection.delete');   // false when nothing is selected
ui.commands.refresh();                     // ask buttons to read `enabled` again
```

`Mod` is Ctrl, or Cmd on a Mac. A command that throws is reported as an error notice, and `run` rejects. `ui.commands.onError(listener)` hears failures.

| Command | Shortcut | What it does |
| --- | --- | --- |
| `panel.open` | | Opens a panel: the argument is an id, or `{ id, tab, focus, keep }`. With `focus: true` keyboard focus moves into the panel. With `keep: true`, which a link inside a panel passes, the open panels stay open and the target is outlined for a moment where it stands. |
| `panel.next`, `panel.previous` | F6, Shift+F6 | Moves the focus to the next or previous open panel. |
| `arrange.open`, `arrange.reset`, `arrange.undo` | | The "Arrange workspace" dialog; reset; undo the last arrangement. |
| `view.fit`, `view.zoom-in`, `view.zoom-out` | | Frames the graph; zooms. |
| `view.layout-toggle` | | Starts or stops the layout. |
| `view.dimension` | | Switches between 2D and 3D. |
| `selection.clear` | Escape (over the canvas) | Clears the selection. |
| `selection.delete` | Delete, Backspace (over the canvas) | Removes the selected nodes and edges; asks first above 50 elements. |
| `network.open` | Mod+O | Opens a network file. |
| `network.save` | | Opens the Export panel at its Network tab. |
| `network.generate`, `network.import-tables` | | The "Generate network" and "Import tables" dialogs. |
| `workspace.save` | Mod+S | Saves the current document. |
| `workspace.open`, `workspace.new` | | Opens a workspace file as a new document; creates an empty document. |

Where shortcuts are heard is the option `shortcuts`. A shortcut is not heard while the focus is in a text field, a select, a slider or a list, unless it has the main modifier (`Mod+S`) or is a function key (`F6`). `ui.shortcuts.list()` gives every binding.

## Capabilities

Capabilities say what the instance and the host make possible. A panel, a tab, a tool, a rail action or a command whose `requires` names a missing capability is not shown or not enabled.

| Capability | True when |
| --- | --- |
| `helios` | The workspace has a Helios instance. |
| `network` | The instance shows a network (false while the workspace is [empty](documents.md#the-empty-workspace)). |
| `storage`, `sessions` | The instance has a storage that keeps sessions. |
| `editing` | The network can be edited (`helios.editing()`). |
| `selection` | The instance has the selection behavior. |
| `files` | The interface may open and save files. True unless the host turns it off. |
| `documents` | The workspace has a document model. |
| `sync` | The host provides it. False by default. |
| `export` | The instance has the exporter behavior. |
| `3d` | The instance is in 3D mode. |
| `debug` | The host sets it, or the engine for an interface it builds unless its option `debug` is `false`. With storage it shows the Diagnostics fold of the Workspace panel, as `documents` does. False by default. |

```js
ui.capabilities.has('editing');
ui.capabilities.set('files', false);    // hides what opens and saves files
const stop = ui.capabilities.subscribe(({ changed }) => console.log(changed));
```

The built-in capabilities follow the instance's events. `ui.capabilities.refresh()` reads again what has no event.

## Notices, dialogs and menus

```js
ui.notify('Removed 12 nodes', { kind: 'success', duration: 4000, action: { label: 'Undo', run: () => restore() } });

if (await ui.dialogs.confirm({ heading: 'Remove 12 nodes?', message: 'This cannot be undone.', danger: true })) {
  removeSelection();
}
const name = await ui.dialogs.prompt({ heading: 'Rename', label: 'Name', value: 'Untitled' });
const dialog = ui.dialogs.open({
  heading: 'About',
  body: 'Helios Web',
  actions: [{ id: 'ok', label: 'OK', variant: 'primary' }],
});
const value = await dialog.closed;

ui.menus.open(button, [
  { id: 'fit', label: 'Fit', command: 'view.fit' },
  { type: 'separator' },
  { id: 'help', label: 'Help', href: 'https://heliosweb.io' },
]);
```

Without a document model the workspace asks the engine's questions before a network replaces work that is not synced: it registers `helios.setHostHooks({ confirmNetworkLoad, confirmUnsyncedSession })` when it is built and releases them in `destroy()`, and the command `network.open` asks the same "Open Network" before its file chooser. With a document model nothing is asked: an opened network becomes a new document, and so does a file dropped on the canvas (the hook `openNetworkFile`). The Workspace view then also shows the session's "Auto sync network persistence" switch, its sync status and "Sync now" (see [documents](documents.md)); with documents, "Keep a local recovery draft" turns the engine's own autosave off and on.

One notice is shown at a time; a notice with the `id` of the one shown changes it in place. `kind` is `'info'`, `'success'`, `'warning'` or `'error'`. A notice is a polite live region (`status`), an error an `alert`, so a screen reader says it without moving the focus. A confirmation with `danger: true` is an `alertdialog`; every confirmation is described by its message. One modal dialog is shown at a time. Dialogs, menus and notices use the classes registered as `dialog`, `menu` and `notice`; replace one with `ui.components.set(role, Class)`.

## Layout modes

The workspace measures its own size, not the size of the page, so an embed gets the layout that fits it.

| Mode | When | What changes |
| --- | --- | --- |
| `desktop` | At least 801 by 501 pixels, or at least 1001 wide | Docks on four sides, windows. |
| `desktop`, narrow | Desktop and at most 1180 wide | A side dock takes at most 29% of the workspace. |
| `phone` | Otherwise | One panel at a time in a bottom sheet that the user drags between peek, half and tall; the rail is a strip along the bottom. |
| `phone`, landscape | Phone, wider than tall and at least 560 wide | The sheet is a column at the side. |

The workspace writes `data-layout` (`desktop` or `phone`), `data-narrow`, `data-landscape` and `data-touch` (a coarse pointer, or the phone mode) on itself, and dispatches `helios-layout-change` (`{ layout, previous }`). The option `layout` forces a mode. Moving between modes changes how panels are presented, not which are open.

## Insets

The interface tells the engine how much of each edge of the canvas its docks, rail and toolbar cover, so that legends and the fitted graph stay clear of them. `ui.insets` gives the last value; the workspace dispatches `helios-insets-change` (`{ insets }`). When elements of your page lie over the canvas, add their room with `ui.setExtraInsets({ left: 200 })`.

## Readiness and events

```js
const ui = new HeliosUI({ helios });
ui.addEventListener('helios-ui-ready', () => console.log('ready'));
await ui.ready;
```

| Event | On | Detail |
| --- | --- | --- |
| `helios-ui-ready` | `ui` and the workspace element | Once, when the workspace has built its parts and shown its arrangement. The element has `data-ready` from then on. |
| `helios-layout-change` | the workspace element | `{ layout, previous }` |
| `helios-insets-change` | the workspace element | `{ insets }` |
| `helios-empty-change` | the workspace element | `{ empty }`: see [Documents](documents.md#the-empty-workspace) |
| `helios-theme-change` | the workspace element | The theme in effect changed. |
| `helios-document-change`, `helios-save-state`, `helios-document-error` | `ui` and, bubbling, the workspace element | See [Documents](documents.md#events). |

With documents, `ui.ready` settles when the document to show is open. A start that fails shows the reason as a notice, sets `data-error` on the workspace and rejects `ui.ready`; the canvas keeps working.

## Embedding in a page with hostile styles

A page whose global rules aim at every element (`* { box-sizing: content-box; font: 20px serif }`, `button { all: unset }`) restyles the interface's elements as it restyles its own. `isolate: true` keeps them apart:

```js
const ui = new HeliosUI({ helios, preset: 'studio', isolate: true });
await ui.ready;
ui.isolationHost.shadowRoot.querySelector('helios-navigation-rail');
```

The workspace is put in the open shadow root of one host, `<div class="helios-ui-isolate">` (`ui.isolationHost`), and the host goes where the workspace would go: in `container`, or as the engine layer. The interface's sheets, the theme sheet among them, are adopted into the shadow root, so they do not reach the page; the one sheet adopted into the document gives the host its box (it fills the container and takes no presses), with one class, so a page rule can still place it. Menus, popovers, tooltips, dialogs, notices and the phone sheet are shown inside the shadow root, above the workspace; focus, Escape, light dismiss, the shortcuts and the drags work as without the option. The engine option `ui: { preset: 'studio', isolate: true }` passes the option on.

What the option costs:

- `document.querySelector` and the page's selectors no longer find the interface's elements. `ui.isolationHost.shadowRoot` reaches them; Playwright's locators and the accessibility tree go through an open shadow root.
- The page's style sheets do not style the interface, and no `::part` is offered. Custom properties still inherit through the host: a component token set on an ancestor (`#app { --helios-ui-tab-fg: #00d4ff }`) reaches the interface. The theme tokens (`--helios-ui-accent` and the others a theme declares) are set on the workspace by its theme, as without the option; a page rule could reach the workspace before, and cannot now, so change those with a theme (`defineTheme`, `ui.themes.register`).
- The element a 0.12 `createPanel` hands out as `panel.body`, and the content given to it, move into the shadow root with the panel: they still work, but a page style sheet written for them no longer applies.
- Panels placed in the page with `ui.mount`, `ui.scope` and `ui.mountTools` stand in the page, outside the shadow root, and adopt their sheets into the document there.
- The library declares no `@font-face` (its fonts are the system stacks of the theme), so no font is lost inside the shadow root. A host that sets `--helios-ui-font` to a web font declares that font in the document, where `@font-face` applies.

## Destroying

`ui.destroy()` removes the panels (calling `onDestroy` of each panel made with `createPanel`), the documents controller, the workspace element and its engine layer (with `isolate: true`, the isolation host), and puts back the content of elements bound with `ui.scope`. The engine is told that the interface covers nothing of the canvas.
