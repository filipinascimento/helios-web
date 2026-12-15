import { css } from '../../core/styles.js';

export const menuStyles = css`
  /* The menu scrolls itself when its items do not fit: a box that scrolls stays in the accessibility tree, and
     one between the menu and its items would make the menu a plain group there. */
  .helios-menu {
    min-inline-size: 165px;
    overflow: hidden auto;
    overscroll-behavior: contain;
  }
  /* Items in a row: as wide as they are, beside the tool that opened them. */
  .helios-menu:where([data-orientation="horizontal"]) {
    min-inline-size: 0;
    overflow: auto hidden;
  }
  .helios-menu__list {
    box-sizing: border-box;
    display: flex;
    flex: none;
    flex-direction: column;
    padding: 4px;
  }
  .helios-menu__list:where([data-orientation="horizontal"]) {
    flex-direction: row;
    gap: 2px;
    min-inline-size: max-content;
  }
`;
