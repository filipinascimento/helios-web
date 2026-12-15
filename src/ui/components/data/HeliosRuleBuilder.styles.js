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
  .helios-rule-builder__range {
    display: grid;
    min-inline-size: 0;
    grid-template-columns: minmax(0, 1fr);
  }
  .helios-histogram-options:where(.helios-rule-builder__range > *) {
    justify-self: end;
  }
  .helios-rule-builder__interval,
  .helios-rule-builder__reading {
    grid-area: 2 / 1;
  }
  .helios-rule-builder__reading {
    place-self: center;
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
  }

  /* stacked: every row is as wide as the builder (a rule card). The range is the histogram, then the track as
     wide as the builder, then the two fields (the interval's own stacked layout). */
  :where(.helios-rule-builder[stacked]) .helios-rule-builder__rows {
    gap: 4px;
  }
  /* More of the categories at once: up to nine lines. */
  :where(.helios-rule-builder[stacked]) .helios-rule-builder__categories {
    max-block-size: calc(9 * (max(24px, var(--helios-ui-target-min)) + 1px));
    border: var(--helios-ui-border-width) solid var(--helios-ui-border);
    border-radius: var(--helios-ui-radius-control);
    padding: 2px 6px;
  }
`;
