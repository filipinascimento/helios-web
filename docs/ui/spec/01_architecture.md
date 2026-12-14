# Architecture of the Helios UI component library

This file specifies the foundation every component is built on: the base classes, the styling mechanism, the context protocol, the binding to Helios state, the registries and the packaging. The component specifications (files 03 to 11) assume everything here.

Read [00_conventions.md](00_conventions.md) first for names and for the meaning of the marks **Mockup**, **Current** and **New**.

## Contents

1. [Layers and import rules](#1-layers-and-import-rules)
2. [HeliosElement](#2-helioselement)
3. [Properties](#3-properties)
4. [Defining elements](#4-defining-elements)
5. [Styles](#5-styles)
6. [Context](#6-context)
7. [Settings and state binding](#7-settings-and-state-binding)
8. [Registries](#8-registries)
9. [Overlay layer](#9-overlay-layer)
10. [Pointer sessions](#10-pointer-sessions)
11. [Focus](#11-focus)
12. [Layout mode](#12-layout-mode)
13. [Strings](#13-strings)
14. [Icons](#14-icons)
15. [Errors and lifetimes](#15-errors-and-lifetimes)
16. [Performance rules](#16-performance-rules)
17. [Packaging](#17-packaging)
18. [A complete component, start to finish](#18-a-complete-component-start-to-finish)
19. [Checks for the foundation](#19-checks-for-the-foundation)

---

## 1. Layers and import rules

```
6  App          docs/app/main.js
5  Shell        src/ui/HeliosUI.js, src/ui/workspace/
4  Views        src/ui/views/
3  Containers   src/ui/components/{surfaces,windows,docks,bars}/
2  Controls     src/ui/components/{controls,settings,data,charts,editors}/
1  Core         src/ui/core/
0  Theme        src/ui/theme/
C  Compat       src/ui/compat/        deprecated 0.12 API, sits beside the shell
```

| Folder | May import from | Must not import |
| --- | --- | --- |
| `theme/` | nothing in `src/ui` | everything else |
| `core/` | `theme/` | components, views, workspace, `src/Helios.js` |
| `components/controls`, `settings`, `data`, `charts`, `editors` | `core/`, `theme/`, each other | views, workspace, `src/Helios.js`, `src/behaviors` |
| `components/surfaces`, `windows`, `docks`, `bars` | `core/`, `theme/`, layer 2 | views, workspace, `src/Helios.js` |
| `views/` | layers 0 to 3 | workspace |
| `workspace/`, `HeliosUI.js` | everything in `src/ui` | |
| `compat/` | everything in `src/ui` | |

Rules:

1. Nothing under `src/ui` imports `src/Helios.js`. Views receive the Helios instance through context and call its public API. This keeps the interface entry from pulling the engine in a second time.
2. Nothing under `src/` outside `src/ui` imports from `src/ui`, apart from `src/index.js` (deprecated re-exports) and the lazy creation of the interface in `src/Helios.js`.
3. `components/data/NetworkTableSource.js` is the one file in layer 2 that knows the `helios-network` API. It receives the network as an argument.

The source-rule test (section 19) parses the import statements and fails on a violation.

---

## 2. HeliosElement

`src/ui/core/HeliosElement.js`. The abstract root of every component.

### 2.1 Lifecycle

```
 constructor()                     no DOM work, no attribute reads
      │
 connectedCallback()
      ├─ first time only:  adopt styles into the root   (section 5)
      │                    add the host class            (.helios-slider)
      │                    render()                      build the DOM once
      ├─ every time:       create this.signal
      │                    resolve requested contexts    (section 6)
      │                    connected()
      └─ requestUpdate()   first update() runs in a microtask
      │
 property or attribute change  ──►  requestUpdate()  ──►  update(changed)   batched per microtask
      │
 disconnectedCallback()
      ├─ abort this.signal          removes every listener added with listen()
      └─ disconnected()
```

- `render()` runs once per element, the first time it is connected. It creates child elements and keeps references to the ones `update()` will patch.
- `update(changed)` runs after one or more properties change. `changed` is a `Map` from property name to the previous value. The first call receives every declared property.
- An element that is moved in the document (disconnected and connected again) keeps its DOM. Its listeners are re-attached in `connected()`.

### 2.2 Members

| Member | Kind | Description |
| --- | --- | --- |
| `static tag` | static string | The tag name, for example `'helios-slider'`. Required on every concrete class. |
| `static styles` | static array | Style sheets created with `css` (section 5). Inherited: a subclass's sheets are adopted after its parent's. |
| `static properties` | static object | Property declarations (section 3). Merged with the parent's. |
| `static define(registry?)` | static method | Registers the class (section 4). Returns the tag that was used. |
| `render()` | method to override | Builds the DOM. |
| `update(changed)` | method to override | Patches the DOM. |
| `connected()`, `disconnected()` | methods to override | Attachment hooks. |
| `requestUpdate(name?, previous?)` | method | Schedules `update`. Returns a promise that resolves after it ran. |
| `updateComplete` | property | A promise for the pending update. Tests await it. |
| `signal` | property | An `AbortSignal` that aborts when the element is disconnected. |
| `listen(target, type, handler, options?)` | method | `addEventListener` bound to `signal`. |
| `emit(type, detail?, options?)` | method | Dispatches a bubbling, composed `CustomEvent`. Returns `false` when a cancellable event was cancelled. |
| `context(key)` | method | Returns the value the nearest provider gives for `key`, or `undefined`. |
| `contextChanged(key, value, previous)` | method to override | Called when a subscribed context value changes. |
| `t(key, params?)` | method | Returns the text for a string key (section 13). |
| `uid(suffix?)` | method | Returns an id unique to this element, for example `helios-7f3a-label`. |
| `el(tag, props?, ...children)` | method | Creates an element owned by this element's document. For Helios components pass the class, not a tag string. |

### 2.3 Reference implementation

This is the shape to implement. It is complete enough to copy.

```js
// src/ui/core/HeliosElement.js
import { adoptStyles } from './styles.js';
import { collectProperties, installAccessors, attributeToProperty, propertyToAttribute } from './properties.js';
import { defineElement } from './define.js';
import { requestContext } from './context.js';
import { nextUid } from './ids.js';
import { resolveString } from './strings.js';

// Source files are imported by Node for unit tests, where HTMLElement does not exist.
const Base = globalThis.HTMLElement ?? class {};

export class HeliosElement extends Base {
  static tag = null;
  static styles = [];
  static properties = {};

  static get observedAttributes() {
    return [...collectProperties(this).values()].map((p) => p.attribute).filter(Boolean);
  }

  static define(registry) {
    return defineElement(this, registry);
  }

  #rendered = false;
  #pending = null;
  #changed = new Map();
  #abort = null;
  #uid = null;
  #contexts = new Map();

  constructor() {
    super();
    if (new.target === HeliosElement || Object.hasOwn(new.target, 'abstract')) {
      throw new TypeError(`${new.target.name} is abstract and cannot be constructed.`);
    }
    installAccessors(this);
  }

  connectedCallback() {
    this.#abort = new AbortController();
    if (!this.#rendered) {
      adoptStyles(this.getRootNode(), this.constructor);
      this.classList.add(this.constructor.tag);
      this.render();
      this.#rendered = true;
      for (const name of collectProperties(this.constructor).keys()) this.#changed.set(name, undefined);
    } else {
      adoptStyles(this.getRootNode(), this.constructor);   // the element may have moved to another root
    }
    this.connected();
    this.requestUpdate();
  }

  disconnectedCallback() {
    this.#abort?.abort();
    this.#abort = null;
    this.#contexts.clear();
    this.disconnected();
  }

  attributeChangedCallback(attribute, previous, value) {
    if (previous !== value) attributeToProperty(this, attribute, value);
  }

  get signal() { return this.#abort?.signal ?? AbortSignal.abort(); }
  get updateComplete() { return this.#pending ?? Promise.resolve(); }

  requestUpdate(name, previous) {
    if (name !== undefined && !this.#changed.has(name)) this.#changed.set(name, previous);
    if (!this.#rendered || !this.isConnected) return Promise.resolve();
    this.#pending ??= Promise.resolve().then(() => {
      const changed = this.#changed;
      this.#changed = new Map();
      this.#pending = null;
      if (!this.isConnected) return;
      this.update(changed);
      for (const key of changed.keys()) propertyToAttribute(this, key);
    });
    return this.#pending;
  }

  listen(target, type, handler, options = {}) {
    target.addEventListener(type, handler, { ...options, signal: this.signal });
  }

  emit(type, detail = {}, { cancelable = false } = {}) {
    return this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true, cancelable }));
  }

  context(key) {
    if (!this.#contexts.has(key)) {
      this.#contexts.set(key, requestContext(this, key, (value, previous) => {
        this.#contexts.set(key, value);
        this.contextChanged(key, value, previous);
      }));
    }
    return this.#contexts.get(key);
  }

  t(key, params) { return resolveString(this.context('strings'), key, params); }
  uid(suffix = '') { this.#uid ??= nextUid(); return suffix ? `${this.#uid}-${suffix}` : this.#uid; }

  render() {}
  update() {}
  connected() {}
  disconnected() {}
  contextChanged() {}
}
```

Notes:

- A class marks itself abstract with `static abstract = true`. The check uses `Object.hasOwn`, so a concrete subclass of an abstract family is not affected.
- `render()` must not read attributes or properties to decide structure that can later change. Structure that depends on a property is patched in `update()`.
- `update()` must be safe to call any number of times with the same state.

### 2.4 Checks

| # | Check | How to verify |
| --- | --- | --- |
| core-element-01 | `new HeliosElement()` throws a `TypeError`. So does constructing `HeliosControl`, `HeliosSurface`, `HeliosBar` and `HeliosView`. | Unit test in a browser page |
| core-element-02 | `render()` runs once for an element that is connected, removed and connected again. | Count calls in a test subclass |
| core-element-03 | Setting three properties in one task causes one `update()` call, and `changed` has three entries with the previous values. | Test subclass |
| core-element-04 | A listener added with `listen()` does not fire after the element is removed. | Dispatch after `remove()` |
| core-element-05 | Importing `src/ui/index.js` in Node, with no DOM, does not throw. | `node --test` |
| core-element-06 | The host has its tag name as a class after it is connected. | `classList.contains` |

---

## 3. Properties

`src/ui/core/properties.js`.

### 3.1 Declaration

```js
static properties = {
  value:        { type: Number, default: 0 },
  min:          { type: Number, default: 0 },
  disabled:     { type: Boolean, default: false },
  defaultValue: { type: Number, attribute: 'default-value' },
  options:      { type: Array, attribute: false },          // no attribute
  scale:        { type: String, default: 'linear', values: ['linear', 'log'] },
};
```

| Option | Default | Meaning |
| --- | --- | --- |
| `type` | `String` | `String`, `Number`, `Boolean`, `Array`, `Object` or `Function`. Decides conversion to and from the attribute. |
| `attribute` | the property name in kebab case | The attribute name. `false` for no attribute. `Array`, `Object` and `Function` default to `false`. |
| `reflect` | `true` for `String`, `Number`, `Boolean` | Whether a property change writes the attribute. |
| `default` | `undefined` | The initial value. |
| `values` | none | For strings: the allowed values. Any other value falls back to `default`. |
| `equals` | `Object.is` | A function that decides whether a new value is a change. |

### 3.2 Conversion

| Type | Attribute to property | Property to attribute |
| --- | --- | --- |
| `String` | the string; a missing attribute gives the default | the string; `null` or `undefined` removes it |
| `Number` | `Number(value)`; an empty or non-numeric attribute gives the default | `String(value)`; `NaN` removes it |
| `Boolean` | present is `true`, absent is `false` | `true` sets an empty attribute, `false` removes it |

### 3.3 Rules

1. A property set before the element is defined (an "upgrade") is kept. `installAccessors` moves an own data property onto the accessor.
2. A property change does not dispatch an event (see [conventions](00_conventions.md#4-shared-behaviour-of-all-components)).
3. Reflection never causes a second `update()`. `attributeChangedCallback` ignores a write that came from reflection.

### 3.4 Checks

| # | Check | How to verify |
| --- | --- | --- |
| core-props-01 | `el.setAttribute('default-value', '3')` makes `el.defaultValue === 3`. | Test subclass |
| core-props-02 | `el.disabled = true` adds the `disabled` attribute. `el.disabled = false` removes it. | Test subclass |
| core-props-03 | A property set on an element before `define()` is still set after upgrade. | Create with `document.createElement`, set, define, read |
| core-props-04 | A string property with `values` ignores a value outside the list. | Test subclass |
| core-props-05 | Setting a property to its current value does not schedule an update. | Count `update()` calls |

---

## 4. Defining elements

`src/ui/core/define.js`.

Nothing is registered when a module is imported. A host calls `defineHeliosUI()` once, or the shell does it.

```js
import { defineHeliosUI } from 'helios-web/ui';
defineHeliosUI();                      // registers every component under its own tag
defineHeliosUI({ only: [HeliosSlider, HeliosPanel] });   // or a chosen set
```

### 4.1 Algorithm of `defineElement(Class, registry = customElements)`

1. If `registry.get(Class.tag) === Class`, return `Class.tag`.
2. If the tag is free, call `registry.define(Class.tag, Class)` and return it.
3. If the tag is taken by another class, the page holds two copies of the library. Try `Class.tag + '-2'`, then `-3`, up to `-9`. Define the class under the first free name. Store the name on the class as `Class.definedTag` and return it.
4. Log one warning per page: `Helios UI: a second copy of the library is on this page. Its elements are registered with a suffix.`

### 4.2 Rules that make the suffix safe

1. A component creates another Helios component with `this.el(HeliosSlider)` or `new HeliosSlider()`. It never calls `document.createElement('helios-slider')`.
2. A style sheet never selects by tag name. The host class is always the unsuffixed tag name.
3. `querySelector` inside the library uses classes or references kept from `render()`, never tag names.
4. HTML written by a host (`<helios-panel>`) binds to whichever copy defined the plain tag first. That is the documented behaviour.

### 4.3 Checks

| # | Check | How to verify |
| --- | --- | --- |
| core-define-01 | Importing the library registers no custom element. | `customElements.get('helios-panel')` is undefined after import |
| core-define-02 | With two copies of the bundle on one page, both `defineHeliosUI()` calls succeed and a workspace from each copy renders. | Fixture that loads `dist/helios-web-ui.es.js` twice under different URLs |
| core-define-03 | No file outside `core/define.js` calls `customElements.define`. | Source-rule test |
| core-define-04 | No file under `src/ui` calls `createElement` with a string that starts with `helios-`. | Source-rule test |

---

## 5. Styles

`src/ui/core/styles.js`.

### 5.1 Writing a style sheet

```js
// src/ui/components/controls/HeliosSwitch.styles.js
import { css } from '../../core/styles.js';

export const switchStyles = css`
  .helios-switch {
    display: inline-flex;
    align-items: center;
    gap: var(--helios-ui-gap);
    min-height: var(--helios-ui-control-height);
    color: var(--helios-ui-fg);
    cursor: pointer;
  }
  .helios-switch__track {
    inline-size: var(--helios-ui-switch-width);
    block-size: var(--helios-ui-switch-height);
    border-radius: 999px;
    background: var(--helios-ui-control-bg);
    border: 1px solid var(--helios-ui-control-border);
  }
  .helios-switch:where([aria-checked="true"]) .helios-switch__track {
    background: var(--helios-ui-accent);
  }
  .helios-switch:where([aria-disabled="true"]) { opacity: var(--helios-ui-disabled-opacity); cursor: default; }
  .helios-switch:focus-visible { outline: 2px solid var(--helios-ui-focus-ring); outline-offset: 2px; }
  @media (prefers-reduced-motion: no-preference) {
    .helios-switch__thumb { transition: translate var(--helios-ui-motion-fast) ease; }
  }
`;
```

`css` returns a lazy holder. It creates the `CSSStyleSheet` on first use, so importing the file in Node is safe.

### 5.2 Adoption

`adoptStyles(root, Class)`:

1. `root` is the document or a shadow root (`element.getRootNode()`).
2. Collect the sheets of `Class` and its ancestors, base first: the theme base sheet, then family sheets, then the component's own.
3. Add each sheet to `root.adoptedStyleSheets` if it is not already there. A `WeakMap` from root to a `Set` of sheets makes the check constant time.
4. Sheets are never removed. They are small and shared.

A host that sets a strict Content Security Policy needs no `style-src 'unsafe-inline'`, because constructable sheets are not inline styles.

### 5.3 Selector rules

| Rule | Example | Reason |
| --- | --- | --- |
| Select by the host class or a part class only | `.helios-panel__header` | The tag may carry a suffix |
| Put every modifier inside `:where()` | `.helios-panel:where([data-dock="left"])` | Every rule has the specificity of one class |
| No ids, no tag names, no `!important` | | A host overrides with one class |
| No selector that starts outside the component | never `.helios-workspace .helios-panel` in the panel's sheet | A component looks the same wherever it is placed. Context comes from attributes the parent sets on the child. |
| No colour literal and no literal font | `color: var(--helios-ui-fg)` | Themes |
| Logical properties where direction matters | `padding-inline`, `inset-inline-start` | Right-to-left hosts |
| Layout mode from an attribute | `:where([data-layout="phone"])` on the workspace, inherited through tokens | No viewport media queries |

How a parent passes context to a child without a descendant selector: the parent sets an attribute or a token on the child. A dock sets `data-dock="left"` on each panel it holds. The workspace sets `--helios-ui-control-height` for touch mode. The child's own sheet reads them.

### 5.4 Allowed media and container queries

| Query | Use |
| --- | --- |
| `(pointer: coarse)` | Touch sizes when no workspace sets the mode |
| `(hover: hover)` | Hover-only affordances |
| `(prefers-reduced-motion: ...)` | Transitions and animation |
| `(prefers-reduced-transparency: reduce)` | Surface material `auto` |
| `(forced-colors: active)` | System colours for borders and focus |
| `@container` on a component's own container | Reflow inside a panel, for example columns at 580 pixels (Mockup: `horizontal-panels.css` line 7) |

Viewport width and height queries are not allowed. The mockup has 44 of them; each becomes a rule on `data-layout` (section 12).

### 5.5 Checks

| # | Check | How to verify |
| --- | --- | --- |
| core-styles-01 | No `<style>` element is added to the document by the library. | `document.querySelectorAll('style').length` unchanged |
| core-styles-02 | A component inside a shadow root is styled. | Mount a `HeliosSwitch` in a shadow root and compare computed width with the token |
| core-styles-03 | No style file contains a colour literal (`#rgb`, `rgb(`, `hsl(`, a named colour) outside `theme/`. | Source-rule test |
| core-styles-04 | No selector in a style file contains an id, a tag name or `!important`. | Source-rule test that parses each sheet |
| core-styles-05 | A host rule `.helios-switch__track { background: red }` declared after the library overrides the library in every state. | Browser test |
| core-styles-06 | No style file contains a media query on `width` or `height`. | Source-rule test |

---

## 6. Context

`src/ui/core/context.js`.

A component gets services from the nearest ancestor that provides them. This replaces the mockup's module singletons and `document.getElementById` calls, and it is what lets two workspaces live on one page.

### 6.1 Protocol

A consumer dispatches a bubbling, composed event:

```js
new CustomEvent('helios-context-request', {
  bubbles: true, composed: true,
  detail: { key: 'settings', callback(value, unsubscribe) { /* ... */ }, subscribe: true },
});
```

A provider listens on itself. When it provides `detail.key`, it stops propagation, calls `callback(value)`, and keeps the callback when `subscribe` is true so it can call it again if the value changes.

`this.context(key)` on `HeliosElement` does this once per attachment and caches the value. `provide(element, key, value)` installs a provider.

### 6.2 Context keys

| Key | Value | Provided by | Used by |
| --- | --- | --- | --- |
| `settings` | a `SettingsStore` (section 7) | workspace, `<helios-scope>` | controls, settings |
| `helios` | the Helios instance | workspace, `<helios-scope>` | views, data components given a network |
| `registry` | a `UIRegistry` (section 8) | workspace, `<helios-scope>` | shell, panels, toolbars, settings view |
| `theme` | the `ThemeManager` | workspace, `<helios-scope>` | palette-dependent components |
| `strings` | the strings catalogue | workspace, `<helios-scope>` | every component |
| `overlay` | the overlay layer (section 9) | workspace, `<helios-scope>`, document fallback | menus, tooltips, drag guides |
| `layout` | `{ mode, touch, width, height }` (section 12) | workspace | panels, tab bars, tables |
| `panel` | `{ id, tab, signal, dock }` | a panel | the view inside it |
| `commands` | the command registry | workspace | toolbars, menus |
| `dialogs` | the dialog class: `confirm`, `prompt` and `open` take the asking element first | fallback only, unless a host provides it | the workspace's dialogs |
| `menus` | the menu class: `open(anchor, items, options)` | fallback only, unless a host provides it | the setting mark |

When no provider answers:

| Key | Fallback |
| --- | --- |
| `settings` | `undefined`. A control with a `key` and no store logs one warning and behaves as unbound. |
| `strings` | the built-in English catalogue |
| `overlay` | a layer appended to the element's root, created on demand |
| `theme` | the document-level default theme manager |
| `registry` | the default registry with the built-ins |
| `dialogs` | the component the registry has as `dialog` |
| `menus` | the component the registry has as `menu`. Without one (a page that defined single classes and did not call `registerBuiltins()`), a setting mark throws when it is pressed and says so. |
| others | `undefined` |

### 6.3 `<helios-scope>`

`src/ui/core/context.js` exports `HeliosScope`. It provides context to a subtree without the workspace shell. It renders nothing of its own (`display: contents`).

| Property | Type | Effect |
| --- | --- | --- |
| `helios` | Helios instance | Provides `helios`, and `settings` as a `HeliosStatesStore` over `helios.states` |
| `settings` | `SettingsStore` | Provides `settings` directly, for use without Helios |
| `theme` | string | Applies a theme to the subtree (`data-helios-theme`) |
| `strings` | object | Overrides string keys for the subtree |
| `registry` | `UIRegistry` | Provides a registry |

```html
<helios-scope id="controls" theme="light">
  <helios-setting key="behaviors.appearance.nodeSizeScale"></helios-setting>
  <helios-setting key="behaviors.labels.mode"></helios-setting>
</helios-scope>
<script type="module">
  import { Helios } from 'helios-web';
  import { defineHeliosUI } from 'helios-web/ui';
  defineHeliosUI();
  const helios = new Helios(network, { container: '#graph', ui: false });
  await helios.ready;
  document.querySelector('#controls').helios = helios;
</script>
```

### 6.4 Checks

| # | Check | How to verify |
| --- | --- | --- |
| core-context-01 | Two `<helios-scope>` elements with different Helios instances: a setting in each writes only to its own instance. | Fixture with two graphs |
| core-context-02 | A component moved from one scope to another reads the new scope's services. | Move the node, then read |
| core-context-03 | A nested scope overrides only the keys it sets. | Inner scope sets `theme`; `settings` still comes from the outer one |
| core-context-04 | Changing `scope.helios` updates every bound control in the subtree. | Swap the instance and read values |
| core-context-05 | No file under `components/` or `views/` calls `document.getElementById`, reads `document.body`, or adds a listener to `window` or `document` without `this.listen`. | Source-rule test |

---

## 7. Settings and state binding

`src/ui/core/settings/`.

### 7.1 The store interface

```ts
interface SettingsStore {
  get(key: string): unknown;
  set(key: string, value: unknown, options?: { source?: 'ui' | 'api'; reason?: string }): void;
  reset(keyOrPrefix: string): void;
  status(keyOrPrefix: string): { state: 'default' | 'changed' | 'partial'; value: unknown; default: unknown };
  entry(key: string): SettingEntry | null;
  entries(prefix?: string): Array<[string, SettingEntry]>;
  subscribe(keyOrPrefix: string, callback: (change: SettingChange) => void, options?: { immediate?: boolean }): () => void;
  transaction(run: () => void): void;
}

interface SettingEntry {
  type: 'boolean' | 'number' | 'string' | 'color' | 'enum' | 'vector' | 'object';
  default: unknown;
  ui?: {
    label?: string;
    description?: string;
    controller?: string;         // a control kind, see 7.5
    min?: number; max?: number; step?: number;
    softMin?: number; softMax?: number;
    scale?: 'linear' | 'log';
    options?: Array<{ value: unknown; label: string }>;
    unit?: string;
    debounceMs?: number;
  };
}

interface SettingChange { key: string; value: unknown; previous: unknown; source: string; }
```

Two implementations ship:

| Class | File | Purpose |
| --- | --- | --- |
| `HeliosStatesStore` | `settings/HeliosStatesStore.js` | Adapts `helios.states`. Each method forwards to the state manager method of the same name ([HeliosStateManager.js 339-448](https://github.com/filipinascimento/helios-web/blob/489f14a/src/state/HeliosStateManager.js#L339-L448)). `entries` forwards to `entriesFor`. |
| `MemorySettings` | `settings/MemorySettings.js` | A plain store for pages without Helios and for tests. `new MemorySettings({ 'demo.size': { type: 'number', default: 1, ui: { min: 0, max: 4 } } })`. |

`reference/state-keys.json` lists every entry the pinned library registers, with its type, scope, default and UI metadata.

### 7.2 What a bound control does

A control is bound when its `key` property is set and a `settings` context is available.

```
 user input                              another writer (toolbar, API, restore)
     │                                              │
     ▼                                              ▼
 control: input event                       helios.states.set(key, v)
     │   (throttled to one write per frame)         │
     ▼                                              │
 settings.set(key, value, {source:'ui'}) ───────────┤
     │                                              ▼
     │                                  engine binding applies the value
     ▼                                              │
 control: change event  ◄──── subscription ◄────────┘
                               (updates value and status unless the control is the writer)
```

Rules:

1. **Reading.** On connect and whenever `key` changes, the control reads `entry(key)` and `get(key)`. It takes `label`, `hint`, range, step, options and scale from the entry unless the host set them on the element. Values set on the element win. **New**
2. **Writing while dragging.** During a drag the control writes at most once per animation frame, with `source: 'ui'`. If the entry has `ui.debounceMs`, the control waits that long after the last input instead. **Current** ([HeliosUI `bindHeliosAccessor`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js))
3. **Echo.** While the user is interacting, a subscription notice for the same key does not move the control. When the interaction ends, the control shows the stored value. **Mockup** ([controls.js 32-43](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L32-L43), `follow`)
4. **Following.** When the key changes from elsewhere (the 2D and 3D button in the canvas toolbar, a restored session), the control updates and its mark follows. **Mockup** (same lines; test `heliosweb-dev/tests/dimension-tool.mjs`)
5. **Asynchronous application.** A control whose change takes time (switching dimension, starting a layout) sets `busy` until the store reports the new value, and ignores input meanwhile. **Mockup** (`modeSwitch`, [controls.js 254-312](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L254-L312))
6. **Status.** `status` mirrors `settings.status(key).state` and is written to `data-state` on the control. **New**, per decision D7.
7. **Reset.** `reset()` calls `settings.reset(key)`. The engine returns to the default through the state binding. **Current**
8. **Missing key.** If `entry(key)` is `null`, the control renders disabled with the key as its label and logs one warning naming the key. It does not throw. **New**
9. **Unbound.** Without `key`, the control holds its own `value`, and `reset()` restores `defaultValue`. Status is `changed` when `value` differs from `defaultValue`. **Mockup** semantics, kept for standalone use.

### 7.3 Marks

`HeliosSettingMark` shows the status of one key or of a prefix.

| Status | Appearance | Action on press |
| --- | --- | --- |
| `default` | not shown; its space is kept so labels do not shift | none |
| `changed` | a filled circle | opens a menu; its item "Reset to default" calls `settings.reset(key)` |
| `partial` | a ring (some keys under the prefix are changed) | opens a menu; its item names the prefix and how many keys would change, and resets them in one transaction |

The mark sits immediately after the label text, with a gap, never against the panel edge. **Mockup** (`heliosweb-dev/tests/setting-marks.mjs`). See [04_settings.md](04_settings.md).

### 7.4 Interface state

The interface's own state is registered in `helios.states` under `ui.*` when the shell is created, so sessions and portable files carry it:

| Key | Type | Default | Scope | Holds |
| --- | --- | --- | --- | --- |
| `ui.theme` | string | `'light'` today; the value `'auto'` is added | user | theme name (exists today) |
| `ui.surface` | string | `'auto'` | user | `glass`, `solid` or `auto` |
| `ui.density` | string | `'comfortable'` | user | density |
| `ui.arrangement` | object | the preset's arrangement | workspace | the `ArrangementModel` snapshot ([07_docks_and_arrangement.md](07_docks_and_arrangement.md)) |
| `ui.rail.expanded` | boolean | `false` | user | whether the navigation rail shows names |
| `ui.sheet.size` | string | `'half'` | session | the phone sheet size |

The library registers three more interface keys today, which the deprecated layer keeps reading: `ui.responsive.compactDockSide`, `ui.responsive.lastViewportClass` and `ui.responsive.preferredMode`.

A workspace without Helios keeps the same keys in a `MemorySettings`.

### 7.5 Choosing a control for a key

`settings/controllerResolver.js` maps a state entry to a control kind. `registry.controls` maps a kind to a class.

The pinned library registers 176 state entries (`reference/state-keys.json`). Their `ui.controller` values are `toggle` (33), `auto` (42), `custom` (31), `number` (18), `slider` (11), `select` (8), `object` (5), `color` (3), `text` (3) and `segmented` (1); 21 entries have none. The resolver accepts those names.

| Entry | Kind | Class |
| --- | --- | --- |
| `ui.controller: 'toggle'` | `switch` | `HeliosSwitch` |
| `ui.controller: 'slider'` | `value` | `HeliosValueControl` (slider with number field) |
| `ui.controller: 'number'` | `number` | `HeliosNumberField` |
| `ui.controller: 'select'` | `select` | `HeliosSelect` |
| `ui.controller: 'segmented'` | `segmented` | `HeliosSegmented` |
| `ui.controller: 'color'` | `color` | `HeliosColorField` |
| `ui.controller: 'text'` | `text` | `HeliosTextField` |
| `ui.controller` names any other registered kind (`direction`, `palette`, `interval`, `mode-switch`, `attribute`, `vector`) | that kind | from `registry.controls` |
| `ui.controller: 'auto'`, `type: 'boolean'` | `switch` | `HeliosSwitch` |
| `ui.controller: 'auto'`, `type: 'number'`, with `min` and `max` | `value` | `HeliosValueControl` |
| `ui.controller: 'auto'`, `type: 'number'`, no range | `number` | `HeliosNumberField` |
| `ui.controller: 'auto'`, `type: 'string'` or `'enum'`, with `options` | `select` | `HeliosSelect` |
| `ui.controller: 'auto'`, `type: 'string'`, no options | `text` | `HeliosTextField` |
| `ui.controller: 'custom'` or `'object'`, or no controller | none | A schema-driven settings view skips the key. A view renders it with a dedicated editor (mappers, rules, selection styles, camera pose). |

Two gaps in the entries today matter for every view, and closing them is part of core change C5:

1. **Most numeric entries have no range.** Only the 11 `slider` entries (labels and legends) carry `min`, `max` and `step`. The 42 `auto` entries, such as `behaviors.appearance.nodeSizeScale`, have none; the current UI supplies their ranges at each call site. Each view specification lists the range to add to the entry, taken from the current UI or from the mockup.
2. **Array entries with `auto` cannot be resolved.** `behaviors.appearance.shadedLightDirection` and the colour arrays (`shadedLightColor`, `shadedAmbientTopColor` and others) need an explicit controller: `direction` or `color`.

Built-in kinds: `switch`, `mode-switch`, `segmented`, `select`, `value`, `slider`, `number`, `interval`, `text`, `color`, `vector`, `direction`, `palette`, `attribute`.

A host replaces a kind for every schema-driven setting:

```js
import { HeliosValueControl } from 'helios-web/ui';

class LabSlider extends HeliosValueControl {
  static tag = 'lab-slider';
  /* ... */
}
ui.controls.set('value', LabSlider);
```

### 7.6 Checks

| # | Check | How to verify |
| --- | --- | --- |
| core-settings-01 | For every entry in `helios.states` whose resolved kind is not `none`: setting the control writes the key, the mark shows `changed`, `reset()` restores the default and the mark hides. | Generated test over `entriesFor('')` in the gallery fixture |
| core-settings-02 | A value written by `helios.states.set(key, v)` appears in the bound control within one frame. | Browser test |
| core-settings-03 | During a slider drag, the store receives at most one write per frame. | Count `set` calls against `requestAnimationFrame` ticks |
| core-settings-04 | A subscription notice during a drag does not move the thumb. | Write to the key from the page while the pointer is down |
| core-settings-05 | A control with an unknown key renders disabled and logs one warning. | Browser test |
| core-settings-06 | `MemorySettings` and `HeliosStatesStore` pass the same contract test. | One shared Node test run against both |
| core-settings-07 | Changing the 2D and 3D button in the canvas toolbar updates the Dimension control and its mark in the Scene view. | Port of `heliosweb-dev/tests/dimension-tool.mjs` |

---

## 8. Registries

`src/ui/core/registry.js`.

### 8.1 `UIRegistry`

One registry object holds named collections. A workspace owns a registry that inherits from the default one, so built-ins are visible everywhere and a host's additions stay with its workspace.

```js
const registry = new UIRegistry({ parent: defaultRegistry });
registry.panels.register(spec);          // returns an unregister function; throws if the id is taken
registry.panels.register(spec, { replace: true });   // replaces on purpose
registry.panels.set('scene', spec);      // short form that always replaces
registry.panels.get('scene');
registry.panels.list();                  // own entries, then inherited ones, in registration order
registry.panels.has('scene');
registry.panels.unregister('scene');     // hides an inherited entry for this registry only
registry.panels.subscribe(callback);     // called after any change
```

Every collection has the same seven methods. Registering an id that already exists in the same registry throws, so that two extensions that clash by accident are noticed; `{ replace: true }` or `set` replaces on purpose, and open components that use the entry are drawn again. Registering an id that exists in the parent shadows it without an error: this is how one workspace replaces a built-in.

### 8.2 Collections and their entries

**`panels`**

```ts
interface PanelSpec {
  id: string;                         // 'scene', 'lab.counts'
  name: string;                       // header title
  shortName?: string;                 // rail label; defaults to name
  group?: 'Project' | 'Data' | 'View' | 'Output' | string;
  icon?: string;                      // icon name, or iconPath for raw path data
  iconPath?: string;
  tabs?: Record<string, string>;      // id to label
  tabIcons?: Record<string, string>;
  sections?: Record<string, { name: string; tab: string }>;
  width?: number;                     // preferred width in pixels, default 322
  openTab?: string;
  resolveTab?(helios): string;
  requires?: string[];                // capabilities
  order?: number;
  view?: typeof HeliosView;           // either a view class
  render?(context: PanelRenderContext): void | (() => void);   // or a render function
}

interface PanelRenderContext {
  body: HTMLElement;                  // empty element to fill
  tab: string | null;
  ui: SettingsBuilder;                // the builder, see 04_settings.md
  helios: Helios | undefined;
  settings: SettingsStore;
  signal: AbortSignal;                // aborts when the tab changes or the panel closes
  panel: HeliosPanel;
}
```

This is the mockup's `registerPanel` contract ([panel-registry.js](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/panel-registry.js), documented in [extensions.md](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/extensions.md)) with `requires`, `order`, `view`, `settings` and `panel` added.

**`tools`** (canvas toolbar items; see [08_bars_and_tools.md](08_bars_and_tools.md))

```ts
type Dynamic<T> = T | ((helios: Helios | undefined) => T);

interface ToolSpec {
  id: string;
  group: 'edit' | 'select' | 'view' | string;
  label: Dynamic<string>;
  icon?: Dynamic<string>;
  text?: Dynamic<string>;             // a short text face instead of an icon
  order?: number;
  requires?: string[];
  visible?(helios): boolean;
  enabled?(helios): boolean;
  pressed?(helios): boolean;          // toggle tools
  exclusive?: string;                 // a set of tools of which one is pressed
  busy?(helios): boolean;
  run?(helios, event): void | Promise<void>;
  command?: string;                   // run and enabled come from a command
  menu?(helios): MenuItemSpec[];      // opens a menu instead of running
  menuOrientation?: 'vertical' | 'horizontal';
  watch?: string[];                   // state keys or Helios events that change any dynamic value
  render?(context): HTMLElement;      // a custom item
}
```

**`commands`**

```ts
interface CommandSpec { id: string; label: string; shortcut?: string | string[]; enabled?(): boolean; run(event?): void | Promise<void>; group?: string; }
```

Built-in commands and the shortcut rules are in [08_bars_and_tools.md](08_bars_and_tools.md#8-commands-and-shortcuts).

**`arrangements`** (named arrangements of panels; see [07_docks_and_arrangement.md](07_docks_and_arrangement.md#9-named-arrangements))

```ts
interface ArrangementSpec { id: string; name: string; caption?: string; panels: { key: string; tab?: string; dock: string; width?: number; pinned?: boolean }[]; }
```

**`analysis`** (see [09_data_and_charts.md](09_data_and_charts.md) and [11_views_project_and_data.md](11_views_project_and_data.md))

The mockup's `registerAnalysisMethod` contract, unchanged ([analysis-methods.js](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-methods.js)).

**`generators`** (network models offered by the dialog "Generate network": `{ id, label, parameters, generate(values) }`; see [13_shell_and_documents.md](13_shell_and_documents.md#8-dialogs-that-create-or-open)). **`presets`** (which parts a workspace creates; see [13_shell_and_documents.md](13_shell_and_documents.md#3-presets)).

**`controls`** kind to class (section 7.5). **`icons`** name to path data (section 14). **`strings`** key to text (section 13). **`themes`** name to theme ([02_themes_and_tokens.md](02_themes_and_tokens.md)).

### 8.3 Capabilities

`requires` names capabilities. The shell computes them from the Helios instance and the host's options and hides contributions that need a missing one.

| Capability | True when |
| --- | --- |
| `helios` | a Helios instance is present |
| `network` | a network is shown: false for an empty workspace, where the previous renderer is parked ([13](13_shell_and_documents.md)) |
| `storage` | `helios.storage` is a real storage manager, not the dummy one |
| `editing` | network editing is enabled on the instance |
| `selection` | the selection behavior is attached |
| `files` | the host allows opening and saving network files (replaces `showNetworkFileActions`) |
| `sessions` | `storage` and the host allows session management (replaces `showSessionTab`) |
| `sync` | the host provides a sync target (replaces `showPersistenceSync`) |
| `export` | the exporter behavior is attached |
| `3d` | the view is in three dimensions (changes at run time) |

A host can set or override a capability: `new HeliosUI({ helios, capabilities: { files: false } })`.

### 8.4 Checks

| # | Check | How to verify |
| --- | --- | --- |
| core-registry-01 | A panel registered on one workspace does not appear in another workspace on the same page. | Two workspaces |
| core-registry-02 | `unregister` of a built-in on one workspace leaves it in the other. | Two workspaces |
| core-registry-03 | The two examples in the mockup's `extensions.md` run with only the import path changed. | Port of `heliosweb-dev/tests/studio-extension-guide.mjs` |
| core-registry-04 | A panel with `requires: ['storage']` is absent from the rail when storage is off, and appears when a storage manager is attached. | Browser test |
| core-registry-05 | `subscribe` fires once per register and unregister. | Node test |
| core-registry-06 | In every collection, registering an id twice in one registry throws; with `{ replace: true }` or `set` it replaces; an id of the parent registry is shadowed without an error. | Node test over every collection |

---

## 9. Overlay layer

`src/ui/core/overlay.js`.

Menus, popovers, tooltips, drag guides and notices are transient layers. They must stay inside their workspace's theme scope and above its panels.

1. Each scope has one overlay layer: an element with the class `helios-overlay-layer`, appended as the last child of the workspace (or of the `<helios-scope>`, or of the root when neither exists). It covers the scope, ignores pointer events itself and lets its children receive them.
2. A component asks for it with `this.context('overlay')` and calls `overlay.mount(element, { anchor, placement, modal })`. It returns a handle with `update()` and `remove()`.
3. Modal surfaces use the native `<dialog>` element's top layer (`showModal()`). Menus and popovers use the `popover` attribute where the browser supports anchoring them reliably, and otherwise are positioned by `overlay.js`. **Mockup**: the workspace drawer uses `popover="auto"` ([index.html 37](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/index.html#L37)) and menus use `<dialog id="dialog">` (line 80).
4. Because top-layer elements escape the theme scope's subtree only visually, they stay DOM descendants of the overlay layer and inherit its tokens.
5. Placement: `overlay.js` computes a position from the anchor rectangle and a preferred side, flips to the opposite side when there is no room, and clamps to the scope with a margin of 8 pixels. It repositions on scroll of any ancestor, on resize of the scope, and when the anchor moves.
6. Stacking order inside the layer comes from tokens, not from numbers in component sheets:

| Token | Layer |
| --- | --- |
| `--helios-ui-z-dock` | docked panels |
| `--helios-ui-z-toolbar` | canvas toolbar |
| `--helios-ui-z-rail` | navigation rail and strip |
| `--helios-ui-z-window` | floating windows (the window manager orders windows inside this layer) |
| `--helios-ui-z-sheet` | phone sheet |
| `--helios-ui-z-guide` | drag guides |
| `--helios-ui-z-popover` | menus, popovers, drawers |
| `--helios-ui-z-tooltip` | tooltips |
| `--helios-ui-z-notice` | notices |

Checks:

| # | Check | How to verify |
| --- | --- | --- |
| core-overlay-01 | A menu opened in a light-themed scope on a dark page is light. | Computed background of the menu |
| core-overlay-02 | Nothing is appended to `document.body` when a menu, tooltip or drag guide opens inside a workspace. | `MutationObserver` on `body` |
| core-overlay-03 | A menu near the right edge of the scope opens to the left and stays inside the scope. | Bounding boxes |
| core-overlay-04 | Removing the workspace removes every open overlay. | Count nodes after `remove()` |

---

## 10. Pointer sessions

`src/ui/core/pointer.js`.

The mockup implements dragging five times (panel drag, float resize, dock resize, sheet grip, mapping cables) with the same steps. One helper replaces them.

```js
import { dragSession } from '../../core/pointer.js';

dragSession(this, handle, {
  threshold: 4,                               // pixels before the drag starts
  touchAction: 'none',
  start({ x, y, event }) { /* return false to refuse */ },
  move({ x, y, dx, dy, event }) { /* called at most once per frame */ },
  end({ x, y, dx, dy, cancelled }) { /* always called once after start */ },
});
```

Rules:

1. The session starts on `pointerdown` with the primary button, and only after the pointer has moved `threshold` pixels. A press without movement stays a click.
2. The helper captures the pointer on the handle, so the drag continues outside the element and outside the window.
3. `move` is throttled to one call per animation frame, with the latest position.
4. `end` runs exactly once: on `pointerup`, on `pointercancel`, when Escape is pressed (`cancelled: true`), or when the element is disconnected.
5. While a session is active, text selection is suppressed on the scope and the scope has `data-dragging`.
6. Pinch zoom and scroll gestures on a phone are not captured unless `touchAction: 'none'` is requested.

Checks:

| # | Check | How to verify |
| --- | --- | --- |
| core-pointer-01 | A press and release without movement does not call `start`. | Browser test |
| core-pointer-02 | Releasing the pointer outside the window ends the session. | Dispatch `pointerup` on `window` |
| core-pointer-03 | Escape during a drag calls `end` with `cancelled: true`. | Browser test |
| core-pointer-04 | Removing the element during a drag calls `end`. | Browser test |

---

## 11. Focus

`src/ui/core/focus.js`.

| Helper | Purpose |
| --- | --- |
| `rovingFocus(container, { selector, orientation, wrap })` | One item is tabbable. Arrow keys move, Home and End jump. Used by every `HeliosBar`, by tab bars, segmented controls and menus. |
| `returnFocus(trigger)` | Remembers the trigger of an overlay and restores focus to it on close, if it is still in the document. |
| `firstFocusable(root)` | Finds where focus goes when a surface opens. |

Rules:

1. Every interactive element is reachable with Tab or with arrow keys inside a composite.
2. Focus is visible: `outline: 2px solid var(--helios-ui-focus-ring)` on `:focus-visible`. The token is a colour, as it is in the current library.
3. Opening a menu, dialog or drawer moves focus into it. Closing returns focus to the trigger.
4. Escape closes the topmost overlay only.
5. A modal dialog traps focus (the native `<dialog>` does). Non-modal surfaces never trap focus.

---

## 12. Layout mode

`src/ui/core/layoutMode.js`.

The mockup decides its layout with viewport media queries. The library decides it from the size of the workspace element, so an embed in a notebook cell gets the right layout.

### 12.1 Modes

| Mode | Condition on the workspace's width `w` and height `h`, in CSS pixels | Mockup query |
| --- | --- | --- |
| `desktop` | `(w >= 801 and h >= 501) or w >= 1001` | `(min-width:801px) and (min-height:501px), (min-width:1001px)` ([workspace-layout.js 2](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/workspace-layout.js#L2)) |
| `phone` | not desktop | `(max-width:800px), (max-width:1000px) and (max-height:500px)` |

Modifiers, exposed as separate attributes:

| Attribute on the workspace | Condition | Mockup query |
| --- | --- | --- |
| `data-layout="desktop"` or `"phone"` | as above | |
| `data-narrow` | desktop and `w <= 1180` | `(801px <= width <= 1180px) and (min-height:501px), (1001px <= width <= 1180px)` ([studio.css 646](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L646)) |
| `data-landscape` | phone and `w > h` and `w >= 560` | `(orientation:landscape) and (min-width:560px) and (max-width:1000px) and (max-height:500px)` ([workspace.css 94](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/workspace.css#L94)) |
| `data-touch` | `(pointer: coarse)` matches, or the mode is `phone` | `(pointer:coarse),(max-width:800px),...` |

### 12.2 Who owns the mode

1. `layoutMode.js` observes the workspace with a `ResizeObserver` and computes the mode.
2. It reports width and height to `InterfaceBehavior`, which stays the owner of the published mode ([InterfaceBehavior.js](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/InterfaceBehavior.js)). The behavior's `fullscreen` mode corresponds to `phone`, and `desktop` to `desktop`. Its `compact` mode is kept for the deprecated layer only. Core change C4 adds the height input.
3. The workspace writes the attributes above and provides the `layout` context.
4. A host can force a mode: `new HeliosUI({ helios, layout: 'phone' })`.
5. Without a workspace, a component uses pointer media queries only and never changes structure.

### 12.3 What changes with the mode

| Part | Desktop | Phone |
| --- | --- | --- |
| Navigation rail | a column at the inline start | a strip along the bottom edge |
| Panels | docked on four sides or floating | one panel at a time in a bottom sheet |
| Canvas toolbar | 35 pixel tools | 39 pixel tools (measured, `reference/metrics.json`) |
| Controls | pointer sizes | touch sizes |
| Tabs | inline, stacked or icons, chosen by fit | touch layout |

Each component's specification lists its own differences.

### 12.4 Checks

| # | Check | How to verify |
| --- | --- | --- |
| core-layout-01 | A workspace 700 pixels wide inside a 1600 pixel window has `data-layout="phone"`. | Fixture with a fixed-size container |
| core-layout-02 | A workspace 900 by 480 pixels has `data-layout="phone"`. A workspace 1100 by 480 has `data-layout="desktop"`. | Fixture |
| core-layout-03 | Resizing the container across 801 pixels switches the mode once, without an error and without losing the open panel. | Resize in a test |
| core-layout-04 | `InterfaceBehavior` reports the same mode as the workspace attribute. | Read both |

---

## 13. Strings

`src/ui/core/strings.js`.

1. Every user-visible string has a key. The English catalogue lives in `src/ui/core/strings.en.js` as one flat object.
2. `this.t('panel.close', { name: 'Scene' })` returns `Close Scene`. Parameters are written in braces in the text: `'panel.close': 'Close {name}'`.
3. A host overrides keys for a scope: `ui.strings.set({ 'panel.close': 'Dismiss {name}' })`, or the `strings` property of `<helios-scope>`.
4. A missing key returns the key itself and logs one warning per key.
5. Labels of settings come from the state entry (`ui.label`), not from the catalogue. The catalogue can still override one: the key `setting.<state key>.label` wins when present.
6. Plurals use two keys with the suffixes `.one` and `.other`, chosen with `Intl.PluralRules`.

A source-rule check flags a string literal passed to `textContent`, `aria-label`, `title` or `placeholder` in a component or view file.

---

## 14. Icons

`src/ui/core/icons.js`.

1. An icon is path data for a 24 by 24 view box, drawn with a stroke of `currentColor`. **Mockup** ([catalog.js 1-45](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/catalog.js#L1-L45)).
2. `icon(name)` returns an `<svg aria-hidden="true">` element. An unknown name returns the `panel` icon.
3. Built-in names start from the mockup's set, renamed where the mockup used a panel id:

| Library name | Mockup name | Used for |
| --- | --- | --- |
| `nodes`, `edges`, `labels`, `density`, `legends` | same | mapping tabs |
| `attributes` | `fields` | data tab |
| `overview` | `contents` | workspace tab |
| `import`, `history`, `network` | same | workspace and data tabs |
| `inspector` | `inspect` | inspect tab |
| `selection` | `select` | inspect tab |
| `filters` | `filter` | inspect tab |
| `interaction` | `states` | inspect tab |
| `layout`, `camera` | same | layout and scene tabs |
| `scene-tab` | `canvas` | scene tab |
| `rendering` | `advanced` | scene tab |
| `figure` | same | export tab |
| `panel`, `detach`, `pin`, `sheet-height` | same | panel chrome |
| `workspace`, `data`, `analyze`, `scene` | same | rail |
| `inspect` | `explore` | rail |
| `mapping` | `style` | rail |
| `layout-run` | `motion` | rail |
| `export` | `output` | rail |

4. The canvas toolbar's icons move from `canvas-tools.js` and from the core quick controls into the same registry. [08_bars_and_tools.md](08_bars_and_tools.md) lists them.
5. A host adds or replaces icons: `ui.icons.set('lab-flask', 'M9 3h6...')`.

---

## 15. Errors and lifetimes

1. **A view that throws does not break the workspace.** The panel catches an error from `activate()` or from a render function, shows it in the panel body with a Retry button, and logs it. **New**
2. **Asynchronous work respects the signal.** Every view receives a `signal`. After each `await`, the view checks `signal.aborted` and stops. The panel aborts the signal when the tab changes, when the panel closes, and when the network is replaced. **Mockup** ([panel-registry.js](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/panel-registry.js), `render({ signal })`)
3. **Destroying the interface removes everything.** `ui.destroy()` removes the workspace element, which aborts every component's signal. After it, no listener of the library remains on `window`, `document` or the Helios instance. **Current** (`HeliosUI.destroy`)
4. **Network replacement.** When Helios emits `network:replaced`, every open view receives `refresh('network')`. Views must not hold references to attributes or buffers of the old network. **Mockup** ([studio.js 1037-1043](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L1037-L1043))

Checks:

| # | Check | How to verify |
| --- | --- | --- |
| core-life-01 | A registered panel whose render function throws shows the message in its body, and other panels keep working. | Browser test |
| core-life-02 | After `ui.destroy()`, `getEventListeners`-style accounting shows no library listener on `window` or `document`. | Wrap `addEventListener` in the test and compare counts |
| core-life-03 | Switching tabs while a view awaits a long task leaves no content from the old tab. | Port of the mockup analysis test's cancel case |
| core-life-04 | Replacing the network with panels open throws no error and every view redraws. | Browser test |

---

## 16. Performance rules

These are requirements, checked by the performance scripts under `scripts/performance`.

1. **No dense JavaScript copy of graph data.** A table, picker or chart reads WASM buffers inside `withBufferAccess` and copies out only the rows or bins it draws. It never keeps a typed-array view across a call that can allocate. (Monorepo rule: allocate first, view second.)
2. **Virtual lists.** `HeliosDataTable` renders fewer than 30 rows whatever the network size. **Mockup** (`heliosweb-dev/tests/data-table.mjs`).
3. **Writes are batched per frame** (section 7.2 rule 2).
4. **No layout work per frame while idle.** A component reads layout (`getBoundingClientRect`, `offsetWidth`) only in response to a `ResizeObserver`, a user event or its own update. It never runs a polling `requestAnimationFrame` loop. Animations stop when their element is hidden.
5. **The canvas keeps its frame rate.** With docks open on a million-node network, frame time stays within 5 percent of the docks-closed frame time.
6. **Opening a panel is lazy.** A view builds its content when its tab is first shown, not when the workspace starts.
7. **Start-up budget.** Creating the shell adds less than 50 milliseconds on the reference laptop before the first frame, measured with the `studio` preset and no panel open.

---

## 17. Packaging

### 17.1 Entries

| Import | File | Contains |
| --- | --- | --- |
| `helios-web` | `dist/helios-web.es.js`, `dist/helios-web.umd.cjs` | The engine. The deprecated interface names as static re-exports of the interface chunk, which the engine itself loads with a dynamic import ([14, section 3](14_compatibility.md#3-exports)). |
| `helios-web/ui` | `dist/helios-web-ui.es.js` | The component library, the shell and the compat layer. No engine code. |

`package.json` changes:

```json
{
  "exports": {
    ".":    { "types": "./src/index.d.ts",    "import": "./dist/helios-web.es.js", "require": "./dist/helios-web.umd.cjs" },
    "./ui": { "types": "./src/ui/index.d.ts", "import": "./dist/helios-web-ui.es.js" }
  }
}
```

`vite.config.js` gets a second library entry (`src/ui/index.js`, ES format, `helios-network` external). The UMD build keeps one file that includes the interface, because UMD consumers load one script.

### 17.2 How the engine reaches the interface

`Helios({ ui: true })` must work with one import. `src/Helios.js` loads the interface with a dynamic `import('./ui/index.js')` when `options.ui` is truthy, as its auto-creation does today near line 16,132. A page with `ui: false` never downloads the interface chunk.

### 17.3 Types

`scripts/generate-types.mjs` writes `src/index.d.ts` today. It gains a second output, `src/ui/index.d.ts`, built from the JSDoc of the files under `src/ui`. Neither file is edited by hand.

### 17.4 Checks

| # | Check | How to verify |
| --- | --- | --- |
| core-package-01 | `import { HeliosSlider } from 'helios-web/ui'` in a bundler project does not include the renderer. | Build a fixture and assert the output is under the budget set in phase 2 |
| core-package-02 | A page that creates `Helios` with `ui: false` requests no interface chunk. | Network log in a browser test |
| core-package-03 | `npm run types:check` passes with both declaration files. | CI |
| core-package-04 | The UMD build exposes `HeliosWeb.HeliosUI`. | Load the UMD file in a page |

---

## 18. A complete component, start to finish

`HeliosSwitch` is the smallest real control. Implement it first and use it as the pattern for the rest.

```js
// src/ui/components/controls/HeliosSwitch.js
import { HeliosControl } from './HeliosControl.js';
import { switchStyles } from './HeliosSwitch.styles.js';

/**
 * An on and off control.
 * @public
 * @fires input - `{ value }` when the value changes
 * @fires change - `{ value, previous }` when the value is committed
 */
export class HeliosSwitch extends HeliosControl {
  static tag = 'helios-switch';
  static styles = [switchStyles];
  static properties = {
    value: { type: Boolean, default: false },
    /** Text shown beside the track for each state. Empty hides the text. */
    onLabel: { type: String, attribute: 'on-label', default: '' },
    offLabel: { type: String, attribute: 'off-label', default: '' },
  };

  #text;

  render() {
    this.setAttribute('role', 'switch');
    this.tabIndex = 0;
    this.#text = this.el('span', { class: 'helios-switch__text' });
    const track = this.el('span', { class: 'helios-switch__track' },
      this.el('span', { class: 'helios-switch__thumb' }));
    this.append(this.#text, track);
  }

  connected() {
    this.listen(this, 'click', () => this.#toggle());
    this.listen(this, 'keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); this.#toggle(); }
    });
  }

  update(changed) {
    super.update(changed);                               // label, disabled, status, busy
    this.setAttribute('aria-checked', String(this.value));
    this.#text.textContent = this.value
      ? (this.onLabel || this.t('switch.on'))
      : (this.offLabel || this.t('switch.off'));
  }

  #toggle() {
    if (this.disabled || this.busy) return;
    this.commit(!this.value);                            // HeliosControl: writes the store, emits input and change
  }
}
```

Standalone:

```html
<helios-switch label="Show labels" value></helios-switch>
<script type="module">
  import { defineHeliosUI } from 'helios-web/ui';
  defineHeliosUI();
  document.querySelector('helios-switch').addEventListener('change', (event) => {
    console.log(event.detail.value);
  });
</script>
```

Bound to Helios state:

```html
<helios-scope id="scope">
  <helios-switch key="behaviors.appearance.shadedEnabled"></helios-switch>
</helios-scope>
```

In a panel, with a label column and a mark:

```html
<helios-setting key="behaviors.appearance.shadedEnabled"></helios-setting>
```

Its gallery entry (`docs/ui-gallery/entries/switch.js`) shows off, on, disabled, busy, changed, and each of those in the three themes and in touch size. Its test (`tests/ui-switch.spec.js`) asserts the checks listed in [03_controls.md](03_controls.md).

---

## 19. Checks for the foundation

`tests/ui-source-rules.test.js` is a Node test that reads the files under `src/ui` (excluding `compat/` where noted) and fails on any of these:

| # | Rule | Applies to |
| --- | --- | --- |
| rules-01 | An import that breaks the table in section 1 | all |
| rules-02 | `customElements.define(` | all except `core/define.js` |
| rules-03 | `createElement('helios-` or `createElement("helios-` | all |
| rules-04 | `document.getElementById`, `document.querySelector`, `document.body`, `document.documentElement` | all except `core/` and `compat/` |
| rules-05 | `window.addEventListener`, `document.addEventListener` not inside a `this.listen(` call | all except `core/` |
| rules-06 | A colour literal in a `*.styles.js` file | all except `theme/` |
| rules-07 | `!important`, an id selector, a tag selector, or a `width`/`height` media query in a `*.styles.js` file | all |
| rules-08 | More than one class extending a `Helios*` element class in one file | `components/`, `views/` |
| rules-09 | A concrete element class without `static tag` | all |
| rules-10 | An element class that is not exported from `src/ui/index.js` | `components/`, `views/`, `workspace/` |
| rules-11 | A component with no entry in the gallery manifest | `components/` |
| rules-12 | A string literal assigned to `textContent`, `title`, `placeholder` or `aria-label` | `components/`, `views/`, `workspace/` |
| rules-13 | A module-level `let` or a module-level `Map`, `Set` or `WeakMap` that is mutated after load | all except `core/define.js`, `core/styles.js`, `core/ids.js` and the default registry |
| rules-14 | `localStorage`, `sessionStorage` or `indexedDB` | all |

The foundation is done when the checks in sections 2 to 17 and these rules pass on a tree that contains `HeliosSwitch`, `<helios-scope>`, `MemorySettings`, `HeliosStatesStore` and the dark theme.
