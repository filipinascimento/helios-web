// A diagram, independent of the running renderer, camera and WASM network.
export const PREVIEW_LIMIT = 500;

// Key samples by node or pair so increasing a probability only adds edges.
function sample(seed, a, b) {
  let x = seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca77);
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Normalized node positions and a bounded sample of the model's links. */
export function modelPreview(id, params) {
  const { seed, rows, columns, blocks, degree } = params;
  const total = id === 'lattice' ? rows * columns : params.nodes;
  let count = Math.min(total, PREVIEW_LIMIT);
  const nodes = [];
  const edges = [];
  const random = (i, j) => sample(seed, i, j);
  const link = (a, b) => {
    nodes[a].degree += 1;
    nodes[b].degree += 1;
    edges.push([a, b]);
  };
  const point = (x, y) => nodes.push({ x, y, degree: 0 });
  const angle = 2 * Math.PI;
  if (id === 'lattice') {
    const scale = Math.min(1, Math.sqrt(PREVIEW_LIMIT / total));
    const w = Math.floor(columns * scale);
    const h = Math.floor(rows * scale);
    count = w * h;
    for (let i = 0; i < count; i += 1) point((i % w) / (w - 1), Math.floor(i / w) / (h - 1));
    for (let i = 0; i < count; i += 1) {
      if ((i + 1) % w) link(i, i + 1);
      else if (params.periodic) link(i, i - w + 1);
      if (i + w < count) link(i, i + w);
      else if (params.periodic) link(i, i % w);
    }
  } else if (id === 'small-world' || id === 'configuration') {
    for (let i = 0; i < count; i += 1) {
      const a = angle * i / count;
      point(0.5 + 0.49 * Math.cos(a), 0.5 + 0.49 * Math.sin(a));
    }
    if (id === 'small-world') {
      for (let i = 0; i < count; i += 1) {
        for (let j = 1; j <= params.neighborLevel; j += 1) {
          const step = random(i, j) < params.rewiringProbability ? 1 + Math.floor(random(i, j + 10) * (count - 1)) : j;
          link(i, (i + step) % count);
        }
      }
    } else {
      // Match stubs in reproducible pairs, one matching per unit of degree.
      for (let j = 0; j < degree; j += 1) {
        const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => random(a, j) - random(b, j));
        for (let i = 1; i < count; i += 2) link(order[i - 1], order[i]);
      }
    }
  } else if (id === 'preferential-attachment') {
    // Each endpoint in the pool represents one chance to attract the next node.
    const pool = [0];
    point(0.5, 0.5);
    for (let i = 1; i < count; i += 1) {
      const a = angle * random(i, 0);
      const radius = 0.48 * Math.sqrt(random(i, 1));
      point(0.5 + radius * Math.cos(a), 0.5 + radius * Math.sin(a));
      const old = pool.length;
      for (let j = 0; j < Math.min(i, params.edgesPerNewNode); j += 1) {
        const target = pool[Math.floor(random(i, j + 2) * old)];
        link(i, target);
        pool.push(i, target);
      }
    }
  } else if (['random-geometric', 'waxman', 'block'].includes(id)) {
    for (let i = 0; i < count; i += 1) {
      const x = random(i, -2);
      const y = random(i, -3);
      if (id === 'block') {
        const a = angle * (i % blocks) / blocks;
        const r = 0.16 * Math.sqrt(y);
        point(0.5 + 0.33 * Math.cos(a) + r * Math.cos(angle * x), 0.5 + 0.33 * Math.sin(a) + r * Math.sin(angle * x));
      } else point(x, y);
    }
    for (let i = 0; i < count; i += 1) {
      // Bound work for dense graphs without changing the sample as sliders move.
      for (let j = 0; j < i; j += 1) {
        if (count > 120 && random(j, i) * count > 120) continue;
        const distance = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
        if (id === 'random-geometric') {
          if (distance <= params.radius) link(i, j);
        } else {
          const probability = id === 'block'
            ? (i % blocks === j % blocks ? params.within : params.between)
            : params.beta * Math.exp(-distance / (params.alpha * Math.SQRT2));
          if (random(i, j) < probability) link(i, j);
        }
      }
    }
  } else return null;
  return { total, nodes, edges };
}

/** Paint in the preview's own coordinates, using the current theme. */
export function drawModel(canvas, { nodes, edges }, id) {
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  const view = canvas.ownerDocument.defaultView;
  const ratio = view.devicePixelRatio;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const style = view.getComputedStyle(canvas);
  const w = Math.min(width - 24, (height - 20) * (id === 'small-world' || id === 'configuration' ? 1.3 : 2));
  const x = (p) => width / 2 + (p.x - 0.5) * w;
  const y = (p) => 10 + p.y * (height - 20);
  ctx.strokeStyle = style.getPropertyValue('--helios-ui-muted');
  ctx.lineWidth = 0.8;
  ctx.globalAlpha = Math.min(0.58, 7 / Math.sqrt(edges.length + 1));
  let batch = 0;
  ctx.beginPath();
  for (const [a, b] of edges) {
    const p = nodes[a];
    const q = nodes[b];
    ctx.moveTo(x(p), y(p));
    if (id === 'lattice' && (Math.abs(p.x - q.x) > 0.6 || Math.abs(p.y - q.y) > 0.6)) {
      ctx.quadraticCurveTo((x(p) + x(q)) / 2 + (p.x === q.x ? 12 : 0), (y(p) + y(q)) / 2 + (p.y === q.y ? 12 : 0), x(q), y(q));
    } else ctx.lineTo(x(q), y(q));
    if (++batch % 64 === 0) {
      ctx.stroke();
      ctx.beginPath();
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = style.color;
  const size = Math.min(3.5, 23 / Math.sqrt(nodes.length));
  for (const p of nodes) {
    const radius = id === 'preferential-attachment' ? Math.min(7, size * 0.65 + Math.sqrt(p.degree) * 0.65) : size;
    ctx.beginPath();
    ctx.arc(x(p), y(p), radius, 0, Math.PI * 2);
    ctx.fill();
  }
}
