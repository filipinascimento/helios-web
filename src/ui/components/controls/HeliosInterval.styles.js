import { css } from '../../core/styles.js';

export const intervalStyles = css`
  .helios-interval {
    /* The 0.12 token --helios-ui-range2-thumb, a thumb size, is read first (deprecated, removed in 1.0). */
    --h-thumb: var(--helios-ui-range2-thumb, clamp(15px, calc(var(--helios-ui-target-min) * 0.62), 22px));
    display: grid;
    grid-template-columns: minmax(34px, 4em) minmax(20px, 1fr) minmax(34px, 4em);
    align-items: center;
    gap: 5px;
    min-inline-size: 0;
    font-variant-numeric: tabular-nums;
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
    position: absolute;
    inset-inline: calc(var(--h-thumb) / 2);
    inset-block-start: calc(50% - var(--helios-ui-slider-track-h, 3px) / 2);
    block-size: var(--helios-ui-slider-track-h, 3px);
    border-radius: 2px;
    background: var(--helios-ui-slider-track, var(--helios-ui-track));
    pointer-events: none;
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
    box-sizing: border-box;
    position: absolute;
    inset-block-start: calc(50% - var(--h-thumb) / 2);
    inset-inline-start: calc((100% - var(--h-thumb)) * var(--h-at, 0));
    inline-size: var(--h-thumb);
    block-size: var(--h-thumb);
    border: 1px solid color-mix(in srgb, var(--helios-ui-fill) 62%, var(--helios-ui-fg));
    border-radius: 50%;
    background: var(--helios-ui-slider-thumb, color-mix(in srgb, var(--helios-ui-fill) 24%, var(--helios-ui-bg-solid)));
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
`;
