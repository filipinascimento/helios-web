import { css } from '../../core/styles.js';

export const drawerStyles = css`
  .helios-drawer {
    inline-size: min(var(--helios-ui-drawer-width, 300px), calc(100% - 12px));
    max-inline-size: none;
    max-block-size: 75%;
    padding: 0 10px 8px;
    overflow: hidden;
  }
  /* The title stays in place and the list scrolls under it. */
  .helios-drawer__header {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-block-size: 36px;
  }
  .helios-drawer__heading {
    min-inline-size: 0;
    margin: 10px 0;
    font: 600 15px var(--helios-ui-font);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-drawer__heading:where([hidden]) {
    display: none;
  }
  .helios-drawer__close {
    --helios-ui-icon-button-size: 36px;
    flex: none;
    margin-inline-start: auto;
  }
  .helios-drawer__body {
    position: relative;
    flex: 1 1 auto;
    box-sizing: border-box;
    min-block-size: 0;
    overflow: hidden auto;
    overscroll-behavior: contain;
  }
`;
