import { css } from '../../core/styles.js';

export const rowEndsStyles = css`
  /* Lies over its row, in the same cell of the frame, and takes no presses itself. */
  .helios-row-ends {
    position: relative;
    z-index: var(--helios-ui-z-dock);
    grid-area: 1 / 2;
    display: block;
    align-self: stretch;
    justify-self: stretch;
    min-block-size: 0;
    pointer-events: none;
  }
  .helios-row-ends:where([data-row="bottom"]) {
    grid-area: 3 / 2;
  }
  .helios-row-ends:where([data-inset-left]) {
    margin-inline-start: var(--helios-ui-left-dock-width, 0px);
  }
  .helios-row-ends:where([data-inset-right]) {
    margin-inline-end: var(--helios-ui-right-dock-width, 0px);
  }
  .helios-row-ends:where([data-empty], [hidden]) {
    display: none;
  }
  /* A grip at an end of the row: two thin lines, with a wash while it is pointed at, focused or dragged. */
  .helios-row-ends__grip {
    position: absolute;
    inset-block-start: 50%;
    display: grid;
    box-sizing: border-box;
    place-items: center;
    inline-size: 11px;
    block-size: min(46px, 90%);
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: var(--helios-ui-muted);
    cursor: ew-resize;
    pointer-events: auto;
    touch-action: none;
    transform: translateY(-50%);
    -webkit-tap-highlight-color: transparent;
  }
  .helios-row-ends__grip:where([hidden]) {
    display: none;
  }
  .helios-row-ends__grip:where([data-side="left"]) {
    inset-inline-start: 0;
  }
  .helios-row-ends__grip:where([data-side="right"]) {
    inset-inline-end: 0;
  }
  .helios-row-ends__grip:where(:hover, :focus-visible, [data-dragging]) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg);
  }
  .helios-row-ends__grip:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-row-ends__lines {
    display: block;
    box-sizing: border-box;
    inline-size: 5px;
    block-size: 22px;
    border-inline: 1px solid currentColor;
    pointer-events: none;
  }
  /* Forced colours. The grip is drawn without a box: it gets a boundary in a system colour, an outline, which
     changes no size. The outline stands 3 pixels inside the edge of the grip, where the two lines of the grip are:
     it joins them into one closed shape, and no line runs beside another or beside the border of a dock. The
     focus ring takes its place in focus, around the two lines. */
  @media (forced-colors: active) {
    .helios-row-ends__grip:where(:not(:focus-visible)) {
      outline: 1px solid ButtonBorder;
      outline-offset: -4px;
    }
    .helios-row-ends__lines {
      border-inline-color: ButtonBorder;
    }
  }
`;
