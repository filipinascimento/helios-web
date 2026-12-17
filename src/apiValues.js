// Named spellings for public options. Each value is also accepted as a plain string.

/** @typedef {(typeof AreaSelectionTool)[keyof typeof AreaSelectionTool]} AreaSelectionTool */
/**
 * Pointer gesture selected by the selection behavior. Off leaves camera gestures active.
 * @remarks
 * - `AreaSelectionTool.Off` = `'off'`
 * - `AreaSelectionTool.Rectangle` = `'rectangle'`
 * - `AreaSelectionTool.Lasso` = `'lasso'`
 * @public
 * @apiSection Constants
 */
export const AreaSelectionTool = Object.freeze({ Off: 'off', Rectangle: 'rectangle', Lasso: 'lasso' });

/** @typedef {(typeof SelectedEdgeDirection)[keyof typeof SelectedEdgeDirection]} SelectedEdgeDirection */
/**
 * Which edges inherit the selected style from their endpoints on directed networks.
 * Both is the default. Outgoing tests the source node and Incoming tests the target.
 * @remarks
 * - `SelectedEdgeDirection.Both` = `'both'`
 * - `SelectedEdgeDirection.Outgoing` = `'outgoing'`
 * - `SelectedEdgeDirection.Incoming` = `'incoming'`
 * @public
 * @apiSection Constants
 */
export const SelectedEdgeDirection = Object.freeze({ Both: 'both', Outgoing: 'outgoing', Incoming: 'incoming' });

/** @typedef {(typeof EdgeArrowHead)[keyof typeof EdgeArrowHead]} EdgeArrowHead */
/**
 * Shape at the target end of every arrow. Set it with `helios.edgeArrowHead()`.
 * @public
 * @apiSection Constants
 * @remarks
 * - `EdgeArrowHead.Triangle` = `'triangle'`
 * - `EdgeArrowHead.Diamond` = `'diamond'`
 * - `EdgeArrowHead.Bar` = `'bar'`
 */
export const EdgeArrowHead = Object.freeze({
  Triangle: 'triangle',
  Diamond: 'diamond',
  Bar: 'bar',
});

/** @typedef {(typeof NodeShape)[keyof typeof NodeShape]} NodeShape */
/**
 * Contour for rendered nodes. Use `ById` to cycle through the seven shapes by node ID.
 * @public
 * @apiSection Constants
 * @remarks
 * - `NodeShape.Circle` = `'circle'`
 * - `NodeShape.Square` = `'square'`
 * - `NodeShape.Diamond` = `'diamond'`
 * - `NodeShape.Triangle` = `'triangle'`
 * - `NodeShape.Cross` = `'cross'`
 * - `NodeShape.Star` = `'star'`
 * - `NodeShape.Wye` = `'wye'`
 * - `NodeShape.ById` = `'by-id'`
 */
export const NodeShape = Object.freeze({
  Circle: 'circle',
  Square: 'square',
  Diamond: 'diamond',
  Triangle: 'triangle',
  Cross: 'cross',
  Star: 'star',
  Wye: 'wye',
  ById: 'by-id',
});

/** @typedef {(typeof EdgeDecoration)[keyof typeof EdgeDecoration]} EdgeDecoration */
/**
 * Shaft and arrow style for straight edges. Use `ById` to cycle styles, or `StateBits` to assign dashed and arrow flags per edge.
 * @public
 * @apiSection Constants
 * @remarks
 * - `EdgeDecoration.Solid` = `'solid'`
 * - `EdgeDecoration.Dashed` = `'dashed'`
 * - `EdgeDecoration.Arrow` = `'arrow'`
 * - `EdgeDecoration.DashedArrow` = `'dashed-arrow'`
 * - `EdgeDecoration.ById` = `'by-id'`
 * - `EdgeDecoration.StateBits` = `'state-bits'`
 */
export const EdgeDecoration = Object.freeze({
  Solid: 'solid',
  Dashed: 'dashed',
  Arrow: 'arrow',
  DashedArrow: 'dashed-arrow',
  ById: 'by-id',
  StateBits: 'state-bits',
});

/** @typedef {(typeof EdgeRouting)[keyof typeof EdgeRouting]} EdgeRouting */
/**
 * Parallel-edge routing modes for helios.edgeRouting(). Accepts the same strings directly.
 * @remarks
 * - `EdgeRouting.Off` = `'off'`
 * - `EdgeRouting.Offset` = `'offset'`
 * - `EdgeRouting.Curved` = `'curved'`
 * - `EdgeRouting.Clockwise` = `'clockwise'` (every directed edge bends clockwise in the view)
 * @public
 * @apiSection Constants
 */
