import { css } from '../../core/styles.js';

export const menuStyles = css`
  .helios-menu {
    min-inline-size: 165px;
  }
  /* Items in a row: as wide as they are, beside the tool that opened them. */
  .helios-menu:where([data-orientation="horizontal"]) {
    min-inline-size: 0;
  }
  .helios-menu__list {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    min-block-size: 0;
    padding: 4px;
    overflow: hidden auto;
    overscroll-behavior: contain;
  }
  .helios-menu__list:where([data-orientation="horizontal"]) {
    flex-direction: row;
    gap: 2px;
    overflow: auto hidden;
  }
`;
