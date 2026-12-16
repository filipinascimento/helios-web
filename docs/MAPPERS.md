# Mappers and Colormaps

Visual mappings convert your graph attributes into colors, sizes, widths, and opacities. Helios ships flexible mapper utilities plus a library of colormaps so you can get sensible visuals without hand-tuning every value.

In the Mappers panel, the four icons switch between Nodes, Edges, Labels, and Density. Hover over an icon or focus it with the keyboard to see its name in a small tooltip above it when space allows.

## Quick start

```js
import {
  DEFAULT_NODE_COLORMAP,
  Mapper,
  createColormapScale,
  colormaps,
  colormapToScheme,
} from 'helios-web';

// Continuous values → RGBA via a perceptual colormap
const nodeColor = createColormapScale(DEFAULT_NODE_COLORMAP, { domain: [0, 1], alpha: 1 });
mapper.channel('color').from('weight').transform((v) => nodeColor(v ?? 0)).done();

// Size from the same attribute
mapper.channel('size').from('weight').linear([0, 1], [1, 5]).done();

// Categorical palette built from a continuous colormap
const palette = colormapToScheme(colormaps.cmasher.cmasher_amber, 8);
mapper.channel('color').categorical(['A', 'B', 'C'], palette).done();
```

Available channels include `color`, `size`, `width`, and `opacity` on both node and edge mappers. Each channel supports either a constant value, a scale/transform function, or a colormap.

Mapper-driven visuals allocate attribute buffers on demand. Channels in constant mode use uniforms and won’t create per-node/edge attributes unless another mapper needs them. Once created, buffers are kept around even if you switch back to constants.

## Colormap nicknames

You can omit the D3 prefix when passing a name to a mapper or scale. For example, `viridis`, `magma`, and `plasma` select continuous ramps, and `tableau10` selects the Tableau categorical palette. Names ignore case. If D3 provides both forms, `blues` selects the continuous `interpolateBlues` ramp. Use `schemeBlues` for its discrete steps.

```js
helios.nodeMapper.channel('color').from('visits')
  .colormap('viridis', { domain: [20, 90], clamp: true }).done();
```

## Label appearance

In **Mappers → Labels**, pick a channel, choose a node attribute, edit its scale or category assignments, and click **Apply**. Choose **Label settings** and apply to restore the shared value. Label visibility and the attribute used as the text are set separately in the label controls.

For a network with a numeric `degree` attribute, give higher-degree nodes larger labels:

```js
helios.labels({ mode: 'auto' });
helios.labelMapper.channel('size').from('degree').linear([0, 40], [10, 24]).done();
```

Add color using a string attribute called `group`. For an attribute stored as a Helios category, use its category IDs in the domain. The panel displays the corresponding names.

```js
helios.labelMapper.channel('color').from('group')
  .categorical(['A', 'B'], ['#16807a', '#bb5500']).default('#777777').done();
```

To match the node fill, choose **Node color** as the source for **Text color** or **Outline color**. Each label follows its node’s base color, including alpha, whenever the node color mapping changes. Set a positive outline width to see the outline.

```js
helios.labelMapper.channel('outlineColor').from('color').passthrough().done();
```

Use `channel('color')` in the same example to color the text itself.

For a readable outline across a palette, choose **Contrast with text color** for **Outline color**. Dark labels get a white outline and light labels get a black one. The choice follows the final text fill, including a mapped node color or a selection or hover override. An explicit outline in a state override takes precedence. The outline is opaque even when the fill is translucent.

```js
helios.labelMapper.channel('outlineColor').constant('auto-contrast').done();
```

You can also use `helios.labels({ outlineColor: 'auto-contrast' })` as the shared label setting. Both forms accept `LabelOutlineColor.AutoContrast`.

| Channel | Output |
| --- | --- |
| `size` | Base font size in CSS pixels, multiplied by the shared font size scale |
| `weight` | CSS font weight, such as `400`, `600`, or `'bold'` |
| `style` | `'normal'` or `'italic'` |
| `color` | Text fill color |
| `outline` | Text outline width in CSS pixels |
| `outlineColor` | Text outline color |

