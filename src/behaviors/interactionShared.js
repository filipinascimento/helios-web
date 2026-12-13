import {
  DEFAULT_AUTO_BACKGROUND_TONE_DISABLED,
  DEFAULT_AUTO_BACKGROUND_TONE_SELECTED,
  DEFAULT_EDGE_HIGHLIGHT_STYLE,
  DEFAULT_EDGE_HOVER_STYLE,
  DEFAULT_EDGE_SELECTED_STYLE,
  DEFAULT_NODE_HIGHLIGHT_STYLE,
  DEFAULT_NODE_HOVER_STYLE,
  DEFAULT_NODE_SELECTED_STYLE,
  NEUTRAL_EDGE_NO_STATE_STYLE,
  NEUTRAL_NODE_NO_STATE_STYLE,
  applyAutoBackgroundTone,
  deserializeInteractionStyle,
  isNeutralEdgeStateStyle,
  isNeutralNodeStateStyle,
  resolveBackgroundColor,
  serializeInteractionStyle,
} from './selectionShared.js';

export const DEFAULT_PICKING_OPTIONS = Object.freeze({
  resolutionScale: 0.25,
  trackDepth: false,
  maxFps: 20,
});

function getSelectionState(context) {
  return context?.getBehavior?.('selection')?.state ?? null;
}

function getHoverState(context) {
  return context?.getBehavior?.('hover')?.state ?? null;
}

export function ensureInteractionStateStyleDefaults(helios) {
  if (!helios) return;
  const cache = helios._stateStyleCache;
  for (const [name, nodeDefault, edgeDefault] of [
    ['SELECTED', DEFAULT_NODE_SELECTED_STYLE, DEFAULT_EDGE_SELECTED_STYLE],
    ['HIGHLIGHTED', DEFAULT_NODE_HIGHLIGHT_STYLE, DEFAULT_EDGE_HIGHLIGHT_STYLE],
  ]) {
    const slot = Math.log2(helios.constructor.STATES?.[name]);
    if (!cache?.nodeSlots?.has(slot)) {
      const style = helios.nodeStateStyle?.(name);
      if (!style || isNeutralNodeStateStyle(style)) helios.nodeStateStyle?.(name, nodeDefault);
    }
    if (!cache?.edgeSlots?.has(slot)) {
      const style = helios.edgeStateStyle?.(name);
      if (!style || isNeutralEdgeStateStyle(style)) helios.edgeStateStyle?.(name, edgeDefault);
    }
  }
  if (!helios.nodeHoverStyle?.()) {
    helios.nodeHoverStyle?.({ ...DEFAULT_NODE_HOVER_STYLE });
  }
  if (!helios.edgeHoverStyle?.()) {
    helios.edgeHoverStyle?.({ ...DEFAULT_EDGE_HOVER_STYLE });
  }
}

/**
 * The state entry of one of the engine's six interaction styles: the style of
 * selected, highlighted or hovered nodes or edges.
 *
 * The value is the style as plain data (`serializeInteractionStyle`): the
 * multipliers, `discard`, `forceMaxAlpha` and either `autoContrast` or the two
 * colours `colorMul` and `colorAdd`. Setting it replaces the style.
 *
 * @param {object} behavior - The behavior that registers the entry.
 * @param {object} options
 * @param {'node'|'edge'} options.kind - Whose style.
 * @param {'SELECTED'|'HIGHLIGHTED'|'HOVER'} options.state - Which state.
 * @param {string} options.label - The label of the entry.
 * @param {string} options.description - The description of the entry.
 * @returns {object} A state entry for `stateEntries()`.
 */
