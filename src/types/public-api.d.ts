// Explicit public contracts for overloads, generics and option objects.
import type { AreaSelectionTool, FigureSvgMode, NodeShape, EdgeDecoration, EdgeArrowHead, EdgeRouting, SelectedEdgeDirection, LabelMode, HeliosMode, InterfaceMode, DockSide, StorageStateScope, DensityInteractionFilter, ExportedStateFormat, PortableNetworkOutputFormat, LabelsBehaviorOptions, LabelsBehaviorState, HeliosUIPanelName } from '../index.js';
import type HeliosNetwork from 'helios-network';

export type SerializablePrimitive = string | number | boolean | null;
export type SerializableValue =
  | SerializablePrimitive
  | SerializableValue[]
  | { [key: string]: SerializableValue };

export type PersistenceKind = 'preferences' | 'visualization' | 'session';
export type PortableNetworkFormat = 'bxnet' | 'zxnet' | 'xnet' | 'gml' | string;

export interface PersistenceEnvelope<TPayload = unknown, TMetadata extends Record<string, unknown> = Record<string, unknown>> {
  schema: string;
  version: number;
  kind: PersistenceKind;
  metadata: TMetadata;
  payload: TPayload;
  id?: string;
}

export interface ResponsivePreferencesState {
  compactDockSide: DockSide | null;
  preferredMode: InterfaceMode | null;
  lastViewportClass: InterfaceMode | null;
}

export interface HeliosPreferencesState {
  theme: string | null;
  autosave: boolean;
  responsive: ResponsivePreferencesState;
}

export interface HeliosUIState {
  theme: string | null;
  panels: Record<string, SerializableValue>;
  dockOrder: Record<string, SerializableValue>;
  interface: Record<string, SerializableValue>;
}

export interface HeliosUIAutoOptions extends Record<string, unknown> {
  panels?: boolean | 'default' | 'all' | HeliosUIPanelName | HeliosUIPanelName[];
  panelOptions?: Record<string, Record<string, unknown>>;
}

/**
 * The canvas toolbar at the top right of the graph. An interface that shows a
 * canvas toolbar of its own reads these options and takes the place of the
 * toolbar the instance makes.
 */
export interface HeliosQuickControlsOptions extends Record<string, unknown> {
  /** `false`: no toolbar. */
  enabled?: boolean;
  /** `false`: no fit tool. */
  autoFit?: boolean;
  /** The same as `autoFit`. */
  fit?: boolean;
  /** `false`: no layout tool. */
  layout?: boolean;
  /** `false`: no zoom tools. */
  zoom?: boolean;
  /** `true`: the rectangle and lasso selection tools. */
  areaSelection?: boolean;
  /** `false`: legends and labels do not keep clear of the column of tools. */
  reserveLegendSpace?: boolean;
  /** The theme of the toolbar while the instance has no interface. */
  theme?: string;
  /** The size of a tool in pixels, 28 to 96. Default: that of the theme. */
  buttonSize?: number | null;
  /**
   * @deprecated The distance between the tools is the toolbar's own. Given a
   * value, the option says so once and changes nothing.
   */
  gap?: number | null;
  /** The distance from the edge of the canvas in pixels, 0 to 96. Default: 8. */
  margin?: number | null;
  /** More room, in pixels, kept free beside the column. */
  legendOffset?: number;
  /** By how much one press of a zoom tool zooms. Default: 1.25. */
  zoomFactor?: number;
}

/** One public network attribute at a single sparse node or edge ID. */
export interface InspectedAttribute {
  name: string;
  type: string;
  dimension: number;
  editable: boolean;
  value: unknown;
  choices?: ReadonlyArray<{ id: number; label: string }>;
}

export type InspectedElement =
  | { scope: 'node'; id: number; attributes: InspectedAttribute[] }
  | { scope: 'edge'; id: number; source: number; target: number; attributes: InspectedAttribute[] };

export interface HeliosNetworkSource {
  name: string | null;
  baseName: string | null;
  format: string | null;
  nodeCount: number | null;
  edgeCount: number | null;
  portableVisualizationAttached: boolean;
  loadedAt: number | null;
}

export interface CameraPose {
  mode?: HeliosMode;
  projection?: 'orthographic' | 'perspective' | string;
  target?: [number, number, number] | number[];
  position?: [number, number, number] | number[];
  rotation?: [number, number, number, number] | number[];
  zoom?: number;
  distance?: number;
  near?: number;
  far?: number;
}

export interface CameraPoseOptions {
  source?: 'ui' | 'interaction' | string;
  manual?: boolean;
  requestRender?: boolean;
  update?: boolean;
}

export interface CameraTransitionOptions extends CameraPoseOptions {
  fromPose?: Partial<CameraPose>;
  durationMs?: number;
}

export interface CameraControlsOptions {
  autoFit?: boolean;
  animation?: boolean;
  animationDurationMs?: number;
  orbit?: boolean;
  orbitAxis?: [number, number, number] | number[];
  orbitAngle?: number;
  targetNodeIndices?: ArrayLike<number> | Iterable<number> | null;
  followTarget?: boolean;
  followUpdateIntervalMs?: number;
  autoFitIntervalMs?: number;
  autoFitMaxSamples?: number;
}

export interface CameraControlsSnapshot extends CameraControlsOptions {
  activeTargetNodeIndices: number[] | null;
  effectiveAutoFitIntervalMs: number | null;
}

export interface FrameNetworkOptions {
  animate?: boolean;
  durationMs?: number;
  resetOrientation?: boolean;
  zoomScale?: number;
  maxFocusZoom?: number;
  minFocusDistance?: number;
  focusZoomTolerance?: number;
}

export interface CameraTargetNodeOptions extends FrameNetworkOptions {
  follow?: boolean;
  followTarget?: boolean;
  followUpdateIntervalMs?: number;
  zoomFactor?: number;
}

export interface ExportVisualizationStateOptions {
  preferences?: HeliosPreferencesState | null;
  format?: ExportedStateFormat;
  pretty?: boolean;
}

export interface AttachedVisualizationStateOptions {
  network?: HeliosNetwork | null;
  attributeName?: string;
  pretty?: boolean;
}

export interface SavePortableNetworkOptions extends AttachedVisualizationStateOptions {
  includeVisualization?: boolean;
  output?: PortableNetworkOutputFormat;
  saveOptions?: Record<string, unknown>;
  visualizationState?: PersistenceEnvelope<HeliosVisualizationStatePayload> | string | null;
}

export interface HeliosVisualizationStatePayload {
  preferences: HeliosPreferencesState;
  responsivePreferences: ResponsivePreferencesState | null;
  uiState: HeliosUIState;
  behaviorState: HeliosBehaviorSnapshot;
  cameraState: CameraPose | null;
  networkSource: HeliosNetworkSource;
  storageState?: Record<string, unknown> | null;
}

export interface HeliosSessionRecord {
  id: string | null;
  createdAt: number | null;
  updatedAt: number | null;
  workspaceId?: string | null;
  nickname?: string | null;
  unfinished: boolean;
  status: string;
  bytes?: number;
}

export interface HeliosSessionSummary {
  id: string | null;
  workspaceId: string | null;
  nickname: string | null;
  label: string;
  createdAt: number | null;
  updatedAt: number | null;
  unfinished: boolean;
  status: string;
  bytes: number;
  current: boolean;
  networkSource: HeliosNetworkSource | null;
  thumbnail?: HeliosSessionThumbnail | null;
}

export interface HeliosSessionThumbnail {
  type: string;
  encoding: 'data-url' | string;
  width: number;
  height: number;
  byteLength: number;
  dataUrl: string;
  capturedAt?: number;
}

export interface HeliosSessionPayload {
  session: HeliosSessionRecord;
  preferences: HeliosPreferencesState;
  responsivePreferences: ResponsivePreferencesState | null;
  uiState: HeliosUIState;
  behaviorState: HeliosBehaviorSnapshot;
  networkSource: HeliosNetworkSource;
  networkData: {
    format: string;
    data: unknown;
  };
  thumbnail?: HeliosSessionThumbnail | null;
  visualizationState: PersistenceEnvelope<HeliosVisualizationStatePayload>;
}

