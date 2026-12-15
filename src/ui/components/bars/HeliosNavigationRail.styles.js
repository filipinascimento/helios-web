import { css } from '../../core/styles.js';

export const navigationRailStyles = css`
  /* A column at the start edge of the workspace: 68 pixels, or 173 with names. As a strip (horizontal) it lies
     along an edge and is 47 high. */
  .helios-navigation-rail {
    --helios-bar-gap: 3px;
    --helios-ui-icon-size: var(--helios-ui-icon-size-rail);
    --helios-ui-icon-stroke: 1.65;
    flex: none;
    inline-size: var(--helios-ui-rail-width);
    block-size: 100%;
    border-inline-end: var(--helios-ui-border-width) solid var(--helios-ui-border);
    background: var(--helios-ui-chrome-bg);
    -webkit-backdrop-filter: var(--helios-ui-surface-filter);
    backdrop-filter: var(--helios-ui-surface-filter);
    color: var(--helios-ui-fg);
    font-family: var(--helios-ui-font);
    font-size: var(--helios-ui-font-size);
    line-height: var(--helios-ui-line-height);
    pointer-events: auto;
    z-index: var(--helios-ui-z-rail);
  }
  .helios-navigation-rail:where([data-expanded]) {
    --helios-bar-gap: 5px;
    inline-size: var(--helios-ui-rail-width-expanded);
  }
  .helios-navigation-rail:where([data-orientation="horizontal"]) {
    --helios-bar-gap: 0px;
    inline-size: 100%;
    block-size: var(--helios-ui-strip-height);
    border-inline-end: 0;
    border-block-start: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  /* The column scrolls as a whole when it is short. The strip does not: its panel buttons do. */
  .helios-navigation-rail__track {
    padding: 5px 3px;
  }
  .helios-navigation-rail__track:where([data-expanded] *) {
    padding: 8px;
  }
  .helios-navigation-rail__track:where([data-orientation="horizontal"]) {
    padding: 0 2px;
    overflow: hidden;
  }

  /* The mark, the word, and the button that folds the rail. */
  .helios-navigation-rail__brand {
    display: flex;
    flex: none;
    align-items: center;
    gap: 0;
    box-sizing: border-box;
    block-size: 34px;
    padding: 0 2px;
  }
  .helios-navigation-rail__brand:where([data-expanded] *) {
    gap: 7px;
  }
  .helios-navigation-rail__brand:where([data-orientation="horizontal"] *) {
    display: none;
  }
  .helios-navigation-rail__mark {
    --helios-ui-icon-size: 23px;
    display: inline-flex;
    flex: none;
    color: var(--helios-ui-fg-strong);
  }
  .helios-navigation-rail__mark:where([hidden]) {
    display: none;
  }
  .helios-navigation-rail__brand-name {
    display: none;
    min-inline-size: 0;
    overflow: hidden;
    color: var(--helios-ui-fg-strong);
    font-size: 20px;
    font-weight: 600;
    letter-spacing: -0.8px;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-navigation-rail__brand-name:where([data-expanded] *) {
    display: block;
  }
  .helios-navigation-rail__brand-name:where([hidden]) {
    display: none;
  }
  .helios-navigation-rail__fold {
    --helios-ui-icon-size: 16px;
    appearance: none;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-inline-size: 22px;
    block-size: 30px;
    margin: 0;
    margin-inline-start: auto;
    padding: 0 3px;
    border: 0;
    border-radius: var(--helios-ui-radius-control);
    background: transparent;
    color: var(--helios-ui-muted);
    cursor: pointer;
  }
  .helios-navigation-rail__fold:where(:hover) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg-strong);
  }
  .helios-navigation-rail__fold:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -2px;
  }
  .helios-navigation-rail__fold:where(:dir(rtl)) {
    transform: scaleX(-1);
  }

  /* What a host puts at the top: the workspace switch. */
  .helios-navigation-rail__switch {
    display: flex;
    flex: none;
    flex-direction: column;
    min-inline-size: 0;
  }
  .helios-navigation-rail__switch:where([hidden]) {
    display: none;
  }
  .helios-navigation-rail__switch:where([data-orientation="horizontal"] *) {
    flex-direction: row;
  }

  /* The panel buttons and the actions: one toolbar. */
  .helios-navigation-rail__tools {
    position: relative;
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--helios-bar-gap);
    min-inline-size: 0;
  }
  .helios-navigation-rail__tools:where([data-orientation="horizontal"] *) {
    flex: 1 1 auto;
    flex-direction: row;
  }
  /* In the column the buttons are items of the toolbar itself. In the strip all but the first scroll sideways. */
  .helios-navigation-rail__scroll {
    display: contents;
  }
  .helios-navigation-rail__scroll:where([data-orientation="horizontal"] *) {
    display: flex;
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: auto hidden;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }
  .helios-navigation-rail__scroll::-webkit-scrollbar {
    display: none;
  }

  /* A panel button or an action: the icon over a short name; beside the name in the expanded rail. */
  .helios-navigation-rail__item {
    appearance: none;
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    box-sizing: border-box;
    inline-size: 100%;
    min-inline-size: 0;
    min-block-size: 44px;
    margin: 0;
    padding: 4px 1px;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--helios-ui-muted);
    font: inherit;
    font-size: var(--helios-ui-font-size-tiny);
    line-height: 1.1;
    text-align: center;
    cursor: pointer;
  }
  .helios-navigation-rail__item:where(:hover:not(:disabled)) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg-strong);
  }
  .helios-navigation-rail__item:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -2px;
  }
  .helios-navigation-rail__item:where(:disabled) {
    opacity: var(--helios-ui-disabled-opacity);
    cursor: default;
  }
  /* Open, and not the one in focus: a line inside the edge the rail stands at. */
  .helios-navigation-rail__item:where([data-open]) {
    box-shadow: inset 2px 0 var(--helios-ui-active);
  }
  .helios-navigation-rail__item:where([data-open]:dir(rtl)) {
    box-shadow: inset -2px 0 var(--helios-ui-active);
  }
  .helios-navigation-rail__item:where([data-open]):where([data-orientation="horizontal"] *) {
    box-shadow: inset 0 2px var(--helios-ui-active);
  }
  .helios-navigation-rail__item:where([aria-current="true"]) {
    background: var(--helios-ui-rail-current-bg);
    color: var(--helios-ui-fg-strong);
  }
  .helios-navigation-rail__item:where([data-expanded] *) {
    flex-direction: row;
    justify-content: flex-start;
    gap: 8px;
    min-block-size: 32px;
    padding: 5px 7px;
    font-size: var(--helios-ui-font-size);
    text-align: start;
  }
  .helios-navigation-rail__item:where([data-orientation="horizontal"] *) {
    flex: 1 0 auto;
    inline-size: auto;
    min-inline-size: 54px;
    min-block-size: 46px;
    gap: 3px;
    padding: 3px 4px;
  }
  .helios-navigation-rail__item:where([data-layout="phone-landscape"] *) {
    --helios-ui-icon-size: 18px;
    min-block-size: 43px;
    gap: 1px;
    padding-block: 2px;
  }
  .helios-navigation-rail__item-icon {
    display: inline-flex;
    flex: none;
  }
  .helios-navigation-rail__item-icon:where([aria-current="true"] *) {
    color: var(--helios-ui-active);
    filter: drop-shadow(0 0 3px color-mix(in srgb, var(--helios-ui-active) 38%, transparent));
  }
  /* A short name of two words takes two lines in the narrow column; elsewhere one line. */
  .helios-navigation-rail__item-label {
    max-inline-size: 100%;
    min-inline-size: 0;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .helios-navigation-rail__item-label:where([data-expanded] *, [data-orientation="horizontal"] *) {
    overflow-wrap: normal;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* The line between two groups of panels, and before the actions. The strip has none. */
  .helios-navigation-rail__separator {
    flex: none;
    block-size: var(--helios-ui-border-width);
    margin: 4px 8px;
    background: var(--helios-ui-border);
  }
  .helios-navigation-rail__separator:where([data-orientation="horizontal"] *) {
    display: none;
  }

  /* The foot: Arrange, and the status with the save state. */
  .helios-navigation-rail__foot {
    --helios-status-save-min-block-size: 43px;
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--helios-bar-gap);
    min-inline-size: 0;
    margin-block-start: auto;
  }
  .helios-navigation-rail__foot:where([data-expanded] *) {
    --helios-status-facts-margin: 0 4px;
    --helios-status-facts-padding: 12px 0 2px;
    --helios-status-facts-rule: var(--helios-ui-border-width) solid var(--helios-ui-border);
    --helios-status-save-justify: flex-start;
    --helios-status-save-gap: 8px;
    --helios-status-save-padding: 5px 7px;
    --helios-status-save-min-block-size: 32px;
  }
  .helios-navigation-rail__foot:where([data-orientation="horizontal"] *) {
    --helios-status-save-border-width: 0;
    --helios-status-save-radius: 0;
    --helios-status-save-min-inline-size: 48px;
    --helios-status-save-min-block-size: 46px;
    --helios-status-save-padding: 3px;
    flex-direction: row;
    align-items: stretch;
    margin-block-start: 0;
  }
  .helios-navigation-rail__arrange {
    --helios-ui-icon-size: 16px;
    appearance: none;
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    box-sizing: border-box;
    min-block-size: 36px;
    margin: 0;
    padding: 4px 2px;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--helios-ui-muted);
    font: inherit;
    font-size: 10px;
    line-height: 1.1;
    cursor: pointer;
  }
  .helios-navigation-rail__arrange:where([hidden]) {
    display: none;
  }
  .helios-navigation-rail__arrange:where(:hover:not(:disabled)) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg-strong);
  }
  .helios-navigation-rail__arrange:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -2px;
  }
  .helios-navigation-rail__arrange:where(:disabled) {
    opacity: var(--helios-ui-disabled-opacity);
    cursor: default;
  }
  .helios-navigation-rail__arrange:where([data-expanded] *) {
    flex-direction: row;
    justify-content: flex-start;
    gap: 8px;
    min-block-size: 32px;
    padding: 5px 7px;
    font-size: var(--helios-ui-font-size);
  }
  .helios-navigation-rail__arrange:where([data-orientation="horizontal"] *) {
    min-inline-size: 48px;
    min-block-size: 46px;
    padding: 3px;
    border-inline-start: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  .helios-navigation-rail__arrange:where([data-layout="phone-landscape"] *) {
    min-block-size: 43px;
    padding-block: 2px;
  }
  /* Beside a name the small icon stands in the column of the panel icons. */
  .helios-navigation-rail__arrange-icon {
    display: inline-flex;
    flex: none;
    justify-content: center;
  }
  .helios-navigation-rail__arrange-icon:where([data-expanded] *) {
    inline-size: var(--helios-ui-icon-size-rail);
  }
  .helios-navigation-rail__status:where([data-orientation="horizontal"] *) {
    flex: none;
    border-inline-start: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  /* Forced colours. A button of the rail is drawn without a box, so each gets a boundary in a system colour: an
     outline inside its box, which changes no size. In the column it stands one pixel in from the edge of the
     button: the buttons are 3 pixels apart there, so their boxes are 5 apart, and the name is 2 pixels or more
     above the line. In the strip the buttons touch, so the line stands 2 pixels in: two buttons show two boxes
     with 4 pixels between, and not one doubled line; a button there has 6 pixels at its two ends, so that a long
     name is 3 pixels from the line. The two rules of the strip's foot would lie along those boxes: they take the
     colour of the page. The save state has no border in the strip (the foot sets its width to 0) and gets the
     same boundary there. The focus ring takes the place of the boundary of the button in focus. */
  @media (forced-colors: active) {
    .helios-navigation-rail__item,
    .helios-navigation-rail__arrange {
      border-radius: var(--helios-ui-radius-control);
    }
    .helios-navigation-rail__item:where(:not(:focus-visible)),
    .helios-navigation-rail__arrange:where(:not(:focus-visible)) {
      outline: 1px solid ButtonBorder;
      outline-offset: -2px;
    }
    .helios-navigation-rail__item:where([data-orientation="horizontal"] *),
    .helios-navigation-rail__arrange:where([data-orientation="horizontal"] *) {
      padding-inline: 6px;
    }
    .helios-navigation-rail__item:where([data-orientation="horizontal"] *):where(:not(:focus-visible)),
    .helios-navigation-rail__arrange:where([data-orientation="horizontal"] *):where(:not(:focus-visible)) {
      outline-offset: -3px;
    }
    .helios-navigation-rail__fold:where(:not(:focus-visible)) {
      outline: 1px solid ButtonBorder;
      outline-offset: -1px;
    }
    /* Which panel is in focus and which are open too. The fill of the one in focus would be the colour of the page,
       and the line of an open one is a shadow, which is not drawn: the one in focus is filled with Highlight, and an
       open one has a bar of Highlight, 3 pixels, along the edge the rail stands at, inside its boundary. */
    .helios-navigation-rail__item:where([aria-current="true"]) {
      background: Highlight;
      color: HighlightText;
      forced-color-adjust: none;
    }
    .helios-navigation-rail__item-icon:where([aria-current="true"] *) {
      color: HighlightText;
      filter: none;
    }
    .helios-navigation-rail__item:where([data-open]) {
      position: relative;
    }
    .helios-navigation-rail__item:where([data-open])::before {
      content: '';
      position: absolute;
      inset-block: 4px;
      inset-inline-start: 4px;
      inline-size: 3px;
      background: Highlight;
    }
    .helios-navigation-rail__item:where([data-open]):where([data-orientation="horizontal"] *)::before {
      inset-block: 5px auto;
      inset-inline: 5px;
      inline-size: auto;
      block-size: 3px;
    }
    .helios-navigation-rail__arrange:where([data-orientation="horizontal"] *),
    .helios-navigation-rail__status:where([data-orientation="horizontal"] *) {
      border-inline-start-color: Canvas;
    }
    .helios-status-bar__save:where(.helios-navigation-rail[data-orientation="horizontal"] *) {
      border-radius: var(--helios-ui-radius-control);
    }
    .helios-status-bar__save:where(.helios-navigation-rail[data-orientation="horizontal"] *):where(:not(:focus-visible)) {
      outline: 1px solid ButtonBorder;
      outline-offset: -3px;
    }
  }
`;