export function interactionStyleEntry(behavior, { kind, state, label, description }) {
  const node = kind === 'node';
  const hover = state === 'HOVER';
  const instance = () => behavior.context?.helios ?? null;
  const slotOf = (helios) => Math.log2(helios.constructor.STATES?.[state]);
  const read = () => {
    const helios = instance();
    if (!helios) return null;
    const cache = helios._stateStyleCache ?? null;
    // What was set is read before what is drawn: the renderer keeps single precision numbers and resolved colours.
    const kept = hover
      ? (node ? cache?.nodeHover : cache?.edgeHover)
      : (node ? cache?.nodeSlots : cache?.edgeSlots)?.get(slotOf(helios));
    if (kept) return serializeInteractionStyle(kept);
    if (hover) return serializeInteractionStyle(node ? helios.nodeHoverStyle?.() : helios.edgeHoverStyle?.());
    return serializeInteractionStyle(node ? helios.nodeStateStyle?.(state) : helios.edgeStateStyle?.(state));
  };
  const write = (value) => {
    const helios = instance();
    const style = deserializeInteractionStyle(value);
    if (!helios || !style) return;
    if (hover) {
      if (node) helios.nodeHoverStyle(style);
      else helios.edgeHoverStyle(style);
    } else if (node) helios.nodeStateStyle(state, style);
    else helios.edgeStateStyle(state, style);
  };
  const name = `${kind}${hover ? 'Hover' : 'State'}Style`;
  return {
    description,
    default: read(),
    type: 'object',
    scope: 'workspace',
    ui: { label, controller: 'custom' },
    getter: read,
    setter: write,
    subscribe: (notify) => {
      const helios = instance();
      if (!helios || typeof notify !== 'function' || typeof behavior.context?.subscribe !== 'function') return () => {};
      return behavior.context.subscribe(helios, 'ui:binding-change', (event) => {
        const detail = event?.detail ?? {};
        if (detail.name !== name || (!hover && Number(detail.slot) !== slotOf(helios))) return;
        notify(undefined, { source: detail.source, trackOverride: detail.trackOverride === true, reason: 'interaction-style' });
      });
    },
  };
}

export function resolveOtherElementsMode(context) {
  const selectionState = getSelectionState(context);
  if (selectionState && (selectionState.selectedNodes.size > 0 || selectionState.selectedEdges.size > 0)) {
    return 'selected';
  }
  const helios = context?.helios ?? null;
  const highlightUnion = helios?._highlightUnion ?? null;
  if (highlightUnion && ((highlightUnion.nodes?.size ?? 0) > 0 || (highlightUnion.edges?.size ?? 0) > 0)) {
    return 'highlighted';
  }
  const hoverState = getHoverState(context);
  if (hoverState?.hoverAffectsOtherElements === true && (
    (hoverState.nodeHover && hoverState.hoveredNode >= 0)
    || (hoverState.edgeHover && hoverState.hoveredEdge >= 0)
  )) {
    return 'highlighted';
  }
  return 'neutral';
}

function resolveOtherElementsStyle(context, mode) {
  const helios = context?.helios ?? null;
  const background = resolveBackgroundColor(helios);
  const selectionState = getSelectionState(context);
  const hoverState = getHoverState(context);
  if (mode === 'selected' && selectionState) {
    return {
      node: applyAutoBackgroundTone(selectionState.otherSelectedNodeStyle, background, selectionState.otherSelectedNodeTone),
      edge: applyAutoBackgroundTone(selectionState.otherSelectedEdgeStyle, background, selectionState.otherSelectedEdgeTone),
    };
  }
  if (mode === 'highlighted' && hoverState) {
    return {
      node: applyAutoBackgroundTone(hoverState.otherHighlightNodeStyle, background, hoverState.otherHighlightNodeTone),
      edge: applyAutoBackgroundTone(hoverState.otherHighlightEdgeStyle, background, hoverState.otherHighlightEdgeTone),
    };
  }
  return {
    node: { ...NEUTRAL_NODE_NO_STATE_STYLE },
    edge: { ...NEUTRAL_EDGE_NO_STATE_STYLE },
  };
}

export function applyOtherElementsState(context) {
  const helios = context?.helios ?? null;
  if (!helios) return;
  const mode = resolveOtherElementsMode(context);
  const styles = resolveOtherElementsStyle(context, mode);
  const graphLayer = helios.renderer?.graphLayer ?? null;
  helios.nodeNoStateStyle?.(styles.node);
  helios.edgeNoStateStyle?.(styles.edge);
  if (graphLayer) {
    const enabled = mode !== 'neutral';
    graphLayer.nodeNoStateStyleEnabled = enabled;
    graphLayer.edgeNoStateStyleEnabled = enabled;
  }
  helios.requestRender?.();
}