export interface HeliosStorageSaveSessionOptions {
  id?: string;
  nickname?: string;
  createdAt?: number;
  updatedAt?: number;
  networkFormat?: PortableNetworkFormat;
  networkData?: unknown;
  visualizationState?: PersistenceEnvelope<HeliosVisualizationStatePayload> | string;
  preferences?: HeliosPreferencesState;
  responsivePreferences?: ResponsivePreferencesState | null;
  uiState?: HeliosUIState;
  behaviorState?: HeliosBehaviorSnapshot;
  networkSource?: HeliosNetworkSource;
  thumbnail?: HeliosSessionThumbnail | null | Record<string, unknown>;
  captureThumbnail?: boolean;
  unfinished?: boolean;
  status?: string;
}

export interface HeliosStartNewSessionOptions {
  id?: string;
  nickname?: string;
  name?: string;
  label?: string;
  flushPrevious?: boolean;
  includePreviousNetwork?: boolean;
  snapshotPreviousLayoutRuntime?: boolean;
  replaceUrlSession?: boolean;
}

export interface HeliosStorageListSessionsOptions {
  includeFinished?: boolean;
  limit?: number;
  excludeCurrent?: boolean;
  currentSessionId?: string;
}

export interface HeliosStorageRestoreSessionOptions {
  disposeOld?: boolean;
  recreateRenderer?: boolean;
  markFinished?: boolean;
}

export interface HeliosFileDropOptions {
  enabled?: boolean;
  target?: string | HTMLElement;
  supportedFormats?: PortableNetworkFormat[];
  replaceOptions?: Record<string, unknown>;
  overlayTitle?: string;
  overlaySubtitle?: string;
}

export interface HeliosInterfaceResumePrompt {
  visible: boolean;
  sessionId: string;
  status: string;
  updatedAt: number | null;
  networkSource: HeliosNetworkSource | null;
  sessions?: HeliosSessionSummary[];
}

export interface HeliosInterfaceState {
  dockSide: DockSide;
  viewportWidth: number | null;
  mode: InterfaceMode;
  controlsOpen: boolean;
  activePanelId: string | null;
  focused: boolean;
  interfaceVisible: boolean;
  resumePrompt: HeliosInterfaceResumePrompt | null;
}

export interface HeliosBehaviorChangeEvent<TState = unknown> extends Event {
  detail?: {
    reason?: string;
    state?: TState;
    [key: string]: unknown;
  };
}

export interface BehaviorListenerOptions extends AddEventListenerOptions {}

export class Behavior<TOptions extends object = Record<string, unknown>, TState = unknown> extends EventTarget {
  static id: string | null;
  id: string | null;
  options: TOptions;
  context: unknown;
  state?: TState;
  constructor(options?: TOptions);
  attach(context?: unknown): this;
  detach(): this;
  update(options?: Partial<TOptions>): this;
  serialize(): Record<string, unknown>;
  restore(snapshot?: Record<string, unknown>): this;
  addCleanup(cleanup: (() => void) | null | undefined): (() => void) | null | undefined;
  removeCleanup(cleanup: (() => void) | null | undefined): this;
  emit(type: string, detail?: unknown): this;
  on(type: string, handler: (event: HeliosBehaviorChangeEvent<TState>) => void, options?: BehaviorListenerOptions): () => void;
}

export class BehaviorRegistry {
  register<T extends Behavior>(id: string, behavior: new (options?: any) => T): this;
  has(id: string): boolean;
  get<T extends Behavior = Behavior>(id: string): (new (options?: any) => T) | null;
  create<T extends Behavior = Behavior>(id: string, options?: Record<string, unknown>): T;
}

export class BehaviorManager {
  helios: Helios | null;
  registry: BehaviorRegistry;
  ui: HeliosUI | null;
  constructor(helios?: Helios | null, registry?: BehaviorRegistry);
  setUI(ui?: HeliosUI | null): this;
  has(id: string): boolean;
  get<T extends Behavior = Behavior>(id: string): T | null;
  entries(): Array<[string, Behavior]>;
  values(): Behavior[];
  use<T extends Behavior = Behavior>(id: string, options?: Record<string, unknown>): T;
  use<T extends Behavior = Behavior>(behavior: T, options?: Record<string, unknown>): T;
  detach(id: string): boolean;
  detachAll(): this;
  destroy(): void;
  serialize(): HeliosBehaviorSnapshot;
  restore(snapshot?: HeliosBehaviorSnapshot): this;
}

export interface SelectionStyle {
  color?: string | null;
  fill?: string | null;
  opacity?: number | null;
  width?: number | null;
  scale?: number | null;
}

export interface SelectionTone {
  mode?: string;
  amount?: number;
}

/** Rectangle corners or lasso vertices in graph viewport CSS pixels. */
export type NodeSelectionArea = { rectangle: [number, number, number, number] } | { polygon: [number, number][] };

export interface SelectionBehaviorOptions {
  enableNodeSelection?: boolean;
  nodeClick?: boolean;
  enableEdgeSelection?: boolean;
  edgeClick?: boolean;
  selectedConnectedEdges?: boolean;
  selectedEdgeDirection?: SelectedEdgeDirection;
  enableSelectionLabels?: boolean;
  otherSelectedNodeStyle?: SelectionStyle;
  otherSelectedEdgeStyle?: SelectionStyle;
  otherSelectedNodeTone?: SelectionTone;
  otherSelectedEdgeTone?: SelectionTone;
}

export interface SelectionBehaviorState extends SelectionBehaviorOptions {
  nodeClick: boolean;
  edgeClick: boolean;
  selectedConnectedEdges: boolean;
  selectedEdgeDirection: SelectedEdgeDirection;
  selectedNodes: Set<number>;
  selectedEdges: Set<number>;
  savedSelectionAttribute: string;
  lastNamedSelectionAttribute: string;
  otherSelectedNodeStyle: SelectionStyle;
  otherSelectedEdgeStyle: SelectionStyle;
  otherSelectedNodeTone: SelectionTone;
  otherSelectedEdgeTone: SelectionTone;
}

export class SelectionBehavior extends Behavior<SelectionBehaviorOptions, SelectionBehaviorState> {
  static id: 'selection';
  state: SelectionBehaviorState;
  areaTool(): AreaSelectionTool;
  areaTool(tool: AreaSelectionTool): this;
  selectArea(area: NodeSelectionArea, options?: { mode?: 'replace' | 'add' | 'remove' }): Promise<{ added: number; removed: number; total: number }>;
  clearSelection(options?: { preserveBinding?: boolean; preserveCameraFollow?: boolean; silent?: boolean }): void;
  selectNodes(indices: Iterable<number> | ArrayLike<number>, options?: { mode?: 'replace' | 'add' | 'remove'; silent?: boolean }): this;
  selectEdges(indices: Iterable<number> | ArrayLike<number>, options?: { mode?: 'replace' | 'add' | 'remove'; silent?: boolean }): this;
  expandSelectionToNeighbors(): this;
  saveSelectionToAttribute(attributeName?: string): this;
}

export interface HoverBehaviorOptions {
  hoverLabel?: boolean;
  nodeHover?: boolean;
  edgeHover?: boolean;
  hoverConnectedEdges?: boolean;
  highlightConnectedEdges?: boolean;
  hoverAffectsOtherElements?: boolean;
  hoverStyleFromHighlight?: boolean;
  [key: string]: unknown;
}

export interface HoverBehaviorState extends HoverBehaviorOptions {
  hoverLabel: boolean;
  hoveredNode: number;
  hoveredEdge: number;
}

export class HoverBehavior extends Behavior<HoverBehaviorOptions, HoverBehaviorState> {
  static id: 'hover';
  state: HoverBehaviorState;
  getPublicState(): HoverBehaviorState;
}