export const EdgeRouting = Object.freeze({ Off: 'off', Offset: 'offset', Curved: 'curved', Clockwise: 'clockwise' });

/** @typedef {(typeof EdgeGeometry)[keyof typeof EdgeGeometry]} EdgeGeometry */
/**
 * Edge geometry to prepare with `helios.prewarm({ edgeGeometries })`. Quads can carry width, dashes and heads.
 * @public
 * @apiSection Constants
 * @remarks
 * - `EdgeGeometry.Line` = `'line'`
 * - `EdgeGeometry.Quad` = `'quad'`
 */
export const EdgeGeometry = Object.freeze({
  Line: 'line',
  Quad: 'quad',
});

/** @typedef {(typeof EdgeTransparencyMode)[keyof typeof EdgeTransparencyMode]} EdgeTransparencyMode */
/**
 * Compositing mode for overlapping edges, selected with `helios.edgeTransparencyMode()`.
 * @public
 * @apiSection Constants
 * @remarks
 * - `EdgeTransparencyMode.Alpha` = `'alpha'`
 * - `EdgeTransparencyMode.Weighted` = `'weighted'`
 * - `EdgeTransparencyMode.Additive` = `'additive'`
 * - `EdgeTransparencyMode.Screen` = `'screen'`
 * - `EdgeTransparencyMode.Max` = `'max'`
 * - `EdgeTransparencyMode.AdditiveNormalized` = `'additive-normalized'`
 * - `EdgeTransparencyMode.AdditiveTonemapped` = `'additive-tonemapped'`
 * - `EdgeTransparencyMode.AdditiveNormalizedBright` = `'additive-normalized-bright'`
 */
export const EdgeTransparencyMode = Object.freeze({
  Alpha: 'alpha',
  Weighted: 'weighted',
  Additive: 'additive',
  Screen: 'screen',
  Max: 'max',
  AdditiveNormalized: 'additive-normalized',
  AdditiveTonemapped: 'additive-tonemapped',
  AdditiveNormalizedBright: 'additive-normalized-bright',
});

/** @typedef {(typeof HeliosMode)[keyof typeof HeliosMode]} HeliosMode */
/**
 * Dimension of the network view, passed as the constructor’s `mode` option or to `setMode()`.
 * @public
 * @apiSection Constants
 * @remarks
 * - `HeliosMode.TwoD` = `'2d'`
 * - `HeliosMode.ThreeD` = `'3d'`
 */
export const HeliosMode = Object.freeze({
  TwoD: '2d',
  ThreeD: '3d',
});

/** @typedef {(typeof XRMode)[keyof typeof XRMode]} XRMode */
/**
 * Immersive session mode for `helios.enterXR()`.
 * @public
 * @apiSection Constants
 * @remarks
 * - `XRMode.VR` = `'immersive-vr'` for a virtual scene.
 * - `XRMode.AR` = `'immersive-ar'` for a transparent background.
 */
export const XRMode = Object.freeze({ VR: 'immersive-vr', AR: 'immersive-ar' });

/** @typedef {(typeof RendererBackend)[keyof typeof RendererBackend]} RendererBackend */
/**
 * Rendering backend requested at construction. Auto lets Helios choose an available backend.
 * @public
 * @apiSection Constants
 * @remarks
 * - `RendererBackend.Auto` = `'auto'`
 * - `RendererBackend.WebGPU` = `'webgpu'`
 * - `RendererBackend.WebGL` = `'webgl'`
 */
export const RendererBackend = Object.freeze({
  Auto: 'auto',
  WebGPU: 'webgpu',
  WebGL: 'webgl',
});

/** @typedef {(typeof PowerPreference)[keyof typeof PowerPreference]} PowerPreference */
/**
 * Power preference to pass to the browser when Helios requests a graphics device.
 * @public
 * @apiSection Constants
 * @remarks
 * - `PowerPreference.HighPerformance` = `'high-performance'`
 * - `PowerPreference.LowPower` = `'low-power'`
 */
export const PowerPreference = Object.freeze({
  HighPerformance: 'high-performance',
  LowPower: 'low-power',
});

/** @typedef {(typeof CameraProjection)[keyof typeof CameraProjection]} CameraProjection */
/**
 * Projection for the camera pose. Orthographic preserves apparent size with distance.
 * @public
 * @apiSection Constants
 * @remarks
 * - `CameraProjection.Orthographic` = `'orthographic'`
 * - `CameraProjection.Perspective` = `'perspective'`
 */
export const CameraProjection = Object.freeze({
  Orthographic: 'orthographic',
  Perspective: 'perspective',
});