export function applyHoverConnectedEdges(context) {
  const helios = context?.helios ?? null;
  const graphLayer = helios?.renderer?.graphLayer ?? null;
  const hoverState = getHoverState(context);
  if (graphLayer) {
    graphLayer.propagateHoveredNodeToEdges = hoverState?.hoverConnectedEdges === true;
  }
  if (graphLayer?.propagateHoveredNodeToEdges === true && Number.isInteger(hoverState?.hoveredNode) && hoverState.hoveredNode >= 0) {
    helios?._promoteInteractionNodes?.([hoverState.hoveredNode], { connectedEdges: true });
    helios?._reprioritizePersistentInteractionRenderOrder?.();
  }
  helios?.requestRender?.();
}

export function applySelectedConnectedEdges(context) {
  const helios = context?.helios ?? null;
  const graphLayer = helios?.renderer?.graphLayer ?? null;
  const selectionState = getSelectionState(context);
  if (graphLayer) {
    graphLayer.propagateSelectedNodesToEdges = selectionState?.selectedConnectedEdges === true;
    graphLayer.selectedEdgeDirection = graphLayer.propagateSelectedNodesToEdges && helios.network?.directed
      ? selectionState.selectedEdgeDirection ?? 'both' : 'both';
  }
  if (graphLayer?.propagateSelectedNodesToEdges === true) {
    helios?._reprioritizePersistentInteractionRenderOrder?.();
  }
  helios?.requestRender?.();
}

export function needsNodeHoverTracking(context) {
  const hoverState = getHoverState(context);
  return hoverState
    ? (hoverState.nodeHover || hoverState.hoverLabel || hoverState.hoverConnectedEdges)
    : false;
}

export function needsEdgeHoverTracking(context) {
  return getHoverState(context)?.edgeHover === true;
}

export function syncPicking(context, options = {}) {
  const helios = context?.helios ?? null;
  if (!helios) return;
  const selectionState = getSelectionState(context);
  const needsNodePicking = (selectionState?.nodeClick === true) || needsNodeHoverTracking(context);
  const needsEdgePicking = (selectionState?.edgeClick === true) || needsEdgeHoverTracking(context);
  const pickingOptions = {
    ...DEFAULT_PICKING_OPTIONS,
    resolutionScale: options.pickingResolutionScale ?? DEFAULT_PICKING_OPTIONS.resolutionScale,
    trackDepth: options.pickingTrackDepth === true,
    maxFps: options.pickingMaxFps ?? DEFAULT_PICKING_OPTIONS.maxFps,
  };
  if (needsNodePicking) helios.enableNodePicking?.({ ...pickingOptions, hoverEnabled: needsNodeHoverTracking(context) });
  else helios.disableNodePicking?.();
  if (needsEdgePicking) helios.enableEdgePicking?.({ ...pickingOptions, hoverEnabled: needsEdgeHoverTracking(context) });
  else helios.disableEdgePicking?.();
}

export function applyHoverLabelConfig(context) {
  const hoverBehavior = context?.getBehavior?.('hover') ?? null;
  const labelsBehavior = context?.getBehavior?.('labels') ?? null;
  if (!hoverBehavior || !labelsBehavior?.setHoverPolicy) return;
  labelsBehavior.setHoverPolicy({
    enabled: hoverBehavior.state.hoverLabel,
    source: hoverBehavior.state.hoverLabel
      ? ((id, network) => hoverBehavior.resolveHoverLabelValue(id, network))
      : null,
  });
}

export default {
  DEFAULT_PICKING_OPTIONS,
  ensureInteractionStateStyleDefaults,
  interactionStyleEntry,
  resolveOtherElementsMode,
  applyOtherElementsState,
  applyHoverConnectedEdges,
  applySelectedConnectedEdges,
  needsNodeHoverTracking,
  needsEdgeHoverTracking,
  syncPicking,
  applyHoverLabelConfig,
};