export class LabelsBehavior extends Behavior<LabelsBehaviorOptions, LabelsBehaviorState> {
  static id: 'labels';
  state: LabelsBehaviorState;
  labels(): LabelsBehaviorState;
  labels(options: LabelsBehaviorOptions | null): this;
  mode(): LabelMode;
  mode(value: LabelMode): this;
  maxVisible(): number;
  maxVisible(value: number): this;
}

export interface LegendPlacement {
  x?: number;
  y?: number;
}

export interface LegendsBehaviorOptions {
  enabled?: boolean;
  respectDockInsets?: boolean;
  illustratorCompatible?: boolean;
  zoomAwareSizeIn2D?: boolean;
  showPanel?: boolean;
  textOutline?: boolean;
  showNodeColor?: boolean;
  showLabelColor?: boolean;
  showDensity?: boolean;
  showEdgeColor?: boolean;
  showNodeSize?: boolean;
  showEdgeWidth?: boolean;
  scalePreviewLegends?: boolean;
  interactiveCategorical?: boolean;
  legendHoverHighlight?: boolean;
  legendClickSelect?: boolean;
  legendClickAction?: 'highlight' | 'select';
  margin?: number;
  gap?: number;
  maxChars?: number;
  maxRows?: number;
  fontSize?: number;
  scale?: number;
  continuousHeight?: number;
  panelOpacity?: number;
  textOutlineWidth?: number;
  maxScale?: number;
  fontFamily?: string | null;
  titles?: Partial<Record<'nodeColor' | 'labelColor' | 'density' | 'edgeColor' | 'nodeSize' | 'edgeWidth', string | null>>;
  placements?: Partial<Record<'nodeColor' | 'labelColor' | 'density' | 'edgeColor' | 'nodeSize' | 'edgeWidth', 'auto' | string | LegendPlacement>>;
}

export interface NodeHoverStyle {
  sizeMul?: number;
  opacityMul?: number;
  outlineMul?: number;
  discard?: boolean;
  colorMul?: number[];
  colorAdd?: number[];
  forceMaxAlpha?: boolean;
}

export interface EdgeHoverStyle {
  widthMul?: number;
  opacityMul?: number;
  discard?: boolean;
  colorMul?: number[];
  colorAdd?: number[];
  forceMaxAlpha?: boolean;
}

export interface LegendsBehaviorState extends LegendsBehaviorOptions {
  enabled: boolean;
  titles: NonNullable<LegendsBehaviorOptions['titles']>;
  placements: NonNullable<LegendsBehaviorOptions['placements']>;
}

export class LegendsBehavior extends Behavior<LegendsBehaviorOptions, LegendsBehaviorState> {
  static id: 'legends';
  state: LegendsBehaviorState;
  legends(options?: LegendsBehaviorOptions | false | null): this | LegendsBehaviorState;
  enabled(value?: boolean): boolean | this;
}

export interface LayoutBehaviorOptions {
  positionAttribute?: string;
  layoutType?: 'worker:force3d' | 'gpu-force' | 'd3force3d' | 'worker:jitter' | 'static' | string;
  parameters?: Record<string, unknown>;
  running?: boolean;
  preserveRunState?: boolean;
}

export interface LayoutBehaviorState {
  positionAttribute: string;
}

export class LayoutBehavior extends Behavior<LayoutBehaviorOptions, LayoutBehaviorState> {
  static id: 'layout';
  state: LayoutBehaviorState;
  type(value?: LayoutBehaviorOptions['layoutType'], options?: { preserveRunState?: boolean; emitChange?: boolean }): string | this;
  positionAttribute(value?: string): string | this;
  parameters(values?: Record<string, unknown>, options?: { silent?: boolean }): Record<string, unknown> | this;
  start(reason?: string): this;
  stop(reason?: string): this;
  reheat(reason?: string): this;
  reset(options?: { reason?: string }): this;
  runState(): string;
  isDynamic(): boolean;
}

export interface AppearanceBehaviorOptions {
  nodeShape?: NodeShape | 'y';
  edgeDecoration?: EdgeDecoration;
  edgeArrowHead?: EdgeArrowHead;
  edgeRouting?: EdgeRouting;
  edgeSelfLoops?: boolean;
  edgeArrowScale?: number;
  background?: string | number[] | ArrayBufferView | null;
  clearColor?: string | number[] | ArrayBufferView | null;
  edgeTransparencyMode?: string;
  nodeSizeScale?: number;
  nodeOpacityScale?: number;
  nodeOutlineWidthScale?: number;
  edgeWidthScale?: number;
  edgeOpacityScale?: number;
  nodeBlendWithEdges?: boolean;
  edgeWidthClampToNodeDiameter?: boolean;
  edgeFastRendering?: boolean;
  edgeAdaptiveQuality?: Record<string, unknown> | null;
  shadedEnabled?: boolean;
  shadedNodes?: boolean;
  shadedEdges?: boolean;
  shadedLightDirection?: number[] | null;
  shadedLightColor?: string | number[] | null;
  shadedAmbientTopColor?: string | number[] | null;
  shadedAmbientBottomColor?: string | number[] | null;
  shadedDiffuseStrength?: number;
  shadedAmbientStrength?: number;
  shadedSpecularColor?: string | number[] | null;
  shadedSpecularStrength?: number;
  shadedShininess?: number;
  ambientOcclusionEnabled?: boolean;
  ambientOcclusionNodes?: boolean;
  ambientOcclusionEdges?: boolean;
  ambientOcclusionStrength?: number;
  ambientOcclusionRadius?: number;
  ambientOcclusionBias?: number;
  ambientOcclusionMode?: string;
  ambientOcclusionIntensityScale?: number;
  ambientOcclusionIntensityShift?: number;
  ambientOcclusionQuality?: string;
  nodeStyle?: {
    shape?: NodeShape;
    sizeScale?: number;
    opacityScale?: number;
    outlineWidthScale?: number;
    blendWithEdges?: boolean;
  };
  edgeStyle?: {
    arrowHead?: EdgeArrowHead;
    routing?: EdgeRouting;
    selfLoops?: boolean;
    arrowScale?: number;
    decoration?: EdgeDecoration;
    widthScale?: number;
    opacityScale?: number;
    fastRendering?: boolean;
    clampToNodeDiameter?: boolean;
    adaptiveQuality?: Record<string, unknown> | null;
  };
  shaded?: {
    enabled?: boolean;
    nodes?: boolean;
    edges?: boolean;
    lightDirection?: number[] | null;
    lightColor?: string | number[] | null;
    ambientTopColor?: string | number[] | null;
    ambientBottomColor?: string | number[] | null;
    diffuseStrength?: number;
    ambientStrength?: number;
    specularColor?: string | number[] | null;
    specularStrength?: number;
    shininess?: number;
  };
  ambientOcclusion?: {
    enabled?: boolean;
    nodes?: boolean;
    edges?: boolean;
    strength?: number;
    radius?: number;
    bias?: number;
    mode?: string;
    intensityScale?: number;
    intensityShift?: number;
    quality?: string;
  };
}

export interface AppearanceBehaviorState {
  background: number[] | null;
  edgeTransparencyMode: string;
  nodeStyle: {
    shape: NodeShape;
    sizeScale: number;
    opacityScale: number;
    outlineWidthScale: number;
    blendWithEdges: boolean;
  };
  edgeStyle: {
    arrowHead: EdgeArrowHead;
    routing: EdgeRouting;
    selfLoops: boolean;
    arrowScale: number;
    decoration: EdgeDecoration;
    widthScale: number;
    opacityScale: number;
    clampToNodeDiameter: boolean;
    fastRendering: boolean;
    adaptiveQuality: Record<string, unknown> | null;
  };
  shaded: {
    enabled: boolean;
    nodes: boolean;
    edges: boolean;
    lightDirection: number[] | null;
    lightColor: number[] | null;
    ambientTopColor: number[] | null;
    ambientBottomColor: number[] | null;
    diffuseStrength: number | null;
    ambientStrength: number | null;
    specularColor: number[] | null;
    specularStrength: number | null;
    shininess: number | null;
  };
  ambientOcclusion: {
    supported: boolean;
    enabled: boolean;
    nodes: boolean;
    edges: boolean;
    strength: number | null;
    radius: number | null;
    bias: number | null;
    mode: string | null;
    intensityScale: number | null;
    intensityShift: number | null;
    quality: string | null;
  };
}

