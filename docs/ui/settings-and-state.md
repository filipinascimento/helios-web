# Settings and state

Every setting the interface shows is a key of a settings store. With a Helios instance the store is `helios.states`, the engine's state manager: the same keys the engine reads, writes, saves with a session and restores. A control is bound to a key; it does not call engine methods. This is why a panel needs no code to load, save, reset or follow a setting.

## State keys

The engine registers one entry per setting under a dotted key: `behaviors.appearance.nodeSizeScale`, `behaviors.labels.mode`, `behaviors.legends.enabled`, `scene.dimension`, `density.bandwidth`, `editing.enabled`, `behaviors.layout.layoutType`. An entry has a type, a default, and a `ui` part that says how to show it:

```js
helios.states.register('lab.hubs.threshold', {
  type: 'number',
  default: 3,
  scope: 'workspace',
  ui: { label: 'Threshold', description: 'Least degree of a hub.', min: 0, max: 50, step: 1, sliderMin: 0, sliderMax: 20 },
});
```

| `ui` field | Effect on the control |
| --- | --- |
| `label`, `description` | The row's label and the tooltip. |
| `min`, `max`, `step` | The limits of the value and its step. |
| `sliderMin`, `sliderMax` | The ends of a slider; with both ends the number gets a slider beside its field. |
| `scale` | `'log'` for a logarithmic slider. |
| `options` | The choices of a select or a segmented control (a list, or a function called each time the entry is read). |
| `controller` | The kind of control, when the type does not say it: `'switch'`, `'slider'`, `'number'`, `'select'`, `'segmented'`, `'color'`, `'text'`, or any registered control kind (`'direction'`, `'palette'`, a kind of yours); `'custom'` for a value that a view draws itself. |
| `unit`, `mode`, `debounceMs` | The unit after the value; the mode of a control that has one (the globe's `'light'` or `'axis'`); how often a value is written while it changes. |

`persist: false` keeps a value out of what is saved. The entry's `scope` (`user`, `workspace`, `network`, `session`) is the engine's classification of the value.

## Settings stores

A store has one contract, whoever implements it:

| Method | Meaning |
| --- | --- |
| `get(key)` | The value. |
| `set(key, value, { source, reason })` | Writes a value. A control writes with `source: 'ui'`. |
| `reset(keyOrPrefix)` | Returns a key, or every key under a prefix, to its default. |
| `status(keyOrPrefix)` | `{ state, value, default }`, where `state` is `'default'`, `'changed'` or `'partial'` (some keys under a prefix changed). |
| `entry(key)`, `entries(prefix)` | The entry of a key; the entries under a prefix. |
| `subscribe(keyOrPrefix, callback, { immediate })` | Calls `callback({ key, value, previous, source })` on a change. Returns what stops it. |
| `transaction(run)` | Runs several writes and notifies once. |
| `register(key, entry)` | Adds an entry. A value the key already holds (from a restored session) is kept. |

The library has two stores:

- `HeliosStatesStore` adapts `helios.states`. A scope or a workspace with a `helios` makes one by itself; you rarely construct it.
- `MemorySettings` keeps values in memory, for pages without Helios and for tests.

```js
import { MemorySettings } from 'helios-web/ui';

const settings = new MemorySettings({
  'demo.size': { type: 'number', default: 1, ui: { label: 'Size', min: 0, max: 4, step: 0.1 } },
  'demo.mode': { type: 'string', default: 'auto', ui: { label: 'Mode', options: [['auto', 'Auto'], ['fixed', 'Fixed']] } },
});
settings.set('demo.size', 2);
settings.status('demo.size').state;   // 'changed'
settings.snapshot();                  // { 'demo.size': 2 }: the values that differ from their defaults
```

`new MemorySettings(entries, values)` takes the entries and, optionally, values that differ from the defaults.

## Setting rows

`<helios-setting key="…">` is one setting as a row: it reads the entry of its key, chooses the control, binds it, and shows the label and the mark.

```html
<helios-setting key="behaviors.labels.fontSizeScale"></helios-setting>
<helios-setting key="behaviors.appearance.nodeSizeScale" min="0" max="100" soft-max="3" step="0.01"></helios-setting>
<helios-setting key="behaviors.appearance.shadedLightColor" control="color" when="behaviors.appearance.shadedEnabled"></helios-setting>
```

| Property | Meaning |
| --- | --- |
| `key` | A key of the nearest store. An alias is accepted. |
| `label`, `hint` | Override the entry's label and description. |
| `control` | A control kind instead of the one the entry asks for. |
| `when` | The row is shown while this holds: a key, `'!key'`, or a function `(get) => boolean`. |
| `props` | Properties given to the control. |
| `layout` | `'columns'` (label beside the control), `'spread'`, `'stacked'` (label above), `'bare'` (no label cell). |

The attributes `min`, `max`, `step`, `soft-min`, `soft-max`, `scale`, `options`, `unit`, `digits`, `allow-reverse`, `disabled`, `read-only` and `placeholder` are passed to the control.

A key whose entry has no control of its own (a mapper, a rule) is drawn by the renderer registered under that key in `registry.settingRenderers`; otherwise it has no row.

Other elements of the family: `<helios-setting-row label="…">` puts a label beside any control of yours; `<helios-setting-group heading="…">` is a group of rows with a heading (and, with `toggle-key`, a switch in the heading that turns the group on and off); `<helios-disclosure heading="…">` is a line that opens to show less-used settings, and remembers whether it is open when it has a `name`; `<helios-setting-note text="…">` is a line of muted text.

## The setting mark

The dot after a label shows that a setting differs from its default. Pressing it (or Enter or Space on it) opens a menu with one item, "Reset to default", which restores the default; Escape or a press outside closes the menu and changes nothing.

- A row has a mark of its own; a group and a disclosure show a summary mark for the keys inside them, open or closed.
- `<helios-setting-mark key="behaviors.appearance" scope name="Appearance">` covers every key under a prefix; `keys` lists keys explicitly. The item of its menu says what it covers and how many settings would change ("Reset 3 settings of Appearance to defaults"), and resets them in one transaction.
- The menu is the component registered as `menu` (the context `menus`): a page that defines single classes calls `registerBuiltins()`. `mark.restore()` resets without the menu.
- Before a reset the mark dispatches `helios-before-reset` (`{ key, scope, keys }`, cancelable), after it `helios-reset`.
- A control dispatches `helios-status` (`{ status, previous }`) when it becomes changed, or default again.

## Bound controls

Any control takes a `key`. With a store in its scope it is bound: it reads the key, writes it as the user edits, follows changes made elsewhere, and takes its label, hint, limits and options from the entry unless you set them.

```html
<helios-slider key="behaviors.appearance.nodeSizeScale" min="0" max="4"></helios-slider>
<helios-switch key="behaviors.legends.enabled"></helios-switch>
<helios-select key="behaviors.labels.mode"></helios-select>
```

A control dispatches `input` (`{ value, key }`) while the value changes and `change` (`{ value, previous, key }`) when it is committed. Uncommitted values are written at most once per frame (`throttle`). A control without a key holds its own `value`; listen to `change`.

## The settings builder

Views and render functions receive a `SettingsBuilder` as `ui`. It makes rows and controls that are bound to keys.

| Method | Makes |
| --- | --- |
| `setting(key, { label, hint, control, when, props, layout })` | A `HeliosSetting` row for a registered key. The same element for the same key in one draw. |
| `row(label, control, { layout, hint })` | A labelled row around any control. |
| `group(title or { id, title }, ...children)` | A group under a heading. |
| `part(id, title, ...children)` | A group that can open as a panel of its own (a section). |
| `effect(id, title, toggleKey, ...children)` | A section with a switch in its heading. |
| `more(label or { name, title }, ...children)` | A disclosure. |
| `number`, `interval`, `toggle`, `select`, `segment`, `modeSwitch`, `color`, `direction`, `text` | A control: `(key, initial, …, change)`. |
| `action(label, run, variant)`, `note(text)`, `control(kind, props)` | A button, a note, a control of a registered kind. |
| `get(key, fallback)`, `set(key, value)` | Reads and writes the store. |

The key of a control is one of three things:

- `null`: the control is standalone and starts at `initial`;
- a registered key or alias: the control is bound, and `initial` is ignored;
- any other key: an **implicit entry** is registered for the panel with `initial` as its default (scope `workspace`), so the value is saved with the session, has a mark and resets, with no registration code. Prefix such keys with the panel's id (`lab.hubs.threshold` in the panel `lab.hubs`); the builder warns about a key outside the panel's own prefixes.

```js
ui.panels.register({
  id: 'lab.hubs',
  name: 'Hubs',
  render({ body, ui: build }) {
    body.append(build.group('Highlight',
      build.setting('behaviors.appearance.nodeSizeScale'),
      build.row('Threshold', build.number('lab.hubs.threshold', 3, { min: 0, max: 10 })),
      build.more('Colours', build.row('Hub colour', build.color('lab.hubs.color', '#ffb000')))));
  },
});
```

## Schemas

A schema describes a settings panel as data. `HeliosSettingsView` (`<helios-settings-view>`) draws it, and a panel specification with `schema` uses it.

```js
const view = document.createElement('helios-settings-view');
view.schema = {
  id: 'lab.hubs',
  sections: [
    {
      id: 'highlight',
      title: 'Highlight',
      toggleKey: 'lab.highlight.enabled',
      items: [
        'lab.highlight.threshold',
        { key: 'lab.highlight.size', label: 'Size', step: 0.5 },
        { type: 'disclosure', title: 'Colours', name: 'lab.highlight.colours', items: ['lab.highlight.color'] },
        { type: 'action', label: 'Fit', command: 'view.fit' },
        { type: 'note', text: 'Applies to nodes above the threshold.' },
        { type: 'custom', id: 'lab.preview' },
      ],
    },
  ],
};
view.renderers = { 'lab.preview': () => document.createTextNode('Preview') };
```

A section is `{ id, title, items, tab?, toggleKey?, detachable? }`; `tab` puts it in a tab of a panel. An item is a key, `{ key, label, control, when, layout, props, min, max, step }`, or `{ type: 'disclosure' | 'action' | 'note' | 'custom', … }`. The 0.12 fields `inputMin`, `inputMax` and `suggested` of an item are read as the control's `min`, `max` and slider range. Changing `schema` keeps the rows whose keys are still shown. The helpers `normalizePanelSchema`, `panelSchemaKeys`, `panelSchemaSectionKeys`, `panelSchemaStatus`, `panelSchemaSectionStatus`, `resolvePanelItemLabel` and `humanizeControlLabel` are exported.

## Persistence

Nothing in a panel saves or loads. The engine's state manager keeps every value; the engine's storage (when the instance has one) saves the values that differ from their defaults with the session and restores them, and a portable network file carries them. Because a control follows its key, a restored value appears in the control by itself, also in a panel that was closed when the session arrived. The arrangement of the panels is the key `ui.arrangement`, the theme `ui.theme`, the surface `ui.surface`, the rail's fold `ui.rail.expanded`: they travel the same way.

## Outside a workspace

A bound control needs a store in its scope. A `<helios-scope>` with `helios` provides one over `helios.states`; with `settings`, the store you give.

```html
<helios-scope id="tuning" theme="light">
  <helios-setting key="behaviors.appearance.nodeSizeScale"></helios-setting>
  <helios-value-control key="behaviors.labels.fontSizeScale"></helios-value-control>
</helios-scope>
```

```js
import { defineHeliosUI } from 'helios-web/ui';

defineHeliosUI();
document.querySelector('#tuning').helios = helios;
```

A scope overrides only what it is given: a scope with only `theme` set leaves the store to the scope or workspace around it. With a `HeliosUI`, `ui.scope(element)` binds markup you wrote to the interface's store, registry, strings and theme.

### Without a Helios instance

```js
import { defineHeliosUI, MemorySettings } from 'helios-web/ui';

defineHeliosUI();
const settings = new MemorySettings({
  'demo.size': { type: 'number', default: 1, ui: { label: 'Size', min: 0, max: 4, sliderMin: 0, sliderMax: 4, step: 0.1 } },
  'demo.visible': { type: 'boolean', default: true, ui: { label: 'Visible' } },
});
const scope = document.querySelector('#demo');   // <helios-scope id="demo"> with <helios-setting key="demo.size"> inside
scope.settings = settings;
settings.subscribe('demo', ({ key, value }) => console.log(key, value));
```

## A store of your own

A store of the host's own implements the contract above. The shortest way is to extend `MemorySettings` and keep its values where your application keeps state:

```js
import { MemorySettings } from 'helios-web/ui';

class SavedSettings extends MemorySettings {
  constructor(entries, storageKey) {
    super(entries, JSON.parse(localStorage.getItem(storageKey) ?? '{}'));
    this.storageKey = storageKey;
  }

  set(key, value, options) {
    super.set(key, value, options);
    localStorage.setItem(this.storageKey, JSON.stringify(this.snapshot()));
  }

  reset(keyOrPrefix) {
    super.reset(keyOrPrefix);
    localStorage.setItem(this.storageKey, JSON.stringify(this.snapshot()));
  }
}

const settings = new SavedSettings({ 'demo.size': { type: 'number', default: 1 } }, 'my-app.settings');
document.querySelector('#demo').settings = settings;
```

A store given to a scope or to `<helios-workspace settings>` wins over the one made from `helios`.