/** @typedef {(typeof LabelMode)[keyof typeof LabelMode]} LabelMode */
/**
 * Nodes eligible for labels. SelectedOnly labels selected nodes, Auto considers other visible nodes, and Off disables the regular labels.
 * @public
 * @apiSection Constants
 * @remarks
 * - `LabelMode.Off` = `'off'`
 * - `LabelMode.Auto` = `'auto'`
 * - `LabelMode.SelectedOnly` = `'selected-only'`
 */
export const LabelMode = Object.freeze({
  Off: 'off',
  Auto: 'auto',
  SelectedOnly: 'selected-only',
});

/** @typedef {(typeof LabelMapperChannel)[keyof typeof LabelMapperChannel]} LabelMapperChannel */
/**
 * Appearance channels for `helios.labelMapper.channel(...)`. A size or outline
 * width is expressed in CSS pixels. Each value also works as a plain string.
 * @public
 * @apiSection Constants
 * @remarks
 * - `LabelMapperChannel.Color` = `'color'`
 * - `LabelMapperChannel.Size` = `'size'`
 * - `LabelMapperChannel.Weight` = `'weight'`
 * - `LabelMapperChannel.Style` = `'style'`
 * - `LabelMapperChannel.Outline` = `'outline'`
 * - `LabelMapperChannel.OutlineColor` = `'outlineColor'`
 */
export const LabelMapperChannel = Object.freeze({
  Color: 'color', Size: 'size', Weight: 'weight', Style: 'style',
  Outline: 'outline', OutlineColor: 'outlineColor',
});

/** @typedef {(typeof LabelOutlineColor)[keyof typeof LabelOutlineColor]} LabelOutlineColor */
/**
 * Automatic outline color for label settings, state overrides and the outlineColor mapper.
 * @public
 * @apiSection Constants
 * @remarks
 * - `LabelOutlineColor.AutoContrast` = `'auto-contrast'` chooses black or white from the final text fill.
 */
export const LabelOutlineColor = Object.freeze({ AutoContrast: 'auto-contrast' });

/** @typedef {(typeof LabelFontStyle)[keyof typeof LabelFontStyle]} LabelFontStyle */
/**
 * CSS slants supported by the label style channel.
 * @public
 * @apiSection Constants
 * @remarks
 * - `LabelFontStyle.Normal` = `'normal'`
 * - `LabelFontStyle.Italic` = `'italic'`
 */
export const LabelFontStyle = Object.freeze({ Normal: 'normal', Italic: 'italic' });

/** @typedef {(typeof LabelPreset)[keyof typeof LabelPreset]} LabelPreset */
/**
 * Preset for label stability or responsiveness. Use it in the options passed to `helios.labels()`.
 * @public
 * @apiSection Constants
 * @remarks
 * - `LabelPreset.Stable` = `'stable'`
 * - `LabelPreset.Balanced` = `'balanced'`
 * - `LabelPreset.Responsive` = `'responsive'`
 */
export const LabelPreset = Object.freeze({
  Stable: 'stable',
  Balanced: 'balanced',
  Responsive: 'responsive',
});

/** @typedef {(typeof DensityInteractionFilter)[keyof typeof DensityInteractionFilter]} DensityInteractionFilter */
/**
 * Interaction state used to choose which nodes contribute to a density overlay.
 * @public
 * @apiSection Constants
 * @remarks
 * - `DensityInteractionFilter.Auto` = `'auto'`
 * - `DensityInteractionFilter.Off` = `'off'`
 * - `DensityInteractionFilter.Selected` = `'selected'`
 * - `DensityInteractionFilter.Highlighted` = `'highlighted'`
 * - `DensityInteractionFilter.SelectedOrHighlighted` = `'selected-or-highlighted'`
 */
export const DensityInteractionFilter = Object.freeze({
  Auto: 'auto',
  Off: 'off',
  Selected: 'selected',
  Highlighted: 'highlighted',
  SelectedOrHighlighted: 'selected-or-highlighted',
});

/** @typedef {(typeof DensityComparisonMode)[keyof typeof DensityComparisonMode]} DensityComparisonMode */
/**
 * How a density field is compared with a second field.
 * @public
 * @apiSection Constants
 * @remarks
 * - `DensityComparisonMode.Difference` = `'difference'`
 * - `DensityComparisonMode.LogRatio` = `'logRatio'`
 */
export const DensityComparisonMode = Object.freeze({
  Difference: 'difference',
  LogRatio: 'logRatio',
});

