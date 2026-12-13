import { css } from '../../core/styles.js';

export const colorFieldStyles = css`
  .helios-color-field {
    --h-check: color-mix(in srgb, var(--helios-ui-fg) 26%, var(--helios-ui-bg-solid));
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-inline-size: 0;
    min-block-size: var(--helios-ui-target-min);
    vertical-align: middle;
  }
  .helios-color-field__swatch {
    box-sizing: border-box;
    flex: none;
    position: relative;
    inline-size: var(--helios-ui-swatch-width, 42px);
    block-size: var(--helios-ui-swatch-height, 21px);
    margin: 0;
    padding: 1px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-control-border);
    border-radius: var(--helios-ui-radius-control);
    background-color: var(--helios-ui-control-bg);
    background-clip: content-box;
    cursor: pointer;
  }
  .helios-color-field__swatch:where([data-translucent]) {
    background-image: conic-gradient(var(--h-check) 25%, transparent 0 50%, var(--h-check) 0 75%, transparent 0);
    background-size: 8px 8px;
    background-origin: content-box;
  }
  .helios-color-field__swatch:where(:disabled) {
    cursor: default;
  }
  .helios-color-field__swatch:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-color-field__color {
    display: block;
    inline-size: 100%;
    block-size: 100%;
    border-radius: 2px;
    background: var(--h-color, transparent);
  }
  .helios-color-field__native {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    opacity: 0;
    pointer-events: none;
  }
  .helios-color-field__alpha {
    --helios-ui-number-width: 46px;
  }
  .helios-color-field__swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .helios-color-field__swatches:where(:empty) {
    display: none;
  }
  .helios-color-field__chip {
    box-sizing: border-box;
    inline-size: max(16px, calc(var(--helios-ui-target-min) - 8px));
    block-size: max(16px, calc(var(--helios-ui-target-min) - 8px));
    margin: 0;
    padding: 0;
    border: var(--helios-ui-border-width) solid var(--helios-ui-control-border);
    border-radius: 3px;
    background: var(--h-color, transparent);
    cursor: pointer;
  }
  .helios-color-field__chip:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  @media (forced-colors: active) {
    .helios-color-field__color { forced-color-adjust: none; }
    .helios-color-field__chip { forced-color-adjust: none; }
  }
`;
