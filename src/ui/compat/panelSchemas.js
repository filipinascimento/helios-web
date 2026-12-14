/**
 * The state schemas of the seven panels 0.12 built: for each panel, its
 * sections and the state keys each section shows, with their labels.
 *
 * They are data. The built-in views do not draw from them; the parity test
 * (tests/ui-generated-parity.test.js) asserts that every key they name is
 * shown by some built-in view. A host passes one to `HeliosSettingsView`
 * (`schema`) to get a panel of those settings, or reads its keys with
 * `panelSchemaKeys(schema)`. Their titles and labels are the English ones of
 * 0.12, not entries of the strings catalogue.
 *
 * Specification: docs/ui/spec/04_settings.md, section 8;
 * docs/ui/spec/14_compatibility.md, section 3.
 */

// The channels of a label mapping and their names: the same table as `LABEL_CHANNELS` of the engine
// (src/labels/labelMappings.js), which the interface does not import. tests/ui-generated-parity.test.js compares them.
const LABEL_CHANNELS = Object.freeze({
  color: 'Text color',
  size: 'Font size',
  weight: 'Font weight',
  style: 'Font style',
  outline: 'Outline width',
  outlineColor: 'Outline color',
});

/**
 * Built-in state schema for the Scene panel.
 *
 * @public
 */
export const SCENE_PANEL_SCHEMA = Object.freeze({
  id: 'scene',
  title: 'Scene',
  dock: 'left',
  sections: [
    {
      id: 'appearance',
      title: 'Appearance',
      items: [
        'ui.theme',
        'scene.dimension',
        'appearance.background',
        'appearance.edgeTransparencyMode',
        'appearance.nodeStyle.sizeScale',
        'appearance.nodeStyle.opacityScale',
        'appearance.nodeStyle.outlineWidthScale',
        'appearance.edgeStyle.widthScale',
        'appearance.edgeStyle.opacityScale',
        'appearance.edgeStyle.fastRendering',
        { key: 'appearance.edgeStyle.adaptiveQuality.enabled', label: 'Adaptive Edges' },
        { key: 'appearance.edgeStyle.adaptiveQuality.slowFrameThresholdMs', label: 'Slow Frame Threshold' },
        { key: 'appearance.edgeStyle.adaptiveQuality.slowFrameConsecutiveFrames', label: 'Averaging Frames' },
        { key: 'appearance.edgeStyle.adaptiveQuality.probeIntervalMs', label: 'Probe Interval' },
        { key: 'appearance.edgeStyle.adaptiveQuality.interactionHoldMs', label: 'Interaction Hold' },
        { key: 'appearance.edgeStyle.adaptiveQuality.fastDuringCamera', label: 'Fast During Camera' },
        { key: 'appearance.edgeStyle.adaptiveQuality.fastDuringLayout', label: 'Fast During Layout' },
        { type: 'custom', id: 'node-mappers', keyPrefix: 'mappers.node' },
        { type: 'custom', id: 'edge-mappers', keyPrefix: 'mappers.edge' },
        'appearance.shaded.enabled',
        'appearance.shaded.nodes',
        'appearance.shaded.edges',
        'appearance.shaded.lightDirection',
        'appearance.shaded.lightColor',
        'appearance.shaded.ambientTopColor',
        'appearance.shaded.ambientBottomColor',
        'appearance.shaded.diffuseStrength',
        'appearance.shaded.ambientStrength',
        'appearance.shaded.specularColor',
        'appearance.shaded.specularStrength',
        'appearance.shaded.shininess',
        'appearance.ambientOcclusion.enabled',
        'appearance.ambientOcclusion.nodes',
        'appearance.ambientOcclusion.edges',
        'appearance.ambientOcclusion.strength',
        'appearance.ambientOcclusion.radius',
        'appearance.ambientOcclusion.bias',
        'appearance.ambientOcclusion.mode',
        'appearance.ambientOcclusion.intensityScale',
        'appearance.ambientOcclusion.intensityShift',
        'appearance.ambientOcclusion.quality',
      ],
    },
    {
      id: 'labels',
      title: 'Labels',
      items: [
        'labels.mode',
        'labels.source',
        'labels.maxVisible',
        'labels.fontSizeScale',
        'labels.minScreenRadius',
        'labels.outlineWidth',
        'labels.offsetPx',
        'labels.maxChars',
        'labels.maxRows',
        'labels.stability',
        'labels.responsiveness',
        'labels.fill',
        'labels.outlineColor',
        'labels.fontFamily',
      ],
    },
    {
      id: 'advanced',
      title: 'Advanced',
      items: [
        'appearance.nodeStyle.sizeBase',
        'appearance.nodeStyle.semanticZoomExponent',
        'appearance.nodeStyle.opacityBase',
        'appearance.nodeStyle.outlineWidthBase',
        'appearance.edgeStyle.widthBase',
        'appearance.edgeStyle.opacityBase',
        'appearance.edgeStyle.endpointTrim',
        'appearance.supersampling',
        'appearance.nodeStyle.blendWithEdges',
        'appearance.edgeStyle.depthWrite',
        'appearance.edgeStyle.clampToNodeDiameter',
      ],
    },
  ],
});

