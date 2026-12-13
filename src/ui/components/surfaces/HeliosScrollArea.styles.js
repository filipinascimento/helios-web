import { css } from '../../core/styles.js';

export const scrollAreaStyles = css`
  .helios-scroll-area {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: 0;
    overflow: hidden;
  }
  .helios-scroll-area:where([hidden]) {
    display: none;
  }
  .helios-scroll-area__viewport {
    flex: 1 1 auto;
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: 0;
    overflow: hidden auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }
  .helios-scroll-area__viewport:where([data-axes="x"]) {
    overflow: auto hidden;
  }
  .helios-scroll-area__viewport:where([data-axes="both"]) {
    overflow: auto;
  }
  .helios-scroll-area__viewport:where([data-gutter="stable"]) {
    scrollbar-gutter: stable;
  }
  .helios-scroll-area__viewport:where([data-chain]) {
    overscroll-behavior: auto;
  }
`;
