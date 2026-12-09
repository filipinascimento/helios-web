# Export a figure

Open **Data → Figure**, choose **SVG**, then choose the content. Automatic uses editable vectors for a 2D network with up to 10,000 visible nodes and edges combined. It uses a rendered graph image for larger networks and for 3D views. Filter a network to export just the visible graph.

The preview holds its last image while you pan, zoom or adjust a control, then refreshes after you pause. While a layout runs unattended, it refreshes at most once every five seconds.

Choose **Editable vectors** to open individual nodes and edges in a vector editor. The file retains the node contours, curves, self-loops, arrowheads and dash patterns. Each graph element has a `data-node-id` or `data-edge-id` attribute with its network ID. Enable **Labels** or **Legends** to include them. Zooming or resizing the exported figure preserves the geometry.

Hover over or focus the warning triangle beside **SVG content** to see the active effects that editable SVG cannot reproduce, such as a density field, node or edge lighting, ambient occlusion, a GPU blend mode, or a custom render layer. You can still export the editable geometry.

Choose **Image with vector overlays** when the figure needs the appearance of the GPU rendering, including shading, density and transparency effects. The graph is one image at the requested raster resolution. Labels and legend text remain editable. Full vector export is available in 3D too. It draws from back to front and splits sloping edges into depth-ordered sections, so the same edge can pass behind one node and in front of another. The sections reference one editable edge and share its dash pattern and gradient. Closely spaced crossings, sphere surfaces and translucent overlaps can still differ from the live rendering. A large full-vector file can take time to open or edit.

```js
// Use the current view and choose the representation automatically.
await helios.exportFigure({ format: 'svg', includeLabels: true });

// Request editable paths explicitly, including for a 3D view.
const svg = await helios.exportFigureBlob({ format: 'svg', svgMode: 'vector' });
```

Use `svgMode: 'hybrid'` to request a rendered graph image in SVG. The same options accept `FigureSvgMode.Auto`, `FigureSvgMode.Vector` and `FigureSvgMode.Hybrid` from `helios-web`. Export reads the current view and can run while the layout is moving.
