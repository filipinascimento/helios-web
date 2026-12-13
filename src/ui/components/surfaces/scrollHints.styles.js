import { css } from '../../core/styles.js';

// The hints of a scrolling region: a band on each edge that hides more
// content, and a chip in the band that scrolls when pressed. The band is
// placed from script, in the coordinates of a positioned element that does
// not scroll with the region.
export const scrollHintStyles = css`
  .helios-scroll-hint {
    --helios-scroll-hint-scrim: var(--helios-ui-scroll-hint-scrim, color-mix(in srgb, var(--helios-ui-bg-solid) 86%, transparent));
    position: absolute;
    z-index: 3;
    display: grid;
    place-items: center;
    box-sizing: border-box;
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .helios-scroll-hint:where([hidden]) {
    display: none;
  }
  .helios-scroll-hint:where([data-edge="up"], [data-edge="down"]) {
    block-size: 30px;
  }
  .helios-scroll-hint:where([data-edge="left"], [data-edge="right"]) {
    inline-size: 24px;
  }
  .helios-scroll-hint:where([data-edge="up"]) {
    background: linear-gradient(to top, transparent, var(--helios-scroll-hint-scrim));
    padding-block-end: 6px;
  }
  .helios-scroll-hint:where([data-edge="down"]) {
    background: linear-gradient(to bottom, transparent, var(--helios-scroll-hint-scrim));
    padding-block-start: 6px;
    transform: translateY(-100%);
  }
  .helios-scroll-hint:where([data-edge="left"]) {
    background: linear-gradient(to left, transparent, var(--helios-scroll-hint-scrim));
    padding-right: 4px;
  }
  .helios-scroll-hint:where([data-edge="right"]) {
    background: linear-gradient(to right, transparent, var(--helios-scroll-hint-scrim));
    padding-left: 4px;
    transform: translateX(-100%);
  }
  .helios-scroll-hint__chip {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    border: 1px solid color-mix(in srgb, var(--helios-ui-scroll-hint-ink, var(--helios-ui-fg)) 22%, transparent);
    border-radius: var(--helios-ui-radius-pill);
    background: var(--helios-ui-scroll-hint-chip, var(--helios-ui-chrome));
    color: var(--helios-ui-scroll-hint-ink, var(--helios-ui-fg));
    box-shadow: 0 1px 5px var(--helios-ui-scrim);
    pointer-events: auto;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
  }
  .helios-scroll-hint__chip:where([data-axis="y"]) {
    inline-size: 44px;
    block-size: 20px;
  }
  .helios-scroll-hint__chip:where([data-axis="x"]) {
    inline-size: 20px;
    block-size: min(100% - 6px, 36px);
  }
  .helios-scroll-hint__chip:where(:active) {
    color: var(--helios-ui-active);
    border-color: currentColor;
  }
  .helios-scroll-hint__arrow {
    inline-size: 14px;
    block-size: 14px;
    display: block;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .helios-scroll-hint__arrow:where([data-edge="up"]) {
    transform: rotate(180deg);
  }
  .helios-scroll-hint__arrow:where([data-edge="left"]) {
    transform: rotate(90deg);
  }
  .helios-scroll-hint__arrow:where([data-edge="right"]) {
    transform: rotate(-90deg);
  }
  /* The hints of the regions inside a scroll area lie in a layer that scrolls with it. */
  .helios-scroll-hints-layer {
    position: relative;
    inline-size: 0;
    block-size: 0;
    flex: none;
  }
  @media (hover: hover) {
    .helios-scroll-hint__chip:where(:hover) {
      color: var(--helios-ui-active);
      border-color: currentColor;
    }
  }
  @media (pointer: coarse) {
    .helios-scroll-hint:where([data-edge="up"], [data-edge="down"]) {
      block-size: 32px;
    }
    .helios-scroll-hint__chip:where([data-axis="y"]) {
      inline-size: 48px;
      block-size: 22px;
    }
  }
  @media (forced-colors: active) {
    .helios-scroll-hint {
      --helios-scroll-hint-scrim: Canvas;
    }
    .helios-scroll-hint__chip {
      border-color: CanvasText;
      background: Canvas;
      color: CanvasText;
    }
  }
`;
