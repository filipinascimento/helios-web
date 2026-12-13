import { css } from '../../core/styles.js';

export const buttonStyles = css`
  .helios-button {
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-block-size: max(25px, var(--helios-ui-target-min));
    padding: 3px 8px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-control-border);
    border-radius: var(--helios-ui-radius-control);
    background: var(--helios-ui-control-bg-hover);
    color: var(--helios-ui-fg);
    font: inherit;
    font-size: var(--helios-ui-font-size-small);
    line-height: 1.3;
    text-align: center;
    vertical-align: middle;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent;
    --helios-ui-icon-size: 15px;
  }
  .helios-button:where(:hover) {
    background: color-mix(in srgb, var(--helios-ui-control-bg-hover) 95%, var(--helios-ui-fg));
  }
  .helios-button:where([data-variant="primary"]) {
    border-color: var(--helios-ui-accent);
    background: var(--helios-ui-accent);
    color: var(--helios-ui-accent-contrast);
  }
  .helios-button:where([data-variant="primary"]:hover) {
    border-color: var(--helios-ui-accent-hover);
    background: var(--helios-ui-accent-hover);
  }
  .helios-button:where([data-variant="quiet"]) {
    border-color: transparent;
    background: transparent;
    color: var(--helios-ui-muted);
  }
  .helios-button:where([data-variant="quiet"]:hover) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg);
  }
  .helios-button:where([data-variant="danger"]) {
    border-color: var(--helios-ui-danger);
    background: transparent;
    color: var(--helios-ui-danger);
  }
  .helios-button:where([data-variant="danger"]:hover) {
    background: color-mix(in srgb, var(--helios-ui-danger) 12%, transparent);
  }
  /* A line of a list: the text at the start, the caption at the end, a rule below. */
  .helios-button:where([data-variant="row"]) {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    inline-size: 100%;
    min-block-size: max(36px, var(--helios-ui-target-min));
    padding: 8px 3px;
    border-color: transparent;
    border-block-end-color: var(--helios-ui-border);
    border-radius: 0;
    background: transparent;
    font-size: var(--helios-ui-font-size);
    font-weight: var(--helios-ui-font-weight-label);
    text-align: start;
  }
  .helios-button:where([data-variant="row"]:hover) {
    background: var(--helios-ui-hover);
  }
  .helios-button__caption {
    min-inline-size: 0;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    font-weight: var(--helios-ui-font-weight);
    text-align: end;
  }
  .helios-button:where(:active, [aria-pressed="true"], [aria-expanded="true"]) {
    border-color: var(--helios-ui-selected-border);
    background: var(--helios-ui-selected-bg);
    color: var(--helios-ui-selected-fg);
  }
  .helios-button:where([aria-disabled="true"]) {
    opacity: var(--helios-ui-disabled-opacity);
    cursor: default;
  }
  .helios-button:where([aria-busy="true"]) {
    cursor: progress;
  }
  .helios-button:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: var(--helios-ui-focus-offset);
  }
  .helios-button__label:where(:empty) {
    display: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    .helios-button {
      transition: background-color var(--helios-ui-motion-fast) ease, border-color var(--helios-ui-motion-fast) ease, color var(--helios-ui-motion-fast) ease;
    }
  }
  @media (forced-colors: active) {
    .helios-button { border-color: ButtonText; }
    .helios-button:where([aria-pressed="true"], [aria-expanded="true"]) { background: Highlight; color: HighlightText; }
  }
`;
