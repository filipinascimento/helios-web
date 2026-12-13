import { css } from '../../core/styles.js';

/**
 * The glyph of a document. Its colour is `--helios-ui-document-color`, set
 * for each kind from the theme's `--helios-ui-document-*` tokens.
 */
export const documentGlyphStyles = css`
  .helios-document-glyph {
    --helios-ui-document-color: var(--helios-ui-document-network, var(--helios-ui-accent));
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    inline-size: 38px;
    block-size: 31px;
    color: var(--helios-ui-document-color);
  }
  .helios-document-glyph:where([data-icon="document-topics"]) {
    --helios-ui-document-color: var(--helios-ui-document-topics, var(--helios-ui-accent));
  }
  .helios-document-glyph:where([data-icon="document-club"]) {
    --helios-ui-document-color: var(--helios-ui-document-club, var(--helios-ui-accent));
  }
  .helios-document-glyph:where([data-icon="document-cast"]) {
    --helios-ui-document-color: var(--helios-ui-document-cast, var(--helios-ui-accent));
  }
  .helios-document-glyph__icon {
    inline-size: 100%;
    block-size: 100%;
    overflow: visible;
  }
  .helios-document-glyph__thumbnail {
    inline-size: 100%;
    block-size: 100%;
    border-radius: var(--helios-ui-radius-control);
    object-fit: cover;
  }
`;
