import assert from 'node:assert/strict';
import test from 'node:test';

import {
  TOKENS, REQUIRED_TOKENS, defineTheme, resolveTheme, themeNames, themeCss, ThemeManager, SurfaceManager,
  contrastRatio, resolveTokenValue, MemorySettings,
} from '../src/ui/index.js';

const BUILT_IN = ['dark', 'light', 'high-contrast'];

test('theme-01: every semantic and scale token has a value in each built-in theme', () => {
  assert.ok(REQUIRED_TOKENS.length > 60);
  for (const name of BUILT_IN) {
    const theme = resolveTheme(name);
    for (const token of REQUIRED_TOKENS) {
      assert.ok(typeof theme.tokens[token] === 'string' && theme.tokens[token].length > 0, `${name} lacks ${token}`);
    }
    for (const token of Object.keys(theme.tokens)) {
      assert.ok(TOKENS[token], `${name} sets the unlisted token ${token}`);
    }
  }
});

// Section 6.2: pair, required ratio, and whether the worst-case column applies.
const TEXT_PAIRS = [
  ['fg', 'surface', 4.5], ['label', 'surface', 4.5], ['muted', 'surface', 4.5], ['accent', 'surface', 4.5],
  ['active', 'surface', 4.5], ['danger', 'surface', 4.5], ['status-success', 'surface', 4.5],
  ['status-running', 'surface', 4.5], ['status-info', 'surface', 4.5], ['control-fg', 'control-bg', 4.5],
  ['selected-fg', 'selected-bg', 4.5], ['accent-contrast', 'accent', 4.5], ['active-contrast', 'active', 4.5],
];

function ratio(themeName, foreground, background, { material = 'solid', canvas = '#000000', opacity = null } = {}) {
  const tokens = resolveTheme(themeName).tokens;
  const overrides = opacity == null ? {} : { 'surface-opacity': String(opacity) };
  const backgroundToken = background === 'surface' ? (material === 'glass' ? 'bg' : 'bg-solid') : background;
  return contrastRatio(resolveTokenValue(tokens, foreground, overrides), resolveTokenValue(tokens, backgroundToken, overrides), canvas);
}

test('theme-02: each text pair meets its ratio in each built-in theme', () => {
  const columns = [
    ['dark', { material: 'glass', canvas: '#101619' }],
    ['dark', { material: 'solid' }],
    ['light', { material: 'solid', canvas: '#ffffff' }],
    ['light', { material: 'glass', canvas: '#ffffff' }],
    ['high-contrast', { material: 'solid' }],
  ];
  for (const [theme, options] of columns) {
    for (const [foreground, background, required] of TEXT_PAIRS) {
      const value = ratio(theme, foreground, background, options);
      assert.ok(value >= required, `${theme} ${options.material}: ${foreground} on ${background} is ${value.toFixed(2)}`);
    }
    assert.ok(ratio(theme, 'mark', 'surface', options) >= 3, `${theme}: mark`);
  }
  // The measured table of the specification, for the dark theme on glass.
  assert.equal(ratio('dark', 'muted', 'surface', { material: 'glass', canvas: '#101619' }).toFixed(1), '8.9');
  assert.equal(ratio('dark', 'accent-contrast', 'accent').toFixed(1), '8.8');
  assert.equal(ratio('dark', 'muted', 'surface').toFixed(1), '8.1');
});

test('theme: the arrow of a scroll hint is read on its chip in each theme, and the light theme has its own colours for both', () => {
  const colours = (name) => {
    const theme = resolveTheme(name);
    const all = { ...theme.tokens, ...theme.components };
    return { chip: resolveTokenValue(all, 'scroll-hint-chip'), ink: resolveTokenValue(all, 'scroll-hint-ink'), scrim: all['scroll-hint-scrim'], chrome: resolveTokenValue(all, 'chrome'), fg: resolveTokenValue(all, 'fg') };
  };
  for (const name of BUILT_IN) {
    const { chip, ink } = colours(name);
    assert.ok(contrastRatio(ink, chip, '#000000') >= 4.5, `${name}: ${ink} on ${chip}`);
  }
  // The light theme extends the dark one: what it does not name it takes from there, and the dark values are the
  // colours of dark glass.
  const dark = colours('dark');
  const light = colours('light');
  assert.deepEqual([light.chip, light.ink], [light.chrome, light.fg]);
  assert.notEqual(light.scrim, dark.scrim);
  assert.match(light.scrim, /--helios-ui-bg-solid/);
});

