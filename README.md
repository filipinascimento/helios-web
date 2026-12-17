<p align="center">
  <a href="https://heliosweb.io/">
    <img src="./media/helios_logo.svg" alt="Helios Web" width="360">
  </a>
</p>

# Helios Web

Helios Web is the browser visualization package for Helios. It connects the
`helios-network` WebAssembly graph store to an interactive renderer that prefers
WebGPU and uses WebGL2 when no WebGPU adapter is available. Helios supports
Safari, Chrome, and Firefox.

Use it to explore a network in the [hosted app](https://heliosweb.io/app/) or
embed an interactive graph in your own application.

Helios Web is the successor to
[Networks 3D](https://github.com/filipinascimento/Networks3D/) and
[Networks Web](https://github.com/filipinascimento/networks/).

## Links

- Website: <https://heliosweb.io/>
- App: <https://heliosweb.io/app/>
- Documentation: <https://heliosweb.io/docs/>
- Examples: <https://heliosweb.io/docs/examples/>
- API reference: <https://heliosweb.io/docs/api/>
- npm package: <https://www.npmjs.com/package/helios-web>

## Install

Install the renderer from npm:

```bash
npm install helios-web
```

Most applications also create or load graph data with `helios-network`:

```bash
npm install helios-web helios-network
```

The npm package includes TypeScript declarations for editor completion and type checking. Settings accept strings and their [named constants](./docs/option-values.md).

If you use Vite, exclude both Helios packages from dependency prebundling in
`vite.config.js` so the dev server resolves worker scripts relative to the
installed packages.

```js
import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: { exclude: ['helios-web', 'helios-network'] },
});
```

## Basic Usage

Create an element for the renderer:

```html
<div id="app" style="width: 100%; height: 600px;"></div>
<script type="module" src="./main.js"></script>
```

Then create a network and pass it to Helios:

```js
import HeliosNetwork from 'helios-network';
import { Helios } from 'helios-web';

const network = await HeliosNetwork.create({ directed: false });

const nodes = network.addNodes(8);
network.addEdges([
  [nodes[0], nodes[1]], [nodes[1], nodes[2]], [nodes[2], nodes[3]],
  [nodes[3], nodes[4]], [nodes[4], nodes[5]], [nodes[5], nodes[6]],
  [nodes[6], nodes[7]], [nodes[7], nodes[0]], [nodes[0], nodes[4]],
]);

const helios = new Helios(network, {
  container: document.querySelector('#app'),
});

await helios.ready;
helios.frameNetwork({ animate: false });
```

## The interface

Without a `ui` option, as above, Helios shows its interface over the graph: the
`studio` preset of the library `helios-web/ui`, with a navigation rail, docks for
the panels and a canvas toolbar. `ui: false` shows the graph alone, and
`ui: { preset: 'viewer' }` the canvas toolbar only. The interface is
`helios.ui` once `helios.ready` resolves:

```js
const helios = new Helios(network, {
  container: document.querySelector('#app'),
  ui: { preset: 'studio', theme: 'dark' },
});
await helios.ready;
helios.ui.open('mapping', { tab: 'nodes' });
```

With **Move nodes** active, the arrow turns into an open hand over a node.
Set `interactionCursors: { moveNodes: 'default', hoverMoveNode: 'move' }` in the
`Helios` constructor to customize these cursors, or `interactionCursors: false`
to keep the host page's cursors. See [graph cursors](docs/network-editing.md#graph-cursors).

Click **−** beside the close button to minimize a panel to its header.
Click **+** or select the panel in the navigation rail to restore it. Its tab, size and pin stay as you left them.

In Mapping & style, the eye beside search reveals Index and hidden attributes.
With the eye off, each connected attribute stays visible until its last cable is removed.
The [mapping board and channel editor](docs/ui/spec/10_editors.md#4-heliosmappingboard)
share that choice for each scope. For a standalone editor, set
`editor.internal = true` to include underscore-prefixed sources.

In **Mapping & style → Edges**, fields marked **Node ·** read values from the
nodes at the ends of each edge. Click **Separate edge ends** beside the eye
to map color, width and opacity independently. Folding the controls keeps
both assignments. Choosing a new shared source replaces the pair.

In **Network data → Attributes**, select a row to read its description or
write one while **Editable network** is on. Select it again or click elsewhere to clear the selection.
Descriptions are optional and saved in the network. Standalone
[`HeliosAttributeList`](docs/ui/spec/09_data_and_charts.md#7-heliosattributelist)
instances can opt in with `inlineDescriptions: true`.

The [Inspector grid](docs/ui/spec/09_data_and_charts.md#8-heliosinspectorgrid)
accepts controls with `slot="actions"` beside the selection heading. The
built-in Inspector uses this space for Select and Deselect.

Numeric filters, selection rules and mapping domains share an
[interactive histogram](docs/ui/spec/03_controls.md#11-heliosinterval).
Drag across the bars to set a range, drag either boundary to adjust it, or
slide the highlighted rail to move both ends. Histogram options change bin
count and axis scale while keeping the original data values. **Square (x²)**
expands the spacing between large magnitudes and preserves the sign of
negative values. Choose Log for
a positive range or Symmetric log for ranges that include zero. Bar heights
show probability density per original data unit.

In Analyze, press the action at the right of a metric to run or stop it
without opening its options. Select the metric name under Result to see the
statistics and timing.

The package has two entries. `helios-web` is the engine; it also re-exports
`HeliosUI` and the other interface names 0.12 exported. `helios-web/ui` is the
interface library: the workspace, the panels and every component, for an
interface you build yourself or for single controls on any page. The 0.12
interface API is kept as a deprecated layer until 1.0.

- [The interface](docs/UI.md) and its [guides](docs/ui/README.md)
- [Migrating from 0.12](docs/ui/migrating.md)

Workspace → Import accepts separate node and edge tables by drop or file picker.
The exported `TABLE_FILE_ACCEPT` includes CSV, TSV, text, Parquet and Feather V2
(Arrow IPC). Generate previews seven built-in models, including Erdős–Rényi, with a sample of up to 500 nodes. The picker shows a topology icon and a short code for each model.

On a supported headset, open **Scene & effects → Camera** and choose **Enter VR**
or **Enter AR**. [WebXR controls and embedding](docs/UI.md#webxr) covers picking,
moving, rotating and scaling the live graph and calling `helios.enterXR()` from your own button.

Deploy all six ES files together.
`dist/helios-web.es.js`, `dist/helios-web-ui.es.js` (the entry
`helios-web/ui`), `dist/helios-web-ui-base.es.js`,
`dist/helios-web-ui-network.es.js`, `dist/helios-web-ui-tables.es.js` and
`dist/helios-web-xr.es.js`. The last two load on demand for binary tables
and immersive sessions. The UMD build is the
single file `dist/helios-web.umd.cjs` (global `HeliosWeb`).

## Documentation

The maintained documentation lives at <https://heliosweb.io/docs/>. Start with:

- Getting started: <https://heliosweb.io/docs/getting-started/>
- Examples: <https://heliosweb.io/docs/examples/>
- [Network editing, area selection, and graph cursors](docs/network-editing.md)
- [Edge routing and self-loops](./docs/README.md#parallel-edges)
- API reference: <https://heliosweb.io/docs/api/>
- Persistence: <https://heliosweb.io/docs/guides/persistence/>
- [Mappers and colormaps](docs/MAPPERS.md)
- [Mapping node attributes to edge endpoints](docs/MAPPERS.md#read-node-values-at-edge-endpoints)
- [Mapping label appearance](docs/MAPPERS.md#label-appearance)
- [Mapping node shapes](docs/README.md#node-shapes)
- [Mapping edge styles](docs/README.md#straight-edge-styles)
- [Highlighting incoming and outgoing edges](docs/states.md#highlight-outgoing-or-incoming-edges)
- [Routing directed and parallel edges](docs/README.md#parallel-edges)
- [Calculate metrics and check whether results are current](docs/ui/spec/11_views_project_and_data.md#5-analyze-view-analyze)
- [Name figure and network exports and control the preview](docs/ui/spec/12_views_appearance_and_output.md#5-export-view-export)
- [Export editable SVG, hybrid SVG, or PNG](docs/figure-export.md)
- [Renderer settings](docs/README.md#renderer-convenience-accessors)
- [Release notes](CHANGES.md)

## Development

```bash
npm install
npm run dev
npm run build
npm test
```

Useful browser checks:

```bash
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:webgpu
```

- Rendering optimization: [implementation plan](docs/rendering-optimization-plan.md) and [before/after benchmarks](scripts/performance/README.md)
- [Shader preparation and benchmarks](docs/shader-variant-optimization-results-2026-10-31.md)

## Citing

If you use Helios Web in academic work, include the version and release year
in your citation.

```bibtex
@software{helios_web,
  title = {Helios Web: WebGPU/WebGL Network Visualization},
  author = {Silva, Filipi Nascimento},
  url = {https://github.com/filipinascimento/helios-web}
}
```

## License

MIT
