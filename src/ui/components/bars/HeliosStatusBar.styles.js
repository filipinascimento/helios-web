import { css } from '../../core/styles.js';

export const statusBarStyles = css`
  .helios-status-bar {
    --helios-bar-gap: 12px;
    color: var(--helios-ui-fg);
    font-size: var(--helios-ui-font-size);
    line-height: 1.45;
  }
  .helios-status-bar:where([data-orientation="vertical"]) {
    --helios-bar-gap: 8px;
  }
  /* The facts are one live region; the save button stands beside it. What stands around the bar (the
     navigation rail) sets the custom properties: the space around the facts and a line above them, and the
     measures of the save button. */
  .helios-status-bar__facts {
    display: flex;
    flex: 1 1 auto;
    align-items: baseline;
    gap: 4px 12px;
    min-inline-size: 0;
    margin: var(--helios-status-facts-margin, 0);
    padding: var(--helios-status-facts-padding, 0);
    border-block-start: var(--helios-status-facts-rule, 0 none);
  }
  .helios-status-bar__facts:where([data-orientation="vertical"] *) {
    flex-direction: column;
    align-items: stretch;
    gap: 0;
  }
  .helios-status-bar__facts:where([data-empty]) {
    display: none;
  }
  /* A compact bar does not draw the facts: they are in the page for a screen reader alone (the class of the
     base sheet). Nothing the place around the bar sets for drawn facts reaches them, so they take no room. */
  .helios-status-bar__facts:where(.helios-visually-hidden) {
    flex: none;
    margin: -1px;
    padding: 0;
    border: 0;
  }
  .helios-status-bar__item {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-inline-size: 0;
    font-variant-numeric: tabular-nums;
  }
  .helios-status-bar__item:where([hidden]) {
    display: none;
  }
  .helios-status-bar__item:where([data-orientation="vertical"] *) {
    flex-direction: column;
    align-items: stretch;
    gap: 3px;
  }
  .helios-status-bar__item:where([data-item-id="selection"], [data-item-id="layout"]) {
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
  }
  .helios-status-bar__heading {
    color: var(--helios-ui-muted);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .helios-status-bar__value {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-status-bar__save {
    appearance: none;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: var(--helios-status-save-justify, center);
    gap: var(--helios-status-save-gap, 6px);
    box-sizing: border-box;
    min-inline-size: var(--helios-status-save-min-inline-size, 0);
    min-block-size: var(--helios-status-save-min-block-size, var(--helios-ui-target-min));
    margin: 0;
    padding: var(--helios-status-save-padding, 4px 10px);
    border: solid var(--helios-ui-border);
    border-width: var(--helios-status-save-border-width, var(--helios-ui-border-width));
    border-radius: var(--helios-status-save-radius, 6px);
    background: transparent;
    color: var(--helios-ui-fg);
    font: inherit;
    cursor: pointer;
    --helios-ui-icon-size: 17px;
  }
  .helios-status-bar__save:where([hidden]) {
    display: none;
  }
  .helios-status-bar__save:where(:hover) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg-strong);
  }
  .helios-status-bar__save:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-status-bar__save:where([aria-busy="true"]) {
    cursor: progress;
  }
  /* A narrow place, as the collapsed rail: the word under the icon. */
  .helios-status-bar__save:where([data-face="stacked"]) {
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    padding: var(--helios-status-save-padding, 4px 1px);
    font-size: 10px;
    line-height: 1.1;
  }
  .helios-status-bar__save-icon {
    display: inline-flex;
    flex: none;
  }
  .helios-status-bar__save-icon:where([data-state="saved"] *) {
    color: var(--helios-ui-status-success);
  }
  .helios-status-bar__save-icon:where([data-state="dirty"] *) {
    color: var(--helios-ui-status-running);
  }
  .helios-status-bar__save-icon:where([data-state="error"] *) {
    color: var(--helios-ui-status-error);
  }
`;
