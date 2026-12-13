/**
 * The base rules shared by every theme: derived tokens, font and colour on a
 * theme scope, the surface material, density, touch sizes and forced colours.
 *
 * This file exports CSS text. `core/styles.js` turns it into a constructable
 * style sheet that is adopted after the theme sheet, so that the density and
 * touch rules win over a theme's sizes at equal (zero) specificity.
 * Specification: docs/ui/spec/02_themes_and_tokens.md, sections 2, 4.2, 6 to 8.
 */
export const baseStylesText = `
/* \`:root\` is the root of the document; \`:host\`, beside it, the host of a shadow root the sheet is adopted into (an
   interface made with \`isolate: true\`), where \`:root\` matches nothing. */
/* A scope without a theme of its own carries \`.helios-ui\` too (a name kept from 0.12) and is left out: it would
   set the material and the target size back to these values inside a workspace that changed them. */
:where(:root, .helios-ui:not(.helios-scope), [data-helios-theme]), :host {
  --helios-ui-accent-hover: color-mix(in srgb, var(--helios-ui-accent) 88%, var(--helios-ui-mix-toward));
  --helios-ui-accent-active: color-mix(in srgb, var(--helios-ui-accent) 78%, var(--helios-ui-mix-toward));
  --helios-ui-accent-soft: color-mix(in srgb, var(--helios-ui-accent) 18%, transparent);
  --helios-ui-active-soft: color-mix(in srgb, var(--helios-ui-active) 25%, transparent);
  --helios-ui-hover: color-mix(in srgb, var(--helios-ui-fg) 5%, transparent);
  --helios-ui-pressed: color-mix(in srgb, var(--helios-ui-fg) 10%, transparent);
  --helios-ui-surface-bg: var(--helios-ui-bg);
  --helios-ui-surface-filter: blur(var(--helios-ui-blur));
  --helios-ui-chrome-bg: var(--helios-ui-bg);
  --helios-ui-target-min: 0px;
}
:where(.helios-ui, [data-helios-theme]) {
  font: var(--helios-ui-font-weight) var(--helios-ui-font-size) / var(--helios-ui-line-height) var(--helios-ui-font);
  color: var(--helios-ui-fg);
  color-scheme: var(--helios-ui-scheme);
}
:where([data-surface="solid"], [data-material="solid"]) {
  --helios-ui-surface-bg: var(--helios-ui-bg-solid);
  --helios-ui-surface-filter: none;
  --helios-ui-chrome-bg: var(--helios-ui-chrome);
}
:where([data-material="glass"]) {
  --helios-ui-surface-bg: var(--helios-ui-bg);
  --helios-ui-surface-filter: blur(var(--helios-ui-blur));
  --helios-ui-chrome-bg: var(--helios-ui-bg);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  :where(:root, .helios-ui, [data-helios-theme], [data-material="glass"]), :host {
    --helios-ui-surface-bg: color-mix(in srgb, var(--helios-ui-bg-solid) 94%, transparent);
    --helios-ui-surface-filter: none;
    --helios-ui-chrome-bg: color-mix(in srgb, var(--helios-ui-chrome) 94%, transparent);
  }
}
:where([data-density="compact"]) {
  --helios-ui-row-height: 28px;
  --helios-ui-control-height: 24px;
  --helios-ui-field-height: 26px;
  --helios-ui-tab-height: 26px;
  --helios-ui-pad-group: 5px 1px;
  --helios-ui-gap-row: 10px;
}
:where([data-touch]) {
  --helios-ui-target-min: var(--helios-ui-touch-target);
  --helios-ui-control-height: 34px;
  --helios-ui-field-height: 34px;
  --helios-ui-row-height: 36px;
  --helios-ui-tab-height: 36px;
  --helios-ui-tool-size: 39px;
  --helios-ui-tool-padding: 7px;
  --helios-ui-tool-corner: 43px;
}
@media (pointer: coarse) {
  :where(:root, [data-helios-theme]:not([data-layout])), :host {
    --helios-ui-target-min: var(--helios-ui-touch-target);
    --helios-ui-control-height: 34px;
    --helios-ui-field-height: 34px;
    --helios-ui-row-height: 36px;
    --helios-ui-tab-height: 36px;
    --helios-ui-tool-size: 39px;
    --helios-ui-tool-padding: 7px;
    --helios-ui-tool-corner: 43px;
  }
}
@media (forced-colors: active) {
  :where(:root, .helios-ui, [data-helios-theme]), :host {
    --helios-ui-border: CanvasText;
    --helios-ui-border-strong: CanvasText;
    --helios-ui-control-border: CanvasText;
    --helios-ui-focus-ring: Highlight;
    --helios-ui-surface-bg: Canvas;
    --helios-ui-chrome-bg: Canvas;
    --helios-ui-surface-filter: none;
    --helios-ui-shadow: none;
    --helios-ui-shadow-raised: none;
    --helios-ui-shadow-drag: none;
    --helios-ui-shadow-menu: none;
  }
}
.helios-overlay-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: clip;
  z-index: var(--helios-ui-z-guide);
}
.helios-overlay-layer:where([data-detached]) {
  position: fixed;
}
/* The layer of a modal dialog is shown in the top layer of the browser: it keeps nothing of what the browser gives a popover. */
.helios-overlay-layer:where([popover]) {
  inline-size: auto;
  block-size: auto;
  max-inline-size: none;
  max-block-size: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
}
.helios-overlay-layer > * {
  position: absolute;
  pointer-events: auto;
  z-index: var(--helios-ui-z-popover);
}
/* Windows: a layer of their own under every other overlay. Its windows take the presses, not the layer. */
.helios-overlay-layer > :where([data-layer="windows"]) {
  inset: 0;
  z-index: var(--helios-ui-z-window);
  pointer-events: none;
}
.helios-overlay-layer > :where([data-layer="guide"]) {
  z-index: var(--helios-ui-z-guide);
  pointer-events: none;
}
.helios-overlay-layer > :where([data-layer="tooltip"]) {
  z-index: var(--helios-ui-z-tooltip);
  pointer-events: none;
}
.helios-overlay-layer > :where([data-layer="notice"]) {
  z-index: var(--helios-ui-z-notice);
}
.helios-overlay-layer > :where([data-modal]) {
  position: fixed;
}
.helios-tooltip {
  box-sizing: border-box;
  max-inline-size: min(260px, calc(100% - 8px));
  padding: 4px 7px;
  border: 1px solid var(--helios-ui-border-strong);
  border-radius: 4px;
  background: var(--helios-ui-tooltip-bg, var(--helios-ui-chrome));
  color: var(--helios-ui-fg-strong);
  box-shadow: 0 2px 6px color-mix(in srgb, black 25%, transparent);
  font: 400 var(--helios-ui-font-size-small) / 1.35 var(--helios-ui-font);
  overflow-wrap: anywhere;
}
.helios-tooltip:where([data-kind="name"]) {
  max-inline-size: calc(100% - 8px);
  font-weight: 500;
}
:where([data-dragging]) {
  user-select: none;
  -webkit-user-select: none;
}
.helios-icon {
  flex: none;
  inline-size: var(--helios-ui-icon-size);
  block-size: var(--helios-ui-icon-size);
  fill: none;
  stroke: currentColor;
  stroke-width: var(--helios-ui-icon-stroke, 1.55);
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}
.helios-scope {
  display: contents;
}
/* The hidden attribute hides any part of the library, whatever display its own sheet gives it. */
[hidden][class*="helios-"] {
  display: none;
}
.helios-visually-hidden {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
`;
