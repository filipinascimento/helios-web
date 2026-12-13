import { css } from '../../core/styles.js';

export const statListStyles = css`
  .helios-stat-list {
    display: block;
    min-inline-size: 0;
  }
  .helios-stat-list__list {
    display: flex;
    flex-wrap: wrap;
    gap: 5px 16px;
    margin: 4px 0;
  }
  .helios-stat-list__item {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-inline-size: 0;
  }
  .helios-stat-list__name {
    color: var(--helios-ui-muted);
    font-size: 0.85em;
  }
  .helios-stat-list__value {
    margin: 0;
    color: var(--helios-ui-fg);
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
  /* A value that opens what it counts. */
  .helios-stat-list__action {
    display: inline-flex;
    align-items: center;
    min-block-size: 22px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: var(--helios-ui-radius-control);
    background: transparent;
    color: var(--helios-ui-accent);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .helios-stat-list__action::after {
    content: '';
    display: inline-block;
    inline-size: 5px;
    block-size: 5px;
    margin-inline: 5px 2px;
    border-block-start: 1.5px solid currentColor;
    border-inline-end: 1.5px solid currentColor;
    transform: translateY(-1px) rotate(45deg);
  }
  .helios-stat-list__action:where(:dir(rtl))::after {
    transform: translateY(-1px) rotate(-135deg);
  }
  .helios-stat-list__action:where(:hover, :focus-visible) {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .helios-stat-list__action:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-stat-list__action:where([data-touch] *) {
    min-block-size: var(--helios-ui-touch-target);
  }
`;