export class AppearanceBehavior extends Behavior<AppearanceBehaviorOptions, AppearanceBehaviorState> {
  static id: 'appearance';
  state: AppearanceBehaviorState;
  appearance(options?: AppearanceBehaviorOptions): this | AppearanceBehaviorState;
  background(value?: AppearanceBehaviorOptions['background']): number[] | null | this;
  shadedEnabled(value?: boolean): boolean | this;
  supportsAmbientOcclusion(): boolean;
}

export interface MapperChannelConfig {
  type?: string;
  serializable?: boolean;
  unsupported?: boolean;
  attributes?: string | string[] | null;
  from?: string | string[] | null;
  transformType?: string;
  transformPower?: number;
  colormap?: string;
  alpha?: number;
  clamp?: boolean | { min?: boolean; max?: boolean };
  divergent?: boolean;
  endpoints?: string;
  nodeAttribute?: string;
  domain?: (number | string)[];
  range?: unknown[];
  value?: unknown;
  defaultValue?: unknown;
  rules?: MapperChannelConfig[];
  __ui?: Record<string, unknown> | null;
  meta?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface MapperModeConfig {
  channels?: Record<string, MapperChannelConfig>;
}

export interface MappersBehaviorOptions {
  node?: MapperModeConfig;
  edge?: MapperModeConfig;
  label?: MappersBehaviorState['label'];
  nodeChannels?: Record<string, MapperChannelConfig>;
  edgeChannels?: Record<string, MapperChannelConfig>;
  labelChannels?: Partial<Record<import('../index.js').LabelMapperChannel, MapperChannelConfig>>;
}

export interface MappersBehaviorState {
  label: MappersBehaviorState['node'];
  node: {
    mode: string | null;
    defaultId: string | null;
    mappers: Record<string, { channels: Record<string, MapperChannelConfig> }>;
  };
  edge: {
    mode: string | null;
    defaultId: string | null;
    mappers: Record<string, { channels: Record<string, MapperChannelConfig> }>;
  };
}

export class MappersBehavior extends Behavior<MappersBehaviorOptions, MappersBehaviorState> {
  static id: 'mappers';
  state: MappersBehaviorState;
  mappers(options?: MappersBehaviorOptions): this | MappersBehaviorState;
  getSerializedChannelConfig(mode: 'node' | 'edge' | 'label', channel: string): MapperChannelConfig;
  setChannelConfig(mode: 'node' | 'edge' | 'label', channel: string, config: MapperChannelConfig): boolean;
}

export interface FilterRule {
  id?: string;
  scope?: 'node' | 'edge' | string;
  type?: string;
  attribute?: string;
  min?: number;
  max?: number;
  values?: string[];
  value?: unknown;
  operator?: string;
  [key: string]: unknown;
}

export interface FilterBehaviorOptions {
  id?: string;
  name?: string;
  scope?: 'render' | 'render+layout' | string;
  rules?: FilterRule[];
  nodeRules?: FilterRule[];
  edgeRules?: FilterRule[];
}

export interface FilterBehaviorState {
  enabled: boolean;
  scope: string;
  options: Record<string, unknown> | null;
  nodeCount?: number;
  edgeCount?: number;
  baseNodeCount?: number;
  baseEdgeCount?: number;
  error?: unknown;
}

export class FilterBehavior extends Behavior<FilterBehaviorOptions, FilterBehaviorState> {
  static id: 'filters';
  state: FilterBehaviorState;
  filters(options?: FilterBehaviorOptions): this | FilterBehaviorState;
  replaceRules(options: FilterBehaviorOptions): this;
  clear(): this;
}

export interface ExporterBehaviorOptions {
  baseName?: string;
  name?: string;
  filename?: string;
  format?: 'png' | 'jpeg' | 'webp' | 'svg' | string;
  /** Choose how the graph is represented inside the SVG file. */
  svgMode?: FigureSvgMode;
  preset?: string | null;
  width?: number | null;
  height?: number | null;
  customSize?: { width?: number | null; height?: number | null };
  supersampling?: number | boolean | 'auto';
  includeLabels?: boolean;
  includeLegends?: boolean;
  includeInterface?: boolean;
  legendScale?: number;
  transparentBackground?: boolean;
  alphaMode?: 'straight' | 'premultiplied' | string;
  showFrame?: boolean;
}

export interface ExporterBehaviorState extends ExporterBehaviorOptions {
  baseName: string;
  format: string;
  preset: string | null;
  width: number | null;
  height: number | null;
  supersampling: number;
  includeLabels: boolean;
  includeLegends: boolean;
  includeInterface: boolean;
  legendScale: number;
  transparentBackground: boolean;
  alphaMode: string;
}

export class ExporterBehavior extends Behavior<ExporterBehaviorOptions, ExporterBehaviorState> {
  static id: 'exporter';
  state: ExporterBehaviorState;
  getResolvedOptions(overrides?: ExporterBehaviorOptions): ExporterBehaviorOptions & {
    resolvedSvgMode: 'vector' | 'hybrid';
    svgEffects: string[];
    svgWarning: string;
    fitsCapability: boolean;
  };
  exporter(options?: ExporterBehaviorOptions): this | ExporterBehaviorState;
  baseName(value?: string): string | this;
  format(value?: string): string | this;
  includeInterface(value?: boolean): boolean | this;
  legendScale(value?: number): number | this;
}

export interface InterfaceBehaviorOptions {
  compactBreakpoint?: number;
  fullscreenBreakpoint?: number;
  preferredDockSide?: DockSide;
  restorePrompt?: boolean;
}

export class InterfaceBehavior extends Behavior<InterfaceBehaviorOptions, HeliosInterfaceState> {
  static id: 'interface';
  state: HeliosInterfaceState;
  compactBreakpoint(value?: number): number | this;
  fullscreenBreakpoint(value?: number): number | this;
  dockSide(value?: DockSide): DockSide | this;
  toggleDockSide(): this;
  mode(): InterfaceMode;
  isCompact(): boolean;
  isFullscreen(): boolean;
  viewportWidth(): number | null;
  setViewportWidth(width: number | null, options?: { silent?: boolean }): this;
  controlsOpen(value?: boolean): boolean | this;
  openControlsSurface(): this;
  closeControlsSurface(): this;
  activateControl(panelId: string): this;
  clearActiveControl(): this;
  resumePrompt(): HeliosInterfaceResumePrompt | null;
  ensurePersistenceReady(): Promise<this>;
  restoreInterfaceState(snapshot?: Partial<HeliosInterfaceState>, options?: Record<string, unknown>): this;
  resumeSession(options?: HeliosStorageRestoreSessionOptions & { markFinished?: boolean }): Promise<PersistenceEnvelope<HeliosSessionPayload> | null>;
  startFresh(options?: { markFinished?: boolean; deletePendingSession?: boolean; delete?: boolean }): Promise<boolean>;
}

export interface HeliosBuiltInBehaviorMap {
  appearance: AppearanceBehavior;
  exporter: ExporterBehavior;
  mappers: MappersBehavior;
  filters: FilterBehavior;
  interface: InterfaceBehavior;
  layout: LayoutBehavior;
  legends: LegendsBehavior;
  labels: LabelsBehavior;
  hover: HoverBehavior;
  selection: SelectionBehavior;
}

export interface HeliosBuiltInBehaviorOptionsMap {
  appearance: AppearanceBehaviorOptions;
  exporter: ExporterBehaviorOptions;
  mappers: MappersBehaviorOptions;
  filters: FilterBehaviorOptions;
  interface: InterfaceBehaviorOptions;
  layout: LayoutBehaviorOptions;
  legends: LegendsBehaviorOptions;
  labels: LabelsBehaviorOptions;
  hover: HoverBehaviorOptions;
  selection: SelectionBehaviorOptions;
}

export type HeliosBehaviorSnapshot = Partial<Record<string, Record<string, unknown>>>;

export interface BehaviorConfigObject extends Partial<{
  [K in keyof HeliosBuiltInBehaviorOptionsMap]:
    | boolean
    | HeliosBuiltInBehaviorOptionsMap[K]
    | HeliosBuiltInBehaviorMap[K];
}> {
  use?: string | Behavior | Array<string | Behavior>;
  options?: Partial<HeliosBuiltInBehaviorOptionsMap>;
}

export interface HeliosBehaviorNamespace {
  (name: keyof HeliosBuiltInBehaviorMap): HeliosBuiltInBehaviorMap[keyof HeliosBuiltInBehaviorMap] | null;
  (name: string): Behavior | null;
  appearance: AppearanceBehavior;
  exporter: ExporterBehavior;
  mappers: MappersBehavior;
  filters: FilterBehavior;
  interface: InterfaceBehavior;
  layout: LayoutBehavior;
  legends: LegendsBehavior;
  labels: LabelsBehavior;
  hover: HoverBehavior;
  selection: SelectionBehavior;
  manager: BehaviorManager | null;
  registry: BehaviorRegistry | null;
}

/** Public handle returned by enableAttributeTracking(). */
export interface AttributeTracker {
  enable(nodeAttribute: string | null, edgeAttribute: string | null, options?: object): void;
  disable(scope?: 'node' | 'edge'): void;
}

export class Helios extends EventTarget {
  interactionCursors(): HeliosInteractionCursors;
  interactionCursors(options: HeliosInteractionCursors): this;
  editing(): boolean;
  editing(enabled: boolean): this;
  deleteSelection(): { nodes: number; edges: number };
  inspectElement(scope: 'node' | 'edge', id: number): InspectedElement | null;
  setElementAttribute(scope: 'node' | 'edge', id: number, name: string, value: unknown): this;
  addNode(options?: { position?: [number, number, number] }): number;
  addEdge(source: number, target: number): number;
  getNodeIndicesInArea(area: NodeSelectionArea): Promise<number[]>;
  static STATES: Readonly<{
    FILTERED: number;
    SELECTED: number;
    HIGHLIGHTED: number;
  }>;
  static readonly EDGE_ARROW_HEADS: typeof import('../index.js').EDGE_ARROW_HEADS;
  static readonly EDGE_DECORATION_FLAGS: typeof import('../index.js').EDGE_DECORATION_FLAGS;
  static STATE_BITS: typeof Helios.STATES;
  static UI_BINDINGS: Readonly<Record<string, unknown>>;
  nodeMapper: MapperCollection;
  edgeMapper: MapperCollection;
  /** Read node attributes to style only the labels considered for placement. */
  labelMapper: MapperCollection<import('../index.js').LabelMapperChannel>;
  mappers(): { nodeMapper: MapperCollection; edgeMapper: MapperCollection; labelMapper: MapperCollection<import('../index.js').LabelMapperChannel> };
  mappers(replacements: { nodeMapper?: Mapper | null; edgeMapper?: Mapper | null; labelMapper?: Mapper | null }): this;
  behavior: HeliosBehaviorNamespace;
  behaviors: BehaviorManager;
  storage: HeliosStorageManager;
  states: HeliosStateManager;
  network: HeliosNetwork | null;
  ui: HeliosUI | null;
  ready: Promise<this>;
  constructor(network?: HeliosNetwork | null, options?: HeliosOptions);
  hasBehavior(name: string): boolean;
  getBehavior<K extends keyof HeliosBuiltInBehaviorMap>(name: K): HeliosBuiltInBehaviorMap[K] | null;
  getBehavior(name: string): Behavior | null;
  registerBehavior<T extends Behavior>(name: string, behaviorCtor: new (options?: any) => T): this;
  useBehavior<K extends keyof HeliosBuiltInBehaviorOptionsMap>(name: K, behaviorOrOptions?: HeliosBuiltInBehaviorOptionsMap[K] | true): HeliosBuiltInBehaviorMap[K];
  useBehavior<T extends Behavior>(name: string, behaviorOrOptions: T): T;
  serializeBehaviorState(): HeliosBehaviorSnapshot;
  restoreBehaviorState(snapshot?: HeliosBehaviorSnapshot): this;
  serializeVisualizationState(options?: ExportVisualizationStateOptions): PersistenceEnvelope<HeliosVisualizationStatePayload>;
  exportVisualizationState(options?: ExportVisualizationStateOptions): PersistenceEnvelope<HeliosVisualizationStatePayload> | string | Blob;
  importVisualizationState(source: PersistenceEnvelope<HeliosVisualizationStatePayload> | string, options?: Record<string, unknown>): Promise<PersistenceEnvelope<HeliosVisualizationStatePayload>>;
  restoreVisualizationState(source: PersistenceEnvelope<HeliosVisualizationStatePayload> | string, options?: Record<string, unknown>): Promise<PersistenceEnvelope<HeliosVisualizationStatePayload>>;
  getAttachedVisualizationState(network?: HeliosNetwork | null, options?: AttachedVisualizationStateOptions): PersistenceEnvelope<HeliosVisualizationStatePayload> | null;
  attachVisualizationStateToNetwork(snapshot?: PersistenceEnvelope<HeliosVisualizationStatePayload> | null, options?: AttachedVisualizationStateOptions): this;
  clearAttachedVisualizationState(options?: AttachedVisualizationStateOptions): this;
  saveNetwork(format?: PortableNetworkFormat, options?: { output?: PortableNetworkOutputFormat; saveOptions?: Record<string, unknown> }): Promise<Uint8Array | ArrayBuffer | string | Blob>;
  savePortableNetwork(format?: PortableNetworkFormat, options?: SavePortableNetworkOptions): Promise<Uint8Array | ArrayBuffer | string | Blob>;
  cameraPose(): CameraPose;
  cameraControls(): CameraControlsSnapshot;
  cameraControls(options: CameraControlsOptions): this;
  cameraTargetNodes(nodeIndices: ArrayLike<number> | Iterable<number>, options?: CameraTargetNodeOptions): this;
  cameraTargetNodes(): number[];
  cameraFollowNodes(nodeIndices: ArrayLike<number> | Iterable<number>, options?: CameraTargetNodeOptions): this;
  cameraFollowNodes(): number[];
  setCameraPose(pose: Partial<CameraPose>, options?: CameraPoseOptions): this;
  transitionCamera(pose: Partial<CameraPose>, options?: CameraTransitionOptions): Promise<this>;
  stopCameraTransition(): this;
  frameNetwork(options?: FrameNetworkOptions): this;
  nodeHoverStyle(): NodeHoverStyle | null;
  nodeHoverStyle(style: NodeHoverStyle): this;
  edgeHoverStyle(): EdgeHoverStyle | null;
  edgeHoverStyle(style: EdgeHoverStyle): this;
  hoverStyleFromHighlight(): boolean;
  hoverStyleFromHighlight(value: boolean): this;
  highlightConnectedEdges(): boolean;
  highlightConnectedEdges(value: boolean): this;
  interactionRenderOrder(): boolean;
  interactionRenderOrder(value: boolean): this;
  /** Read the active density configuration with its canonical weightScale. */
  density(): DensitySettings & { diverging: boolean; activeColormap: string; valueDomain: number[] | null };
  /** Update density in one call, or pass false or null to disable the overlay. */
  density(options: DensityOptions | false | null): this;
  setNodeHoverStyle(style: NodeHoverStyle): this;
  setEdgeHoverStyle(style: EdgeHoverStyle): this;
  setHoverStyleFromHighlight(value: boolean): this;
  setHighlightConnectedEdges(value: boolean): this;
  mode(): HeliosMode;
  setMode(mode: HeliosMode, options?: Record<string, unknown>): Promise<this>;
  loadNetwork(source: Blob | File | ArrayBuffer | Uint8Array | string, options?: Record<string, unknown>): Promise<unknown>;
}

export interface DensitySettings {
  enabled: boolean;
  property: string;
  compareProperty: string;
  qualityScale: number;
  bandwidth: number;
  weightScale: number;
  topographic: boolean;
  scaleWithZoom: boolean;
  comparisonMode: 'difference' | 'logRatio';
  normalizeVs: boolean;
  epsilon: number;
  logRatioRange: number;
  maskThreshold: number;
  logRatioZScore: boolean;
  logRatioSupportCorrection: boolean;
  colormap: string;
  logRatioColormap: string;
  divergingColormap: string;
  interactionFilter: string;
}

export interface DensityOptions extends Partial<DensitySettings>, Record<string, unknown> {
  /** Overall density intensity, also available as weightScale. */
  weight?: number;
}

export type HeliosCursorAction =
  | 'idle' | 'hoverNode' | 'hoverEdge' | 'pick'
  | 'pan' | 'rotate' | 'zoomIn' | 'zoomOut' | 'rectangle' | 'lasso'
  | 'moveNodes' | 'dragNodes' | 'pinNodes' | 'addNode' | 'addEdge' | 'drawEdge'
  | 'removeNode' | 'removeEdge';
export type HeliosInteractionCursors = boolean | Partial<Record<HeliosCursorAction, string | false>>;

export interface HeliosOptions extends Record<string, unknown> {
  /** Draw and pick self-loops around their node. Defaults to false. */
  edgeSelfLoops?: boolean;
  container?: string | HTMLElement | null;
  canvas?: HTMLCanvasElement | null;
  renderer?: 'auto' | 'webgpu' | 'webgl';
  antialias?: boolean | number;
  supersampling?: number | boolean | 'auto';
  powerPreference?: 'high-performance' | 'low-power';
  webglContextAttributes?: WebGLContextAttributes;
  webgpuAdapterOptions?: GPURequestAdapterOptions;
  webgpuDeviceDescriptor?: GPUDeviceDescriptor;
  webgpuCanvasConfiguration?: Partial<GPUCanvasConfiguration>;
  hoverStyleFromHighlight?: boolean;
  highlightConnectedEdges?: boolean;
  hoverAffectsOtherElements?: boolean;
  interactionRenderOrder?: boolean;
  renderOrderInteractions?: boolean;
  interactionRenderOrderHoverConnectedEdges?: boolean;
  interactionRenderOrderSelectedConnectedEdges?: boolean;
  interactionRenderOrderHighlightedConnectedEdges?: boolean;
  mode?: HeliosMode;
  networkName?: string | null;
  networkSource?: Partial<HeliosNetworkSource> | null;
  autoCleanup?: boolean;
  disposeNetworkOnDestroy?: boolean;
  legends?: LegendsBehaviorOptions;
  labels?: LabelsBehaviorOptions;
  density?: boolean | DensityOptions;
  densityInteractionFilter?: DensityInteractionFilter;
  editing?: boolean;
  interactionCursors?: HeliosInteractionCursors;
  quickControls?: boolean | HeliosQuickControlsOptions;
  ui?: boolean | HeliosUIAutoOptions;
  /**
   * Built-in behaviors attach by default. Pass an object to tune individual
   * behaviors, custom behavior instances to attach extra behavior, or `false`
   * to opt out of default behavior attachment.
  */
  behaviors?: false | string | Behavior | Array<string | Behavior> | BehaviorConfigObject;
  storage?: false | true | HeliosStorageConfig | HeliosStorageManager;
  session?: false | true | Record<string, unknown>;
  workspaceId?: string;
  networkPersistence?: Record<string, unknown>;
  positionPersistence?: Record<string, unknown>;
  sessionThumbnail?: boolean | Record<string, unknown>;
  autosyncInteractionIdleMs?: number | false;
  interactionIdleMs?: number | false;
  fileDrop?: boolean | HeliosFileDropOptions;
  networkFileDrop?: boolean | HeliosFileDropOptions;
  dragAndDropNetwork?: boolean | HeliosFileDropOptions;
}


export class HeliosFilter {
  constructor(options?: Record<string, unknown>);
  addRule(rule: FilterRule): this;
  clearRules(): this;
  toGraphFilterOptions(): Record<string, unknown>;
}

export class Layout {
  constructor(...args: any[]);
  /** Hold nodes at world-space xyz coordinates. Omitted nodes resume layout motion. */
  setNodeConstraints?(pins: ReadonlyMap<number, ArrayLike<number>>, changedIds?: Iterable<number>): void;
}

export class StaticLayout extends Layout {}
export class WorkerLayout extends Layout {
  setNodeConstraints: NonNullable<Layout['setNodeConstraints']>;
}
export class D3Force3DLayout extends Layout {
  setNodeConstraints: NonNullable<Layout['setNodeConstraints']>;
}
export class GpuForceLayout extends Layout {
  setNodeConstraints: NonNullable<Layout['setNodeConstraints']>;
  readNodePositions(ids: Iterable<number>): Promise<Float32Array>;
}
export interface LayoutTuningFeatures {
  nodeCount: number;
  edgeCount: number;
  avgDegree: number;
  density: number;
  degreeVariance: number;
  isolateFraction: number;
  componentProxy: number;
  communityCount: number;
  vector: number[];
}
export interface LayoutTuningParameter {
  coefficients: number[];
  clamp: [number, number];
}
export interface LayoutTuningModel {
  version: number;
  featureNames: string[];
  parameters: Record<string, LayoutTuningParameter>;
}
export const DEFAULT_LAYOUT_TUNING_MODEL: LayoutTuningModel;
export function extractLayoutTuningFeatures(network: HeliosNetwork | null, hints?: Record<string, unknown>): LayoutTuningFeatures;
export function predictLayoutTuningOptions(
  network: HeliosNetwork | null,
  options?: {
    model?: LayoutTuningModel | false | ((features: LayoutTuningFeatures, baseOptions: Record<string, number>) => Record<string, number>);
    baseOptions?: Record<string, number>;
    hints?: Record<string, unknown>;
  },
): Record<string, number>;

export class PositionDelegate {
  constructor(...args: any[]);
}

export class GpuForcePositionDelegate extends PositionDelegate {}

export interface MapperChannelBuilder {
  from(attributes: string | string[]): this;
  constant(value: unknown): this;
  linear(domain: number[], range: number[]): this;
  categorical(domain: unknown[], range: unknown[]): this;
  threshold(bounds: number[], range: unknown[]): this;
  colormap(name: string, options?: Partial<MapperChannelConfig>): this;
  default(value: unknown): this;
  passthrough(): this;
  transform(fn: (value: any, item: any, context: any) => unknown): this;
  scale(fn: (...args: any[]) => unknown): this;
  rule(config: MapperChannelConfig): this;
  nodeAttribute(name: string, endpoints?: 'source' | 'destination' | 'both'): this;
  nodeToEdge(): this;
  done(): Mapper;
}

export class Mapper {
  constructor(...args: any[]);
  channel(name: string): MapperChannelBuilder;
}

export class MapperCollection<Channel extends string = string> {
  constructor(mode?: 'node' | 'edge' | 'label', network?: HeliosNetwork | null, onChange?: (() => void) | null, debug?: unknown);
  createMapper(id: string): Mapper;
  channel(name: Channel): MapperChannelBuilder;
}

export function createDefaultMappers(...args: any[]): unknown;
export const VISUAL_ATTRIBUTES: Readonly<Record<string, unknown>>;
export class VisualAttributes {
  constructor(...args: any[]);
}

export const colormaps: Record<string, unknown>;
export const DEFAULT_NODE_COLORMAP: string;
export function createCategoricalColormap(...args: any[]): unknown;
export function createColormapScale(...args: any[]): unknown;
export function colormapToScheme(...args: any[]): unknown;
export function colormapToInterpolator(...args: any[]): unknown;
export function decodeColormapData(...args: any[]): unknown;
export function base64ToUint8Array(value: string): Uint8Array;

export const FIGURE_EXPORT_PRESETS: readonly unknown[];
export function buildFigureExportPresetList(...args: any[]): unknown[];
export function getFigureExportCapability(...args: any[]): Record<string, unknown>;
export function resolveFigureExportOptions(...args: any[]): Record<string, unknown>;

export function captureCameraPose(camera: unknown): CameraPose;
export function applyCameraPose(camera: unknown, pose: Partial<CameraPose>, options?: { update?: boolean }): void;
export function mergeCameraPose(basePose: Partial<CameraPose>, patch?: Partial<CameraPose>): CameraPose;
export function createYawPitchQuaternion(yawRadians?: number, pitchRadians?: number): [number, number, number, number];

export class CameraTransitionController {
  constructor(options?: { requestRender?: (() => void) | null });
  stop(): this;
  transition(camera: unknown, options?: { fromPose?: Partial<CameraPose>; toPose?: Partial<CameraPose>; durationMs?: number }): Promise<void>;
}

export const BEHAVIOR_IDS: readonly [
  'appearance',
  'exporter',
  'mappers',
  'filters',
  'interface',
  'layout',
  'legends',
  'labels',
  'hover',
  'selection',
];

export function createDefaultBehaviorRegistry(): BehaviorRegistry;

export const PERSISTENCE_SCHEMA_VERSION: number;
export const PERSISTENCE_KINDS: Readonly<{
  preferences: 'preferences';
  visualization: 'visualization';
  session: 'session';
}>;

export function createDefaultPreferencesState(value?: Partial<HeliosPreferencesState>): HeliosPreferencesState;
export function createDefaultUIState(value?: Partial<HeliosUIState>): HeliosUIState;
export function createDefaultNetworkSource(value?: Partial<HeliosNetworkSource>): HeliosNetworkSource;
export function createPersistenceEnvelope(kind: 'preferences', payload: Partial<HeliosPreferencesState>, metadata?: Record<string, unknown>): PersistenceEnvelope<HeliosPreferencesState>;
export function createPersistenceEnvelope(kind: 'visualization', payload: Partial<HeliosVisualizationStatePayload>, metadata?: Record<string, unknown>): PersistenceEnvelope<HeliosVisualizationStatePayload>;
export function createPersistenceEnvelope(kind: 'session', payload: Partial<HeliosSessionPayload>, metadata?: Record<string, unknown>): PersistenceEnvelope<HeliosSessionPayload>;
export function migratePersistenceEnvelope(source: unknown, expectedKind?: 'preferences'): PersistenceEnvelope<HeliosPreferencesState>;
export function migratePersistenceEnvelope(source: unknown, expectedKind: 'visualization'): PersistenceEnvelope<HeliosVisualizationStatePayload>;
export function migratePersistenceEnvelope(source: unknown, expectedKind: 'session'): PersistenceEnvelope<HeliosSessionPayload>;
export function parsePersistenceEnvelope(source: unknown, expectedKind?: 'preferences'): PersistenceEnvelope<HeliosPreferencesState>;
export function parsePersistenceEnvelope(source: unknown, expectedKind: 'visualization'): PersistenceEnvelope<HeliosVisualizationStatePayload>;
export function parsePersistenceEnvelope(source: unknown, expectedKind: 'session'): PersistenceEnvelope<HeliosSessionPayload>;
export function serializePersistenceEnvelope(envelope: PersistenceEnvelope<any>, pretty?: boolean): string;

export class LocalStoragePreferenceStore {
  constructor(options?: { storage?: Storage | null; key?: string; unfinishedSessionKey?: string });
  read(): Promise<unknown>;
  write(value: unknown): Promise<unknown>;
  clear(): Promise<void>;
  unfinishedSessionKeyFor(workspaceId?: string | null): string;
  getUnfinishedSessionId(workspaceId?: string | null): Promise<string | null>;
  setUnfinishedSessionId(id: string | null, workspaceId?: string | null): Promise<string | null>;
}

export class IndexedDBSessionStore {
  constructor(options?: { indexedDB?: IDBFactory | null; dbName?: string; storeName?: string; version?: number });
  put(record: PersistenceEnvelope<HeliosSessionPayload>): Promise<PersistenceEnvelope<HeliosSessionPayload>>;
  get(id: string): Promise<PersistenceEnvelope<HeliosSessionPayload> | null>;
  getAll(): Promise<Array<PersistenceEnvelope<HeliosSessionPayload>>>;
  delete(id: string): Promise<boolean>;
}

export function createMemoryStorage(): Storage;
export function createMemoryIndexedDBFactory(): IDBFactory;


export interface StateEntryUI {
  label?: string;
  controller?: string;
  min?: number;
  max?: number;
  step?: number;
  domain?: unknown;
  options?: unknown;
  debounceMs?: number;
  throttleMs?: number;
  transform?: unknown;
}

export interface StateEntryDescriptor<T = unknown> {
  description?: string;
  default?: T;
  defaultValue?: T;
  type?: 'number' | 'boolean' | 'string' | 'enum' | 'object' | 'array';
  scope?: StorageStateScope;
  persist?: boolean;
  aliases?: string[];
  ui?: StateEntryUI;
  getter?: () => T;
  get?: () => T;
  setter?: (value: T, options?: Record<string, unknown>) => void;
  set?: (value: T, options?: Record<string, unknown>) => void;
  subscribe?: (callback: (value: T, detail?: Record<string, unknown>) => void) => (() => void) | void;
  binder?: (context: Record<string, unknown>) => (() => void) | void;
  serialize?: (value: T, options?: Record<string, unknown>) => unknown;
  deserialize?: (value: unknown, options?: Record<string, unknown>) => T;
  equals?: (a: T, b: T) => boolean;
}

export interface StorageManagerCapabilities {
  persistent: boolean;
  sessions: boolean;
  network: boolean;
  remote: boolean;
}

export interface HeliosStorageConfig extends Record<string, unknown> {
  type?: 'dummy' | 'memory' | 'browser' | 'remote' | string;
  kind?: string;
  sessionId?: string;
  id?: string;
  workspaceId?: string;
  persistNetwork?: boolean;
  client?: Record<string, unknown>;
}

export class HeliosStateManager extends EventTarget {
  constructor(options?: Record<string, unknown>);
  register(owner: unknown, prefix: string, entries: Record<string, StateEntryDescriptor>): () => void;
  entry(key: string): StateEntryDescriptor | null;
  get(key: string, fallback?: unknown): unknown;
  set(key: string, value: unknown, options?: Record<string, unknown>): Record<string, unknown> | null;
  reset(keyOrPrefix: string, options?: Record<string, unknown>): { reset: boolean; entries: Array<Record<string, unknown>> };
  status(keyOrPrefix: string, options?: Record<string, unknown>): Record<string, unknown>;
  subscribe(keyOrPrefix: string, callback: (value: unknown, detail?: Record<string, unknown>) => void, options?: Record<string, unknown>): () => void;
  restore(overrides?: Record<string, unknown>, options?: Record<string, unknown>): string[];
  serialize(): Record<string, unknown>;
  getOverrides(options?: Record<string, unknown>): Record<string, unknown>;
  overrideKeys(): string[];
  dirtyState(): Record<string, unknown>;
  transaction(callback: (transaction: StateTransaction) => void): StateTransactionResult;
  transaction(options: Record<string, unknown>, callback: (transaction: StateTransaction) => void): StateTransactionResult;
  bindings: StateBindingController;
  preferredKey(key: string): string;
}

export class StateBindingController {
  constructor(manager: HeliosStateManager);
  bind(key: string, entry: StateEntryDescriptor): () => void;
  unbind(key: string): boolean;
  destroy(): void;
}

export interface StateTransactionResult {
  changed: boolean;
  keys: string[];
  events: Array<Record<string, unknown>>;
}

export class StateTransaction {
  constructor(manager: HeliosStateManager, options?: Record<string, unknown>);
  set(key: string, value: unknown, options?: Record<string, unknown>): unknown;
  reset(keyOrPrefix: string, options?: Record<string, unknown>): unknown;
  result(): StateTransactionResult;
}

/** @deprecated Use HeliosStateManager. */
export type StateRegistry = HeliosStateManager;
/** @deprecated Use StateBindingController. */
export type BindingController = StateBindingController;

export class SessionStore {
  constructor(options?: Record<string, unknown>);
  put(record: Record<string, unknown>): Promise<Record<string, unknown>>;
  get(id: string): Promise<Record<string, unknown> | null>;
  getAll(): Promise<Array<Record<string, unknown>>>;
  delete(id: string): Promise<boolean>;
}

export class HeliosStorageManager extends EventTarget {
  capabilities: StorageManagerCapabilities;
  type: string;
  sessionId: string | null;
  ready: Promise<unknown>;
  constructor(options?: Record<string, unknown>);
  register(owner: unknown, prefix: string, entries: Record<string, StateEntryDescriptor>): () => void;
  register(prefix: string, entries: Record<string, StateEntryDescriptor>): () => void;
  entry(key: string): StateEntryDescriptor | null;
  get(key: string, fallback?: unknown): unknown;
  set(key: string, value: unknown, options?: Record<string, unknown>): Record<string, unknown> | null;
  reset(keyOrPrefix: string, options?: Record<string, unknown>): { reset: boolean; entries: Array<Record<string, unknown>> };
  setOverrideTrackingReady(ready?: boolean): boolean;
  status(keyOrPrefix: string, options?: Record<string, unknown>): Record<string, unknown>;
  keyStatus(keyOrPrefix: string, options?: Record<string, unknown>): Record<string, unknown>;
  persistenceStatus(): Record<string, unknown>;
  getDirtyState(): Record<string, unknown>;
  configure(options?: Record<string, unknown>): Record<string, unknown>;
  getPreferences(): HeliosPreferencesState;
  loadPreferences(): Promise<HeliosPreferencesState>;
  updatePreferences(patch?: Partial<HeliosPreferencesState>): Promise<HeliosPreferencesState>;
  markNetworkDirty(reason?: string): Record<string, unknown>;
  markPositionsDirty(reason?: string): Record<string, unknown>;
  setSessionNickname(nickname?: string | null, id?: string | null): Promise<unknown>;
  subscribe(keyOrPrefix: string, callback: (value: unknown, detail?: Record<string, unknown>) => void, options?: Record<string, unknown>): () => void;
  serializeSnapshot(options?: Record<string, unknown>): Record<string, unknown>;
  restoreSnapshot(snapshot?: Record<string, unknown>, options?: Record<string, unknown>): string[];
  serializeSessionSnapshot(options?: Record<string, unknown>): Promise<Record<string, unknown>>;
  deserializeSessionSnapshot(snapshot?: Record<string, unknown>): Record<string, unknown>;
  captureSessionThumbnail(options?: Record<string, unknown>): Promise<HeliosSessionThumbnail | null>;
  saveSessionSnapshot(options?: Record<string, unknown>): Promise<unknown>;
  restoreSessionSnapshot(snapshot?: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
  getOverrides(options?: Record<string, unknown>): Record<string, unknown>;
  overrideKeys(): string[];
  dirtyState(): Record<string, unknown>;
  transaction(callback: (transaction: StateTransaction) => void): StateTransactionResult;
  transaction(options: Record<string, unknown>, callback: (transaction: StateTransaction) => void): StateTransactionResult;
  bindings: StateBindingController;
  preferredKey(key: string): string;
  loadSession(sessionId?: string | null): Promise<unknown>;
  configureSession(options?: Record<string, unknown>): unknown;
  restoreActiveSession(options?: Record<string, unknown>): Promise<unknown>;
  saveSession(options?: Record<string, unknown>): Promise<unknown>;
  getSession(id: string): Promise<unknown | null>;
  listSessions(options?: Record<string, unknown>): Promise<Array<unknown>>;
  listSessionSummaries(options?: Record<string, unknown>): Promise<Array<Record<string, unknown>>>;
  getResumeSessions(options?: Record<string, unknown>): Promise<Array<Record<string, unknown>>>;
  getResumePrompt(options?: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  startNewSession(options?: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  resumeSession(sessionId?: string | null, options?: Record<string, unknown>): Promise<unknown>;
  restoreSession(sessionIdOrRecord?: string | Record<string, unknown> | null, options?: Record<string, unknown>): Promise<unknown>;
  deleteSession(id: string): Promise<boolean>;
  markSessionFinished(id?: string | null): Promise<unknown>;
  restorePortableStateFromNetwork(options?: Record<string, unknown>): Promise<unknown>;
  flush(options?: Record<string, unknown>): Promise<unknown>;
  flushAutosync(options?: Record<string, unknown>): Promise<unknown>;
  sync(options?: Record<string, unknown>): Promise<unknown>;
  destroy(): void;
}

export class DummyStorageManager extends HeliosStorageManager {}
export class BrowserStorageManager extends HeliosStorageManager {}
export class RemoteStorageManager extends HeliosStorageManager {}
export function createHeliosStorageManager(config?: false | true | HeliosStorageConfig | HeliosStorageManager, context?: Record<string, unknown>): HeliosStorageManager;
export const SCENE_PANEL_SCHEMA: Record<string, unknown>;
export const LABELS_PANEL_SCHEMA: Record<string, unknown>;
export const LEGENDS_PANEL_SCHEMA: Record<string, unknown>;
export const MAPPERS_PANEL_SCHEMA: Record<string, unknown>;
export const FILTERS_PANEL_SCHEMA: Record<string, unknown>;
export const LAYOUT_PANEL_SCHEMA: Record<string, unknown>;
export const SELECTION_PANEL_SCHEMA: Record<string, unknown>;
export function createPanelSchemaIndicator(options?: Record<string, unknown>): HTMLElement;
export function humanizeControlLabel(value?: unknown): string;
export function normalizePanelSchema(schema?: Record<string, unknown>): Record<string, unknown>;
export function panelSchemaKeys(schema?: Record<string, unknown>): string[];
export function panelSchemaSectionKeys(schema?: Record<string, unknown>, sectionId?: string): string[];
export function panelSchemaSectionStatus(schema?: Record<string, unknown>, sectionId?: string, storage?: HeliosStorageManager | null): string;
export function panelSchemaStatus(schema?: Record<string, unknown>, storage?: HeliosStorageManager | null): Record<string, unknown>;
export function resolvePanelItemLabel(item?: unknown, storage?: HeliosStorageManager | null): string;

export interface InspectorPanelOptions {
  id?: string;
  title?: string;
  editable?: boolean;
  dock?: string;
  position?: { x: number; y: number };
  collapsed?: boolean;
}

export class HeliosUI {
  helios: Helios | null;
  constructor(options?: Record<string, unknown>);
  /** Inspect clicked nodes and edges. Enable editable to offer the Edit network switch. */
  createInspectorPanel(options?: InspectorPanelOptions): { id: string; element: HTMLElement; setCollapsed(value: boolean): void };
  serializeState(): HeliosUIState;
  restoreState(state?: Partial<HeliosUIState>, options?: Record<string, unknown>): this;
}

export class UIAttribute<T = unknown> {
  constructor(options: Record<string, unknown>);
  static number<T = number>(options: Record<string, unknown>): UIAttribute<T>;
  static string<T = string>(options: Record<string, unknown>): UIAttribute<T>;
  static boolean<T = boolean>(options: Record<string, unknown>): UIAttribute<T>;
}

export class TabbedPanel {
  constructor(options?: Record<string, unknown>);
}

export class PanelStack {
  constructor(options?: Record<string, unknown>);
}

export function defineHeliosWebComponents(docOrWin?: Document | Window): void;
export function ensureDefaultStyles(doc?: Document): HTMLStyleElement | null;

export default Helios;
