# Views: appearance and output

Four views: Mapping & style, Layout, Scene & effects, and Export. They are subclasses of [`HeliosView`](11_views_project_and_data.md#1-heliosview) and follow the template of [conventions, section 6](00_conventions.md). The editors they are built from (the mapping board, the channel editor, the palette picker, the direction globe, the layout monitor) are specified in [10_editors.md](10_editors.md); this file says where each one sits and which state key every other row is bound to.

- **Mockup:** [`style-views.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js), [`view-views.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/view-views.js), `exportView` in [`studio.js` 816 to 845](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L816-L845), [`builtin-panels.js` 60 to 104](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/builtin-panels.js#L60-L104).
- **Current:** [`MappersPanel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/MappersPanel.js), [`LayoutPanel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/LayoutPanel.js), [`CameraPanel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/CameraPanel.js), [`LegendsPanel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/LegendsPanel.js), and the Appearance and Export panels built in [`HeliosUI.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js).
- **Keys:** [`reference/state-keys.json`](reference/state-keys.json) and [`reference/controls.json`](reference/controls.json).

## Contents

| # | Part | Id | File |
| --- | --- | --- | --- |
| 1 | [Rules for the tables of this file](#1-rules-for-the-tables-of-this-file) | | |
| 2 | [Mapping & style view](#2-mapping--style-view-mapping) | `mapping` | `views/MappingView.js` |
| 3 | [Layout view](#3-layout-view-layout) | `layout` | `views/LayoutView.js` |
| 4 | [Scene & effects view](#4-scene--effects-view-scene) | `scene` | `views/SceneView.js` |
| 5 | [Export view](#5-export-view-export) | `export` | `views/ExportView.js` |
| 6 | [Tests to port](#6-tests-to-port) | | |
| 7 | [Open questions](#7-open-questions) | | |

The 0.12 Debug panel has no view of its own: it is the Diagnostics group of the Workspace view ([11, section 2](11_views_project_and_data.md#2-workspace-view-workspace)).

---

## 1. Rules for the tables of this file

1. **The engine's entry is the authority.** The Default column is the registered default. The hard limits, the step and the list of options come from the state entry. Where the mockup's sample shows another default, the engine's wins.
2. **The Range column is the slider's range**, taken from the mockup, and is passed to the value control as `soft-min` and `soft-max` ([03_controls.md](03_controls.md)). A typed number may leave it, up to the entry's hard limits. Where the column is empty the entry's own range is used.
3. **"Stored only"** in the Status column means the mockup keeps the value under its own key and nothing reads it. The library binds the row to the state key named, so the row works. The current panels are the reference for the engine call.
4. **"to register"** in the State key column means the engine has the setting but no entry in the state registry, so it is neither saved with a workspace nor shown by the parity test. Registering it is part of core change C5 of the master plan. The proposed key is given.
5. **A colour and its alpha are one key.** Where the mockup has a colour row and an alpha row for the same thing, both rows edit one colour value: the field edits the three colour components and the slider the fourth.
6. **A layer with a switch keeps its settings.** Density, the label settings, legends, shading and occlusion each have a switch (or a visibility choice) above their settings. Turning the layer off hides the settings and keeps their elements and values; turning it on shows them as they were. **Mockup:** `layerSwitch`, [`style-views.js` 586 to 598](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L586-L598); [`mapping-layers.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/mapping-layers.mjs).

---

## 2. Mapping & style view (`mapping`)

How data becomes appearance: which attribute drives each visual channel, and the scale of each kind of mark.

- Title "Mapping & style", rail label "Mapping", group View, width 390. Tabs: `nodes` Nodes, `edges` Edges, `labels` Labels, `density` Density, `legends` Legends. Section: `legends`. `requires: ['network']`. The mockup's panel id `style` is accepted as an alias.
- **Mockup:** `styleView`, [`style-views.js` 722 to 727](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L722-L727); `mapping` (lines 112 to 495), `nodeScale` (497 to 511), `edgeGeometry` (512 to 534), `labelAppearance` (535 to 584), `density` (600 to 687), `legends` (688 to 721).
- **Current:** `MappersPanel.js` (the node, edge, label and density tabs) and `LegendsPanel.js`.
- **Pictures:** [`panel-mapping-nodes`](reference/images/panel-mapping-nodes.png), [`panel-mapping-edges`](reference/images/panel-mapping-edges.png), [`panel-mapping-labels`](reference/images/panel-mapping-labels.png), [`panel-mapping-density`](reference/images/panel-mapping-density.png), [`panel-mapping-legends`](reference/images/panel-mapping-legends.png), [`row-mapping-nodes`](reference/images/row-mapping-nodes.png), [`component-mapping-board`](reference/images/component-mapping-board.png).

### 2.1 The mapping part of a tab

The Nodes, Edges and Labels tabs each contain the same two parts for their scope, in this order:

| Part (group id) | What | Specified in |
| --- | --- | --- |
| board (`board`) | a [`HeliosMappingBoard`](10_editors.md#4-heliosmappingboard) with `scope` `node`, `edge` or `label`; its search field is named "Find mapping attribute" | 10, section 4 |
| editor (`channel`) | a [`HeliosChannelEditor`](10_editors.md#6-helioschanneleditor) in a group titled "{Channel} mapping" ("Color mapping", "Size mapping"), or the attribute details when an attribute is inspected | 10, section 6 |

The view wires them:

1. The board's selected channel is `mapping.<scope>.channel` (UI state, default `color`); the editor shows that channel. Selecting a channel on the board, or connecting an attribute to one, shows it in the editor.
2. `helios-connect` and `helios-disconnect` from the board go through the [channel model](10_editors.md#3-the-channel-model): `connectDraft` or `disconnectDraft`, `configFromDraft`, then `helios.behavior.mappers.setChannelConfig(scope, channel, config)`. The view listens to `mappers:changed` and updates the board's connections and the editor's draft, so a mapping set from code, from the Analyze view or from the Attributes tab appears at once.
3. The eye beside search reveals internal attributes on the board and in the Source menu. The × beside Source disconnects an attribute, Index, visual or node mapping.
4. `apply` is `'live'` unless the workspace option `mapping: { apply: 'manual' }` is set ([10, open question 1](10_editors.md#10-open-questions)).
5. In a row dock the board is one column and the editor the next ([`row-mapping-nodes`](reference/images/row-mapping-nodes.png)).
6. Opening the view with a channel asked for (`ui.open('mapping', { tab: 'nodes', params: { channel: 'size' } })`, used by the map actions of 11) selects that channel before the first draw.

### 2.2 Tab: Nodes (`nodes`)

The mapping part, then:

| Group (id) | Label | Control | State key | Default | Range | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Node scale (`scale`) | Size | slider with number | `behaviors.appearance.nodeSizeScale` | 1 | 0 to 5, step 0.05 | `style.nodes.scale.size` | Stored only |
| Node scale | Opacity | slider with number | `behaviors.appearance.nodeOpacityScale` | 1 | 0 to 2, step 0.05 | `…scale.opacity` | Stored only |
| Node scale, fold "Outline & base values" | Outline scale | slider with number | `behaviors.appearance.nodeOutlineWidthScale` | 1 | 0 to 4, step 0.05 | `…scale.outline` | Stored only |
| the same fold | Base size | slider with number | `behaviors.appearance.nodeSizeBase` | 0 | 0 to 10, step 0.1 | `…scale.baseSize` | Stored only |
| the same fold | Base opacity | slider with number | `behaviors.appearance.nodeOpacityBase` | 0 | 0 to 1, step 0.01 | `…scale.baseOpacity` | Stored only |
| the same fold | Base outline | slider with number | `behaviors.appearance.nodeOutlineWidthBase` | 0 | 0 to 5, step 0.05 | `…scale.baseOutline` | Stored only |

The drawn size is the base plus the scale times the mapped size; the same for opacity and outline. `behaviors.appearance.nodeShape` is not a row here: the shape is the `shape` channel of the board, whose fixed value is that key.

### 2.3 Tab: Edges (`edges`)

The mapping part (its editor has the row "Endpoints": Both, Source, Target for a mapping from node attributes), then:

| Group (id) | Label | Control | State key | Default | Range or options | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Edge geometry (`geometry`) | Parallel edges | select | `behaviors.appearance.edgeRouting` | `off` | `off` Off, `offset` Straight offsets, `curved` Curved, `clockwise` Clockwise (directed) | `style.edges.geometry.routing` | Stored only |
| Edge geometry | Show self-loops | switch | `behaviors.appearance.edgeSelfLoops` | `false` | | `…geometry.loops` | Stored only |
| Edge geometry, fold "Arrowheads & stroke" | Arrowhead | select | `behaviors.appearance.edgeArrowHead` | `triangle` | Triangle, Diamond, Bar | `…geometry.head` | Stored only |
| the same fold | Arrowhead scale | slider with number | `behaviors.appearance.edgeArrowScale` | 1 | 0 to 5, step 0.05 | `…geometry.headScale` | Stored only |
| the same fold | Width scale | slider with number | `behaviors.appearance.edgeWidthScale` | 1 | 0 to 5, step 0.05 | `…geometry.width` | Stored only |
| the same fold | Opacity scale | slider with number | `behaviors.appearance.edgeOpacityScale` | 1 | 0 to 2, step 0.05 | `…geometry.opacity` | Stored only |
| the same fold | Base width | slider with number | `behaviors.appearance.edgeWidthBase` | 0 | 0 to 5, step 0.05 | `…geometry.baseWidth` | Stored only |
| the same fold | Base opacity | slider with number | `behaviors.appearance.edgeOpacityBase` | 0 | 0 to 1, step 0.01 | `…geometry.baseOpacity` | Stored only |
| the same fold | Endpoint trim | slider with number | `behaviors.appearance.edgeEndpointTrim` | 0.8 | 0 to 2, step 0.01 | `…geometry.trim` | Stored only |

`behaviors.appearance.edgeDecoration` is the fixed value of the board's `decoration` channel, as the shape is for nodes.

### 2.4 Tab: Labels (`labels`)

Columns in a row dock. One group, "Label display", whose first row decides whether the rest is shown; then the mapping part for the label channels.

| Group (id) | Label | Control | State key | Default | Range or options | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Label display (`display`) | Visibility | segmented | `behaviors.labels.mode` | `selected-only` | `off` Off, `auto` Auto (accessible name "Auto labels"), `selected-only` Selected only | `style.labels.display.visibility` | Bound |
| Label display | Text source | select | `behaviors.labels.source` | `null` (Auto) | Auto, Node ID (`$id`), then the node attributes | `…display.source` | Stored only |
| Label display | Font scale | slider with number | `behaviors.labels.fontSizeScale` | 1 | 0.1 to 4, step 0.05 | `…display.scale` | Stored only |
| fold "Typography & placement" | Font family | text | `behaviors.labels.fontFamily` | the system sans-serif stack | | `…display.family` | Stored only |
| the same fold | Text color, Text alpha | colour; slider 0 to 1 | `behaviors.labels.fill` | `#f4f7ff` | | `…display.fill`, `…alpha` | Stored only |
| the same fold | Outline color, Outline alpha | colour; slider 0 to 1 | `behaviors.labels.outlineColor` | `#001426cc` | | `…display.outline`, `…outlineAlpha` | Stored only |
| the same fold | Outline width | slider with number | `behaviors.labels.outlineWidth` | 2 | 0 to 5, step 0.05 | `…display.width` | Stored only |
| the same fold | Offset | slider with number | `behaviors.labels.offsetPx` | 4 | 0 to 25, step 0.1 | `…display.offset` | Stored only |
| the same fold | Maximum characters | slider with number | `behaviors.labels.maxChars` | 45 | 1 to 120, step 1 | `…display.chars` | Stored only |
| the same fold | Maximum lines | slider with number | `behaviors.labels.maxRows` | 2 | 1 to 8 | `…display.lines` | Stored only |
| fold "Visibility budget" | Maximum labels | slider with number | `behaviors.labels.maxVisible` | 120 | 0 to 100, step 1 | `…display.budget` | Stored only |
| the same fold | Minimum screen radius | slider with number | `behaviors.labels.minScreenRadiusPx` | 0 | 0 to 100, step 0.1 | `…display.radius` | Stored only |
| the same fold | Stability | select | `behaviors.labels.stability` | `balanced` | Stable, Balanced, Responsive | `…display.stability` | Stored only |
| the same fold | Responsiveness | select | `behaviors.labels.responsiveness` | `balanced` | Stable, Balanced, Responsive | `…display.responsiveness` | Stored only |
| (`board`), (`channel`) | the mapping part for the label channels: color, size, weight, style, outline, outline color | | `behaviors.mappers.label.*` | | | `style.labels.*` | Bound |

Rules:

1. **Visibility "Off" hides everything below the row**, the mapping part included, and keeps it (rule 6 of section 1). The segmented control names what it controls with `aria-controls`. **Mockup:** lines 542 to 548; `mapping-layers.mjs` lines 42 to 52.
2. The settings below the first row are built the first time they are shown, not before. **Mockup:** line 545.
3. With no source chosen the engine uses `behaviors.labels.fallbackSources` (`Label`, `Name`, `$id`); the select shows "Auto".
4. A label channel whose source is "Label settings" takes the value of the rows above (the text colour for the colour channel, and so on). **Mockup:** `unassignedSource`, line 211.
5. `behaviors.labels.fontWeight` is the fixed value of the board's `weight` channel, not a row of the fold.
6. Not shown: `behaviors.labels.selectedStyle`, `hoverStyle`, `highlightedStyle` (how a label changes with its node's state). They are in the view's `static keys` as not shown; see open question 1.

### 2.5 Tab: Density (`density`)

Columns in a row dock. The engine has the settings (`helios.density(options)`, [`Helios.js` 11979 to 12039](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L11979-L12039)) and registers none of them: every key below is "to register" as `density.<option>`, with the defaults of `DENSITY_DEFAULTS` ([`Helios.js` 1428 to 1448](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L1428-L1448)). Today a density configuration is lost when the page is reloaded.

| Group (id) | Label | Control | Engine option | Default | Range or options | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Density layer (`density`) | Show density | switch | `enabled` | `false` | | `style.density.show` | Bound |
| (`field`) | Property | select | `property` | `Uniform` | Uniform, Degree, then the numeric node attributes of dimension 1 | `style.density.property` | Stored only |
| (`field`) | Bandwidth | slider with number | `bandwidth` | 28.1 | 0.05 to 100, step 0.05 | `…bandwidth` | Stored only |
| (`field`) | Weight (not with a log ratio) | slider with number, logarithmic | `weightScale` | 398.1 | 1 to 1000, step 1 | `…weight` | Stored only |
| (`field`) | Palette | [palette picker](10_editors.md#1-heliospalettepicker), `kind` sequential or diverging | `colormap`, or `divergingColormap` when diverging | `interpolateOrRd`, `cmasher:prinsenvlag` | | `…palette` | Stored only |
| Comparison (`comparison`) | Compare with | select | `compareProperty` | `None` | None, then the Property choices except the chosen one | `…against` | Stored only |
| Comparison | Comparison (with a comparison) | segmented | `comparisonMode` | `difference` | Difference, Log ratio | `…mode` | Stored only |
| Comparison | Normalization (for Difference) | segmented | `normalizeVs` | `false` | Raw, Normalized | `…norm` | Stored only |
| Comparison, fold "Log ratio settings" (for Log ratio) | Range | number | `logRatioRange` | 3 | | `…range` | Stored only |
| the same fold | Epsilon | number, step 0.0001 | `epsilon` | 0.000001 | | `…eps` | Stored only |
| the same fold | Z-score | switch | `logRatioZScore` | `false` | | `…z` | Stored only |
| the same fold | Support correction | switch | `logRatioSupportCorrection` | `true` | | `…support` | Stored only |
| fold "Sampling & relief" (`sampling`) | Diverging palettes | switch | UI state `mapping.density.diverging` | on with a comparison | | `…diverging` | Stored only |
| the same fold | Focus | select | `interactionFilter` | `auto` | `auto` Auto, `off` All active, `selected` Selected, `highlighted` Highlighted, `selected-or-highlighted` Selected, then highlighted | `…focus` | Stored only |
| the same fold | Resolution | select | `qualityScale` | 0.1 | 1/20, 1/10, 1/5, 1/4, 1/3, 1/2, 1 | `…resolution` | Stored only |
| the same fold | Bandwidth on zoom | segmented | `scaleWithZoom` | `false` | Fixed, Scale | `…zoom` | Stored only |
| the same fold | Surface | segmented | `topographic` | `false` | Flat, Relief | `…surface` | Stored only |
| the same fold | Background | segmented | UI state `mapping.density.matchBackground` | Manual | Manual, Match | `…bg` | Stored only |

Rules:

1. Choosing a Property that equals "Compare with" sets the comparison back to None. Choosing a comparison turns "Diverging palettes" on; choosing None turns it off. **Mockup:** lines 616 to 622 and 644 to 647.
2. The rows of the Comparison group depend on the comparison and its mode as the table says; a change redraws the group, not the tab.
3. **Background "Match"** sets the scene's background to the zero-value colour of the active density palette and keeps it matched while the palette changes; "Manual" leaves the background alone. **Current:** [`MappersPanel.js` 5096 to 5109](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/MappersPanel.js#L5096-L5109).
4. Resolution's default differs between the mockup's sample (1/2) and the engine (1/10); the engine's is used (rule 1 of section 1).
5. With "Show density" off the three groups are hidden and kept. **Mockup:** `mapping-layers.mjs` lines 31 to 40.

### 2.6 Tab: Legends (`legends`)

One group, `legends`, which is also the section that opens as a panel.

| Group (id) | Label | Control | State key | Default | Range | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Legends (`legends`) | Show legends | switch | `behaviors.legends.enabled` | `true` | | `style.legends.show` | Bound |
| Legends | Node colors | switch | `behaviors.legends.showNodeColor` | `true` | | `…legends.nodes` | Stored only |
| Legends | Edge colors | switch | `behaviors.legends.showEdgeColor` | `true` | | `…legends.edges` | Stored only |
| Legends | Node sizes | switch | `behaviors.legends.showNodeSize` | `false` | | `…legends.size` | Stored only |
| Legends | Edge widths | switch | `behaviors.legends.showEdgeWidth` | `false` | | `…legends.width` | Stored only |
| Legends | Label colors | switch | `behaviors.legends.showLabelColor` | `false` | | `…legends.labels` | Stored only |
| Legends | Density | switch | `behaviors.legends.showDensity` | `true` | | `…legends.density` | Stored only |
| fold "Placement & text" | Avoid docks | switch | `behaviors.legends.respectDockInsets` | `true` | | `…legends.dock` | Stored only |
| the same fold | Scale | slider with number | `behaviors.legends.scale` | 1 | 0.1 to 4, step 0.05 | `…legends.scale` | Stored only |
| the same fold | Bar height | slider with number | `behaviors.legends.continuousHeight` | 132 | 20 to 300, step 1 | `…legends.height` | Stored only |
| the same fold | Maximum characters | slider with number | `behaviors.legends.maxChars` | 24 | 1 to 120, step 1 | `…legends.chars` | Stored only |
| the same fold | Maximum rows | slider with number | `behaviors.legends.maxRows` | 2 | 1 to 30, step 1 | `…legends.rows` | Stored only |

Rules:

1. With "Show legends" off the other rows are hidden, in the tab and in the detached panel alike, and their values kept. **Mockup:** `mapping-layers.mjs` lines 54 to 69.
2. Not shown, kept in `static keys` as not shown: `behaviors.legends.placements` (a slot name or a position for each legend, `auto` by default) and `behaviors.legends.titles` (a custom title for each legend). Both are set in code today; neither interface has a control for them. See open question 4.
3. "Avoid docks" uses the insets the workspace gives the engine ([07, section 10](07_docks_and_arrangement.md#10-what-the-engine-is-told)), so legends keep clear of panels.

### 2.7 Group ids

`board`, `channel`, `attribute`, `scale` (Nodes); `board`, `channel`, `attribute`, `geometry` (Edges); `display`, `board`, `channel`, `attribute` (Labels); `density`, `field`, `comparison`, `sampling` (Density); `legends` (Legends). The group attribute is the channel editor's details of an attribute (its type, Used by, Connect to, View data), drawn in place of the channel's mapping when an attribute is chosen on the board.

Override points: `renderNodesTab`, `renderEdgesTab`, `renderLabelsTab`, `renderDensityTab`, `renderLegendsTab`; `renderMappingPart(ui, scope)`; `renderScaleGroup`, `renderGeometryGroup`, `renderDisplayGroup`, `renderLegendsGroup`.

### 2.8 Checks

| # | Check | How to verify |
| --- | --- | --- |
| views-mapping-01 | Connecting an attribute to a channel on the board changes the canvas and `getChannelConfig`; the editor shows that channel. | Browser test in WebGL |
| views-mapping-02 | A mapping set from code (`setChannelConfig`) appears on the board and in the editor without reopening the panel. | Browser test |
| views-mapping-03 | With density off, "Bandwidth" and "Comparison" are not visible; a bandwidth typed while it was on is still there after off and on, and after visiting another tab. | Port of `mapping-layers.mjs` lines 31 to 40 and 71 to 72 |
| views-mapping-04 | With label visibility Off, the board's heading, "Maximum labels" and "Text source" are not visible; "Selected only" brings back a typed "Maximum labels". | Port of lines 42 to 52 and 73 to 76 |
| views-mapping-05 | In the Visibility control ArrowRight moves the single tab stop and the choice, wrapping; End chooses the last. | Port of lines 77 to 85 |
| views-mapping-06 | With legends off, "Node sizes" is hidden in the tab and in the detached Legends panel; turning legends on in either shows it checked; closing the detached panel returns the group to the tab. | Port of lines 54 to 69 |
| views-mapping-07 | Every row marked "Stored only" changes the engine: Node scale Size 2 doubles the drawn radius; "Show self-loops" draws a loop; label "Font scale" 2 doubles the text height; legend "Scale" 2 doubles a legend's width. | Pixel measurements in WebGL |
| views-mapping-08 | A density configuration (property, bandwidth, palette) survives a save and reload. | Browser test, after C5 |
| views-mapping-09 | `ui.open('mapping', { tab: 'nodes', params: { channel: 'size' } })` shows the Size channel selected. | Browser test |
| views-mapping-10 | `tests/mappersPanel.test.js`, the four `tests/mappers-panel-*.spec.js`, `tests/mappers-colormap-picker.spec.js` and `tests/legends-overlay.spec.js` of the library pass through the deprecated layer, after the locator-only port of [14, section 13](14_compatibility.md#13-the-librarys-own-tests) for the browser specs. | Run them |
| views-mapping-11 | In a page of 1280 by 720 zoomed to 200% (a viewport of 640 by 360 at a device scale of 2: the phone layout with controls of the touch size, and a Mapping panel 229 pixels wide inside) the board of the Nodes, Edges and Labels tabs stacks its lists ([editors 4](10_editors.md#4-heliosmappingboard)): each list is as wide as the board and does not scroll sideways, the name of every visual is shown in full ("Outline width" and "Outline color" included), every port is at the right of its body, and the name of an attribute has 100 pixels or more and ends in an ellipsis when it is longer. The "Data domain" of a scale has its track on a row of its own, as wide as the control and more than 100 pixels, with the two fields under it and the two thumbs apart by more than a thumb; the names of its four parts are unchanged. | Browser test in the studio preset with measured boxes |

---

## 3. Layout view (`layout`)

Where the nodes are: the algorithm, its start positions, whether it runs, and its parameters.

- Title "Layout", group View, width 322. One tab, `layout`. `requires: ['network']`. Columns in a row dock. The mockup's panel id `motion` is accepted as an alias.
- **Mockup:** `layoutEditor`, [`view-views.js` 163 to 215](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/view-views.js#L163-L215); `layoutBinding`, lines 21 to 43; test [`layout-monitor.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/layout-monitor.mjs).
- **Current:** `LayoutPanel.js`; [`LayoutBehavior.js` 599 to 903](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/LayoutBehavior.js#L599-L903).
- **Pictures:** [`panel-layout-layout`](reference/images/panel-layout-layout.png), [`row-layout-layout`](reference/images/row-layout-layout.png), [`component-layout-monitor`](reference/images/component-layout-monitor.png).

### Tab: Layout (`layout`)

| Group (id) | Label | Control | State key or call | Default | Options | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Position nodes (`position`) | Algorithm | select | `behaviors.layout.layoutType` | `static` | `layout.choices()`: Static, Force (worker), Force (GPU/WebGL2), D3 Force 3D (worker), Jitter (worker), and any registered layout | `layout.algorithm` | Bound |
| Position nodes | Start positions | select | `layout.applyPositionAttribute(key)` | the current positions | `layout.positionAttributeChoices()`: Current positions, Random positions, then the position attributes | `layout.position` | Bound |
| Position nodes | (a dynamic layout) | [`HeliosLayoutMonitor`](10_editors.md#8-helioslayoutmonitor) | `behaviors.layout.running` | | | | Bound |
| Position nodes | Run force layout (a static layout) | button with a play icon | sets the type to `gpu-force`, reheats and starts | | | | Bound |
| Forces (`forces`) | one row per binding | by the binding's type | `behaviors.layout.parameters`, through `layout.parameter(key, value)` | the descriptor's | | `layout.<algorithm>.<key>` | Bound |
| fold "Temperature & convergence" (`temperature`) | bindings | | the same | | | | Bound |
| fold "Solver & sampling" (`solver`) | bindings | | the same | | | | Bound |
| fold "Disconnected components" (`components`) | bindings | | the same | | | | Bound |
| Interaction (`interaction`, a dynamic layout) | Pause on input | switch | `behaviors.layout.pauseOnInteraction` | `false` | | `layout.pauseOnInput` | Bound |

Rules:

1. **The rows come from the layout's descriptor.** `layout.descriptor()` gives `{ key, dynamic, bindings }`; each binding is `{ key, label, type, get, min, max, inputMin, inputMax, sliderMin, sliderMax, step, scale, options, format }`. The control is a switch for `boolean`, a select for `select`, a read-only value for `display`, and a slider with number otherwise. **Mockup:** lines 21 to 43.
2. **Which group a binding goes to.** A binding may name its group with `group: 'forces' | 'temperature' | 'solver' | 'components'`. **New.** Without it the view uses the mockup's rule on the label: Gravity, Repulsion, Attraction, Link distance, Output scale, Charge, Distance, Force strength, Strength or Jitter go to Forces; a label containing temp, alpha, velocity, decay, epochs or convergence goes to "Temperature & convergence"; one containing components or halo to "Disconnected components"; the rest to "Solver & sampling". **Mockup:** lines 194 to 198. Empty groups are omitted. A single binding appears directly, without a fold.
3. The display binding `alphaCurrent` is not a row: it is the monitor's temperature. **Mockup:** line 192.
4. **Changing the algorithm** redraws the tab's groups for the new descriptor, keeping the Algorithm select focused. The rows show what the new descriptor's bindings return; the view keeps no parameter values of its own.
5. The view follows `layout:changed`, `layout:start` and `layout:stop`, so a layout started from the canvas toolbar or from code shows as running here.
6. A layout registered by a host with the engine appears in the Algorithm select with its descriptor's rows. The view has no list of its own.
7. Layout sliders apply each input immediately during a drag. The state and layout parameter follow the thumb before the pointer is released.

Group ids: `position`, `forces`, `temperature`, `solver`, `components`, `interaction`. Override points: `renderLayoutTab`, `renderPositionGroup`, `renderBinding(ui, binding)`, `groupOfBinding(binding)`.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| views-layout-01 | With a static layout the tab shows "Run force layout"; pressing it starts the GPU force layout and the monitor replaces the button. | Port of `layout-monitor.mjs` lines 24 to 25 |
| views-layout-02 | The monitor's state, buttons and temperature follow the engine. | edit-monitor checks of [10](10_editors.md#8-helioslayoutmonitor) |
| views-layout-03 | Every binding of every built-in layout's descriptor has exactly one row, in a group. | Unit test over `layout.choices()` |
| views-layout-04 | Changing "Repulsion" calls `layout.parameter` and changes `behaviors.layout.parameters`; the value returns after a reload. | Browser test |
| views-layout-05 | Switching the algorithm shows the new descriptor's rows, keeps focus on the Algorithm select, and leaves a running layout running. | Browser test |
| views-layout-06 | `tests/quick-controls-layout.spec.js` and `tests/layoutBehavior.test.js` of the library pass through the deprecated layer, after the locator-only port of [14, section 13](14_compatibility.md#13-the-librarys-own-tests) for the browser specs. | Run them |

---

## 4. Scene & effects view (`scene`)

The canvas as a whole: dimension, background, blending, lighting, occlusion, the camera, and renderer options.

- Title "Scene & effects", rail label "Scene", group View, width 322. Tabs: `canvas` Scene, `camera` Camera, `advanced` Rendering. Sections: `shading` and `occlusion` (tab `canvas`), `camera` (tab `camera`). `requires: ['helios']`.
- **Mockup:** `sceneView`, [`style-views.js` 729 to 890](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L729-L890); `StudioCameraOptions`, [`view-views.js` 217 to 365](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/view-views.js#L217-L365); tests [`camera-orbit.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/camera-orbit.mjs), [`light-direction.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/light-direction.mjs), [`light-orientation.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/light-orientation.mjs).
- **Current:** the Appearance panel and `CameraPanel.js`.
- **Pictures:** [`panel-scene-canvas`](reference/images/panel-scene-canvas.png), [`panel-scene-camera`](reference/images/panel-scene-camera.png), [`panel-scene-advanced`](reference/images/panel-scene-advanced.png), [`row-scene-canvas`](reference/images/row-scene-canvas.png), [`component-detached-section`](reference/images/component-detached-section.png), [`component-direction-globe`](reference/images/component-direction-globe.png), [`component-orbit-globe`](reference/images/component-orbit-globe.png).

### 4.1 Tab: Scene (`canvas`)

Columns in a row dock: Canvas, Shading, Ambient occlusion.

| Group (id) | Label | Control | State key | Default | Range or options | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Canvas (`canvas`) | Dimension | [mode switch](03_controls.md) 2D, 3D | `scene.dimension` | `2d` | | `scene.dim` | Bound |
| Canvas | Background | colour | `behaviors.appearance.background` | the theme's canvas colour | | `scene.background` | Bound |
| Canvas | Blending | select | `behaviors.appearance.edgeTransparencyMode` | `weighted` | `alpha` Alpha, `weighted` Smooth, `additive` Additive, `screen` Screen, `max` Max, `additive-normalized` Additive (normalized), `additive-tonemapped` Additive (tonemapped), `additive-normalized-bright` Additive (normalized bright) | `scene.blend` | Bound |
| Canvas, fold "Background & theme" | Background alpha | slider with number | the alpha of `behaviors.appearance.background` | 1 | 0 to 1, step 0.05 | `scene.alpha` | Bound |
| the same fold | Interface theme | segmented: Light, Dark | `ui.theme` | `dark` | plus any registered theme | `scene.theme` | Stored only |
| Shading (`shading`, section) | Enable shading | the group's switch | `behaviors.appearance.shadedEnabled` | `false` | | `scene.lit` | Bound |
| Shading | Light direction | [direction globe](10_editors.md#2-heliosdirectionglobe), mode `light` | `behaviors.appearance.shadedLightDirection` | `[0.577, 0.577, 0.577]` | | `scene.direction` | Bound |
| Shading | Light coordinates | part of the globe: XYZ, Az·El | UI state `scene.direction.representation` | `xyz` | | the same | Bound |
| Shading | Light color | colour | `behaviors.appearance.shadedLightColor` | white | | `scene.light` | Bound |
| Shading | Diffuse intensity | slider with number | `behaviors.appearance.shadedDiffuseStrength` | 0.5 | 0 to 2, step 0.02 | `scene.diffuse` | Bound |
| Shading, fold "Material & targets" | Shade nodes | switch | `behaviors.appearance.shadedNodes` | `true` | | `scene.shadeNodes` | Bound |
| the same fold | Shade edges | switch | `behaviors.appearance.shadedEdges` | `false` | | `scene.shadeEdges` | Bound |
| the same fold | Ambient top | colour | `behaviors.appearance.shadedAmbientTopColor` | white | | `scene.top` | Bound |
| the same fold | Ambient bottom | colour | `behaviors.appearance.shadedAmbientBottomColor` | `#a3a3a3` | | `scene.bottom` | Bound |
| the same fold | Ambient intensity | slider with number | `behaviors.appearance.shadedAmbientStrength` | 1 | 0 to 2, step 0.02 | `scene.ambient` | Bound |
| the same fold | Specular color | colour | `behaviors.appearance.shadedSpecularColor` | white | | `scene.specColor` | Bound |
| the same fold | Specular intensity | slider with number | `behaviors.appearance.shadedSpecularStrength` | 0 | 0 to 2, step 0.02 | `scene.spec` | Bound |
| the same fold | Shininess | slider with number | `behaviors.appearance.shadedShininess` | 48 | 1 to 128, step 1 | `scene.shininess` | Bound |
| Ambient occlusion (`occlusion`, section) | Enable ambient occlusion | the group's switch | `behaviors.appearance.ambientOcclusionEnabled` | `false` | | `scene.ao` | Bound |
| Ambient occlusion | Strength | slider with number | `behaviors.appearance.ambientOcclusionStrength` | 1.5 | 0 to 5, step 0.05 | `scene.strength` | Bound |
| Ambient occlusion | Radius | slider with number | `behaviors.appearance.ambientOcclusionRadius` | 50 | 1 to 100, step 0.1 | `scene.radius` | Bound |
| Ambient occlusion, fold "Sampling & targets" | Mode | select | `behaviors.appearance.ambientOcclusionMode` | `fast` | Fast SSAO, Smooth SSAO | `scene.aoMode` | Bound |
| the same fold | Quality | select | `behaviors.appearance.ambientOcclusionQuality` | `medium` | Low, Medium, High, Ultra | `scene.quality` | Bound |
| the same fold | Include nodes | switch | `behaviors.appearance.ambientOcclusionNodes` | `true` | | `scene.aoNodes` | Bound |
| the same fold | Include edges | switch | `behaviors.appearance.ambientOcclusionEdges` | `false` | | `scene.aoEdges` | Bound |
| the same fold | Bias | slider with number | `behaviors.appearance.ambientOcclusionBias` | 0.02 | 0 to 1, step 0.01 | `scene.bias` | Bound |
| the same fold | Intensity scale (Fast mode) | slider with number | `behaviors.appearance.ambientOcclusionIntensityScale` | 1.25 | 0 to 4, step 0.05 | `scene.fastScale` | Bound |
| the same fold | Intensity shift (Fast mode) | slider with number | `behaviors.appearance.ambientOcclusionIntensityShift` | 0.05 | 0 to 1, step 0.02 | `scene.fastShift` | Bound |

Rules:

1. **Dimension** is the same control as the canvas toolbar's ([08, section 5.3](08_bars_and_tools.md)): one key, two places. Its accessible name is "Dimension, 3D" and it is a switch: End and a click turn 3D on, Home turns it off, Space toggles. While the engine changes mode the switch has `aria-busy` and ignores input. **Mockup:** `mapping-layers.mjs` lines 87 to 104; [`dimension-tool.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/dimension-tool.mjs).
2. **Shading and Ambient occlusion are effects**: a [group with a switch](04_settings.md#5-heliossettinggroup) built with `ui.effect(id, title, toggleKey, ...children)`. The power row reads "Enable shading" with "On" or "Off"; with the effect off the rows below are hidden and kept. Each can open as its own panel. **Mockup:** `effect`, lines 730 to 752.
3. **The light direction** is a view-space vector (the light stays with the viewer when the camera turns), so the globe is used without a `basis`. **Mockup:** line 845; `light-direction.mjs`; `light-orientation.mjs`.
4. The component keys `shadedLightDirectionX`, `Y`, `Z` and the object keys `behaviors.appearance.shaded`, `ambientOcclusion`, `nodeStyle`, `edgeStyle`, `clearColor` and `state` are aliases or aggregates of rows above; the view lists them in `static keys` as covered, and shows no row for them.
5. "Intensity scale" and "Intensity shift" are shown only in Fast mode. **Mockup:** lines 865 to 872.
6. **Interface theme** changes the theme of the workspace ([02](02_themes_and_tokens.md)), not of the canvas. A theme's canvas colour becomes the Background only while the background is at its default (the row's mark is clear).
7. The Shading and Ambient occlusion groups are shown in both dimensions, as in the mockup.

### 4.2 Tab: Camera (`camera`)

One group, `camera`, which is also a section. Columns in a row dock.

| Group (id) | Label | Control | State key or call | Default | Range or options | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Camera (`camera`) | Frame | button "Fit network" | `helios.requestFrameNetwork({ resetOrientation: false })`; command `view.fit` | | | | Bound |
| Camera | Zoom (2D) or Distance (3D) | slider with number, logarithmic | `camera.pose`, the field `zoom` or `distance`, through `helios.setCameraPose` | | 0.05 to 15 (zoom), 1 to 10000 (distance); at least 0.001 | `camera.zoom`, `camera.distance` | Bound |
| Camera | Keep graph in view | switch | `camera.controls.autoFit` | `true` | | `camera.autoFit` | Bound |
| fold "Framing & transitions" | Fit interval (ms) | slider with number | `camera.controls.autoFitIntervalMs` | 900 | 100 to 5000, step 100 | `camera.autoFitIntervalMs` | Bound |
| the same fold | Animate moves | switch | `camera.controls.animation` | `true` | | `camera.animation` | Bound |
| the same fold | Duration (ms) | slider with number | `camera.controls.animationDurationMs` | 520 | 0 to 2000, step 10 | `camera.animationDurationMs` | Bound |
| fold "3D orbit" (id `orbit-axis`), in 3D | Orbit | switch | `camera.controls.orbit` | `false` | | `camera.orbit` | Bound |
| the same fold | Turns per second | slider with number | `camera.controls.orbitSpeed` | 0.08 | 0 to 1 (hard limit 10), step 0.01 | `camera.orbitSpeed` | Bound |
| the same fold | Direction | select | `camera.controls.orbitDirection` | 1 | 1 Clockwise, -1 Counterclockwise | `camera.direction` | Bound |
| the same fold | Orbit axis | [direction globe](10_editors.md#2-heliosdirectionglobe), mode `axis`, with a `basis` | `camera.controls.orbitAxis` | `[0, 1, 0]` | | | Bound |
| Camera, in 2D | Switch to 3D | button | sets `scene.dimension` to `3d` and opens the orbit controls. Disabled while the mode changes | | | | Bound |

Rules:

1. **The pose row follows the camera.** The view listens to `camera:move` and updates the Zoom or Distance value at most every 100 milliseconds, and never while that field has focus. **Mockup:** lines 258 to 264 and 278 to 282.
2. **The controls follow the engine.** On `camera:control-change` every row takes the engine's value, so a change from code or from the other home of the section shows. **Mockup:** line 257 and `syncControls`.
3. **The orbit axis is stored in world space and shown in view space.** The globe gets `basis = { toView, fromView }` built from the camera's right, up and forward vectors, and the view calls `setDirection` when the camera turns, only while the fold is open. **Mockup:** `orbitBasis`, `viewAxis`, `worldAxis`, lines 217 to 231, and lines 309 to 324; `camera-orbit.mjs` lines 43 to 59 and 89 to 94.
4. **The fold "3D orbit" has an address.** `ui.open('scene', { tab: 'camera', params: { focus: 'orbit-axis' } })`, and in the app the fragment `#orbit-axis`, scroll to "Switch to 3D" in 2D or open the orbit controls in 3D. **Mockup:** lines 247 to 254; `camera-orbit.mjs` lines 18 to 20.
5. A change of dimension redraws the group and keeps the folds that were open. **Mockup:** lines 256 and 275.
6. Not shown, kept in `static keys` as not shown: `camera.controls.followTarget`, `followUpdateIntervalMs`, `targetNodeIndices` (following a node is started from the canvas), `orbitAngle`, the `autoFit` tuning keys (`autoFitCoverage`, `autoFitPaddingRatio`, `autoFitIntervalNodeCountRef`, `autoFitLargeNetworkScale`, `autoFitMaxIntervalMs`, `autoFitMaxSamples`, `autoFitMinIntervalMs`) and the `largeNetworkStartup*` keys. See open question 2.
7. Because the group is a section, its element moves between the Scene panel and its own panel without being built again, and its subscriptions live while it is connected. **Mockup:** lines 240 to 271; `camera-orbit.mjs` lines 105 to 116.

### 4.3 Tab: Rendering (`advanced`)

| Group (id) | Label | Control | State key | Default | Range or options | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Rendering (`rendering`) | Supersampling | select | `behaviors.appearance.supersampling` | `auto` | `off` Off, `auto` Auto, `2x` 2× | `scene.samples` | Bound |
| Rendering | Semantic zoom exponent | slider with number | `behaviors.appearance.semanticZoomExponent` | 0 | 0 to 2, step 0.01 | `scene.zoom` | Bound |
| Rendering | Blend nodes | switch | `behaviors.appearance.nodeBlendWithEdges` | `false` | | `scene.blendNodes` | Bound |
| Rendering | Edge depth write | switch | `behaviors.appearance.edgeDepthWrite` | `false` | | `scene.depth` | Bound |
| Rendering | Clamp edge widths | switch | `behaviors.appearance.edgeWidthClampToNodeDiameter` | `true` | | `scene.clamp` | Bound |
| Edge performance (`edges`) | Fast edge lines | switch | `behaviors.appearance.edgeFastRendering` | `false` | | `scene.fast` | Bound |
| Edge performance | Adaptive edges | switch | `behaviors.appearance.edgeAdaptiveQualityEnabled` | `false` | | `scene.adaptive` | Bound |
| fold "Timing & interaction" (with Adaptive edges on) | Slow frame threshold (ms) | slider with number | `…edgeAdaptiveQualitySlowFrameThresholdMs` | 66 | 4 to 100, step 1 | `scene.slow` | Bound |
| the same fold | Consecutive slow frames | slider with number | `…edgeAdaptiveQualitySlowFrameConsecutiveFrames` | 12 | 1 to 60, step 1 | `scene.frames` | Bound |
| the same fold | Probe interval (ms) | slider with number | `…edgeAdaptiveQualityProbeIntervalMs` | 900 | 100 to 10000, step 50 | `scene.probe` | Bound |
| the same fold | Interaction hold (ms) | slider with number | `…edgeAdaptiveQualityInteractionHoldMs` | 180 | 0 to 1000, step 10 | `scene.hold` | Bound |
| the same fold | Fast during camera motion | switch | `…edgeAdaptiveQualityFastDuringCamera` | `true` | | `scene.fastCamera` | Bound |
| the same fold | Fast during layout | switch | `…edgeAdaptiveQualityFastDuringLayout` | `true` | | `scene.fastLayout` | Bound |

The fold "Timing & interaction" is a row with `when="behaviors.appearance.edgeAdaptiveQualityEnabled"`. The supersampling options are the entry's (`off`, `auto`, `2x`): the presets `helios.supersampling()` returns. `2x` is labelled "2×" as in the mockup.

### 4.4 Group ids

`canvas`, `shading`, `occlusion` (Scene); `camera` (Camera); `rendering`, `edges` (Rendering). Override points: `renderCanvasTab`, `renderCameraTab`, `renderAdvancedTab`, `renderCanvasGroup`, `renderShadingGroup`, `renderOcclusionGroup`, `renderCameraGroup`, `renderRenderingGroup`, `renderEdgesGroup`.

### 4.5 Checks

| # | Check | How to verify |
| --- | --- | --- |
| views-scene-01 | There is one switch named "Dimension, 3D" in the Scene tab; End and a click check it, Space and Home uncheck it; the Camera tab then shows "Distance" in 3D. | Port of `mapping-layers.mjs` lines 87 to 104 |
| views-scene-02 | Every row of the three tabs changes its state key and the engine's accessor of the same name. | Generated test over the tables |
| views-scene-03 | "Enable shading" off hides the rows below and keeps their values; the power row reads "Off". | Browser test |
| views-scene-04 | "Open Shading as a separate panel" moves the group; its switch still drives the engine; closing returns it. | panels-section checks of [05](05_panels.md#7-sections-that-open-as-panels) |
| views-scene-05 | Opening the app at `#orbit-axis` shows Camera with "Switch to 3D" in 2D or "3D orbit" open in 3D. | Port of `camera-orbit.mjs` lines 18 to 20 and 36 to 40 |
| views-scene-06 | The orbit axis written is the world axis for the globe's view direction; a camera turn changes what the globe shows and not the stored axis; orbiting does not change it. | Port of lines 43 to 59 and 77 to 94; edit-globe-10 |
| views-scene-07 | After a save and reload the mode is 3D, the axis is the same and the globe's representation is still Az·El. | Port of lines 96 to 104 |
| views-scene-08 | A detached Camera panel follows `cameraControls({ orbitAxis })` set from code; closing it removes its listeners. | Port of lines 105 to 116; listener count |
| views-scene-09 | Zooming with the wheel updates the Zoom value within 200 milliseconds, and not while the field has focus. | Browser test |
| views-scene-10 | "Intensity scale" is visible in Fast mode only; the "Timing & interaction" fold only with Adaptive edges on. | Browser test |
| views-scene-11 | Changing the interface theme does not change a background the user has set. | Browser test |
| views-scene-12 | `tests/cameraPanel.test.js` of the library passes through the deprecated layer. | Run it |

---

## 5. Export view (`export`)

Getting things out: a picture, the network, the workspace.

- Title "Export", group Output, width 322. Tabs: `figure` Figure, `network` Network, `workspace` Workspace. `requires: ['network']`; the Figure tab needs `export`, the other two `files`, the Workspace tab also `sessions`. The mockup's panel id `output` is accepted as an alias.
- **Mockup:** `figureView`, [`view-views.js` 385 to 474](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/view-views.js#L385-L474); `exportView`, [`studio.js` 816 to 845](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L816-L845).
- **Current:** the Export panel; [`ExporterBehavior.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/ExporterBehavior.js); `helios.exportFigure`, `exportFigurePreviewBlob`, `saveNetwork`.
- **Pictures:** [`panel-export-figure`](reference/images/panel-export-figure.png), [`panel-export-network`](reference/images/panel-export-network.png), [`panel-export-workspace`](reference/images/panel-export-workspace.png).

### 5.1 Tab: Figure (`figure`)

Columns in a row dock: the settings, the preview, the folds. The exporter behavior holds the options and registers none: every key is "to register" as `behaviors.exporter.<option>`, with the defaults of `exporter.getResolvedOptions()`.

| Group (id) | Label | Control | Exporter option | Default | Range or options | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Save figure (`figure`) | File type | segmented | `format` | `png` | PNG, SVG | `figure.format` | Bound |
| Save figure | SVG content (for SVG) | select, with a warning mark | `svgMode` | `auto` | Auto, Vector, Hybrid (tooltip "Image with vector overlays") | `figure.svgMode` | Bound |
| Save figure | Size | select | `preset` | `window@x2` | `exporter.getCapabilities().presets`: Window, Window @2x, Window @4x, 1080p, 4K, 8K, Custom | `figure.preset` | Bound |
| Save figure | Width (px), Height (px) (for Custom) | numbers, at least 1, step 1 | `width`, `height` | the window's | | `figure.width`, `figure.height` | Bound |
| Save figure | File name | text | `baseName` | automatic | | `figure.baseName` | Bound |
| (`preview`) | Preview | collapsible image, at most 150 pixels high, with the alternative text "Export preview" | `helios.exportFigurePreviewBlob(options, { maxWidth: 320, maxHeight: 180 })` | | | | Bound |
| (`preview`) | Output | read-only text "{width}×{height}" | `getResolvedOptions(options)` | | | | Bound |
| Save figure | Export | primary button aligned under File name | `helios.exportFigure(options)` | | | | Bound |
| Save figure | (status) | a `status` text under "Export": a size the renderer cannot produce, the message of a failed export, or the file a figure was written to ("Exported figure.png") | | | | | Bound |
| fold "Layers & background" (`layers`) | Labels | switch | `includeLabels` | `false` | | `figure.includeLabels` | Bound |
| the same fold | Legends | switch | `includeLegends` | `true` | | `figure.includeLegends` | Bound |
| the same fold | Legend scale | slider with number | `legendScale` | 1 | 0.01 to 4, step 0.1 | `figure.legendScale` | Bound |
| the same fold | Respect panel margins | switch | `includeInterface` | `false` | | `figure.includeInterface` | Bound |
| the same fold | Transparent background | switch | `transparentBackground` | `false` | | `figure.transparentBackground` | Bound |
| the same fold | Alpha (with a transparent background) | select | `alphaMode` | `straight` | Straight, Premultiplied | `figure.alphaMode` | Bound |
| fold "Resolution & framing" (`quality`) | Supersampling | select | `supersampling` | 1 | 1×, 2×, 4× | `figure.supersampling` | Bound |
| the same fold | Show crop on graph | switch | `showFrame` | `false` | | `figure.showFrame` | Bound |

Rules. **Mockup** line numbers are of `view-views.js`.

1. **Preview** opens by default. While open, the image follows the scene and rendering options. Closing it stops captures and discards pending results. Reopening it requests a fresh image. The session remembers the choice in `export.preview.open`. Export, size validation and cropping still work with Preview closed.
2. **Size too large.** When the resolved size exceeds what the renderer can produce, "Export" is disabled and the status reads "These dimensions exceed the renderer limit." Lines 439 to 441.
3. **The SVG warning.** When the exporter reports an `svgWarning`, a warning mark with that text as its name and tooltip is shown beside "SVG content". Lines 435 to 438.
4. **Export** is disabled while an export runs; a failure shows the error's message in the status. Lines 405 to 410. A figure that was written is said there too, with the name of its file: "Exported {name}" ("Exported figure.png"). The status is a polite live region (role `status`), so a screen reader hears how the export ended; it is visible, where the failure is shown, and focus stays on "Export". The line is about one file: it is emptied when the next export starts (so the same file written again is said again) and when an option changes. **New:** the 0.12 panel and the mockup say nothing after a figure was written.
5. **Show crop on graph** draws the export frame on the canvas while it is on. It is turned off when the panel closes. **New:** the mockup leaves it on.
6. The engine also writes JPEG and WebP; the segmented control offers the entry's formats, which are PNG and SVG unless a host adds the others with `props`. **New**
7. "Respect panel margins" exports the area that is not covered by docks, as the user sees it.

### 5.2 Tab: Network (`network`)

| Group (id) | Label | Control | Action | Default | Options | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Network format (`network`) | File name | editable text | file name for this network | automatic | | Bound |
| Network format | Network format | select | UI state `export.network.format` | `bxnet` | bxnet, zxnet, xnet, gml, gt (the engine's writers) | Bound |
| Network format | Download network | button beside the format chooser | saves "{file name}.{format}" | | | Bound |
| Network format | (status) | a `status` text under the button: the file that was written, "Saved {file name}" (string `view.export.saved`). Empty while a download runs, after a failure (which is a notice), and when another format is chosen. | | | | Bound |

Rules: a file of a format the engine lists as `complete` (`helios.networkFileFormats()`: bxnet, zxnet, xnet) is the snapshot of the storage, `helios.storage.saveNetworkSnapshot(format, { output: 'blob', includeVisualization: true, includeCurrentPositions: true, fullVisualizationState: true, layoutRuntime: { preferDelegate: true }, storage: { includeJournal: false } })`: the network with the state of the view and the positions the layout has now, as "Save network" of 0.12 wrote. A file of another format (gml, gt) is `helios.saveNetwork(format, { output: 'blob' })` after `helios.syncDelegatePositionsToNetwork()`; for these a warning mark (`role="img"`, focusable, named by its sentence, which is also its tooltip) is shown beside the select. Both Figure and Network use the network title, then the workspace name, then the imported file name. Without a name, each uses its own default (“figure” or “network”). Each field can be edited independently. Clear it to resume automatic naming. The chosen format determines the extension. The button shows progress while the file is built and is disabled meanwhile; a failure is a notice. A host can take the file instead of the browser's download with the workspace option `files: { save(blob, name) }` ([13](13_shell_and_documents.md)). Each format has a one-line description below the select ("bxnet: binary, smallest, keeps every attribute"). **New.** The rail's "Save network" opens this tab. **Mockup:** `network-overview.mjs` lines 77 to 83.

### 5.3 Tab: Workspace (`workspace`)

| Group (id) | Label | Control | Action | Status |
| --- | --- | --- | --- | --- |
| Portable document (`workspace`) | (name) | the document's name as a title, and the text "Network, visual settings and panel arrangement." | | Bound |
| Portable document | Download workspace | button | downloads the workspace file ([13](13_shell_and_documents.md)) | Bound |
| Portable document | (status) | a `status` text under the button: "Saved {file name}" after the file was written; empty while a download runs and after a failure (a notice) | | Bound |

### 5.4 Group ids

`figure`, `preview`, `layers`, `quality` (Figure); `network` (Network); `workspace` (Workspace). Override points: `renderFigureTab`, `renderNetworkTab`, `renderWorkspaceTab`, `renderPreviewGroup`.

### 5.5 Checks

| # | Check | How to verify |
| --- | --- | --- |
| views-export-01 | The Output text is the resolved size for each preset; Custom shows the two number rows; SVG shows "SVG content". | Browser test |
| views-export-02 | Ten quick option changes leave the preview of the last one. | Browser test with a slowed preview |
| views-export-03 | A custom size above the renderer's limit disables "Export" and shows the message. | Browser test |
| views-export-04 | "Export" downloads a file named after "File name" with the chosen type. | Download event |
| views-export-05 | "Download network" gives a `.bxnet` file that opens again with the same counts. | Port of `network-overview.mjs` lines 77 to 91 |
| views-export-06 | Closing the panel with "Show crop on graph" on removes the frame from the canvas. | Browser test |
| views-export-07 | The figure options survive a save and reload. | Browser test, after C5 |
| views-export-08 | `tests/figure-export.spec.js` and `tests/figure-export-availability.spec.js` of the library pass through the deprecated layer, after the locator-only port of [14, section 13](14_compatibility.md#13-the-librarys-own-tests). | Run them |
| views-export-09 | After "Export" the status reads "Exported {file name}" with the name of the file that was written, is visible, and focus is still on "Export"; the same export again empties the status and writes the line again; an option change empties it; a failure replaces it. | Mutation record of the status; a host save hook |
| views-export-10 | After "Download network" the status under the button reads "Saved {file name}" with the name the file service was given; choosing another format empties it; a failed download leaves it empty and shows a notice. After "Download workspace" the status reads "Saved {document name}.zxnet". Both are `status` regions. | Browser test |

---

## 6. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/mapping-layers.mjs` (109 lines) | density, labels and legends keep their settings when switched off; the detached Legends panel; the Visibility control's keys; the Dimension switch | views-mapping-03 to 06; views-scene-01 |
| `heliosweb-dev/tests/camera-orbit.mjs` (125 lines) | the orbit fold's address, the world axis, camera turns, save and reload, the detached Camera panel | views-scene-05 to 08; edit-globe-10 |
| `heliosweb-dev/tests/layout-monitor.mjs` (81 lines) | the run button and the monitor | views-layout-01, 02; [10](10_editors.md) |
| `heliosweb-dev/tests/light-direction.mjs`, `light-orientation.mjs` | the light globe | [10](10_editors.md); views-scene-02 for the key |
| `heliosweb-dev/tests/mapping-cables.mjs`, `mapping-connectors.mjs` | the board | [10](10_editors.md); views-mapping-01 |
| `heliosweb-dev/tests/dimension-tool.mjs` | the dimension control | [08](08_bars_and_tools.md); views-scene-01 |
| `helios-web/tests/` specs of the mappers, layout, camera, legends and export panels | the current panels | the last check of each view; listed one by one in [14](14_compatibility.md) |

---

## 7. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | The label styles for selected, hovered and highlighted nodes (`behaviors.labels.selectedStyle` and the two others) have no control in either interface. | Add them later to the Interaction styles tab of Inspect & select, as two rows per state ("Label size", "Label weight"), since that tab already edits how each state looks. Not in the first release. |
| 2 | The camera has more than a dozen tuning keys that neither interface shows (auto fit sampling, large network start-up, following a node). | Leave them without rows. They are for hosts and are set in code. The parity test accepts a key listed as "not shown" with a reason. |
| 3 | Density settings and figure options are not registered state. | Register both under C5 (`density.*`, `behaviors.exporter.*`). Without it the two tabs work for the session only, which is what 0.12 does. |
| 4 | Three legend settings have no control in either interface: the click action (`legendClickAction`: highlight or select), the place of each legend (`placements`) and its title (`titles`). | Add "On click" (Highlight, Select) to "Placement & text" once the option has a state entry (C5). Leave placement and titles to code for the first release; a later release can let the user drag a legend on the canvas and add "Reset positions" here. |
| 5 | The mockup puts "Interface theme" in the Scene panel. Is that where a user looks for it? | Keep it there for the first release. It is one key (`ui.theme`), so a host that wants it elsewhere binds another control to it. |
| 6 | Layout bindings are grouped by matching their labels. | Add the optional `group` to the descriptor's bindings (a small engine change, backward compatible) and keep the label rule as the fallback. |