test('the blue slider fills stand out from the unfilled tracks in both standard themes', () => {
  const dark = resolveTheme('dark').tokens;
  assert.equal(dark.accent, '#38bdf8');
  assert.equal(dark.active, dark.accent);
  assert.equal(dark.fill, dark.accent);
  assert.equal(resolveTheme('light').tokens.fill, '#5e7cb9');
  for (const name of ['dark', 'light']) assert.ok(ratio(name, 'fill', 'track') >= 3, name);
});

test('theme-03: high contrast reaches 3 to 1 for control outlines and 7 to 1 for text', () => {
  assert.ok(ratio('high-contrast', 'control-border', 'surface') >= 3);
  assert.ok(ratio('high-contrast', 'border-strong', 'surface') >= 3);
  for (const token of ['fg', 'label', 'muted', 'control-fg']) {
    const background = token === 'control-fg' ? 'control-bg' : 'surface';
    assert.ok(ratio('high-contrast', token, background) >= 7, token);
  }
});

test('theme-21: each text pair meets its ratio over a canvas of the opposite scheme', () => {
  const dark = Number(resolveTheme('dark').tokens['surface-opacity-min']);
  const light = Number(resolveTheme('light').tokens['surface-opacity-min']);
  assert.equal(dark, 0.9);
  assert.equal(light, 0.94);
  for (const [foreground, background, required] of TEXT_PAIRS) {
    const overWhite = ratio('dark', foreground, background, { material: 'glass', canvas: '#ffffff', opacity: dark });
    const overDark = ratio('light', foreground, background, { material: 'glass', canvas: '#101619', opacity: light });
    assert.ok(overWhite >= required, `dark over white: ${foreground} is ${overWhite.toFixed(2)}`);
    assert.ok(overDark >= required, `light over dark: ${foreground} is ${overDark.toFixed(2)}`);
  }
  // Without the floor the dark glass over white fails for muted text.
  assert.ok(ratio('dark', 'muted', 'surface', { material: 'glass', canvas: '#ffffff' }) < 4.5);
});

test('theme-05: a theme that extends itself throws, and so does an unknown name in set', () => {
  assert.throws(() => defineTheme('loop', { extends: 'loop' }), /extends itself/);
  const removeA = defineTheme('chain-a', { extends: 'dark' });
  const removeB = defineTheme('chain-b', { extends: 'chain-a' });
  assert.throws(() => defineTheme('chain-a', { extends: 'chain-b' }), /extends itself/);
  assert.equal(resolveTheme('chain-a').tokens.accent, resolveTheme('dark').tokens.accent, 'the failed redefinition left the old one');
  removeB();
  removeA();
  assert.ok(!themeNames().includes('chain-a'));
  const manager = new ThemeManager();
  assert.throws(() => manager.set('no-such-theme'), RangeError);
  assert.throws(() => resolveTheme('no-such-theme'), RangeError);
  assert.throws(() => defineTheme('auto', {}), TypeError);
  manager.destroy();
});

test('theme-06: a length for a colour token throws; an unknown token passes through', () => {
  assert.throws(() => defineTheme('bad-kind', { tokens: { accent: '10px' } }), TypeError);
  assert.throws(() => defineTheme('bad-kind', { tokens: { radius: 'red' } }), TypeError);
  const remove = defineTheme('lab-extra', { extends: 'dark', tokens: { accent: '#00d4ff', 'lab-thing': '3px' } });
  const theme = resolveTheme('lab-extra');
  assert.equal(theme.tokens.accent, '#00d4ff');
  assert.equal(theme.tokens['lab-thing'], '3px');
  assert.equal(theme.tokens.radius, resolveTheme('dark').tokens.radius);
  assert.match(themeCss(), /\[data-helios-theme="lab-extra"\]/);
  assert.match(themeCss(), /--helios-ui-lab-thing: 3px/);
  remove();
  assert.doesNotMatch(themeCss(), /lab-extra/);
});

test('theme: redefining a built-in changes it and removing the definition restores it', () => {
  const original = resolveTheme('light').tokens.accent;
  const remove = defineTheme('light', { extends: 'dark', scheme: 'light', tokens: { accent: '#123456' } });
  assert.equal(resolveTheme('light').tokens.accent, '#123456');
  remove();
  assert.equal(resolveTheme('light').tokens.accent, original);
});

