// The palette catalogue: docs/ui/spec/10_editors.md, section 1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { colormaps } from '../src/colors/colormaps.js';
import {
  UIRegistry,
  colorListPalette,
  defaultPaletteKey,
  isDivergingPalette,
  paletteBackground,
  paletteCatalog,
  paletteColorToCss,
  paletteColorToValue,
  paletteEntries,
  paletteKey,
  paletteKeyIn,
  paletteLabel,
  paletteMatches,
  palettesOfKind,
  registerPalettes,
} from '../src/ui/index.js';

const entries = paletteEntries(colormaps);

test('the entries of the engine carry key, label, family and kind', () => {
  assert.ok(entries.length > 100, `only ${entries.length} palettes`);
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  assert.equal(byKey.size, entries.length, 'keys are unique');
  const viridis = byKey.get('interpolateViridis');
  assert.deepEqual({ label: viridis.label, family: viridis.family, kind: viridis.kind }, { label: 'Viridis', family: 'd3', kind: 'sequential' });
  assert.equal(byKey.get('interpolateRdBu').kind, 'diverging');
  assert.equal(byKey.get('category18').kind, 'categorical');
  const colors = viridis.colors(12);
  assert.equal(colors.length, 12);
  for (const color of colors) assert.match(color, /^(rgb|#)/);
  assert.equal(viridis.colors().length, 12, 'a strip samples twelve colours');
  // The same colours as a mapper configuration takes them: four numbers from 0 to 1.
  const values = byKey.get('category18').values(18);
  assert.equal(values.length, 18);
  for (const value of values) {
    assert.ok(Array.isArray(value) && value.length === 4 && value.every((part) => part >= 0 && part <= 1));
  }
  assert.equal(paletteColorToCss(values[0]), byKey.get('category18').colors(18)[0]);
  assert.ok(Object.isFrozen(viridis));
});

test('labels drop the prefixes of the engine', () => {
  assert.equal(paletteLabel('interpolateViridis'), 'Viridis');
  assert.equal(paletteLabel('schemeCategory10'), 'Category10');
  assert.equal(paletteLabel('CET_D1'), 'D1');
  assert.equal(paletteLabel('cmasher_fusion'), 'fusion');
  assert.equal(paletteLabel('category18'), 'category18');
});

test('edit-palette-08: a diverging picker offers only diverging palettes, a sequential one no scheme', () => {
  const diverging = palettesOfKind(entries, 'diverging');
  assert.ok(diverging.length >= 25, `only ${diverging.length} diverging palettes`);
  for (const entry of diverging) {
    assert.equal(entry.kind, 'diverging');
    assert.ok(isDivergingPalette(entry.key), entry.key);
  }
  for (const key of ['interpolateRdBu', 'interpolateSpectral', 'cmasher_fusion', 'cmasher_watermelon']) {
    assert.ok(diverging.some((entry) => entry.key === key), key);
  }
  assert.ok(diverging.some((entry) => /^CET_D\d/.test(entry.key)), 'the CET diverging maps');
  assert.ok(!diverging.some((entry) => entry.key === 'interpolateViridis'));

  const sequential = palettesOfKind(entries, 'sequential');
  assert.ok(sequential.length > 0);
  assert.ok(sequential.every((entry) => entry.kind !== 'categorical'));
  assert.ok(sequential.some((entry) => entry.kind === 'diverging'), 'a diverging map is still a colormap');
  const schemes = entries.filter((entry) => entry.kind === 'categorical');
  assert.ok(schemes.length > 0);
  assert.equal(sequential.length + schemes.length, entries.length);

  assert.equal(palettesOfKind(entries, 'categorical').length, entries.length);
  assert.equal(palettesOfKind(entries, 'any').length, entries.length);
  assert.notEqual(palettesOfKind(entries), entries, 'a copy');
});

test('which palettes are diverging', () => {
  assert.equal(isDivergingPalette('interpolateBrBG'), true);
  assert.equal(isDivergingPalette('cmasher_iceburn'), true);
  assert.equal(isDivergingPalette('CET_D13'), true);
  assert.equal(isDivergingPalette('my-Diverging-map'), true);
  assert.equal(isDivergingPalette('interpolateViridis'), false);
  assert.equal(isDivergingPalette('CET_L08-NeonBurst'), false);
  assert.equal(isDivergingPalette(undefined), false);
});

test('the palette a channel starts with', () => {
  assert.equal(defaultPaletteKey('categorical', entries), 'category18');
  assert.equal(defaultPaletteKey('diverging', palettesOfKind(entries, 'diverging')), 'interpolateRdBu');
  assert.equal(defaultPaletteKey('sequential', palettesOfKind(entries, 'sequential')), 'interpolateViridis');
  assert.equal(defaultPaletteKey('any', entries), 'interpolateViridis');
  assert.equal(defaultPaletteKey('sequential', [entries[3]]), entries[3].key, 'the first entry when the usual one is not offered');
  assert.equal(defaultPaletteKey('sequential', []), '');
});

test('a search matches when every word is in the label, the key or the family', () => {
  const rdbu = entries.find((entry) => entry.key === 'interpolateRdBu');
  assert.equal(paletteMatches(rdbu, []), true);
  assert.equal(paletteMatches(rdbu, ['rd', 'bu']), true);
  assert.equal(paletteMatches(rdbu, ['d3', 'rdbu']), true);
  assert.equal(paletteMatches(rdbu, ['interpolate']), true);
  assert.equal(paletteMatches(rdbu, ['rd', 'green']), false);
});

test('the background of a strip', () => {
  assert.equal(paletteBackground([]), 'transparent');
  assert.equal(paletteBackground(['#102030']), '#102030');
  assert.equal(paletteBackground(['#111111', '#222222']), 'linear-gradient(90deg, #111111, #222222)');
  assert.equal(paletteBackground(['#111111', '#222222'], true), 'linear-gradient(90deg, #111111 0% 50%, #222222 50% 100%)');
});

test('a colour of the engine is written as CSS', () => {
  assert.equal(paletteColorToCss([1, 0.5, 0, 1]), 'rgb(255 128 0 / 1)');
  assert.equal(paletteColorToCss([0, 0, 0]), 'rgb(0 0 0 / 1)');
  assert.equal(paletteColorToCss([2, -1, 0.2, 0.25]), 'rgb(255 0 51 / 0.25)');
  assert.equal(paletteColorToCss('#abcdef'), '#abcdef');
});

test('a list of colours is a palette', () => {
  const palette = colorListPalette('current', 'Workspace colors', ['#ef8fa7', [0, 0, 1, 1]]);
  assert.deepEqual({ key: palette.key, label: palette.label, kind: palette.kind }, { key: 'current', label: 'Workspace colors', kind: 'categorical' });
  assert.deepEqual(palette.colors(), ['#ef8fa7', 'rgb(0 0 255 / 1)']);
  const [pink, blue] = palette.values();
  assert.deepEqual([pink.map((part) => Math.round(part * 255)), blue], [[239, 143, 167, 255], [0, 0, 1, 1]]);
  // A copy each time, and text only a browser can read stays as it is.
  blue[0] = 1;
  assert.deepEqual(palette.values()[1], [0, 0, 1, 1]);
  assert.deepEqual(colorListPalette('named', 'Named', ['rebeccapurple']).values(), ['rebeccapurple']);
  assert.deepEqual(paletteColorToValue('#fff'), [1, 1, 1, 1]);
});

test('registerPalettes fills the palettes of a registry, and its remover empties them', () => {
  const registry = new UIRegistry();
  assert.deepEqual(paletteCatalog(registry), []);
  const remove = registerPalettes(colormaps, registry);
  const catalog = paletteCatalog(registry);
  assert.equal(catalog.length, entries.length);
  assert.deepEqual(catalog.map((entry) => entry.key), entries.map((entry) => entry.key), 'in the order of the engine');
  assert.equal(registry.palettes.get('interpolateViridis').label, 'Viridis');
  // A scope's registry sees them and may add its own.
  const child = new UIRegistry({ parent: registry });
  child.palettes.set('lab', colorListPalette('lab', 'Lab', ['#000000', '#ffffff']));
  assert.equal(paletteCatalog(child).length, entries.length + 1);
  assert.equal(paletteCatalog(registry).length, entries.length);
  // Registering again replaces, and does not throw.
  registerPalettes(colormaps, registry)();
  assert.deepEqual(paletteCatalog(registry), []);
  remove();
});

test('paletteKey gives the registered key of an engine nickname, by the engine\'s own resolution', async () => {
  const { colormapKey, registerColormap } = await import('../src/colors/colormaps.js');
  const registry = new UIRegistry();
  assert.equal(paletteKey('viridis', registry), null, 'nothing is registered yet');
  const remove = registerPalettes(colormaps, registry);
  assert.equal(paletteKey('interpolateViridis', registry), 'interpolateViridis', 'a key is its own key');
  for (const name of ['viridis', 'Viridis', 'd3:viridis', 'tableau10', 'rdbu', 'cmasher:amber', 'cet:L08-NeonBurst']) {
    const expected = colormapKey(name);
    assert.ok(expected, `the engine resolves ${name}`);
    assert.equal(paletteKey(name, registry), expected, name);
  }
  assert.equal(paletteKey('viridis', registry), 'interpolateViridis');
  assert.equal(paletteKey('tableau10', registry), 'schemeTableau10');
  assert.equal(paletteKey('no-such-colormap', registry), null);
  assert.equal(paletteKey('', registry), null);
  // The list a picker offers: a nickname finds its entry only when that entry is offered.
  const sequential = palettesOfKind(paletteCatalog(registry), 'sequential');
  assert.equal(paletteKeyIn('viridis', sequential), 'interpolateViridis');
  assert.equal(paletteKeyIn('tableau10', sequential), null, 'a scheme is not offered by a sequential picker');
  // A scope's registry inherits the resolution.
  assert.equal(paletteKey('viridis', new UIRegistry({ parent: registry })), 'interpolateViridis');
  // A colormap registered later is resolved by its name, case aside, once its palettes are registered again.
  const removeLab = registerColormap('Lab:Heat', ['#000000', '#ffffff'], { isScheme: false });
  const removeAgain = registerPalettes(colormaps, registry);
  assert.equal(paletteKey('lab:heat', registry), 'Lab:Heat');
  removeAgain();
  removeLab();
  // The families stay the only enumerable entries of the engine's export.
  assert.deepEqual(Object.keys(colormaps), ['d3', 'CET', 'cmasher', 'helios', 'custom']);
  remove();
});
