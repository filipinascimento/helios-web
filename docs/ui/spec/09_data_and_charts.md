# Data and charts

This file specifies the components that show the network's data: the rules for reading it, the virtual table and its model, the attribute list, the inspector grid, the rule builder, the attribute picker with its field colours, and the small charts used for analysis results and for the layout temperature.

Read [00_conventions.md](00_conventions.md), [01_architecture.md](01_architecture.md) and [03_controls.md](03_controls.md) first. The views that compose these components into the Network data, Inspect and Analyze panels are in [11_views_project_and_data.md](11_views_project_and_data.md).

- **Mockup:** [`data-table.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.js) and [`data-table.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.css); the attribute list, rule builder and inspector in [`network-views.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/network-views.js); [`analysis-results.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-results.js) and [`analysis.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis.css); [`fields.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/fields.js); [`attribute-types.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/attribute-types.js); the layout monitor in [`view-views.js` 85 to 159](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/view-views.js#L85-L159).
- **Current:** [`InspectorPanel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/InspectorPanel.js), [`AttributeRuleEditor.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/AttributeRuleEditor.js), `buildSparklinePath` in [`LayoutPanel.js` 131](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/LayoutPanel.js#L131). There is no table of nodes or edges today.
- **Pictures:** [`component-data-table`](reference/images/component-data-table.png), [`row-data-nodes`](reference/images/row-data-nodes.png), [`component-rule-builder`](reference/images/component-rule-builder.png), [`component-analysis-result`](reference/images/component-analysis-result.png), [`component-layout-monitor`](reference/images/component-layout-monitor.png), [`row-analyze-metrics`](reference/images/row-analyze-metrics.png).

## Contents

| # | Part | Tag or file | Replaces in 0.12 |
| --- | --- | --- | --- |
| 1 | [Rules for reading network data](#1-rules-for-reading-network-data) | | |
| 2 | [`TableWindow`](#2-tablewindow) | `data/TableWindow.js` | |
| 3 | [`TableSource` and `NetworkTableSource`](#3-tablesource-and-networktablesource) | `data/NetworkTableSource.js` | |
| 4 | [`HeliosDataTable`](#4-heliosdatatable) | `helios-data-table` | none |
| 5 | [Attribute names, types and colours](#5-attribute-names-types-and-colours) | `data/attributes.js` | |
| 6 | [`HeliosAttributePicker`](#6-heliosattributepicker) | `helios-attribute-picker` | attribute selects |
| 7 | [`HeliosAttributeList`](#7-heliosattributelist) | `helios-attribute-list` | Data panel, Attributes tab |
| 8 | [`HeliosInspectorGrid`](#8-heliosinspectorgrid) | `helios-inspector-grid` | `InspectorPanel` |
| 9 | [`HeliosRuleBuilder`](#9-heliosrulebuilder) | `helios-rule-builder` | `AttributeRuleEditor` |
| 10 | [Charts](#10-charts) | `charts/` | mapper distributions, `buildSparklinePath` |
| 11 | [Tests to port](#11-tests-to-port) | | |
| 12 | [Open questions](#12-open-questions) | | |

Files are in `src/ui/components/data/` and `src/ui/components/charts/`.

---

## 1. Rules for reading network data

The network lives in WebAssembly memory. The monorepo's own rules (`AGENTS.md` at its root, "Helios Network v2, Non-negotiables") are binding for every component in this file:

1. **Allocate first, view second.** A typed array that views the WASM heap can be detached when the heap grows. A component never keeps such a view between calls.
2. **Read inside `network.withBufferAccess(fn, needs)`**, so that an allocation inside `fn` throws instead of silently invalidating the view. One call per attribute: the reader of one attribute is created and used in one session. **Mockup:** [`data-table.js` 216 to 246](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.js#L216-L246).
3. **No copies of whole attributes.** A component reads the values of the rows it shows, the bins of a histogram, or the extent of a range, and keeps only that. **Mockup:** the comment at `analysis-results.js` line 1 and at `network-views.js` line 288.
4. **Work in slices.** A scan over all elements runs in chunks of 256 with a budget of 7 milliseconds per turn, and stops when its `signal` aborts or a newer request replaced it. **Mockup:** `find`, [lines 287 to 314](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.js#L287-L314).
5. **Follow the network.** Components subscribe to `topology:changed`, `attribute:defined`, `attribute:removed` and `attribute:changed` with the lifetime's signal, ignore attributes whose name starts with an underscore, and stop when `helios.network` is no longer the network they were built for. **Mockup:** lines 333 to 349 and the guards at 145 and 157.
6. **Names that start with `_` are internal.** They are hidden unless the user asks for internal attributes.
7. **A read of more than one turn goes through the ids, not through the order the network is drawn in.** `network.nodeIndices` and `network.edgeIndices` are the draw order: the engine moves a selected, highlighted or hovered element to the end of it, and no topology version changes when it does. A scan that went through one of those lists by position, in slices, would read one element twice and skip another whenever the pointer moved over the network between two slices. So a sliced scan asks `elementIds(network, scope)` (exported; `components/data/elementIds.js`) before its first view, goes from `start` to `end`, and asks `has(id)` of each id, which costs nothing while no element was removed. A read that ends inside one buffer session may use the lists. The table's rows follow the same rule (section 3, "The order of the rows").

A source-rule test checks that no file in `components/data/` or `components/charts/` stores the result of an attribute buffer call in a field of `this`.

---

## 2. `TableWindow`

`data/TableWindow.js`. Not an element; no DOM access. It maps a scroll position to the rows to draw, for any row count.

Browsers clamp very tall boxes, so a table of ten million rows cannot simply be `count × rowHeight` pixels high. The model keeps a **physical** scroll track of at most 8,000,000 pixels and a **logical** position in the full height, and translates between them. **Mockup:** `MAX_TRACK` and `draw`, [`data-table.js` 8 to 10 and 156 to 193](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.js#L156-L193).

```ts
class TableWindow {
  constructor(options?: { rowHeight?: number; headHeight?: number; overscan?: number; maxTrack?: number });
  // defaults: 28, 31, 4, 8_000_000
  update(input: { count: number; viewportHeight: number; scrollTop: number; headHeight?: number }): {
    trackHeight: number;      // height to give the scroll track
    scrollTop: number;        // the position the viewport should have (may differ after a rebase)
    first: number; end: number;            // rows to draw, with overscan: [first, end)
    firstVisible: number; pastVisible: number;   // rows in view, for the "1 to 28 of 77" text
    before: number; after: number;         // spacer heights above and below the drawn rows
  };
  reset(): void;              // back to the top
  scrollTopFor(row: number): number;     // New: the physical position that brings a row into view
}
```

Rules, all **Mockup**:

1. `logicalHeight = count × rowHeight + headHeight`; `trackHeight = min(maxTrack, logicalHeight)`.
2. When the track is not clamped, or at the top, the logical position equals the physical one. At the bottom it is the logical maximum.
3. **A jump** (the physical position moved by more than `max(96, viewportHeight)` since the last update, as when the scrollbar thumb is dragged) maps proportionally: `logical = physical / maxPhysical × maxLogical`.
4. **A nearby move** (wheel, touch, keys) advances the logical position by the same number of pixels, so scrolling feels the same at any size. When the physical position has drifted from the proportional one by more than `max(96, viewportHeight)`, `update` returns a corrected `scrollTop` (a rebase).
5. `before = max(0, physical + first × rowHeight - logical)`: the drawn rows stay anchored at the scroll origin, so a sticky header stays at the viewport's edge between a thumb jump and the next frame.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| data-window-01 | With 77 rows and a 300 pixel viewport the track is `77 × 28 + 31` high and the rows in view match the scroll position. | Node test |
| data-window-02 | With 1,000,000 rows the track is 8,000,000 high; at the top `firstVisible` is 0; at the bottom `pastVisible` is 1,000,000. | Node test |
| data-window-03 | Ten wheel steps of 100 pixels from the top of a million rows end at the row `floor(1000 / 28)`. | Node test |
| data-window-04 | A jump to 50% of the track lands within one viewport of row 500,000. | Node test |
| data-window-05 | `end - first` never exceeds `ceil(viewportHeight / rowHeight) + 2 × overscan + 1`. | Property test over random inputs |

---

## 3. `TableSource` and `NetworkTableSource`

A table draws from a source, so the same element can show nodes, edges, or a host's own rows.

```ts
interface TableColumn { id: string; label: string; width?: number; kind?: 'id' | 'attribute' | 'text'; attribute?: string; }

interface TableSource {
  readonly columns: TableColumn[];
  readonly count: number;                       // rows after the current filter
  readonly searchPlaceholder?: string;
  read(ordinals: number[], write: (ordinal: number, id: number | string, cells: string[]) => void): void;
  setQuery?(query: { text: string; selectedOnly: boolean }, signal: AbortSignal): Promise<void> | void;
  isSelected?(id): boolean;
  select?(id, mode: 'replace' | 'add' | 'remove'): void;
  subscribe(listener: (change: { rows?: boolean; columns?: boolean; cells?: string[]; selection?: boolean }) => void): () => void;
}
```

### `NetworkTableSource`

`new NetworkTableSource(helios, { scope: 'node' | 'edge', columns?: string[] })`

| Aspect | Rule | Mockup |
| --- | --- | --- |
| Rows | the elements of the scope in the order of their ids, or the matches of the query, in that order too (with "Selected rows" and no text: in the order the elements were selected). **New:** the mockup reads the network's list of active elements (`nodeIndices`, `edgeIndices`), which is the order the network is drawn in: the engine moves an element that is selected, highlighted or under the pointer to its end (`interactionRenderOrder`), so a row that was selected left its place, and in a long table left the view. The source never reads that list. See "The order of the rows" below. | lines 219 and 233 |
| Columns | `ID`; for edges also `From` and `To`; then the attributes named in `columns`, by default the first four that do not start with `_` | `schema`, lines 88 to 118 |
| Column widths | 52 pixels for `ID`, `From`, `To`; attributes share the rest, at least 108 each. The grid's least width is the sum, and the viewport scrolls sideways below it. | lines 101 and 114 |
| Name field | the first attribute named `topic`, `name` or `label` (any case). The search placeholder is "Find by ID or {name}", or "Find by ID". | lines 92 to 95 |
| Cell text | section 3.1 | `valuesFor`, lines 12 to 41 |
| Query | section 3.2 | `find`, lines 254 to 315 |
| Selection | reads `selection.state.selectedNodes` or `selectedEdges`; `select` calls `selectNodes` or `selectEdges` with the mode | lines 50 and 119 to 124 |
| Changes | rule 5 of section 1. A change of topology runs the query again; a defined or removed attribute rebuilds the columns; a changed attribute redraws its cells, or runs the query again when it is the name field and a search is active. | lines 327 to 348 |

### The order of the rows

1. **Ids that are whole.** While every id from the first to the last is an element (`nodeValidRange` or `edgeValidRange` spans as many ids as the scope has elements), the row at a position is `first id + position`. Nothing is scanned and nothing is kept.
2. **Ids with gaps**, after elements were removed. The source goes through the ids once, in slices (section 1, rule 4), asks the network of each whether it is an element (`hasNodeIndex`, `hasEdgeIndex`), and keeps one number for every block of 64 ids (`TABLE_ORDER_BLOCK`): how many elements come before the block. It keeps no id. The row at a position is then found by a binary search of those numbers and a walk through one block. The numbers are true for one state of the network (`getTopologyVersions()`): they stay through a search and after it, and are found again when the topology changed. Meanwhile the rows of the last answer stay; when there is none yet the table shows "Searching…".
3. A source nobody listens to finds the places again by itself when it is read after the network changed. A scan that ended with its last listener runs again when a listener comes back.
4. A search goes through the ids in the same order, and asks of each id whether it is an element only when the ids have gaps.

### 3.1 Cell text by attribute type

| Type | Text |
| --- | --- |
| String | the string, or empty |
| Boolean, dimension 1 | `true` or `false` |
| numeric, dimension 1 | the number |
| numeric, dimension above 1 | the first 8 components joined by a comma and a space, then an ellipsis when there are more |
| Category | the number of the category as stored. **New:** the category's label, from the attribute's dictionary read once per draw. |
| MultiCategory | up to 8 entries, each the id, or `id (weight)` when weighted; then an ellipsis when there are more |
| Javascript, Data | `null` and primitives as text; a typed array as `Float32Array (48 bytes)`; an array as `Array (3 items)`; anything else `Object` |

A cell's full text is also its tooltip, because cells are cut with an ellipsis.

### 3.2 The query

1. No text and "Selected rows" off: all rows. No scan while the ids are whole; one pass over the ids after elements were removed ("The order of the rows", rule 2).
2. Text and no name field: the text matches only when it is exactly the id of an existing element (and that element is selected, with "Selected rows" on). No scan.
3. Otherwise a scan in slices (section 1, rule 4) over all rows, or over the selection with "Selected rows" on: a row matches when the text is empty, equals its id, or is contained in its name field without regard to case.
4. While a scan runs the feedback text is "Searching…". A new query, a change of the network or the end of the lifetime cancels it.
5. A new query returns to the top. A query run again because the data changed keeps the scroll position.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| data-source-01 | Each row of the cell text table gives the stated text, for a fixture network with one attribute of each type. | Node test with `helios-network` |
| data-source-02 | Reading 20 rows of a million-node network reads at most 40 values per column, and asks the network about the ids of at most two blocks of 64 (after one pass over the ids, when elements were removed; about none while the ids are whole). It never reads the network's list of active elements. | Port of `data-table.mjs` lines 89 to 91, with a meter of the values read and of the ids asked about; the list of active elements throws in the fixture |
| data-source-03 | A search for a name finds the matching rows without regard to case; a search for an id finds that row. | Port of lines 128 to 137 |
| data-source-04 | During a scan of a million rows no single turn takes longer than 12 milliseconds. | Long task observer in a browser test |
| data-source-05 | Removing an attribute while its column is shown rebuilds the columns without an error. | Browser test |
| data-source-06 | The source keeps no typed array between two `read` calls. | The source-rule test of section 1; a test that grows the heap between two reads |
| data-source-07 | The rows are in the order of their ids whatever the order the network is drawn in: an element the engine draws last (selected, highlighted, under the pointer) keeps its row, for nodes and for edges, with and without a search, and after elements were removed. | Node test with `promoteActiveNodesToRenderEnd`; browser test with the engine: a row is selected, the table is drawn again and shown again, and its rows are where they were |
| data-source-08 | A read in slices gives the result of a read in one session when the draw order changes between two of its turns (a node is moved to the end, as the engine does for a hovered one), with and without removed elements: the extent and its bins, the category counts, the statistics a channel editor reads, and the sources of a betweenness run in steps. `elementIds` gives the range, the count and `has`. | Node tests with `helios-network` |

---

## 4. `HeliosDataTable`

`<helios-data-table>` · extends `HeliosElement` · `data/HeliosDataTable.js`

A table with virtual rows, a search field and selection.

### Reference

- **Mockup:** `mountDataTable`, [`data-table.js` 43 to 363](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.js#L43-L363); [`data-table.css` 1 to 110](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.css#L1-L110); table styles at [`studio.css` 424 to 451](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L424-L451); test [`tests/data-table.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/data-table.mjs).
- **Pictures:** [`component-data-table`](reference/images/component-data-table.png), [`row-data-nodes`](reference/images/row-data-nodes.png).

