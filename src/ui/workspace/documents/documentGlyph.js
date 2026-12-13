/**
 * The glyph of a document: one of the registered icons `document-topics`,
 * `document-club`, `document-cast` and `document-network`, in the colour of
 * its kind, or the thumbnail of a catalogue that keeps thumbnails.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 7, rule 3.
 * Mockup: `workspaceGlyph`, concepts/workspace/studio/home-view.js lines 6 to 111.
 */
import { createElement } from '../../core/HeliosElement.js';
import { hasIcon, icon, setIcon } from '../../core/icons.js';

/**
 * The icon a document's glyph name draws: `document-{name}` when it is
 * registered, the name itself when it is a registered icon of its own, else
 * `document-network`.
 * @public
 * @param {string | null | undefined} name - The `icon` of a document summary or an example: `'topics'`, `'club'`, `'cast'`, `'network'` or a registered icon.
 * @param {{ has(name: string): boolean } | null} [icons] - The `icons` collection of a registry.
 * @returns {string} An icon name.
 */
export function documentIconName(name, icons = null) {
  const text = typeof name === 'string' ? name : '';
  if (text && hasIcon(`document-${text}`, icons)) return `document-${text}`;
  if (text && hasIcon(text, icons)) return text;
  return 'document-network';
}

/**
 * Creates the glyph of a document: a `span.helios-document-glyph` holding the
 * icon, or an image of the thumbnail when one is given.
 * @param {Document} doc - The document the element is made in.
 * @param {{ icon?: string, thumbnail?: string | null, icons?: object | null }} options - `thumbnail`: a URL shown in place of the icon.
 * @returns {HTMLSpanElement}
 */
export function createDocumentGlyph(doc, options) {
  const glyph = createElement(doc, 'span', { class: 'helios-document-glyph', 'aria-hidden': 'true' });
  updateDocumentGlyph(glyph, options);
  return glyph;
}

/**
 * Changes what a glyph made by `createDocumentGlyph` shows; nothing is
 * redrawn when the icon and the thumbnail stay.
 * @param {HTMLSpanElement} glyph
 * @param {{ icon?: string, thumbnail?: string | null, icons?: object | null }} options
 */
export function updateDocumentGlyph(glyph, { icon: name = 'network', thumbnail = null, icons = null } = {}) {
  const doc = glyph.ownerDocument;
  if (thumbnail) {
    let image = glyph.querySelector('.helios-document-glyph__thumbnail');
    if (!image) {
      image = createElement(doc, 'img', { class: 'helios-document-glyph__thumbnail', alt: '', draggable: false });
      glyph.replaceChildren(image);
    }
    if (image.getAttribute('src') !== thumbnail) image.src = thumbnail;
    glyph.dataset.icon = '';
    return;
  }
  const iconName = documentIconName(name, icons);
  let svg = glyph.querySelector('.helios-icon');
  if (!svg) {
    svg = icon(iconName, { icons, document: doc });
    svg.classList.add('helios-document-glyph__icon');
    // The drawing is wider than tall: it covers the box instead of standing in a square.
    svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    glyph.replaceChildren(svg);
  } else {
    setIcon(svg, iconName, { icons });
  }
  glyph.dataset.icon = iconName;
}
