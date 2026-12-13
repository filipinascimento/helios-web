import assert from 'node:assert/strict';
import test from 'node:test';

import * as ui from '../src/ui/index.js';

test('core-element-05: importing the library in Node, with no DOM, does not throw', () => {
  assert.equal(typeof ui.HeliosElement, 'function');
  assert.equal(typeof globalThis.document, 'undefined');
});

test('core-define-01: importing the library registers nothing', () => {
  assert.equal(typeof globalThis.customElements, 'undefined');
  // Not an element, and not a built-in of the default registry either: a page
  // that imports one control must not get every control in its bundle.
  assert.deepEqual(ui.defaultRegistry.controls.entries(), []);
  assert.deepEqual(ui.defaultRegistry.components.entries(), []);
  assert.deepEqual(ui.defineHeliosUI({ registry: null }).slice(0, 1), ['helios-scope']);
  // defineHeliosUI() is what fills the default registry.
  assert.equal(ui.defaultRegistry.controls.get('switch'), ui.HeliosSwitch);
  assert.equal(ui.defaultRegistry.controls.get('direction'), ui.HeliosDirectionGlobe);
  assert.equal(ui.defaultRegistry.components.get('dialog'), ui.HeliosDialog);
});

test('core-element-01: the abstract classes cannot be constructed', () => {
  assert.throws(() => new ui.HeliosElement(), TypeError);
  assert.throws(() => new ui.HeliosControl(), TypeError);
  assert.throws(() => ui.defineElement(ui.HeliosControl, null), TypeError);
});

test('core-define: a second copy of a tag is registered with a suffix and one warning', (t) => {
  const warnings = [];
  t.mock.method(console, 'warn', (message) => warnings.push(message));
  const table = new Map();
  const registry = { get: (name) => table.get(name), define: (name, Class) => table.set(name, Class) };
  class First { static tag = 'lab-thing'; }
  class Second { static tag = 'lab-thing'; }
  class Third { static tag = 'lab-thing'; }
  class Other { static tag = 'lab-other'; }
  class OtherCopy { static tag = 'lab-other'; }
  assert.equal(ui.defineElement(First, registry), 'lab-thing');
  assert.equal(ui.defineElement(First, registry), 'lab-thing');
  assert.equal(ui.defineElement(Second, registry), 'lab-thing-2');
  assert.equal(ui.defineElement(Second, registry), 'lab-thing-2');
  assert.equal(ui.defineElement(Third, registry), 'lab-thing-3');
  assert.equal(ui.defineElement(Other, registry), 'lab-other');
  assert.equal(ui.defineElement(OtherCopy, registry), 'lab-other-2');
  assert.equal(Second.definedTag, 'lab-thing-2');
  assert.equal(ui.definedTagOf(First), 'lab-thing');
  assert.equal(warnings.filter((message) => message.includes('second copy')).length, 1);
  assert.throws(() => ui.defineElement(class { static tag = 'nodash'; }, registry), TypeError);
});

test('core-props: declarations merge through the class chain', () => {
  class Base { static properties = { value: { type: Number, default: 0 }, label: { type: String, default: '' } }; }
  class Child extends Base { static properties = { value: { type: Boolean, default: false }, defaultValue: { type: Number }, options: { type: Array } }; }
  const base = ui.collectProperties(Base);
  const child = ui.collectProperties(Child);
  assert.equal(base.get('value').type, Number);
  assert.equal(child.get('value').type, Boolean);
  assert.equal(child.get('label').attribute, 'label');
  assert.equal(child.get('defaultValue').attribute, 'default-value');
  assert.equal(child.get('options').attribute, null);
  assert.equal(child.get('options').reflect, false);
  assert.equal(ui.toKebabCase('softMaxValue'), 'soft-max-value');
});

test('core-props: a declaration may convert a value as it is set', async () => {
  const { installAccessors } = await import('../src/ui/core/properties.js');
  class Sized {
    static properties = {
      width: { type: Number, default: 0, convert: (value) => Math.min(650, Math.max(240, value)) },
      dock: { type: String, default: 'external', convert: (value, instance) => (value === 'free' ? instance.floating : value) },
      plain: { type: Number, default: 1 },
    };
    floating = 'float';
    constructor() { installAccessors(this); }
  }
  assert.equal(typeof ui.collectProperties(Sized).get('width').convert, 'function');
  assert.equal(ui.collectProperties(Sized).get('plain').convert, null);
  const sized = new Sized();
  // A default is not converted: it is the declaration's own value.
  assert.equal(sized.width, 0);
  sized.width = 100;
  assert.equal(sized.width, 240);
  sized.width = '900';
  assert.equal(sized.width, 650);
  sized.dock = 'free';
  assert.equal(sized.dock, 'float');
  sized.plain = 7;
  assert.equal(sized.plain, 7);
});

test('core-strings: parameters, plurals and one warning for a missing key', (t) => {
  const warnings = [];
  t.mock.method(console, 'warn', (message) => warnings.push(message));
  assert.equal(ui.resolveString(null, 'control.reset', { label: 'Size' }), 'Reset Size');
  assert.equal(ui.resolveString(null, 'mark.confirmUnnamed', { count: 1 }), 'Restore 1 setting to its default?');
  assert.equal(ui.resolveString(null, 'mark.confirmUnnamed', { count: 4 }), 'Restore 4 settings to their defaults?');
  assert.equal(ui.resolveString({ 'control.reset': 'Restore {label}' }, 'control.reset', { label: 'Size' }), 'Restore Size');
  const registry = new ui.UIRegistry({ parent: ui.defaultRegistry });
  registry.strings.set({ 'switch.on': 'Yes' });
  assert.equal(ui.resolveString(registry.strings, 'switch.on'), 'Yes');
  assert.equal(ui.resolveString(registry.strings, 'switch.off'), 'Off');
  assert.equal(ui.resolveString(null, 'no.such.key'), 'no.such.key');
  assert.equal(ui.resolveString(null, 'no.such.key'), 'no.such.key');
  assert.equal(warnings.length, 1);
  assert.equal(ui.formatString('{a} and {b}', { a: 1 }), '1 and {b}');
});