### Anatomy

```
 ┌─────────────────────────────────────────────────────────────┐
 │ [ Find by ID or Name            ]   ☐ Selected rows         │  tools
 ├──────┬───────────────┬───────────────┬──────────────────────┤
 │ ID   │ ● Name        │ ● Group       │ ● Degree             │  head, 31 high, sticky
 ├──────┼───────────────┼───────────────┼──────────────────────┤
 │ 0    │ Myriel        │ 1             │ 10                   │  rows, 28 high
 │ 1    │ Napoleon      │ 1             │ 1                    │  (only those in view exist)
 │ 2    │ Mlle Baptist… │ 1             │ 3                    │  selected row: filled
 │ …    │               │               │                      │
 ├──────┴───────────────┴───────────────┴──────────────────────┤
 │ 1 to 12 of 77                          [ Inspect selection ] │  foot
 └─────────────────────────────────────────────────────────────┘
```

| Part | Class | Content |
| --- | --- | --- |
| tools | `__tools` | a search field (flexible, at most 20rem), and a check box "Selected rows" |
| viewport | `__viewport` | the scrolling region; holds the track and the grid |
| head | `thead` | one cell per column; an attribute's heading is a button with the field mark (section 5) |
| rows | `tbody` | recycled `tr` elements, with a spacer before and after. In a table whose rows can be selected each is a `row` of a grid that takes the focus (`tabindex="-1"`). |
| foot | `__foot` | the range text, and the slot `actions` (the Network data view puts "Inspect selection" there) |

