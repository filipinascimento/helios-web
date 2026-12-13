import { css } from '../../core/styles.js';

export const ruleBuilderStyles = css`
  .helios-rule-builder {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
  }
  .helios-rule-builder__rows {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
  }
  .helios-rule-builder__row:where([hidden]) {
    display: none;
  }
  /* The histogram stands behind the track of the interval: the same three columns as the interval. */
  .helios-rule-builder__range {
    display: grid;
    grid-template-columns: minmax(34px, 4em) minmax(20px, 1fr) minmax(34px, 4em);
    gap: 5px;
    align-items: stretch;
    min-inline-size: 0;
  }
  .helios-rule-builder__backdrop {
    grid-column: 2;
    grid-row: 1;
    box-sizing: border-box;
    min-inline-size: 0;
    padding-inline: calc(clamp(15px, calc(var(--helios-ui-target-min) * 0.62), 22px) / 2);
    opacity: 0.38;
    pointer-events: none;
  }
  .helios-rule-builder__backdrop:where([hidden]) {
    display: none;
  }
  .helios-rule-builder__interval {
    grid-column: 1 / -1;
    grid-row: 1;
  }
  .helios-rule-builder__reading {
    grid-column: 2;
    grid-row: 1;
    align-self: center;
    justify-self: center;
    padding: 0 4px;
    border-radius: var(--helios-ui-radius-control);
    background: var(--helios-ui-bg-solid);
    color: var(--helios-ui-muted);
    pointer-events: none;
  }
  .helios-rule-builder__reading:where([hidden]) {
    display: none;
  }
  /* The categories: two to four lines (a check list's row and its gap) high, then the list scrolls. */
  .helios-rule-builder__categories {
    min-block-size: calc(2 * (max(24px, var(--helios-ui-target-min)) + 1px));
    max-block-size: calc(4 * (max(24px, var(--helios-ui-target-min)) + 1px));
    overflow-y: auto;
    overscroll-behavior: contain;
  }
`;