test('core-layout-01, core-layout-02: the mode comes from the size of the workspace', () => {
  assert.equal(ui.computeLayoutMode(700, 900).mode, 'phone');
  assert.equal(ui.computeLayoutMode(900, 480).mode, 'phone');
  assert.equal(ui.computeLayoutMode(1100, 480).mode, 'desktop');
  assert.equal(ui.computeLayoutMode(801, 501).mode, 'desktop');
  assert.equal(ui.computeLayoutMode(800, 501).mode, 'phone');
  assert.equal(ui.computeLayoutMode(1000, 500).mode, 'phone');
  assert.equal(ui.computeLayoutMode(1001, 300).mode, 'desktop');
  assert.deepEqual(ui.computeLayoutMode(1180, 800), { mode: 'desktop', narrow: true, landscape: false, touch: false, width: 1180, height: 800 });
  assert.equal(ui.computeLayoutMode(1181, 800).narrow, false);
  assert.equal(ui.computeLayoutMode(844, 390).landscape, true);
  assert.equal(ui.computeLayoutMode(559, 390).landscape, false);
  assert.equal(ui.computeLayoutMode(390, 844).landscape, false);
  assert.equal(ui.computeLayoutMode(390, 844).touch, true);
  assert.equal(ui.computeLayoutMode(1440, 900, { coarse: true }).touch, true);
  assert.equal(ui.computeLayoutMode(1440, 900, { force: 'phone' }).mode, 'phone');
  assert.equal(ui.computeLayoutMode(390, 844, { force: 'desktop' }).mode, 'desktop');
});

test('core-overlay-03 (placement): flip to the opposite side and clamp with a margin of 8 pixels', () => {
  const bounds = { left: 0, top: 0, right: 600, bottom: 400 };
  const size = { width: 180, height: 100 };
  const rect = (left, top, width = 40, height = 20) => ({ left, top, width, height, right: left + width, bottom: top + height });
  assert.deepEqual(ui.computePlacement(rect(100, 50), size, bounds), { x: 100, y: 76, side: 'bottom', align: 'start', placement: 'bottom-start' });
  const nearRight = ui.computePlacement(rect(550, 50), size, bounds);
  assert.equal(nearRight.x, 600 - 8 - 180);
  const nearBottom = ui.computePlacement(rect(100, 360), size, bounds);
  assert.equal(nearBottom.side, 'top');
  assert.equal(nearBottom.y, 360 - 6 - 100);
  const right = ui.computePlacement(rect(500, 100), size, bounds, { placement: 'right-start' });
  assert.equal(right.side, 'left');
  assert.equal(right.x, 500 - 6 - 180);
  const end = ui.computePlacement(rect(300, 50), size, bounds, { placement: 'bottom-end' });
  assert.equal(end.x, 340 - 180);
  const rtl = ui.computePlacement(rect(300, 50), size, bounds, { placement: 'bottom-start', rtl: true });
  assert.equal(rtl.x, 340 - 180);
  const center = ui.computePlacement(rect(300, 50), size, bounds, { placement: 'top' });
  assert.equal(center.side, 'bottom');
  assert.equal(center.x, 300 + 20 - 90);
  const tiny = ui.computePlacement(rect(10, 10), { width: 800, height: 500 }, bounds);
  assert.equal(tiny.x, 8);
});

test('core-timing: the throttle keeps the latest arguments and flushes on demand', () => {
  const calls = [];
  let now = 0;
  const timers = [];
  const scheduler = { now: () => now, scheduleTimeout: (run, ms) => { timers.push({ run, at: now + ms }); return timers.length; }, clearScheduledTimeout: (id) => { timers[id - 1] = null; } };
  const throttled = ui.createFpsThrottle((value) => calls.push(value), { fps: 10, scheduler });
  throttled(1);
  throttled(2);
  throttled(3);
  assert.deepEqual(calls, [1]);
  throttled.flush();
  assert.deepEqual(calls, [1, 3]);
  throttled(4);
  throttled.cancel();
  throttled.flush();
  assert.deepEqual(calls, [1, 3]);
});

test('core-icons: every icon name of the specification has path data', () => {
  const names = ['nodes', 'edges', 'labels', 'density', 'legends', 'attributes', 'overview', 'import', 'history', 'network',
    'inspector', 'selection', 'filters', 'interaction', 'layout', 'camera', 'scene-tab', 'rendering', 'figure', 'panel',
    'detach', 'pin', 'sheet-height', 'workspace', 'data', 'analyze', 'scene', 'inspect', 'mapping', 'layout-run', 'export'];
  for (const name of names) assert.ok(ui.hasIcon(name), name);
  assert.equal(ui.iconPath('no-such-icon'), ui.ICON_PATHS.panel);
  const registry = new ui.UIRegistry({ parent: ui.defaultRegistry });
  registry.icons.set('lab-flask', 'M9 3h6');
  assert.equal(ui.iconPath('lab-flask', registry.icons), 'M9 3h6');
  assert.equal(ui.hasIcon('lab-flask', registry.icons), true);
});
