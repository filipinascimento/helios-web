import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Mapper,
  DEFAULT_NODE_COLORMAP,
  colormaps,
  colormapToScheme,
  colormapToInterpolator,
  createColormapScale,
  registerColormap,
} from '../src/index.js';

const within = (value, target, delta = 0.05) => Math.abs(value - target) <= delta;

function rgbaInRange(rgba) {
  assert.ok(Array.isArray(rgba));
  assert.ok(rgba.length >= 3);
  rgba.forEach((v) => assert.ok(v >= 0 && v <= 1, `expected component ${v} to be within [0,1]`));
}

test('loads embedded cmasher colormap', () => {
  const colors = colormapToScheme('cmasher_amber', 4);
  assert.equal(colors.length, 4);
  colors.forEach(rgbaInRange);
});

test('default node colormap resolves with CET aliases', () => {
  assert.equal(colormapToInterpolator(DEFAULT_NODE_COLORMAP), colormapToInterpolator('CET: L08-NeonBurst'));
  const colors = colormapToScheme(DEFAULT_NODE_COLORMAP, 5);
  assert.equal(colors.length, 5);
  colors.forEach(rgbaInRange);
});

test('d3 interpolator resolves by name and scales across domain', () => {
  const scale = createColormapScale('interpolateViridis', { domain: [0, 10] });
  const start = scale(0);
  const end = scale(10);
  rgbaInRange(start);
  rgbaInRange(end);
  // interpolateViridis starts with a deep purple and ends near yellow.
  assert.ok(start[0] < end[0], 'expected more red at the end of the scale');
  assert.ok(start[2] > end[2], 'expected less blue at the end of the scale');
});

test('D3 nicknames use the canonical descriptor and prefer continuous ramps', () => {
  for (const [name, descriptor] of Object.entries(colormaps.d3)) {
    const short = name.replace(/^(interpolate|scheme)/, '');
    const expected = colormaps.d3[`interpolate${short}`] ?? descriptor;
    assert.equal(colormapToInterpolator(short), expected.interpolate, name);
    assert.equal(colormapToInterpolator(` D3: ${short.toUpperCase()} `), expected.interpolate);
    assert.equal(colormapToInterpolator(name), descriptor.interpolate);
  }
  assert.deepEqual(colormapToScheme('tableau10', 10), colormapToScheme('schemeTableau10', 10));
  assert.throws(() => colormapToInterpolator('not-a-palette'), /Unknown colormap/);
});

test('a visits mapper accepts viridis and keeps its domain and clamping', () => {
  const mapper = new Mapper();
  const options = { domain: [20, 90], clamp: true };
  mapper.channel('color').from('visits').colormap('viridis', options).done();
  const canonical = createColormapScale('interpolateViridis', options);
  for (const visits of [0, 20, 55, 90, 100]) {
    assert.deepEqual(mapper.mapItem({ visits }).color, canonical(visits));
  }
});

test('continuous colormap can be sampled as categorical scheme', () => {
  const scheme = colormapToScheme(colormaps.d3.interpolatePlasma, 6);
  assert.equal(scheme.length, 6);
  scheme.forEach(rgbaInRange);
});

test('category18 categorical scheme repeats to requested size', () => {
  const scheme = colormapToScheme('category18', 20);
  assert.equal(scheme.length, 20);
  scheme.forEach(rgbaInRange);
  assert.deepEqual(scheme[0], scheme[18]);
  assert.deepEqual(scheme[1], scheme[19]);
});

test('mapper colormap channel maps values to rgba', () => {
  const mapper = new Mapper();
  mapper.channel('color').from('weight').colormap('interpolateMagma', { domain: [0, 1] }).done();
  const mapped = mapper.mapItem({ weight: 0.5 });
  rgbaInRange(mapped.color);
});

test('colormapToInterpolator returns function', () => {
  const interp = colormapToInterpolator('interpolateTurbo');
  const value = interp(0.25);
  rgbaInRange(value);
  assert.ok(within(value[3], 1));
});