/** @typedef {(typeof AmbientOcclusionMode)[keyof typeof AmbientOcclusionMode]} AmbientOcclusionMode */
/**
 * Screen-space ambient occlusion algorithm for shading the network.
 * @public
 * @apiSection Constants
 * @remarks
 * - `AmbientOcclusionMode.Fast` = `'fast'`
 * - `AmbientOcclusionMode.Smooth` = `'smooth'`
 */
export const AmbientOcclusionMode = Object.freeze({
  Fast: 'fast',
  Smooth: 'smooth',
});

/** @typedef {(typeof AmbientOcclusionQuality)[keyof typeof AmbientOcclusionQuality]} AmbientOcclusionQuality */
/**
 * Sampling quality for the ambient occlusion pass.
 * @public
 * @apiSection Constants
 * @remarks
 * - `AmbientOcclusionQuality.Low` = `'low'`
 * - `AmbientOcclusionQuality.Medium` = `'medium'`
 * - `AmbientOcclusionQuality.High` = `'high'`
 * - `AmbientOcclusionQuality.Ultra` = `'ultra'`
 */
export const AmbientOcclusionQuality = Object.freeze({
  Low: 'low',
  Medium: 'medium',
  High: 'high',
  Ultra: 'ultra',
});

/** @typedef {(typeof LayoutType)[keyof typeof LayoutType]} LayoutType */
/**
 * Built-in layout implementation. Static keeps node coordinates fixed.
 * @public
 * @apiSection Constants
 * @remarks
 * - `LayoutType.Static` = `'static'`
 * - `LayoutType.GpuForce` = `'gpu-force'`
 * - `LayoutType.D3Force3D` = `'d3force3d'`
 * - `LayoutType.WorkerForce3D` = `'worker:force3d'`
 * - `LayoutType.WorkerJitter` = `'worker:jitter'`
 */
export const LayoutType = Object.freeze({
  Static: 'static',
  GpuForce: 'gpu-force',
  D3Force3D: 'd3force3d',
  WorkerForce3D: 'worker:force3d',
  WorkerJitter: 'worker:jitter',
});

/** @typedef {(typeof ForceModel)[keyof typeof ForceModel]} ForceModel */
/**
 * Force model used by the GPU layout for ordinary networks or UMAP neighborhoods.
 * @public
 * @apiSection Constants
 * @remarks
 * - `ForceModel.Linear` = `'linear'`
 * - `ForceModel.UMAP` = `'umap'`
 */
export const ForceModel = Object.freeze({
  Linear: 'linear',
  UMAP: 'umap',
});

/** @typedef {(typeof InterpolationDurationMode)[keyof typeof InterpolationDurationMode]} InterpolationDurationMode */
/**
 * How the position interpolator chooses the duration of a transition between layout updates.
 * @public
 * @apiSection Constants
 * @remarks
 * - `InterpolationDurationMode.Fixed` = `'fixed'`
 * - `InterpolationDurationMode.Adaptive` = `'adaptive'`
 */
export const InterpolationDurationMode = Object.freeze({
  Fixed: 'fixed',
  Adaptive: 'adaptive',
});

/** @typedef {(typeof PositionSource)[keyof typeof PositionSource]} PositionSource */
/**
 * Where to read node positions, from the network attribute or the active position delegate.
 * @public
 * @apiSection Constants
 * @remarks
 * - `PositionSource.Network` = `'network'`
 * - `PositionSource.Delegate` = `'delegate'`
 */
export const PositionSource = Object.freeze({
  Network: 'network',
  Delegate: 'delegate',
});

/** @typedef {(typeof ElementScope)[keyof typeof ElementScope]} ElementScope */
/**
 * Graph element a mapper, filter or picking setting applies to.
 * @public
 * @apiSection Constants
 * @remarks
 * - `ElementScope.Node` = `'node'`
 * - `ElementScope.Edge` = `'edge'`
 */
export const ElementScope = Object.freeze({
  Node: 'node',
  Edge: 'edge',
});

/** @typedef {(typeof FilterScope)[keyof typeof FilterScope]} FilterScope */
/**
 * Whether a graph filter affects rendering alone or both rendering and layout.
 * @public
 * @apiSection Constants
 * @remarks
 * - `FilterScope.Render` = `'render'`
 * - `FilterScope.RenderAndLayout` = `'render+layout'`
 */
export const FilterScope = Object.freeze({
  Render: 'render',
  RenderAndLayout: 'render+layout',
});

/** @typedef {(typeof SelectionMode)[keyof typeof SelectionMode]} SelectionMode */
/**
 * How to combine node or edge IDs with the current selection.
 * @public
 * @apiSection Constants
 * @remarks
 * - `SelectionMode.Replace` = `'replace'`
 * - `SelectionMode.Add` = `'add'`
 * - `SelectionMode.Remove` = `'remove'`
 */
