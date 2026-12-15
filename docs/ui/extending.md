# Extending

The library is built from a few abstract classes and registries. A new control, panel, tool or method is a subclass or an entry of a registry, written the same way the built-in ones are. This page gives the standard way for each.

| To add | Write | Register with |
| --- | --- | --- |
| A component | a subclass of `HeliosElement` | `defineElement(Class)` |
| A control kind | a subclass of `HeliosControl` | `registry.controls.set(kind, Class)` |
| A panel | a render function, a schema, or a subclass of `HeliosView` | `registry.panels.register(spec or Class)`; see [Panels and views](panels-and-views.md#writing-a-panel) |
| A tool of the canvas toolbar | a tool spec | `registry.tools.register(spec)` |
| A command | a command spec | `ui.commands.register(spec)` |
| An analysis method | a method spec | `registry.analysis.register(spec)` or `registerAnalysisMethod(spec)` |
| A mapping method | a channel method spec | `registry.channelMethods.register(spec)` |
| A network generator | a generator spec | `registry.generators.register(spec)` |
| A named arrangement | an arrangement spec | `registry.arrangements.register(spec)` |
| A preset | a preset spec | `registry.presets.register(spec)` |
| A replacement of a built-in component | a subclass of it | `registry.components.set(role, Class)` or `registry.panels.set(ViewClass)` |

## `HeliosElement`

`HeliosElement` is the root of every component. A subclass declares `static tag`, `static styles` and `static properties`, builds its DOM once in `render()` and patches it in `update(changed)`.

```js
import { HeliosElement, followReasons, defineElement } from 'helios-web/ui';

class LabNetworkName extends HeliosElement {
  static tag = 'lab-network-name';

  static properties = {
    prefix: { type: String, default: 'Network' },
    highlight: { type: Boolean, default: false },
    extra: { type: Object, attribute: false, default: null },
  };

  render() {
    this.text = this.el('span', { class: 'lab-network-name__text' });
    this.button = this.el('button', { type: 'button', text: this.t('panel.close', { name: this.prefix }) });
    this.append(this.text, this.button);
    this.listen(this.button, 'click', () => this.emit('lab-dismiss', { prefix: this.prefix }));
  }

  connected() {
    followReasons(this.context('helios'), (reason) => {
      if (reason === 'network') this.requestUpdate();
    }, this.signal);
  }

  contextChanged(key) {
    if (key === 'helios') this.requestUpdate();
  }

  update(changed) {
    if (changed.has('highlight')) this.toggleAttribute('data-highlight', this.highlight);
    const helios = this.context('helios');
    this.text.textContent = `${this.prefix}: ${helios?.network ? 'open' : 'none'}`;
  }
}

defineElement(LabNetworkName);
```

| Member | Meaning |
| --- | --- |
| `static tag` | The custom element name. Required on every concrete class. |
| `static styles` | Style sheets made with `css`; a subclass's sheets are adopted after its parent's. See [Themes and styling](themes.md#styling-a-component-of-your-own). |
| `static properties` | Declarations merged with the parent's: `{ type, default, attribute, reflect, values, equals, convert }`. A scalar type (`String`, `Number`, `Boolean`) has an attribute in kebab case and reflects; `Object` and `Array` have none unless `attribute` names one. `convert(value, instance)` changes a value as it is set. |
| `render()` | Builds the DOM. Runs once, the first time the element is connected (or when `prepare()` is called earlier). |
| `update(changed)` | Patches the DOM after properties changed; `changed` maps each changed name to its previous value. Several changes in one task cause one update. `updateComplete` is a promise for it. |
| `connected()`, `disconnected()` | Run each time the element is attached or detached. |
| `signal` | Aborts when the element is detached: end everything the element started with it. |
| `listen(target, type, handler, options)` | `addEventListener` that is removed when the element is detached. Use it for listeners on `window`, `document` or the instance. |
| `emit(type, detail, { cancelable })` | Dispatches a bubbling `CustomEvent`; returns `false` when a cancelable event was cancelled. |
| `context(key)` | The value the nearest provider gives for a key; `contextChanged(key, value, previous)` is called when it changes. |
| `t(key, params)` | The text of a string key, from the catalogue of the scope. |
| `el(tagOrClass, props, ...children)` | Creates an element in this element's document. Pass a component class, not a `helios-…` tag string: the class is defined on first use. `props` takes `class`, `text`, `dataset`, `style`, `attrs`, `on`, `role`, `aria-*` and element properties. |
| `uid(suffix)` | An id unique to this element, for label references. |
| `contentRoot` | Where `el(Container, props, ...children)` appends children: the element, or a part of it. |

`createElement(document, tagOrClass, props, children)` is the same as `el` outside a component.

## A new control kind: `HeliosControl`

`HeliosControl` implements the binding to a settings key once, for every control. A subclass builds its DOM in `renderControl()`, patches it in `updateControl(changed)` and reports what the user did with `commit(value)`. It never dispatches `input` or `change` itself and never writes the store.

```js
import { HeliosControl, HeliosButton, defineElement } from 'helios-web/ui';

class LabStepper extends HeliosControl {
  static tag = 'lab-stepper';

  static properties = {
    value: { type: Number, default: 0 },
    step: { type: Number, default: 1 },
    min: { type: Number },
    max: { type: Number },
  };

  renderControl() {
    this.less = this.el(HeliosButton, { label: 'Less', variant: 'quiet', on: { click: () => this.commit(this.value - this.step) } });
    this.output = this.el('output');
    this.more = this.el(HeliosButton, { label: 'More', variant: 'quiet', on: { click: () => this.commit(this.value + this.step) } });
    this.append(this.less, this.output, this.more);
  }

  updateControl(changed) {
    if (changed.has('value')) this.output.textContent = this.formatValue(this.value);
    if (changed.has('disabled')) this.less.disabled = this.more.disabled = this.disabled;
  }

  normalizeValue(value) {
    return Math.min(this.max ?? Infinity, Math.max(this.min ?? -Infinity, Number(value)));
  }

  get focusTarget() {
    return this.less;
  }
}

defineElement(LabStepper);
ui.controls.set('stepper', LabStepper);
```

With the kind registered, an entry whose `ui.controller` is `'stepper'` gets a stepper in every `<helios-setting>` row and settings view, and a view makes one with `ui.control('stepper', { key: 'lab.count' })`. Replacing a built-in kind (`ui.controls.set('select', MySelect)`) changes the control of every row of that kind in that registry.

What a control inherits: `value`, `key`, `label`, `hint`, `disabled`, `readOnly`, `busy`, `defaultValue`, `throttle`; the label, hint, limits, options, unit and mode of the entry it is bound to, for the properties you did not set (`applyEntry(entry)`); the mark state (`status`, `helios-status`). Override points:

| Method | Purpose |
| --- | --- |
| `commit(value, { final })` | The one way to change the value. `final: false` while a drag is in progress: the store is written at most once per frame and `input` is dispatched; `change` comes with the final commit. |
| `beginInteraction()`, `cancelInteraction()` | Around a gesture. A cancelled gesture puts the value from before back, and dispatches no `change`. |
| `normalizeValue(value)` | Clamps or coerces, before every commit and for every value read. |
| `valuesEqual(a, b)`, `formatValue(value)`, `parseValue(text)` | Comparison and text. |
| `resolveBinding(settings)` | What the control binds: by default `key`. Override to bind two keys as one value, or a part of a stored object. |
| `labelPressed()` | Called when the row's label is pressed: a switch toggles, a field takes focus. |
| `focusTarget`, `hintTarget` | The part that takes focus; the part the tooltip of `hint` attaches to. |
| `nameTarget`, `descriptionTarget` | The element that is given the name (`aria-label` or `aria-labelledby`), and the one that is given `hint` as its `aria-description`: by default the same. A control that names its parts itself returns `null` for the first and the first part that takes the focus for the second, so the hint is said once. |
| `static rowLayout` | The layout a settings row takes for this control: `'bare'` for an editor that shows its own label. |

## A new tool

A tool is a button of the canvas toolbar (and of any `<helios-toolbar>` that shows its group). It runs a command, or a `run` function.

```js
ui.commands.register({
  id: 'lab.snapshot',
  label: 'Save a snapshot',
  shortcut: 'Mod+Shift+S',
  run: () => console.log('snapshot'),
});
ui.tools.register({
  id: 'lab.snapshot',
  group: 'view',
  label: 'Save a snapshot',
  icon: 'figure',
  order: 90,
  command: 'lab.snapshot',
});
ui.tools.register({
  id: 'lab.labels',
  group: 'view',
  label: 'Labels',
  icon: 'labels',
  watch: ['behaviors.labels.mode'],
  pressed: (helios, { settings }) => settings.get('behaviors.labels.mode') !== 'off',
  run: (helios, event, { settings }) => {
    const on = settings.get('behaviors.labels.mode') !== 'off';
    settings.set('behaviors.labels.mode', on ? 'off' : 'auto', { source: 'ui' });
  },
});
```

| Field | Meaning |
| --- | --- |
| `id`, `group`, `label` | Required. `group` is `'edit'`, `'select'`, `'view'`, or a group of yours. |
| `icon`, `text`, `hint` | The icon, a short text in place of an icon (`'2D'`), a tooltip that says more than the name. |
| `order` | The place within the group. |
| `requires` | Capabilities; the tool has no button while one is missing. |
| `command` | The tool runs the command, is enabled as it is, and shows its shortcut. |
| `run(helios, event, context)` | What a press does. While a promise it returns is pending the button is busy. |
| `visible`, `enabled`, `pressed`, `busy` | Functions `(helios, context)`. `pressed` makes a toggle; tools with the same `exclusive` name are a set of which one is pressed. |
| `menu(helios, context)` | Items of a menu the button opens in place of running. |
| `watch` | What changes a dynamic value: an entry with a colon is a Helios event (`'camera:change'`), any other a settings key. |
| `render({ helios, tool, toolbar })` | A custom item, for what a button cannot show. |

`label`, `icon`, `text` and `hint` may be functions `(helios, context)` too. `context` is `{ t, settings, options, state, refresh, toolbar, commands }`. Remove a built-in tool with `ui.tools.unregister('view.zoom-in')`.

## A new command

See [Commands and shortcuts](workspace.md#commands-and-shortcuts). A command is `{ id, label, shortcut, enabled, run, group, shortcutScope }`; prefix your ids (`lab.…`). A menu item with `command`, a `<helios-button command="…">`, a tool and a rail action all run it. After something changes that `enabled` reads, call `ui.commands.refresh()`.

## A new analysis method

A method appears in the Analyze panel, with its parameters as rows, a run with progress, and its result.

```js
import { registerAnalysisMethod, distribution, renderDistribution } from 'helios-web/ui';

registerAnalysisMethod({
  id: 'degree-power',
  label: 'Degree to a power',
  group: 'Metrics',
  parameters: [{ key: 'power', label: 'Exponent', type: 'number', initial: 2, min: 1, max: 4, step: 1 }],
  run(network, { power }) {
    return distribution(Array.from(network.measureDegree().values, (value) => value ** power));
  },
  renderResult: renderDistribution,
  summarize: ({ mean, max }) => `Mean ${mean.toFixed(2)} · max ${max}`,
});
```

`registerAnalysisMethod(method, registry)` registers in the default registry unless given one; `ui.analysis.register(method)` registers in one interface. A parameter is `{ key, label, type ('select', 'number', 'text', 'toggle'), initial, options, min, max, step, sliderMax, advanced, when, limit }`; the key `output` names the node attribute the method writes and `weight` the edge weight it reads. `run(network, params, context)` returns compact report data (the bins of a histogram, the largest groups), never a value per node; `context` gives `signal`, `check()`, `yield()`, `progress(current, total, unit)` and `t`. Long work calls `await context.yield()` between steps so the page stays responsive, and `context.check()` to stop when the run was cancelled. `channels` (`['color', 'size']` by default) are the "Map to node …" actions the result offers. `summarize(result, { t })`, optional, sums the result up in one short line for the whole network; the Metrics list of the Network data panel shows it beside the method (a method without it is listed without a value). It reads the result only, and computes nothing over the network.

## A new mapping method

A channel method is a way an attribute drives a visual channel, beside "Scale" and "Categories". The channel editor offers the methods of its scope's registry.

```js
ui.registry.channelMethods.register({
  id: 'quantile-breaks',
  label: 'Quantile breaks',
  engineType: 'threshold',
  applies: (scope, channel, attribute) => channel === 'shape' && attribute?.dimension === 1,
  toConfig: (draft) => ({
    type: 'threshold',
    attributes: draft.source.slice(10),
    domain: draft.bounds,
    range: draft.values,
    meta: { method: 'quantile-breaks' },
  }),
  fromConfig: (config, { scope, channel }) => (config.meta?.method === 'quantile-breaks'
    ? { scope, channel, source: `attribute:${config.attributes}`, method: 'quantile-breaks', bounds: config.domain, values: config.range }
    : null),
});
```

`engineType` is one of `CHANNEL_ENGINE_TYPES` (`linear`, `colormap`, `categorical`, `threshold`, `passthrough`). `applies(scope, channel, attribute)` says where "Map with" offers the method; `toConfig(draft)` writes the engine's mapper configuration; `fromConfig(config, { scope, channel })` reads one back as a draft of the method, or returns `null` for a configuration it did not write. `rows` and `create` are optional. `normalizeChannelMethod` checks a method; `listChannelMethods` and `applicableChannelMethods` read a collection.

## A new network generator

A generator is a model of the "Generate network" dialog.

```js
import { createNetwork } from 'helios-web/ui';

ui.generators.register({
  id: 'lab.ring',
  label: 'Ring',
  parameters: [
    { key: 'nodes', label: 'Nodes', type: 'number', initial: 100, min: 3, max: 10000, step: 1 },
    { key: 'seed', label: 'Seed', type: 'number', initial: 1, min: 0, step: 1 },
  ],
  async generate({ nodes }) {
    const network = await createNetwork({ directed: false });
    const ids = Array.from(network.addNodes(nodes));
    const pairs = new Uint32Array(nodes * 2);
    for (let i = 0; i < nodes; i += 1) {
      pairs[2 * i] = ids[i];
      pairs[2 * i + 1] = ids[(i + 1) % nodes];
    }
    network.addEdges(pairs);
    return network;
  },
});
```

A parameter has the shape of an analysis parameter, plus `labelKey` and `rangeKey` (string keys for the label and for the message of a number outside its range). A row whose `key` is the same in two models keeps its value when the model changes (the built-in models share `nodes` and `seed`). `generate(values, { signal, t })` returns a new `helios-network` instance, which the dialog then owns and gives start positions; an error it throws is shown in the dialog. `signal` aborts when the dialog closes before the network is made: a long generator checks it between steps. `createNetwork` and `generateNetwork` are exported from the one module of the library that imports `helios-network`. The ids that `addNodes` returns are copied before `addEdges` allocates: a view of WebAssembly memory is not kept across a call that may allocate.

## A new arrangement

```js
ui.arrangements.register({
  id: 'lab.review',
  name: 'Review',
  caption: 'Data below, inspector at the right',
  panels: [
    { key: 'data', dock: 'bottom', tab: 'nodes' },
    { key: 'inspect', dock: 'right', tab: 'inspect' },
    { key: 'lab.notes', dock: 'left', width: 300, pinned: true },
  ],
  rowHeights: { bottom: 260 },
});
```

See [Named arrangements](workspace.md#named-arrangements). `defaultRegistry.arrangements.register(spec)` offers it in every interface.

## A new preset

A preset is read when the interface is constructed, so register it in a registry the interface sees before you construct it:

```js
import { HeliosUI, UIRegistry, defaultRegistry } from 'helios-web/ui';

const registry = new UIRegistry({ parent: defaultRegistry });
registry.presets.register({
  id: 'lab.kiosk',
  rail: true,
  status: false,
  toolbar: false,
  arrangement: 'inspect-data',
  panels: ['data', 'inspect', 'scene'],
  shortcuts: 'workspace',
});
const ui = new HeliosUI({ helios, registry, preset: 'lab.kiosk' });
```

`defaultRegistry.presets.register(spec)` makes it available to every interface (and to `Helios({ ui: { preset: 'lab.kiosk' } })`). `resolvePreset(registry, idOrSpec)` gives a preset with every part filled in.

## The registry

A `UIRegistry` is a set of named collections. A registry made with `parent` sees the parent's entries and keeps its own additions to itself. `defaultRegistry` holds the built-ins; each `HeliosUI` has a child of it (`ui.registry`), so what you register on `ui` stays in that interface, and what you register on `defaultRegistry` reaches every interface.

| Collection | Entries |
| --- | --- |
| `panels` | Panel specs and view classes, by id. Also `extend`, `configure`, `contributions`, `configuration`. |
| `tools`, `commands`, `arrangements`, `presets` | Specs with an `id`. `commands` also has `run`, `enabled`, `refresh`, `onError`. |
| `analysis`, `channelMethods`, `generators` | Specs with an `id`. |
| `controls` | Control kind to class. |
| `components` | Role to class: `dialog`, `window`, `notice`, `menu`, `canvas-toolbar`. |
| `settingRenderers` | Item id or key to a renderer function. |
| `palettes`, `icons`, `strings`, `themes` | Name to value. |

Every collection has `register(spec)` or `register(id, value)` (throws when the id exists in this registry; `{ replace: true }` replaces on purpose), `set` (adds or replaces; a keyed collection also takes an object of several entries), `get`, `has`, `list`, `ids`, `entries`, `unregister` (removes an own entry, or hides an inherited one in this registry only) and `subscribe(callback)`. `register` returns the function that removes the entry. A collection checks what it is given and refuses an entry it cannot use, with an error that names the id.

### Replacing a built-in component

The library creates its dialogs, windows, notices, menus and the canvas toolbar through `registry.components`. A subclass registered under the role is used everywhere in that registry:

```js
import { HeliosCanvasToolbar, HeliosDialog } from 'helios-web/ui';

class LabCanvasToolbar extends HeliosCanvasToolbar {
  static tag = 'lab-canvas-toolbar';
}

class LabDialog extends HeliosDialog {
  static tag = 'lab-dialog';
}

ui.components.set('canvas-toolbar', LabCanvasToolbar);
ui.components.set('dialog', LabDialog);
```

A subclass keeps the classes of its parent (`.helios-dialog`), so it is styled as its parent. Replace a panel's view with `ui.panels.set(ViewSubclass)` (see [Subclassing a built-in view](panels-and-views.md#subclassing-a-built-in-view)) and a control kind with `ui.controls.set(kind, Class)`. `registerBuiltins(registry)` fills a registry with the built-ins without replacing what is there; `defineHeliosUI()` calls it for the default registry.

## The context protocol

A component gets its services from the nearest ancestor that provides them, so that two workspaces, or a workspace and a scope, live on one page without sharing state. A consumer dispatches a `helios-context-request` event (`CONTEXT_REQUEST`); the nearest provider answers, and tells the consumer later when the value changes.

| Key | Value |
| --- | --- |
| `helios` | The Helios instance. |
| `settings` | The settings store. |
| `registry` | The registry. Fallback: `defaultRegistry`. |
| `strings` | The strings collection. Fallback: the default registry's. |
| `theme` | The `ThemeManager` of the scope. |
| `overlay`, `tooltips` | The overlay layer popups are shown in, and its tooltip service. Fallback: a layer over the page. |
| `notices`, `dialogs` | The notice service and the dialog class. Fallback: those of the components registered as `notice` and `dialog`. |
| `layout` | The layout state: `{ mode, narrow, landscape, touch, width, height }`. |
| `capabilities`, `commands`, `shortcuts` | Of the workspace or scope. |
| `arrangement`, `documents`, `files` | The arrangement model, the document controller, the file service. |

```js
import { provide, contextOf, requestContext } from 'helios-web/ui';

const stop = provide(myRoot, 'settings', settings);      // provide a key on an element of yours
const store = contextOf(someElement, 'settings');        // the value for any element, now
const record = requestContext(someElement, 'helios', (value) => console.log('instance changed', value));
record.release();
```

Inside a component use `this.context(key)` and `contextChanged`. `<helios-scope>` and `<helios-workspace>` provide all of these; `ScopeContexts` is the controller both use, for a root element of your own.

## Rules for a contributed component

The library checks its own source with `tests/ui-source-rules.test.js`. A component written for the library, or one that should behave like the built-in ones, follows the same rules:

1. **Layers.** Controls, settings, data, charts and editors may import the core and each other, not surfaces, windows, docks, bars, views or the workspace. Views may import components; nothing below the workspace imports it.
2. **One class per file**, with a `static tag`, exported from `src/ui/index.js`, listed in `src/ui/elements.js`, and given a gallery entry.
3. **Defining elements** happens only in `core/define.js`. No element is created from a tag string that starts with `helios-`: pass the class to `el()`.
4. **No reach into the page**: no `document.querySelector`, `document.body` or `getElementById` in a component. Listeners on `window` or `document` go through `this.listen`.
5. **Styles** in a `Name.styles.js` file made with `css`: one class per selector with states in `:where(…)`, no ids, tag selectors or `!important`, no viewport `@media` queries, no colour literals outside the themes. Only `HeliosColumns` attaches a shadow root.
6. **Text** comes from the strings catalogue: every text content, `title`, `placeholder` and `aria-label` is `this.t(key)`.
7. **No module-level state** (no top-level `let`, `Map`, `Set` or `WeakMap`); constants are frozen. No browser storage: a host's store or the engine's storage keeps values.
8. **The network's buffers** are never kept in a field: read attribute buffers inside `network.withBufferAccess(…)`, allocate first and view second, and copy only what is shown.

Besides these checks: build the DOM once in `render()` and patch by key in `update()`; draw at most once per frame (`frameThrottle`); end everything a component starts (listeners, observers, timers, subscriptions) in `disconnected()` or with `this.signal`; document every public member with JSDoc.