For percentile-based sizing, supply a node attribute containing the precomputed rank. The font family is shared. Hover, selection and highlight overrides apply after the mapping. Helios measures the resulting text before placing it, and uses the same styles in PNG and SVG. To remove a mapping, use `.constant(null).done()` on that channel. To show a legend for a categorical or continuous label color scale, use `helios.legends({ enabled: true, showLabelColor: true })`.

## Colormap helpers

- `createColormapScale(nameOrFn, { domain, clamp = true, alpha })` – returns a function mapping numeric values to `[r,g,b,a]` in 0–1 space. Accepts any built-in colormap key (CET, cmasher, helios, d3-scale-chromatic) or a custom interpolator function. `clamp` can be a boolean or `{ min, max }` for one-sided clamping (unclamped values return `undefined`).
- `colormapToScheme(colormap, count)` – samples a colormap into a categorical palette of `count` colors.
- `colormaps` – registry of available colormaps, including `colormaps.cmasher`, `colormaps.cet`, `colormaps.helios`, d3 variants like `colormaps.d3.interpolateTurbo`, and `colormaps.custom` for the ones you add.
- `registerColormap(key, colors, { replace, isScheme })` – adds a colormap under a name of your own, so that a mapper configuration, `helios.density({ colormap })` and the palette pickers of the interface can name it. `colors` is a function from 0–1 to a colour (a ramp, used as it is), a list of colours (a categorical scheme; with `isScheme: false` a ramp blended smoothly through the list), or a descriptor with `colors` or `interpolate`. A name in use throws unless `replace` is true. The call returns a function that removes the colormap again and gives back the one it replaced.

```js
import { registerColormap } from 'helios-web';

const remove = registerColormap('lab:heat', (t) => `hsl(${(1 - t) * 60}, 90%, ${20 + t * 50}%)`);
helios.density({ enabled: true, colormap: 'lab:heat' });
```

Tips:
- Set `domain` to your data min/max so the scale spans your range; leaving it at `[0,1]` assumes normalized inputs.
- Use `alpha` to enforce a uniform opacity while keeping RGB from the colormap.
- For discrete categories, prefer `colormapToScheme` to avoid banding from continuous ramps.
- The default node color mapper uses `CET_L08-NeonBurst`; the alias `CET: L08-NeonBurst` resolves to the same built-in ramp.

If you’re using `HeliosUI`, the Mappers panel includes a searchable colormap picker with thumbnail previews to make it easier to browse ramps.

Note: mapper configs that rely on arbitrary JavaScript functions (for example `.transform((v) => ...)` or `.scale((v) => ...)`) are not safely serializable. Persistence stores declarative mappings (`constant`, `passthrough`, `linear`, `categorical`, `colormap`, `nodeAttribute`, `nodeToEdge` and `edgeEndpoints`) plus built-in transforms through `transformType`/`transformPower`. Fully custom function channels are marked as unsupported in the serialized snapshot and restore to the existing/default channel instead of being replayed as a partial mapper.

## Read node values at edge endpoints

Edges inherit their endpoint colors by default. To color both ends from the source node, use:

```js
helios.edgeMapper.channel('color').nodeAttribute('color', 'source').done();
```

Use `'destination'` for the target or `'both'` to sample each end independently. For a custom attribute, color takes a four-component Float (RGBA). Width, opacity and endpoint size take a single Float. The shader reads these values by node ID, so changing a node value also updates the edges that use it after the usual buffer version bump and redraw.

For separate mappings, use **Mapping & style → Edges → Separate edge ends** or set an `edgeEndpoints` channel. For example, this maps the starting width from a node score and takes the ending width from an edge attribute.

```js
helios.behavior.mappers.setChannelConfig('edge', 'width', {
  type: 'edgeEndpoints',
  value: {
    source: { type: 'linear', nodeAttribute: 'score', attributes: 'score', domain: [0, 1], range: [1, 5] },
    target: { type: 'passthrough', attributes: 'weight' },
  },
});
```

Color, width and opacity accept a pair of child mappings or a single `value.both` mapping. Use `nodeAttribute` to identify a node input for a scale or categories. Each end reads its corresponding node by default. These mappings evaluate into the existing edge buffers when inputs change. A shared direct `nodeAttribute` still reads the node buffer in the shader. The direct path does not support per-edge JavaScript transforms.

