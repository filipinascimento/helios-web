import { css } from '../../core/styles.js';

export const segmentedStyles = css`
  .helios-segmented {
    box-sizing: border-box;
    display: inline-flex;
    align-items: stretch;
    max-inline-size: 100%;
    min-inline-size: 0;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border);
    border-radius: 5px;
    background: var(--helios-ui-control-bg);
    vertical-align: middle;
  }
  .helios-segmented__option {
    box-sizing: border-box;
    flex: 1 1 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-inline-size: 0;
    /* A composite that needs a smaller control sets the three --helios-ui-segmented-* properties. */
    min-block-size: var(--helios-ui-segmented-height, max(25px, calc(var(--helios-ui-target-min) - 2px)));
    padding: var(--helios-ui-segmented-pad, 3px 6px);
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-segmented-font-size, var(--helios-ui-font-size-small));
    line-height: 1.15;
    text-align: center;
    overflow-wrap: anywhere;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
    --helios-ui-icon-size: 14px;
  }
  .helios-segmented__option:where(:not(:first-child)) {
    border-inline-start: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  .helios-segmented__option:where(:first-child) {
    border-start-start-radius: 4px;
    border-end-start-radius: 4px;
  }
  .helios-segmented__option:where(:last-child) {
    border-start-end-radius: 4px;
    border-end-end-radius: 4px;
  }
  .helios-segmented__option:where(:hover) {
    color: var(--helios-ui-fg);
  }
  .helios-segmented__option:where([aria-checked="true"]) {
    background: var(--helios-ui-selected-bg);
    color: var(--helios-ui-selected-fg);
    box-shadow: inset 0 -2px var(--helios-ui-selected-border);
  }
  .helios-segmented__option:where([aria-disabled="true"]) {
    cursor: default;
  }
  .helios-segmented__option:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -2px;
    z-index: 1;
  }
  @media (forced-colors: active) {
    .helios-segmented__option:where([aria-checked="true"]) { background: Highlight; color: HighlightText; forced-color-adjust: none; }
  }
`;
