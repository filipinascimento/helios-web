import { css } from '../../core/styles.js';

/**
 * The mapping board: two lists joined by cables. The scroll tracks of both
 * lists are in the gutter between them: the visuals list is laid out right
 * to left, and both lists reach into the gutter by the lane, so that a scroll
 * thumb never covers a connector, even one that takes no space.
 *
 * A board narrower than 200 pixels stacks the two lists, the attributes
 * above the visuals, each as wide as the board (the last rules of the sheet).
 */
export const mappingBoardStyles = css`
  .helios-mapping-board {
    --helios-mapping-board-cable: var(--helios-ui-cable-color);
    position: relative;
    display: block;
    min-inline-size: 0;
    color: var(--helios-ui-fg);
    font-size: var(--helios-ui-font-size);
    line-height: var(--helios-ui-line-height);
  }
  .helios-mapping-board__tools {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-block-end: 6px;
  }
  .helios-mapping-board__search {
    flex: 1 1 0;
    min-inline-size: 0;
  }
  .helios-mapping-board__split:where([hidden]),
  .helios-mapping-board__visibility:where([hidden]) {
    display: none;
  }
  /* The board reads from the attributes to the visuals, in either direction of the text. */
  .helios-mapping-board__grid {
    --helios-mapping-board-lane: clamp(10px, calc(7.5cqi - 11px), 31px);
    position: relative;
    display: grid;
    /* In the narrowest docks, reserve room for "Decoration" beside a touch port. */
    grid-template-columns: minmax(0, 1fr) minmax(min(49%, 111px), 1fr);
    column-gap: clamp(32px, 15%, 84px);
    container: helios-mapping-board / inline-size;
    direction: ltr;
  }
  .helios-mapping-board__column {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
  }
  .helios-mapping-board__head {
    margin: 0 0 4px;
    padding-inline: 3px;
    color: var(--helios-ui-label);
    font-size: var(--helios-ui-font-size);
    font-weight: var(--helios-ui-font-weight-group, 600);
    line-height: var(--helios-ui-line-height);
  }
  .helios-mapping-board__list {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 4px;
    block-size: var(--helios-mapping-board-height, auto);
    /* Seven visual rows, including gaps and the two half-gaps at the ends. */
    --helios-board-row: max(24px, var(--helios-ui-target-min));
    max-block-size: var(--helios-mapping-board-height, calc(7 * (var(--helios-board-row) + 4px)));
    overflow-x: hidden;
    overflow-y: auto;
    padding-block: 2px;
    scrollbar-gutter: stable;
    scrollbar-width: thin;
    scrollbar-color: var(--helios-ui-border-strong) transparent;
  }
  .helios-mapping-board__sources {
    margin-right: calc(-1 * var(--helios-mapping-board-lane));
    padding-left: 3px;
    padding-right: calc(var(--helios-mapping-board-lane) + 9px);
  }
  .helios-mapping-board__channels {
    direction: rtl;
    margin-left: calc(-1 * var(--helios-mapping-board-lane));
    padding-left: calc(var(--helios-mapping-board-lane) + 9px);
    padding-right: 3px;
  }
  .helios-mapping-board__channels:where(:not(:has(> :nth-child(8)))) {
    max-block-size: var(--helios-mapping-board-height, none);
  }
  .helios-mapping-board__empty {
    direction: ltr;
    padding: 2px 4px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
  }
  .helios-mapping-board__empty:where([hidden]) {
    display: none;
  }

  /* A row: a body button and a port button. A connector is plain until a connection gives it the colour of its line. */
  .helios-mapping-board__socket {
    --helios-mapping-socket: var(--helios-ui-socket);
    position: relative;
    box-sizing: border-box;
    display: flex;
    align-items: stretch;
    min-inline-size: 0;
    min-block-size: var(--helios-board-row);
    direction: ltr;
    border: var(--helios-ui-border-width) solid var(--helios-ui-control-border);
    border-radius: var(--helios-ui-radius-control);
    background: var(--helios-ui-control-bg);
    color: var(--helios-ui-control-fg);
    user-select: none;
    -webkit-user-select: none;
  }
  .helios-mapping-board__socket:where([hidden]) {
    display: none;
  }
  .helios-mapping-board__socket:where([data-internal]) {
    color: var(--helios-ui-muted);
    background: color-mix(in srgb, var(--helios-ui-control-bg) 55%, transparent);
    border-color: var(--helios-ui-border);
  }
  .helios-mapping-board__socket:where([data-current]) {
    border-color: var(--helios-ui-selected-border);
    background: var(--helios-ui-selected-bg);
    color: var(--helios-ui-selected-fg);
  }
  .helios-mapping-board__socket:where([data-state="available"]) {
    border-color: color-mix(in srgb, var(--helios-mapping-socket) 62%, var(--helios-ui-border));
  }
  .helios-mapping-board__socket:where([data-state="incompatible"]) {
    opacity: 0.38;
  }
  .helios-mapping-board__socket:where([data-target]) {
    outline: 2px solid var(--helios-ui-accent);
    outline-offset: -2px;
  }
  .helios-mapping-board__body {
    appearance: none;
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 5px;
    min-inline-size: 0;
    margin: 0;
    padding: 0 0 0 4px;
    border: 0;
    border-radius: inherit;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .helios-mapping-board__body:where(:hover) {
    background: var(--helios-ui-control-bg-hover);
  }
  .helios-mapping-board__type {
    flex: 0 0 14px;
    inline-size: 14px;
    block-size: 14px;
    color: var(--helios-ui-muted);
  }
  .helios-mapping-board__name {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-mapping-board__port {
    appearance: none;
    display: grid;
    flex: 0 0 max(18px, var(--helios-ui-target-min));
    place-items: center;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: inherit;
    background: none;
    color: inherit;
    cursor: grab;
    touch-action: none;
  }
  .helios-mapping-board__port:where(:disabled) {
    cursor: default;
  }
  .helios-mapping-board__body:where(:focus-visible),
  .helios-mapping-board__port:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -2px;
  }
  .helios-mapping-board__connector {
    position: relative;
    z-index: 2;
    box-sizing: border-box;
    display: block;
    inline-size: 9px;
    block-size: 9px;
    border: 2px solid var(--helios-mapping-socket);
    border-radius: 50%;
    background: var(--helios-ui-bg-solid);
  }
  .helios-mapping-board__connector:where([data-mapped] *) {
    background: var(--helios-mapping-socket);
  }
  .helios-mapping-board__connector:where([data-mixed] *) {
    border-color: transparent;
    background: var(--helios-mapping-socket-mix) border-box;
  }
  .helios-mapping-board__connector:where([data-state="available"] *) {
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--helios-mapping-socket) 22%, transparent);
  }
  .helios-mapping-board__connector:where([aria-pressed="true"] *) {
    box-shadow: 0 0 0 2px var(--helios-ui-accent);
  }

  /* The cables lie over the lists, so that a cable can be taken anywhere along its length. */
  .helios-mapping-board__wires {
    position: absolute;
    inset: 0;
    z-index: 1;
    inline-size: 100%;
    block-size: 100%;
    overflow: hidden;
    pointer-events: none;
  }
  .helios-mapping-board__cable-underlay,
  .helios-mapping-board__cable-strand,
  .helios-mapping-board__cable-continuation,
  .helios-mapping-board__cable-hit {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .helios-mapping-board__cable-underlay {
    stroke: var(--helios-ui-chrome);
    stroke-width: 5.5px;
  }
  .helios-mapping-board__cable-strand {
    stroke: var(--helios-ui-cable-color);
    stroke-width: 2.5px;
  }
  .helios-mapping-board__cable-continuation {
    stroke: var(--helios-ui-cable-color);
    stroke-width: 1.8px;
  }
  .helios-mapping-board__cable-hit {
    stroke: transparent;
    stroke-width: 10px;
    pointer-events: stroke;
    cursor: grab;
    touch-action: none;
  }
  .helios-mapping-board__cable-plug {
    fill: var(--helios-ui-chrome);
    stroke: var(--helios-ui-cable-color);
    stroke-width: 2px;
    pointer-events: all;
    touch-action: none;
  }
  /* While a cable is pulled, the cables take no pointer, and a loose cable never does. */
  .helios-mapping-board__cable-hit:where([data-patching] *, [data-loose="true"] *),
  .helios-mapping-board__cable-plug:where([data-patching] *) {
    pointer-events: none;
  }

  .helios-mapping-board__grip {
    display: grid;
    place-items: center;
    block-size: max(11px, calc(var(--helios-ui-target-min) / 2));
    border-radius: var(--helios-ui-radius-control);
    cursor: row-resize;
    touch-action: none;
  }
  .helios-mapping-board__grip:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -1px;
  }
  .helios-mapping-board__grip-bar {
    inline-size: 23px;
    block-size: 3px;
    border-radius: 4px;
    background: var(--helios-ui-border-strong);
  }
  .helios-mapping-board__grip-bar:where(.helios-mapping-board__grip:hover *, .helios-mapping-board__grip:focus-visible *) {
    background: var(--helios-ui-accent);
  }

  /* Make room for names before stacking. Keep both port targets and the cable lane. */
  @container helios-mapping-board (min-width: 200px) and (max-width: 359.9px) {
    .helios-mapping-board__sources { padding-right: calc(var(--helios-mapping-board-lane) + 3px); }
    .helios-mapping-board__channels { padding-left: calc(var(--helios-mapping-board-lane) + 3px); }
    :where([data-channel], [data-attribute^="@node."]) .helios-mapping-board__name {
      white-space: normal;
      line-height: 1.2;
    }
    .helios-mapping-board__body {
      gap: 3px;
      padding-left: 2px;
      font-size: var(--helios-ui-font-size-small);
    }
  }
  @container helios-mapping-board (min-width: 200px) and (max-width: 269.9px) {
    .helios-mapping-board__type { display: none; }
    .helios-mapping-board__head { font-size: var(--helios-ui-font-size-small); }
  }
  /* Below the smallest regular dock, both ports face the lane at the right. */
  @container helios-mapping-board (max-width: 199.9px) {
    .helios-mapping-board__column {
      grid-column: 1 / -1;
    }
    .helios-mapping-board__column:where(:last-child) {
      margin-block-start: 6px;
    }
    .helios-mapping-board__sources,
    .helios-mapping-board__channels {
      direction: ltr;
      margin-inline: 0;
      padding-left: 3px;
      padding-right: 40px;
    }
    .helios-mapping-board__socket:where([data-channel]) {
      flex-direction: row-reverse;
    }
    /* A cable passes the ports of the rows between its two ends. The connector stands at the lane's side of its
       port, so that a cable leaves the row at once, and the ports lie above the cables, so that a press on a port
       is always the port's. */
    .helios-mapping-board__port {
      position: relative;
      z-index: 2;
      justify-items: end;
      padding-inline-end: 4px;
    }
  }
`;
