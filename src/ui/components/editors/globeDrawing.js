/**
 * The two drawings of the direction globe: a sphere lit from the edited
 * direction, with an arrow from the light source; and a glass sphere with a
 * signed axis through it.
 *
 * Both are SVG, built once. `update(vector)` changes a small number of
 * attributes. Every colour is a token, and the shade of a facet is a mix of
 * two tokens, so a drawing follows the theme with no code.
 *
 * Specification: docs/ui/spec/10_editors.md, section 2, "The drawing".
 */

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

const round = (value) => Number(value.toFixed(3));
const degrees = (radians) => (radians * 180) / Math.PI;

const token = (name) => `var(--helios-ui-${name})`;
// A mix of two tokens: `percent` of the second.
const mix = (first, second, percent) => `color-mix(in srgb, ${token(first)}, ${token(second)} ${percent}%)`;
// The shade of a facet of a solid, from 0 (away from the light) to 1.
const shadeOf = (level) => Math.round(100 * Math.min(1, Math.max(0, level)));
const solid = (percent) => mix('globe-solid-dark', 'globe-solid-light', percent);

/**
 * Creates an SVG element.
 * @param {Document} doc
 * @param {string} tag
 * @param {Record<string, string | number>} [attributes]
 * @param {Record<string, string>} [style] - Properties that take a token: `fill`, `stroke`, `stop-color`.
 * @returns {SVGElement}
 */
