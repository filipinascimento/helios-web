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
  /* stacked: the track always has a row of its own, and each field half of the row under it. */
  .helios-interval:where([stacked]) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 4px 8px;
  }
  :where(.helios-interval[stacked]) > .helios-interval__track {
    grid-column: 1 / -1;
    grid-row: 1;
  }
  :where(.helios-interval[stacked]) > .helios-interval__field {
    grid-column: 1;
    grid-row: 2;
  }
  :where(.helios-interval[stacked]) > .helios-interval__field:where(.helios-interval__track ~ *) {
    grid-column: 2;
  }
`;