/**
 * Built-in state schema for the Labels panel.
 *
 * @public
 */
export const LABELS_PANEL_SCHEMA = Object.freeze({
  id: 'labels',
  title: 'Labels',
  dock: 'right',
  sections: [
    {
      id: 'visibility',
      title: 'Visibility',
      items: [
        'labels.mode',
        'labels.source',
      ],
    },
    {
      id: 'limits',
      title: 'Limits',
      items: [
        'labels.maxVisible',
        'labels.minScreenRadius',
        'labels.maxChars',
        'labels.maxRows',
      ],
    },
    {
      id: 'stability',
      title: 'Stability',
      items: [
        'labels.stability',
        'labels.responsiveness',
      ],
    },
    {
      id: 'style',
      title: 'Style',
      items: [
        'labels.fontSizeScale',
        'labels.outlineWidth',
        'labels.offsetPx',
        'labels.fill',
        'labels.outlineColor',
        'labels.fontFamily',
      ],
    },
  ],
});

/**
 * Built-in state schema for the Legends panel.
 *
 * @public
 */
export const LEGENDS_PANEL_SCHEMA = Object.freeze({
  id: 'legends',
  title: 'Legends',
  dock: 'right',
  sections: [
    {
      id: 'visibility',
      title: 'Visibility',
      items: [
        'legends.enabled',
        'legends.respectDockInsets',
        'legends.showNodeColor',
        'legends.showLabelColor',
        'legends.showDensity',
        'legends.showEdgeColor',
        'legends.showNodeSize',
        'legends.showEdgeWidth',
      ],
    },
    {
      id: 'layout',
      title: 'Layout',
      items: [
        { key: 'legends.maxChars', inputMax: 512, suggested: [0, 64] },
        { key: 'legends.maxRows', inputMax: 8, suggested: [1, 8] },
        { key: 'legends.scale', inputMax: 3, suggested: [0.6, 3] },
        { key: 'legends.continuousHeight', inputMax: 320, suggested: [72, 320], step: 4 },
      ],
    },
    {
      id: 'custom',
      title: 'Custom',
      items: [
        { type: 'custom', id: 'legend-titles', keyPrefix: 'legends.titles' },
        { type: 'custom', id: 'legend-placements', keyPrefix: 'legends.placements' },
      ],
    },
  ],
});

/**
 * Built-in state schema for the Mappers panel.
 *
 * @public
 */