test('theme: the old text token still wins through the alias', () => {
  assert.match(themeCss(), /--helios-ui-fg: var\(--helios-ui-text, #e4e9e9\);/);
});

test('theme: the manager follows and writes the settings key', () => {
  const settings = new MemorySettings({ 'ui.theme': { type: 'string', default: 'auto' } });
  const manager = new ThemeManager({ settings });
  const seen = [];
  manager.subscribe((state) => seen.push(`${state.name}:${state.resolved}:${state.scheme}`));
  assert.equal(manager.name, 'auto');
  assert.equal(manager.resolved, 'dark');
  manager.set('light');
  assert.equal(settings.get('ui.theme'), 'light');
  assert.equal(manager.scheme, 'light');
  settings.set('ui.theme', 'high-contrast');
  assert.equal(manager.resolved, 'high-contrast');
  assert.equal(manager.toggle(), 'light');
  assert.deepEqual(seen, ['light:light:light', 'high-contrast:high-contrast:dark', 'light:light:light']);
  manager.destroy();
});

test('theme: a theme that is shown without being a choice becomes one when it is set again, whatever the source', () => {
  // A store that says what it was asked, with the key at its default until a write.
  const writes = [];
  let state = 'default';
  let value = 'light';
  const settings = {
    entry: (key) => (key === 'ui.theme' ? { type: 'string', default: 'light' } : null),
    get: () => value,
    status: () => ({ state }),
    subscribe: () => () => {},
    set(key, next, options) { writes.push([key, next, options]); value = next; state = 'changed'; },
  };
  const manager = new ThemeManager({ name: 'light', settings });
  // Shown and not kept: nothing is written.
  manager.set('light', { persist: false });
  assert.deepEqual(writes, []);
  // Set to be kept, by a restore: the key is written as a choice, although the name is the one shown.
  manager.set('light', { source: 'restore' });
  assert.deepEqual(writes, [['ui.theme', 'light', { source: 'restore', reason: 'theme', trackOverride: true }]]);
  // It is a choice now: the same name again writes nothing.
  manager.set('light', { source: 'restore' });
  assert.equal(writes.length, 1);
  // Another name is written as before.
  manager.set('dark');
  assert.deepEqual(writes[1], ['ui.theme', 'dark', { source: 'ui', reason: 'theme', trackOverride: true }]);
  manager.destroy();
});

test('theme: with defaults off, the manager keeps its theme until the key holds a choice, and a moved default is not a choice', () => {
  const entries = () => ({ 'ui.theme': { type: 'string', default: 'light' } });
  const settings = new MemorySettings(entries());
  const manager = new ThemeManager({ name: 'dark' });
  manager.attachSettings(settings, { defaults: false });
  // The key is at its default: the theme the manager had stays.
  assert.equal(manager.name, 'dark');
  assert.equal(settings.status('ui.theme').state, 'default');
  // A change that is the default itself moving is not followed.
  settings.set('ui.theme', 'light', { source: 'default' });
  assert.equal(manager.name, 'dark');
  // A choice is.
  settings.set('ui.theme', 'high-contrast');
  assert.equal(manager.resolved, 'high-contrast');
  // And a theme chosen through the manager is written to the key.
  manager.set('light');
  assert.equal(settings.get('ui.theme'), 'light');
  manager.destroy();
  // A choice the store holds already is read when the store is attached.
  const saved = new MemorySettings(entries(), { 'ui.theme': 'high-contrast' });
  const second = new ThemeManager({ name: 'dark' });
  second.attachSettings(saved, { defaults: false });
  assert.equal(second.name, 'high-contrast');
  second.destroy();
});

test('theme-17: a saved theme that is not defined uses auto and warns once', (t) => {
  const warnings = [];
  t.mock.method(console, 'warn', (message) => warnings.push(message));
  const settings = new MemorySettings({ 'ui.theme': { type: 'string', default: 'auto' } }, { 'ui.theme': 'lab-missing' });
  const first = new ThemeManager({ settings });
  const second = new ThemeManager({ settings });
  assert.equal(first.name, 'auto');
  assert.equal(second.resolved, 'dark');
  assert.equal(warnings.filter((message) => message.includes('lab-missing')).length, 1);
  first.destroy();
  second.destroy();
});

test('theme-11: surface.configure validates its options', () => {
  const surface = new SurfaceManager();
  assert.throws(() => surface.configure({ opacity: 2 }), RangeError);
  assert.throws(() => surface.configure({ opacity: -0.1 }), RangeError);
  assert.throws(() => surface.configure({ blur: -1 }), RangeError);
  assert.throws(() => surface.configure({ blur: '8px' }), TypeError);
  assert.throws(() => surface.configure({ mode: 'x' }), TypeError);
  assert.throws(() => surface.configure({ enforceContrast: 'yes' }), TypeError);
  assert.throws(() => surface.set('frosted'), TypeError);
  surface.configure({ blur: 8, opacity: 0.54 });
  assert.equal(surface.blur, 8);
  assert.equal(surface.opacity, 0.54);
  surface.destroy();
});

test('theme-20 (rule 9): glass opacity rises to the floor over a canvas of the opposite scheme', () => {
  const theme = new ThemeManager({ name: 'dark' });
  const surface = new SurfaceManager({ theme });
  assert.equal(surface.resolved, 'glass');
  assert.equal(surface.opacity, 0.72);
  surface.setCanvasBackground('#ffffff');
  assert.equal(surface.opacity, 0.9);
  surface.setCanvasBackground('#101619');
  assert.equal(surface.opacity, 0.72);
  surface.configure({ enforceContrast: false });
  surface.setCanvasBackground([255, 255, 255, 255]);
  assert.equal(surface.opacity, 0.72);
  surface.configure({ enforceContrast: true, opacity: 0.5 });
  assert.equal(surface.opacity, 0.9, 'a lower configured opacity still gets the floor');
  theme.set('light');
  assert.equal(surface.opacity, 0.5, 'a white canvas is on the same side as the light scheme');
  surface.setCanvasBackground('#000000');
  assert.equal(surface.opacity, 0.94);
  theme.set('high-contrast');
  assert.equal(surface.resolved, 'solid');
  surface.set('glass');
  assert.equal(surface.resolved, 'glass');
  surface.destroy();
  theme.destroy();
});

// The old token names of 0.12 that stay as aliases: docs/ui/spec/02_themes_and_tokens.md, section 11, and
// docs/ui/spec/14_compatibility.md, section 10.
test('theme (14, section 10): the interval reads the 0.12 thumb size --helios-ui-range2-thumb before its own', async () => {
  const { intervalStyles } = await import('../src/ui/components/controls/HeliosInterval.styles.js');
  const text = String(intervalStyles.cssText ?? intervalStyles.text ?? intervalStyles);
  assert.match(text, /--h-thumb: var\(--helios-ui-range2-thumb, clamp\(/);
});

test('theme (14, section 10): the deprecated token names, and which of them an element has', async () => {
  const { DEPRECATED_TOKENS, deprecatedTokensSet } = await import('../src/ui/index.js');
  assert.deepEqual(Object.keys(DEPRECATED_TOKENS), [
    '--helios-ui-text', '--helios-ui-range2-thumb', '--helios-ui-range2-marker-w', '--helios-inspector-pressed-bg', '--helios-inspector-pressed-fg',
  ]);
  assert.ok(Object.isFrozen(DEPRECATED_TOKENS));
  // None of them is declared by the themes: a value on an element is the host's.
  for (const name of Object.keys(DEPRECATED_TOKENS)) assert.doesNotMatch(themeCss(), new RegExp(`${name}:`));
  // Without computed styles (Node) nothing is found; with them, each name that has a value is reported, once.
  assert.deepEqual(deprecatedTokensSet(null), []);
  assert.deepEqual(deprecatedTokensSet({ ownerDocument: {} }), []);
  let reads = 0;
  const values = { '--helios-ui-text': ' #fff ', '--helios-inspector-pressed-bg': '#38bdf8' };
  const element = {
    ownerDocument: {
      defaultView: {
        getComputedStyle: () => {
          reads += 1;
          return { getPropertyValue: (name) => values[name] ?? '' };
        },
      },
    },
  };
  assert.deepEqual(deprecatedTokensSet(element), [
    { name: '--helios-ui-text', instead: '--helios-ui-fg' },
    { name: '--helios-inspector-pressed-bg', instead: '--helios-ui-selected-bg' },
  ]);
  assert.equal(reads, 1);
});

test('theme (14, section 7): a host root .helios-ui[data-theme] has the tokens of that theme, and the scopes keep theirs', () => {
  const css = themeCss();
  for (const name of themeNames()) {
    const host = css.indexOf(`:where(.helios-ui[data-theme="${name}"]:not(.helios-workspace, .helios-scope))`);
    const scope = css.indexOf(`:where([data-helios-theme="${name}"])`);
    assert.ok(host > 0, `no rule for a host root with data-theme="${name}"`);
    // Earlier in the sheet: a scope inside a host root wins at the same specificity.
    assert.ok(host < scope, `the host root rule of ${name} comes after the scope rule`);
  }
});
