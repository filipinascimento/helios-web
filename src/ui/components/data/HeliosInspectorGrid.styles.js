import { css } from '../../core/styles.js';

export const inspectorGridStyles = css`
  .helios-inspector-grid {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-inline-size: 0;
  }
  .helios-inspector-grid__empty,
  .helios-inspector-grid__content {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-inline-size: 0;
  }
  .helios-inspector-grid__empty:where([hidden]),
  .helios-inspector-grid__content:where([hidden]) {
    display: none;
  }
  .helios-inspector-grid__empty-text {
    margin: 0;
    color: var(--helios-ui-muted);
  }
  .helios-inspector-grid__empty-slot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .helios-inspector-grid__empty-slot:where(:empty) {
    display: none;
  }
  .helios-inspector-grid__header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 4px 8px;
  }
  .helios-inspector-grid__heading {
    flex: 1 1 5.5em;
    min-inline-size: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .helios-inspector-grid__endpoints {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-inline-size: 0;
  }
  .helios-inspector-grid__endpoints:where([hidden]) {
    display: none;
  }
  .helios-inspector-grid__endpoints-label {
    flex: none;
    color: var(--helios-ui-muted);
  }
  .helios-inspector-grid__endpoints-value {
    min-inline-size: 0;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .helios-inspector-grid__search {
    min-inline-size: 0;
  }
  .helios-inspector-grid__search:where([hidden]) {
    display: none;
  }
  .helios-inspector-grid__table {
    inline-size: 100%;
    table-layout: fixed;
    border-spacing: 0;
    border-collapse: separate;
  }
  .helios-inspector-grid__head-cell {
    box-sizing: border-box;
    padding: 4px 6px;
    border-block-end: 1px solid var(--helios-ui-border);
    color: var(--helios-ui-muted);
    font-weight: 500;
    text-align: start;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .helios-inspector-grid__head-cell:where(:first-child) {
    inline-size: 36%;
  }
  .helios-inspector-grid__head-cell:where(:nth-child(2)) {
    inline-size: 26%;
  }
  .helios-inspector-grid__row:where([hidden]) {
    display: none;
  }
  .helios-inspector-grid__attribute,
  .helios-inspector-grid__type,
  .helios-inspector-grid__value {
    box-sizing: border-box;
    padding: 3px 6px;
    border-block-end: 1px solid var(--helios-ui-border);
    text-align: start;
    vertical-align: middle;
    overflow: hidden;
  }
  .helios-inspector-grid__type {
    color: var(--helios-ui-muted);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .helios-inspector-grid__name {
    display: inline-block;
    max-inline-size: 100%;
    margin: 0;
    padding: 2px;
    border: 0;
    border-radius: var(--helios-ui-radius-control);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  .helios-inspector-grid__name:where(:hover) {
    color: var(--helios-ui-fg);
    text-decoration: underline;
  }
  .helios-inspector-grid__name:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -1px;
  }
  .helios-inspector-grid__text {
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
  }
  .helios-inspector-grid__note {
    color: var(--helios-ui-muted);
    font-style: italic;
  }
  .helios-inspector-grid__control {
    inline-size: 100%;
    min-inline-size: 0;
  }
  .helios-inspector-grid__components {
    display: flex;
    gap: 4px;
    min-inline-size: 0;
  }
  .helios-inspector-grid__component {
    flex: 1 1 0;
  }
  .helios-inspector-grid__status {
    margin: 0;
    color: var(--helios-ui-muted);
  }
  /* Forced colours. The name is a button without a box: it gets a boundary in a system colour, an outline at its
     edge, which changes no size. The button is 2 pixels longer at its end, into the padding of its cell, so that
     the name does not touch the line, and the name is cut where it was. The focus ring takes its place in focus. */
  @media (forced-colors: active) {
    .helios-inspector-grid__name {
      max-inline-size: calc(100% + 2px);
      margin-inline-end: -2px;
      padding-inline-end: 4px;
    }
    .helios-inspector-grid__name:where(:not(:focus-visible)) {
      outline: 1px solid ButtonBorder;
      outline-offset: -1px;
    }
  }
`;
