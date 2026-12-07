// Named spellings for public options. Each value is also accepted as a plain string.

/** @typedef {(typeof EdgeArrowHead)[keyof typeof EdgeArrowHead]} EdgeArrowHead */
export const EdgeArrowHead = Object.freeze({
  Triangle: 'triangle',
  Diamond: 'diamond',
  Bar: 'bar',
});

/** @typedef {(typeof NodeShape)[keyof typeof NodeShape]} NodeShape */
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
export const EdgeDecoration = Object.freeze({
  Solid: 'solid',
  Dashed: 'dashed',
  Arrow: 'arrow',
  DashedArrow: 'dashed-arrow',
  ById: 'by-id',
  StateBits: 'state-bits',
});

/** @typedef {(typeof EdgeGeometry)[keyof typeof EdgeGeometry]} EdgeGeometry */
export const EdgeGeometry = Object.freeze({
  Line: 'line',
  Quad: 'quad',
});

/** @typedef {(typeof EdgeTransparencyMode)[keyof typeof EdgeTransparencyMode]} EdgeTransparencyMode */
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
export const HeliosMode = Object.freeze({
  TwoD: '2d',
  ThreeD: '3d',
});

/** @typedef {(typeof RendererBackend)[keyof typeof RendererBackend]} RendererBackend */
export const RendererBackend = Object.freeze({
  Auto: 'auto',
  WebGPU: 'webgpu',
  WebGL: 'webgl',
});

/** @typedef {(typeof PowerPreference)[keyof typeof PowerPreference]} PowerPreference */
export const PowerPreference = Object.freeze({
  HighPerformance: 'high-performance',
  LowPower: 'low-power',
});

/** @typedef {(typeof CameraProjection)[keyof typeof CameraProjection]} CameraProjection */
export const CameraProjection = Object.freeze({
  Orthographic: 'orthographic',
  Perspective: 'perspective',
});

/** @typedef {(typeof LabelMode)[keyof typeof LabelMode]} LabelMode */
export const LabelMode = Object.freeze({
  Off: 'off',
  Auto: 'auto',
  SelectedOnly: 'selected-only',
});

/** @typedef {(typeof LabelPreset)[keyof typeof LabelPreset]} LabelPreset */
export const LabelPreset = Object.freeze({
  Stable: 'stable',
  Balanced: 'balanced',
  Responsive: 'responsive',
});

/** @typedef {(typeof DensityInteractionFilter)[keyof typeof DensityInteractionFilter]} DensityInteractionFilter */
export const DensityInteractionFilter = Object.freeze({
  Auto: 'auto',
  Off: 'off',
  Selected: 'selected',
  Highlighted: 'highlighted',
  SelectedOrHighlighted: 'selected-or-highlighted',
});

/** @typedef {(typeof DensityComparisonMode)[keyof typeof DensityComparisonMode]} DensityComparisonMode */
export const DensityComparisonMode = Object.freeze({
  Difference: 'difference',
  LogRatio: 'logRatio',
});

/** @typedef {(typeof AmbientOcclusionMode)[keyof typeof AmbientOcclusionMode]} AmbientOcclusionMode */
export const AmbientOcclusionMode = Object.freeze({
  Fast: 'fast',
  Smooth: 'smooth',
});

/** @typedef {(typeof AmbientOcclusionQuality)[keyof typeof AmbientOcclusionQuality]} AmbientOcclusionQuality */
export const AmbientOcclusionQuality = Object.freeze({
  Low: 'low',
  Medium: 'medium',
  High: 'high',
  Ultra: 'ultra',
});

/** @typedef {(typeof LayoutType)[keyof typeof LayoutType]} LayoutType */
export const LayoutType = Object.freeze({
  Static: 'static',
  GpuForce: 'gpu-force',
  D3Force3D: 'd3force3d',
  WorkerForce3D: 'worker:force3d',
  WorkerJitter: 'worker:jitter',
});

/** @typedef {(typeof ForceModel)[keyof typeof ForceModel]} ForceModel */
export const ForceModel = Object.freeze({
  Linear: 'linear',
  UMAP: 'umap',
});

/** @typedef {(typeof InterpolationDurationMode)[keyof typeof InterpolationDurationMode]} InterpolationDurationMode */
export const InterpolationDurationMode = Object.freeze({
  Fixed: 'fixed',
  Adaptive: 'adaptive',
});

/** @typedef {(typeof PositionSource)[keyof typeof PositionSource]} PositionSource */
export const PositionSource = Object.freeze({
  Network: 'network',
  Delegate: 'delegate',
});

/** @typedef {(typeof ElementScope)[keyof typeof ElementScope]} ElementScope */
export const ElementScope = Object.freeze({
  Node: 'node',
  Edge: 'edge',
});

/** @typedef {(typeof FilterScope)[keyof typeof FilterScope]} FilterScope */
export const FilterScope = Object.freeze({
  Render: 'render',
  RenderAndLayout: 'render+layout',
});

/** @typedef {(typeof SelectionMode)[keyof typeof SelectionMode]} SelectionMode */
export const SelectionMode = Object.freeze({
  Replace: 'replace',
  Add: 'add',
  Remove: 'remove',
});

/** @typedef {(typeof StateUpdateMode)[keyof typeof StateUpdateMode]} StateUpdateMode */
export const StateUpdateMode = Object.freeze({
  Replace: 'replace',
  Add: 'add',
  Remove: 'remove',
  Toggle: 'toggle',
});