export const SelectionMode = Object.freeze({
  Replace: 'replace',
  Add: 'add',
  Remove: 'remove',
});

/** @typedef {(typeof StateUpdateMode)[keyof typeof StateUpdateMode]} StateUpdateMode */
/**
 * How `nodeState()` and `edgeState()` combine a bit mask with existing state bits.
 * @public
 * @apiSection Constants
 * @remarks
 * - `StateUpdateMode.Replace` = `'replace'`
 * - `StateUpdateMode.Add` = `'add'`
 * - `StateUpdateMode.Remove` = `'remove'`
 * - `StateUpdateMode.Toggle` = `'toggle'`
 */
export const StateUpdateMode = Object.freeze({
  Replace: 'replace',
  Add: 'add',
  Remove: 'remove',
  Toggle: 'toggle',
});

/** @typedef {(typeof MapperTransform)[keyof typeof MapperTransform]} MapperTransform */
/**
 * Built-in transform for numeric mapper inputs. Percentile and Quantile use the rank of the input.
 * @public
 * @apiSection Constants
 * @remarks
 * - `MapperTransform.Linear` = `'linear'`
 * - `MapperTransform.Log` = `'log'`
 * - `MapperTransform.Log1p` = `'log1p'`
 * - `MapperTransform.Logit` = `'logit'`
 * - `MapperTransform.Power` = `'power'`
 * - `MapperTransform.Percentile` = `'percentile'`
 * - `MapperTransform.Quantile` = `'quantile'`
 */
export const MapperTransform = Object.freeze({
  Linear: 'linear',
  Log: 'log',
  Log1p: 'log1p',
  Logit: 'logit',
  Power: 'power',
  Percentile: 'percentile',
  Quantile: 'quantile',
});

/** @typedef {(typeof LegendClickAction)[keyof typeof LegendClickAction]} LegendClickAction */
/**
 * Interaction triggered by clicking a categorical legend entry.
 * @public
 * @apiSection Constants
 * @remarks
 * - `LegendClickAction.Highlight` = `'highlight'`
 * - `LegendClickAction.Select` = `'select'`
 */
export const LegendClickAction = Object.freeze({
  Highlight: 'highlight',
  Select: 'select',
});

/** @typedef {(typeof LegendChannel)[keyof typeof LegendChannel]} LegendChannel */
/**
 * Visual channel used as a key in legend title and placement settings.
 * @public
 * @apiSection Constants
 * @remarks
 * - `LegendChannel.LabelColor` = `'labelColor'`
 * - `LegendChannel.NodeColor` = `'nodeColor'`
 * - `LegendChannel.Density` = `'density'`
 * - `LegendChannel.EdgeColor` = `'edgeColor'`
 * - `LegendChannel.NodeSize` = `'nodeSize'`
 * - `LegendChannel.EdgeWidth` = `'edgeWidth'`
 */
export const LegendChannel = Object.freeze({
  NodeColor: 'nodeColor',
  LabelColor: 'labelColor',
  Density: 'density',
  EdgeColor: 'edgeColor',
  NodeSize: 'nodeSize',
  EdgeWidth: 'edgeWidth',
});

/** @typedef {(typeof FigureFormat)[keyof typeof FigureFormat]} FigureFormat */
/**
 * Image format for figure export. SVG produces a vector figure.
 * @public
 * @apiSection Constants
 * @remarks
 * - `FigureFormat.PNG` = `'png'`
 * - `FigureFormat.JPEG` = `'jpeg'`
 * - `FigureFormat.WebP` = `'webp'`
 * - `FigureFormat.SVG` = `'svg'`
 */
export const FigureFormat = Object.freeze({
  PNG: 'png',
  JPEG: 'jpeg',
  WebP: 'webp',
  SVG: 'svg',
});

/** @typedef {(typeof FigurePreset)[keyof typeof FigurePreset]} FigurePreset */
/**
 * Built-in output size for figure export. Custom uses the supplied width and height.
 * @public
 * @apiSection Constants
 * @remarks
 * - `FigurePreset.Window` = `'window'`
 * - `FigurePreset.Window2x` = `'window@x2'`
 * - `FigurePreset.Window4x` = `'window@x4'`
 * - `FigurePreset.HD1080` = `'1080p'`
 * - `FigurePreset.UHD4K` = `'4k'`
 * - `FigurePreset.UHD8K` = `'8k'`
 * - `FigurePreset.Custom` = `'custom'`
 */
