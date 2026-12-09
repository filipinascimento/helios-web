import { SvgLabelRenderer } from './SvgLabelRenderer.js';

/**
 * One-label forced overlay. LabelSystem reserves its rectangle in the passive
 * base render without admitting it to canonical membership or transition state.
 */
export class HoverLabelOverlay {
  constructor(svg, options = {}) {
    this.renderer = new SvgLabelRenderer(svg, {
      className: 'helios-label-hover-layer',
      resolveMappedStyles: options.resolveMappedStyles,
      maxDomNodes: Math.max(1, Math.floor(options.maxDomNodes ?? 1)),
      maxTextMetrics: options.maxTextMetrics ?? 256,
    });
  }

  measure(candidate, text, config) {
    if (!candidate || !text) return null;
    return this.renderer.measureCandidates([candidate], new Map([[candidate.id, text]]), config)[0] ?? null;
  }

  render(entry, config) {
    return this.renderer.render(entry ? [{ ...entry, state: 'hover' }] : [], config);
  }

  clear() {
    this.renderer.clear();
  }

  createSnapshot(options) {
    return this.renderer.createSnapshot(options);
  }

  destroy() {
    this.renderer.destroy();
    this.renderer = null;
  }
}

export default HoverLabelOverlay;