export const MAPPERS_PANEL_SCHEMA = Object.freeze({
  id: 'mappers',
  title: 'Mappers',
  dock: 'right',
  sections: [
    {
      id: 'nodes',
      title: 'Nodes',
      items: [
        { type: 'custom', id: 'node-mapper-editor', keyPrefix: 'mappers.node' },
        { key: 'mappers.node.color', label: 'Node Color' },
        { key: 'mappers.node.size', label: 'Node Size' },
        { key: 'mappers.node.shape', label: 'Node Shape' },
        { key: 'mappers.node.opacity', label: 'Node Opacity' },
        { key: 'mappers.node.outline', label: 'Node Outline' },
        { key: 'mappers.node.outlineColor', label: 'Node Outline Color' },
        { key: 'mappers.node.position', label: 'Node Position' },
      ],
    },
    {
      id: 'edges',
      title: 'Edges',
      items: [
        { type: 'custom', id: 'edge-mapper-editor', keyPrefix: 'mappers.edge' },
        { key: 'mappers.edge.color', label: 'Edge Color' },
        { key: 'mappers.edge.width', label: 'Edge Width' },
        { key: 'mappers.edge.decoration', label: 'Edge Decoration' },
        { key: 'mappers.edge.opacity', label: 'Edge Opacity' },
      ],
    },
    {
      id: 'labels',
      title: 'Labels',
      items: /* @__PURE__ */ Object.entries(LABEL_CHANNELS).map(([channel, label]) => ({ key: `mappers.label.${channel}`, label })),
    },
  ],
});

/**
 * Built-in state schema for the Filters panel.
 *
 * @public
 */
export const FILTERS_PANEL_SCHEMA = Object.freeze({
  id: 'filters',
  title: 'Filters',
  dock: 'right',
  sections: [
    {
      id: 'nodes',
      title: 'Nodes',
      items: [
        { type: 'custom', id: 'node-filter-editor', keyPrefix: 'filters.rules' },
      ],
    },
    {
      id: 'edges',
      title: 'Edges',
      items: [
        { type: 'custom', id: 'edge-filter-editor', keyPrefix: 'filters.rules' },
      ],
    },
    {
      id: 'runtime',
      title: 'Runtime',
      items: [
        'filters.enabled',
        'filters.scope',
        'filters.rules',
        'filters.minComponentSize',
      ],
    },
  ],
});

/**
 * Built-in state schema for the Layout panel.
 *
 * @public
 */
export const LAYOUT_PANEL_SCHEMA = Object.freeze({
  id: 'layout',
  title: 'Layout',
  dock: 'right',
  sections: [
    {
      id: 'runtime',
      title: 'Runtime',
      items: [
        'layout.layoutType',
        'layout.running',
        'layout.pauseOnInteraction',
      ],
    },
    {
      id: 'parameters',
      title: 'Parameters',
      items: [
        { type: 'custom', id: 'layout-parameters', keyPrefix: 'layout.parameters' },
      ],
    },
  ],
});

/**
 * Built-in state schema for the Selection panel.
 *
 * @public
 */
export const SELECTION_PANEL_SCHEMA = Object.freeze({
  id: 'selection',
  title: 'Selection',
  dock: 'right',
  sections: [
    {
      id: 'current',
      title: 'Current',
      items: [
        'selection.selectedNodes',
        'selection.selectedEdges',
        'selection.savedSelectionAttribute',
      ],
    },
    {
      id: 'selectors',
      title: 'Selectors',
      items: [
        { type: 'custom', id: 'node-selector-editor', keyPrefix: 'selection.selectors' },
        'selection.selectors.node.rules',
      ],
    },
    {
      id: 'interaction',
      title: 'Interaction',
      items: [
        'selection.nodeClick',
        'selection.edgeClick',
        'selection.selectedConnectedEdges',
        'selection.selectedEdgeDirection',
      ],
    },
    {
      id: 'style',
      title: 'Style',
      items: [
        'selection.otherSelectedNodeStyle',
        'selection.otherSelectedEdgeStyle',
        'selection.otherSelectedNodeTone',
        'selection.otherSelectedEdgeTone',
      ],
    },
  ],
});
