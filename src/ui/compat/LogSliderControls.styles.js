import { css } from '../core/styles.js';

// The native range input and number field of the deprecated LogSliderControls (0.12), drawn with the tokens of the
// themes so that they sit beside the new controls. The sheet selects by classes of its own: the elements also carry
// their 0.12 class names, for host style sheets, and no library sheet selects by those.
export const logSliderControlsStyles = css`
  .helios-compat-log-slider {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--helios-ui-gap-row, 6px);
    align-items: center;
    inline-size: 100%;
    min-inline-size: 0;
  }
  .helios-compat-log-slider__range {
    --pct: 0;
    --h-thumb: clamp(15px, calc(var(--helios-ui-target-min) * 0.62), 22px);
    --h-track: var(--helios-ui-slider-track-h, 3px);
    appearance: none;
    -webkit-appearance: none;
    inline-size: 100%;
    min-inline-size: 0;
    block-size: max(30px, var(--helios-ui-target-min));
    margin: 0;
    background: transparent;
    cursor: pointer;
  }
  .helios-compat-log-slider__range::-webkit-slider-runnable-track {
    block-size: var(--h-track);
    border-radius: 2px;
    background-color: var(--helios-ui-slider-track, var(--helios-ui-track));
    background-image: linear-gradient(90deg, var(--helios-ui-slider-fill, var(--helios-ui-fill)), var(--helios-ui-slider-fill, var(--helios-ui-fill)));
    background-size: calc(var(--pct) * 1%) 100%;
    background-repeat: no-repeat;
  }
  .helios-compat-log-slider__range::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    box-sizing: border-box;
    inline-size: var(--h-thumb);
    block-size: var(--h-thumb);
    margin-block-start: calc((var(--h-thumb) - var(--h-track)) / -2);
    border: 1px solid color-mix(in srgb, var(--helios-ui-fill) 62%, var(--helios-ui-fg));
    border-radius: 50%;
    background: var(--helios-ui-slider-thumb, color-mix(in srgb, var(--helios-ui-fill) 24%, var(--helios-ui-bg-solid)));
  }
  .helios-compat-log-slider__range::-moz-range-track {
    block-size: var(--h-track);
    border-radius: 2px;
    background: var(--helios-ui-slider-track, var(--helios-ui-track));
  }
  .helios-compat-log-slider__range::-moz-range-progress {
    block-size: var(--h-track);
    border-radius: 2px;
    background: var(--helios-ui-slider-fill, var(--helios-ui-fill));
  }
  .helios-compat-log-slider__range::-moz-range-thumb {
    box-sizing: border-box;
    inline-size: var(--h-thumb);
    block-size: var(--h-thumb);
    border: 1px solid color-mix(in srgb, var(--helios-ui-fill) 62%, var(--helios-ui-fg));
    border-radius: 50%;
    background: var(--helios-ui-slider-thumb, color-mix(in srgb, var(--helios-ui-fill) 24%, var(--helios-ui-bg-solid)));
  }
  .helios-compat-log-slider__range:where(:focus-visible) {
    outline: none;
  }
  .helios-compat-log-slider__range:where(:focus-visible)::-webkit-slider-thumb {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-compat-log-slider__range:where(:focus-visible)::-moz-range-thumb {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-compat-log-slider__range:where(:disabled) {
    opacity: var(--helios-ui-disabled-opacity, 0.55);
    cursor: default;
  }
  .helios-compat-log-slider__field {
    box-sizing: border-box;
    inline-size: var(--helios-ui-number-width, 53px);
    min-inline-size: 0;
    max-inline-size: 100%;
    block-size: var(--helios-ui-field-height);
    margin: 0;
    padding: 3px 4px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-control-border);
    border-radius: var(--helios-ui-radius-control);
    background: var(--helios-ui-control-bg);
    color: var(--helios-ui-control-fg);
    font: inherit;
    font-variant-numeric: tabular-nums;
    text-align: end;
    -moz-appearance: textfield;
  }
  .helios-compat-log-slider__field::-webkit-outer-spin-button,
  .helios-compat-log-slider__field::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }
  .helios-compat-log-slider__field:where(:hover) {
    background: var(--helios-ui-control-bg-hover);
  }
  .helios-compat-log-slider__field:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-compat-log-slider__field:where(:disabled) {
    opacity: var(--helios-ui-disabled-opacity, 0.55);
  }
  @media (forced-colors: active) {
    .helios-compat-log-slider__range::-webkit-slider-runnable-track { background: ButtonText; }
    .helios-compat-log-slider__range::-webkit-slider-thumb { border-color: ButtonText; background: ButtonFace; }
    .helios-compat-log-slider__range::-moz-range-track { background: ButtonText; }
    .helios-compat-log-slider__range::-moz-range-progress { background: Highlight; }
    .helios-compat-log-slider__range::-moz-range-thumb { border-color: ButtonText; background: ButtonFace; }
  }
`;
