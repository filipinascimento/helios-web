import { css } from '../../core/styles.js';

export const dockResizerStyles = css`
  /* A strip along the edge of a dock towards the graph, on the dock's side of the edge. */
  .helios-dock-resizer {
    position: absolute;
    z-index: 1;
    display: grid;
    box-sizing: border-box;
    place-items: center;
    color: var(--helios-ui-border-strong);
    pointer-events: auto;
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    outline: none;
  }
  .helios-dock-resizer:where([hidden]) {
    display: none;
  }
  .helios-dock-resizer:where([aria-orientation="vertical"]) {
    inline-size: 8px;
    cursor: ew-resize;
  }
  .helios-dock-resizer:where([aria-orientation="horizontal"]) {
    block-size: 8px;
    cursor: ns-resize;
  }
  .helios-dock-resizer:where([data-side="left"]) {
    transform: translateX(-100%);
  }
  .helios-dock-resizer:where([data-side="top"]) {
    transform: translateY(-100%);
  }
  .helios-dock-resizer:where(:hover, :focus-visible, :active, [data-dragging]) {
    color: var(--helios-ui-active);
  }
  .helios-dock-resizer:where(:focus-visible) {
    outline: 1px solid var(--helios-ui-active);
    outline-offset: -1px;
  }
  .helios-dock-resizer__line {
    border-radius: 2px;
    background: currentColor;
    pointer-events: none;
  }
  .helios-dock-resizer__line:where([data-orientation="vertical"]) {
    inline-size: 2px;
    block-size: min(32px, 65%);
  }
  .helios-dock-resizer__line:where([data-orientation="horizontal"]) {
    inline-size: min(32px, 65%);
    block-size: 2px;
  }
`;