/** @typedef {(typeof MapperTransform)[keyof typeof MapperTransform]} MapperTransform */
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
export const LegendClickAction = Object.freeze({
  Highlight: 'highlight',
  Select: 'select',
});

/** @typedef {(typeof LegendChannel)[keyof typeof LegendChannel]} LegendChannel */
export const LegendChannel = Object.freeze({
  NodeColor: 'nodeColor',
  Density: 'density',
  EdgeColor: 'edgeColor',
  NodeSize: 'nodeSize',
  EdgeWidth: 'edgeWidth',
});

/** @typedef {(typeof FigureFormat)[keyof typeof FigureFormat]} FigureFormat */
export const FigureFormat = Object.freeze({
  PNG: 'png',
  JPEG: 'jpeg',
  WebP: 'webp',
  SVG: 'svg',
});

/** @typedef {(typeof FigurePreset)[keyof typeof FigurePreset]} FigurePreset */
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
export const AlphaMode = Object.freeze({
  Straight: 'straight',
  Premultiplied: 'premultiplied',
});

/** @typedef {(typeof NetworkFormat)[keyof typeof NetworkFormat]} NetworkFormat */
export const NetworkFormat = Object.freeze({
  BXNET: 'bxnet',
  ZXNET: 'zxnet',
  XNET: 'xnet',
  GML: 'gml',
  GT: 'gt',
});

/** @typedef {(typeof PortableNetworkOutputFormat)[keyof typeof PortableNetworkOutputFormat]} PortableNetworkOutputFormat */
export const PortableNetworkOutputFormat = Object.freeze({
  Uint8Array: 'uint8array',
  ArrayBuffer: 'arraybuffer',
  Base64: 'base64',
  Blob: 'blob',
});

/** @typedef {(typeof ExportedStateFormat)[keyof typeof ExportedStateFormat]} ExportedStateFormat */
export const ExportedStateFormat = Object.freeze({
  Object: 'object',
  String: 'string',
  Blob: 'blob',
});

/** @typedef {(typeof StorageType)[keyof typeof StorageType]} StorageType */
export const StorageType = Object.freeze({
  Dummy: 'dummy',
  Memory: 'memory',
  Browser: 'browser',
  Remote: 'remote',
});

/** @typedef {(typeof StorageStateScope)[keyof typeof StorageStateScope]} StorageStateScope */
export const StorageStateScope = Object.freeze({
  User: 'user',
  Workspace: 'workspace',
  Network: 'network',
  Session: 'session',
});

/** @typedef {(typeof StateValueType)[keyof typeof StateValueType]} StateValueType */
export const StateValueType = Object.freeze({
  Number: 'number',
  Boolean: 'boolean',
  String: 'string',
  Enum: 'enum',
  Object: 'object',
  Array: 'array',
});

/** @typedef {(typeof InterfaceMode)[keyof typeof InterfaceMode]} InterfaceMode */
export const InterfaceMode = Object.freeze({
  Desktop: 'desktop',
  Compact: 'compact',
  Fullscreen: 'fullscreen',
});

/** @typedef {(typeof DockSide)[keyof typeof DockSide]} DockSide */
export const DockSide = Object.freeze({
  Left: 'left',
  Right: 'right',
});

/** @typedef {(typeof Theme)[keyof typeof Theme]} Theme */
export const Theme = Object.freeze({
  Dark: 'dark',
  Light: 'light',
});

/** @typedef {(typeof PanelGroup)[keyof typeof PanelGroup]} PanelGroup */
export const PanelGroup = Object.freeze({
  Default: 'default',
  All: 'all',
});

/** @typedef {(typeof InteractionPolicy)[keyof typeof InteractionPolicy]} InteractionPolicy */
export const InteractionPolicy = Object.freeze({
  Auto: 'auto',
  On: 'on',
  Off: 'off',
});

/** @typedef {(typeof MapperType)[keyof typeof MapperType]} MapperType */
export const MapperType = Object.freeze({
  Constant: 'constant',
  Linear: 'linear',
  Categorical: 'categorical',
  Colormap: 'colormap',
  Passthrough: 'passthrough',
  NodeAttribute: 'nodeAttribute',
  NodeToEdge: 'nodeToEdge',
});

/** @typedef {(typeof EdgeEndpoint)[keyof typeof EdgeEndpoint]} EdgeEndpoint */
export const EdgeEndpoint = Object.freeze({
  Source: 'source',
  Destination: 'destination',
  Both: 'both',
});

/** @typedef {(typeof FilterRuleType)[keyof typeof FilterRuleType]} FilterRuleType */
export const FilterRuleType = Object.freeze({
  Numeric: 'numeric',
  String: 'string',
  Categorical: 'categorical',
  Query: 'query',
});

/** @typedef {(typeof StringFilterOperator)[keyof typeof StringFilterOperator]} StringFilterOperator */
export const StringFilterOperator = Object.freeze({
  Contains: 'contains',
  StartsWith: 'starts_with',
  EndsWith: 'ends_with',
  Regex: 'regex',
});

/** @typedef {(typeof HeliosUIPanelName)[keyof typeof HeliosUIPanelName]} HeliosUIPanelName */
export const HeliosUIPanelName = Object.freeze({
  Camera: 'camera',
  Demo: 'demo',
  Scene: 'scene',
  Data: 'data',
  Layout: 'layout',
  Legends: 'legends',
  Mappers: 'mappers',
  Selection: 'selection',
  Metrics: 'metrics',
  Filter: 'filter',
  Filters: 'filters',
  Debug: 'debug',
});

/** @typedef {(typeof BehaviorId)[keyof typeof BehaviorId]} BehaviorId */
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
