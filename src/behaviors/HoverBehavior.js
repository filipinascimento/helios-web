import { Behavior } from './Behavior.js';
import {
  DEFAULT_AUTO_BACKGROUND_TONE_DISABLED,
  DEFAULT_AUTO_BACKGROUND_TONE_SELECTED,
  DEFAULT_OTHER_HIGHLIGHT_EDGE_STYLE,
  DEFAULT_OTHER_HIGHLIGHT_NODE_STYLE,
  normalizeAutoBackgroundTone,
  normalizeEdgeStyle,
  normalizeNodeStyle,
  resolveHoverLabelValue,
} from './selectionShared.js';
import {
  applyHoverConnectedEdges,
  applyHoverLabelConfig,
  applyOtherElementsState,
  ensureInteractionStateStyleDefaults,
  interactionStyleEntry,
  needsEdgeHoverTracking,
  needsNodeHoverTracking,
  syncPicking,
} from './interactionShared.js';

// The older names of three options, and the state each one sets.
const OPTION_ALIASES = Object.freeze({
  enableNodeHover: 'nodeHover',
  enableEdgeHover: 'edgeHover',
  enableHoverLabels: 'hoverLabel',
});

/**
 * Built-in behavior for hover picking and hover labels.
 *
 * @public
 * @param {object} [options] - Hover options including `nodeHover`,
 * `edgeHover`, `hoverLabel`, and connected-edge highlighting.
 * @returns {HoverBehavior} Behavior that tracks the current hovered node and
 * edge.
 * @remarks Hover requires picking to be available on the active renderer. The
 * behavior coordinates with `LabelsBehavior` when transient hover labels are
 * enabled.
 */
export class HoverBehavior extends Behavior {
  static id = 'hover';

  constructor(options = {}) {
    super(options);
    this.state = {
      nodeHover: true,
      edgeHover: false,
      hoverLabel: true,
      hoverLabelSource: 'auto',
      hoverConnectedEdges: true,
      highlightConnectedEdges: false,
      hoverAffectsOtherElements: false,
      hoverStyleFromHighlight: false,
      hoveredNode: -1,
      hoveredEdge: -1,
      otherHighlightNodeStyle: normalizeNodeStyle(DEFAULT_OTHER_HIGHLIGHT_NODE_STYLE, DEFAULT_OTHER_HIGHLIGHT_NODE_STYLE),
      otherHighlightEdgeStyle: normalizeEdgeStyle(DEFAULT_OTHER_HIGHLIGHT_EDGE_STYLE, DEFAULT_OTHER_HIGHLIGHT_EDGE_STYLE),
      otherHighlightNodeTone: normalizeAutoBackgroundTone(DEFAULT_AUTO_BACKGROUND_TONE_DISABLED, DEFAULT_AUTO_BACKGROUND_TONE_DISABLED),
      otherHighlightEdgeTone: normalizeAutoBackgroundTone(DEFAULT_AUTO_BACKGROUND_TONE_DISABLED, DEFAULT_AUTO_BACKGROUND_TONE_DISABLED),
    };
    this.update(options);
  }

  attach(context) {
    super.attach(context);
    const helios = this.context?.helios ?? null;
    this.ensureStateStyleDefaults();
    this.applyHoverStylePolicy();
    this.applyHoverLabelConfig();
    this.applyHoverConnectedEdges();
    this.applyHighlightConnectedEdges();
    this.syncPicking();
    this.applyOtherElementsState();

    this.addCleanup(this.context.subscribe(helios, 'node:hover', (event) => this.handleNodeHover(event)));
    this.addCleanup(this.context.subscribe(helios, 'edge:hover', (event) => this.handleEdgeHover(event)));
    this.addCleanup(this.context.subscribe(helios, 'highlight:change', () => this.handleHighlightChange()));
    this.addCleanup(this.context.subscribe(helios, 'network:replaced', () => this.handleNetworkReplaced()));
    this.addCleanup(this.context.subscribe(helios, 'ui:binding-change', (event) => this.handleUiBindingChange(event)));
    return this;
  }

  detach() {
    const labelsBehavior = this.context?.getBehavior?.('labels') ?? null;
    if (labelsBehavior?.clearHoverPolicy) labelsBehavior.clearHoverPolicy({ silent: true });
    this.clearNodeHover({ silent: true });
    this.clearEdgeHover({ silent: true });
    const graphLayer = this.context?.helios?.renderer?.graphLayer ?? null;
    if (graphLayer) graphLayer.propagateHoveredNodeToEdges = false;
    this.syncPicking();
    this.applyOtherElementsState();
    return super.detach();
  }