export function svgElement(doc, tag, attributes = {}, style = null) {
  const element = doc.createElementNS(SVG_NAMESPACE, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  for (const [name, value] of Object.entries(style ?? {})) element.style.setProperty(name, value);
  return element;
}

// Paints a facet, touching the page only when its shade changed.
function paint(facet, percent, alsoStroke = false) {
  if (facet.heliosShade === percent) return;
  facet.heliosShade = percent;
  const color = solid(percent);
  facet.style.fill = color;
  if (alsoStroke) facet.style.stroke = color;
}

// An arrow in three solids: a foot, a shaft and a cone. Each is a ring of
// facets projected orthographically and shaded per facet. Its foot is at the
// light source; the cone points at the centre.
function createArrow(svg) {
  const group = svg('g', { class: 'helios-direction-globe__arrow' });
  const sides = 16;
  const circle = Array.from({ length: sides }, (unused, index) => {
    const angle = (2 * Math.PI * index) / sides;
    return [Math.cos(angle), Math.sin(angle)];
  });
  const pieces = [[0, 3.5, 5, 5], [3.5, 26, 2.1, 2.1], [26, 40, 6.4, 0]].map(([start, end, r0, r1]) => {
    const body = svg('g');
    const faces = circle.map(() => svg('polygon'));
    const cap = svg('ellipse', { class: 'helios-direction-globe__arrow-cap' });
    body.append(...faces, cap);
    return { body, faces, cap, start, end, r0, r1 };
  });
  function update(sourceX, sourceY, sourceZ) {
    // The value is the direction from the surface toward the source. Light travels the other way.
    const x = -sourceX;
    const y = -sourceY;
    const z = -sourceZ;
    const planar = Math.hypot(x, y);
    const angle = Math.atan2(-y, x);
    group.setAttribute('transform', `translate(${round(50 + 40 * sourceX)} ${round(50 - 40 * sourceY)}) rotate(${round(degrees(angle))})`);
    const front = z >= 0;
    // The solids are drawn from back to front.
    const order = front ? pieces : [...pieces].reverse();
    if (group.firstChild !== order[0].body) group.replaceChildren(...order.map((piece) => piece.body));
    for (const { faces, cap, start, end, r0, r1 } of pieces) {
      const vertex = (t, r, [c, s]) => `${round(t * planar + r * z * c)},${round(r * s)}`;
      const slope = (r0 - r1) / (end - start);
      for (let index = 0; index < sides; index += 1) {
        const a = circle[index];
        const b = circle[(index + 1) % sides];
        const mid = ((index + 0.5) * 2 * Math.PI) / sides;
        const c = Math.cos(mid);
        const s = Math.sin(mid);
        const depth = -c * planar + slope * z;
        const facet = faces[index];
        const hidden = depth < 0;
        if (facet.heliosHidden !== hidden) {
          facet.heliosHidden = hidden;
          facet.style.display = hidden ? 'none' : '';
        }
        if (hidden) continue;
        const radial = c * z + slope * planar;
        const nx = radial * Math.cos(angle) - s * Math.sin(angle);
        const ny = radial * Math.sin(angle) + s * Math.cos(angle);
        paint(facet, shadeOf((-0.45 * nx - 0.55 * ny + 0.7 * depth) / Math.hypot(1, slope)));
        facet.setAttribute('points', [vertex(start, r0, a), vertex(start, r0, b), vertex(end, r1, b), vertex(end, r1, a)].join(' '));
      }
      const r = front ? r1 : r0;
      cap.setAttribute('cx', round((front ? end : start) * planar));
      cap.setAttribute('rx', round(Math.abs(z) * r));
      cap.setAttribute('ry', r);
    }
  }
  return { group, update };
}

/**
 * Draws the globe of a light: a sphere lit from the direction, two reference
 * ellipses, and an arrow from the source toward the centre.
 * @param {SVGSVGElement} diagram - An empty `<svg viewBox="0 0 100 100">`.
 * @param {string} id - A prefix for the ids of the gradients and filters, unique on the page.
 * @returns {{ update(vector: readonly number[]): void }}
 */
export function createLightGlobe(diagram, id) {
  const doc = diagram.ownerDocument;
  const svg = (tag, attributes, style) => svgElement(doc, tag, attributes, style);
  const defs = svg('defs');
  // A hemisphere as the height map of the lighting. Sampling angles evenly
  // gives the steep silhouette more stops than the shallow centre.
  const height = svg('radialGradient', { id: `${id}-height` });
  for (let index = 0; index <= 48; index += 1) {
    const angle = (Math.PI * index) / 96;
    height.append(svg('stop', { offset: Math.sin(angle), 'stop-opacity': Math.cos(angle) }));
  }
  const filter = svg('filter', {
    id: `${id}-light`, filterUnits: 'userSpaceOnUse', x: 5, y: 5, width: 90, height: 90, 'color-interpolation-filters': 'sRGB',
  });
  const diffuse = svg('feDiffuseLighting', { in: 'SourceAlpha', surfaceScale: 42 });
  const light = svg('feDistantLight');
  diffuse.append(light);
  // The height map is softened before the light is tinted; the arrow, the
  // reference ellipses and the rim stay sharp above the surface.
  filter.append(
    diffuse,
    svg('feGaussianBlur', { stdDeviation: 1.4 }),
    svg('feColorMatrix', { type: 'luminanceToAlpha', result: 'intensity' }),
    svg('feFlood', { class: 'helios-direction-globe__tint' }),
    svg('feComposite', { in2: 'intensity', operator: 'in' }),
  );
  const sphere = { cx: 50, cy: 50, r: 42 };
  const clip = svg('clipPath', { id: `${id}-clip` });
  clip.append(svg('circle', sphere));
  defs.append(height, filter, clip);
  const shell = svg('circle', { ...sphere, class: 'helios-direction-globe__shell' });
  const lit = svg('g', { 'clip-path': `url(#${id}-clip)`, class: 'helios-direction-globe__lit' });
  lit.append(svg('circle', { ...sphere, fill: `url(#${id}-height)`, filter: `url(#${id}-light)` }));
  const grid = svg('g', { class: 'helios-direction-globe__grid' });
  grid.append(svg('ellipse', { cx: 50, cy: 50, rx: 41, ry: 11 }), svg('ellipse', { cx: 50, cy: 50, rx: 14, ry: 41 }));
  const arrow = createArrow(svg);
  const rim = svg('circle', { ...sphere, class: 'helios-direction-globe__rim' });
  let behind = null;
  return {
    update([x, y, z]) {
      light.setAttribute('azimuth', round(degrees(Math.atan2(-y, x))));
      light.setAttribute('elevation', round(degrees(Math.atan2(z, Math.hypot(x, y)))));
      const back = z < 0;
      if (behind !== back) {
        behind = back;
        // A light behind the sphere is drawn behind it.
        diagram.replaceChildren(defs, ...(back ? [arrow.group, shell, lit, grid] : [shell, lit, grid, arrow.group]), rim);
      }
      arrow.update(x, y, z);
    },
  };
}

// A fixed view of a reference sphere: the visible part of each parallel and
// meridian of a tilted grid, projected once.
function createContours(svg, radius) {
  const grid = svg('g', { class: 'helios-direction-globe__contours' });
  const tilt = 0.32;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  function contour(at, start, end, steps) {
    const path = [];
    let previous;
    const add = (command, point) => path.push(`${command}${round(point[0])} ${round(point[1])}`);
    for (let index = 0; index <= steps; index += 1) {
      const [lat, lon] = at(start + ((end - start) * index) / steps);
      const x = Math.cos(lat) * Math.sin(lon);
      const latY = Math.sin(lat);
      const lonZ = Math.cos(lat) * Math.cos(lon);
      const y = ct * latY - st * lonZ;
      const z = st * latY + ct * lonZ;
      const point = [50 + radius * x, 50 - radius * y, z];
      if (previous && (z >= 0) !== (previous[2] >= 0)) {
        const t = previous[2] / (previous[2] - z);
        const before = previous;
        add(z >= 0 ? 'M' : 'L', point.map((value, part) => before[part] + t * (value - before[part])));
      }
      if (z >= 0) add(previous ? 'L' : 'M', point);
      previous = point;
    }
    grid.append(svg('path', { d: path.join(' ') }));
  }
  for (const lat of [-0.63, 0, 0.63]) contour((lon) => [lat, lon], -Math.PI, Math.PI, 84);
  for (const lon of [-1.18, -0.45, 0.28, 1.01]) contour((lat) => [lat, lon], -Math.PI / 2, Math.PI / 2, 42);
  return grid;
}

/**
 * Draws the globe of a signed axis: a glass sphere with a fixed grid, and an
 * axle through its centre. The positive end is an arrowhead, the negative
 * end a socketed cap; each has `data-sign` and `data-back`.
 * @param {SVGSVGElement} diagram - An empty `<svg viewBox="0 0 100 100">`.
 * @param {string} id - A prefix for ids, unique on the page.
 * @returns {{ update(vector: readonly number[]): void }}
 */
export function createAxisGlobe(diagram, id) {
  const doc = diagram.ownerDocument;
  const svg = (tag, attributes, style) => svgElement(doc, tag, attributes, style);
  const defs = svg('defs');
  function gradient(label, type, geometry, stops) {
    const name = `${id}-${label}`;
    const element = svg(type, { id: name, ...geometry });
    for (const [offset, color, alpha = 1] of stops) element.append(svg('stop', { offset, 'stop-opacity': alpha }, { 'stop-color': color }));
    defs.append(element);
    return `url(#${name})`;
  }
  const dark = (percent) => mix('bg-solid', 'globe-rim', percent);
  const bright = (percent) => mix('globe-rim', 'globe-light', percent);
  const glass = gradient('glass', 'radialGradient', { cx: '.31', cy: '.24', r: '.8' }, [
    [0, bright(20), 0.83], [0.27, dark(50), 0.78], [0.6, dark(22), 0.8], [0.87, dark(8), 0.89], [1, dark(30), 0.86],
  ]);
  const edge = gradient('rim', 'linearGradient', { x1: '.10', y1: '.12', x2: '.83', y2: '.94' }, [
    [0, bright(55)], [0.42, bright(0)], [0.8, dark(20)], [1, dark(75)],
  ]);
  const metal = gradient('metal', 'linearGradient', { x1: 0, y1: 0, x2: 0, y2: 1 }, [
    [0, dark(22)], [0.18, bright(0)], [0.36, bright(75)], [0.54, bright(25)], [0.82, dark(60)], [1, dark(22)],
  ]);
  const collarMetal = gradient('collar', 'linearGradient', { x1: 0, y1: 0, x2: 0, y2: 1 }, [
    [0, dark(30)], [0.21, bright(0)], [0.37, bright(75)], [0.65, dark(88)], [1, dark(20)],
  ]);
  const shell = svg('circle', { cx: 50, cy: 50, r: 33, fill: glass, class: 'helios-direction-globe__glass' });
  const grid = createContours(svg, 33);
  const rim = svg('circle', { cx: 50, cy: 50, r: 33, fill: 'none', stroke: edge, 'stroke-width': 0.9, class: 'helios-direction-globe__edge' });
  const axle = svg('path', { id: `${id}-axle`, fill: metal });
  const clip = svg('clipPath', { id: `${id}-glass-clip` });
  clip.append(svg('circle', { cx: 50, cy: 50, r: 33 }));
  defs.append(clip);
  // The far end and the axle show through the glass at reduced opacity. Using
  // their live geometry keeps their shading and their outline.
  const through = svg('g', { 'clip-path': `url(#${id}-glass-clip)` });
  const farImage = svg('use', { opacity: 0.42 });
  through.append(farImage, svg('use', { href: `#${id}-axle`, opacity: 0.28 }));
  // A cylinder seen orthographically has an elliptical end and an outline of
  // constant width. Its end collapses to a straight edge at the equator.
  const cylinder = (a, b, r, z) => {
    const arc = `A${round(Math.abs(z) * r)} ${r} 0 0 1 `;
    return `M${a} ${-r}H${b}${arc}${b} ${r}H${a}${arc}${a} ${-r}Z`;
  };
  const sides = 6;
  const ring = Array.from({ length: sides }, (unused, index) => {
    const angle = (2 * Math.PI * (index + 0.25)) / sides;
    return [Math.cos(angle), Math.sin(angle)];
  });
  const ends = [1, -1].map((sign) => {
    const group = svg('g', { id: `${id}-end-${sign === 1 ? 'positive' : 'negative'}`, class: 'helios-direction-globe__end', 'data-sign': sign });
    const sleeve = svg('path', { fill: metal });
    const collar = svg('path', { fill: collarMetal });
    const face = svg('ellipse', {}, { fill: sign === 1 ? solid(40) : bright(15) });
    group.append(sleeve, collar, face);
    const tip = svg('g', { class: 'helios-direction-globe__tip' });
    const underside = svg('path', { 'stroke-width': 0.6 }, { fill: solid(60), stroke: solid(90) });
    const facets = ring.map(() => svg('polygon', { class: 'helios-direction-globe__tip-facet' }));
    if (sign === 1) {
      tip.append(underside, ...facets);
      group.append(tip);
    }
    const cap = svg('g', { class: 'helios-direction-globe__cap' });
    const socket = svg('ellipse', { 'stroke-width': 0.7 }, { fill: dark(22), stroke: bright(65) });
    const slot = svg('line', { 'stroke-width': 1, 'stroke-linecap': 'round' }, { stroke: bright(40) });
    if (sign === -1) {
      cap.append(socket, slot);
      group.append(cap);
    }
    return { sign, group, sleeve, collar, face, tip, underside, facets, cap, socket, slot };
  });
  let nearSign = 0;
  return {
    update([x, y, z]) {
      const planar = Math.hypot(x, y);
      const azimuth = Math.atan2(-y, x);
      const place = (angle) => `translate(50 50) rotate(${round(degrees(angle))})`;
      const along = (t) => round(t * planar);
      axle.setAttribute('transform', place(azimuth));
      axle.setAttribute('d', cylinder(along(-33), along(33), 2.75, z));
      for (const { sign, group, sleeve, collar, face, tip, underside, facets, cap, socket, slot } of ends) {
        const depth = sign * z;
        const angle = sign === 1 ? azimuth : azimuth + Math.PI;
        group.setAttribute('transform', place(angle));
        group.setAttribute('data-back', String(sign === 1 ? z < 0 : z >= 0));
        sleeve.setAttribute('d', cylinder(along(31), along(38), 2.6, depth));
        const end = sign === 1 ? 38 : 44;
        const radius = sign === 1 ? 5.8 : 5.3;
        collar.setAttribute('d', cylinder(along(36), along(end), radius, depth));
        face.setAttribute('cx', along(depth >= 0 ? end : 36));
        face.setAttribute('rx', round(Math.abs(depth) * radius));
        face.setAttribute('ry', radius);
        if (sign < 0) {
          cap.style.display = depth <= 0 ? 'none' : '';
          socket.setAttribute('cx', along(end));
          socket.setAttribute('rx', round(Math.abs(depth) * 3.7));
          socket.setAttribute('ry', 3.7);
          slot.setAttribute('x1', round(along(end) - 1.4 * depth));
          slot.setAttribute('x2', round(along(end) + 1.4 * depth));
          slot.setAttribute('y1', 1.55);
          slot.setAttribute('y2', -1.55);
          continue;
        }
        // A hexagonal arrowhead keeps its facets in view head-on and in profile.
        const slope = 7.6 / 11;
        const base = ([c, s]) => `${round(38 * planar + 7.6 * depth * c)},${round(7.6 * s)}`;
        underside.style.display = depth < 0 ? '' : 'none';
        if (depth < 0) {
          underside.setAttribute('d', `M${ring.map(base).join(' L')}Z`);
          if (group.firstChild !== tip) group.prepend(tip);
        } else if (group.lastChild !== tip) {
          group.append(tip);
        }
        for (let index = 0; index < sides; index += 1) {
          const a = ring[index];
          const b = ring[(index + 1) % sides];
          const c = (a[0] + b[0]) / 2;
          const s = (a[1] + b[1]) / 2;
          const facing = -c * planar + slope * depth;
          const facet = facets[index];
          facet.style.display = facing < 0 ? 'none' : '';
          if (facing < 0) continue;
          const radial = c * depth + slope * planar;
          const nx = radial * Math.cos(angle) - s * Math.sin(angle);
          const ny = radial * Math.sin(angle) + s * Math.cos(angle);
          paint(facet, shadeOf((-0.38 * nx - 0.64 * ny + 0.65 * facing) / Math.hypot(c, s, slope)), true);
          facet.setAttribute('points', `${base(a)} ${base(b)} ${along(49)},0`);
        }
      }
      // The near end is drawn last, above the glass.
      const sign = z >= 0 ? 1 : -1;
      if (nearSign !== sign) {
        nearSign = sign;
        const [near, far] = sign === 1 ? ends : [ends[1], ends[0]];
        farImage.setAttribute('href', `#${far.group.id}`);
        diagram.replaceChildren(defs, far.group, axle, shell, through, grid, rim, near.group);
      }
    },
  };
}
