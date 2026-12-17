# Changes

## 0.13.0

- Generate network now has a responsive picker with abbreviated topology icons, full names on hover, a three-community stochastic block icon and an Erdős–Rényi model. Seed and the generate action sit together below the parameters.

- Added **Enter VR** and **Enter AR** to Camera on supported browsers. `helios.enterXR()` renders the live Helios layers per eye, with live layout updates, direct WebGL 2 stereo rendering, shared GPU picking, two-hand rotation and controller grip rotation. Two-handed grabs keep both contact points attached as you move, rotate and resize. Hand aiming follows the index finger, double pinches select, and grip smoothing reduces jitter. Thumbstick zoom follows the current viewing distance. Large 3D layouts are framed on entry and zooming out moves the network farther from the viewer. Self-hosted ES builds should include the lazy `helios-web-xr.es.js` file.

- Workspace import uses icon actions and separate node and edge drop zones. File pickers and drops support CSV, TSV, Parquet and Feather V2. Self-hosted ES builds now include the lazy `helios-web-ui-tables.es.js` file.
- Generate network previews up to 500 nodes with stable positions, sliders, parameter hints and a random seed button. The square preview preserves circular layouts and sits beside the parameters when space allows and above them on narrow screens. The dialog includes 2D lattice and stochastic block models. Configuration models with custom degree sequences remain available through the graph library.

- Panel headers show a plain minus or plus for minimize and restore without a persistent selection highlight.

- Network data keeps controls and footers visible while only table rows scroll. Sticky headings now cover the rows beneath them, including in translucent themes.

- Reorder categories with a grip or arrow in any sort order. Moves select Manual, and Other values scrolls with the list. Color assignments keep their opacity without showing an extra number field.
- Maximum categories responds while dragging or typing. The slider fits small category sets and the field accepts larger limits.

- Layout sliders update the simulation on each drag input. Removed the 220 ms delay that made the layout lag behind the controls.

- Histogram options now include Square (x²) for filters, selection rules and mapping domains. Negative values keep their sign so the scale stays ordered.

- Move nodes uses an arrow over the background and an open hand over nodes. Set `interactionCursors.hoverMoveNode` to customize the hand or `interactionCursors: false` to disable graph cursor changes.
- The attribute list uses Helios tooltips and narrow edge mappings can wrap node labels.
- The selection count button below Pointer is now opt-in. Sliders and their numeric fields keep their widths when the value switches to scientific notation.

- Workspace panels can be minimized to just the header. Use the minus button beside Close and the plus button to restore the panel with its tab, size and pin intact.

- Edges lists compatible node attributes alongside edge attributes. Use Separate edge ends beside the eye to edit color, width and opacity independently at the start and end. The compact view keeps both mappings.

- Side docks keep stacked panels in place as tabs shrink. Opening a palette keeps its trigger aligned below the label.
- Analyze runs a metric directly from its row without changing the open editor. Compact results keep the chart visible and put statistics and timing under the metric name.
- Histogram bars are shorter and more subdued. Bar height shows density per original data unit, with logarithmic bins available on positive ranges.

- The Attributes tab now opens just the description. Selecting the same row or clicking elsewhere clears the selection. Read-only rows without notes stay compact.

- Network data shows vector dimensions in the Type column. Select an attribute to read its description inline or write one with network editing enabled. Notes travel with the network and are included in workspace drafts.

- Single settings appear directly in Selection, Layout and Camera. Layout and Analyze only group advanced options when several are available. Switching to 3D from Camera opens the orbit controls. Direction globes show their labels once.

- The Inspector aligns Edit network with the table and places Deselect beside the selection count. Panel actions now align with their fields or the right edge, and Workspace import buttons fill the row.

- Network data keeps the Attributes table full width in every dock. The eye beside Scope shows or hides internal attributes.

- Filters, selection rules and mapping domains now share a histogram with draggable boundaries, aligned slider markers and compact fields. The options button changes the bin count and axis scale. Index distributions include active IDs.
- Numeric fields use scientific notation for very small and very large values. Full-range filters keep both endpoints at their original precision.

- Figure and Network exports suggest editable names from the network or workspace. Download network sits beside the format. Export sits under the file name and stays available when Preview is closed. Closing Preview stops image updates.
- Analyze lists collapsible metrics with one-click calculation, cancellation and status icons. A check shows a current calculation and a refresh arrow flags changed settings, graph data or outputs.

- Pressing the palette button again in Safari closes the list without reopening it or changing the palette.
- Restored the blue accent of Helios 0.12 to the dark theme and the original blue slider fill in light mode. Sliders and ranges share rounded 6 px tracks and 16 px thumbs, with 22 px thumbs on touch screens.

- Mapping & style keeps the two lists side by side down to 200 px. Hover, focus or tap a shortened name to read it in full. The eye beside search reveals Index and compatible internal attributes. With the eye off, connected rows stay visible until their last cable is removed. The Source row now includes a Disconnect icon. Standalone editors accept `internal`, and `listSources` accepts `{ internal: true }` as its fourth argument.
- Scroll arrows for closed sections no longer cover controls or extend the panel. The mapping board fits seven rows at its automatic height. Scrolling at the end of a mapping, palette or category list continues in its panel.
- Settings groups and expanded sections use tighter spacing and theme colours. Narrow interval controls and palette previews get a full row. Numeric channel values, exponents, category limits and maximum label lines now have sliders beside their fields.

