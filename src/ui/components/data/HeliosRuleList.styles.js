import { css } from '../../core/styles.js';

export const ruleListStyles = css`
  .helios-rule-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-inline-size: 0;
  }
  /* The list that adds a rule, at the end of its row. A host may take it away: the row then takes no room. */
  .helios-rule-list__head {
    display: flex;
    justify-content: flex-end;
    min-inline-size: 0;
  }
  .helios-rule-list__head:where(:empty) {
    display: none;
  }
  .helios-rule-list__add {
    min-inline-size: 0;
    max-inline-size: 100%;
  }
  .helios-rule-list__empty {
    margin: 0;
    padding: 6px 0;
    color: var(--helios-ui-muted);
  }
  .helios-rule-list__empty:where([hidden]),
  .helios-rule-list__cards:where([hidden]) {
    display: none;
  }
  .helios-rule-list__cards {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-inline-size: 0;
  }
  /* One rule: as wide as the list, with a border of its own, so that one rule ends where the next begins. */
  .helios-rule-list__card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    box-sizing: border-box;
    min-inline-size: 0;
    padding: 8px 10px 10px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border-strong, var(--helios-ui-border));
    border-radius: var(--helios-ui-radius-panel, 8px);
    background: color-mix(in srgb, var(--helios-ui-fg) 3%, transparent);
  }
  .helios-rule-list__card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-inline-size: 0;
  }
  .helios-rule-list__title {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    color: var(--helios-ui-fg-strong);
    font-weight: 620;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-rule-list__remove {
    flex: none;
  }
  .helios-rule-list__builder {
    min-inline-size: 0;
  }
  @media (forced-colors: active) {
    .helios-rule-list__card {
      border-color: CanvasText;
      background: Canvas;
    }
  }
`;
