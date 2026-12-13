import { css } from '../../core/styles.js';

export const menuItemStyles = css`
  .helios-menu-item {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 8px;
    min-block-size: max(var(--helios-ui-control-height), var(--helios-ui-target-min, 0px));
    padding: 4px 8px;
    border-radius: 4px;
    color: var(--helios-ui-fg);
    font-size: var(--helios-ui-font-size);
    line-height: 1.3;
    white-space: nowrap;
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent;
    outline: none;
    --helios-ui-icon-size: 15px;
  }
  /* The item under the pointer has focus, so there is one wash, not two. */
  .helios-menu-item:where(:focus, :focus-within) {
    background: var(--helios-ui-hover);
  }
  .helios-menu-item:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: calc(-1 * var(--helios-ui-focus-width));
  }
  .helios-menu-item:where([data-danger]) {
    color: var(--helios-ui-danger);
  }
  .helios-menu-item:where([aria-disabled="true"], [data-disabled]) {
    color: var(--helios-ui-muted);
    opacity: 0.6;
  }
  /* A link fills its row: the row has no padding of its own. */
  .helios-menu-item:where([data-type="link"]) {
    padding: 0;
  }
  /* In a list of links a row has the height of a link of a page. */
  .helios-menu-item:where([data-plain]) {
    min-block-size: max(34px, var(--helios-ui-target-min, 0px));
  }
  .helios-menu-item:where([data-type="separator"]) {
    min-block-size: 0;
    block-size: var(--helios-ui-border-width);
    margin: 4px 0;
    padding: 0;
    border-radius: 0;
    background: var(--helios-ui-border);
  }
  .helios-menu-item:where([data-type="heading"]) {
    min-block-size: 0;
    padding-block: 6px 2px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    font-weight: 600;
  }
  /* In a menu whose items lie in a row, an item is a square like the tool beside it. */
  .helios-menu-item:where([data-compact]) {
    justify-content: center;
    min-inline-size: max(var(--helios-ui-tool-size, var(--helios-ui-control-height)), var(--helios-ui-target-min, 0px));
    min-block-size: max(var(--helios-ui-tool-size, var(--helios-ui-control-height)), var(--helios-ui-target-min, 0px));
    padding: 0 6px;
    font-weight: 600;
  }
  .helios-menu-item:where([data-compact][aria-checked="true"]) {
    box-shadow: inset 0 0 0 var(--helios-ui-border-width) var(--helios-ui-selected-border);
    background: var(--helios-ui-selected-bg);
    color: var(--helios-ui-selected-fg);
  }
  .helios-menu-item__link {
    box-sizing: border-box;
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    align-self: stretch;
    gap: 8px;
    padding: 4px 8px;
    border-radius: inherit;
    color: inherit;
    text-decoration: none;
    outline: none;
  }
  .helios-menu-item__link:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: calc(-1 * var(--helios-ui-focus-width));
  }
  .helios-menu-item__mark {
    display: inline-grid;
    flex: none;
    place-items: center;
    inline-size: 15px;
    block-size: 15px;
  }
  .helios-menu-item__mark:where([hidden]) {
    display: none;
  }
  .helios-menu-item__check {
    inline-size: 13px;
    block-size: 13px;
  }
  .helios-menu-item__check:where([hidden]) {
    display: none;
  }
  .helios-menu-item__dot {
    inline-size: 6px;
    block-size: 6px;
    border-radius: 50%;
    background: currentColor;
  }
  .helios-menu-item__dot:where([hidden]) {
    display: none;
  }
  .helios-menu-item__icon {
    flex: none;
  }
  .helios-menu-item__icon:where([hidden]) {
    display: none;
  }
  .helios-menu-item__label {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .helios-menu-item__hint {
    flex: none;
    margin-inline-start: 12px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
  }
  .helios-menu-item__hint:where(:empty) {
    display: none;
  }
  .helios-menu-item__more {
    flex: none;
    margin-inline-end: -4px;
    color: var(--helios-ui-muted);
  }
  .helios-menu-item__more:where([hidden]) {
    display: none;
  }
  .helios-menu-item__more:where(:dir(rtl)) {
    transform: scaleX(-1);
  }
`;