test('registerColormap adds a colormap that every function of the module can name, and removes it again', () => {
  const before = Object.keys(colormaps.custom).length;
  // A function is a ramp, taken as it is.
  const heat = (t) => (t < 0.5 ? `rgb(${Math.round(t * 510)}, 0, 0)` : `rgb(255, ${Math.round((t - 0.5) * 510)}, ${Math.round((t - 0.5) * 510)})`);
  const remove = registerColormap('lab:heat', heat);
  assert.equal(typeof remove, 'function');
  assert.deepEqual(Object.keys(colormaps.custom).slice(before), ['lab:heat']);
  const descriptor = colormaps.custom['lab:heat'];
  assert.deepEqual([descriptor.name, descriptor.source, descriptor.isScheme], ['lab:heat', 'custom', false]);

  // By name, without regard to case.
  const scale = createColormapScale('LAB:Heat', { domain: [0, 10] });
  assert.ok(within(scale(0)[0], 0) && within(scale(10)[0], 1) && within(scale(10)[2], 1));
  assert.ok(scale(5)[0] > 0.8 && scale(5)[1] < 0.4, 'the middle of the ramp is red');
  assert.equal(colormapToScheme('lab:heat', 3).length, 3);
  colormapToScheme('lab:heat', 3).forEach(rgbaInRange);

  // A mapper names it like any other.
  const mapper = new Mapper();
  assert.doesNotThrow(() => mapper.registerChannel?.({ name: 'color', type: 'colormap', attributes: ['x'], colormap: 'lab:heat', domain: [0, 1] }));

  // The name is taken: a second colormap needs `replace`, and gives the first one back when it is removed.
  assert.throws(() => registerColormap('lab:heat', ['#00ff00', '#0000ff']), /is the name of a colormap/);
  const removeSecond = registerColormap('Lab:Heat', (t) => `rgb(0, ${Math.round(t * 255)}, 0)`, { replace: true });
  assert.deepEqual(Object.keys(colormaps.custom).slice(before), ['Lab:Heat']);
  assert.ok(within(colormapToInterpolator('lab:heat')(1)[1], 1) && within(colormapToInterpolator('lab:heat')(1)[0], 0));
  removeSecond();
  assert.deepEqual(Object.keys(colormaps.custom).slice(before), ['lab:heat']);
  assert.ok(within(colormapToInterpolator('lab:heat')(0.5)[0], 1) && within(colormapToInterpolator('lab:heat')(0.5)[1], 0));

  remove();
  assert.equal(Object.keys(colormaps.custom).length, before);
  assert.throws(() => colormapToInterpolator('lab:heat'), /Unknown colormap/);
});

test('registerColormap takes a list as a scheme, a descriptor with colors, and refuses what it cannot read', () => {
  const removeList = registerColormap('lab:three', [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  assert.equal(colormaps.custom['lab:three'].isScheme, true);
  assert.deepEqual(colormapToScheme('lab:three', 3).map((color) => color.slice(0, 3)), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  removeList();

  // A list that is a ramp is blended as the lists of `createColormapScale` are: smoothly, from dark to light here.
  const removeDescriptor = registerColormap('lab:ramp', { colors: ['#000', '#888', '#fff'], isScheme: false, source: 'lab' });
  assert.deepEqual([colormaps.custom['lab:ramp'].isScheme, colormaps.custom['lab:ramp'].source], [false, 'lab']);
  const ramp = colormapToInterpolator('lab:ramp');
  assert.ok(ramp(0)[0] < ramp(0.5)[0] && ramp(0.5)[0] < ramp(1)[0]);
  removeDescriptor();

  // A built-in name is in use; `replace` takes its place until it is removed.
  assert.throws(() => registerColormap('interpolateViridis', ['#000', '#fff']), /is the name of a colormap/);
  const viridis = colormapToInterpolator('viridis');
  const removeViridis = registerColormap('interpolateViridis', () => '#ffffff', { replace: true });
  assert.ok(within(colormapToInterpolator('viridis')(0)[2], 1));
  removeViridis();
  assert.equal(colormapToInterpolator('viridis'), viridis);

  assert.throws(() => registerColormap('', ['#000']), TypeError);
  assert.throws(() => registerColormap('lab:nothing', 12), TypeError);
  assert.throws(() => registerColormap('lab:nothing', null), TypeError);
  assert.equal(colormaps.custom['lab:nothing'], undefined);
});