export const FigurePreset = Object.freeze({
  Window: 'window',
  Window2x: 'window@x2',
  Window4x: 'window@x4',
  HD1080: '1080p',
  UHD4K: '4k',
  UHD8K: '8k',
  Custom: 'custom',
});

/** @typedef {(typeof AlphaMode)[keyof typeof AlphaMode]} AlphaMode */
/**
 * How figure colors represent alpha during export.
 * @public
 * @apiSection Constants
 * @remarks
 * - `AlphaMode.Straight` = `'straight'`
 * - `AlphaMode.Premultiplied` = `'premultiplied'`
 */
export const AlphaMode = Object.freeze({
  Straight: 'straight',
  Premultiplied: 'premultiplied',
});

/** @typedef {(typeof NetworkFormat)[keyof typeof NetworkFormat]} NetworkFormat */
/**
 * Network file encoding accepted by the network loading API.
 * @public
 * @apiSection Constants
 * @remarks
 * - `NetworkFormat.BXNET` = `'bxnet'`
 * - `NetworkFormat.ZXNET` = `'zxnet'`
 * - `NetworkFormat.XNET` = `'xnet'`
 * - `NetworkFormat.GML` = `'gml'`
 * - `NetworkFormat.GT` = `'gt'`
 */
export const NetworkFormat = Object.freeze({
  BXNET: 'bxnet',
  ZXNET: 'zxnet',
  XNET: 'xnet',
  GML: 'gml',
  GT: 'gt',
});

/** @typedef {(typeof PortableNetworkOutputFormat)[keyof typeof PortableNetworkOutputFormat]} PortableNetworkOutputFormat */
/**
 * JavaScript representation to return when saving a network.
 * @public
 * @apiSection Constants
 * @remarks
 * - `PortableNetworkOutputFormat.Uint8Array` = `'uint8array'`
 * - `PortableNetworkOutputFormat.ArrayBuffer` = `'arraybuffer'`
 * - `PortableNetworkOutputFormat.Base64` = `'base64'`
 * - `PortableNetworkOutputFormat.Blob` = `'blob'`
 */
export const PortableNetworkOutputFormat = Object.freeze({
  Uint8Array: 'uint8array',
  ArrayBuffer: 'arraybuffer',
  Base64: 'base64',
  Blob: 'blob',
});

/** @typedef {(typeof ExportedStateFormat)[keyof typeof ExportedStateFormat]} ExportedStateFormat */
/**
 * Representation returned by visualization-state export.
 * @public
 * @apiSection Constants
 * @remarks
 * - `ExportedStateFormat.Object` = `'object'`
 * - `ExportedStateFormat.String` = `'string'`
 * - `ExportedStateFormat.Blob` = `'blob'`
 */
export const ExportedStateFormat = Object.freeze({
  Object: 'object',
  String: 'string',
  Blob: 'blob',
});

/** @typedef {(typeof StorageType)[keyof typeof StorageType]} StorageType */
/**
 * Storage backend requested in the Helios storage configuration.
 * @public
 * @apiSection Constants
 * @remarks
 * - `StorageType.Dummy` = `'dummy'`
 * - `StorageType.Memory` = `'memory'`
 * - `StorageType.Browser` = `'browser'`
 * - `StorageType.Remote` = `'remote'`
 */
export const StorageType = Object.freeze({
  Dummy: 'dummy',
  Memory: 'memory',
  Browser: 'browser',
  Remote: 'remote',
});

/** @typedef {(typeof StorageStateScope)[keyof typeof StorageStateScope]} StorageStateScope */
/**
 * Persistence scope for a registered state entry.
 * @public
 * @apiSection Constants
 * @remarks
 * - `StorageStateScope.User` = `'user'`
 * - `StorageStateScope.Workspace` = `'workspace'`
 * - `StorageStateScope.Network` = `'network'`
 * - `StorageStateScope.Session` = `'session'`
 */
export const StorageStateScope = Object.freeze({
  User: 'user',
  Workspace: 'workspace',
  Network: 'network',
  Session: 'session',
});

/** @typedef {(typeof StateValueType)[keyof typeof StateValueType]} StateValueType */
/**
 * Value type declared by a state entry descriptor.
 * @public
 * @apiSection Constants
 * @remarks
 * - `StateValueType.Number` = `'number'`
 * - `StateValueType.Boolean` = `'boolean'`
 * - `StateValueType.String` = `'string'`
 * - `StateValueType.Enum` = `'enum'`
 * - `StateValueType.Object` = `'object'`
 * - `StateValueType.Array` = `'array'`
 */
