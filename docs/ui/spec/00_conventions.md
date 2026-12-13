# Conventions for the Helios UI specifications

Every file in this folder follows the rules on this page. Read it before writing or implementing a specification.

## 1. What the specifications describe

The Helios UI component library is a rebuild of the Studio workspace mockup inside `helios-web`. Each specification file covers one family of components. For every component it states what to build, shows what it looks like in the mockup, gives an example of its use, and lists checks an implementer runs to confirm the result.

Two code bases are the sources of truth. Both are pinned to a commit, so line references stay valid.

| Source | What it is | Pinned at | Local path |
| --- | --- | --- | --- |
| The mockup | Studio workspace prototype | `heliosweb-dev` `f7f29cd` | `heliosweb-dev/concepts/workspace/studio/` |
| The current library | `helios-web` with the current `HeliosUI` | `helios-web` `origin/dev` `489f14a` (0.12.1) | a checkout of that commit |

The mockup runs at <https://dev.heliosweb.io/concepts/workspace/studio/>. Its address takes three parameters:

| Parameter | Values | Effect |
| --- | --- | --- |
| `tool` | `workspace`, `data`, `explore`, `analyze`, `style`, `motion`, `scene`, `output` | Opens that panel |
| `tab` | a tab id of that panel | Selects the tab |
| `panelSurface` | `glass`, `solid`, `auto` | Sets the panel material |
| `renderer` | `webgl`, `webgpu` | Forces a renderer |

For example, <https://dev.heliosweb.io/concepts/workspace/studio/?tool=style&tab=nodes> opens the mapping editor for nodes.

## 2. How to cite

Every statement about existing behaviour carries a reference a reader can open.

- **Mockup source:** file and lines, linked to the pinned commit.
  `[controls.js 387-412](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L387-L412)`
- **Current library source:** file and lines, linked to the pinned commit.
  `[Panel.js 120-180](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/Panel.js#L120-L180)`
- **Mockup, live:** a deep link plus the steps to reach the state.
- **Reference image:** a file in `reference/images/`, named in `reference/manifest.json`. Write it as a Markdown image with a relative path, for example `![Panel header](reference/images/component-panel-header.png)`.
- **Measured value:** a number from `reference/metrics.json`, `reference/tokens.json` or `reference/controls.json`. Say which file it came from. If you measure something yourself, state the viewport and how you measured it.
- **Mockup test:** the script in `heliosweb-dev/tests/` that already checks the behaviour.
- **Design note:** the section of `design.md`, `design-notebook.md` or `interface-audit.md` in the mockup folder that explains why.

Mark the origin of each requirement so the implementer knows what to compare against:

| Mark | Meaning | Compare against |
| --- | --- | --- |
| **Mockup** | The mockup does this today. | The mockup and its reference image |
| **Current** | The current `HeliosUI` does this and the mockup does not. | The current app at <https://dev.heliosweb.io/app/> |
| **New** | Neither does this. It is needed for the library. | The check in the specification only |

Never describe behaviour you have not read in the source or seen in the running mockup. If the source is unclear, say so and name the open question.

## 3. Names

| Thing | Rule | Example |
| --- | --- | --- |
| Class | `Helios` plus the component name | `HeliosSlider` |
| Tag | `helios-` plus the name in kebab case | `helios-slider` |
| Class file | `src/ui/components/<family>/<Class>.js` | `src/ui/components/controls/HeliosSlider.js` |
| Style file | the class file name with `.styles.js` | `HeliosSlider.styles.js` |
| Host CSS class | the tag name | `.helios-slider` |
| Part CSS class | host class, two underscores, part | `.helios-slider__track` |
| State on the host | `data-*` attributes and ARIA attributes | `data-state="changed"`, `aria-disabled="true"` |
| Property | camel case | `defaultValue` |
| Attribute | kebab case of the property | `default-value` |
| Token | `--helios-ui-` plus a name | `--helios-ui-slider-track` |
| String key | component, dot, purpose | `panel.close` |
| Icon name | kebab case noun | `dock-left` |
| Plain model class | no `Helios` prefix, no DOM | `ArrangementModel`, `TableWindow` |