Cell padding `5px 6px`, a 1 pixel line of `--helios-ui-border` under each row, no wrapping, an ellipsis when cut. Head: `--helios-ui-table-head-bg`, muted text, weight 500. Selected row: `--helios-ui-table-selected-bg`. Hover: `--helios-ui-table-hover`. Numbers in the foot use tabular figures.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `source` | | `TableSource` | | what to show |
| `scope` | `scope` | `'node'` or `'edge'` | | Shorthand: builds a `NetworkTableSource` for the scope's Helios instance |
| `columns` | | string[] | | attribute names for the shorthand source |
| `searchable` | `searchable` | boolean | `true` | shows the search field |
| `selectedOnly` | `selected-only` | boolean | `false` | the "Selected rows" check box; reflected |
| `query` | | string | `''` | the search text |
| `label` | `label` | string | "Scrollable node rows" or "Scrollable edge rows" | name of the viewport region |
| `fill` | `fill` | boolean | `false` | the table takes the height its container gives it (height rule 2) |

### Methods and events

| Member | Description |
| --- | --- |
| `refresh()` | draws again from the source |
| `scrollToRow(ordinal)` | brings a row into view. **New** |
| `helios-row-activate` | `{ id }`: a row was double clicked, or Enter was pressed on it. The Network data view opens the Inspector. |
| `helios-column-activate` | `{ column }`: a column heading was pressed. The view shows that attribute in the Attributes tab. |
| `helios-query-change` | `{ text, selectedOnly }` |

### Behaviour

