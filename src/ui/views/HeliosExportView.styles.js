import { css } from '../core/styles.js';

export const exportViewStyles = css`
  /* The preview: the figure as it will be, at most 150 pixels high, never wider than its column. */
  .helios-export-view__preview {
    display: block;
    max-inline-size: 100%;
    max-block-size: 150px;
    margin: 6px auto;
    object-fit: contain;
  }
  .helios-export-view__preview:where(:not([src])) {
    display: none;
  }
  .helios-export-view__output {
    font-variant-numeric: tabular-nums;
  }
  .helios-export-view__format {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
  }
  .helios-export-view__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-block: 4px 2px;
  }
  /* The status keeps its line, so that the rows below do not jump when a message comes and goes. */
  .helios-export-view__status {
    display: block;
    min-block-size: 1.3em;
    margin: 0;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    overflow-wrap: anywhere;
  }
  /* "SVG content": the select and the warning mark beside it. */
  .helios-setting-row__control:where(.helios-export-view__svg-row > *) {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .helios-select:where(.helios-export-view__svg-row *) {
    flex: 1 1 auto;
    min-inline-size: 0;
  }
  .helios-export-view__warning {
    display: inline-grid;
    flex: 0 0 auto;
    place-items: center;
    inline-size: 18px;
    block-size: 18px;
    border-radius: 50%;
    background: var(--helios-ui-export-warning, var(--helios-ui-danger));
    color: var(--helios-ui-bg-solid);
    font-size: var(--helios-ui-font-size-small);
    font-weight: 700;
    line-height: 1;
    cursor: help;
  }
  .helios-export-view__warning:where([hidden]) {
    display: none;
  }
  .helios-export-view__folds {
    display: grid;
    gap: var(--helios-ui-gap-row, 6px);
    min-inline-size: 0;
  }
  /* The Workspace tab: the document's name, as a title, and what its file holds. */
  .helios-export-view__title {
    margin: 4px 0 2px;
    color: var(--helios-ui-fg-strong);
    font-size: 1.15em;
    font-weight: 620;
    overflow-wrap: anywhere;
  }
  .helios-export-view__text {
    margin: 0 0 4px;
    color: var(--helios-ui-muted);
    overflow-wrap: anywhere;
  }
  /* The crop of the figure, drawn over the graph while "Show crop on graph" is on. */
  .helios-export-view__frame {
    position: absolute;
    box-sizing: border-box;
    border: 2px solid var(--helios-ui-export-frame, var(--helios-ui-danger));
    pointer-events: none;
  }
  .helios-export-view__frame:where([hidden]) {
    display: none;
  }
`;
