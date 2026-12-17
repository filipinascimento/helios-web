/**
 * Icons: path data for a 24 by 24 view box, drawn with a stroke of the
 * current colour. An icon that needs more is a list of shapes: each is path
 * data, or `{ d, fill?, strokeWidth?, dash? }` for a shape that is filled,
 * has a stroke of its own width, or is dashed.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 14, and
 * docs/ui/spec/08_bars_and_tools.md, section 4, note 6 (the tool icons).
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * @typedef {object} IconShape
 * @property {string} d - Path data.
 * @property {boolean} [fill] - Filled with the current colour, without a stroke.
 * @property {number} [strokeWidth] - The width of the stroke, when it is not the icon's.
 * @property {string} [dash] - A dash pattern: `'3 3'`.
 * @property {number} [opacity] - The opacity of the shape, from 0 to 1, when it is not 1.
 */

/** An icon: path data, or a list of shapes. @typedef {string | ReadonlyArray<string | IconShape>} IconData */

// The marks the two edit tools share: at the lower right, a plus to add and a minus to remove.
const ADD_BADGE = 'M14.5 18h7M18 14.5v7';
const REMOVE_BADGE = 'M14.5 18h7';
const NODE_GLYPH = 'M14.75 9.5a5.75 5.75 0 1 1-11.5 0 5.75 5.75 0 0 1 11.5 0';
const EDGE_GLYPH = 'M7 13.5l5.5-6.2M16.5 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M8 15.3a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0';

// The glyphs of the documents: a small network drawn in a box of 40 by 32, its lines and its dots, placed in the
// middle of the 24 by 24 box (scale 0.6). docs/ui/spec/13_shell_and_documents.md, section 7, rule 3.
const GLYPH_SCALE = 0.6;
const GLYPH_TOP = 2.4;
const glyphPoint = ([x, y]) => [Math.round(x * GLYPH_SCALE * 100) / 100, Math.round((y * GLYPH_SCALE + GLYPH_TOP) * 100) / 100];
function glyphEdges(points, edges) {
  return edges.map(([a, b]) => `M${points[a][0]} ${points[a][1]}L${points[b][0]} ${points[b][1]}`).join('');
}

function glyphDots(points, size = 2.2) {
  const radius = Math.round(size * GLYPH_SCALE * 100) / 100;
  return points.map(([x, y]) => `M${Math.round((x - radius) * 100) / 100} ${y}a${radius} ${radius} 0 1 0 ${radius * 2} 0a${radius} ${radius} 0 1 0 ${-radius * 2} 0`).join('');
}

/* @__NO_SIDE_EFFECTS__ */
function networkGlyph(nodes, edges) {
  const points = nodes.map(glyphPoint);
  return Object.freeze([
    Object.freeze({ d: glyphEdges(points, edges), strokeWidth: Math.round(1.2 * GLYPH_SCALE * 100) / 100, opacity: 0.62 }),
    Object.freeze({ d: glyphDots(points), fill: true }),
  ]);
}

// At picker size the space between communities matters more than individual edges.
/* @__NO_SIDE_EFFECTS__ */
function blockModelGlyph() {
  const groups = [
    [[7, 5], [13, -1], [20, 1], [16, 8], [10, 12]],
    [[2, 25], [9, 20], [8, 27], [16, 28], [11, 33]],
    [[29, 11], [37, 14], [31, 18], [25, 20], [34, 25]],
  ];
  const centers = [[13, 5], [9, 27], [31, 18]].map(glyphPoint);
  const within = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]];
  const links = groups.map((group) => glyphEdges(group.map(glyphPoint), within));
  const points = groups.flat().map(glyphPoint);
  return Object.freeze([
    Object.freeze({ d: glyphDots(centers, 8.9), fill: true, opacity: 0.16 }),
    Object.freeze({ d: glyphEdges(points, [[2, 10], [8, 13]]), strokeWidth: 0.66, opacity: 0.48 }),
    Object.freeze({ d: links.join(''), strokeWidth: 0.73, opacity: 0.69 }),
    Object.freeze({ d: glyphDots(points), fill: true }),
  ]);
}

