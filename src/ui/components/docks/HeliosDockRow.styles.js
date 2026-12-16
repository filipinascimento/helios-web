import { css } from '../../core/styles.js';

export const dockRowStyles = css`
  /* A row above or below the graph. Its limit is a share of the height of the
     space it lies in: of the nearest size container (a workspace), else of the viewport. */
  .helios-dock-row {
    --helios-ui-dock-row-limit: min(var(--helios-ui-dock-row-height, 34cqb), calc(100cqb * var(--helios-ui-dock-row-fraction, 0.5)));
    position: relative;
    z-index: var(--helios-ui-z-dock);
    grid-area: 1 / 2;
    display: flex;
    box-sizing: border-box;
    justify-self: stretch;
    min-inline-size: 0;
    min-block-size: 0;
    max-block-size: var(--helios-ui-dock-row-limit);
    pointer-events: auto;
  }
  .helios-dock-row:where([data-side="bottom"]) {
    grid-area: 3 / 2;
  }
  /* Where a side dock has the corner, the row ends at the dock. */
  .helios-dock-row:where([data-inset-left]) {
    margin-inline-start: var(--helios-ui-left-dock-width, 0px);
  }
  .helios-dock-row:where([data-inset-right]) {
    margin-inline-end: var(--helios-ui-right-dock-width, 0px);
  }
  .helios-dock-row:where([data-empty], [hidden]) {
    display: none;
  }
  /* The row a dragged panel would go to: what its panels show steps back. */
  .helios-dock-row:where([data-receiving]) {
    --helios-ui-panel-dim: brightness(0.65);
  }
  /* The panels share the width equally, and the row scrolls sideways when they do not fit. */
  .helios-dock-row__track {
    display: grid;
    flex: 1 1 auto;
    grid-auto-columns: minmax(min(235px, 100%), 1fr);
    grid-auto-flow: column;
    align-items: stretch;
    min-inline-size: 0;
    min-block-size: 0;
    overflow: auto hidden;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }
  .helios-dock-row__track::-webkit-scrollbar {
    display: none;
  }
  /* Expanded panels of a row have one height: the chosen one, else the one the row had when its first panel came. */
  .helios-dock-row__panel {
    inline-size: auto;
    block-size: var(--helios-ui-dock-row-height, var(--helios-ui-dock-row-initial-height, auto));
    max-block-size: var(--helios-ui-dock-row-limit);
  }
  /* Keep the header against its edge even beside an expanded neighbour. */
  .helios-dock-row__panel:where([data-collapsed]) {
    block-size: auto;
    align-self: start;
  }
  .helios-dock-row__panel:where([data-dock="bottom"][data-collapsed]) {
    align-self: end;
  }
`;
