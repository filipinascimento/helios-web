import { css } from '../../core/styles.js';

export const iconButtonStyles = css`
  .helios-icon-button {
    flex: none;
    /* A place that holds a smaller button sets these two on itself: a group heading does. */
    inline-size: max(var(--helios-ui-icon-button-size, 27px), var(--helios-ui-target-min));
    block-size: max(var(--helios-ui-icon-button-size, 27px), var(--helios-ui-target-min));
    min-block-size: 0;
    padding: 0;
    border-color: transparent;
    background: transparent;
    color: var(--helios-ui-muted);
    --helios-ui-icon-size: var(--helios-ui-icon-button-icon, 18px);
  }
  /* Among the controls of a settings row: their height, and the border of a button. Before the states, which it keeps. */
  .helios-icon-button:where([data-size="control"]) {
    inline-size: max(29px, var(--helios-ui-target-min));
    block-size: max(25px, var(--helios-ui-target-min));
    border-color: var(--helios-ui-control-border);
    background: var(--helios-ui-control-bg-hover);
    color: var(--helios-ui-fg);
    --helios-ui-icon-size: 15px;
  }
  .helios-icon-button:where(:hover) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg);
  }
  .helios-icon-button:where(:active, [aria-pressed="true"], [aria-expanded="true"]) {
    border-color: var(--helios-ui-selected-border);
    background: var(--helios-ui-selected-bg);
    color: var(--helios-ui-selected-fg);
  }
  .helios-icon-button:where([data-size="tool"]) {
    inline-size: var(--helios-ui-tool-size);
    block-size: var(--helios-ui-tool-size);
  }
  .helios-icon-button:where([data-size="rail"]) {
    inline-size: 100%;
    block-size: auto;
    min-block-size: max(var(--helios-ui-tool-size), var(--helios-ui-target-min));
    --helios-ui-icon-size: var(--helios-ui-icon-size-rail);
  }
  .helios-icon-button__text {
    font-size: var(--helios-ui-font-size-tiny);
    font-weight: 650;
    letter-spacing: 0.02em;
  }
  .helios-icon-button__text:where(:empty) {
    display: none;
  }
`;