/** The built-in icons, by name: path data, or a list of shapes. */
export const ICON_PATHS = Object.freeze({
  // Mapping tabs
  nodes: 'M9 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0m12-6a3 3 0 1 0-6 0 3 3 0 0 0 6 0m-1 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0',
  edges: 'M6 17 17 6M7 19a2 2 0 1 0-4 0 2 2 0 0 0 4 0M21 5a2 2 0 1 0-4 0 2 2 0 0 0 4 0',
  labels: 'M3 6h12M9 6v13m5-6h7m-3.5 0v6',
  density: 'M3 16c0-4 3-5 5-8s5-5 8-4 6 6 5 10-5 7-10 7-8-1-8-5zm5-1c0-2 2-3 3-5s4-3 5-1 1 5-1 7-7 2-7-1z',
  legends: 'M3 5h3v3H3zM10 6.5h11M3 11h3v3H3zM10 12.5h11M3 17h3v3H3zM10 18.5h11',
  // Workspace and data tabs
  attributes: 'M3 4h18v16H3zM3 9h18M8 9v11M14 9v11',
  overview: 'M3 5h18v14H3zM3 10h18M9 10v9',
  import: 'M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6',
  history: 'M4 11a8 8 0 1 1 1 6M3 5v6h6m3-5v6l4 3',
  network: 'M3 5c0-3 18-3 18 0s-18 3-18 0v13c0 4 18 4 18 0V5M3 11c0 4 18 4 18 0',
  // Inspect tabs
  inspector: 'M15 9a6 6 0 1 1-12 0 6 6 0 1 1 12 0m-2 5 8 7',
  selection: 'M4 3l5 17 3-7 7-3z',
  filters: 'M3 4h18l-7 9v7l-4-2v-5z',
  interaction: 'M4 8h16m-7 8h7M4 16h3m4-8a2 2 0 1 0-4 0 2 2 0 0 0 4 0m2 8a2 2 0 1 0-4 0 2 2 0 0 0 4 0',
  // Layout and scene tabs
  layout: 'M5 12a7 7 0 1 1 2 5M3 7v5h5',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 0-8 0 4 4 0 0 0 8 0',
  'scene-tab': 'M3 4h18v16H3zM6 16l5-5 3 3 2-2 3 4',
  rendering: 'M3 7h8m4 0h6M3 17h2m4 0h12M11 4v6m-5 4v6',
  // Export tab
  figure: 'M3 3h18v18H3zM5 17l5-6 4 4 2-3 3 5',
  // Panel chrome
  panel: 'M3 4h18v16H3zM3 9h18',
  detach: 'M13 4h7v7 M20 4l-10 10 M9 5H4v15h15v-5',
  pin: 'M8 3h8l-1 6 3 4v2H6v-2l3-4z M12 15v6',
  'sheet-height': 'M12 3v18M7.5 7.5 12 3l4.5 4.5M7.5 16.5 12 21l4.5-4.5',
  'resize-grip': 'M22 8 8 22M22 16l-6 6',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12.5l4.5 4.5L19 7',
  'chevron-down': 'M6 9l6 6 6-6',
  'chevron-up': 'M6 15l6-6 6 6',
  'chevron-right': 'M9 6l6 6-6 6',
  'chevron-left': 'M15 6l-6 6 6 6',
  more: 'M6 12a1 1 0 1 0-2 0 1 1 0 0 0 2 0m7 0a1 1 0 1 0-2 0 1 1 0 0 0 2 0m7 0a1 1 0 1 0-2 0 1 1 0 0 0 2 0',
  reset: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5',
  refresh: 'M20 12a8 8 0 1 1-2.5-5.8M20 4v5h-5',
  'split-ends': 'M8 12h8M5 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM19 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM9 4H3v3M15 20h6v-3',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0m-1.5 4.5L20 20',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  dice: Object.freeze([
    'M6 2.5h12A3.5 3.5 0 0 1 21.5 6v12a3.5 3.5 0 0 1-3.5 3.5H6A3.5 3.5 0 0 1 2.5 18V6A3.5 3.5 0 0 1 6 2.5Z',
    Object.freeze({ d: 'M7.5 7.5h.01M16.5 7.5h.01M12 12h.01M7.5 16.5h.01M16.5 16.5h.01', strokeWidth: 3.2 }),
  ]),
  // Rail
  workspace: 'M3 11 12 3l9 8 M5 10v11h5v-7h4v7h5V10',
  data: 'M3 5c0-3 18-3 18 0s-18 3-18 0v13c0 4 18 4 18 0V5M3 11c0 4 18 4 18 0',
  inspect: 'M4 4l4 16 3-7 7-3z M16 17l4 4',
  analyze: 'M3 20h18M6 17v-5M12 17V6M18 17v-8',
  mapping: 'M4 17h16M4 7h16M8 4v6M16 14v6',
  'layout-run': 'M5 17c-3-8 5-16 11-11l3 3M19 4v5h-5M20 16c-2 6-11 7-14 2',
  scene: 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',
  export: 'M12 15V3m-4 4 4-4 4 4M4 13v7h16v-7',
  // The navigation rail and the status bar
  save: 'M5 3h12l3 3v15H4V3zM8 3v6h8V3M8 20v-7h8v7',
  arrange: 'M3 4h18v16H3zM9 4v16m5-7h7',
  'open-network': 'M3 9V5h7l2 2h8v3M3 11h19l-3 9H3z',
  'save-network': 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  // Canvas tools
  pointer: 'm5 3 14 10-7 1-3 7Z',
  'move-nodes': Object.freeze([
    Object.freeze({ d: 'M9.5 10a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0', strokeWidth: 1.6 }),
    Object.freeze({
      d: 'M9.24 6.85A1.25 1.25 0 0 1 8.26 4.55C10.56 3.57 15.3 2.4 16.8 4.4L19.2 7.6C20.8 9.7 21.7 11.9 21.8 14.1Q21.8 14.7 21.4 15.1L17.9 18.6Q17.4 19.1 16.7 19C15.6 18.9 14.5 18.7 13.2 18.2C11 17.3 8 16.9 5.17 15.99A1.35 1.35 0 0 1 5.81 13.37C8.5 14 12 14.6 13.9 14.78Q15.3 14.9 15.45 13.85C14.7 12.6 15 10.6 16.75 9.85L15.3 7.9C14.3 6.5 12.9 5.5 11.4 6Z',
      fill: true,
    }),
    Object.freeze({ d: 'M22.6 16.3 18.9 20', strokeWidth: 1.5 }),
  ]),
  lasso: 'M8 16c-3-1-5-3-5-6 0-4 4-6 9-6s9 3 9 7-4 7-10 7c-3 0-5-1-5-3 0-1 1-2 2-2 3 0 3 4 2 6l-2 3',
  rectangle: Object.freeze([Object.freeze({ d: 'M4.5 5h15a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z', dash: '3 3' })]),
  'delete-selection': 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  'add-node': `${NODE_GLYPH}${ADD_BADGE}`,
  'remove-node': `${NODE_GLYPH}${REMOVE_BADGE}`,
  'add-edge': `${EDGE_GLYPH}${ADD_BADGE}`,
  'remove-edge': `${EDGE_GLYPH}${REMOVE_BADGE}`,
  // The Helios mark: a network of four nodes beside the letter H. Its shapes are filled, so it follows the colour of the text.
  helios: Object.freeze([
    Object.freeze({ d: 'M9.8 13.24 4.96 4.12', strokeWidth: 1.28 }),
    Object.freeze({ d: 'M9.8 13.24 2.48 19.28', strokeWidth: 0.88 }),
    Object.freeze({ d: 'M11.16 14.32 19.28 19.8', strokeWidth: 1.2 }),
    Object.freeze({
      d: 'M5.64 13.24a4.16 4.16 0 1 0 8.32 0a4.16 4.16 0 1 0-8.32 0M2.64 4.12a2.32 2.32 0 1 0 4.64 0a2.32 2.32 0 1 0-4.64 0M16.88 19.72a2.32 2.32 0 1 0 4.64 0a2.32 2.32 0 1 0-4.64 0M1.4 19.12a1.08 1.08 0 1 0 2.16 0a1.08 1.08 0 1 0-2.16 0M14.68 13.24a4.88 4.88 0 1 1-4.88-4.88v-1.36a6.24 6.24 0 1 0 6.24 6.24h-1.36ZM21.32 2.16h1.44v11.12h-1.44zM11.24 7h11.48v1.36H11.24zM14.68 2.16h1.36v9.64h-1.36z',
      fill: true,
    }),
  ]),
  fit: 'M3 9V4h5m8 0h5v5m0 7v5h-5M8 21H3v-5',
  pause: Object.freeze([Object.freeze({ d: 'M8 5v14m8-14v14', strokeWidth: 3 })]),
  play: 'M7 4l13 8-13 8z',
  // A flame: heat for a layout that has cooled.
  reheat: 'M12 3c1 4 5.8 6.5 5.8 11.3a5.8 5.8 0 1 1-11.6 0c0-2.6 1.8-4.8 3.7-6.7-.2 2.8.5 3.7 1.7 4.2 1.4-2.6 1.4-5.7.4-8.8Z',
  // The kinds of an attribute on the mapping board: text ("Aa"), number ("#"), category and vector.
  'type-text': 'M2.5 19 7 6l4.5 13M4.2 14h5.6M20.25 12.5V19M20.25 15.75a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0',
  'type-number': 'M9.5 4 7.5 20M16.5 4l-2 16M4.5 9h15M4 15h15',
  'type-category': 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  'type-vector': 'M5 19 19 5M11 5h8v8',
  // The visual channels of the mapping board, `channel-<id>`.
  'channel-color': Object.freeze(['M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0', Object.freeze({ d: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0', fill: true })]),
  'channel-size': 'M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4',
  'channel-width': 'M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4',
  'channel-opacity': Object.freeze(['M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0', Object.freeze({ d: 'M12 4a8 8 0 0 1 0 16z', fill: true })]),
  'channel-shape': 'M12 3l9 9-9 9-9-9z',
  'channel-outline': 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  'channel-outlineColor': Object.freeze([Object.freeze({ d: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0', dash: '2.5 2.5' })]),
  'channel-position': 'M12 3v18M3 12h18M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
  'channel-decoration': 'M3 12h3M9 12h3M15 12h6M17 8l4 4-4 4',
  'channel-weight': 'M7 4h6a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z',
  'channel-style': 'M10 4h8M6 20h8M14 4 10 20',
  // The glyphs of the documents in the document list and the workspace switch. Their colour is the current
  // colour, which the list sets from --helios-ui-document-color.
  'document-topics': networkGlyph(
    [[5, 13], [13, 5], [16, 16], [10, 27], [23, 24], [28, 7], [35, 17]],
    [[0, 1], [0, 2], [1, 2], [2, 3], [3, 4], [2, 4], [2, 5], [4, 6], [5, 6]],
  ),
  'document-club': networkGlyph(
    [[4, 12], [11, 7], [11, 22], [18, 16], [24, 9], [31, 16], [26, 24]],
    [[0, 1], [0, 2], [1, 2], [1, 3], [2, 3], [3, 4], [3, 5], [4, 5], [5, 6], [4, 6]],
  ),
  'document-cast': networkGlyph(
    [[4, 20], [10, 8], [14, 27], [20, 16], [26, 5], [33, 11], [32, 24]],
    [[0, 3], [1, 3], [2, 3], [3, 4], [3, 5], [3, 6], [4, 5], [5, 6]],
  ),
  'model-ws': networkGlyph(
    [[20, 1], [31, 5], [35, 16], [31, 27], [20, 31], [9, 27], [5, 16], [9, 5]],
    [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 0], [7, 3], [5, 1]],
  ),
  'model-ba': networkGlyph(
    [[20, 16], [20, 1], [34, 7], [36, 21], [24, 31], [8, 27], [3, 13], [8, 3]],
    [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [6, 7]],
  ),
  'model-geo': networkGlyph(
    [[4, 11], [13, 3], [15, 16], [7, 26], [22, 30], [32, 21], [30, 8]],
    [[0, 1], [0, 2], [1, 2], [0, 3], [2, 3], [2, 4], [3, 4], [4, 5], [5, 6], [2, 5]],
  ),
  'model-wax': networkGlyph(
    [[3, 22], [11, 30], [15, 17], [6, 4], [28, 2], [36, 11], [26, 14], [33, 29]],
    [[0, 1], [0, 2], [1, 2], [2, 3], [3, 5], [4, 5], [4, 6], [5, 6], [6, 7], [1, 7]],
  ),
  'model-la': networkGlyph(
    [[6, 2], [20, 2], [34, 2], [6, 16], [20, 16], [34, 16], [6, 30], [20, 30], [34, 30]],
    [[0, 1], [1, 2], [3, 4], [4, 5], [6, 7], [7, 8], [0, 3], [3, 6], [1, 4], [4, 7], [2, 5], [5, 8]],
  ),
  'model-sbm': blockModelGlyph(),
  'model-er': networkGlyph(
    [[4, 9], [17, 2], [34, 6], [28, 17], [36, 29], [13, 30], [6, 19]],
    [[0, 1], [0, 3], [1, 4], [2, 3], [2, 6], [3, 5], [4, 5], [5, 6], [1, 5]],
  ),
  'document-network': networkGlyph(
    [[4, 15], [13, 6], [17, 19], [26, 27], [31, 9]],
    [[0, 1], [1, 2], [0, 2], [2, 3], [2, 4], [3, 4]],
  ),
});

/**
 * The data of an icon name, looking in a registry's `icons` collection
 * first. An unknown name gives the `panel` icon.
 * @param {string} name
 * @param {{ get(name: string): IconData | undefined } | null} [icons]
 * @returns {IconData}
 */
function iconData(name, icons) {
  return icons?.get?.(name) ?? ICON_PATHS[name] ?? ICON_PATHS.panel;
}

/**
 * The shapes of an icon: one for an icon that is path data.
 * @param {string} name
 * @param {{ get(name: string): IconData | undefined } | null} [icons]
 * @returns {IconShape[]}
 */
export function iconShapes(name, icons = null) {
  const data = iconData(name, icons);
  return (Array.isArray(data) ? data : [data]).map((shape) => (typeof shape === 'string' ? { d: shape } : shape));
}

/**
 * Returns the path data of an icon name, looking in a registry's `icons`
 * collection first. An unknown name gives the `panel` icon. For an icon of
 * several shapes it is the path data of all of them, one after the other.
 * @param {string} name
 * @param {{ get(name: string): IconData | undefined } | null} [icons]
 * @returns {string}
 */
export function iconPath(name, icons = null) {
  const data = iconData(name, icons);
  return typeof data === 'string' ? data : iconShapes(name, icons).map((shape) => shape.d).join('');
}

/**
 * Whether an icon name is known.
 * @param {string} name
 * @param {{ has(name: string): boolean } | null} [icons]
 * @returns {boolean}
 */
export function hasIcon(name, icons = null) {
  return Boolean(icons?.has?.(name)) || Object.hasOwn(ICON_PATHS, name);
}

// Makes the paths of an icon element those of the shapes: a path is kept, added or removed.
function draw(svg, shapes) {
  const doc = svg.ownerDocument;
  while (svg.childElementCount > shapes.length) svg.lastElementChild.remove();
  shapes.forEach((shape, index) => {
    const path = svg.children[index] ?? svg.appendChild(doc.createElementNS(SVG_NS, 'path'));
    path.setAttribute('d', shape.d);
    if (shape.fill) {
      path.setAttribute('fill', 'currentColor');
      path.setAttribute('stroke', 'none');
    } else {
      path.removeAttribute('fill');
      path.removeAttribute('stroke');
    }
    if (shape.strokeWidth) path.setAttribute('stroke-width', String(shape.strokeWidth));
    else path.removeAttribute('stroke-width');
    if (shape.dash) path.setAttribute('stroke-dasharray', shape.dash);
    else path.removeAttribute('stroke-dasharray');
    if (shape.opacity != null) path.setAttribute('opacity', String(shape.opacity));
    else path.removeAttribute('opacity');
  });
}

/**
 * Creates an icon element: `<svg class="helios-icon" aria-hidden="true">`.
 * @param {string} name - An icon name. An unknown name draws the `panel` icon.
 * @param {{ icons?: { get(name: string): IconData | undefined } | null, document?: Document, path?: string }} [options] - `path` draws custom path data in place of a named icon.
 * @returns {SVGSVGElement}
 */
export function icon(name, { icons = null, document: doc = globalThis.document, path = null } = {}) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'helios-icon');
  svg.dataset.icon = name;
  draw(svg, path ? [{ d: path }] : iconShapes(name, icons));
  return svg;
}

/**
 * Changes the icon an element made by `icon()` draws.
 * @param {SVGSVGElement} svg
 * @param {string} name
 * @param {{ icons?: { get(name: string): IconData | undefined } | null, path?: string }} [options]
 */
export function setIcon(svg, name, { icons = null, path = null } = {}) {
  if (svg.dataset.icon === name && !path) return;
  svg.dataset.icon = name;
  draw(svg, path ? [{ d: path }] : iconShapes(name, icons));
}
