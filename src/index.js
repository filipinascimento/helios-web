// Primary public API.
export { Helios, EVENTS } from './Helios.js';
export { default } from './Helios.js';
export { HeliosFilter } from './filters/HeliosFilter.js';

// Layout and position primitives.
export { StaticLayout, WorkerLayout, Layout } from './layouts/Layout.js';
export { D3Force3DLayout } from './layouts/d3force3dLayoutWorker.js';
export { GpuForceLayout } from './layouts/GpuForceLayout.js';
export {
  DEFAULT_LAYOUT_TUNING_MODEL,
  extractLayoutTuningFeatures,
  predictLayoutTuningOptions,
} from './layouts/layoutTuningModel.generated.js';
export { PositionDelegate } from './delegates/PositionDelegate.js';
export { GpuForcePositionDelegate } from './delegates/GpuForcePositionDelegate.js';

export { EDGE_ARROW_HEADS, EDGE_DECORATIONS, EDGE_DECORATION_FLAGS } from './rendering/engine/shaders/edgeDecoration.js';
export { NODE_SHAPES } from './rendering/engine/shaders/nodeContour.js';

export {
  FigureSvgMode,
  EdgeArrowHead,
  EdgeRouting,
  SelectedEdgeDirection,
  NodeShape,
  EdgeDecoration,
  EdgeGeometry,
  EdgeTransparencyMode,
  HeliosMode,
  XRMode,
  RendererBackend,
  PowerPreference,
  CameraProjection,
  LabelMode,
  LabelMapperChannel,
  LabelFontStyle,
  LabelOutlineColor,
  LabelPreset,
  DensityInteractionFilter,
  DensityComparisonMode,
  AmbientOcclusionMode,
  AmbientOcclusionQuality,
  LayoutType,
  ForceModel,
  InterpolationDurationMode,
  PositionSource,
  ElementScope,
  FilterScope,
  SelectionMode,
  AreaSelectionTool,
  StateUpdateMode,
  MapperTransform,
  LegendClickAction,
  LegendChannel,
  FigureFormat,
  FigurePreset,
  AlphaMode,
  NetworkFormat,
  PortableNetworkOutputFormat,
  ExportedStateFormat,
  StorageType,
  StorageStateScope,
  StateValueType,
  InterfaceMode,
  DockSide,
  Theme,
  MapperType,
  EdgeEndpoint,
  FilterRuleType,
  StringFilterOperator,
  HeliosUIPanelName,
  BehaviorId,
  PanelGroup,
  InteractionPolicy,
} from './apiValues.js';

// Mapper and visual configuration.
export { Mapper, createDefaultMappers, VISUAL_ATTRIBUTES } from './pipeline/Mapper.js';
export { MapperCollection } from './pipeline/Mapper.js';
export { VisualAttributes } from './pipeline/VisualAttributes.js';
export {
  colormaps,
  createCategoricalColormap,
  createColormapScale,
  colormapToScheme,
  colormapToInterpolator,
  decodeColormapData,
  base64ToUint8Array,
  DEFAULT_NODE_COLORMAP,
  registerColormap,
} from './colors/colormaps.js';

// Figure export and camera helpers that are intentionally documented as reusable.
export {
  FIGURE_EXPORT_PRESETS,
  buildFigureExportPresetList,
  getFigureExportCapability,
  resolveFigureExportOptions,
} from './export/figureExport.js';
export {
  CameraTransitionController,
  captureCameraPose,
  applyCameraPose,
  mergeCameraPose,
  createYawPitchQuaternion,
} from './rendering/CameraTransitionController.js';

// Behavior layer.
export {
  AppearanceBehavior,
  BEHAVIOR_IDS,
  Behavior,
  BehaviorManager,
  BehaviorRegistry,
  ExporterBehavior,
  FilterBehavior,
  HoverBehavior,
  InterfaceBehavior,
  LayoutBehavior,
  LegendsBehavior,
  LabelsBehavior,
  MappersBehavior,
  SelectionBehavior,
  createDefaultBehaviorRegistry,
} from './behaviors/index.js';

// Storage/session helpers.
export {
  IndexedDBSessionStore,
  LocalStoragePreferenceStore,
  PERSISTENCE_KINDS,
  PERSISTENCE_SCHEMA_VERSION,
  applyOverridesToVisualizationState,
  createDefaultNetworkSource,
  createDefaultPreferencesState,
  createDefaultUIState,
  createMemoryIndexedDBFactory,
  createMemoryStorage,
  createPersistenceEnvelope,
  diffOverrideMaps,
  flattenVisualizationOverrides,
  migratePersistenceEnvelope,
  parsePersistenceEnvelope,
  serializePersistenceEnvelope,
} from './persistence/index.js';

export {
  BrowserStorageManager,
  DummyStorageManager,
  HeliosStorageManager,
  RemoteStorageManager,
  SessionStore,
  createHeliosStorageManager,
} from './storage/index.js';

export {
  HeliosStateManager,
  StateBindingController,
  StateTransaction,
} from './state/index.js';

// The interface is the library `helios-web/ui`. This entry keeps the interface names 0.12 exported, as
// re-exports of that library, until 1.0: import them from `helios-web/ui` (docs/ui/migrating.md).
export {
  HeliosUI,
  PanelId,
  createFpsThrottle,
  FILTERS_PANEL_SCHEMA,
  LABELS_PANEL_SCHEMA,
  LAYOUT_PANEL_SCHEMA,
  LEGENDS_PANEL_SCHEMA,
  MAPPERS_PANEL_SCHEMA,
  SCENE_PANEL_SCHEMA,
  SELECTION_PANEL_SCHEMA,
  humanizeControlLabel,
  normalizePanelSchema,
  panelSchemaKeys,
  panelSchemaSectionKeys,
  panelSchemaSectionStatus,
  panelSchemaStatus,
  resolvePanelItemLabel,
  // Deprecated since 0.13, removed in 1.0. Each logs one notice on first use.
  LogSliderControls,
  PanelStack,
  TabbedPanel,
  TwoHandleRange,
  UIAttribute,
  createPanelSchemaIndicator,
  createTooltipManager,
  defineHeliosWebComponents,
  ensureDefaultStyles,
} from './ui/index.js';