1. **Only rows in view exist.** On scroll, on a resize of the viewport or the head, and on a change from the source, the table asks its `TableWindow` for the rows, removes rows that left, reuses their elements for rows that entered, and fills only the entered rows (all drawn rows after a data change). At most one draw per frame. **Mockup:** `schedule` and `draw`, lines 141 to 247.
2. **The head stays in place** through a scrollbar jump: it is a native sticky head, and the grid is anchored at the scroll origin ([`TableWindow`](#2-tablewindow), rule 5). `scroll-padding-top` is the head's height, so focus and the scroll hints start below it. **Mockup:** lines 165 to 166 and 188 to 193; `data-table.mjs` lines 77 to 80.
3. **Selecting.** A click on a row selects it: plain click replaces the selection; Shift, or Ctrl or Cmd on an unselected row, adds; Ctrl or Cmd on a selected row removes. A double click also fires `helios-row-activate`. **Mockup:** `pick`, lines 119 to 131.
4. **Following the selection.** When the selection changes elsewhere, drawn rows update their selected state without a redraw; with "Selected rows" on, the query runs again. **Mockup:** `onSelection`, lines 318 to 323. The library subscribes to the selection behavior itself; the mockup's host calls a method.
5. **The range text** is "{first} to {last} of {count}", "No rows", or "Searching…" (strings `table.range`, `table.empty`, `table.searching`). **New:** the mockup writes the range with a dash; "to" reads better aloud.
6. **Search** applies as the user types. **Mockup:** line 317.

### Height

| Where | Viewport height | Mockup |
| --- | --- | --- |
| a panel in a side dock | what the rows need, at most `min(50dvh, 430px)`; the table is the only part of the panel that scrolls | `data-table.css` 12 and 70 to 89 |
| a panel in a row | at most `23dvh`, and it fills the row when the row's height was chosen | line 67 to 69 |
| a window with a chosen height (`fill`) | all the height that is left | lines 90 to 97 |
| phone sheet, `half` | at most `23dvh` | lines 99 to 102 |
| phone sheet, `tall` | at most `48dvh` | lines 103 to 105 |
| phone sheet, dragged | the sheet's height minus 208 pixels, at least 84 | lines 106 to 109 |

The default minimum height is `min(content, 84px)`. With `fill`, these heights are preferred sizes. The viewport grows or shrinks to fit between the controls and footer. Sticky headings paint the theme tint over a solid surface so rows never show through. The container supplies the [layout context](01_architecture.md#12-layout-mode).

### Keyboard

| Key | Action |
| --- | --- |
| Tab | search field, check box, viewport, then the foot's actions |
| ArrowDown, ArrowUp in the viewport | moves the focus to the next or the previous row, which comes into view. In a table whose rows can be selected the row itself takes the focus; in a table without selection the button of its id does. **New:** the mockup's viewport only scrolls. |
| PageDown, PageUp, Home, End | a page, the first row, the last row |
| Space | selects the row that has the focus; with Shift adds; with Ctrl or Cmd toggles |
| Enter | fires `helios-row-activate` |
| Ctrl or Cmd with F, while focus is in the table | moves focus to the search field. **New** |

### Accessibility

The viewport is a focusable `region` with its label. The table has `aria-rowcount` (rows plus the head) and each row has `aria-rowindex`, so a screen reader announces the position in the full table. The id cell holds a button, which gives every row a control to press. **Mockup:** lines 60 to 62, 194, 224 and 134 to 137.

**The model is a grid's**: one tab stop, and the arrow keys, Home, End and the page keys move the focus by rows. So a table whose rows can be selected (a source with `isSelected`) is a `grid`: the `table` has `role="grid"` and `aria-multiselectable="true"`, the row of the head and the rows are `row`, the headings `columnheader`, the cells `gridcell`. A row has `aria-selected` (`true` or `false`) and is the element that takes the focus, so the selection is said in the row's own line, on the element that has the focus when Space selects it. A press anywhere in a row gives the focus to the row. **New:** `aria-selected` and the grid (the mockup marks selection with a class only). A native `table` does not carry `aria-selected` on its rows: Chrome gave the macOS accessibility interface every row as not selected (`AXSelected=0`) until the table was a grid.

A table whose source has no `isSelected` **stays a `table`**: no role of a grid on any part, no `aria-selected`, rows that do not take the focus, and the arrow keys move the focus to the button of a row's id.

**Focus stays in the table.** A focused row that scrolls out of view, or that the source has nothing for any more, leaves the focus on the viewport. When the rows are made again (`refresh()`, or a source that tells `columns`), the row that stands where the focused one stood takes the focus, so Enter, Space and the arrow keys go on from it.

### Example

```html
<helios-scope id="app">
  <helios-data-table scope="node" fill></helios-data-table>
</helios-scope>
```

```js
const table = document.createElement('helios-data-table');
table.source = {
  columns: [{ id: 'id', label: 'ID', width: 52, kind: 'id' }, { id: 'title', label: 'Title' }],
  count: papers.length,
  read: (ordinals, write) => ordinals.forEach((i) => write(i, papers[i].id, [papers[i].title])),
  subscribe: () => () => {},
};
```

### Extending

`renderCell(cell, text, column)` is the override point for a cell with more than text (a colour swatch, a link). `createSource()` builds the shorthand source.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| data-table-01 | With a million nodes fewer than 30 rows exist, and the range text starts with "1 to". | Port of `data-table.mjs` lines 87 to 91, with the pattern changed to the new wording |
| data-table-02 | The head stays at the viewport's top edge during a scrollbar jump to several fractions of the track, before and after the next draw. | Port of `jumpAndCheckHeaders`, lines 71 to 81, as used at lines 125 and 152 |
| data-table-03 | Ten rows down by the wheel the range starts at 11; a jump to the end shows the last row, and its id exists in the network. | Port of lines 92 to 124 |
| data-table-04 | The search field is between 70 and 320 pixels wide, ends before the check box, and both are centred on one line. | Port of lines 82 to 85 |
| data-table-05 | Pressing a column heading fires `helios-column-activate` with that attribute. | Port of lines 126 to 127 |
| data-table-06 | A click selects one row, Shift click adds a second (two rows are marked selected), and a double click fires `helios-row-activate`. | Port of lines 132 to 140 |
| data-table-07 | "Selected rows" with one node selected shows one row; removing that node from the network shows "No rows". | Port of lines 141 to 148 |
| data-table-08 | The edge table shows `ID`, `From`, `To`; its first row is `0, 0, 1`; a search that matches nothing shows "No rows". | Port of lines 149 to 157 |
| data-table-09 | In a 390 by 640 window the table draws fewer rows than on the desktop. | Port of lines 159 to 162 |
| data-table-10 | Selecting a node on the canvas marks its row without rebuilding the rows. | Element identity before and after |
| data-table-11 | ArrowDown moves the focus to the next row and scrolls it into view at the end of the viewport. | Keyboard test |
| data-table-12 | A table with a host's source works without a Helios instance. | The second example above, in a page with no canvas |
| data-table-13 | Closing the panel during a search leaves no timer and no listener on the network. | core-life-03; listener count |
| data-table-14 | A table whose rows can be selected is a `grid` (`row`, `columnheader`, `gridcell`, `aria-multiselectable`); the arrow keys and a press give the focus to the row itself, which has `aria-selected` and whose line says "selected" after Space. After `refresh()` the focus is on the row that stands in the focused row's place, and Enter activates it. A table without selection is a `table` with none of these roles, and its focus is on the button of a row's id. | Browser test of the roles and of the focus; the platform's tree in Chrome on macOS (`AXRow` with `AXFocused=1` and `AXSelected=1`) |

---

## 5. Attribute names, types and colours

`data/attributes.js`. Plain functions, exported from `helios-web/ui`.

| Function | Returns | Mockup |
| --- | --- | --- |
| `listAttributes(network, scope, { internal = false })` | `{ name, type, dimension, scope }[]`, where `type` is the name of the type (`'Float'`, `'Category'`) | `attributes`, [`network-views.js` 14 to 22](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/network-views.js#L14-L22) |
| `attributeTypeName(code)` | the name for an `AttributeType` code, or `'Unknown'` | `attribute-types.js` 13 to 15 |
| `attributeTypeLabel(type, dimension = 1)` | the caption: "U. Integer", "Big Integer", "U. Big Integer", "Multi Category", "JavaScript", else the name; with " × 3" for a dimension above 1 | lines 5 to 11 and 17 to 24 |
| `isMappable(attribute)` | whether it can drive a colour or a size: not internal, not of the network scope, and either of dimension 1 with a numeric, String or Category type, or numeric with dimension 3 or 4 (nodes) or 4 or 8 (edges) | `mapCompatible`, lines 91 to 106 |
| `fieldColor(name)` | one of seven colours, chosen by a hash of the name | `fields.js` 1 to 6 |
| `markField(element, name)` | adds the class `helios-field` and sets `--helios-ui-field-color` | `fields.js` 7 to 11 |

Rules:

1. **One attribute, one colour, everywhere.** The hash is `hash = (hash × 31 + codePoint) mod 2^32` over the characters of the name, and the colour is `palette[hash mod 7]`. The same name therefore has the same colour in the table's head, the pickers, the inspector, the rule builder and the mapping board, in every session.
2. **The palette is theme tokens**, `--helios-ui-field-1` to `--helios-ui-field-7` ([themes 5](02_themes_and_tokens.md#5-component-tokens)). `fieldColor` returns `var(--helios-ui-field-N)`, so the colours follow the theme. **New:** the mockup returns fixed hex values.
3. **The mark** is a 6 pixel dot before the name, 5 pixels from it. **Mockup:** `studio.css` 766. The dot is decoration; the name carries the meaning.
4. The inspector reports type names in lower camel case (`unsignedInteger`) and the metadata reports codes; `attributeTypeLabel` accepts both. **Mockup:** the comment at `attribute-types.js` line 1; `attribute-types.mjs` lines 68 to 97.

| # | Check | How to verify |
| --- | --- | --- |
| data-attr-01 | `attributeTypeLabel` gives "U. Integer" for the code, for `'UnsignedInteger'` and for `'unsignedInteger'`, and "U. Integer × 2" with dimension 2. | Node test; port of `attribute-types.mjs` lines 72, 82, 90 and 97 |
| data-attr-02 | `fieldColor('degree')` is the same token in two sessions and in two workspaces. | Node test |
| data-attr-03 | `isMappable` matches the mockup's `mapCompatible` over a table of 40 cases (each type, the dimensions 1, 2, 3, 4 and 8, the three scopes). | Node test over the table |
| data-attr-04 | Changing the theme changes the dot's computed colour. | Browser test |

---

## 6. `HeliosAttributePicker`

`<helios-attribute-picker>` · extends `HeliosSelect` ([03, section 7](03_controls.md#7-heliosselect)) · `data/HeliosAttributePicker.js`

A select whose options are attributes of the network.

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `scope` | `scope` | `'node'`, `'edge'`, `'network'` | `'node'` | |
| `accept` | | `(attribute) => boolean` | all visible | which attributes are offered: `isMappable`, scalars only, numeric only |
| `extra` | | `[value, label][]` | `[]` | options that are not attributes, after the attributes: "Query" in the rule builder, "None" in a mapper |
| `internal` | `internal` | boolean | `false` | includes names that start with `_` |
| `value` | | string | the first option | the attribute's name |

Behaviour:

1. The closed select shows the field mark of the chosen attribute beside its name. The native option list shows names only (a native list cannot show the dot).
2. The options follow `attribute:defined` and `attribute:removed`. When the chosen attribute is removed, the value becomes the first option and `helios-change` fires with `reason: 'removed'`.
3. With no attribute to offer and no extra option, the select is disabled and shows "No attributes".
4. It is a bound control like any other: `key` stores the chosen name.

| # | Check | How to verify |
| --- | --- | --- |
| data-picker-01 | The picker lists the scope's visible attributes, then the extra options. | Browser test |
| data-picker-02 | Defining an attribute adds its option; removing the chosen one moves the value and fires the event. | Browser test |
| data-picker-03 | The dot's colour equals the dot of the same attribute in the table's head. | Computed style comparison |

---

## 7. `HeliosAttributeList`

`<helios-attribute-list>` · extends `HeliosElement` · `data/HeliosAttributeList.js`

The attributes of the network, with the details of one.

### Reference

- **Mockup:** the `fields` tab of `dataView`, [`network-views.js` 110 to 165](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/network-views.js#L110-L165); `attributeSample`, lines 35 to 90.
- **Current:** the Attributes tab of the Data panel.
- **Picture:** [`panel-data-fields`](reference/images/panel-data-fields.png).

### Anatomy

1. The table shows Attribute, Scope and Type. Scalar types use their names alone. Vectors include the dimension, for example `2D Integer` or `3D Float`.
2. Network data uses inline descriptions. The selected row shows only its optional description. With network editing on, the description is a multiline text field. Selecting the row again or clicking outside the rows clears the selection. Clicking in the description keeps the row selected.
3. Standalone lists default to a separate details group with scope, type, dimensions, sample values and actions.

### Properties

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `'all'`, `'node'`, `'edge'`, `'network'` | `'all'` | which attributes are listed |
| `internal` | boolean | `false` | |
| `active` | string | `''` | `scope.name` of the chosen attribute, for example `node.degree`. An empty key selects the first row in sample mode and no row in inline mode. |
| `inlineDescriptions` | boolean | `false` | Show a description and actions inside the table. |
| `sampleSize` | number | 4 | |

The `helios-attribute-change` event carries `{ scope, name }` on selection and `null` when an inline row closes.

### Behaviour

1. **The sample** shows the first four active elements of the scope ("Node 0", "Edge 12"; "Graph" for a network attribute), and for each up to four components of the value followed by an ellipsis when there are more. A category shows its label. A JavaScript or Data value shows its kind (`[object Object]`). A missing value shows the string `value.missing`. With no elements: "No values". **Mockup:** lines 35 to 90 and 155.
2. **Choosing** is by the name button or by a click anywhere on the row. Inline buttons use `aria-expanded` and sample mode uses `aria-pressed`. **Mockup:** lines 127 to 139.
3. With no attributes in the scope: "No attributes in this scope."
4. Read-only rows display saved notes as plain text. An empty note takes no space. A standalone host can add controls through the `actions` slot.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| data-list-01 | The list shows every visible attribute of the three scopes with its caption; "Internal attributes" adds those that start with `_`. | Browser test |
| data-list-02 | An unsigned integer attribute shows "U. Integer" in the list's Type column and in the Type row of its details. A vector of dimension 2 shows Dimensions 2 and both components in the sample. | Port of `attribute-types.mjs` lines 68 to 80; the vector is a new case |
| data-list-03 | The chosen attribute survives a redraw and a reload (through the bound key). | Browser test |
| data-list-04 | Clicking elsewhere clears the selection and preserves the note. | Browser test |

---

## 8. `HeliosInspectorGrid`

`<helios-inspector-grid>` · extends `HeliosElement` · `data/HeliosInspectorGrid.js`

The attributes of the selected element, or of several, with editing.

### Reference

- **Mockup:** `inspector`, [`network-views.js` 435 to 589](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/network-views.js#L435-L589).
- **Current:** `createInspectorPanel` ([`InspectorPanel.js` 108](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/InspectorPanel.js#L108)); test `tests/inspector.spec.js`.
- **Picture:** [`panel-inspect-inspect`](reference/images/panel-inspect-inspect.png).

### Anatomy

The heading ("Node 12", "Edge 40", or "3 selected nodes") shares a row with controls supplied through `slot="actions"`. The controls align to the end and can wrap below the heading. The heading alone names the table. A single edge shows its source and target in the Endpoints row. Find attribute appears above the table when there are more than five attributes. The table has columns for Attribute, Type and Value.

### Properties

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `'node'` or `'edge'` | follows the selection | which kind is shown when both are selected |
| `ids` | iterable of ids | the selection | A host can inspect elements that are not selected. |
| `editable` | boolean | `helios.editing()` | |
| `internal` | boolean | `false` | |

Events: `helios-attribute-activate` `{ scope, name }` (the name was pressed; the Inspect view shows the attribute in the Attributes tab), `helios-edit` `{ scope, ids, name, value }` after a successful write, `helios-edit-error` `{ name, error }`.

### Behaviour

1. **Reading.** `helios.inspectElement(scope, id)` gives the attributes of the first element with their types, values, choices and whether each is editable. **Mockup:** lines 480 to 500.
2. **Several elements.** An attribute keeps its value in the grid only when every selected element has the same value (deep equality for vectors and for weighted categories). Otherwise the value reads "Multiple values". The comparison stops as soon as no attribute is shared any more. **Mockup:** lines 512 to 527 and `fieldValuesMatch`, 442 to 449. **New:** above 2,000 selected elements the comparison runs in slices (section 1, rule 4), and the values read "Comparing…" until it ends.
3. **Display.** A category shows its label; a vector its components joined by a comma and a space; a weighted category `id (weight)`. **Mockup:** `displayFieldValue`, 435 to 440, and line 526.
4. **Editing.** When the network is editable and the attribute is, the value is a control: a select for a category (its choices) and for a boolean (True, False), with an empty first option "Multiple values" when mixed; a text field otherwise, with the placeholder "Multiple values" when mixed. On change the value is parsed (a number for numeric and category types, a boolean for `true` and `false`, the components for a vector) and written to every inspected element with `helios.setElementAttribute`. **Mockup:** lines 529 to 570.
5. **Errors.** A vector with the wrong number of components restores the shown value. An error thrown by the write is shown on the control through the browser's validity message and cleared on the next input; nothing is written to the other elements after the error. **Mockup:** lines 557 to 568. **New:** the write of all elements is one undo step where the network supports it.
6. **Each value control is named by its attribute** (`aria-label`), since the grid's first column is its visible label.
7. **The search field** filters rows by name as the user types.
8. **Empty.** With nothing to inspect the grid shows one line, "No nodes selected." (string `inspector.empty`), and under it the slot `empty`, for a host that wants something there. The Inspect view puts nothing in it. **Mockup:** lines 470 to 478 had a sentence and two buttons, "Browse nodes" and "Browse edges"; they were removed on the owner's word (18_as_built.md).
9. **Following.** The grid redraws on a selection change, on `editing:changed`, and when an attribute of the inspected elements changes.
10. **Direction of an edge.** The endpoints are written as "12 to 40" for a directed network and "12 and 40" for an undirected one. **New:** the mockup uses an arrow and a dash; words are read correctly by a screen reader.

### Compatibility

`createInspectorPanel` and its options (`id`, `title`, `dock`, `editable`) stay through the deprecated layer and open the panel that contains this grid, in the right dock as today ([14, section 6](14_compatibility.md#6-panel-factories-and-panel-names)).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| data-inspector-01 | One selected node shows its attributes with captions; an unsigned integer vector shows "U. Integer × 2"; typing 37 into the scalar and leaving the field writes 37. | Port of `attribute-types.mjs` lines 81 to 94 |
| data-inspector-02 | Two nodes with different names show "Multiple values" for the name and the shared value for a shared attribute. | Browser test |
| data-inspector-03 | Editing a numeric attribute of three selected nodes writes the number to all three. | Read back through `helios.inspectElement` |
| data-inspector-04 | Editing a category through its select writes the category's id. | Browser test |
| data-inspector-05 | A vector with too few components is restored and nothing is written. | Browser test |
| data-inspector-06 | A write that throws shows the error on the control and leaves the others unchanged. | Browser test with a failing attribute |
| data-inspector-07 | With editing off every value is text and no control exists. | DOM query |
| data-inspector-08 | With 12 attributes the search field is shown and filters the rows. | Browser test |
| data-inspector-09 | `tests/inspector.spec.js` passes through the deprecated layer, after the locator-only port of [14, section 13](14_compatibility.md#13-the-librarys-own-tests). | Run it |

---

## 9. `HeliosRuleBuilder`

`<helios-rule-builder>` · extends `HeliosElement` · `data/HeliosRuleBuilder.js`

Builds one rule over an attribute: the elements whose value matches. Selection and filters both use it.

### Reference

- **Mockup:** `ruleBuilder`, [`network-views.js` 205 to 327](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/network-views.js#L205-L327); test [`tests/selection-filters.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/selection-filters.mjs).
- **Current:** `createAttributeRuleEditor` ([`AttributeRuleEditor.js` 156](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/AttributeRuleEditor.js#L156)), which also draws a histogram behind a numeric range (lines 370 to 416); tests `tests/mapper-rules.test.js`, `tests/attribute-ranges.spec.js`.
- **Picture:** [`component-rule-builder`](reference/images/component-rule-builder.png).

### Anatomy

A row "Attribute" with an attribute picker, then the rows for the chosen attribute's kind:

| Attribute | Rows | Rule produced |
| --- | --- | --- |
| String | "Match": Contains, Starts with, Ends with, Regular expression. "Text": a text field. | `{ scope, attribute, id, type: 'string', operator, value }`; operators `contains`, `starts_with`, `ends_with`, `regex` |
| Category, MultiCategory | "Choose by": List or Text. "Categories": a list of the categories with several choices (2 to 4 lines high), or a text field "Comma-separated values". | `{ …, type: 'categorical', values: string[] }` |
| Float, Double, Integer, UnsignedInteger, Boolean | "Range": an interval ([03, section 11](03_controls.md#11-heliosinterval)) over the attribute's extent | `{ …, type: 'numeric', min, max }` |
| "Query" (the extra option `$query`) | "Expression": a text field with the placeholder "Degree > 4" | `{ scope, type: 'query', id: scope + '-query', query }` |

`id` is `scope + '-' + attribute`, so a second rule on the same attribute replaces the first.

### Properties

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `'node'` or `'edge'` | `'node'` | |
| `keyPrefix` | string | | Settings prefix for the builder's own state, for example `select.node.rule`. The mockup's keys are `<mode>.<scope>.rule.attribute`, then `.<attribute>.operator`, `.value`, `.values`, `.entry` and the interval's two keys. |
| `histogram` | boolean | `true` | Shows the interactive distribution and its options above a numeric range. |
| `attribute` | string | `''` | the one attribute the rule is over (or `$query`): the row "Attribute" is not shown and the key `<prefix>.attribute` is not used. Empty: the attribute is chosen in the builder. |
| `stacked` | boolean | `false` | every row takes the whole width, with no label column (the labels still name the controls). The range is the histogram, then a track as wide as the builder, then its two fields; the categories are up to nine lines high. A card of `HeliosRuleList` is a builder with `attribute` and `stacked`. |
| `rule` | getter | | the rule as built now, or `null` when incomplete |

Methods: `read()` returns the rule or `null`. Events: `helios-rule-change` `{ rule }` when the built rule changes.

### Behaviour

1. **Offered attributes:** dimension 1 and one of the types above. **Mockup:** lines 208 to 221.
2. **The extent** of a numeric attribute is read on demand in one pass over the active elements, ignoring values that are not finite; with none, `[0, 1]`. When the two ends are equal the slider's upper limit is one more, so the slider can still move. No array of values is kept. **Mockup:** lines 288 to 311. **New:** for more than 200,000 elements the pass runs in slices, and the interval is disabled with the text "Reading range…" until it ends.
3. **Remembered state.** Each attribute keeps its own operator, text and range under the prefix, so switching attributes and back restores what was typed. Reopening the panel builds the rows of the remembered attribute, whatever its kind. **Mockup:** the keys at lines 206 and 231; `selection-filters.mjs` lines 50 to 61.
4. **Incomplete rules** (no text, no category chosen, an inverted range) give `null`, and the view's apply buttons do nothing. **New:** the view disables them instead ([11](11_views_project_and_data.md)).
5. **A regular expression** that does not compile marks the text field invalid with the error's message. **New**
6. The builder applies nothing itself. The view passes the rule to the selection or the filter behavior.
7. **Numeric range.** The chart and its [interval](03_controls.md#11-heliosinterval) share one axis. The heading holds a Histogram options button next to Remove. A standalone builder places it above the chart. The same layout applies to filters and selection rules.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| data-rule-01 | Each row of the anatomy table produces a rule of the stated shape. | Unit test with a fixture network |
| data-rule-02 | The range of a numeric attribute spans its least and greatest finite value. | Browser test |
| data-rule-03 | Reopening a panel whose remembered attribute is numeric builds both the selection and the filter builders with their intervals. | Port of `selection-filters.mjs` lines 50 to 61 |
| data-rule-04 | Typing a text for one attribute, switching to another and back restores the text. | Browser test |
| data-rule-05 | The builder keeps no typed array after reading the extent. | Section 1 source rule; heap growth test |
| data-rule-06 | Automatic linear bins match `distribution`. A transformed axis bins in screen coordinates. | Compare whole and sliced reads |
| data-rule-07 | `tests/mapper-rules.test.js` and `tests/attribute-ranges.test.js` pass unchanged (they test the behaviors, which do not change). | Run them |
| data-rule-08 | The two markers align with the chart boundaries, with the two fields below. Changing the bin count or axis preserves the bounds. | Browser test with measured boxes |

### 9.1 `HeliosRuleList`

`<helios-rule-list>` · extends `HeliosElement` · `data/HeliosRuleList.js`

The rules over the attributes of one scope, one card per rule. The Selection and the Filters tabs of Inspect & select both use it ([11](11_views_project_and_data.md)). It is the list of 0.12 again (`createAttributeRuleEditor`: "Add filter…", one bordered card per filter): the owner asked for it on 2026-12-15, in place of one builder that always showed an attribute.

| Part | What it is |
| --- | --- |
| The list that adds a rule | A select with the text `addLabel` ("Add rule…"). It offers the attributes a rule can be built over that have no card yet, and "Query". Choosing one adds its card and moves focus into it; the list shows its text again. A view may put the select in a row of its own (`addElement`). |
| The empty text | `emptyText` ("No rules."), shown while there is no card. The list starts this way: no attribute is chosen for the user. |
| A card | As wide as the list, with a border of its own. Its head has the attribute's name and the kind of its rule ("Degree (Numeric)", "Field (Categorical)", "Name (Text)", "Query") and a button that removes the rule ("Remove the rule on Degree"). Its body is a `HeliosRuleBuilder` with `attribute` and `stacked`. |

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `'node'` or `'edge'` | `'node'` | |
| `keyPrefix` | string | `''` | `<keyPrefix>.cards` holds the names of the attributes that have a card, in order; each card keeps its state under `<keyPrefix>.<attribute>`, as the builder does. Empty: nothing is remembered. |
| `addLabel`, `emptyText` | string | "Add rule…", "No rules." | |
| `histogram` | boolean | `true` | |

Members: `rules` and `read()` (the complete rules, in the order of the cards), `cardNames`, `addElement`, `addRule(name, { focus })`, `removeRule(name)`, `clearRules()`, `setRules(rules)`. Event: `helios-rules-change` `{ rules }` when the complete rules change.

1. There is one rule per attribute, as the rule's id says (`scope + '-' + attribute`).
2. A card whose rule is incomplete (no category chosen, no text) gives no rule and stays.
3. `setRules(rules)` shows rules that came from somewhere else: each gets a card whose controls hold the rule; a card with a complete rule that is not among them is removed. Rules the list already shows change nothing, and no card is built again.
4. The list applies nothing. A view reads `rules` and listens to the event.
5. Removing a card keeps what its controls held in the store: the attribute added again shows it.

| # | Check | How to verify |
| --- | --- | --- |
| data-rulelist-01 | A list starts with its empty text and no card; an attribute chosen adds a card as wide as the list, and is no longer offered. | `tests/ui-views-inspect.spec.js`, views-inspect-06 |
| data-rulelist-02 | A rule set from code gets a card with its values, and the cards that were there are the same elements. | The same test |

---

## 10. Charts

`src/ui/components/charts/`. Small static charts drawn as SVG. They show summaries; none holds a value per node.

### 10.1 Rules for every chart

1. **Element.** A `figure` with a `figcaption` and an `svg` that has `role="img"` and the caption as `aria-label`. The numbers a chart shows are also given as text beside it (10.6), so the chart is never the only carrier.
2. **Size.** The view box is 280 by 106; the SVG is as wide as its container and at most 138 pixels high. **Mockup:** `chart`, [`analysis-results.js` 27 to 32](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-results.js#L27-L32); `analysis.css` 13 to 19.
3. **Colours.** First series `--helios-ui-chart-ink`; second series `--helios-ui-chart-ink-2`, dashed `4 3`, so the two differ by more than colour; axes `--helios-ui-chart-grid` (the text colour at 28% opacity in the mockup); text 10px in `--helios-ui-muted`. Lines are 2 pixels and do not scale with the view box. **Mockup:** `analysis.css` 20 to 46.
4. **Numbers.** `formatNumber(value)`: four significant digits in the locale's format; the string `value.missing` when not finite. `formatTick(value)`: three significant digits, or an exponent form (`1e-4`, `2.5e+5`) below 0.001 and from 10,000. **Mockup:** `format` and `tick`, lines 4 to 13.
5. **Data in, element out.** Each chart has a pure function that summarises (`distribution`, `summarizeDimension`, `summarizeCommunities`) and an element that draws a summary. The summaries are plain objects that can be stored with a result and drawn again later.
6. **The mockup's function names stay exported** from `helios-web/ui`, because analysis methods written for the mockup call them ([15, recipe 10](15_extending_and_reuse.md#10-recipe-a-tool-a-command-an-analysis-method)): `distribution`, `renderDistribution`, `summarizeDimension`, `renderDimension`, `summarizeCommunities`, `renderCommunities`. Each `render…` function returns an array of elements, as today, built from the components below.

### 10.2 `HeliosHistogram`

`<helios-histogram>` · `charts/HeliosHistogram.js`

**Mockup:** `distribution` and `renderDistribution`, [lines 42 to 102](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-results.js#L42-L102). **Picture:** [`component-analysis-result`](reference/images/component-analysis-result.png).

`distribution(values)` takes any iterable of numbers and returns `{ count, min, max, mean, bins }`:

1. Values that are not finite are skipped. With none: `{ count: 0, bins: [] }`.
2. The number of bins is 1 when all values are equal, else `min(16, ceil(sqrt(count)))`.
3. A value goes to bin `floor((value - min) / (max - min) × bins)`, and the greatest value to the last bin.
4. Two passes over the iterable and no copy: the caller passes a generator that reads inside `withBufferAccess`.

Properties: `summary` (the object above), `caption` (default "Node distribution"), `unit` (default "nodes", for the tooltips), `compact` (only the bars fill the axis) and `scale` (the axis used to bin the values).

Histogram options offer Automatic or 8, 16, 32 or 64 bins. A constant attribute always has one bin. The linear, log (positive ranges only), signed square root, Square (x²) (`x × abs(x)`) and symmetric log (`sign(x) × log1p(abs(x))`) choices control both the bin edges and the slider positions. The displayed bounds and stored rules stay in the original units.

Bins span equal steps on the chosen axis. Bar heights show probability density in the original units, calculated as the bin count divided by the sample count and by the distance between the inverse-transformed edges. For example, the bin from 10 to 100 is ten times wider in data units than the bin from 1 to 10. With the same number of samples, its bar is one tenth as tall. A constant sample draws one full-height bar. Tooltips retain the counts.

Standalone charts use a 280 × 68 view box with 40 units for the bars. The tallest bar reaches the top of the plot. Range charts use a 32 px plot. Below the axis the least value at the left and the greatest at the right; one centred value when they are equal. Each bar has a tooltip "{from} to {to} · {n} nodes". With `count` 0: the text "No finite values" and no chart.

### 10.3 `HeliosProfileChart`

`<helios-profile-chart>` · `charts/HeliosProfileChart.js`

One or two series over an integer x axis. It draws the dimension of the network by graph distance.

**Mockup:** `summarizeDimension` and `renderDimension`, [lines 103 to 162](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-results.js#L103-L162).

Properties: `series` (`{ id, label, values, dashed? }[]`; values that are not finite break the line), `xMax`, `xLabel` (default "Distance (hops)"), `caption` (default "Dimension by graph distance").

Drawing: the y range spans all finite values and always includes 0; an end smaller than a ten millionth of the larger is drawn as 0. The left margin is 8 pixels plus the width of the wider of the two y labels, measured in the chart's font. A horizontal axis line and a label at the least and at the greatest value. Under the plot: 0 at the left, the x label in the middle, `xMax` at the right. Under the figure a key with a line sample and the label of each series ("Global", "Mean per node"), the second dashed.

### 10.4 `HeliosCommunityChart`

`<helios-community-chart>` · `charts/HeliosCommunityChart.js`

Horizontal bars for the largest groups.

**Mockup:** `summarizeCommunities` and `renderCommunities`, [lines 163 to 205](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-results.js#L163-L205).

`summarizeCommunities(network, attribute, result)` counts the nodes of each group in one pass inside `withBufferAccess` and keeps only the six largest (ties go to the lower id), since a network can have one group per node. It returns `{ groups, modularity, top: { id, size }[] }`.

Properties: `summary`, `limit` (6). Drawing: a caption "Largest communities" when there are more groups than shown, else "Community sizes"; one row per group: "Group {id}", a bar whose width is the group's size relative to the largest (at least 5 pixels high, radius 2), and the size right-aligned in tabular figures. The rows are a list, so no `svg` is needed.

### 10.5 `HeliosTrace`

`<helios-trace>` · `charts/HeliosTrace.js`

A short time series: the recent temperature of a running layout.

- **Mockup:** the layout monitor, [`view-views.js` 85 to 159](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/view-views.js#L85-L159); styles at [`controls.css` 62 to 79](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L62-L79) and `instruments.css` 120 to 121; test [`tests/layout-monitor.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/layout-monitor.mjs).
- **Current:** `buildSparklinePath(samples, width, height, scale, bounds)` with a 120 by 24 box ([`LayoutPanel.js` 131](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/LayoutPanel.js#L131)).
- **Picture:** [`component-layout-monitor`](reference/images/component-layout-monitor.png).

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `read` | `() => number` | | called to take a sample |
| `length` | number | 20 | samples kept |
| `sampleMs` | number | 1000 | least time between samples |
| `scale` | `'linear'` or `'log'` | `'linear'` | `log` plots `log10(max(1e-6, value))` |
| `min`, `max` | number or `() => number` | the least and greatest sample | fixed bounds |
| `format` | `(value) => string` | three significant digits | the reading beside the trace |
| `paused` | boolean | `false` | takes no samples |
| `label` | string | "Recent layout temperature" | |

Behaviour:

1. An SVG with the view box 120 by 24, stretched to the width of its container and 20 pixels high, with a line under it. A polyline of the samples, 1.5 pixels, round joins, in `--helios-ui-trace`, that does not scale with the box; a dot of radius 1.7 at the newest sample. Faint vertical rules every 20 pixels behind it. **Mockup:** `controls.css` 71 to 79; `instruments.css` 121.
2. x runs from 1 to 119 over the kept samples (a single sample is at 119); y is `22 - 20 × position within the bounds`, clamped.
3. **The reading**, an `output` beside the trace, right-aligned, shows the newest sample.
4. **It samples only while it can be seen.** A timer of 400 milliseconds runs while the element intersects the viewport and the document is visible, and takes a sample when `sampleMs` has passed. Outside the viewport there is no timer. **Mockup:** lines 111 to 124 and 136 to 141.
5. In a setting row the trace takes the control column and grows with the panel; the reading keeps its width. **Mockup:** `layout-monitor.mjs` lines 27 to 57 (docked) and from line 59 (a widened window).
6. `buildSparklinePath` stays exported and unchanged for the deprecated layout panel.

### 10.6 `HeliosStatList`

`<helios-stat-list>` · `charts/HeliosStatList.js`

A few named numbers in a wrapping line: a `dl` with one `div` per pair, the name in muted text at 0.85em over the value at weight 650 with tabular figures; gaps `5px 16px`. Numbers go through `formatNumber`. **Mockup:** `metrics`, [`analysis-results.js` 33 to 41](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-results.js#L33-L41); `analysis.css` 64 to 78.

Property `items`: `[name, value][]`, or `{ name, value, action? }[]`. An item with an `action` is a button: the network summary of the Network data view uses it for "Browse 77 nodes" ([`data-table.css` 112 to 142](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.css#L112-L142)).

### 10.7 `simpleTable(headings, rows)`

A function that returns a plain `table` with the class `helios-table` and the cell styles of the data table. It is for a few rows: the attribute list, the sample, a result's values. **Mockup:** `resultsTable`, `network-views.js` 23 to 33.

### 10.8 Checks

| # | Check | How to verify |
| --- | --- | --- |
| data-chart-01 | `distribution` of 100 values gives 10 bins whose counts sum to 100; of equal values, 1 bin; of none, `count` 0. | Node test |
| data-chart-02 | `distribution` over a generator calls it for two passes and allocates no array of the values. | Node test with a counting generator |
| data-chart-03 | The degree result of the analysis panel shows a figure with bars and the stats Nodes, Mean and Maximum. | Port of `analysis.mjs` lines 90 to 98 and 115 |
| data-chart-04 | The dimension result shows two line paths and the key with two entries. | Port of line 112 |
| data-chart-05 | The community result shows at least one bar row and the stat Modularity. | Port of lines 114 and 130 |
| data-chart-06 | The six function names of rule 6 are exported and the second example of the mockup's `extensions.md` runs. | core-registry-03 |
| data-chart-07 | In the layout monitor the state, the trace and the reading keep the columns of a setting row at 322 and at 390 pixels, and in a widened window the trace grows. | Port of `layout-monitor.mjs` lines 27 to 81 |
| data-chart-08 | A trace scrolled out of view has no running timer; scrolled back, it samples again. | Fake timers and a stubbed intersection observer |
| data-chart-09 | Every chart has a text equivalent of its numbers beside it, and its two series differ by dash as well as colour. | DOM check; visual check in a greyscale screenshot |
| data-chart-10 | Charts are legible in the light and the high contrast themes. | Contrast of bars and lines against the panel fill of at least 3 to 1 |

---

## 11. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/data-table.mjs` (171 lines) | a million rows, the sticky head, wheel and jump scrolling, the search, selection, the edge table, the phone | data-table-01 to 09; data-source-02, 03 |
| `heliosweb-dev/tests/attribute-types.mjs` (105 lines) | type captions in the list, the inspector and the mapping board | data-attr-01; data-list-02; data-inspector-01 |
| `heliosweb-dev/tests/selection-filters.mjs` lines 50 to 61 | both rule builders after reopening | data-rule-03 |
| `heliosweb-dev/tests/analysis.mjs` (203 lines) | the result charts of each method | data-chart-03 to 05; the rest is in [11](11_views_project_and_data.md) |
| `heliosweb-dev/tests/layout-monitor.mjs` (81 lines) | the monitor's columns and the trace's growth | data-chart-07 |
| `helios-web/tests/inspector.spec.js` | the current inspector | data-inspector-09 |
| `helios-web/tests/mapper-rules.test.js`, `attribute-ranges.test.js`, `attribute-ranges.spec.js` | rules and ranges of the behaviors | data-rule-07 |

---

## 12. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | The table shows the first four attributes. A network with thirty attributes hides most of them. | Ship with the `columns` property and the first-four default, as in the mockup. Add a "Columns" menu in the foot as the first follow-up: the source already takes a list, so the menu only edits a settings key (`data.<scope>.columns`). |
| 2 | Sorting by a column is in neither source. | Not in the first release. Sorting a million rows needs an index built in WASM; the `TableSource` interface leaves room (`setQuery` could carry a sort). Record it as a request for `helios-network`. |
| 3 | Category cells: the stored number (mockup) or the label? | The label. The dictionary is read once per draw, and the number means nothing to a user. |
| 4 | Arrow key navigation of rows adds an active row to the table. Should the active row also become the selection, as in a file list? | No. Moving and selecting stay separate (Space selects), because selecting changes the canvas and a held arrow key would flood it. |
| 5 | The histogram behind a numeric range exists in the current app and not in the mockup. | Keep it, on by default: it answers "where are the values" before the user drags, and it reuses `distribution`. |
