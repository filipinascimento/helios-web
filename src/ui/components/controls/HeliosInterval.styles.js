import { css } from '../../core/styles.js';
import { sliderTrack, sliderThumb, intervalThumbSize } from './sliderParts.styles.js';

export const intervalStyles = css`
  .helios-interval {
    /* The 0.12 token --helios-ui-range2-thumb, a thumb size, is read first (deprecated, removed in 1.0). */
    --h-thumb: ${intervalThumbSize};
    display: grid;
    grid-template-columns: minmax(34px, var(--h-interval-field, 4em)) minmax(20px, 1fr) minmax(34px, var(--h-interval-field, 4em));
    align-items: center;
    gap: 5px;
    min-inline-size: 0;
    font-variant-numeric: tabular-nums;
    /* The control asks for its own width (the last rule of the sheet). A container takes no width from its content,
       so the width it brings to a place that is sized by its content is named: the one it had, two fields of 4em,
       the two gaps and the least track. */
    container: helios-interval / inline-size;
    contain-intrinsic-inline-size: calc(8em + 30px);
  }
  .helios-interval__field {
    --helios-ui-number-width: 100%;
  }
  .helios-interval__track {
    position: relative;
    min-inline-size: 0;
    block-size: max(30px, var(--helios-ui-target-min));
    touch-action: pan-y;
    cursor: ew-resize;
  }
  :where(.helios-interval[aria-disabled="true"], .helios-interval[aria-readonly="true"]) .helios-interval__track {
    cursor: default;
  }
  .helios-interval__line {
    ${sliderTrack}
    inset-inline: calc(var(--h-thumb) / 2);
  }
  .helios-interval__fill {
    position: absolute;
    inset-block: 0;
    inset-inline-start: calc(100% * var(--h-low, 0));
    inline-size: calc(100% * (var(--h-high, 1) - var(--h-low, 0)));
    border-radius: inherit;
    background: var(--helios-ui-slider-fill, var(--helios-ui-fill));
  }
  .helios-interval__thumb {
    ${sliderThumb}
    inset-inline-start: calc((100% - var(--h-thumb)) * var(--h-at, 0));
  }
  .helios-interval__thumb:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
    z-index: 1;
  }
  @media (forced-colors: active) {
    .helios-interval__line { background: ButtonText; }
    .helios-interval__fill { background: Highlight; }
    .helios-interval__thumb { border-color: ButtonText; background: ButtonFace; }
  }
  /* Too narrow for a track between the fields. The fields take their 4em before the track grows, so a control
     narrower than 8em + 54px (two fields, two gaps of 5 pixels, and 44 pixels) leaves the track less than two
     thumbs of the touch size (22 pixels each): the thumbs at the two ends of the range would touch, and in a panel
     of a page zoomed to 200% they lie on each other. The track then takes a row of its own, as wide as the control,
     and the fields stand under its two ends. The order of the parts in the document, which is the order of the Tab
     key, is the same in both layouts. */
  @container helios-interval (max-width: calc(8em + 53.9px)) {
    .helios-interval__track {
      grid-column: 1 / -1;
      grid-row: 1;
    }
    .helios-interval__field {
      grid-column: 1;
      grid-row: 2;
    }
    .helios-interval__field:where(.helios-interval__track ~ *) {
      grid-column: 3;
    }
  }
  /* Stacked ranges keep the fields at opposite ends even in a wide panel. */
  .helios-interval:where([stacked], [data-histogram]) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 4px 8px;
  }
  :where(.helios-interval[stacked], .helios-interval[data-histogram]) > .helios-interval__track {
    grid-column: 1 / -1;
    grid-row: 1;
  }
  :where(.helios-interval[stacked], .helios-interval[data-histogram]) > .helios-interval__field {
    grid-column: 1;
    grid-row: 2;
    justify-self: start;
    --helios-ui-number-width: min(100%, 7.5em);
  }
  :where(.helios-interval[stacked], .helios-interval[data-histogram]) > .helios-interval__field:where(.helios-interval__track ~ *) {
    grid-column: 2;
    justify-self: end;
  }

  /* The plot and rail share their exact endpoints, including on touch screens. */
  .helios-interval:where([data-histogram]) {
    --h-marker: calc(var(--h-thumb) * .8);
    row-gap: 2px;
  }
  :where(.helios-interval[data-histogram]) > .helios-interval__track {
    block-size: calc(48px + var(--h-marker) + 4px);
  }
  .helios-interval__plot {
    position: absolute;
    inset-inline: calc(var(--h-thumb) / 2);
    inset-block: 0 calc(var(--h-marker) + 4px);
    overflow: hidden;
    cursor: crosshair;
  }
  :where(.helios-interval__plot) > .helios-histogram {
    position: absolute;
    inset-block: 0;
    pointer-events: none;
  }
  :where(.helios-interval__plot:dir(rtl)) > .helios-histogram {
    transform: scaleX(-1);
  }
  .helios-interval__plot::after {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline: calc(var(--h-low) * 100%) calc((1 - var(--h-high)) * 100%);
    background: color-mix(in srgb, var(--helios-ui-fill) 10%, transparent);
    box-shadow: 0 0 0 100vmax color-mix(in srgb, var(--helios-ui-bg-solid) 70%, transparent);
    border-inline: 1.5px solid color-mix(in srgb, var(--helios-ui-active) 60%, var(--helios-ui-fg-strong));
    pointer-events: none;
  }
  :where(.helios-interval[data-histogram]) .helios-interval__line {
    inset-block-start: auto;
    inset-block-end: var(--h-marker);
    block-size: 4px;
  }
  :where(.helios-interval[data-histogram]) .helios-interval__thumb {
    inset-block-start: auto;
    inset-block-end: 0;
    background: transparent;
    border: 0;
    border-radius: 3px;
    cursor: ew-resize;
  }
  :where(.helios-interval[data-histogram]) .helios-interval__thumb::before {
    content: '';
    position: absolute;
    inset: 0 6% 10%;
    clip-path: polygon(50% 0, 100% 80%, 100% 94%, 93% 100%, 7% 100%, 0 94%, 0 80%);
    background: var(--helios-ui-active);
  }
  :where(.helios-interval[data-histogram]) .helios-interval__thumb:where(:hover, :focus-visible)::before {
    background: var(--helios-ui-fg-strong);
  }
  @media (forced-colors: active) {
    .helios-interval__plot::after { border-color: Highlight; }
    .helios-interval__thumb::before { forced-color-adjust: none; background: ButtonText; }
  }
`;
