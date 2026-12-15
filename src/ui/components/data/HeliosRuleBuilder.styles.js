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
  /* The histogram stands behind the track of the interval: the same three columns as the interval. The box asks
     for its own width, as the interval in it does, and names the width it brings to a place sized by its content. */
  .helios-rule-builder__range {
    display: grid;
    grid-template-columns: minmax(34px, 4em) minmax(20px, 1fr) minmax(34px, 4em);
    gap: 5px;
    align-items: stretch;
    min-inline-size: 0;
    container: helios-rule-builder-range / inline-size;
    contain-intrinsic-inline-size: calc(8em + 30px);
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
  /* Where the interval puts its track on a row of its own (the same width as in its sheet), the histogram and the
     reading follow the track: the width of the control, and at the top no more than the height of the track (a
     histogram that is a backdrop fills the box it is given, which here is the track and the fields under it). */
  @container helios-rule-builder-range (max-width: calc(8em + 53.9px)) {
    .helios-rule-builder__backdrop {
      grid-column: 1 / -1;
      align-self: start;
      max-block-size: max(30px, var(--helios-ui-target-min));
    }
    /* Its middle on the middle of the track, whatever number of lines it takes. */
    .helios-rule-builder__reading {
      grid-column: 1 / -1;
      align-self: start;
      margin-block-start: calc(max(30px, var(--helios-ui-target-min)) / 2);
      transform: translateY(-50%);
    }
  }
  /* The categories: two to four lines (a check list's row and its gap) high, then the list scrolls. */
  .helios-rule-builder__categories {
    min-block-size: calc(2 * (max(24px, var(--helios-ui-target-min)) + 1px));
    max-block-size: calc(4 * (max(24px, var(--helios-ui-target-min)) + 1px));
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  /* stacked: every row is as wide as the builder (a rule card). The range is the histogram, then the track as
     wide as the builder, then the two fields (the interval's own stacked layout). */
  :where(.helios-rule-builder[stacked]) .helios-rule-builder__rows {
    gap: 4px;
  }
  :where(.helios-rule-builder[stacked]) .helios-rule-builder__range {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0;
  }
  :where(.helios-rule-builder[stacked] .helios-rule-builder__range) > .helios-rule-builder__backdrop {
    align-self: stretch;
    block-size: 56px;
    max-block-size: none;
    opacity: 0.85;
  }
  :where(.helios-rule-builder[stacked] .helios-rule-builder__range) > .helios-rule-builder__reading {
    align-self: center;
    margin: 0;
    transform: none;
  }
  /* More of the categories at once: up to nine lines. */
  :where(.helios-rule-builder[stacked]) .helios-rule-builder__categories {
    max-block-size: calc(9 * (max(24px, var(--helios-ui-target-min)) + 1px));
    border: var(--helios-ui-border-width) solid var(--helios-ui-border);
    border-radius: var(--helios-ui-radius-control);
    padding: 2px 6px;
  }
`;