export const StateValueType = Object.freeze({
  Number: 'number',
  Boolean: 'boolean',
  String: 'string',
  Enum: 'enum',
  Object: 'object',
  Array: 'array',
});

/** @typedef {(typeof InterfaceMode)[keyof typeof InterfaceMode]} InterfaceMode */
/**
 * Responsive mode for the Helios interface.
 * @public
 * @apiSection Constants
 * @remarks
 * - `InterfaceMode.Desktop` = `'desktop'`
 * - `InterfaceMode.Compact` = `'compact'`
 * - `InterfaceMode.Fullscreen` = `'fullscreen'`
 */
export const InterfaceMode = Object.freeze({
  Desktop: 'desktop',
  Compact: 'compact',
  Fullscreen: 'fullscreen',
});

/** @typedef {(typeof DockSide)[keyof typeof DockSide]} DockSide */
/**
 * Side of the view on which interface panels are docked.
 * @public
 * @apiSection Constants
 * @remarks
 * - `DockSide.Left` = `'left'`
 * - `DockSide.Right` = `'right'`
 */
export const DockSide = Object.freeze({
  Left: 'left',
  Right: 'right',
});

/** @typedef {(typeof Theme)[keyof typeof Theme]} Theme */
/**
 * Built-in color theme for the Helios interface.
 * @public
 * @apiSection Constants
 * @remarks
 * - `Theme.Dark` = `'dark'`
 * - `Theme.Light` = `'light'`
 */
export const Theme = Object.freeze({
  Dark: 'dark',
  Light: 'light',
});

/** @typedef {(typeof PanelGroup)[keyof typeof PanelGroup]} PanelGroup */
/**
 * Named panel groups accepted by the UI’s panels option. Individual panels can also be selected by name.
 * @public
 * @apiSection Constants
 * @remarks
 * - `PanelGroup.Default` = `'default'`
 * - `PanelGroup.All` = `'all'`
 */
export const PanelGroup = Object.freeze({
  Default: 'default',
  All: 'all',
});

/** @typedef {(typeof InteractionPolicy)[keyof typeof InteractionPolicy]} InteractionPolicy */
/**
 * Three-way switch for options that support automatic behavior or an explicit on or off setting.
 * @public
 * @apiSection Constants
 * @remarks
 * - `InteractionPolicy.Auto` = `'auto'`
 * - `InteractionPolicy.On` = `'on'`
 * - `InteractionPolicy.Off` = `'off'`
 */
export const InteractionPolicy = Object.freeze({
  Auto: 'auto',
  On: 'on',
  Off: 'off',
});

/** @typedef {(typeof MapperType)[keyof typeof MapperType]} MapperType */
/**
 * Mapping rule for a visual channel, such as a constant color, a scaled attribute or a value taken from an edge endpoint.
 * @public
 * @apiSection Constants
 * @remarks
 * - `MapperType.Constant` = `'constant'`
 * - `MapperType.Linear` = `'linear'`
 * - `MapperType.Threshold` = `'threshold'` for numeric intervals
 * - `MapperType.Categorical` = `'categorical'`
 * - `MapperType.Colormap` = `'colormap'`
 * - `MapperType.Passthrough` = `'passthrough'`
 * - `MapperType.NodeAttribute` = `'nodeAttribute'`
 * - `MapperType.NodeToEdge` = `'nodeToEdge'`
 */
export const MapperType = Object.freeze({
  Constant: 'constant',
  Linear: 'linear',
  Threshold: 'threshold',
  Categorical: 'categorical',
  Colormap: 'colormap',
  Passthrough: 'passthrough',
  NodeAttribute: 'nodeAttribute',
  NodeToEdge: 'nodeToEdge',
});

/** @typedef {(typeof EdgeEndpoint)[keyof typeof EdgeEndpoint]} EdgeEndpoint */
/**
 * Endpoint supplying a node attribute to an edge mapper.
 * @public
 * @apiSection Constants
 * @remarks
 * - `EdgeEndpoint.Source` = `'source'`
 * - `EdgeEndpoint.Destination` = `'destination'`
 * - `EdgeEndpoint.Both` = `'both'`
 */
export const EdgeEndpoint = Object.freeze({
  Source: 'source',
  Destination: 'destination',
  Both: 'both',
});

/** @typedef {(typeof FilterRuleType)[keyof typeof FilterRuleType]} FilterRuleType */
/**
 * Kind of graph filter rule to evaluate.
 * @public
 * @apiSection Constants
 * @remarks
 * - `FilterRuleType.Numeric` = `'numeric'`
 * - `FilterRuleType.String` = `'string'`
 * - `FilterRuleType.Categorical` = `'categorical'`
 * - `FilterRuleType.Query` = `'query'`
 */
