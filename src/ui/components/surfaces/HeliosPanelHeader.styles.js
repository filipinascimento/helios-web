import { css } from '../../core/styles.js';

export const panelHeaderStyles = css`
  .helios-panel-header {
    display: grid;
    flex: 0 0 auto;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 6px;
    row-gap: 0;
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: var(--helios-ui-panel-header-height, 36px);
    padding: 3px 5px 3px 7px;
    background: var(--helios-ui-header-bg);
    color: var(--helios-ui-fg);
  }
  .helios-panel-header:where([hidden]) {
    display: none;
  }
  /* One line: identity, tabs, actions. Nothing may shrink, so that an
     overflow of the line can be measured. */
  .helios-panel-header:where([data-tab-layout="inline"]) {
    grid-template-columns: max-content max-content minmax(max-content, 1fr);
  }
  /* A header that moves its panel: a touch on it drags, and does not scroll the page. */
  .helios-panel-header:where([data-movable]) {
    cursor: grab;
    touch-action: none;
  }
  .helios-panel-header__identity {
    display: flex;
    grid-column: 1;
    grid-row: 1;
    align-items: center;
    gap: 5px;
    min-inline-size: 0;
    /* The height of the title line, with or without actions beside it. */
    min-block-size: 29px;
  }
  .helios-panel-header__identity:where([hidden]) {
    display: none;
  }
  /* Dots that say the header can be dragged. They take no room in touch mode. */
  .helios-panel-header__grip {
    flex: none;
    inline-size: clamp(0px, calc(5px - var(--helios-ui-target-min)), 5px);
    margin-inline-end: clamp(-5px, calc(0px - var(--helios-ui-target-min)), 0px);
    block-size: 14px;
    overflow: hidden;
    background: radial-gradient(circle, var(--helios-ui-grip, var(--helios-ui-muted)) 0.9px, transparent 1.1px) 0 0 / 3px 4px;
    opacity: 0.62;
  }
  .helios-panel-header__grip:where([hidden]) {
    display: none;
  }
  .helios-panel-header__icon {
    flex: none;
    inline-size: 16px;
    block-size: 16px;
    color: var(--helios-ui-muted);
  }
  .helios-panel-header__icon:where([hidden]) {
    display: none;
  }
  .helios-panel-header__title {
    min-inline-size: 0;
    margin: 0;
    overflow: hidden;
    color: var(--helios-ui-fg-strong);
    font-size: 14.5px;
    font-weight: 680;
    letter-spacing: -0.02em;
    line-height: 1.3;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .helios-panel-header__actions {
    display: flex;
    grid-column: 2;
    grid-row: 1;
    align-items: center;
    justify-self: end;
    gap: 1px;
    cursor: default;
  }
  .helios-panel-header__actions:where([hidden], :empty) {
    display: none;
  }
  .helios-panel-header__actions:where([data-tab-layout="inline"] *) {
    grid-column: 3;
  }
  /* The minus/plus glyph already conveys aria-expanded. Keep it unboxed. */
  .helios-panel-header__actions > :where([data-action-id="collapse"]) {
    --helios-ui-selected-border: transparent;
    --helios-ui-selected-bg: transparent;
    --helios-ui-selected-fg: var(--helios-ui-muted);
  }
  .helios-panel-header__actions > :where([data-action-id="collapse"]:hover) {
    --helios-ui-selected-bg: var(--helios-ui-hover);
    --helios-ui-selected-fg: var(--helios-ui-fg);
  }
  /* The tab bar: a line of its own below a rule, or between the title and the actions. */
  .helios-panel-header__tabs {
    grid-column: 1 / -1;
    grid-row: 2;
    margin-block-start: 3px;
    padding: 3px 0 1px;
    border-block-start: var(--helios-ui-border-width) solid var(--helios-ui-border);
    cursor: default;
  }
  .helios-panel-header__tabs:where([data-tab-layout="inline"] *) {
    grid-column: 2;
    grid-row: 1;
    margin-block-start: 0;
    margin-inline-start: 2px;
    padding: 0;
    border-block-start: 0;
  }
  /* Only the tabs: no title line, no rule above. */
  .helios-panel-header__tabs:where([data-mode="tabs"] *) {
    grid-row: 1;
    margin-block-start: 0;
    padding: 0;
    border-block-start: 0;
  }
`;
