import { css } from '../../core/styles.js';

export const dockStyles = css`
  /* A column at one side of the canvas area. It shares the cell of the canvas
     area with the graph, is as tall as its panels, and at most as tall as the cell. */
  .helios-dock {
    position: relative;
    z-index: var(--helios-ui-z-dock);
    grid-row: 2 / 3;
    grid-column: 2;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    align-self: start;
    justify-self: start;
    inline-size: min(var(--helios-ui-dock-width, 322px), 42%);
    min-inline-size: 0;
    min-block-size: 0;
    max-block-size: 100%;
    pointer-events: auto;
  }
  .helios-dock:where([data-side="right"]) {
    justify-self: end;
  }
  /* In a workspace that is not wide, a dock leaves more of the graph. */
  .helios-dock:where([data-narrow]) {
    inline-size: min(var(--helios-ui-dock-width, 322px), 42%, 29cqi);
  }
  /* A dock that was given a corner runs over the height of the row there. */
  .helios-dock:where([data-corner-top]) {
    grid-row-start: 1;
  }
  .helios-dock:where([data-corner-bottom]) {
    grid-row-end: 4;
  }
  .helios-dock:where([data-empty], [hidden]) {
    display: none;
  }
  /* The dock a dragged panel would go to: what its panels show steps back. */
  .helios-dock:where([data-receiving]) {
    --helios-ui-panel-dim: brightness(0.65);
  }
  /* The column scrolls as one: no panel in it scrolls on its own. The hints and the wheel do the work of the scrollbar. */
  .helios-dock:where([data-scrolled]) {
    block-size: 100%;
  }
  .helios-dock__column {
    display: flex;
    position: relative;
    flex: 1 1 auto;
    overflow-anchor: none;
    flex-direction: column;
    min-inline-size: 0;
    min-block-size: 0;
    overflow: hidden auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }
  /* The lower edge of the visible area before content shrinks. This
     overlaps the panels and never contributes to their natural size. */
  :where(.helios-dock[data-scrolled]) > .helios-dock__column::after {
    content: '';
    position: absolute;
    inset-block-start: 100%;
    block-size: var(--h-dock-scrolled);
    inline-size: 1px;
    pointer-events: none;
  }
  .helios-dock__column::-webkit-scrollbar {
    display: none;
  }
  /* Each panel takes the height it needs. */
  .helios-dock__panel {
    flex: none;
    inline-size: auto;
  }
`;