- Inspect & select, Filters and Selection: the rules are cards again, as in 0.12. Both tabs start with no rule ("No filters.", "No rules.") and a list that adds one ("Add filter…", "Add rule…"); before, each showed one builder with an attribute already chosen. A card is as wide as the panel and has a border of its own: the attribute's name and kind ("weight (Numeric)"), a button that removes it, and its controls, each as wide as the card (the categories as a list with their counts; a number's range as a histogram over a wide track with its two ends under it). A filter is applied as its card changes and removed with its card: the "Add filter" button, the list of rule texts with "Remove", the "Enabled" switch and the fold "Filter scope & components" are gone. "Apply to" is a choice of two under the cards, **"Minimum component size" is a slider (1 to 10) with a field that takes any size**, and "Clear filters" removes every filter. The cards follow the filter behavior: a filter set from code or loaded with a session gets its cards. New: `HeliosRuleList` (`<helios-rule-list>`: `rules`, `read()`, `cardNames`, `addElement`, `addRule`, `removeRule`, `clearRules`, `setRules`, the event `helios-rules-change`), `ruleState(rule)`, the properties `attribute` and `stacked` of `HeliosRuleBuilder`, and `stacked` of `HeliosInterval`. Removed: `HeliosInspectView.describeRule` and the strings `view.inspect.enabled`, `view.inspect.remove`, `view.inspect.removeRule`, `view.inspect.filterFold` and `view.inspect.rule.*`.
- Links keep what is open. A control inside one panel that leads to another (an attribute's name in the Inspector, "Map to node color", a table heading, the selection chip of the canvas toolbar) no longer closes the panel it is in: the target opens where it was saved (docked, if it was docked) or stays where it is when it is open already, is scrolled into view, and is outlined for about a second. New: the options `keep` and `highlight` of `ui.open(id, options)` and `HeliosWorkspace.open`, `keep` of the command `panel.open`, and `HeliosPanel.flash()` (the attribute `data-flash`). The rail still replaces the panels that are not pinned.
- The navigation rail has one width, the narrow column. Its wider form is gone, with the fold button, the property `expanded`, the event `helios-rail-toggle`, the method `toggle()`, the settings key `ui.rail.expanded` (`RAIL_EXPANDED_KEY`), the command `rail.toggle`, the strings `rail.expand`, `rail.collapse` and `command.rail.toggle`, and the token `--helios-ui-rail-width-expanded`. The block "Network · n nodes · n edges · n selected" that the wide rail drew at its foot is not drawn anywhere in the rail; the same facts are still announced to a screen reader.
- A docked panel no longer jumps when one of its tabs is chosen. The body of the panel was emptied before the rows of the new tab had their height, so a dock column that was scrolled lost its scroll position (Scene to Rendering, in a column scrolled down: the panel moved up the screen). The body now keeps its height until the new tab is drawn.
- Tests: the interface browser suite is cut from 1,247 tests to 293 and runs on Chromium only by default (`npm run test:ui:e2e`, and `npm run test:e2e`); the other engines are asked for by name (`npm run test:ui:e2e:browsers`, which sets `HELIOS_UI_BROWSERS=1`). A complete run had grown to about 6,900 test runs. Removed: the specs that walked the accessibility tree of every control, the spec generated from the tables of the views, and the unit tests and scripts that required one browser test per check of the specification (`tests/ui-generated-checks.test.js`, `tests/ui-view-tables.test.js`, `scripts/ui-view-tables.mjs` and their JSON files). The check ids in `docs/ui/spec` stay as a description of the behaviour; not each of them has a test.
- Inspect & select, Inspector: with nothing selected the tab is one line, "No nodes selected." (the string `inspector.empty`; it was "Select a node or edge to inspect its attributes."). The buttons "Browse nodes" and "Browse edges" are gone, with the group `empty`, `HeliosInspectView.renderEmptyGroup` and the strings `view.inspect.browseNodes` and `view.inspect.browseEdges`. "Edit network" is shown with the element it makes editable and no longer in the empty tab; with nothing selected, editing is turned on with "Editable network" of Network data. `helios-inspector-grid` keeps its slot `empty`.
- Export, Network and Workspace: after "Download network" and "Download workspace" a status under the button says the file that was written, "Saved karate club.bxnet" (string `view.export.saved`), to a screen reader too. Before, a download that worked said nothing. The line is empty while a download runs, after a failure (still a notice) and when another network format is chosen.
- `helios-menu`: a menu with more items than fit scrolls with the keyboard. Arrows, Home, End and a letter moved focus to an item outside the menu's box and left it there (End on a menu of 40 items: the item in focus was about 640 pixels below the end of the menu). A key now scrolls the menu, and only the menu, until the item is whole inside it. Focus that follows the pointer does not scroll.
- Reads of the network in slices go through the ids of the elements and no longer through `nodeIndices` and `edgeIndices`. Those lists are the order the network is drawn in, and the engine moves a selected, highlighted or hovered element to their end; a scan by position that took more than one turn read that element twice and skipped another whenever the pointer moved over the network meanwhile. Changed: the category counts of a rule (`scanCategoryCounts`), `scanExtent` (and `readExtent`, so that both give the same mean to the last digit), the extents and categories a channel editor reads, and the sources of "Betweenness centrality", which could take a node twice and another never. The sample of the attribute list is the first elements by id. New export `elementIds(network, scope)`: `{ start, end, count, whole, has(id) }`, for a component that scans a network of its own.
- Accessibility, from what Chrome gives the macOS interface (`tests/ui-a11y-platform*.spec.js`), controls: a number field says what its input shows. While a draft cannot be read ("45x") it has no `aria-valuenow`, `aria-valuetext` is the draft and `aria-invalid` is true; before, it kept saying the last good number. The hint of a control is its description (`aria-description`) on the part that takes focus (new getter `HeliosControl.descriptionTarget`): a value control gives it to its slider, or to its field when it has no slider; a mode switch says what off and on select ("Off selects 2D. On selects 3D."); the hint of one option of a segmented control describes that option.
- Tooltips follow their anchor: `ui.tooltips.refresh(element?)` reads the text again, and the option `attributes: [...]` of `attach` watches those attributes while the tooltip is shown (`delegate` watches `data-helios-tooltip` and `data-helios-tooltip-kind`). A tooltip no longer shows the old name of a button whose name changed under the pointer.
- `helios-segmented`: a group that gets its options after it was built keeps no tab stop on the host.
- `helios-data-table`: a table whose rows can be selected is a grid (`role="grid"`, `aria-multiselectable`, rows `row`, cells `gridcell`, heads `columnheader`), and focus is on the row, which carries its position (`aria-rowindex` of `aria-rowcount`). A click on a row focuses it. A source without `isSelected` stays a `table`. Focus returns to the row when the rows are made again.
- `NetworkTableSource`: the rows are in the order of their ids. They were in the order the network is drawn in, so a row left its place for the end of the table when its element was selected or hovered. A scope whose ids have gaps is gone through once, in slices, and keeps one count per 64 ids (`TABLE_ORDER_BLOCK`, exported), no id.
- `helios-workspace`: the canvas is an image named "Network view" (string `workspace.canvas`). Mapping board: an attribute says what it is mapped to and a visual what it is mapped from, as its description ("Mapped to Color and Size", "Mapped from kind"; strings `board.attributeMapped`, `board.channelMapped`).
- `helios-menu`: the items are children of the menu for assistive technology (the list between them has `role="none"` and the menu itself scrolls), so macOS gets a menu with menu items and not a group. The corner of the canvas toolbar opens a list of links: it is named "Helios Web links" (string `toolbar.corner`, was "Helios Web menu"), has `aria-expanded` and `aria-controls`, and no `aria-haspopup`. `HeliosPopover` has `anchorPopup` and `announceToAnchor()` for a subclass that opens something else than its role says.
- `helios-setting-group`: the heading holds the title alone (`h3.helios-setting-group__title` inside the bar `.helios-setting-group__heading`, which is a `div`); the buttons and marks of the bar are beside it, not inside a heading. A group without a heading is a group only when it has a name: new property `label` (attribute `aria-label`).
- `helios-disclosure`: the line is a button (`button.helios-disclosure__summary` with `aria-expanded` and `aria-controls`) with the mark beside it, in `div.helios-disclosure__line`; the content stays in `<details>`, whose own `<summary>` is hidden. A screen reader heard the mark's button inside the summary's button. **For subclasses and tests:** `renderSummary(summary, title)` no longer gets the mark, `summaryElement` is the button, `lineElement` is new; a selector `details > summary` no longer finds the visible line.
- Dialogs and drawers have no `header` and `footer` elements inside (they were given as page landmarks); a bar whose track does not scroll takes no focus (`tabindex="-1"` only while `overflow` is `scroll`).

- Forced colours: the navigation rail shows which panel is in focus (filled with `Highlight`) and which are open too (a bar of `Highlight` along the rail's edge); both marks were a fill and a shadow that forced colours do not draw. The dot before an attribute's name keeps the attribute's colour there.
- Legends: a legend with a title is a group of that name for assistive technology (`role="group"` and `aria-label` on `g.helios-legend`), and the outline copy of each legend text is `aria-hidden`. A screen reader heard every text of a legend twice, as loose text of the page. The same two attributes are in an exported SVG; nothing is drawn differently.
- `helios-segmented`: options that do not fit in one row take more rows, each row as wide as the control, with a line between rows, instead of breaking a word ("O/ff", "Au/to" in Mapping & style at 200 % zoom). A word is broken only where one option alone is wider than the control. The lines between options are now their outlines, drawn in a gap of one border width, and the control clips them at its rounded border: an option's box no longer holds a border at its start, so every option but the first is one pixel narrower and starts one pixel later; the control's own size in one row is unchanged.
- Controls bound to a key: when a store rejects a change and then rejects the write that goes back as well, the second failure is no longer left as an unhandled rejection. `helios-error` still reports the first failure, once, and the control shows what the store holds.
- `helios-interval`: a control too narrow for a usable track (under 8em and 54 pixels) gives the track a row of its own, as wide as the control, with the two fields under its ends. Order of focus and names are unchanged. Seen at 200 % zoom in the channel editor's data domain and the rule builder's range.
- Forced colours: every button that a theme draws without a box has a boundary in `ButtonBorder` there (the rail's buttons, the save state in the rail's strip, the id of a table row, the names of the attribute list and of the inspector grid, the buttons of a document row, the grips of a window and of a dock row, the action of a stat list), and the direction globe has a stroke. Nothing changes outside forced colours.
- Status bar and navigation rail: the counts and the selection are announced in every layout. `helios-status-bar` has a property `compact` (attribute `compact`): the facts are not drawn, take no room, and stay in the page as the same polite live region. The rail sets it while it is collapsed and as the strip of a phone, where it used to remove the facts, so "3 selected" is said once whether the rail is collapsed or expanded. Nothing drawn changes. The rail no longer assigns `content` of its status bar.
- Inspect & select, Filters: a status under the heading says what the filter leaves, "Filter on: 6 of 12 nodes and 3 of 12 edges shown" or "Filter off: everything shown" (strings `view.inspect.filterResult.*`). It is a polite live region, written when the switch is turned and when the result changes, once for a result; the numbers are the ones the engine keeps with its filter.
- Save item of the status bar: its accessible name begins with the word it shows and then says the action, "Saved. Save workspace", "Unsaved. Save workspace", "Draft. Save workspace", "Saving… Save workspace", "Retry save. Save workspace" (strings `save.<state>.name`), so the name contains the visible text (WCAG 2.5.3). The description keeps the time and the shortcut. The string `save.name` is removed; a test or a host that found the button by the exact name "Save workspace" finds it by the end of the name.
- Export, Figure: after a figure was written the status under "Export" says its file, "Exported figure.png" (string `view.export.figure.exported`), to a screen reader too. Focus stays on the button; the line is emptied when the next export starts and when an option changes.
- Canvas toolbar: from the corner button Home moves focus to the first tool of the row and End to the last tool of the column; without that arm the corner keeps focus. In an arm Home and End stay in the arm, as before.
- Channel editor: a fold that was opened a moment before the rows were built again (a change of "Map with" right after the press) came back closed. The editor learned that a fold opened from the browser's `toggle` event, which arrives after the press; it now reads the folds themselves before it rebuilds. Google Chrome 158 showed it on every run of edit-channel-09, Chromium 149 only under load.
- `helios-setting-mark`: a press (or Enter or Space) opens a menu anchored to the mark instead of restoring the default at once. Its item "Reset to default" restores it; a mark over several settings names what it covers and the count ("Reset 3 settings of Shading to defaults") and resets them in one transaction, with no confirmation dialog after it (`confirmReset` and the strings `mark.confirm*` are removed). Escape or a press outside changes nothing. `activate()` now opens the menu and returns it; the new `restore()` resets without the menu, and the protected `menuItems()` gives the items, for a subclass to add its own. The menu comes from the new context key `menus` (the registered `menu` component). The mark has `aria-haspopup="menu"` and `aria-expanded` while shown, and its name says what it is ("Node size: changed from the default", strings `mark.changed*`) instead of `mark.restore*`.
- Network data, tab Network: the fold "Details" is replaced by the group "Metrics" (`metrics`, `renderMetricsGroup`): the mean degree, then every metric calculated on the network (the results of its analysis book), each with its output attribute (a button that shows it in the Attributes tab) and a one-line value. A metric whose result no longer matches the network says so ("Network changed · recalculate") and has a button "Recalculate {label}" that runs the method again with the result's own parameters; while it runs the row shows its progress and the button cancels. With nothing calculated the group offers "Calculate metrics in Analyze". The rows follow the book and the network in place. The string `view.data.details` and the group `details` (`renderDetailsGroup`) are gone; the book is kept for the session only, so metrics are not listed again after a reload.
- Network data: the switch "Editable network" is the last item of the summary line, at its right end, and moves to the right end of the next line in a narrow panel. The group `editing` (`renderEditingGroup`) is gone; the switch is still the setting `editing.enabled`, with its mark.
- Analysis methods: an optional member `summarize(result, { t })` gives one line for the whole network from what `run` returned. The seven built-in methods have one ("Mean {mean} · max {max}", "Global max {max}", "{n} communities · modularity {q}"); registering a method whose `summarize` is not a function throws a `TypeError`. A new icon, `refresh`.
- Accessibility, from a screen-reader pass over the main flows (`tests/ui-a11y-flows.spec.js`): a panel opened from the rail takes keyboard focus (`panel.open` takes `focus: true`); a panel closed while it had focus gives it back to its rail button, and one opened in its place takes it; a control that shows another tab of its panel leaves focus on that tab; Enter on a column heading of the data table presses the heading, and a search says how many rows are left; the file buttons of "Import tables" are "Choose file Nodes" and "Choose file Edges"; a colour in a settings row says its value; a number field is invalid while its text is not a number, and a value a form or the Inspector refused is invalid and described by its message; the Inspector's table is named by its heading; "N of M selected" of the categories is a live region; the marks of changed settings say which setting they restore ("Restore the default of Node size"); the save button is described by its state; a confirmation that destroys is an `alertdialog`, described by its message; the scrolling parts of the bars are no longer tab stops of their own.
- Workspaces: `ui.documents.saveCopy(name?)` and the button "Save a copy" of "Manage workspace" save what is shown as a new workspace and keep the open one open (0.12's "Save Session"). A document catalogue's `write` takes a fifth argument `{ beside: true }` for it.
- Storage: `storage.saveSession({ id })` for a session that is not the current one, without `activate`, writes a copy beside it; the current session keeps what it still has to save and stays the one offered for resuming.
- `helios-notice`: a notice that stays until it is closed (`duration: 0`) has a button "Dismiss" (`helios-close` reason `'dismiss'`, `dismissElement`). The offer to resume earlier work can be closed.
- `helios-panel`: the property `panelIcon` (the 0.12 name of `icon`) is back beside the attribute `panel-icon`.
- Theme: `ui.restoreState({ theme })` keeps the theme as a choice also when it is the theme shown, so the theme of the page no longer replaces a restored one.
- Inspector: "Direction" of the connected edges is shown only while "On selection" is on.
- Rendering: a renderer that is destroyed leaves no deleted program current (`WebGLAttributeRenderer.destroy()`, `LayeredRenderer.destroy()`): WebKit logged "attempt to use a deleted object" after a network was replaced while a GPU layout ran.
- Drags: `dragSession` passes the release position to `move` before `end`, so a quick drag of the phone sheet, a window or a dock edge ends where the pointer was released.
- Inspector: the Inspector tab keeps inspector picking on while it is shown (new public `helios.retainInspectorPicking()` and `EVENTS.INSPECTOR_PICK`), shows picked elements without selecting them, and gains "Select", "Edit network", "Pick on graph" on phones, a "removed" status and one field per vector component. Text typed in a field is dropped only when the inspected elements become others.
- Filters and marks: the rule builder's Categories list shows the number of elements in each category, "N of M selected", All and None (`HeliosCheckList.counts`, `.summary`); Analyze writes `metrics.lastOutput` again, as 0.12 did; Mapping & style marks changed mapper channels after "Visuals" (`HeliosMappingBoard.markKeys`), and Analyze marks the last metrics output in its new "Result" heading.
- Canvas toolbar: every built-in tool carries its 0.12 name (`data-helios-quick-control`), also while it is hidden.
- Layout: "Start positions" shows "Current positions" again after a choice was applied, so the same choice (other random positions) can be made again.
- Scene: the colours of the lights show no opacity field. The renderer reads their red, green and blue.
- Workspace: the studio starts with the panel "Mapping & style" (the Nodes tab, in the right dock) and no longer with the Workspace panel: the arrangement `explore` is now `mapping` · `nodes` · right, with the caption "Mapping and style". A workspace that was saved keeps the arrangement it was saved with. To start with another panel, pass `arrangement` (`{ panels: [{ key, tab, dock }] }` or the id of a registered arrangement).
- Documents: opening a workspace or an example, duplicating one, and importing or generating into a workspace that has a network no longer switch the side panel to the Workspace overview. A workspace shows the panels it was saved with, and one saved without an arrangement keeps the panels that are open. Only a new, empty workspace shows the overview by itself (it is the one panel that works without a network); `HeliosWorkspace` opens it, not the dialogs. This also fixes a fault: the forced switch was an edit, so a workspace that had just been opened or created was marked as changed at once whenever the overview was not already open.
- Workspace panel: the Overview tab holds the names and the measures only. "Arrange panels…" was removed (the rail's "Arrange" button and the command `arrange.open` open the same dialog), and "Keep a local recovery draft" moved to the History tab, under the saved revisions and the line of the current draft. `HeliosWorkspaceView.renderActionsGroup` and the group id `actions` are gone; a subclass that added rows there adds them to `renderMeasuresGroup` or `renderRevisionsGroup`.
- Labels: after a zoom-out the label pipeline could wake about 170 times a second without changing anything, for as long as the view stayed still. `LabelTransitionManager` asked for an immediate update for a shown label that is outside the target and held by a conflict, while its planner replaces such a label only by another one and there was none. It asks for no update now; what is drawn is the same. The code was the same in 0.12.1, where the app's layout reached the state rarely; with the workspace interface most zoom-outs did. Test: `tests/labelTransitionCore.test.js`.
- Themes: in the light theme the scroll arrows take the light surface and chrome. Before, they took the colours of the dark theme's glass: a dark band and a black chip over a light panel.
- Panels: the scroll arrow of a list inside a panel stays on its list when something else in the panel changes size. Before, it kept the place it had: opening the palette list in "Mapping & style" left the arrow of the list of visuals in the middle of the palette list. The arrows of every list in a panel are now placed again in the frame of the change, read together and then written together.
- Scene: the mark of "Dimension" pressed while the view is still switching restores the default when the switch is over. Before, the view went back to 2D and the mark stayed. `switchDimension()` called while a switch runs settles with that switch, not at once.
- Documents: a switch between 2D and 3D (the toolbar, the Scene panel, the command `view.dimension`) is a change of the workspace to keep. Before, the save state stayed "saved" and a reload showed the dimension of the last save.
- Mapping board: each list is one tab stop from the start (every row button was a stop until the first focus); a draw writes a cable's attributes only when they change. A test measures a scroll with eight cables: one draw a frame, no element created or removed, about half a millisecond a frame (`tests/ui-editors-cords-scroll.spec.js`).
- Compatibility: sessions and `.zxnet` files written by helios-web 0.12.1 open in the new interface with their network, mapping, camera and panel arrangement. Checked against fixtures written by the 0.12.1 build itself (`tests/fixtures/compat-0.12.1/`, `scripts/ui-compat-fixtures.mjs`, `tests/ui-compat-state.spec.js`).
- Tests: generated checks of the 0.12 compatibility layer. `scripts/ui-compat-list.mjs` extracts the kept and deprecated names of the compatibility specification and `tests/ui-compat-names.test.js` resolves them; `tests/ui-compat-groups.test.js` keeps the unchanged 0.12 tests identical and records the changed assertions of the ported ones (`scripts/ui-port-diff.mjs`, `tests/ui-port-diff.json`).
- Docs: `docs/UI.md` is the entry page of the interface; `docs/ui/migrating.md` describes 0.13 as built; the themes guide states where a host sets a token.
- **The interface of an instance is the new workspace interface.** `new Helios(network, { ui: true })`, a `ui` object, and an instance without the option (unless `debug` is `false`) now build `HeliosUI` of `helios-web/ui` with the `studio` preset: the navigation rail, the docks, the canvas toolbar, the eight panels and, in a page with storage, workspaces. `ui: { preset: 'viewer' }` is the canvas toolbar alone, `ui: { preset: 'panels' }` docks whose panels code opens (the 0.12 panel names in `ui.panels` still choose them), `ui: false` no interface. Code written for 0.12 keeps working through a deprecated layer until 1.0: `docs/ui/migrating.md`.

- `HeliosUI` exported by `helios-web` is the new class. The interface names 0.12 exported from `helios-web` are still exported there, from the interface library: `HeliosUI`, `createFpsThrottle`, the seven `*_PANEL_SCHEMA` constants and the schema helpers, and, deprecated, `LogSliderControls`, `PanelStack`, `TabbedPanel`, `TwoHandleRange`, `UIAttribute`, `createPanelSchemaIndicator`, `createTooltipManager`, `defineHeliosWebComponents` and `ensureDefaultStyles`. New code imports interface names from `helios-web/ui`.

- The 0.12 interface implementation (about 27,000 lines under `src/ui/HeliosUI.js`, `src/ui/panelIcons.js`, `src/ui/controls/`, `src/ui/panels/`, `src/ui/state/`, `src/ui/web-components/`, `src/ui/style/` and `src/ui/utils/`) is removed. Each of these source paths stays until 1.0 as a module that re-exports from the interface library and its deprecated layer. Removed with it: the internal panel classes `CameraPanel`, `LayoutPanel`, `LegendsPanel`, `MappersPanel`, `SelectionPanel` and the module function `createInspectorPanel`, which the package never exported (the `ui.create<Name>Panel()` factories remain, deprecated), the files `src/ui/panels/InspectorPanel.js`, `LegendsPanel.js` and `SelectionPanel.js`, and `defaultStylesText` and `DEFAULT_STYLE_ELEMENT_ID` of `src/ui/style/defaultStyles.js`.

- The package's ES build is four files that must be deployed together: `dist/helios-web.es.js` (the engine), `dist/helios-web-ui.es.js` (the interface library, the entry `helios-web/ui`), `dist/helios-web-ui-base.es.js` (what both share: the canvas toolbar and the core under it) and `dist/helios-web-ui-network.es.js` (the one part of the interface that imports `helios-network`). They are one copy of the code, so a page that uses the engine's interface and imports `helios-web/ui` gets the same classes and the same registry. `dist/helios-web.umd.cjs` is still one file. `package.json` marks the interface files as free of side effects: a bundler project that never asks for an interface loads the workspace only when an instance builds one, and a page that imports one control from `helios-web/ui` gets that control and what it needs (164 kB, 44 kB gzip), without `helios-network`.
- Build: the ES files no longer carry the documentation comments of class members (the declaration files have them): the engine file is 4% smaller and the interface files 17%. The library does nothing when it is imported: its tables (analysis methods, tools, commands, generators, the 0.12 names) are built by calls marked free of side effects, so a host's bundler drops what the host does not use.

- Types: `src/index.d.ts` gives the interface names it re-exports the types of `helios-web/ui`. `HeliosUIAutoOptions` (the `ui` option as an object) documents `preset` and `theme`; `panels` and `panelOptions` are deprecated.

- The app (`docs/app`) shows the studio. `?interface=<preset>` chooses another preset, `?interface=off` no interface, `?documents=0` turns workspaces off and `?debugPanel=1` shows the debug tools. The panels it built with the 0.12 factories are gone.

- New option `isolate: true` of `HeliosUI`: the interface is built inside a shadow root, so the styles of the page do not reach it and its styles do not reach the page. `ui.isolationHost` is the element that holds the root. The themes declare their tokens on `:host` beside `:root`. `shortcuts: 'host'` is the way to hear shortcuts from outside the root. See "Embedding in a page with hostile styles" in `docs/ui/workspace.md`. New export `activeElementOf(node)`: the focused element of the document or shadow root a node is in.

- Renamed, so that the declarations of `helios-web/ui` compile (none of these existed in 0.12): `HeliosVectorField` `normalize` (property and attribute) is `normalized`; `HeliosMappingBoard.attributes` is `sources`; `HeliosAttributeList.attributes` is `listed`; `HeliosDrawer.placement` is `side`. `HeliosMenu.open(anchor, content, options)` also takes popover content, whose `<helios-menu-item>` elements are the items. The collections of `UIRegistry` and the registry getters of `HeliosUI` are typed with their entry types. `npm run types:check` passes with both declaration files.

- New constant `PanelId` (`helios-web/ui`, and `helios-web`): the ids of the eight built-in panels. `HeliosUIPanelName`, the 0.12 names, is deprecated; the names are still read.

- Tests: the 0.12 chrome tests `interfaceMobileUi.test.js`, `toggleControl.test.js` and `segmentedToggleControl.test.js`, the six `LayoutPanel` cases of `layoutBehavior.test.js` and the source-text case of `labelsUiSchema.test.js` are replaced by tests of the new library. The cases nothing else covered are in `tests/ui-compat-replaced.test.js` and `tests/ui-compat-replaced.spec.js`.

- The quick controls are now the canvas toolbar of the interface library (`<helios-canvas-toolbar>`): the same tools, drawn with the theme of the interface. `quickControls: false` and the `autoFit`, `layout`, `zoom`, `areaSelection`, `reserveLegendSpace`, `legendOffset`, `zoomFactor` and `theme` options work as before. The class `helios-quick-controls`, `data-theme` and `data-helios-quick-control` stay on the new elements for one release.

- `quickControls.buttonSize` and `quickControls.margin` now default to the theme's tool size (35 pixels) and 8 pixels; give a value to set them. `quickControls.gap` is ignored and says so once. A host style can still size the tools with `--helios-quick-size`; the other `--helios-quick-*` custom properties are gone.

- The toolbar's column starts with a dimension button (2D or 3D). The lasso, rectangle, move and pointer tools are one choice: pressing the pressed one no longer turns it off. The corner button opens its four links as ordinary links in a menu under it.

- `helios.quickControls()` returns the option in force. `helios.quickControlsElement()` returns the toolbar element, so a host can set `corner`, `chip`, `rowTools`, `columnTools` or `zoomFactor` on it. `helios.suspendQuickControls()` takes the toolbar away and returns the function that gives it back: an interface that shows a canvas toolbar of its own calls it, so one toolbar stands over a canvas.

- The new `HeliosUI` shows the canvas toolbar in its workspace and reads the `quickControls` option of its instance; its `toolbar` option replaces or removes it. `ui.canvasToolbar` is the element, and `ui.mountTools(container, options)` places the same tools in the host's own layout.

- New `HeliosView`: the abstract class a panel's content is written as. A subclass names its panel with static members and writes one method per tab (`renderCameraTab(ui, context)` for the tab `camera`); `registry.panels.register(MyView)` gives the panel. A view draws again only for the reasons in `static refreshOn`, once per frame, never while hidden, and keeps the scroll position, the open folds and the focus. Placed in a `<helios-scope>` with a `tab` attribute, a view works without a panel.

- `registry.panels.extend(panelId, { id, tab, before, after, render })` adds a group to a tab of a panel, and `registry.panels.configure(panelId, { hiddenTabs, hiddenGroups, tabOrder, width, name })` changes a panel without code. Both return the function that undoes them and apply to one registry, so a second workspace on the page is not affected.

- A menu item with `command` shows that command's label and shortcut, is disabled while the command is, and runs it when chosen.

- New panel "Scene & effects" (`HeliosSceneView`, registered as `scene`): the background, blending and interface theme, shading, ambient occlusion, the camera (fit, zoom or distance, framing, 3D orbit with its axis shown in view space) and the rendering options, each row bound to its state key. Its groups Shading, Ambient occlusion and Camera open as panels of their own. `registerBuiltinViews(registry)` registers the built-in views; `new HeliosUI()` does so for the default registry.

- Presets: `new HeliosUI({ preset })` takes `'studio'` (navigation rail, docks, canvas toolbar, shortcuts heard in the whole page), `'panels'` (docks and toolbar), `'viewer'` (the toolbar only), `'none'`, the id of a preset a host registered in `registry.presets`, or a preset object. The options `rail`, `toolbar`, `shortcuts`, `arrangement` and the new `panels` (a list of panel ids, or `false`) win over the preset. **The default is now `'studio'`**, with one exception that keeps pages written for 0.12 as they were: an interface that names no preset and has `createPanel` called in the task that constructs it has `'panels'`. A page that creates its panels later, and wants no rail, asks for `preset: 'panels'`; a `createPanel` call that arrives after the choice says so once. `ui.preset` gives the parts in force.

- `await ui.ready` settles when the interface has built its parts; the event `helios-ui-ready` is dispatched then, and the workspace element has `data-ready`.

- The theme of the interface follows the state key `ui.theme` once it holds a choice, and `ui.setTheme()` and `ui.toggleTheme()` write the key, so the choice is saved with the session and shown by the "Interface theme" row. `ThemeManager.attachSettings(settings, { defaults: false })` follows only a choice.

- A section that is opened as a panel of its own in the docks now shows the very group its panel drew, with a "Show panel" row in its place, and gives it back when it closes.

- `ui.open(id, { params })` passes parameters to the view, for an address inside a tab: `ui.open('scene', { tab: 'camera', params: { focus: 'orbit-axis' } })`.

- `HeliosView.watch(keys, run, signal)` runs a function now and whenever one of the keys changes; `view.workspace` is the workspace around a view. `SettingsBuilder.modeSwitch` without a key accepts a change that returns a promise: the switch is busy until it settles and applies a choice made meanwhile after it.

- New panel "Layout" (`HeliosLayoutView`, registered as `layout`; the id `motion` opens it too): the algorithm, the start positions, the state of a layout that runs by itself with run, pause and reheat, its temperature, and one row per parameter of the layout's descriptor, each bound to its state key (`behaviors.layout.parameters.<key>`). A layout a host registered has its rows without more code. A subclass replaces `renderPositionGroup`, `renderBinding(ui, binding)` or `groupOfBinding(binding)`.

- New `<helios-layout-monitor>` (`HeliosLayoutMonitor`): the state of a layout, a button that runs or pauses it, one that reheats it, and a trace of its temperature. It follows the layout behavior of its scope, or the one given as `layout`. New `<helios-trace>` (`HeliosTrace`): a short time series with its newest reading, which takes samples only while it can be seen; `tracePoints(samples, options)` is its geometry.

- An icon button takes `size="control"`: 29 by 25 with the border of a button, for a button among the controls of a settings row. New icon `reheat`.

- The binding of a layout parameter may name its `group` (`'forces'`, `'temperature'`, `'solver'` or `'components'`), which is where the Layout panel shows it. Every binding of the built-in layouts does. `Layout.getParameterBindings()` documents the fields of a binding.

- A control that is bound to a state entry with the 0.12 fields `inputMin` and `inputMax` takes them as the limits of its value, and `min` and `max` of that entry as the range of its slider, as 0.12 did. A layout parameter that may be zero and has a logarithmic slider ("Temp. target") can be zero again.

- `HeliosWorkspace.defaultArrangement` that is set in the task the workspace enters the page in is applied as if it had been given before.

- New panel "Mapping & style" (`HeliosMappingView`, registered as `mapping`; the id `style` opens it too), with its first two tabs. **Labels**: which nodes have a label (Off, Auto, Selected only), the text of a label (Auto, the node id, or an attribute of the nodes), its scale, and the folds "Typography & placement" and "Visibility budget". With the labels off the settings below are hidden and kept; they are made the first time they are shown. **Legends**: a switch that shows the legends, one per kind of legend, and the fold "Placement & text"; the group opens as a panel of its own. Every row is bound to its state key (`behaviors.labels.*`, `behaviors.legends.*`), so a change from code shows without anything being drawn again; the list of "Text source" is filled in place when an attribute is defined or removed. Override points: `renderLabelsTab`, `renderDisplayGroup`, `renderLabelSettings`, `renderLegendsTab`, `renderLegendsGroup`. The tabs Nodes, Edges and Density come with the mapping board.

- Views and panels follow the Helios instance of their scope by themselves. New `followReasons(helios, listener, signal?)` and `INSTANCE_REASONS`: what changed in an instance, told as the reasons a view is refreshed for (`network`, `attributes`, `topology`, `selection`, `dimension`, `editing`), with one set of listeners per instance however many views follow it. A panel passes every reason to a view class (`view.refresh(reason, detail)`) and draws a render function again for another network only; a view that stands on its own in a `<helios-scope>` follows the instance itself. Before, only `network:replaced` reached a view.

- `new Helios(network, { ui: { preset: 'studio' } })` creates the workspace interface of `helios-web/ui` (`'studio'`, `'viewer'`, `'panels'`, `'none'` or a registered preset), with the other options of its constructor (`panels`, `theme`, `layout`, `toolbar`, ...). `helios.ui` is then that interface, ready when `helios.ready` resolves, and destroyed with the instance. It shows the theme of the instance; the key `ui.theme` stays at its default unless a theme is chosen. A `ui` option without `preset` (`ui: true`, `ui: { panels: [...] }`) creates the 0.12 interface, as before. The engine loads the interface with `import()`. Both builds stay one file per format (`dist/helios-web.es.js`, `dist/helios-web.umd.cjs`), with the interface inside, so that pages and tools that copy the one file keep working; the interface becomes a chunk of its own when the two entries share their chunks. `HeliosUI.setTheme(name, { source: 'default' })` shows a theme without keeping it as a choice. `npm run size:ui` builds the engine with the interface split off, to report what a page without it would load (`engine`) and what the interface adds (`engineOnDemand`).

- Two state keys for what the interface binds. `editing.enabled` is `helios.editing()`: a write of the key turns editing on or off, and `editing:changed` moves the key. `behaviors.appearance.interactionRenderOrder` is `helios.interactionRenderOrder()`, both ways. The option of the instance (`editing`, `interactionRenderOrder`) is the default of its key.
- State keys for hover and for the styles of selected, highlighted and hovered elements. `behaviors.hover.nodeHover`, `edgeHover`, `hoverLabel`, `hoverLabelSource`, `hoverConnectedEdges`, `highlightConnectedEdges`, `hoverAffectsOtherElements`, `hoverStyleFromHighlight`, and `otherHighlightNodeStyle`, `otherHighlightEdgeStyle`, `otherHighlightNodeTone`, `otherHighlightEdgeTone` are the settings of the hover behavior. `behaviors.selection.selectedNodeStyle` and `selectedEdgeStyle`, `behaviors.hover.highlightedNodeStyle`, `highlightedEdgeStyle`, `nodeStyle` and `edgeStyle` are the six interaction styles; they are saved with the workspace from now on. A style whose colour follows the background is written with `autoContrast` and without colours, so it still follows the background after it is stored. `nodeStateStyle`, `edgeStateStyle`, `nodeHoverStyle` and `edgeHoverStyle` send `ui:binding-change` when they set a style.

- State keys for the density layer, the click action of a legend and the figure options. `density.<option>` for every option of `helios.density()` (`enabled`, `property`, `bandwidth`, `weightScale`, `colormap`, `divergingColormap`, `logRatioColormap`, `compareProperty`, `comparisonMode`, `normalizeVs`, `logRatioRange`, `epsilon`, `logRatioZScore`, `logRatioSupportCorrection`, `maskThreshold`, `interactionFilter`, `qualityScale`, `scaleWithZoom`, `topographic`): a density configuration is saved with the workspace from now on, and `density()` sends `ui:binding-change` with the options it changed. `behaviors.legends.legendClickAction` (`highlight` or `select`). `behaviors.exporter.<option>` for the figure options of the exporter (`baseName`, `format`, `svgMode`, `preset`, `width`, `height`, `supersampling`, `includeLabels`, `includeLegends`, `includeInterface`, `legendScale`, `transparentBackground`, `alphaMode`, and `showFrame`, which is not saved); the exporter's `change` event of an update names the options it changed (`stateKeys`).

- `registerColormap(key, colors, { replace, isScheme })`: a project adds a colormap under its own name. Mapper configurations, `helios.density()` and the palette pickers can name it; it is listed in the new `colormaps.custom`. The call returns a function that removes it.

- `shallowCloneChannelConfig` lives in `src/behaviors/channelConfig.js`; the behaviors no longer import from the interface. `src/ui/utils/channelConfig.js` re-exports it until 1.0.

- Data components of `helios-web/ui`. `HeliosDataTable` (`<helios-data-table>`): a table with virtual rows, a search field and selection, over the nodes or edges of an instance (`scope`) or over any `source` of the host; a million rows scroll with fewer than thirty rows in the page and reads bounded by the rows in view. `NetworkTableSource`, `TableWindow`, the attribute helpers (`listAttributes`, `describeAttribute`, `attributeTypeLabel`, `isMappable`, `fieldColor`, `markField`) and the cell text (`cellReader`, `floatText`, `objectText`). `HeliosAttributePicker` (a select of the attributes of a scope that follows the network), `HeliosAttributeList` (the attributes with their type, dimensions and a sample of values) and `HeliosInspectorGrid` (the attributes of the selected elements, with editing).

- Charts of `helios-web/ui`: `HeliosHistogram`, `HeliosProfileChart`, `HeliosCommunityChart`, `HeliosStatList`, `simpleTable`, with `distribution`, `summarizeDimension`, `summarizeCommunities`, `formatChartNumber`, `formatTick` and the three functions analysis methods of the Studio prototype call (`renderDistribution`, `renderDimension`, `renderCommunities`).

- The channel model of the mapping editors (`listChannels`, `listSources`, `channelMethods`, `draftFromConfig`, `configFromDraft`, `applyDraft`, `connectDraft`, `disconnectDraft`): one description of every mapping channel, source and method, with a draft that is written to the engine and read back without loss.

- Files and the host. `helios.networkFileFormats()`, `helios.networkFileFormat(name)` and `helios.networkFile()` tell which network files the engine reads and which file the shown network came from. `helios.setHostHooks({ confirmNetworkLoad, confirmUnsyncedSession })` lets a host answer the questions the engine asks before it replaces a network; it returns the function that takes the hooks away. In `helios-web/ui`, `FileService` opens and saves files for an interface (`ui.files`, the context `files`), and `new HeliosUI({ files: { open, save } })` or `<helios-scope files=…>` lets a host take over both.

- Commands "Open network" (`network.open`, `Mod+O`) and "Save network" (`network.save`), both shown in the navigation rail while the scope may use files.

- New panels of the workspace interface: "Network data" (`HeliosDataView`, `data`), "Inspect & select" (`HeliosInspectView`, `inspect`, with the Inspector, Selection, Filters and Interaction tabs), "Analyze" (`HeliosAnalyzeView`, `analyze`) and "Export" (`HeliosExportView`, `export`, with Figure, Network and Workspace tabs). "Mapping & style" (`HeliosMappingView`) now has its five tabs: Nodes, Edges, Labels, Density and Legends. `ui.inspectField(scope, name)` shows an attribute in Network data.

- New components of `helios-web/ui`: `HeliosRuleBuilder` (`<helios-rule-builder>`), `HeliosMappingBoard` (`<helios-mapping-board>`), `HeliosChannelEditor` (`<helios-channel-editor>`) and `HeliosAssignmentTable` (`<helios-assignment-table>`).

- Registry collections a host can add to: `registry.analysis` (analysis methods, with `book` and `cancel`), `registry.channelMethods` (ways of mapping an attribute to a channel) and `registry.generators` (models of the "Generate network" dialog). `registerBuiltins()` registers the built-in entries of each.

- A palette entry has `values(count)`: its colours as `[r, g, b, a]` in 0 to 1, the form the engine's mappers read. `paletteColorToValue(color)` converts one CSS colour.

- A panel specification and a view class take `tabRequires`: tab id to the capabilities that tab needs. A panel does not list a tab its scope cannot use, and follows the capabilities. `usablePanelTabs(spec, capabilities)` gives the list. New capability `documents`: the scope has a document model.

- The document model of `helios-web/ui`: `DocumentController` (open, save, switch, rename, duplicate, remove, revert, export and import documents, with the save states `saved`, `dirty`, `draft`, `saving` and `error`), the `DocumentCatalog` interface, `MemoryCatalog` and `SessionCatalog` (the sessions of `helios.storage` as documents). `new HeliosUI({ documents })` takes `true`, a catalogue or `{ catalog, drafts, confirmLeave }`; the interface then has `ui.documents`, the save state in the rail, and the commands `workspace.save` (`Mod+S`), `workspace.open` and `workspace.new`. `ui.ready` settles when the document to show is open.

- Dialogs "Generate network", "Import tables" and "New workspace" (`network.generate`, `network.import-tables`, `workspace.new`; `openGenerateDialog`, `openImportTablesDialog`, `openNewWorkspaceDialog`). The table parser (`parseTable`, `readTable`) and `tableNetwork` are exported.

- 0.12 compatibility of the interface: the new `HeliosUI` keeps the 0.12 API working with one notice per name: the panel factories (`createDemoPanel` to `createDebugPanel`, `createTabbedPanel`), `ui.panelManager`, `registerStateControl`, `writeStateControl`, `createStateIndicator`, `bindHeliosAccessor`, `bindBehaviorAccessor`, and the options `labelColumn`, `persistenceIndicators` (now `marks`) and `interface`. `serializeState()` and `restoreState()` read and write both the new and the 0.12 state shapes, and `getViewportWidth()` and `applyInterfaceBehaviorState()` connect the engine's interface behavior. `HeliosUI.deprecations` (`'warn'`, `'silent'`, `'throw'`) is page-wide and validated.

- The panel names and panel ids of 0.12 (`demo`, `mappers`, `filter`, `metrics`, `selection`, `inspector`, `debug`, `helios-ui-*`) and the names of the mockup open the panels, sections and tabs they became, in `ui.open`, `ui.arrange` and the option `panels`; saved 0.12 states and sessions restore their panels instead of leaving them pending. `createDefaultUIState()` returns `{ theme, arrangement, interface }` and still reads `{ theme, panels, dockOrder, interface }`.

- New built-in arrangement `classic` (the standard set of 0.12 in the two side docks), new capability `debug` (the Workspace view shows Diagnostics on a page without documents, and `ui.open('workspace', { tab: 'debug' })` opens it), and new view properties `HeliosInspectView.editable`, `HeliosMappingView.defaultNodeChannel` and `defaultEdgeChannel`, settable on the view or through `params` of `ui.open`.

- Accessibility: a popover without a heading is named by its anchor; the search field of the mapping board keeps its boundary in forced colours. Two new browser specs walk every state of the gallery and every tab of every view for names, ARIA references, the Tab order, forced colours, reduced motion and 200 % zoom.

- 0.12 compatibility of the interface: the standalone controls (`createToggleControl`, `createSegmentedToggleControl`, `createSelectControl`, `createSliderRow`, `SuggestedSliderControls`, `TwoHandleRange`, `createAlignedRowEl`, `createDirtyIndicator`, `createTooltipManager`, `ColormapPickerControl`, `createLightDirectionControl`, `createCategoryAssignments`, `createRangeAssignments`, `createAttributeRuleEditor`), `TabbedPanel`, `PanelStack`, `createPanelSchemaIndicator`, `defineHeliosWebComponents` and `ensureDefaultStyles` exist as deprecated adapters over the new components in `src/ui/compat/`; each logs one deprecation notice naming its replacement (`HeliosUI.deprecations` = `'warn'` | `'silent'` | `'throw'`). `LogSliderControls` keeps its native inputs. They are removed in 1.0.

- `createFpsThrottle` lives in `src/ui/core/timing.js` (same signature), with `createTrailingThrottle`; the pure helpers of the 0.12 panels and of `src/ui/utils/` moved to `src/ui/core/` and `src/ui/views/viewHelpers.js`, and the old import paths re-export them. The 0.12 mappers panel now lists a category with an empty label as "None", as the new assignment editors do.

- 0.12 compatibility of the interface: the class names hosts style and read are kept on the new components: `.helios-ui` with `data-theme` on the workspace and every `helios-scope`; `.helios-ui-panel` with `data-panel-id`, and `__header`, `__title`, `__actions`, `__body`, on panels; `.helios-ui-row`, `.helios-ui-label`, `.helios-ui-label__title` on setting rows; `.helios-ui-button`, `-select`, `-number`, `-text` on controls. A standalone `helios-panel` inside `div.helios-ui[data-theme]` takes that theme, and the deprecated `panel.bodyEl` works before the panel is attached. New workspace properties `marks` (no setting marks) and `labelColumn` (`--helios-ui-label-col`) back the deprecated options `persistenceIndicators` and `labelColumn`. `--helios-ui-range2-thumb` is honoured by the interval. New exports `DEPRECATED_TOKENS` and `deprecatedTokensSet()`. All of these are deprecated and removed in 1.0.

- The app page offers two sample networks in the studio's list of workspaces (Karate club and Les Misérables); each opens as a workspace of its own.

- `registerPanel(spec)` is exported from `helios-web/ui`: it registers a panel in the default registry, which every workspace inherits (the first example of the extension guide).

- A direction shown by a row of a registered key (the light direction and the orbit axis of the Scene view) keeps its choice between XYZ and Az·El under `<key>.representation`, so it is saved with the workspace.

- Fixed: a legend could lie under a panel that was moved from the top row to the bottom row; the insets are measured again when a row dock changes size.

- Mapping & style: `showDistributions` (view property and `ui.open('mapping', { params: { showDistributions } })`) and `HeliosChannelEditor.distributions` hide the histogram behind the domain of a scale and skip reading it; the deprecated `createMappersPanel({ showDistributions: false })` has its 0.12 effect.

- The storage has a switch for its automatic session writes: `helios.storage.setSessionAutosave(on)`, `helios.storage.sessionAutosave`, and the state key `session.autosave`. Off, changes are tracked but nothing is written until an explicit save or sync; on again, what is pending is written.

- Mapping & style: the palette picker and the channel editor recognise the engine's colormap nicknames, so a mapping set to `colormap: 'viridis'` shows and selects the Viridis palette. New helpers `paletteKey` and `paletteKeyIn` in `helios-web/ui`; the engine's `colormaps` object carries its name resolution as the non-enumerable `colormaps.keyOf`.

- Mapping & style: after `replaceNetwork`, a scale domain that was fitted to the data is refitted to the new network and written to the engine while the channel is open in the view; a domain typed by hand is kept.

- Mapping & style: the assignment table draws only the category rows in view and has a "Find a category" search from 21 categories; edits survive scrolling and searching. A range bound typed past its neighbour is marked invalid and is not applied; it returns to the last valid bound when the field loses focus. "Add range break" gives the new interval the next decoration and keeps the value of the last interval.

- Mapping & style: density "Background: Match" puts back the previous background when switched to Manual or when the density is turned off.

- Storage: the first `restoreActiveSession()` of a `BrowserStorageManager` no longer loads a session that was restored, or saved explicitly, before it. An interface that keeps sessions as its documents opens the session of the visit while the instance starts; the instance then loaded the same session a second time, which replaced the network under the open workspace and made it read "Unsaved changes" right after start. Without such an earlier restore or explicit save the call restores as in 0.12, and so does any later call.

- `helios.setHostHooks({ openNetworkFile })`: a host that opens network files itself is handed a file dropped on the canvas, and the instance asks nothing and loads nothing. The workspace interface uses it when it keeps saved workspaces: a dropped network opens as a new workspace and the one that was shown is kept.

- Workspaces: "Keep a local recovery draft" also turns the engine's own autosave off and on for workspaces kept as engine sessions, so with drafts off nothing is written until "Save workspace". A network opened as a new workspace starts from the default mappings; state the file carries is applied on top.

- Without saved workspaces (`documents: false`), the Workspace view shows the session's "Auto sync network persistence" switch, its sync status and "Sync now", and the interface asks "Open Network" before an opened or dropped network replaces a session with unsynced work, as the 0.12 Data panel did.

- The interface entry `helios-web/ui` is typed: `npm run types:generate` also writes `src/ui/index.d.ts` from the JSDoc under `src/ui`. Element classes list their reactive properties, typed from their `static properties` tables, and every tag of the library is in `HTMLElementTagNameMap`. `exports["./ui"]` names the file under `types`, and `npm run types:check` checks both declaration files and a typed consumer of each entry.

- `InterfaceBehavior.setViewportSize(width, height, { mode })` and `viewportHeight()`: an interface that decides its layout from its own container reports its size with the mode it shows, and `helios.behavior.interface.mode()`, the `viewport` change and the stored viewport class then agree with it. The workspace interface reports `fullscreen` for its phone layout, `compact` for a narrow desktop and `desktop` otherwise, so a low and wide container (900 by 480) is `fullscreen` where the width breakpoints said `compact`. With `interface: { compactBreakpoint, fullscreenBreakpoint }` the behavior decides from the width and sets the layout, as before. `setViewportWidth` is unchanged.

- Inspect & select: "Recall" is bound to `behaviors.selection.savedSelectionAttribute` (choosing a saved name restores it). A style of the Interaction tab that takes its colours from the background shows the colours the engine draws with. The 0.12 tokens `--helios-inspector-pressed-bg` and `-fg` colour the pressed option of the Inspector's Nodes/Edges switch (deprecated, removed in 1.0).

- Tests: the 0.12 browser tests `basic-selection-panel`, `inspector`, `controls-filter` and `docs-basic-metrics-panel` drive the workspace interface; the cases the Inspect and Analyze views do not cover are marked `fixme` with their reasons.

- Tests: the 0.12 browser tests of the appearance, mapping, label, legend, figure export and network file panels drive the workspace interface (`interface=studio`); the open checks of the specifications have tests in `tests/ui-checks-*.spec.js`.

- Export view: "Download network" writes the full file for bxnet, zxnet and xnet (the network with the state of the view and the current positions, through `helios.storage.saveNetworkSnapshot`), and writes the positions of a running layout to the network before a gml or gt file. A warning mark beside the format select says that gml and gt may leave things out. `helios.networkFileFormats()` entries have `complete`.

- Export view: the figure preview and the SVG warning follow changes of the graph (camera, layout, effects), as the 0.12 Figure tab did; previews pause while the graph is pressed. The SVG warning mark can be focused. Export and previews go through the exporter behavior.

- Scene view: Blending lists the eight modes of `EdgeTransparencyMode` and Supersampling "2×" applies. The engine entry `behaviors.appearance.edgeTransparencyMode` lists all modes; `behaviors.appearance.supersampling` lists `off`, `auto`, `2x`; `helios.supersampling('on')` is the 2x preset, as documented.

- Settings rows: `HeliosSettingRow.markFor` (attribute `mark-for`; `mark` in `SettingsBuilder.row`) gives the row's mark a settings key when the control is not bound to it. The Dimension row of the Scene view uses it: its mark follows `scene.dimension`.

- Fixed: `helios.destroy()` never returned when the Layout panel of the workspace interface was open. The engine detached its behaviors while the interface still listened, and the view attached the layout behavior again each time. The interface is now destroyed before the behaviors, and a destroyed instance no longer creates a behavior on demand (`helios.getBehavior(name)` and `helios.behavior.<name>` give `null` for one that is not attached).

- The engine's `ui` option on the workspace interface: `ui.panelOptions` (deprecated) is handed to the 0.12 factory of each listed panel that has options; `Helios({ ui: { preset: 'panels' } })` shows the `classic` arrangement unless one is named; the engine option `debug` sets the capability `debug`. A deprecated factory given `dock` moves a panel that is already open to that dock.

- A network added, imported or opened as a new workspace can no longer reach the workspace shown before: the session catalogue is told the new workspace's id before the engine takes the content (`catalog.begin(id, { name })`, optional for custom catalogues), so an autosave of the engine in between belongs to the new one. A new workspace that fails to load leaves no session behind.

- The drop overlay of `networkFileDrop` no longer depends on the 0.12 interface style sheet: it looks the same with `ui: false`.

- The first workspace of an interface the engine builds (`ui: { preset: 'studio' }` with `session`) is the session the engine began, under its id; it used to be a second session beside it. The offer to resume earlier work now stands until the person edits: what the page writes at its start no longer dismisses it. `DocumentController` sends `helios-document-edit` for every edit.

- Sessions keep an explicit save apart from the autosaved draft. `helios.storage.saveSession({ explicit: true })` writes the explicit save and discards the draft; from then on the autosave (and any save without `explicit`) writes the draft, which stores no second copy of network bytes or positions that did not change, and whose failure never touches the explicit save. `restoreSession(id, { slot: 'saved' | 'draft' })` and `getSession(id, { slot })` choose; without `slot` the newest state is restored as before. `discardSessionDraft(id)` drops a draft. Session summaries add `savedAt`, `draftAt`, `draftNetworkSource`, `empty`, `draftEmpty` and `draftBytes`. `saveSession({ empty: true })` records a session with no network, which later autosaves keep empty. A scheduled autosave belongs to the session that was current when the change happened and is dropped when another session becomes current. `deleteSession` emits `change` (`session-delete`). Sessions stored by 0.12 read as an explicit save with no draft, and nothing changes without the new options. `SessionCatalog` now keeps drafts (`capabilities.drafts: true`) and stores empty documents.

- The `studio` interface of an instance that keeps a session (the option `session`) has the document model without being asked: the list of workspaces at the top of the rail, the save state and "Save workspace". `documents: false` turns it off. When the visit began a session of its own and earlier work was left unfinished, a notice that stays offers "Resume" (or "Choose…" with several); the first edit dismisses it.

- `ArrangementModel.allows`: a panel the workspace does not allow (`panels: false`, or a list) waits in a saved arrangement instead of being shown. The `viewer` preset no longer shows the panels of an arrangement saved by a studio.

- The guide of the interface library: `docs/ui/README.md` and its pages (workspace, panels and views, settings and state, components, themes, extending, documents, migrating from 0.12). `NOT_SHOWN_KEYS` lists the state keys no built-in view shows, with the reason.

- The Workspace panel (`workspace`, "Overview" in the rail): the names of the workspace and of the network, its measures, the Import tab (open a network or a workspace file, import tables, generate, new workspace; a file can be dropped on it) and the History tab (the saved revisions and the diagnostics of the storage). `ui.open('debug')` opens its History tab.

- A workspace without a network shows "Add a network" with "Open network…", "Import tables…" and "Generate…". The workspace element has `data-empty` and the property `empty`, and dispatches `helios-empty-change`; the capability `network` is false, so the panels that need a network are disabled.

- `<helios-document-list>`, `<helios-document-switch>` (at the top of the rail while there are documents) and `openManageDialog()`: the list of workspaces, with rename, duplicate, download and delete. `new HeliosUI({ examples })` lists sample networks until each is opened.

- A view is told when its document changes: `refresh('document', { reason, id })`.

- `<helios-number-field>` has `optional` and `placeholder`: an optional field may be empty and then holds `null`. A field bound to a key of type `number` whose default is `null` (the width and height of a custom figure) is optional by itself.

- The state keys `density.weightScale` and `density.logRatioRange` have the step 0.1, and `density.qualityScale` lists its resolutions as options. A call of `helios.density(...)` from code no longer logs "[HeliosState] Ignoring broad explicit binding notification".

- `new HeliosUI({ tools: { edit, select, view, links } })`: which tool groups the canvas toolbar shows. `false` leaves a group out; `links: false` leaves out the corner button with its menu. `rowTools`, `columnTools` and `corner` of the `toolbar` option come first.

- The app (`docs/app/main.js`) takes `?interface=studio`: it boots with the workspace interface in place of the standard panels. `viewer`, `panels` and `none` name the other presets. Without the parameter the app is unchanged.

- `ui.mount(id, container, options)` takes the options of a panel in the host's own layout: `section` (one section of a panel as a panel of its own: `ui.mount('mapping', sidebar, { section: 'legends' })`), `collapsible` (default `true`), `collapsed` (for a panel that has no state yet; a panel that was shown before is as it was left), `heading`, `header` (`false` mounts the body alone; `'tabs'` leaves the tabs), `width` (default `'100%'`: the host's layout decides) and `material` (default `'solid'`). Mounting a panel again changes its look in place. A panel that goes back to a dock or a window has its own header, material and width again. `ui.mount` throws for a panel whose capability is missing, and the message names the capability: `the panel "layout" cannot be mounted: it requires "network", which is not available.` New `ui.scope(target)` (and `workspace.scope(target)`, `workspace.unscope(target?)`): wraps the content of an element of the host's in a `<helios-scope>` bound to the interface, so that a `<helios-setting key="...">`, a control with a `key` or a `<helios-panel view="scene">` the host wrote reads and writes the state of the instance. `ui.destroy()` puts the content back.

- Every control takes `controls`: the id of an element it shows, hides or fills, written as `aria-controls`. An option of a segmented control takes `ariaLabel`, a name that says more than its label. `<helios-color-field hide-alpha>` shows no opacity field for a value that has one, for a host that edits the opacity in a row of its own; the Scene panel's "Background" does.

- The state entries of the label and legend settings say what the engine applies: `min` and `max` are its limits (`behaviors.labels.maxVisible` to 2048, `minScreenRadiusPx` and `outlineWidth` without an upper limit, `behaviors.legends.scale` 0.6 to 3, `continuousHeight` 72 to 320, `maxChars` to 512), and `sliderMin` and `sliderMax` the range of a slider. The 0.12 panels give their own ranges and are unchanged, except that a legend scale or bar height typed below what the legends accept is now limited by the field instead of springing back.

- New `helios.cameraBasis()`: the unit right, up and forward vectors of the camera in world space, as new arrays.

- `HeliosDisclosure.isOpen` says whether the content is shown now. A disclosure no longer closes again when it updates in the moment after it was pressed.

- New `<helios-navigation-rail>` (`HeliosNavigationRail`): the launcher of panels at the start edge of a workspace, 68 pixels wide or 173 with names, and a strip along the bottom on a phone. It lists the panels of the registry in their groups, marks the panel in focus and the other open ones, and shows the Arrange button and the save state at its foot. Turn it on with the `rail` option of `HeliosUI` (`true`, or `{ brand, panelFilter, actions, showStatus, label }`); `ui.navigationRail` is the element. Whether it shows names is the setting `ui.rail.expanded`, which the command `rail.toggle` flips. A host that shows panels in its own layout listens for `helios-rail-select` and cancels it.

- New `<helios-status-bar>` (`HeliosStatusBar`): the counts of the network, the size of the selection and the save state, kept current and announced politely, at most four times per second. `content` chooses and orders the items, and takes items of your own. The save button reads the document model a scope provides as `documents` (`HeliosScope.documents`).

- A tooltip that the pointer brought now leaves when the pointer moves off its element, even when the browser reports no `pointerout`. It used to stay behind after the text under the pointer had been replaced.

- `helios.editingTool()` reads the graph tool and `helios.editingTool('add-node')` chooses it: `pointer`, `add-node`, `add-edge` or `move-nodes`. `helios.editingToolRemoves()` says whether Shift has turned an add tool into a remove tool. The new `editing:tool` event reports each change with `{ tool, removes }`. A toolbar of your own can now offer the same tools as the built-in one, and both show the same chosen tool.

- `helios.zoomBy(factor)` zooms about the centre of the viewport within the camera limits, in 2D and 3D. It returns `false` when the view is already at a limit.

- State entries describe their control. Numeric appearance, camera and filter settings carry `min`, `step` and a slider range (`sliderMin`, `sliderMax`); the light direction and the orbit axis name the `direction` control; the shading colours name `color`; enumerated settings list their `options`. See "Persistence" for the fields.

- `helios.background()` returns the starting colour before the renderer exists, so resetting `behaviors.appearance.background` no longer throws.

- `behaviors.appearance.nodeOutlineWidthScale` and `edgeOpacityScale` default to the renderer's values (0 and 0.5) before the renderer exists. Resetting either one used to write 1.

- Setting the light direction or one of its components through `helios.states` updates the other entries of that vector. The same holds for `background` and `clearColor`.

- The + and − buttons keep the current graph center fixed when zooming a panned 2D view.

- Graph cursors now follow picking, navigation, selection, and editing gestures. Set `interactionCursors` to customize the feedback or turn it off.

- Hovering or selecting nodes keeps the running GPU force layout on the same trajectory. Draw-order changes no longer rebuild its topology.

- Zoom with any editing or selection tool active. Drag empty space with an editing tool to pan in 2D or rotate in 3D.

- Draw an edge by dragging from its source node to its target. A solid ring marks the source, and the preview line snaps to the dashed ring around the current drop target.

- Use **Move nodes** beside **Pointer** to drag a node or a selection in 2D and 3D, including with editing off. Hold Alt (Option on Mac) to see a pushpin beside the pointer, then release to pin the nodes in the running layout.

- Inspect shared and mixed attribute values across selected nodes and apply a field or vector component to the selection.

- Inspect node and edge attributes. Enable editing to add nodes and edges or delete a mixed selection.
- Keep Add node or Add edge active for repeated edits in the new L-shaped toolbar. Hold Shift to remove an individual node or edge. Delete selection appears when editing a nonempty selection.
- Select visible nodes using rectangle and lasso tools in the top row. The active tool has a muted blue fill and a thin outline. Click or tap to clear selected nodes, or Shift-click to keep them.

## 0.12.1

- Set density intensity with `weight` in either `helios.density({ ... })` or the constructor’s `density` options.

- Density and color legends stay at their chosen edge when there is room below the quick controls.

- D3 colormaps accept short names such as `viridis`, `rdbu`, and `tableau10`.

## 0.12.0

- Layout workers resolve relative to the installed library when building a Vite application.

- The Mappers panel keeps the four target icons and the channel selector on one row. Hover or focus an icon for its name.

- Label outlines can switch between black and white to contrast with each label’s text color.

- Text and outlines can inherit the node fill, including its opacity, with the Node color source in Mappers → Labels.

- Map label size, weight, italic style, fill and outline from node attributes in Mappers → Labels or through `helios.labelMapper`.

- The figure preview waits for interaction to finish and refreshes at most every five seconds during an unattended layout.

- Editable 3D SVG sorts complete nodes and edges from back to front. Each edge retains its original editable geometry.

- SVG export defaults to editable geometry for small 2D networks and a rendered graph with vector overlays for larger or 3D views. Choose either mode in Data → Figure or with `svgMode`.

- Moving layouts now sample graph-wide camera bounds at the configured auto-fit interval.

- Picking and depth tracking respect discarded states, including directional selection and virtual hover. WebGPU picking uses sparse GPU storage. The app reports initialization errors and uses WebGL2 when no WebGPU adapter is available.

- Edge color, width, opacity and endpoint size now read inherited node values directly on the GPU. Adding or removing edges with the default color mapper no longer refreshes a WASM copy of every endpoint color.

- Draw and pick self-loops with `helios.edgeSelfLoops(true)`. Repeated loops share the existing endpoint binding and fan out around their node.

- Choose outgoing, incoming, or both directions when styling edges connected to selected nodes.

- Add clockwise directed curves in 2D and 3D with matching picking and target arrowheads. Select **Clockwise (directed)** or use `helios.edgeRouting('clockwise')`.

- Routed views share an incremental WASM endpoint-pair index. Topology edits schedule a redraw even in an idle view. WebGPU and WebGL2 upload changed endpoint and lane pages after sparse edits.

- Separate parallel and reciprocal edges with straight offsets or GPU-drawn curves. Set **Appearance → Edges → Parallel edges** or call `helios.edgeRouting('offset')`. Routing is off by default.

- Keep the first node as the double-click target when a layout moves it between clicks. Camera follow updates use the current target position and finish within the follow interval.

- Dashed edges and dashed arrows scale their dash length and gap with the visible stroke width when zooming in.

- Store attribute-mapped node shapes in the low byte of a 32-bit render style word. WebGPU node draws read one optional storage buffer. WebGL2 reads the same words from an integer texture.

- Map node shapes to categories or numeric ranges in **Mappers → Nodes → Shape**. Stars use 85% of their previous width and height. The other shapes use the area of the reference circle. Edge trimming uses the reference circle radius.

- Edit categorical edge decorations in a scrollable assignment table. Use ranges to assign decorations to numeric attributes.

- Map edge decoration to a relationship category or numeric style code in **Mappers → Edges → Decoration**. The mapper reuses the edge state bits for dashed shafts and arrowheads.

- Export named string constants for API choices, including arrowheads, node shapes, layouts and label modes. Generate and check the TypeScript entry from the public API during development.

- The standalone app opens a browser session by default. Embedded Helios views opt in to sessions. Only an active session with unsaved changes can ask for confirmation when leaving the page.

- Draw solid or dashed straight edges with optional target arrows. Set a global triangle, diamond, or bar head and adjust its scale separately from shaft width. The opt-in state-bit palette mixes all four styles in the same graph and reuses its edge-state resource. Request Safari’s vertex-specific WebGPU limit when the adapter supports ten storage bindings.

- Set node shape in **Mappers → Nodes → Shape**. Choose one contour or assign shapes to the categories of a node attribute.

- Hover follows nodes and edges moving under a stationary pointer. After a mouse drag or trackpad zoom, hover resumes at the resting pointer.

## 0.11.1

- Fresh views show regular labels for selected nodes. Hover labels work independently, and an explicit `auto` setting still labels nearby nodes.
- Selected nodes now grow by 20%, highlighted nodes by 10% and hovered nodes by 5%. Custom styles continue to take precedence.

## 0.11.0

- Mac trackpad pinch zoom works in 2D and 3D. Hover picks stay responsive during continuous pointer motion. Default selection colors adapt to the canvas background.
- GPU force layouts use packed adjacency from Helios Network 0.11.0. Weighted linear layouts fit devices with ten WebGPU storage bindings.
- Large graphs retain and update visible labels during camera motion. The renderer reuses density accumulation, picking resources, and WebGL attribute textures across frames.

### Support Mac trackpad pinch zoom alongside wheel zoom (2026-12-04)

- Zoom the graph with a two-finger scroll or pinch in Safari and Chrome. Trackpad pinch uses the gesture magnification in 2D and 3D, with the same camera limits as wheel zoom.

### Keep hover responsive during fast pointer motion (2026-12-04)

- Deliver completed node and edge picks while the pointer moves and sample the latest position on the next read. This fixes skipped highlights on Safari when the next pointer event arrives before WebGPU delivers the previous pixel.

### Adapt selection colors to the canvas background (2026-12-03)

- Shade selected nodes and edges on light canvases and tint them on dark canvases. Highlight and hover use subtler shades of the mapped color. Explicit state colors persist across background changes.

### WebGPU label candidate refresh (2026-12-03)

- Reset the candidate slots and output count in the GPU command stream. Tie scores retain the lowest node ID, including node zero. Write each 720-byte uniform block directly into reusable mapped staging and copy it in the same command buffer. Decode compact candidates from the mapped output before unmapping.

### Improve WebGPU picking frame pacing and device teardown (2026-12-03)

- Submit tracking uniform uploads together with their pick draws during camera motion. Preserve the full-resolution picking pipeline and persistent target bindings.
- Pack active flags, neighbor starts, and counts into one WebGPU binding so weighted linear layouts run on ten-slot devices.
- Unconfigure the WebGPU canvas and release its owned GPU device when destroying the renderer.

### Prepare GPU force adjacency in WASM (2026-12-03)

- Upload packed adjacency directly from compatible Helios Network builds for full and filtered layouts. Refresh force inputs when membership, order, or a relevant attribute changes.
- Apply cosmetic render-order changes at the next force step. Paused position publications stay stable during hover and selection promotion.
- Upload WebGL2 topology textures by row and store UMAP node mass and neighbor weights in single-channel textures.

### Reduce WebGPU layout sweep cost (2026-12-03)

- Recenter large active sets with GPU centroid and torque reductions at the end of a full or chunked sweep. Reuse bounded GPU scratch and skip torque passes when rotation damping is disabled.
- Swap the simulation position and velocity buffers after a complete sweep and preserve the buffer used for rendering, interpolation, picking, and sparse reads. Intermediate chunked updates keep publishing each processed range.
- Upload Float32 weights and node strength from their source views. WebGPU sanitizes the scalar buffer when it uploads topology, and WebGL2 uses a single-channel texture for weighted scalars.

### Experiment with GPU index/depth label candidates (2026-11-03)

- Freeze accepted implementation/evidence in `e2870f9`, tagged `label-index-depth-baseline-2026-11-03`; develop on `codex/label-index-depth-experiment`.
- Add an explicitly instantiated GPU raster/reduction backend: low-resolution integer ID and spherical-depth images, GPU spatial reduction and priority scans, then the existing compact asynchronous candidate readback. Keep normal label selection enabled by default; add no graph-sized CPU image scan or manual buffer update.
- Add real GPU fixtures for visibility, state discard, selected/highlighted admission, 2D order, interpolation and resize; add complete-module comparison tooling for the same naturally cooled graph. Add a shared-picking GPU experiment with no extra raster pass. In 54 clean native Safari 1M interaction trials, neither backend establishes smoother interaction; shared picking reduces isolated candidate-request time by 36% in its control but is not enabled. Preserve visibility/freshness limitations and the invalid counter-guard attempt in `docs/label-index-depth-experiment-results-2026-11-03.md`.

### Isolate SVG label interaction cost (2026-11-02)

- Add an interactive standalone example using the real SVG label renderer with fixed 100/120-label workloads, individual movement, identity turnover/fades, crowding, expansion and zoom/rotation. No graph instance or GPU layout is created.
- Complete 30 clean native Safari controls at 100/120 labels: combined visible motion remains near the hidden/empty callback cadence, without reproducing the large-network stutter. Preserve timings, count/geometry checks and earlier focus-interrupted attempts in `docs/safari-svg-isolation-2026-11-02.md`; investigate integration before prioritizing an SVG renderer replacement. Production source remains unchanged.

### Attribute remaining Safari label cost (2026-11-02)

- Add hierarchical synchronous CPU attribution and exact native placement capture/replay tooling on a normally cooled, stopped million-node graph. Preserve the fixed label budget and GPU graph buffers.
- Keep deferred spring/rectangle computation experimental: exact output checks pass, but the ten-trial full-scene comparison does not establish useful gains. Production source remains unchanged.
- Record visible/hidden/off controls, slower trials, validation and reproducible evidence in `docs/safari-label-attribution-2026-11-02.md`.

### Avoid redundant SVG label metadata writes (2026-11-01)

- Update each diagnostic, anchor and offset attribute only when its formatted value changes; preserve all attributes, text, styles, transforms and label policies. Add no graph-buffer upload or caller-managed update.
- Validate exact SVG output and native Safari comparisons on normally cooled 100k/1M graphs. SVG render-call CPU falls about 18–19%; whole-scene cadence differences are small and mixed across pairs, with unchanged 1M P95. This does not resolve the remaining Safari stutter.
- Keep both exact collision-audit search experiments disabled after their whole-scene comparison showed no useful gain. Preserve controls, slower cases, raw evidence and reproduction in `docs/safari-label-motion-experiments-2026-11-01.md`.

### Profile Safari labels on a fully cooled network (2026-11-01)

- Add a stopped-network profiling page that waits for the normal GPU layout cooling cycle, records its history, and verifies unchanged positions through labels-on/off, hidden-text, and component controls.
- Separate lightly instrumented zoom/rotation cadence from detailed CPU/readback diagnostics. Preserve source snapshots, individual trials, error checks, and identical final camera poses.
- Record the visibility-dependent cost on the fully laid-out million-node scene in `docs/safari-settled-label-costs-2026-11-01.md`, then distinguish it from standalone text cost using 16 controls with exactly the same 120 labels in `docs/safari-fixed-label-count-2026-11-01.md`. Layer isolation and removal of backdrop blur do not restore baseline throughput. No production renderer or adaptive policy changes in this investigation.

### Repair large-network label coverage and reduce placement stalls (2026-11-01)

- Let persistently clipped residents release occupied label slots through the existing soft replacement rules. Missing geometry remains unknown; stale samples cannot force hard exits or become current placement evidence. Preserve dwell, priority, collision checks, fades, and hover behavior.
- Consume bounded label-position readbacks directly at every automatic graph-size tier. Keep one request in flight and coalesce the next resident/canonical cohort; avoid the large-graph cache/retry round trip without CPU position uploads or graph-sized copies.
- Allow an exact stable endpoint to finish persistent local collision repair after rotation; preserve dwell, Scheduler authorization, current-position requirements and small-motion hysteresis.
- Preserve material zoom-excursion evidence until a quiet current-field adoption, so returning to the starting zoom cannot retain a narrow-view cohort indefinitely. Small zooms and rotations retain local hysteresis.
- Cache invariant slot/blocker intersections within a placement transaction and rescan appended blockers, preserving exact incumbent/slot choices. Replay captured slow Safari cases and seeded parity fixtures before whole-scene comparisons.
- Reuse the pre-commit conflict audit when membership and placement did not change, and avoid constructing unused placement targets.
- Compare native Safari before/after at 1M and 100k nodes with running/stopped layouts, wheel-handler sweeps, recovery windows, and separate native-input checks. Preserve the rejected four-frame queue experiment and measurement limits in `docs/safari-label-freshness-and-coverage-2026-11-01.md`.

### Reduce label membership work (2026-11-01)

- Replace the fixed-band replacement deadline all-pairs scan with an equivalent sorted-prefix lookup; retain legacy scoring and max-stick behavior.
- Avoid building and sorting replacement metadata before Scheduler authorization; preserve eligibility, hysteresis, and exact action/commit results.
- Preserve the existing GPU selection/tracking pipeline, label count, text, selected/highlighted priority, and update rules. Add no graph scan, position copy, upload, or application-managed buffer update.
- Add same-input CPU benchmarks, a reproducible native Safari comparison harness, and filter/color regression tests. Keep delayed-candidate reprojection, membership-state reuse, and GPU queue caps experimental: their tests exposed costs or insufficient benefit. See `docs/safari-label-optimizations-2026-11-01.md`.

### Repair labels during large running layouts (2026-10-31)

- Refresh soft retention from displayed geometry only after the existing tracking freshness window expires; preserve ordinary short-lag stability.
- Track persistent overlap and offscreen display independently of placement freshness, preserving Scheduler dwell, collision checks, crossfades, and strict hard-invalid checks.
- Reuse GPU candidate world positions to warm the bounded label tracking cache and prevent older asynchronous reads from rolling that cache backward.
- Distinguish position-source generations so switching layouts or restarting their revision counters cannot preserve an obsolete tracking cache or selection.
- Reject impossible placement groups before recursive search, reuse invariant slot/collision calculations, and avoid temporary rectangle allocations, preserving the exact feasible handoff order.
- Add deterministic regression tests, a native WebGPU million-node interaction test, and a repeatable placement benchmark. See `docs/labels-million-node-repair-2026-10-31.md` for measurements and limits.

### Reject discarded geometry in vertex shaders (2026-10-31)

- Return a clipped vertex immediately after the existing explicit discard decision for nodes and line/quad edges on WebGPU and WebGL. Preserve fragment checks, formats, bindings and APIs; add no CPU scan, buffer upload, cached geometry or caller-managed update.
- Enable only early discard. Keep the GPU geometry cache and label atomic guards disabled because their experiments did not demonstrate reliable benefits.
- Add optional idle-label capture and a same-input original/candidate shader oracle, including exact GPU label candidates, weighted rendering, density and AO. These validation tools run outside timing and are absent from production rendering.
- Record the visible-scene timing controls, two-million-node parity investigation and full browser audit in the [follow-up report](docs/early-discard-validation-2026-10-31.md). Performance gains depend on discarded geometry; the results do not establish universal speedups or behavior on other GPU families.

### Evaluate optional GPU rendering experiments (2026-10-31)

- Add isolated early-discard, GPU edge-geometry cache and label atomic-guard prototypes to the performance harness; production rendering and public API remain unchanged.
- Compare seeded workloads from 1k to 5M nodes, WebGPU/WebGL, line/quad, transparency/AO, density/labels, color/filter/position mutations and picking. Retain alternating paired runs, identical-source controls, exact source archives, invalid runs and slower cases.
- Add component label timings and exact candidate traces, optional synchronous CPU/allocation diagnostics, independent discard/color restoration and label-winner oracles, and focused browser comparisons.
- Record conditional discard gains, unresolved parity/timing limits, cache memory/binding costs and noisy label results in the [experiment report](docs/gpu-experiment-results-2026-10-31.md). Keep all three candidates experimental until their acceptance gates are met.

### Compile demanded shader variants and allow explicit prewarming (2026-10-31)

- Complete the requested steps 7–11 with sequential checkpoint comparisons; [the final report](docs/rendering-optimization-results-steps-7-11-2026-10-31.md) records the full browser audit, million-node results and remaining measurement limits.

- Select WebGL programs in the actual draw branch. Compile only the required WebGPU edge geometry, omit unused normal pipelines during weighted rendering, and request AO pipelines only for enabled contributors with geometry.
- Extend `Helios.prewarm` with explicit `edgeGeometries` for the current rendered configuration. WebGPU compiles asynchronously; WebGL compiles during the call. No speculative work runs by default, and required draws retain their full requested settings.
- Bound pending work to one coalesced, sequential job; reject invalidated jobs and compiler failures, preserve synchronous winners, and clear GPU shader caches on disposal. Keep existing storage layouts and demanded-variant retention policy.
- Test exact pixels, actual compile counts, cache reuse, rapid geometry/mode changes, async races, failures and device loss; measure first use separately from warm throughput in the [shader variant results](docs/shader-variant-optimization-results-2026-10-31.md).

### Upload sparse state ranges and share identical WebGL sources (2026-10-31)

- Record bounded logical-row metadata during existing sparse state mutations and transfer compatible ranges directly from WASM views. Keep dense mutation loops free of per-row range bookkeeping and refresh completely when version, storage, count or topology evidence is insufficient.
- Share identical node-derived edge textures by physical source/layout/version; detach independent sources safely and delete shared/owned handles once. Preserve integer formats, padding, flipped rows and pixel-store isolation.
- Require no caller dirty-range updates, graph-sized shadow arrays or additional value scans. Preserve bulk color/filter updates, selection promotion, GPU layout, picking, density, labels and advanced rendering.
- Add forced-full-refresh pixel oracles, memory-growth/range/ownership tests, sparse/dense million-node comparisons and upload counters. Preserve the rejected dense CPU regression and all timing exclusions in the [attribute upload results](docs/attribute-upload-optimization-results-2026-10-31.md).

### Specialize visible 2D node shaders (2026-10-31)

- Key node programs/pipelines by camera mode and remove unused sphere-depth calculations and world-space varyings from the 2D path. Retain 3D depth, circular coverage, outlines, shading, semantic scaling, and GPU state handling.
- Evaluate WebGL outline membership before fill lighting. Keep exact formulas and precision; add no CPU geometry, frame-wide light calculation, or approximate arithmetic.
- Compare retained pixels against the original dynamic shaders across sizes, outlines, shading, selection, zoom, and repeated 2D/3D transitions; add node-only GPU timers and shaded/integrated 2D workloads.

- Record 152 benchmark runs and the inconclusive large WebGL capacity recheck in the [2D shader results](docs/node-2d-optimization-results-2026-10-31.md).

### Make the WebGPU AO prepass depth-only (2026-10-31)

- Remove its unused full-resolution color target and color writes. Dedicated fragments retain exact circular coverage, spherical node depth, edge discard behavior, and existing GPU geometry/state inputs.
- Preserve both AO modes, quality levels, contributor selection, filtering, weighted transparency, labels/density, and export paths; add no CPU geometry, scan, or buffer-maintenance work.
- Add exact depth/final-pixel comparison against the previous color-writing path across 48 configurations, allocation/lifecycle tests, and separate benchmark-only AO pass timers.
- Record baseline comparisons, source-identical controls, 2M-node capacity coverage, and memory calculations in the [AO depth results](docs/ao-depth-optimization-results-2026-10-31.md).

### Retain WebGPU picking resources and batch pixel readbacks (2026-10-31)

- Retain tracker uniform buffers/staging arrays and cache bindings by actual device, layout, and storage identity. Preserve the existing uniform contents and GPU tracking geometry.
- Copy requested node/edge IDs and depths together before awaiting, then map once. Reuse up to four small idle staging buffers; concurrent overflow and larger image reads use transient storage without dropping requests.
- Capture decoding metadata at request time and reject results from replaced trackers. Preserve pointer/camera freshness checks and continuous-layout hover behavior. Keep click completion independent of hover coalescing.
- Add exact native-GPU picking comparisons for integer attributes, filters, resize/DPR, 2D/3D and overlapping requests, plus lifecycle and stale-hover tests. Extend the paired performance environment with scripted picking latency and allocation/upload counters.
- Record paired measurements through 2M nodes/4M edges, source-identical controls, and inherited full-suite failures in the [picking results](docs/picking-optimization-results-2026-10-31.md).

### Reuse accumulated color alpha for weighted transparency (2026-10-31)

- Remove the duplicate weighted-edge attachment on WebGPU and WebGL; keep the unclamped weight in RGBA16F alpha and sample it with accumulated RGB during resolve. Preserve blend, shading, tonemap, depth, and final-alpha formulas.
- Delete the associated allocation, attachment write, clear, binding, sampler lookup, and cleanup. Add no CPU pixel buffers, graph loops, readbacks, or per-frame data updates. Preserve the logical weight diagnostic as an explicitly marked alias of color alpha.
- Add real-GPU numeric comparisons with independent dual-target accumulation, public filter/color mutation and restoration checks, all weighted modes with line/quad geometry in 2D/3D, lifecycle tests, and resize/export integration.
- Extend the benchmark harness with optional GPU pass timers and dynamic color/filter cases; instrumentation is outside the library.
- Record exact retained-target image comparisons, paired measurements, and existing full-suite/MSAA limitations in the [weighted-alpha results](docs/weighted-transparency-alpha-results-2026-10-31.md).

### Retain WebGL graph attribute texture storage (2026-10-22)

- Reuse compatible graph attribute texture storage across data revisions and upload complete rows directly from the current source view. Padding uses bounded row scratch rather than copying the whole graph.
- Preserve texture dimensions/formats, integer channels, zero padding, flipped row order, and pixel-store state; refresh unknown revisions and replaced textures/views. Cache device limits for each context lifetime.
- Add numeric and real-WebGL upload oracles, plus CPU-backed position-update benchmarks compared with the preceding accepted density stage. GPU layout continues to supply its existing GPU resources.
- Record short and longer-window 1M timing comparisons, 2M-node/4M-edge capacity checks, label-image controls, and baseline failure audits in [the measured results](docs/webgl-texture-retention-results-2026-10-22.md). The full browser matrix remains nonzero; no universal image-parity or GPU-time claim is made.

### Reuse density accumulation for style changes (2026-10-22)

- Retain existing GPU density accumulation textures across colormap, topography, display-range, and other composite-only edits on WebGPU and WebGL. Composite passes still run with current settings.
- Invalidate by weight revision, projection values, position revision/storage, bandwidth, logical viewport, target dimensions/resources, and shader bindings. Same-buffer GPU delegate updates redraw; unknown revisions and active interpolation do not reuse splats.
- Add forced-redraw image comparisons, invalidation regressions, and fixed-camera style benchmarks for difference, log-ratio, and integrated advanced rendering. The comparison baseline is the previously accepted optimization (`51c09a6`).

### Reuse density weights across camera and position updates (2026-10-20)

- Cache normalized difference/log-ratio weights by network, active-index order/storage, property and state revisions, comparison settings, and degree topology. Unknown revisions recompute; fresh WASM views are acquired per frame without retaining old heaps.
- Use existing stable active-index buffers instead of copying them to density scratch storage each frame. Keep accumulation and compositing on the GPU; camera/layout changes still redraw splats. Degree buffers address sparse IDs using base capacity and refresh for unknown topology revisions.
- Upload weights only when their data revision or GPU storage changes, on both WebGPU and WebGL. Reuse WebGL weight texture storage for same-sized updates.
- Add numeric/cache regression tests, browser checks for mutations/filtering/order/export and running GPU layout, and benchmark counters plus separate property/focus mutation workloads.

### Reuse WebGPU postprocess bindings (2026-10-19)

- Reuse owned texture views and bind groups in weighted-edge resolve, ambient occlusion, and both density modes. Cache by actual GPU resources, layout, and device, with at most two entries per pass role to support alternating GPU layout buffers.
- Preserve uniform and weight uploads, rendering passes, shader calculations, label behavior, and quality settings. Rebuild bindings when resources change and release cache references on teardown.
- Add native WebGPU resize/mode/quality/export regression coverage and texture-view counts to the comparison harness.
- Record [measured allocation savings and validation](docs/rendering-optimization-results-2026-10-19.md), including 2M-node/4M-edge checks, image controls, and baseline test failures. Small-scene timing did not establish a CPU or frame-rate gain.

### Rendering resource identity correctness (2026-10-19)

- Track backing-buffer identity weakly in WebGPU and WebGL upload caches, so equal-sized buffer replacements and WASM memory growth refresh GPU data without retaining old heaps.
- Refresh unversioned uploads and empty-to-nonempty transitions; use partial WebGPU writes only when the backing storage and mapping remain unchanged.

### Rendering optimization plan and comparison environment (2026-10-19)

- Add a detailed implementation sequence and feature-preservation gates covering shaders, uploads, density, picking, AO, labels, and GPU geometry.
- Add `npm run perf:compare` for sequential, seeded baseline/candidate comparisons with source snapshots, hardware/configuration evidence, raw timings, screenshots, and explicit failure reporting. Include 10k smoke, 100k/1M/2M scale, and optional 5M capacity workloads. Production rendering is unchanged.

### Rendering optimization review (2026-10-19)

- Document ten optimization candidates and three geometry/label experiments with current source locations, feature-preservation constraints, and a benchmark and validation plan. No runtime behavior changes.

### Continuous legend colormap fidelity (2026-09-30)

- Sample the complete colormap for native SVG legends instead of interpolating only three diverging or six sequential colors. Preserve the exact neutral midpoint, including black-centered dark-theme ramps.
- Add a browser regression that rasterizes the actual legend gradients and checks intermediate colors against the native interpolator for Prinsenvlag, Iceburn, and NeonBurst.

### Split hover transition events (2026-09-10)

- Add `node:hover:in`, `node:hover:out`, `edge:hover:in`, and `edge:hover:out`, exposed through matching `EVENTS` constants. Preserve the existing combined hover events and their `detail.state` payloads for backward compatibility.
- Emit split exit events for ordinary pointer transitions and programmatic hover resets, with the same index, coordinates, depth, and reset reason as the combined event.

### Multiline label wrapping repair (2026-09-08)

- Enforce the per-row character limit for long words and identifiers, preserve explicit newlines, and ellipsize only when the row budget is exceeded. Keep emoji and combining sequences intact, with a fast path for short labels that already fit.
- Re-measure retained labels from their original source text when limits change, so expanding the limit restores previously shortened text. Verify actual 2D/3D WS UI controls at two characters per row and live hover updates, plus word/newline/Unicode unit cases.

### Independent label state styles (2026-09-08)

- Add inheritable `hoverStyle`, `selectedStyle` and `highlightedStyle` label overrides. The library defaults hovered and selected labels to bold and +2pt, and highlighted labels to bold at the original size. Hover, selected and highlighted styles are independent and do not stack.
- Support live customization, per-attribute removal with null, whole-style clearing, and serialized restoration. Measure the resolved size/weight for placement, include weight in text-metric cache keys, and clear obsolete per-label SVG paint when returning to the original style.

### Selected and highlighted label priority (2026-09-08)

- Prefer selected nodes over highlighted nodes over ordinary nodes, independently of state size styling, in CPU and WebGPU candidate ranking. Reuse existing node-state buffers and packed priority bands; keep projection, collision, budget and elapsed Scheduler transition rules.
- Track persistent node-state revisions and refresh resident priorities so selection/highlight changes take effect in a stationary view. Add real 2D/3D WS budget-contention tests covering promotion, demotion and nodes with both state bits.

### Selected-only label eligibility (2026-09-08)

- Apply the selection restriction to existing residents as well as new candidates, so switching to Selected Only and deselecting nodes cannot preserve ordinary labels through stability hysteresis. Check tracked IDs against the authoritative selection set without scanning or copying the full selection.
- Add 2D/3D real Watts–Strogatz dropdown, selection and running-layout interaction regressions, plus tests for hard exclusions without a Scheduler deadline and selected residents beyond the candidate prefix. Document the existing priority behavior and independent hover overlay.

### Hover follows the node center (2026-09-08)

- Prefer the projected node center over the initial pointer-entry pixel, including during asynchronous moving-layout tracking. Remove the 64-pixel pointer-distance veto that could pin hover labels on large nodes. Keep the picking point only while no projected position is available, and reject camera-clipped centers.
- Add real 2D/3D Watts–Strogatz tests entering and crossing a large node from opposite sides, plus regressions for lagged layout samples, cold readback completion and missing coordinates.

### Centered label placement (2026-09-08)

- Prefer horizontally centered labels above/below nodes before side or diagonal collision-avoidance positions. The previous default placement list began at upper-right and had no centered slots, even though SVG text used middle alignment.
- Verify variable-width centered placement and actual SVG text centering in the 2D/3D WS browser margin tests.

### Hover label margins after resize (2026-09-08)

- Keep the live camera viewport while replaying animated camera and auto-fit/follow poses. Replaying captured dimensions after a window/panel resize could clamp hover labels hundreds of pixels away from correctly picked nodes.
- Add six 2D/3D camera regressions and real 10k-node Watts–Strogatz browser checks for resize during running layout followed by exact hover hits at all four margins. Preserve explicit camera-pose application and label membership policy.

### Running-layout label region and overlap repair (2026-09-08)

- Preserve continuous overlap evidence while a label pair moves across the screen. After local slot repair and sustained significant overlap, make an obsolete resident eligible for a Scheduler-authorized, collision-checked replacement. Cancel that additional eligibility when layout/manual interaction ends; programmatic fit keeps its canonical adoption path.
- Add a real 10k-node Watts–Strogatz rotation regression measuring visible text intersections and current-target coverage while layout stays running, including the held-pointer interval. Preserve reappearance, spatial continuity, elapsed authorization and post-release checks while removing the former blanket ban on collision-driven replacements.

### Adaptive label geometry tracking (2026-09-08)

- Refresh sparse moving-layout positions at 8 ms for up to 4,096 active nodes, 16 ms for up to 32,768, and 33 ms above that. Small and medium WebGPU scenes use fresh asynchronous reads; the bounded large-graph path and elapsed Scheduler membership policy remain intact.
- Preserve completed resident position reads when another read finishes before the next render, with structural-token validation and bounded cache storage. Add cadence, scene-replacement, completion-order, and native 2D/3D Watts–Strogatz regression tests.

### Label interaction audit (2026-09-08)

- Distinguish on-screen label reappearances from offscreen SVG safety culling in the tiny-rotation browser audit, retaining both measurements in its trace. Attach before/after membership diagnostics to the 2D hover check. Record remaining dense-region overlap and an intermittent hover membership change in `docs/labels-interaction-audit-2026-09-08.md`.

### Random-position menu repair (2026-09-08)

- Preserve the requested position source across synchronous layout-panel refreshes. Selecting random positions while layout is running previously applied the old current-position buffer instead. Add real Watts–Strogatz menu tests for repeated random seeds in 2D/3D, running/stopped, on native WebGPU and WebGL, including GPU coordinate readback.

### Label resize and layout tracking repair (2026-09-08)

- Keep resident display anchors on the newest sampled world position projected through the current camera when placement evidence ages out. Cache the actual last displayed anchor instead of falling back to an old placement rectangle. Placement and membership freshness rules remain unchanged.
- Reject camera-plane and near/far clipping violations in base SVG tracking and CPU/GPU candidate selection. Preserve explicit invalid camera-plane observations, and prevent an old hover hit from overriding clip rejection after camera/layout changes.
- Fade visually suppressed residents back in after Scheduler authorization instead of restoring full opacity abruptly. Add real Watts–Strogatz 2D/3D window/panel resize and running-layout audits against actual SVG anchors, with failing-before evidence and native WebGPU/WebGL verification.

### Label interaction review (2026-09-07)

- Allow Scheduler-authorized label handoffs during camera gestures and running layout. Remove the pointer lock and automatic age-based weakening of priority hysteresis; balanced labels require a sustained improvement of more than two feature bands. Large scale changes may adopt a new field during input, while rotation uses local handoffs without a release-triggered population wave.
- Release fully offscreen label slots beyond a 64 CSS-pixel buffer around label bounds, using only exact-current projections. Large 2D pans fill newly visible areas while the pointer remains held; stale layout samples cannot remove residents.
- Size bounded cooldown history from the candidate-evidence pool and elapsed admission/cooldown durations, preventing rapid layout sweeps from evicting still-live cooldowns. Prune chronological expiry prefixes without rescanning the whole history per exit.
- Require an exact-current scene snapshot before adopting a complete label field, preventing a fit transition from consuming an intermediate camera target.
- Enable the existing identity-preserving conflict-slot repair in the default fixed-margin path.
- Retire already-exiting labels immediately on hard disappearance without recording a duplicate membership exit or restarting their cooldown.
- Preserve the current picker and hit when toggling only hover-label options; update picking only if the hover-tracking requirement actually changes.
- Schedule the finite recent-camera deadline even when the final render occurs just before it, and preserve stable-mismatch classification on geometry-only frames and for young immaterial candidates. Static endpoints settle without another pointer nudge.
- Reuse owned immutable priority weights and reject uncompetitive tile offers before allocating candidate heaps. Numeric tile lookup avoids per-node string keys while preserving deterministic reduction output.
- Extend real Watts–Strogatz interaction coverage to 2D fine zoom, pan, active layout, hover isolation, and mode switching. Require actual changes during continuous rotation and measure node movement when assessing a rapidly rearranging layout.


## Unreleased

- Export named string constants for API choices, including arrowheads, node shapes, layouts and label modes. Generate and check the TypeScript entry from the public API during development.

- Choose a circle, square, diamond, triangle, cross, star or Y for nodes in the appearance panel or with `helios.nodeShape()`. Choose **Mixed (by node ID)** to use all seven shapes in one network. Picking, depth and figure export use the same contours.

- Remove the remaining motion/render-driven membership shortcuts from the label system. A fresh challenger can no longer inherit an incumbent's age, no action may commit before its own elapsed eligibility deadline, and every replacement must satisfy challenger dwell plus incumbent minimum lifetime. Render/layout frames only update positions, invalidate/reset stale spatial evidence, or report hard disappearance; they cannot authorize soft target-shortfall exits, bypass dwell during a large gesture, or make a different identity visible to repair overlap. Persistent conflicts now request identity-preserving one-shot reflow only. Finite material deadlines remain scheduled even when a challenger is recorded as hysteresis-held, while a genuinely immaterial fixed-margin mismatch becomes explicitly stable; Scheduler time—not a later pointer or frame—resumes real pending work. Balanced ordinary handoffs use the same six-band material margin as Stable. A proven material endpoint waits for its youngest challenger deadline, then uses the already collision-solved exact target as geometry authority and commits replacements plus true-surplus exits in one transaction. Strengthen the real-WS gates with premature-eligibility and time-cohort audits plus exact continuous-rotation/layout-rotation flicker bounds. The reproduced 12-second WebGPU failure fell from 1,029 membership changes and 301 flicker cycles to seven vacancy fills, zero replacements, and zero flicker cycles; active layout-plus-rotation membership churn fell to zero, and the 94-edge double-click-fit endpoint now commits at one Scheduler timestamp.
- Keep a native 72 CSS-pixel whole-WS wheel zoom inside ordinary per-identity spatial hysteresis instead of treating roughly 10% apparent-scale movement as a full-field endpoint transaction. Material canonical adoption now requires 180 CSS pixels of accumulated scale displacement; a settled sub-material endpoint rebases its spatial anchor so repeated fine adjustments cannot accumulate toward a surprise release swap. A no-deadline target/display mismatch is explicitly quiescent until new spatial evidence arrives. All timing remains on the Helios Scheduler, with no tick count, FIFO, or global action rate. Add the exact WebGPU/fallback release regression and retain large zoom/double-click endpoint convergence.
- Validate the complete real-WS label interaction matrix on an explicitly enforced headed WebGPU renderer/reducer as well as the ordinary Chromium path. Ordinary conflict reflow no longer forces retained labels onto every freshly selected canonical slot, so faster exact GPU target delivery cannot bypass per-identity slot dwell/cooldown. Camera motion, material gestures, running layout, and transient canonical-count dips never authorize a soft target-shortfall removal; a still-viable resident leaves only through a properly eligible challenger handoff or hard invalidity. Add direct regressions for both policies and an opt-in full-matrix WebGPU project switch.
- Treat a large perspective zoom or programmatic fit as one accumulated spatial view change after the camera becomes quiet. Camera-transition generations prevent intermediate animation poses from consuming the final endpoint decision; camera-stability and wheel-idle adoption use exact Helios Scheduler deadlines. Small view changes remain inside the existing per-identity hysteresis dead band, while a material endpoint adopts its newest independently placeable canonical delta as one cohort, without a target queue, per-frame quota, or product rate. Running layout advances its material anchor progressively so stopping cannot release a field-sized backlog. Preserve the configured re-entry cooldown after reliable behind-camera and well-outside-viewport exits except for a proven final-pose canonical adoption. The real-WS regressions keep rotation progressive, hold running-layout zoom membership stable, and prove that stopped-layout zoom-out and native empty-background double-click fit both settle without another camera nudge.
- Add an internal, non-persisted label experiment harness with immutable source/result snapshots, same-build A/B execution, raw bounded interaction traces, comparison reports, seeded fixtures, optional host-clock stage timings, Scheduler-time temporal metrics, per-action deadline telemetry, and 30/60/144/irregular fake-Scheduler replay. Experimental CPU and eligibility variants remain off by default until their promotion gates pass.
- Normalize ordinary and hover label placement around one finite 0-32 CSS-pixel gap contract and preserve the effective gap through alternative placement. Production slot changes are discrete rather than spring-animated, removing inconsistent fallback gaps, unbounded programmatic offsets, and label-only residual drift after quiescence.

- Replace the rejected `SvgLabelController` / `LabelStabilityEngine` runtime with a behavior-owned modular `LabelSystem`. `HeliosLabelHost` provides the only broad Helios adapter; scene snapshots, candidate reduction, tracked incumbent observation, canonical selection, transition, placement, passive SVG rendering, hover, and diagnostics are separately testable.
- Recompute a history-independent canonical target from current rendered scene state using quantized deterministic ranking, stable-ID tie breaking, overlapping screen grids, and a bounded global reservoir. Active membership transitions apply finite per-identity hysteresis, dwell/lifetime policy, and paired handoffs independently from canonical selection. The production path has no global actions-per-tick, replacements-per-second, or FIFO-drain governor: change volume follows the evaluated spatial/priority delta, so large movement can change many labels while small movement remains stable. Larger/closer persistent candidates use current rendered feature bands and can win without coupling the decision to render or layout tick counts.
- Add a backend-neutral graph label-resource contract for active IDs, target/source positions and interpolation, size/outline/state visuals, camera geometry, and resource generations. Target selection probes WebGPU first, then a size-guarded exact CPU/WASM scan, then one reusable bounded sparse scene before starting a new sparse readback. Automatic mode skips the synchronous full CPU scan above 65,536 active nodes and uses the deterministic 4,096-ID sparse route, so million-node WebGL/CPU fallback cannot rescan the full graph at target cadence. The sparse scene is reprojected for camera-only changes and invalidated by position/structural/explicit-scene/lifecycle or incomplete-interpolation changes; no full JavaScript position copy is retained. Category dictionaries are cached by network, schema, and attribute version rather than rebuilt on every target refresh.
- Allow recently completed, structurally exact sparse geometry with a current camera/viewport and bounded position lag to admit target-only challengers during continuous active layout motion. This liveness exception is age-bounded and cannot drive quiet convergence, hard-invalid facts, retained-label relocation, atomic multi-blocker handoff, or blocker-clearing fallback. Projection-derived hard-invalid exits now require a current resident position generation, preventing stale layout samples from making valid labels disappear.
- Move all label time and wakeups to the Helios Scheduler. Render/camera/layout frames refresh positions, invalidate stale evidence, reset spatial clocks after movement, and may report hard disappearance, but they do not mature or authorize membership. Candidate absence starts only when an evaluated canonical target omits the identity: a long gap between evaluations cannot fabricate an omission, and brief real omissions retain a bounded elapsed-time grace window. The production spatial-delta service admits every independently ready spatially justified action in the current evaluation; it does not accumulate tokens, enqueue targets, or drain a fixed number of labels after interaction stops. Persistent-pair liveness is independent of whether an asynchronous target happened to match the latest layout generation, preventing active progress from freezing and then releasing a backlog on stop. The transition manager publishes every finite dwell, lifetime, fade, re-entry, conflict, or placement deadline—even for a currently held material challenger—and `LabelSystem` schedules it so a released static 3D view settles without another pointer nudge. Exact-current quiet wakes reuse bounded cached positions and update only the label layer; changed camera/layout/input versions invalidate that cache and request the normal render path. Persistent conflicts request identity-preserving reflow rather than membership exits, and placement-rejected challengers do not create a vacancy-retry drain. No raw timer, interval, independent RAF, or queued gesture-history drain remains.
- Separate membership transition from placement feasibility and preserve prior slots while valid with distinct entry/retention collision clearances. Hover labels are a forced sparse overlay: an active node hover always renders one label after the ordinary labels, never consumes the base budget or mutates/re-ranks canonical or transition membership, and transiently reserves its screen rectangle by suppressing conflicting ordinary labels only for that render. A cold or newly re-entered stale asynchronous GPU position uses the picking-point anchor immediately while one urgent bounded sparse observation is requested, and passive camera motion keeps the hovered label live. SVG text elements are identity-owned and are never recycled across graph nodes, so even external CSS/SVG transitions cannot carry an old label transform to a different node; a replacement still renders in the same frame with a fresh element. Generation checks discard stale in-flight picks after pointer or camera invalidation so an old result cannot resurrect a cleared hover; silent/programmatic hover clears are forwarded directly to the overlay owner so restore/reset cannot strand it.
- Rank labels from current rendered node radius and perspective depth, so larger projected nodes and otherwise-equal closer nodes win deterministically. Reject stale remote anchors at SVG reconciliation, hold only the last bounded resident rectangle when a current projection is unavailable, and suppress coordinates beyond one viewport excursion.
- Add a real default-WS browser interaction matrix covering twelve-second rotation, large held/reversed drags with pauses, intermittent bursts, shift-pan, wheel zoom, zoom reversals, running-layout stop, rendered size/depth priority, and hover isolation. The matrix asserts autonomous post-release convergence, time-progressive epochs, consecutive-set Jaccard continuity with explicit A-to-B-to-A population-alternation detection, zero cross-identity DOM reuse, zero slot-offset animation, finite/bounded anchors and offsets, exact transform contracts, and no frozen retained-label tracking intervals.
- Separate visible-label tracking from membership cadence: bounded cached world positions are projected once with the newest camera on every render frame, residents have cache priority over canonical warmups, canonical and display reads use independent newest-only sparse lanes, and no gesture-target history can delay anchor following or replay after release. Camera-only frames use a resident-only tracking fast path even while the forced hover overlay is active, paying only for its one text lookup and the bounded render mask; no-action transition frames bypass collision solving, projection scratch and static SVG paint/text state are reused, and rejected challengers cannot move incumbents speculatively. Drag/touch/wheel gestures clear and suppress hover until a fresh unpressed pointer move, while passive/programmatic camera motion preserves the active overlay and uses capped repicking.
- Add capped diagnostics for reduction counts, target coverage, occupancy, churn, transition/placement decisions, asynchronous freshness, stale drops, and resource bounds. A bounded subset is mirrored to `.helios-label-layer` `data-label-*` fields for headed-browser traces.
- Keep material-only hysteresis materially bounded for its full lifetime: elapsed time no longer erodes the feature-band margin, and canonical absence immediately breaks challenger dwell continuity. Persistent overlap evidence is per pair and resets whenever its rectangles materially move, with no gesture-size exception. A persistent conflict gets at most one local retained-slot reflow of the same identities and cannot start an identity-replacement cascade. A blocked challenger retains its incumbent instead of creating an exit-then-vacancy-fill sequence. Conflict persistence deadlines are published through the Helios Scheduler and participate in quiescence, so reflow happens during motion or autonomously at the endpoint instead of waiting for another input event. Active placement honors conflict-specific retained-slot reflow and retains bounded geometry for display-only residents.
- Read bounded incumbent positions synchronously from the current WebGL rendered-position resource when it is already available. The exact same-frame result supersedes obsolete asynchronous sparse work, reducing active-layout anchor lag without copying the graph-scale position buffer.
- Make quiescence diagnostics enumerate their concrete blockers and count a target-only identity inside elapsed re-entry cooldown as a stable mismatch when no action is pending. This removes an intermittent false-unsettled state after reversal/burst interactions without inventing a render tick or membership action.
- Publish conflict persistence and reflow deadlines through the Helios Scheduler so identity-preserving repair happens during motion or autonomously at the endpoint instead of waiting for another input event. Active placement honors conflict-specific retained-slot reflow and bounded display-only resident geometry without converting transient canonical-count shortfalls into membership exits.
- Read bounded incumbent positions synchronously from the current WebGL rendered-position resource when it is already available. The exact same-frame result supersedes obsolete asynchronous sparse work, reducing active-layout anchor lag without copying the graph-scale position buffer.
- Route figure export through an asynchronous stateless canonical render job so export cannot mutate the live transition, placement, token, or Scheduler state.
- Make the public migration intentionally breaking: `helios.labels()` accepts product-level `mode`, `maxVisible`, `minScreenRadiusPx`, `stability`, and `responsiveness` options; `helios.setLabels()` and obsolete fine-grained controller/reason-based reselection knobs are removed without a compatibility adapter.
