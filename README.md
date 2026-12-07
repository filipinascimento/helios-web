<p align="center">
  <a href="https://heliosweb.io/">
    <img src="./media/helios_logo.svg" alt="Helios Web" width="360">
  </a>
</p>

# Helios Web

Helios Web is the browser visualization package for Helios. It connects the
`helios-network` WebAssembly graph store to an interactive renderer that prefers
WebGPU and falls back to WebGL2.

It is designed for large, dynamic network visualization in real applications:
the hosted app, custom browser tools, documentation examples, notebooks, and
desktop or CLI-driven workflows all use the same renderer package.

Fresh views label selected nodes and show names on hover. Set `labels: { mode: 'auto' }` when you also want labels across the graph.

Helios Web is the successor to
[Networks 3D](https://github.com/filipinascimento/Networks3D/) and
[Networks Web](https://github.com/filipinascimento/networks/).

Selected nodes darken on light canvases and brighten on dark canvases. Highlights
and hover use progressively subtler changes to the mapped color. The same rule
applies to edges. See [interaction styles](docs/states.md#styling-state-in-shaders).

On a Mac trackpad, scroll with two fingers or pinch over the graph to zoom.
Spreading your fingers zooms in. In 2D the point under the cursor stays in place.

Labels prefer selected nodes, then highlighted nodes, then ordinary nodes.
Hovered and selected labels default to bold and 2pt larger; highlighted labels
default to bold at the original size. Customize or remove these inherited style
overrides with `helios.labels({ hoverStyle, selectedStyle, highlightedStyle })`;
see [label configuration](docs/README.md).

## Links

- Website: <https://heliosweb.io/>
- App: <https://heliosweb.io/app/>
- Documentation: <https://heliosweb.io/docs/>
- Examples: <https://heliosweb.io/docs/examples/>
- API reference: <https://heliosweb.io/docs/api/>
- npm package: <https://www.npmjs.com/package/helios-web>
- Rendering optimization: [implementation plan](docs/rendering-optimization-plan.md) and [before/after benchmarks](scripts/performance/README.md)

Weighted transparency keeps its unclamped accumulated weight in color alpha.
The logical `render.weighted.webgpu.weight` diagnostic is an alias of
`render.weighted.webgpu.color` (`channel: 'a'`), not a separate allocation;
see the [GPU resource inventory](docs/webgpu-storage-buffers.md).

## Install

Install the renderer from npm:

```bash
npm install helios-web
```

Most applications also create or load graph data with `helios-network`:

```bash
npm install helios-web@^0.11.0 helios-network@^0.11.0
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

Listen for node hover entry and exit independently without enabling the UI:

```js
import { EVENTS } from 'helios-web';

helios.on(EVENTS.NODE_HOVER_IN, ({ detail }) => {
  console.log('entered node', detail.index);
});

helios.on(EVENTS.NODE_HOVER_OUT, ({ detail }) => {
  console.log('left node', detail.index);
});
```

The existing `EVENTS.NODE_HOVER` event remains available for listeners that
prefer one callback and a `detail.state` value of `in` or `out`.

The full app at <https://heliosweb.io/app/> starts with a 10k-node
Watts-Strogatz network and includes the standard panels for layout, mappers,
filters, export, persistence, and interaction.

## Documentation

The maintained documentation lives at <https://heliosweb.io/docs/>. Start with:

- Getting started: <https://heliosweb.io/docs/getting-started/>
- Examples: <https://heliosweb.io/docs/examples/>
- API reference: <https://heliosweb.io/docs/api/>
- Persistence: <https://heliosweb.io/docs/guides/persistence/>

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

## Citing

If you use Helios Web in academic work, please cite the software release you
used. A formal archived citation will be added for the 0.10 release train.

```bibtex
@software{helios_web,
  title = {Helios Web: WebGPU/WebGL Network Visualization},
  author = {Silva, Filipi Nascimento},
  url = {https://github.com/filipinascimento/helios-web},
  version = {0.10.0},
  year = {2026}
}
```

## Selective shader preparation

Rendering compiles the shader variants it needs. After a graph frame has rendered
with the desired camera, mappers and rendering settings, an application can prepare
its likely next edge geometry explicitly:

```js
await helios.prewarm({ edgeGeometries: ['line'] });
helios.renderer.setEdgeRenderingMode('line');
helios.requestRender();
```

`edgeGeometries` accepts at most two entries, `line` and `quad`. Preparation uses
the current rendered configuration and enabled color/weighted/AO edge roles;
it does not change settings or prepare different camera/shading/mapper settings.
WebGPU uses asynchronous pipeline creation. WebGL compiles during this explicit
call. Identical pending requests coalesce; await a request before starting a
different one. Compilation errors and invalidated configurations reject the
promise. Without explicit preparation, required variants compile synchronously
before their draws, preserving complete requested settings.

Calling `prewarm()` without options retains its mapper-preparation behavior,
including use before the first render. Shader preparation requires an already
rendered frame. See [the shader variant report](docs/shader-variant-optimization-results-2026-10-31.md)
for validation, timing scope and cache lifetime.

## License

MIT