The class and file names in section 5 of the [master plan](plan.md#5-component-catalogue) are fixed. A specification that needs a component the catalogue lacks adds it under a heading "Additions to the catalogue" at the end of the file.

## 4. Shared behaviour of all components

These hold for every component and are not repeated in each specification.

1. The class extends `HeliosElement` or one of the four abstract families (`HeliosControl`, `HeliosSurface`, `HeliosBar`, `HeliosView`). See [01_architecture.md](01_architecture.md).
2. The component renders in the light DOM. It builds its DOM once in `render()` and patches it in `update(changed)`.
3. It adds its tag name as a class on itself.
4. It reads services (settings, registry, theme, strings, overlay layer) from context. It never reads `document.getElementById`, `document.body` or a module-level variable.
5. Every listener is attached with `this.listen(...)` or with `this.signal`, so it is removed when the element leaves the document.
6. Every colour, radius, font and size that a theme could change is a token.
7. Every string a user can read comes from the strings catalogue through `this.t(key)`. The specification lists the keys and their English text.
8. Ids used for ARIA wiring come from `this.uid()`.
9. It works with a mouse, with touch and with the keyboard alone.
10. It honours `prefers-reduced-motion` and `forced-colors`.

### What the four families provide

A specification lists only what a component adds to its family. These members exist on every member of the family.

**`HeliosControl`** (every control and editor)

| Member | Kind | Type | Description |
| --- | --- | --- | --- |
| `value` | property | depends on the control | The current value. |
| `defaultValue` | property | same as `value` | The value `reset()` restores when the control is not bound to a state key. |
| `label` | property | string | The accessible name. A bound control takes it from the state entry when it is not set. |
| `hint` | property | string | Text for the tooltip. A bound control takes it from the state entry's description. |
| `disabled` | property | boolean | Blocks input and removes the control from the tab order. |
| `busy` | property | boolean | Set while an asynchronous change is being applied. Reflects to `aria-busy`. |
| `key` | property | string | A state key. When set, the control reads and writes that key in the nearest settings store. |
| `status` | read-only property | `'default'`, `'changed'` or `'partial'` | Whether the bound key has an override. Reflects to `data-state`. |
| `reset()` | method | | Restores the default. A bound control calls `settings.reset(key)`. |
| `focus()` | method | | Moves focus to the control's first focusable part. |
| `input` | event | `{ value }` | The value is changing. |
| `change` | event | `{ value, previous }` | The value was committed. |

**`HeliosSurface`** (panel, window, sheet, drawer, dialog, popover)

| Member | Kind | Type | Description |
| --- | --- | --- | --- |
| `heading` | property | string | The title shown in the header and used as the accessible name. |
| `icon` | property | string | An icon name from the icon registry. |
| `material` | property | `'glass'`, `'solid'`, `'auto'` or empty | The surface material. Empty inherits from the theme. |
| `open` | property | boolean | Whether the surface is shown. |
| `show()`, `hide()`, `toggle()` | methods | | Change `open`. |
| header, body, footer | regions | | Elements with the part classes `__header`, `__body`, `__footer`. |
| `helios-before-open`, `helios-open` | events | `{ reason }` | Before and after the surface opens. |
| `helios-before-close`, `helios-close` | events | `{ reason }` | Before and after it closes. `reason` is `'user'`, `'escape'`, `'outside'` or `'api'`. |

**`HeliosBar`** (toolbar, canvas toolbar, navigation rail, tab bar, status bar, panel header)

| Member | Kind | Type | Description |
| --- | --- | --- | --- |
| `orientation` | property | `'horizontal'` or `'vertical'` | The direction items flow in. Sets `aria-orientation`. |
| `label` | property | string | The accessible name of the bar. |
| `items` | property | array | Item descriptors, when the bar is built from data. A bar also accepts child elements. |
| `overflow` | property | `'none'`, `'wrap'`, `'scroll'` or `'menu'` | What happens when items do not fit. |
| roving focus | behaviour | | One item is in the tab order. Arrow keys move between items. Home and End go to the ends. |

**`HeliosView`** (the content of a panel)

| Member | Kind | Type | Description |
| --- | --- | --- | --- |
| `static id` | static | string | The panel id, for example `scene`. |
| `static title`, `static shortName` | static | string | The names shown in the header and in the rail. |
| `static group` | static | string | The rail group: Project, Data, View or Output. |
| `static icon`, `static tabIcons` | static | string, object | Icon names. |
| `static tabs` | static | object | Tab id to label. |
| `static sections` | static | object | Section id to `{ name, tab }`, for sections that can open as their own panel. |
| `static width` | static | number | The preferred width in pixels. |
| `static requires` | static | array | Capabilities the view needs, for example `['storage']`. |
| `static keys` | static | array | State keys and prefixes the view shows. The parity test reads this. |
| `helios`, `settings` | properties | | Taken from context. |
| `tab` | property | string | The active tab. |
| `activate({ tab, signal })` | method | | Builds the content for a tab. `signal` aborts when the tab changes or the panel closes. |
| `refresh(reason)` | method | | Redraws after the network, the selection or the dimension changes. |

### Properties and attributes

- A property that is a string, number or boolean reflects to an attribute unless the specification says otherwise.
- A boolean attribute is present for true and absent for false.
- A property that holds an object, an array or a function has no attribute.
- Setting a property never dispatches an event. Only a user action does.

### Events

All events bubble and are composed.

| Event | When | `detail` |
| --- | --- | --- |
| `input` | A control's value is changing (a drag in progress, a key held) | `{ value }` |
| `change` | A control's value is committed | `{ value, previous }` |
| `helios-<verb>` or `helios-<noun>-<verb>` | Anything else | stated per component |

Examples of the third form: `helios-close`, `helios-tab-change`, `helios-dock-change`, `helios-setting-reset`. An event whose name starts with `helios-before-` can be cancelled with `preventDefault()`.

### Sizes

Sizes come from tokens. The specification gives the value each token has in the dark theme, measured in the mockup, so the implementer can compare. Two size modes exist:

| Mode | When | Touch target |
| --- | --- | --- |
| Pointer | `(pointer: fine)` | as measured on the desktop mockup |
| Touch | `(pointer: coarse)` | at least `--helios-ui-touch-target` (36 pixels in the mockup; fields use `--helios-ui-touch-field`, 34 pixels) |

## 5. Template for one component

Use these headings, in this order, for each component. Leave out a heading only when it has nothing to say.

````markdown
## HeliosExample

`<helios-example>` · extends `HeliosControl` · `src/ui/components/controls/HeliosExample.js`

One or two sentences: what it is and where it is used.

**Reference**

| | |
| --- | --- |
| Mockup source | links with line ranges |
| Mockup, live | deep link and steps |
| Image | `reference/images/...` |
| Mockup test | `heliosweb-dev/tests/...` |
| Replaces | the part of the current UI, with a link |

![Caption](reference/images/name.png)

### Anatomy

A text drawing of the parts with their names and measured sizes, then a table:

| Part | Class | Element | Notes |

### Properties

| Property | Attribute | Type | Default | Description |

### Methods

| Method | Returns | Description |

### Events

| Event | Detail | When |

### States

| State | How it is exposed | Appearance |

### Behaviour

Numbered rules. Each has a mark (Mockup, Current or New) and a source reference.

### Keyboard

| Key | Action |

### Accessibility

Role, name, the ARIA attributes it sets, and what a screen reader announces.

### Tokens

| Token | Dark value (measured) | Used for |

### Strings

| Key | English |

### Example

```html
...
```

```js
...
```

### Extending

| Override point | Kind | Called when | Typical use |

Then one short subclass example.

### Checks

A numbered list. Each check is one observable fact that a test can assert.

| # | Check | How to verify | Ported from |
````

Rules for the parts of the template:

- **Anatomy.** Draw the component with box characters or plain ASCII. Label each part with its class name and its measured size in pixels. Keep the drawing under 80 columns.
- **Behaviour.** Write rules that can be tested. "The thumb follows the pointer" is not a rule. "While the pointer is down on the track, `value` equals the value under the pointer, rounded to `step`" is.
- **Example.** Show complete code that would run: the import, the element, the properties, and one event listener. For a component bound to state, show both the bound form and the standalone form.
- **Extending.** List the methods a subclass may override and the regions it may fill. These are public API and stay stable between minor versions. Anything not listed (private `#` fields, the inner DOM beyond the documented parts) may change. Name override points with a verb: `renderHeader()`, `renderThumb()`, `formatValue(value)`, `parseValue(text)`.
- **Checks.** Give each check an id of the form `<family>-<component>-<number>`, for example `controls-slider-03`. State the viewport when it matters. Where a mockup test already asserts the fact, name the test file so the assertion can be ported.

## 6. Template for one view

A view is the content of a panel. Its specification lists every setting the view shows.

````markdown
## Scene view (`scene`)

Summary, tabs, sections that detach, reference links and images as above.

### Tab: Scene

![Scene tab](reference/images/panel-scene-canvas-full.png)

| Group | Label | Control | State key | Default | Range or options | Mockup key | Status |
````

- **State key** is the `helios.states` key the control binds to. Take it from `reference/state-keys.json`. If no key exists, write "to register" and propose a name that follows the existing prefixes.
- **Mockup key** is the key the mockup stores the value under, from `reference/controls.json`.
- **Status** is one of: **Bound** (the mockup already drives the engine), **Stored only** (the mockup saves the value but nothing reads it), **Current only** (the current UI has it and the mockup does not), **New**.

After the table, give the rules that are not visible in a table: which settings appear only in 3D, which disable others, what runs when a button is pressed, what the view listens to.

Every built-in view is written so that a host can vary it. The specification names its override points:

- one method per tab, named `render<Tab>Tab(ui)`, for example `renderCameraTab(ui)`
- one method per group, named `render<Group>Group(ui)`, for example `renderShadingGroup(ui)`
- the group ids a host can target when it adds content to the view without subclassing (see [15_extending_and_reuse.md](15_extending_and_reuse.md))

## 7. Writing rules

- Write for an engineer who has not seen the mockup. Define a term the first time it appears.
- Use plain sentences and tables. Do not use em dashes, en dashes or arrow characters.
- Use British or American spelling consistently within a file. Code identifiers use American spelling (`color`).
- Give numbers with their unit and say where they were measured.
- Do not copy more than a few lines of mockup source into a specification. Link to it.
- Do not describe how the mockup is implemented unless the implementation is the requirement. Describe what the user sees and what the code must guarantee.

## 8. Definition of done for a component

1. The class is in its own file and its styles are in the sibling styles file.
2. Every property, method and event has JSDoc, and the class is marked `@public`.
3. The component has an entry in the gallery with every state shown, and its override points are listed in its documentation.
4. Its model logic has a unit test that runs in Node.
5. Its behaviour has a browser test that runs in Chromium, WebKit and Firefox.
6. Every check in its specification passes.
7. The source-rule test passes: no colour literal in the styles, no global lookup, no direct `customElements.define`.
8. It renders correctly in the dark, light and high-contrast themes, and in the touch size mode.
9. `CHANGES.md` has a line when the change is visible to users.
