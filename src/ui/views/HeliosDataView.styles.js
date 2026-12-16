import { css } from '../core/styles.js';

export const dataViewStyles = css`
  /* The summary: the type, then the two counts, on one line. */
  .helios-stat-list__list:where(.helios-data-view__summary *) {
    align-items: flex-start;
    gap: 4px clamp(12px, 3vw, 26px);
    margin: 2px 0;
  }
  .helios-stat-list__item:where(.helios-data-view__summary *) {
    gap: 3px;
  }
  /* Every value stands in a box of the height of a count, so that the type and the counts share a baseline. */
  .helios-stat-list__value:where(.helios-data-view__summary *) {
    display: flex;
    align-items: center;
    min-block-size: 24px;
    font-size: 1.15em;
    font-weight: 620;
    line-height: 1.2;
  }
  .helios-stat-list__value:where([data-touch] .helios-data-view__summary *) {
    min-block-size: max(36px, var(--helios-ui-touch-target, 36px));
  }
  .helios-stat-list__action:where(.helios-data-view__summary *) {
    min-inline-size: 44px;
    min-block-size: 24px;
    border: 0;
  }
  .helios-stat-list__action:where([data-touch] .helios-data-view__summary *) {
    min-block-size: max(36px, var(--helios-ui-touch-target, 36px));
  }
  .helios-data-view__value {
    font-variant-numeric: tabular-nums;
  }
  /* The summary group: the counts, then the switch "Editable network" at the end of their line. When the line is too
     narrow for both, the switch goes to the next one and stays at its right end. */
  .helios-setting-group__body:where(.helios-data-view__summary-group > *) {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    column-gap: clamp(12px, 3vw, 26px);
    row-gap: 2px;
    min-inline-size: 0;
  }
  .helios-data-view__summary {
    flex: 0 1 auto;
    min-inline-size: 0;
  }
  .helios-data-view__editing {
    flex: 0 0 auto;
    margin-inline-start: auto;
    /* As high as a count, so that the switch shares the counts' middle. */
    margin-block-end: 2px;
    max-inline-size: 100%;
  }
  .helios-setting-row__label:where(.helios-data-view__editing > *) {
    flex: 0 1 auto;
    text-align: end;
  }

  /* The metrics: one line each, the name at the start, the value at the end, and a column for the button that
     recalculates a metric that is out of date. A note (out of date, calculating) takes a line of its own. */
  .helios-data-view__metrics {
    display: grid;
    min-inline-size: 0;
  }
  .helios-data-view__metric {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--helios-data-view-action, 24px);
    grid-template-areas: "main action" "note action";
    align-items: center;
    column-gap: 8px;
    min-block-size: var(--helios-ui-row-height);
    padding-block: 2px;
    padding-inline-start: 3px;
    border-block-end: 1px solid var(--helios-ui-border);
    font-size: var(--helios-ui-font-size);
    --helios-ui-icon-button-size: 24px;
    --helios-ui-icon-button-icon: 15px;
  }
  .helios-data-view__metric:where(:last-child) {
    border-block-end: 0;
  }
  .helios-data-view__metric:where([data-touch] *) {
    --helios-data-view-action: max(24px, var(--helios-ui-target-min));
    --helios-ui-icon-button-size: max(24px, var(--helios-ui-target-min));
  }
  /* The name and the value share a line while they fit; else the value goes under the name, at the end. */
  .helios-data-view__metric-main {
    grid-area: main;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: 10px;
    min-inline-size: 0;
  }
  .helios-data-view__metric-name {
    flex: 0 1 auto;
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    column-gap: 6px;
    min-inline-size: 0;
  }
  .helios-data-view__metric-label {
    min-inline-size: 0;
    color: var(--helios-ui-label);
    font-weight: var(--helios-ui-font-weight-label);
    overflow-wrap: break-word;
  }
  /* The output attribute: a quiet button that shows it in the Attributes tab. */
  .helios-data-view__metric-attribute {
    min-inline-size: 0;
    margin: 0;
    padding: 0 2px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: var(--helios-ui-muted);
    font: inherit;
    font-size: var(--helios-ui-font-size-small);
    text-align: start;
    text-decoration: underline dotted;
    text-underline-offset: 2px;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .helios-data-view__metric-attribute:where(:hover) {
    color: var(--helios-ui-fg);
  }
  .helios-data-view__metric-attribute:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: var(--helios-ui-focus-offset);
  }
  .helios-data-view__metric-attribute:where([aria-disabled="true"]) {
    opacity: var(--helios-ui-disabled-opacity);
    text-decoration: line-through;
    cursor: default;
  }
  .helios-data-view__metric-attribute:where([hidden]) {
    display: none;
  }
  .helios-data-view__metric-value {
    flex: 0 1 auto;
    margin-inline-start: auto;
    min-inline-size: 0;
    color: var(--helios-ui-fg-strong);
    font-variant-numeric: tabular-nums;
    text-align: end;
    overflow-wrap: anywhere;
  }
  /* A value that is out of date stays readable, and the note says why in words. */
  .helios-data-view__metric-value:where([data-state="network"] *, [data-state="attribute"] *, [data-state="running"] *) {
    color: var(--helios-ui-muted);
  }
  .helios-data-view__metric-note {
    grid-area: note;
    min-inline-size: 0;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .helios-data-view__metric-note:where([hidden]) {
    display: none;
  }
  .helios-data-view__metric-action {
    grid-area: action;
    justify-self: end;
  }
  .helios-data-view__metric-action:where([hidden]) {
    display: none;
  }
  .helios-data-view__open-analyze {
    display: flex;
    margin-inline-start: auto;
    inline-size: fit-content;
    max-inline-size: 100%;
    margin-block-start: 4px;
  }
  .helios-data-view__open-analyze:where([hidden]) {
    display: none;
  }
  /* A compact toolbar above the full-width attribute list, including in row docks. */
  .helios-data-view__field-tools {
    display: grid;
    grid-template-columns: minmax(0, 16em) auto;
    justify-content: start;
    align-items: center;
    gap: 5px;
    margin-block-end: 6px;
    --helios-ui-label-col: auto;
    --helios-ui-label-gap: 8px;
  }
  .helios-setting-group:where(.helios-data-view__field-tools > *) {
    padding: 0;
  }
  .helios-setting-group__body:where(.helios-data-view__field-tools > * > *) {
    display: flex;
    container-type: normal;
  }
  /* Leave room for the fixed controls, headings and at least one row.
     Keep the same floor across tabs so switching tabs cannot move the dock. */
  .helios-dock-row:where(:has([panel-id="data"]:not([data-collapsed]))) {
    --h-data-row-min: min(222px, calc(100cqb * var(--helios-ui-dock-row-fraction, 0.5)));
    min-block-size: var(--h-data-row-min);
  }
  .helios-dock-row:where(:has([panel-id="data"]:not([data-collapsed]) > [data-tab-layout="inline"])) {
    --h-data-row-min: min(186px, calc(100cqb * var(--helios-ui-dock-row-fraction, 0.5)));
  }
  .helios-dock-row__panel:where(.helios-dock-row:has([panel-id="data"]:not([data-collapsed])) :not([data-collapsed])) {
    min-block-size: var(--h-data-row-min);
  }
  .helios-window:where([data-sized]:has([panel-id="data"]:not([data-collapsed]))) {
    min-block-size: min(222px, 100%);
  }
  /* Each table gets the space between its tools and footer. Keep the
     panel viewport out of the scroll chain, including on short row docks. */
  .helios-scroll-area__viewport:where(:has(> .helios-panel__body > :is(.helios-data-view__table, .helios-data-view__fields))) {
    overflow: clip;
    scrollbar-gutter: auto;
  }
  .helios-panel__body:where(:has(> :is(.helios-data-view__table, .helios-data-view__fields))),
  .helios-data-view__fields,
  .helios-setting-group__body:where(.helios-data-view__fields > *) {
    block-size: 100%;
    min-block-size: 0;
  }
  /* Reserve room for rows before the first virtual table measurement.
     A row dock remembers the initial panel height across tab switches. */
  .helios-data-table__viewport:where([data-dock="top"] .helios-data-view__table > *, [data-dock="bottom"] .helios-data-view__table > *) {
    block-size: 23dvh;
  }
  .helios-setting-group__body:where(.helios-data-view__fields > *) {
    display: flex;
    flex-direction: column;
  }
  .helios-attribute-list:where(.helios-data-view__fields *) {
    flex: 1 1 auto;
    min-block-size: 0;
    overflow: auto;
    overscroll-behavior: contain;
    scroll-padding-block-start: var(--helios-ui-table-head-height, 31px);
  }
  .helios-attribute-list:where(:is([data-dock="left"], [data-dock="right"]) .helios-data-view__fields *) {
    max-block-size: min(50dvh, 430px);
  }
  .helios-attribute-list__heading:where(.helios-data-view__fields *) {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
  }
`;