export const FilterRuleType = Object.freeze({
  Numeric: 'numeric',
  String: 'string',
  Categorical: 'categorical',
  Query: 'query',
});

/** @typedef {(typeof StringFilterOperator)[keyof typeof StringFilterOperator]} StringFilterOperator */
/**
 * Matching operation for a string filter. Regex treats the pattern as a regular expression.
 * @public
 * @apiSection Constants
 * @remarks
 * - `StringFilterOperator.Contains` = `'contains'`
 * - `StringFilterOperator.StartsWith` = `'starts_with'`
 * - `StringFilterOperator.EndsWith` = `'ends_with'`
 * - `StringFilterOperator.Regex` = `'regex'`
 */
export const StringFilterOperator = Object.freeze({
  Contains: 'contains',
  StartsWith: 'starts_with',
  EndsWith: 'ends_with',
  Regex: 'regex',
});

/** @typedef {(typeof HeliosUIPanelName)[keyof typeof HeliosUIPanelName]} HeliosUIPanelName */
/**
 * The panel names of 0.12, still accepted by the `panels` option of the interface and by `ui.open(name)`:
 * each maps to a panel, a tab or a section of the new interface (`docs/ui/migrating.md`).
 * @public
 * @deprecated Use the ids of `PanelId`, exported by `helios-web/ui`. Removed in 1.0.
 * @apiSection Constants
 * @remarks
 * - `HeliosUIPanelName.Camera` = `'camera'`
 * - `HeliosUIPanelName.Demo` = `'demo'`
 * - `HeliosUIPanelName.Scene` = `'scene'`
 * - `HeliosUIPanelName.Data` = `'data'`
 * - `HeliosUIPanelName.Layout` = `'layout'`
 * - `HeliosUIPanelName.Legends` = `'legends'`
 * - `HeliosUIPanelName.Mappers` = `'mappers'`
 * - `HeliosUIPanelName.Inspector` = `'inspector'`
 * - `HeliosUIPanelName.Selection` = `'selection'`
 * - `HeliosUIPanelName.Metrics` = `'metrics'`
 * - `HeliosUIPanelName.Filter` = `'filter'`
 * - `HeliosUIPanelName.Filters` = `'filters'`
 * - `HeliosUIPanelName.Debug` = `'debug'`
 */
export const HeliosUIPanelName = Object.freeze({
  Camera: 'camera',
  Demo: 'demo',
  Scene: 'scene',
  Data: 'data',
  Layout: 'layout',
  Legends: 'legends',
  Mappers: 'mappers',
  Selection: 'selection',
  Inspector: 'inspector',
  Metrics: 'metrics',
  Filter: 'filter',
  Filters: 'filters',
  Debug: 'debug',
});

/** @typedef {(typeof BehaviorId)[keyof typeof BehaviorId]} BehaviorId */
/**
 * Built-in behavior identifier accepted by `getBehavior()`.
 * @public
 * @apiSection Constants
 * @remarks
 * - `BehaviorId.Appearance` = `'appearance'`
 * - `BehaviorId.Exporter` = `'exporter'`
 * - `BehaviorId.Filters` = `'filters'`
 * - `BehaviorId.Hover` = `'hover'`
 * - `BehaviorId.Interface` = `'interface'`
 * - `BehaviorId.Labels` = `'labels'`
 * - `BehaviorId.Layout` = `'layout'`
 * - `BehaviorId.Legends` = `'legends'`
 * - `BehaviorId.Mappers` = `'mappers'`
 * - `BehaviorId.Selection` = `'selection'`
 */
export const BehaviorId = Object.freeze({
  Appearance: 'appearance',
  Exporter: 'exporter',
  Filters: 'filters',
  Hover: 'hover',
  Interface: 'interface',
  Labels: 'labels',
  Layout: 'layout',
  Legends: 'legends',
  Mappers: 'mappers',
  Selection: 'selection',
});

/** @typedef {(typeof FigureSvgMode)[keyof typeof FigureSvgMode]} FigureSvgMode */
/**
 * SVG graph representation. Automatic exports editable geometry for 2D views
 * with up to 10,000 nodes and edges combined. Hybrid embeds the rendered graph.
 * @public
 * @apiSection Constants
 * @remarks
 * - `FigureSvgMode.Auto` = `'auto'`
 * - `FigureSvgMode.Vector` = `'vector'`
 * - `FigureSvgMode.Hybrid` = `'hybrid'`
 */
export const FigureSvgMode = Object.freeze({ Auto: 'auto', Vector: 'vector', Hybrid: 'hybrid' });
