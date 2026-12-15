import { css } from '../core/styles.js';

export const analyzeViewStyles = css`
  .helios-analyze-view__method {
    margin: 0;
    padding-block: 2px;
    border-block-end: 1px solid var(--helios-ui-border);
  }
  .helios-disclosure__line:where(.helios-analyze-view__method > *) {
    min-block-size: max(32px, var(--helios-ui-target-min));
    padding-inline: 6px 2px;
    color: var(--helios-ui-fg);
    font-size: var(--helios-ui-font-size);
  }
  .helios-disclosure__line:where(.helios-analyze-view__method > *:has(> [aria-expanded="true"])) {
    background: color-mix(in srgb, var(--helios-ui-selected-bg) 65%, transparent);
    color: var(--helios-ui-fg-strong);
  }
  .helios-analyze-view__quick {
    margin-inline-start: auto;
  }
  .helios-analyze-view__quick:where([data-state="current"]) {
    color: var(--helios-ui-status-success);
  }
  .helios-analyze-view__quick:where([data-state="stale"]) {
    color: var(--helios-ui-status-running);
  }
  .helios-analyze-view__quick:where([data-state="running"]) {
    color: var(--helios-ui-danger);
  }
  .helios-setting-group:where(.helios-analyze-view__controls > *) {
    padding-block: 2px;
    border: 0;
  }
  .helios-analyze-view__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-block: 4px 2px;
  }
  .helios-analyze-view__feedback {
    display: block;
    min-block-size: 1.3em;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .helios-analyze-view__feedback:where(:empty) {
    display: none;
  }
  .helios-analyze-view__progress {
    display: block;
    inline-size: 100%;
    block-size: 6px;
    accent-color: var(--helios-ui-accent);
  }
  .helios-analyze-view__progress:where([hidden]) {
    display: none;
  }
  .helios-analyze-view__result {
    display: grid;
    gap: 6px;
    min-inline-size: 0;
  }
  .helios-analyze-view__result:where(:empty) {
    display: none;
  }
  .helios-analyze-view__result-title {
    margin: 0;
    color: var(--helios-ui-fg);
    font-size: var(--helios-ui-font-size);
    font-weight: var(--helios-ui-font-weight-label);
  }
  .helios-analyze-view__note {
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    overflow-wrap: anywhere;
  }
  .helios-analyze-view__recent {
    display: flex;
    flex-direction: column;
  }
  /* A result that is not shown, or a method that runs: one line of a list, the name at the start and the state at the end. */
  .helios-analyze-view__recent-item {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    inline-size: 100%;
    min-block-size: max(32px, var(--helios-ui-target-min));
    padding: 6px 3px;
    border: var(--helios-ui-border-width) solid transparent;
    border-block-end-color: var(--helios-ui-border);
    border-radius: 0;
    background: transparent;
    color: var(--helios-ui-fg);
    font: inherit;
    font-size: var(--helios-ui-font-size-small);
    text-align: start;
    cursor: pointer;
  }
  .helios-analyze-view__recent-item:where(:hover) {
    background: var(--helios-ui-hover);
  }
  .helios-analyze-view__recent-item:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: var(--helios-ui-focus-offset);
  }
  .helios-analyze-view__recent-label {
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  .helios-analyze-view__recent-status {
    flex: none;
    color: var(--helios-ui-muted);
    font-variant-numeric: tabular-nums;
  }
`;
