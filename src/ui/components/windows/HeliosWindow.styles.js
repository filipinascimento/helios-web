import { css } from '../../core/styles.js';

export const windowStyles = css`
  /* The frame. Its place and size are written by the window; the layer it lies in is its containing block. */
  .helios-window {
    position: absolute;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    min-inline-size: 0;
    max-inline-size: 100%;
    border: var(--helios-ui-border-width) solid var(--helios-ui-window-border, var(--helios-ui-border-strong));
    border-radius: var(--helios-ui-radius);
    box-shadow: var(--helios-ui-shadow);
    overflow: hidden;
    pointer-events: auto;
  }
  .helios-window:where([hidden]) {
    display: none;
  }
  .helios-window:where([data-moving]) {
    box-shadow: var(--helios-ui-shadow-drag);
  }
  /* The title bar of a window whose content is not a panel. */
  .helios-window__header {
    display: flex;
    flex: none;
    align-items: center;
    gap: 5px;
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: var(--helios-ui-panel-header-height, 36px);
    padding: 3px 5px 3px 9px;
    background: var(--helios-ui-header-bg);
    color: var(--helios-ui-fg);
  }
  .helios-window__header:where([hidden]) {
    display: none;
  }
  .helios-window__header:where([data-movable]) {
    cursor: grab;
    touch-action: none;
  }
  .helios-window__icon {
    flex: none;
    inline-size: 16px;
    block-size: 16px;
    color: var(--helios-ui-muted);
  }
  .helios-window__icon:where([hidden]) {
    display: none;
  }
  .helios-window__title {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    margin: 0;
    color: var(--helios-ui-fg-strong);
    /* The title of a panel header: a window looks the same with either content. */
    font-size: 14.5px;
    font-weight: 680;
    letter-spacing: -0.02em;
    line-height: 1.3;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .helios-window__close:where([hidden]) {
    display: none;
  }
  /* Content of a host: it scrolls when the window is shorter than it. */
  .helios-window__content:where([hidden]) {
    display: none;
  }
  .helios-window__body {
    box-sizing: border-box;
    min-inline-size: 0;
    padding: 8px 11px 10px 13px;
  }
  /* A panel is the content: it fills the frame under no header of the window. */
  .helios-window__panel {
    flex: 1 1 auto;
  }
  /* The corner that resizes. */
  .helios-window__grip {
    position: absolute;
    inset-block-end: 0;
    inset-inline-end: 0;
    z-index: 4;
    display: grid;
    place-items: end;
    box-sizing: border-box;
    inline-size: max(18px, var(--helios-ui-target-min, 0px));
    block-size: max(18px, var(--helios-ui-target-min, 0px));
    margin: 0;
    padding: 3px;
    border: 0;
    border-radius: 0;
    background: none;
    color: var(--helios-ui-muted);
    cursor: nwse-resize;
    touch-action: none;
    -webkit-appearance: none;
    appearance: none;
  }
  .helios-window__grip:where([hidden]) {
    display: none;
  }
  .helios-window__grip:where(:dir(rtl)) {
    cursor: nesw-resize;
  }
  .helios-window__grip:where(:hover, [data-active]) {
    color: var(--helios-ui-active);
  }
  .helios-window__grip:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -3px;
    color: var(--helios-ui-active);
  }
  .helios-window__grip-icon {
    inline-size: 10px;
    block-size: 10px;
    stroke-width: 2.8;
  }
  .helios-window__grip-icon:where(:dir(rtl)) {
    transform: scaleX(-1);
  }
  /* Forced colours. The grip is drawn without a box: it gets a boundary in a system colour, an outline around its
     edge, which changes no size. The grip lies in the corner of the frame, so the outline at its two outer sides
     falls on the border of the window, which the frame cuts it to: the corner shows one line, the window's, and
     the grip adds the two lines inside. The focus ring takes its place in focus. */
  @media (forced-colors: active) {
    .helios-window__grip:where(:not(:focus-visible)) {
      outline: 1px solid ButtonBorder;
      outline-offset: 0;
    }
  }
`;
