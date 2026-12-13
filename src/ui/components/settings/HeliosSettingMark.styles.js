import { css } from '../../core/styles.js';

export const settingMarkStyles = css`
  .helios-setting-mark {
    position: relative;
    display: inline-block;
    box-sizing: border-box;
    inline-size: var(--helios-ui-mark-size, 7px);
    block-size: var(--helios-ui-mark-size, 7px);
    /* The margins cancel the width: a label keeps its lines and its place when the mark appears. */
    margin-inline: calc(var(--helios-ui-mark-size, 7px) / 2) calc(var(--helios-ui-mark-size, 7px) * -1.5);
    vertical-align: middle;
    border: 1px solid transparent;
    border-radius: 50%;
    visibility: hidden;
    outline: none;
    -webkit-tap-highlight-color: transparent;
  }
  .helios-setting-mark:where([data-state="changed"], [data-state="partial"]) {
    visibility: visible;
    cursor: pointer;
    border-color: color-mix(in srgb, var(--helios-ui-mark) 72%, var(--helios-ui-fg-strong));
  }
  .helios-setting-mark:where([data-state="changed"]) {
    background: var(--helios-ui-mark);
  }
  .helios-setting-mark:where([data-state="partial"]) {
    border-color: var(--helios-ui-mark);
  }
  .helios-setting-mark:where([data-state="changed"], [data-state="partial"]):where(:hover, :focus-visible) {
    border-color: var(--helios-ui-active);
    background: var(--helios-ui-active);
    box-shadow: 0 0 0 3px var(--helios-ui-active-soft);
  }
  /* The pointer target: the dot and its halo, or the touch target, which ends where the control starts. */
  .helios-setting-mark::before {
    content: '';
    position: absolute;
    inset-block-start: 50%;
    inset-inline-end: calc(var(--helios-ui-mark-size, 7px) / -2 - 1px);
    inline-size: max(var(--helios-ui-mark-size, 7px) * 2, var(--helios-ui-target-min));
    block-size: max(var(--helios-ui-mark-size, 7px) * 2, var(--helios-ui-target-min));
    transform: translateY(-50%);
  }
  @media (prefers-reduced-motion: no-preference) {
    .helios-setting-mark {
      transition: box-shadow var(--helios-ui-motion-fast) ease, background-color var(--helios-ui-motion-fast) ease;
    }
  }
  @media (forced-colors: active) {
    .helios-setting-mark:where([data-state="changed"]) { border-color: ButtonText; background: ButtonText; }
    .helios-setting-mark:where([data-state="partial"]) { border-color: ButtonText; background: ButtonFace; }
    .helios-setting-mark:where(:hover, :focus-visible) { outline: 2px solid Highlight; outline-offset: 2px; }
  }
`;
