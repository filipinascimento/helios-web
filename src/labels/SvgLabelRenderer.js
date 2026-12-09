import { resolveLabelTextStyle, normalizeLabelFontWeight, resolveLabelOutlineColor } from './labelStyles.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_FONT_FAMILY = 'ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif';

function clamp(value, min, max) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return min;
  return Math.min(max, Math.max(min, numeric));
}

function color(value, fallback) {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function handleKey(entry) {
  return `${Number(entry?.identityEpoch ?? 0)}:${Number(entry?.id ?? entry?.handle?.id ?? -1)}`;
}

const labelGraphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const characters = text => Array.from(labelGraphemes.segment(text), entry => entry.segment);

function ellipsizeLine(text, maxChars) {
  const chars = characters(text.trimEnd());
  if (chars.at(-1) === '…') return text.trimEnd();
  if (maxChars > 0) return `${chars.slice(0, Math.max(0, maxChars - 1)).join('')}…`;
  return `${text.trimEnd()}…`;
}

function* wrapParagraph(paragraph, maxChars) {
  if (maxChars <= 0) { yield paragraph.trim(); return; }
  // Most node identifiers already fit. UTF-16 length is an upper bound on
  // grapheme count, so they need no Unicode segmentation during measurement.
  if (paragraph.length <= maxChars) { yield paragraph.trim().replace(/\s+/gu, ' '); return; }
  const words = paragraph.trim().split(/\s+/u).filter(Boolean);
  if (!words.length) { yield ''; return; }
  let line = [];
  for (const word of words) {
    const chars = characters(word);
    if (line.length && line.length + 1 + chars.length <= maxChars) {
      line.push(' ', ...chars);
      continue;
    }
    if (line.length) { yield line.join(''); line = []; }
    let offset = 0;
    // Long identifiers, URLs and words must respect the limit too. Segment
    // graphemes so wrapping never separates an emoji or combining sequence.
    while (chars.length - offset > maxChars) {
      yield chars.slice(offset, offset + maxChars).join('');
      offset += maxChars;
    }
    line = chars.slice(offset);
  }
  if (line.length) yield line.join('');
}

function wrapLines(value, maxChars, maxRows) {
  const text = String(value ?? '').trim();
  if (!text) return [];
  const lines = [];
  for (const paragraph of text.split(/\r\n|[\n\r]/u)) {
    for (const line of wrapParagraph(paragraph, maxChars)) {
      if (lines.length === maxRows) {
        lines[maxRows - 1] = ellipsizeLine(lines[maxRows - 1], maxChars);
        return lines;
      }
      lines.push(line);
    }
  }
  return lines;
}

/** Passive bounded SVG DOM renderer and bounded text-metrics cache. */
export class SvgLabelRenderer {
  constructor(svg, options = {}) {
    this.resolveMappedStyles = options.resolveMappedStyles;
    this.svg = svg ?? null;
    this.className = options.className ?? 'helios-label-layer';
    this.maxDomNodes = Math.max(1, Math.floor(options.maxDomNodes ?? 512));
    this.maxTextMetrics = Math.max(64, Math.floor(options.maxTextMetrics ?? 4096));
    this._nodes = new Map();
    this._metrics = new Map();
    this._contentSignatures = new WeakMap();
    this._nodeSignatures = new WeakMap();
    this._canvasContext = null;
    this._diagnosticSignature = '';
    this._paintSignature = '';
    this.group = null;
    if (this.svg && typeof document !== 'undefined') {
      this.group = document.createElementNS(SVG_NS, 'g');
      this.group.setAttribute('class', this.className);
      this.group.setAttribute('pointer-events', 'none');
      this.svg.appendChild(this.group);
    }
  }

  configure(options = {}) {
    if (Number.isFinite(options.maxDomNodes)) {
      this.maxDomNodes = Math.max(1, Math.floor(options.maxDomNodes));
    }
    if (Number.isFinite(options.maxTextMetrics)) {
      this.maxTextMetrics = Math.max(64, Math.floor(options.maxTextMetrics));
    }
    this._trimPools();
  }

  measureCandidates(candidates, texts, config = {}) {
    const measured = [];
    const styles = new Map();
    const mapped = this.resolveMappedStyles?.(candidates);
    const maxChars = Math.max(0, Math.floor(config.maxChars ?? 45));
    const maxRows = Math.max(1, Math.floor(config.maxRows ?? 2));
    for (const candidate of candidates ?? []) {
      const styleKey = candidate?.labelStyleKind === 'hover' ? 3 : candidate?.semanticBand === 2 ? 2
        : candidate?.semanticBand === 1 ? 1 : 0;
      if (!mapped && !styles.has(styleKey)) styles.set(styleKey, resolveLabelTextStyle(config, candidate));
      const labelStyle = mapped ? resolveLabelTextStyle(config, candidate, mapped.get(candidate.id)) : styles.get(styleKey);
      const fontSizePx = labelStyle.fontSizePx;
      const id = Number(candidate?.id);
      const rawText = texts?.get?.(id) ?? candidate?.text ?? null;
      const lines = wrapLines(rawText, maxChars, maxRows);
      if (!lines.length) continue;
      const metrics = this.measureLines(lines, fontSizePx, labelStyle.fontFamily, labelStyle.fontWeight, labelStyle.fontStyle);
      const extraOutline = 2 * Math.max(0, Number(labelStyle.outlineWidth ?? 2) - 2);
      measured.push({
        ...candidate,
        id,
        text: lines.join('\n'),
        lines,
        widthPx: metrics.widthPx + extraOutline,
        heightPx: metrics.heightPx + extraOutline,
        lineHeightPx: metrics.lineHeightPx,
        fontSizePx,
        labelStyle,
      });
    }
    return measured;
  }

  measureLines(lines, fontSizePx, fontFamily, fontWeight = 'normal', fontStyle = 'normal') {
    const family = fontFamily || DEFAULT_FONT_FAMILY;
    const weight = normalizeLabelFontWeight(fontWeight);
    const key = `${fontSizePx}|${family}|${weight}|${fontStyle}|${lines.join('\n')}`;
    const cached = this._metrics.get(key);
    if (cached) {
      this._metrics.delete(key);
      this._metrics.set(key, cached);
      return cached;
    }
    const lineHeightPx = Math.max(8, fontSizePx * 1.25);
    let widthPx = 0;
    const context = this._getCanvasContext();
    if (context) context.font = `${fontStyle === 'italic' ? 'italic ' : ''}${weight} ${fontSizePx}px ${family}`;
    for (const line of lines) {
      const width = context?.measureText?.(line)?.width;
      widthPx = Math.max(widthPx, Number.isFinite(width) ? width : String(line).length * fontSizePx * 0.58);
    }
    const metrics = {
      widthPx: Math.max(6, widthPx + 4),
      heightPx: Math.max(8, lineHeightPx * lines.length),
      lineHeightPx,
    };
    this._metrics.set(key, metrics);
    while (this._metrics.size > this.maxTextMetrics) {
      this._metrics.delete(this._metrics.keys().next().value);
    }
    return metrics;
  }

  render(entries, config = {}) {
    if (!this.group) return 0;
    this._applyPaintConfig(config);
    const list = Array.from(entries ?? []).slice(0, this.maxDomNodes);
    const active = new Set(list.map((entry) => handleKey(entry)));
    // Retire nodes that are leaving before acquiring replacements. A text DOM
    // node is never reassigned to a different graph identity: even an
    // application-wide CSS/SVG transition can otherwise interpolate that
    // element's old transform to a new node and visually carry one label
    // across the graph. The live DOM remains bounded by maxDomNodes; churn
    // creates only the small number of nodes admitted by elapsed-time service.
    for (const [key, node] of this._nodes) {
      if (active.has(key)) continue;
      this._nodes.delete(key);
      this._contentSignatures.delete(node);
      this._nodeSignatures.delete(node);
      node.remove();
    }
    for (const entry of list) {
      const key = handleKey(entry);
      const node = this._nodes.get(key) ?? this._acquireNode(key);
      if (!node) continue;
      this._renderNode(node, entry, config);
    }
    this._trimPools();
    return active.size;
  }

  clear() {
    if (!this.group) return;
    for (const node of this._nodes.values()) {
      node.remove();
      node.replaceChildren();
      this._contentSignatures.delete(node);
      this._nodeSignatures.delete(node);
    }
    this._nodes.clear();
    this._trimPools();
  }

  setDiagnostics(values = {}) {
    if (!this.group) return;
    const normalized = {
      targetCount: Math.max(0, Math.floor(Number(values.targetCount) || 0)),
      displayedCount: Math.max(0, Math.floor(Number(values.displayedCount) || 0)),
      inFlightCount: Math.max(0, Math.floor(Number(values.inFlightCount) || 0)),
      pendingCount: Math.max(0, Math.floor(Number(values.pendingCount) || 0)),
      quiescent: values.quiescent === true,
      staleDropReason: String(values.staleDropReason ?? ''),
      requestId: Math.max(0, Math.floor(Number(values.requestId) || 0)),
      failureReason: String(values.failureReason ?? ''),
      reducerBackend: String(values.reducerBackend ?? 'none'),
      scannedCount: Math.max(0, Math.floor(Number(values.scannedCount) || 0)),
      candidateCount: Math.max(0, Math.floor(Number(values.candidateCount) || 0)),
      eligibleCount: Math.max(0, Math.floor(Number(values.eligibleCount) || 0)),
      rawWinnerCount: Math.max(0, Math.floor(Number(values.rawWinnerCount) || 0)),
      targetCoverage: clamp(values.targetCoverage ?? 0, 0, 1),
      occupancy: clamp(values.occupancy ?? 0, 0, 1),
      totalChanges: Math.max(0, Math.floor(Number(values.totalChanges) || 0)),
      totalReplacements: Math.max(0, Math.floor(Number(values.totalReplacements) || 0)),
      placementProposed: Math.max(0, Math.floor(Number(values.placementProposed) || 0)),
      placementAccepted: Math.max(0, Math.floor(Number(values.placementAccepted) || 0)),
      placementRejected: Math.max(0, Math.floor(Number(values.placementRejected) || 0)),
      replacementGroupSize: Math.max(0, Math.floor(Number(values.replacementGroupSize) || 0)),
      replacementSubsetsChecked: Math.max(0, Math.floor(Number(values.replacementSubsetsChecked) || 0)),
      minimumReplacementBlockers: Math.max(0, Math.floor(Number(values.minimumReplacementBlockers) || 0)),
      minimumUnreplaceableBlockers: Math.max(0, Math.floor(Number(values.minimumUnreplaceableBlockers) || 0)),
      replacementUnblockExitCount: Math.max(0, Math.floor(Number(values.replacementUnblockExitCount) || 0)),
      tickNow: Number.isFinite(Number(values.tickNow)) ? Number(values.tickNow) : 0,
      enteringCount: Math.max(0, Math.floor(Number(values.enteringCount) || 0)),
      exitingCount: Math.max(0, Math.floor(Number(values.exitingCount) || 0)),
      targetOnlyCount: Math.max(0, Math.floor(Number(values.targetOnlyCount) || 0)),
      displayOnlyCount: Math.max(0, Math.floor(Number(values.displayOnlyCount) || 0)),
      placementMovingCount: Math.max(0, Math.floor(Number(values.placementMovingCount) || 0)),
      layoutActive: values.layoutActive === true,
      forceMaxStick: values.forceMaxStick === true,
      allowSoftMembershipActions: values.allowSoftMembershipActions === true,
      transitionWakeAt: Number.isFinite(Number(values.transitionWakeAt))
        ? Number(values.transitionWakeAt)
        : -1,
      materialViewDisplacementPx: Number.isFinite(Number(values.materialViewDisplacementPx))
        ? Math.max(0, Number(values.materialViewDisplacementPx))
        : 0,
    };
    const signature = Object.values(normalized).join('|');
    if (signature === this._diagnosticSignature) return;
    this._diagnosticSignature = signature;
    const next = {
      labelTargetCount: String(normalized.targetCount),
      labelDisplayedCount: String(normalized.displayedCount),
      labelInFlightCount: String(normalized.inFlightCount),
      labelPendingCount: String(normalized.pendingCount),
      labelQuiescent: String(normalized.quiescent),
      labelStaleDropReason: normalized.staleDropReason,
      labelRequestId: String(normalized.requestId),
      labelFailureReason: normalized.failureReason,
      labelReducerBackend: normalized.reducerBackend,
      labelScannedCount: String(normalized.scannedCount),
      labelCandidateCount: String(normalized.candidateCount),
      labelEligibleCount: String(normalized.eligibleCount),
      labelRawWinnerCount: String(normalized.rawWinnerCount),
      labelTargetCoverage: normalized.targetCoverage.toFixed(4),
      labelOccupancy: normalized.occupancy.toFixed(4),
      labelTotalChanges: String(normalized.totalChanges),
      labelTotalReplacements: String(normalized.totalReplacements),
      labelPlacementProposed: String(normalized.placementProposed),
      labelPlacementAccepted: String(normalized.placementAccepted),
      labelPlacementRejected: String(normalized.placementRejected),
      labelReplacementGroupSize: String(normalized.replacementGroupSize),
      labelReplacementSubsetsChecked: String(normalized.replacementSubsetsChecked),
      labelMinimumReplacementBlockers: String(normalized.minimumReplacementBlockers),
      labelMinimumUnreplaceableBlockers: String(normalized.minimumUnreplaceableBlockers),
      labelReplacementUnblockExitCount: String(normalized.replacementUnblockExitCount),
      labelTickNow: String(normalized.tickNow),
      labelEnteringCount: String(normalized.enteringCount),
      labelExitingCount: String(normalized.exitingCount),
      labelTargetOnlyCount: String(normalized.targetOnlyCount),
      labelDisplayOnlyCount: String(normalized.displayOnlyCount),
      labelPlacementMovingCount: String(normalized.placementMovingCount),
      labelLayoutActive: String(normalized.layoutActive),
      labelForceMaxStick: String(normalized.forceMaxStick),
      labelAllowSoftMembershipActions: String(
        normalized.allowSoftMembershipActions,
      ),
      labelTransitionWakeAt: String(normalized.transitionWakeAt),
      labelMaterialViewDisplacementPx: String(
        normalized.materialViewDisplacementPx,
      ),
    };
    const previous = this._diagnosticValues;
    for (const key of Object.keys(next)) {
      if (!previous || previous[key] !== next[key]) this.group.dataset[key] = next[key];
    }
    this._diagnosticValues = next;
  }

  createSnapshot(options = {}) {
    if (!this.group || typeof document === 'undefined') return null;
    const clone = this.group.cloneNode(true);
    if (Number.isFinite(options.scale) && options.scale !== 1) {
      clone.setAttribute('transform', `scale(${Number(options.scale)})`);
    }
    return clone;
  }

  getVisibleEntries(opacityThreshold = 0.05) {
    const result = [];
    for (const [key, node] of this._nodes) {
      const opacity = Number(node.style.opacity || node.getAttribute('opacity') || 1);
      if (opacity < opacityThreshold) continue;
      result.push({ key, id: Number(node.getAttribute('data-node-id')), opacity });
    }
    return result;
  }

  destroy() {
    this.clear();
    this._metrics.clear();
    this.group?.remove?.();
    this.group = null;
    this.svg = null;
    this._canvasContext = null;
    this._diagnosticSignature = '';
    this._paintSignature = '';
  }

  _acquireNode(key) {
    if (this._nodes.size >= this.maxDomNodes) return null;
    const node = document.createElementNS(SVG_NS, 'text');
    node.setAttribute('text-anchor', 'middle');
    node.setAttribute('dominant-baseline', 'middle');
    node.setAttribute('pointer-events', 'none');
    this.group.appendChild(node);
    this._nodes.set(key, node);
    return node;
  }

  _applyPaintConfig(config) {
    const fontFamily = config.fontFamily || DEFAULT_FONT_FAMILY;
    const fontWeight = normalizeLabelFontWeight(config.fontWeight ?? 'normal');
    const fill = color(config.fill, '#f4f7ff');
    const stroke = color(config.outlineColor, '#001426cc');
    const strokeWidth = String(Math.max(0, Number(config.outlineWidth ?? 2)));
    const signature = `${fontFamily}\u0000${fontWeight}\u0000${fill}\u0000${stroke}\u0000${strokeWidth}`;
    if (signature === this._paintSignature) return;
    this._paintSignature = signature;
    // These properties are inherited by SVG text children. Keeping them on
    // the group turns an O(displayed labels) tracking-frame write path into a
    // config-dirty update without changing per-label rendering.
    this.group.setAttribute('font-family', fontFamily);
    this.group.setAttribute('font-weight', fontWeight);
    this.group.setAttribute('fill', fill);
    this._baseStroke = resolveLabelOutlineColor(stroke, fill);
    this.group.setAttribute('stroke', this._baseStroke);
    this.group.setAttribute('stroke-width', strokeWidth);
    this.group.setAttribute('stroke-linejoin', 'round');
    this.group.setAttribute('paint-order', 'stroke fill');
  }

  _renderNode(node, entry, config) {
    const id = Number(entry?.id ?? entry?.handle?.id ?? -1);
    const anchorX = Number(entry.anchorX ?? entry.x ?? 0);
    const anchorY = Number(entry.anchorY ?? entry.y ?? 0);
    // Transition/placement state owns the current offset. Canonical entries
    // also carry their original offsetX/offsetY and are spread into render
    // entries before the live `offset`; preferring those scalar fields made
    // diagnostics describe a different anchor contract from the pixels.
    const offsetX = Number(entry.offset?.x ?? entry.offsetX ?? 0);
    const offsetY = Number(entry.offset?.y ?? entry.offsetY ?? 0);
    const x = Number.isFinite(entry.x) ? Number(entry.x) : anchorX + offsetX;
    const y = Number.isFinite(entry.y) ? Number(entry.y) : anchorY + offsetY;
    // Render entries use the rectangle center. LabelSystem converts its
    // top-left placement rectangles to this center contract for base, hover,
    // and export rendering before they reach this passive renderer.
    const renderX = x;
    const renderY = y;
    const opacity = clamp(entry.opacity ?? 1, 0, 1);
    const fontSizePx = Math.max(6, Number(entry.fontSizePx ?? (12 * (config.fontSizeScale ?? 1))));
    const lineHeightPx = Math.max(8, Number(entry.lineHeightPx ?? fontSizePx * 1.25));
    const lines = Array.isArray(entry.lines) && entry.lines.length
      ? entry.lines
      : String(entry.text ?? '').split('\n');
    let signatures = this._nodeSignatures.get(node);
    if (!signatures) {
      signatures = {};
      this._nodeSignatures.set(node, signatures);
    }
    const idValue = String(id);
    if (signatures.id !== idValue) {
      signatures.id = idValue;
      node.setAttribute('data-node-id', idValue);
    }
    const identityEpochValue = String(Number(entry?.identityEpoch ?? entry?.handle?.identityEpoch ?? 0));
    if (signatures.identityEpoch !== identityEpochValue) {
      signatures.identityEpoch = identityEpochValue;
      node.setAttribute('data-identity-epoch', identityEpochValue);
    }
    const stateValue = entry.state ?? 'visible';
    if (signatures.state !== stateValue) {
      signatures.state = stateValue;
      node.setAttribute('data-label-state', stateValue);
    }
    const transformValue = `translate(${renderX.toFixed(3)} ${renderY.toFixed(3)})`;
    if (signatures.transform !== transformValue) {
      signatures.transform = transformValue;
      node.setAttribute('transform', transformValue);
    }
    const anchorXValue = Number.isFinite(anchorX) ? anchorX.toFixed(3) : 'nan';
    if (signatures.anchorX !== anchorXValue) {
      signatures.anchorX = anchorXValue;
      node.setAttribute('data-anchor-x', anchorXValue);
    }
    const anchorYValue = Number.isFinite(anchorY) ? anchorY.toFixed(3) : 'nan';
    if (signatures.anchorY !== anchorYValue) {
      signatures.anchorY = anchorYValue;
      node.setAttribute('data-anchor-y', anchorYValue);
    }
    const offsetXValue = Number.isFinite(offsetX) ? offsetX.toFixed(3) : 'nan';
    if (signatures.offsetX !== offsetXValue) {
      signatures.offsetX = offsetXValue;
      node.setAttribute('data-offset-x', offsetXValue);
    }
    const offsetYValue = Number.isFinite(offsetY) ? offsetY.toFixed(3) : 'nan';
    if (signatures.offsetY !== offsetYValue) {
      signatures.offsetY = offsetYValue;
      node.setAttribute('data-offset-y', offsetYValue);
    }
    const fontSizeValue = String(fontSizePx);
    const labelStyle = entry.labelStyle;
    if (signatures.labelStyle !== labelStyle || signatures.basePaint !== this._paintSignature) {
      signatures.labelStyle = labelStyle;
      signatures.basePaint = this._paintSignature;
      for (const [attribute, value, inherited] of [
        ['font-family', labelStyle?.fontFamily, config.fontFamily],
        ['font-style', labelStyle?.fontStyle, 'normal'],
        ['font-weight', labelStyle?.fontWeight, normalizeLabelFontWeight(config.fontWeight ?? 'normal')],
        ['fill', labelStyle?.fill, config.fill],
        ['stroke', labelStyle?.outlineColor, this._baseStroke],
        ['stroke-width', labelStyle?.outlineWidth, config.outlineWidth],
      ]) {
        const next = value == null || value === inherited ? null : String(value);
        if ((signatures[attribute] ?? null) === next) continue;
        signatures[attribute] = next;
        if (next === null) node.removeAttribute(attribute);
        else node.setAttribute(attribute, next);
      }
    }
    if (signatures.fontSize !== fontSizeValue) {
      signatures.fontSize = fontSizeValue;
      node.setAttribute('font-size', fontSizeValue);
    }
    const opacityValue = String(opacity);
    if (signatures.opacity !== opacityValue) {
      signatures.opacity = opacityValue;
      node.style.opacity = opacityValue;
    }
    const contentSignature = `${lineHeightPx}|${lines.join('\u0000')}`;
    if (this._contentSignatures.get(node) !== contentSignature) {
      node.replaceChildren();
      const startY = -((lines.length - 1) * lineHeightPx) / 2;
      for (let i = 0; i < lines.length; i += 1) {
        const tspan = document.createElementNS(SVG_NS, 'tspan');
        tspan.setAttribute('x', '0');
        tspan.setAttribute('y', String(startY + i * lineHeightPx));
        tspan.textContent = lines[i];
        node.appendChild(tspan);
      }
      this._contentSignatures.set(node, contentSignature);
    }
  }

  _getCanvasContext() {
    if (this._canvasContext) return this._canvasContext;
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    this._canvasContext = canvas.getContext?.('2d') ?? null;
    return this._canvasContext;
  }

  _trimPools() {
    // Kept as a configure() hook. Identity-safe rendering intentionally has
    // no cross-identity DOM pool to trim.
  }
}

export default SvgLabelRenderer;
