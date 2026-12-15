import { css } from '../../core/styles.js';

export const settingGroupStyles = css`
  .helios-setting-group {
    display: block;
    box-sizing: border-box;
    margin: 0;
    padding: 8px 1px;
    border-block-end: 1px solid var(--helios-ui-border);
    min-inline-size: 0;
    /* A group stays whole when a body flows into columns. */
    break-inside: avoid;
  }
  /* The bar of the next group already separates the two. */
  .helios-setting-group:where(:has(+ .helios-setting-group[data-heading])) {
    border-block-end-color: transparent;
  }
  .helios-setting-group:where(:last-child) {
    border-block-end: 0;
  }
  .helios-setting-group__heading {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 6px;
    min-block-size: 25px;
    margin: 0 0 4px;
    padding: 3px 6px 3px 8px;
    border-radius: 3px;
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--helios-ui-fg) 14%, transparent),
      color-mix(in srgb, var(--helios-ui-fg) 5%, transparent)
    );
    color: var(--helios-ui-fg-strong);
    font-size: var(--helios-ui-font-size-small);
    font-weight: var(--helios-ui-font-weight-group);
    line-height: 1.35;
    letter-spacing: 0.015em;
    --helios-ui-icon-button-size: 19px;
    --helios-ui-icon-button-icon: 14px;
  }
  /* The heading itself: an h3 that takes the text of the bar. */
  .helios-setting-group__title {
    min-inline-size: 0;
    margin: 0;
    font: inherit;
    letter-spacing: inherit;
    overflow-wrap: break-word;
  }
  /* The button keeps the bar at its height, also where it is a touch target. */
  .helios-setting-group__detach {
    margin-block: -8px;
    margin-inline-start: auto;
  }
  /* The row with the switch is a settings row; it takes its height and its label colour through the row's own properties. */
  .helios-setting-group__power {
    --helios-ui-row-height: max(34px, var(--helios-ui-target-min));
    --helios-ui-label: var(--helios-ui-fg-strong);
    padding-inline: 3px;
    cursor: pointer;
  }
  .helios-setting-group__switch {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .helios-setting-group__state {
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
  }
  .helios-setting-group__state:where([data-on]) {
    color: var(--helios-ui-active);
  }
  .helios-setting-group__body {
    container: helios-settings / inline-size;
    min-inline-size: 0;
  }
  @media (forced-colors: active) {
    .helios-setting-group__heading { background: Canvas; border: 1px solid CanvasText; }
  }
`;
