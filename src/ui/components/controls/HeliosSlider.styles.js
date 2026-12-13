import { css } from '../../core/styles.js';

export const sliderStyles = css`
  .helios-slider {
    --h-thumb: clamp(15px, calc(var(--helios-ui-target-min) * 0.62), 22px);
    position: relative;
    display: block;
    min-inline-size: 0;
    block-size: max(30px, var(--helios-ui-target-min));
  }
  .helios-slider:where([data-orientation="vertical"]) {
    display: inline-block;
    inline-size: max(30px, var(--helios-ui-target-min));
    block-size: 120px;
  }
  .helios-slider__track {
    position: absolute;
    inset-inline: 0;
    inset-block-start: calc(50% - var(--helios-ui-slider-track-h, 3px) / 2);
    block-size: var(--helios-ui-slider-track-h, 3px);
    border-radius: 2px;
    background: var(--helios-ui-slider-track, var(--helios-ui-track));
    pointer-events: none;
  }
  .helios-slider__fill {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    inline-size: calc(var(--h-thumb) / 2 + (100% - var(--h-thumb)) * var(--h-position, 0));
    border-radius: inherit;
    background: var(--helios-ui-slider-fill, var(--helios-ui-fill));
  }
  .helios-slider__thumb {
    box-sizing: border-box;
    position: absolute;
    inset-block-start: calc(50% - var(--h-thumb) / 2);
    inset-inline-start: calc((100% - var(--h-thumb)) * var(--h-position, 0));
    inline-size: var(--h-thumb);
    block-size: var(--h-thumb);
    border: 1px solid color-mix(in srgb, var(--helios-ui-fill) 62%, var(--helios-ui-fg));
    border-radius: 50%;
    background: var(--helios-ui-slider-thumb, color-mix(in srgb, var(--helios-ui-fill) 24%, var(--helios-ui-bg-solid)));
    pointer-events: none;
  }
  :where(.helios-slider[data-orientation="vertical"]) .helios-slider__track {
    inset-inline: calc(50% - var(--helios-ui-slider-track-h, 3px) / 2) auto;
    inset-block: 0;
    inline-size: var(--helios-ui-slider-track-h, 3px);
    block-size: auto;
  }
  :where(.helios-slider[data-orientation="vertical"]) .helios-slider__fill {
    inset-inline: 0;
    inset-block: auto 0;
    inline-size: auto;
    block-size: calc(var(--h-thumb) / 2 + (100% - var(--h-thumb)) * var(--h-position, 0));
  }
  :where(.helios-slider[data-orientation="vertical"]) .helios-slider__thumb {
    inset-inline-start: calc(50% - var(--h-thumb) / 2);
    inset-block: auto calc((100% - var(--h-thumb)) * var(--h-position, 0));
  }
  .helios-slider__input {
    appearance: none;
    -webkit-appearance: none;
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    opacity: 0;
    cursor: pointer;
    touch-action: pan-y;
  }
  :where(.helios-slider[data-orientation="vertical"]) .helios-slider__input {
    writing-mode: vertical-lr;
    direction: rtl;
    touch-action: pan-x;
  }
  .helios-slider__input:where(:disabled) {
    cursor: default;
  }
  .helios-slider__input::-webkit-slider-thumb {
    appearance: none;
    -webkit-appearance: none;
    inline-size: var(--h-thumb);
    block-size: var(--h-thumb);
  }
  .helios-slider__input::-moz-range-thumb {
    box-sizing: border-box;
    inline-size: var(--h-thumb);
    block-size: var(--h-thumb);
    border: 0;
  }
  :where(.helios-slider:has(:focus-visible)) .helios-slider__thumb {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  @media (forced-colors: active) {
    .helios-slider__track { background: ButtonText; }
    .helios-slider__fill { background: Highlight; }
    .helios-slider__thumb { border-color: ButtonText; background: ButtonFace; }
  }
`;
