import { css } from '../../core/styles.js';

/**
 * The workspace switch. In the expanded rail and by itself: glyph, name and
 * arrow. In the collapsed rail and the phone strip: the glyph over the
 * caption "Library".
 */
export const documentSwitchStyles = css`
  .helios-document-switch {
    display: flex;
    flex: none;
    min-inline-size: 0;
    margin-block: 2px 4px;
  }
  .helios-document-switch:where([hidden]) {
    display: none;
  }
  .helios-document-switch__button {
    appearance: none;
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: 38px;
    margin: 0;
    padding: 3px 7px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border);
    border-radius: var(--helios-ui-radius-control);
    background: transparent;
    color: var(--helios-ui-fg);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .helios-document-switch__button:where(:hover) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg-strong);
  }
  .helios-document-switch__button:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -2px;
  }
  .helios-document-switch__glyph {
    inline-size: 24px;
    block-size: 23px;
  }
  .helios-document-switch__name {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    color: var(--helios-ui-fg-strong);
    font-weight: var(--helios-ui-font-weight-title);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-document-switch__caption {
    display: none;
    max-inline-size: 100%;
    overflow: hidden;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-tiny);
    line-height: 1.1;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-document-switch__arrow {
    --helios-ui-icon-size: 14px;
    display: inline-flex;
    flex: none;
    color: var(--helios-ui-muted);
  }
  .helios-document-switch__arrow:where([aria-expanded="true"] *) {
    transform: rotate(180deg);
  }

  /* The collapsed rail and the phone strip: the glyph over "Library"; the name and the arrow are hidden. */
  .helios-document-switch__button:where(.helios-navigation-rail:not([data-expanded]) *) {
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    padding: 3px 1px;
  }
  .helios-document-switch__name:where(.helios-navigation-rail:not([data-expanded]) *) {
    display: none;
  }
  .helios-document-switch__arrow:where(.helios-navigation-rail:not([data-expanded]) *) {
    display: none;
  }
  .helios-document-switch__caption:where(.helios-navigation-rail:not([data-expanded]) *) {
    display: block;
  }
  .helios-document-switch:where([data-orientation="horizontal"] *) {
    margin: 0;
  }
  .helios-document-switch__button:where([data-orientation="horizontal"] *) {
    flex: none;
    inline-size: 50px;
    min-block-size: 46px;
    border-width: 0;
    border-inline-end-width: var(--helios-ui-border-width);
    border-radius: 0;
  }
`;