  update(options = {}) {
    const previouslyNeededNodeHover = needsNodeHoverTracking(this.context);
    super.update(options);
    if (!options || typeof options !== 'object') return this;
    const keys = Object.keys(options);
    const labelOnly = keys.length > 0 && keys.every(key =>
      key === 'hoverLabel' || key === 'enableHoverLabels' || key === 'hoverLabelSource');
    const state = this.state;
    if (Object.prototype.hasOwnProperty.call(options, 'enableNodeHover')) state.nodeHover = options.enableNodeHover !== false;
    if (Object.prototype.hasOwnProperty.call(options, 'nodeHover')) state.nodeHover = options.nodeHover === true;
    if (Object.prototype.hasOwnProperty.call(options, 'enableEdgeHover')) state.edgeHover = options.enableEdgeHover === true;
    if (Object.prototype.hasOwnProperty.call(options, 'edgeHover')) state.edgeHover = options.edgeHover === true;
    if (Object.prototype.hasOwnProperty.call(options, 'enableHoverLabels')) state.hoverLabel = options.enableHoverLabels !== false;
    if (Object.prototype.hasOwnProperty.call(options, 'hoverLabel')) state.hoverLabel = options.hoverLabel === true;
    if (Object.prototype.hasOwnProperty.call(options, 'hoverLabelSource') && typeof options.hoverLabelSource === 'string') {
      state.hoverLabelSource = options.hoverLabelSource || 'auto';
    }
    if (Object.prototype.hasOwnProperty.call(options, 'hoverConnectedEdges')) state.hoverConnectedEdges = options.hoverConnectedEdges !== false;
    if (Object.prototype.hasOwnProperty.call(options, 'highlightConnectedEdges')) state.highlightConnectedEdges = options.highlightConnectedEdges !== false;
    if (Object.prototype.hasOwnProperty.call(options, 'hoverAffectsOtherElements')) state.hoverAffectsOtherElements = options.hoverAffectsOtherElements === true;
    if (Object.prototype.hasOwnProperty.call(options, 'hoverStyleFromHighlight')) {
      state.hoverStyleFromHighlight = options.hoverStyleFromHighlight === true;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'otherHighlightNodeStyle')) {
      state.otherHighlightNodeStyle = normalizeNodeStyle(options.otherHighlightNodeStyle, DEFAULT_OTHER_HIGHLIGHT_NODE_STYLE);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'otherHighlightEdgeStyle')) {
      state.otherHighlightEdgeStyle = normalizeEdgeStyle(options.otherHighlightEdgeStyle, DEFAULT_OTHER_HIGHLIGHT_EDGE_STYLE);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'otherHighlightNodeTone')) {
      state.otherHighlightNodeTone = normalizeAutoBackgroundTone(options.otherHighlightNodeTone, DEFAULT_AUTO_BACKGROUND_TONE_DISABLED);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'otherHighlightEdgeTone')) {
      state.otherHighlightEdgeTone = normalizeAutoBackgroundTone(options.otherHighlightEdgeTone, DEFAULT_AUTO_BACKGROUND_TONE_DISABLED);
    }
    if (this.context) {
      if (!needsNodeHoverTracking(this.context)) this.clearNodeHover({ silent: true });
      if (!needsEdgeHoverTracking(this.context)) this.clearEdgeHover({ silent: true });
      this.applyHoverLabelConfig();
      if (!labelOnly) {
        this.applyHoverConnectedEdges();
        this.applyHighlightConnectedEdges();
        this.context?.helios?.hoverStyleFromHighlight?.(state.hoverStyleFromHighlight);
        this.syncPicking();
        this.applyOtherElementsState();
      } else if (previouslyNeededNodeHover !== needsNodeHoverTracking(this.context)) {
        // Labels can be the only consumer of hover tracking. Reconfigure in
        // that case, but preserve the picker and current hit for label-only
        // changes while another hover consumer remains active.
        this.syncPicking();
      }
    }
    this.emitChange('options', { stateKeys: keys.map((key) => `hover.${OPTION_ALIASES[key] ?? key}`) });
    return this;
  }

  /**
   * The state entries of the behavior, registered as `behaviors.hover.<name>`:
   * the eight hover settings, the styles of highlighted and hovered nodes and
   * edges, and the styles and tones of the other elements while some are
   * highlighted.
   *
   * @returns {Record<string, object>} The entries by name.
   */
  stateEntries() {
    const subscribe = (key) => (notify) => {
      if (typeof notify !== 'function') return () => {};
      return this.on('change', (event) => {
        const detail = event?.detail ?? event ?? {};
        if (detail.reason === 'restore' || (detail.reason === 'options' && detail.stateKeys?.includes(`hover.${key}`))) notify(undefined, detail);
      });
    };
    const flag = (key, label, description) => ({
      description,
      default: this.state[key] === true,
      type: 'boolean',
      scope: 'workspace',
      ui: { label, controller: 'toggle' },
      getter: () => this.state[key] === true,
      setter: (value) => this.update({ [key]: value === true }),
      subscribe: subscribe(key),
    });
    const part = (key, label, description) => ({
      description,
      default: { ...this.state[key] },
      type: 'object',
      scope: 'workspace',
      ui: { label, controller: 'custom' },
      getter: () => ({ ...this.state[key] }),
      setter: (value) => this.update({ [key]: value }),
      subscribe: subscribe(key),
    });
    return {
      nodeHover: flag('nodeHover', 'Hover nodes', 'Whether a node under the pointer takes the hover style.'),
      edgeHover: flag('edgeHover', 'Hover edges', 'Whether an edge under the pointer takes the hover style.'),
      hoverLabel: flag('hoverLabel', 'Hover label', 'Whether the node under the pointer shows its label.'),
      hoverLabelSource: {
        description: 'What the hover label shows: "auto", or the name of a node attribute.',
        default: this.state.hoverLabelSource,
        type: 'string',
        scope: 'workspace',
        ui: { label: 'Label source', controller: 'text' },
        getter: () => this.state.hoverLabelSource,
        setter: (value) => this.update({ hoverLabelSource: typeof value === 'string' && value ? value : 'auto' }),
        subscribe: subscribe('hoverLabelSource'),
      },
      hoverConnectedEdges: flag('hoverConnectedEdges', 'Connected edges on hover', 'Whether the edges of the hovered node take the hover style.'),
      highlightConnectedEdges: flag('highlightConnectedEdges', 'Connected edges on highlight', 'Whether the edges of highlighted nodes are highlighted.'),
      hoverAffectsOtherElements: flag('hoverAffectsOtherElements', 'Dim others on hover', 'Whether the other elements take the "other when highlighted" style while an element is hovered.'),
      hoverStyleFromHighlight: flag('hoverStyleFromHighlight', 'Use highlight style', 'Whether the hover style is a copy of the highlighted style.'),
      highlightedNodeStyle: interactionStyleEntry(this, {
        kind: 'node',
        state: 'HIGHLIGHTED',
        label: 'Highlighted Node Style',
        description: 'Style of highlighted nodes: sizeMul, opacityMul, outlineMul, discard, forceMaxAlpha, and autoContrast or colorMul and colorAdd.',
      }),
      highlightedEdgeStyle: interactionStyleEntry(this, {
        kind: 'edge',
        state: 'HIGHLIGHTED',
        label: 'Highlighted Edge Style',
        description: 'Style of highlighted edges: widthMul, opacityMul, discard, forceMaxAlpha, and autoContrast or colorMul and colorAdd.',
      }),
      nodeStyle: interactionStyleEntry(this, {
        kind: 'node',
        state: 'HOVER',
        label: 'Hovered Node Style',
        description: 'Style of the hovered node: sizeMul, opacityMul, outlineMul, forceMaxAlpha, and autoContrast or colorMul and colorAdd.',
      }),
      edgeStyle: interactionStyleEntry(this, {
        kind: 'edge',
        state: 'HOVER',
        label: 'Hovered Edge Style',
        description: 'Style of the hovered edge: widthMul, opacityMul, forceMaxAlpha, and autoContrast or colorMul and colorAdd.',
      }),
      otherHighlightNodeStyle: part('otherHighlightNodeStyle', 'Other Highlighted Node Style', 'Style applied to the other nodes while some are highlighted.'),
      otherHighlightEdgeStyle: part('otherHighlightEdgeStyle', 'Other Highlighted Edge Style', 'Style applied to the other edges while some elements are highlighted.'),
      otherHighlightNodeTone: part('otherHighlightNodeTone', 'Other Highlighted Node Tone', 'Automatic background tone mix for the other nodes while some are highlighted: enabled and amount.'),
      otherHighlightEdgeTone: part('otherHighlightEdgeTone', 'Other Highlighted Edge Tone', 'Automatic background tone mix for the other edges while some elements are highlighted: enabled and amount.'),
    };
  }

  serialize() {
    return {
      options: {
        nodeHover: this.state.nodeHover,
        edgeHover: this.state.edgeHover,
        hoverLabel: this.state.hoverLabel,
        hoverLabelSource: this.state.hoverLabelSource,
        hoverConnectedEdges: this.state.hoverConnectedEdges,
        highlightConnectedEdges: this.state.highlightConnectedEdges,
        hoverAffectsOtherElements: this.state.hoverAffectsOtherElements,
        hoverStyleFromHighlight: this.state.hoverStyleFromHighlight,
        otherHighlightNodeStyle: { ...this.state.otherHighlightNodeStyle },
        otherHighlightEdgeStyle: { ...this.state.otherHighlightEdgeStyle },
        otherHighlightNodeTone: { ...this.state.otherHighlightNodeTone },
        otherHighlightEdgeTone: { ...this.state.otherHighlightEdgeTone },
      },
    };
  }

  restore(snapshot = {}) {
    const options = snapshot?.options && typeof snapshot.options === 'object' ? snapshot.options : {};
    this.update(options);
    this.clearNodeHover({ silent: true });
    this.clearEdgeHover({ silent: true });
    this.emitChange('restore');
    return this;
  }

  emitChange(reason, detail = {}) {
    this.emit('change', { reason, state: this.getPublicState(), ...detail });
  }

  getPublicState() {
    return { ...this.state };
  }

  ensureStateStyleDefaults() {
    ensureInteractionStateStyleDefaults(this.context?.helios ?? null);
  }

  applyHoverLabelConfig() {
    applyHoverLabelConfig(this.context);
  }

  applyHoverConnectedEdges() {
    applyHoverConnectedEdges(this.context);
  }

  applyHighlightConnectedEdges() {
    this.context?.helios?.highlightConnectedEdges?.(this.state.highlightConnectedEdges);
  }

  applyHoverStylePolicy() {
    this.context?.helios?.hoverStyleFromHighlight?.(this.state.hoverStyleFromHighlight);
  }

  applyOtherElementsState() {
    applyOtherElementsState(this.context);
  }

  syncPicking() {
    syncPicking(this.context, this.options);
  }

  resolveHoverLabelValue(index, network = this.context?.network ?? null) {
    return resolveHoverLabelValue(network, this.state.hoverLabelSource, index);
  }

  clearNodeHover(options = {}) {
    if (this.state.hoveredNode < 0 && options.force !== true) return;
    const hoveredNode = this.state.hoveredNode;
    if (hoveredNode >= 0) {
      // The forced label overlay is owned by LabelsBehavior, not by the public
      // hover event stream. Clear it even for silent/programmatic resets so
      // restore and teardown-style paths cannot leave a stale hover label.
      this.context?.getBehavior?.('labels')?.clearHoverTarget?.(hoveredNode);
    }
    this.state.hoveredNode = -1;
    this.context?.helios?.hoverNodeState?.(null, 0);
    this.applyOtherElementsState();
    if (options.silent !== true) this.emitChange('node-hover-clear');
  }

  clearEdgeHover(options = {}) {
    if (this.state.hoveredEdge < 0 && options.force !== true) return;
    this.state.hoveredEdge = -1;
    this.context?.helios?.hoverEdgeState?.(null, 0);
    this.applyOtherElementsState();
    if (options.silent !== true) this.emitChange('edge-hover-clear');
  }

  handleNodeHover(event) {
    const detail = event?.detail;
    if (!detail || !needsNodeHoverTracking(this.context)) return;
    if (detail.state === 'in') {
      this.state.hoveredNode = detail.index;
      if (this.state.nodeHover) this.context?.helios?.hoverNodeState?.(detail.index, 'HOVER');
    } else if (detail.state === 'out' && this.state.hoveredNode === detail.index) {
      this.clearNodeHover({ silent: true });
    }
    this.applyOtherElementsState();
    this.emitChange('node-hover');
  }

  handleEdgeHover(event) {
    const detail = event?.detail;
    if (!detail || !needsEdgeHoverTracking(this.context)) return;
    if (detail.state === 'in') {
      this.state.hoveredEdge = detail.index;
      if (this.state.edgeHover) this.context?.helios?.hoverEdgeState?.(detail.index, 'HOVER');
    } else if (detail.state === 'out' && this.state.hoveredEdge === detail.index) {
      this.clearEdgeHover({ silent: true });
    }
    this.applyOtherElementsState();
    this.emitChange('edge-hover');
  }

  handleNetworkReplaced() {
    this.clearNodeHover({ silent: true, force: true });
    this.clearEdgeHover({ silent: true, force: true });
    this.ensureStateStyleDefaults();
    this.applyHoverConnectedEdges();
    this.applyHighlightConnectedEdges();
    this.applyOtherElementsState();
    this.applyHoverLabelConfig();
    this.syncPicking();
    this.emitChange('network-replaced');
  }

  handleUiBindingChange(event) {
    const bindingName = event?.detail?.name ?? null;
    if (bindingName !== 'clearColor' && bindingName !== 'background') return;
    this.applyOtherElementsState();
    this.emitChange('ui-binding');
  }

  handleHighlightChange() {
    this.applyOtherElementsState();
    this.emitChange('highlight');
  }
}

export default HoverBehavior;