## Edge opacity and line style

RGBA colors already carry alpha. To vary transparency through the color mapping alone, set the edge opacity channel to a constant of 1. Helios then omits the mapped opacity binding. An independent opacity mapping multiplies color alpha and can use a different source at each end of the edge.

Solid, dashed and arrow styles can share the existing edge state word. Apply the decoration flags to your groups of edge IDs as shown in [Straight-edge styles](README.md#straight-edge-styles).

## Categorical mapping

Categorical channels map discrete attribute values to a fixed palette.
The range is not repeated: if a domain entry has no matching range entry, the
channel uses `defaultValue` instead. UI legends label that fallback as
`Others`.

`helios-web` also includes a built-in `category18` categorical palette for
community- or cluster-style labeling.

```js
mapper.channel('color').categorical(['A', 'B', 'C'], ['#ff6b6bff', '#4dabf7ff', '#51cf66ff']).done();
```

You can also set a categorical channel via config objects (useful for serialization):

```js
mapper.setChannel('color', {
	attributes: 'community',
	type: 'categorical',
	domain: [0, 1, 2],
	range: ['#ff6b6bff', '#4dabf7ff', '#51cf66ff'],
	defaultValue: '#888888ff',
	meta: {
		categorical: {
			sortOrder: 'frequency',
			maxCategories: null,
			palette: 'cmasher:ember',
			preferScheme: true,
		},
	},
});
```

If the source attribute was created from strings, categorize it on the network
before applying the mapper. Categorization replaces the string storage with
numeric category IDs and keeps the original labels in the attribute's category
dictionary. The mapper `domain` must contain those IDs, not the original label
strings:

```js
network.nodeAttribute('group', ['Biology', 'Physics', 'Biology'], { type: 'string' });
network.categorizeNodeAttribute('group', { sortOrder: 'alphabetical' });

const colorsByLabel = new Map([
  ['Biology', '#51cf66ff'],
  ['Physics', '#4dabf7ff'],
]);
const entries = network.getNodeAttributeCategoryDictionary('group').entries;

helios.behavior.mappers.setChannelConfig('node', 'color', {
  type: 'categorical',
  attributes: 'group',
  domain: entries.map(({ id }) => id),
  range: entries.map(({ label }) => colorsByLabel.get(label) ?? '#888888ff'),
  defaultValue: '#888888ff',
});
```

Call `setChannelConfig(...)` after `await helios.ready`; no UI panel or timeout
is required. The Mappers panel's **Convert to categorical** button performs the
same network conversion interactively. See the complete
[UI-free categorical colors example](examples/categorical-colors-no-ui/).

In `HeliosUI`, the Mappers panel provides:

- Source-first mapper editing: choose the attribute/source first, then choose from compatible mapper types for that source and visual channel.
- A `Special sources` group for fixed values, generated indices, and layout positions without exposing internal source tokens.
- Attribute selection for categorical fields (including string attributes that can be converted to categorical).
- Sorting by frequency, alphabetical, natural, or manual order.
- Palette selection (with scheme preference) and optional max category limits. The default categorical palette is `category18`; by default the UI uses its 18 colors once and routes overflow categories to the mapper default value shown as `Others`.
- Manual color edits and category reordering.

## Built-in transforms

Mapper channels support `transformType` for common pre-transforms (`log`, `log1p`, `logit`, `power`). Use `transformType: 'percentile'` (or `'quantile'`) to rank values across the current attribute buffer into a 0–1 range before scaling.

## Example: Basic demo node colors

The bundled main app (`docs/app/main.js`) uses Helios internal mapper defaults unless you explicitly change mapper settings through the API or UI. Keep the default renderer path unless you are intentionally comparing backends; for fallback-specific checks, pass `?renderer=webgl`. Compare edge transparency modes with `?edgeTransparency=alpha` or another explicit mode only when you need to isolate that behavior.

## When things look flat

- Clamp/normalize your data before mapping; out-of-range values compress to the ends of the colormap.
- Try a diverging map (e.g., `d3:interpolatePiYG`) when you have values centered around zero.
- Increase size/width ranges if colors alone aren’t perceptible.

For more end-to-end context, see the example README in `docs/app/README.md`.
