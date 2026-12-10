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

## Documentation

The maintained documentation lives at <https://heliosweb.io/docs/>. Start with:

- Getting started: <https://heliosweb.io/docs/getting-started/>
- Examples: <https://heliosweb.io/docs/examples/>
- [Edit and inspect networks, and select nodes by area](docs/network-editing.md)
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
