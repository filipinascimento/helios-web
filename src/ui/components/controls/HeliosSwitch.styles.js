import { css } from '../../core/styles.js';

export const switchStyles = css`
  .helios-switch {
    display: inline-flex;
    align-items: center;
    gap: var(--helios-ui-gap);
    min-block-size: max(var(--helios-ui-control-height), var(--helios-ui-target-min));
    vertical-align: middle;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
  }
  .helios-switch:where([aria-disabled="true"], [aria-readonly="true"], [aria-busy="true"]) {
    cursor: default;
  }
  .helios-switch__track {
    box-sizing: border-box;
    flex: none;
    display: block;
    inline-size: var(--helios-ui-switch-width, 35px);
    block-size: var(--helios-ui-switch-height, 20px);
    border: 1px solid var(--helios-ui-switch-border, var(--helios-ui-control-border));
    border-radius: 999px;
    background: var(--helios-ui-switch-bg, var(--helios-ui-track));
  }
  .helios-switch__thumb {
    display: block;
    inline-size: calc(var(--helios-ui-switch-height, 20px) - 8px);
    block-size: calc(var(--helios-ui-switch-height, 20px) - 8px);
    margin: 3px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--helios-ui-muted) 88%, var(--helios-ui-bg-solid));
  }
  :where(.helios-switch[aria-checked="true"]) .helios-switch__track {
    border-color: color-mix(in srgb, var(--helios-ui-active) 70%, var(--helios-ui-bg-solid));
    background: color-mix(in srgb, var(--helios-ui-active) 30%, var(--helios-ui-bg-solid));
  }
  :where(.helios-switch[aria-checked="true"]) .helios-switch__thumb {
    margin-inline-start: calc(var(--helios-ui-switch-width, 35px) - var(--helios-ui-switch-height, 20px) + 3px);
    background: color-mix(in srgb, var(--helios-ui-active) 45%, var(--helios-ui-fg-strong));
  }
  .helios-switch__text {
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
  }
  .helios-switch__text:where(:empty) {
    display: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    .helios-switch__thumb {
      transition: margin-inline-start var(--helios-ui-motion-fast) ease, background-color var(--helios-ui-motion-fast) ease;
    }
    .helios-switch__track {
      transition: background-color var(--helios-ui-motion-fast) ease, border-color var(--helios-ui-motion-fast) ease;
    }
  }
  @media (forced-colors: active) {
    .helios-switch__track { border-color: ButtonText; background: ButtonFace; }
    .helios-switch__thumb { background: ButtonText; }
    :where(.helios-switch[aria-checked="true"]) .helios-switch__track { background: Highlight; }
    :where(.helios-switch[aria-checked="true"]) .helios-switch__thumb { background: HighlightText; }
  }
`;
