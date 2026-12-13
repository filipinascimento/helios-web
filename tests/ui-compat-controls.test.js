// The deprecated standalone controls of 0.12 and the code that only moved: what runs without a DOM.
// docs/ui/spec/14_compatibility.md, sections 3 and 9 (checks compat-layer-02, compat-api-06).
import test from 'node:test';
import assert from 'node:assert/strict';

import { HeliosUI } from '../src/ui/workspace/HeliosUI.js';
import { LogSliderControls } from '../src/ui/compat/LogSliderControls.js';
import { LogSliderControls as LogSliderFromControls } from '../src/ui/compat/controls.js';
import { panelIconName, resolvePanelIconKind } from '../src/ui/compat/panelIcons.js';

import * as timing from '../src/ui/core/timing.js';
import * as values from '../src/ui/core/values.js';
import * as previews from '../src/ui/core/figurePreviewSchedule.js';
import * as viewHelpers from '../src/ui/views/viewHelpers.js';
import * as assignments from '../src/ui/components/editors/assignments.js';
import * as compatIcons from '../src/ui/compat/panelIcons.js';

import * as oldThrottle from '../src/ui/controls/createFpsThrottle.js';
import * as oldPreviews from '../src/ui/controls/figurePreviewSchedule.js';
import * as oldAttributes from '../src/ui/utils/attributes.js';
import * as oldColors from '../src/ui/utils/colors.js';
import * as oldNumbers from '../src/ui/utils/numbers.js';
import * as oldCamera from '../src/ui/panels/CameraPanel.js';
import * as oldLayout from '../src/ui/panels/LayoutPanel.js';
import * as oldMappers from '../src/ui/panels/MappersPanel.js';
import * as oldAssignments from '../src/ui/controls/DiscreteAssignmentTable.js';
import * as oldIcons from '../src/ui/panelIcons.js';

// The fake document of tests/logSliderControls.test.js: the class runs on it unchanged.
class FakeStyle {
  constructor() { this.values = new Map(); }
  setProperty(name, value) { this.values.set(name, String(value)); }
}

class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.eventListeners = new Map();
    this.style = new FakeStyle();
    this.className = '';
    this.type = '';
    this.value = '';
    this.min = '';
    this.max = '';
    this.step = '';
    this.disabled = false;
    this.removed = false;
  }

  appendChild(child) {
    this.children.push(child);
    child.parentElement = this;
    return child;
  }

  addEventListener(type, handler) {
    const list = this.eventListeners.get(type) ?? [];
    list.push(handler);
    this.eventListeners.set(type, list);
  }

  removeEventListener(type, handler) {
    const list = this.eventListeners.get(type) ?? [];
    this.eventListeners.set(type, list.filter((entry) => entry !== handler));
  }

  dispatchEvent(event) {
    Object.defineProperty(event, 'target', { configurable: true, value: this });
    const list = this.eventListeners.get(event.type) ?? [];
    for (const handler of list) handler.call(this, event);
    return true;
  }

  blur() {}

  remove() { this.removed = true; }
}

class FakeDocument {
  createElement(tagName) {
    return new FakeElement(tagName);
  }
}

function withFakeDocument(run) {
  const originalDocument = globalThis.document;
  globalThis.document = new FakeDocument();
  try {
    return run();
  } finally {
    globalThis.document = originalDocument;
  }
}

function interceptValueSetter(input) {
  let sets = 0;
  let current = input.value;
  Object.defineProperty(input, 'value', {
    configurable: true,
    enumerable: true,
    get() { return current; },
    set(next) {
      sets += 1;
      current = String(next);
    },
  });
  return () => sets;
}

function spyWarnings(run) {
  const original = console.warn;
  const messages = [];
  console.warn = (...args) => { messages.push(args.join(' ')); };
  try {
    run();
  } finally {
    console.warn = original;
  }
  return messages;
}

function withMode(mode, run) {
  const previous = HeliosUI.deprecations;
  HeliosUI.deprecations = mode;
  try {
    return run();
  } finally {
    HeliosUI.deprecations = previous;
  }
}

const sliderOptions = () => ({ value: 0.001, minExp: -6, maxExp: 0, minValue: 0.000001, maxValue: 1 });

// The notice tests run first: a name warns once per page (here, per process).
test('compat-layer-02: LogSliderControls is silent with deprecations "silent", throws with "throw", then warns once naming its replacement', () => {
  withFakeDocument(() => {
    const silent = spyWarnings(() => withMode('silent', () => new LogSliderControls(sliderOptions()).destroy()));
    assert.deepEqual(silent, []);

    withMode('throw', () => {
      assert.throws(() => new LogSliderControls(sliderOptions()), /LogSliderControls is deprecated and will be removed in 1\.0\. Use <helios-value-control scale="log">/);
    });

    const warned = spyWarnings(() => withMode('warn', () => {
      new LogSliderControls(sliderOptions()).destroy();
      new LogSliderControls(sliderOptions()).destroy();
    }));
    assert.equal(warned.length, 1);
    assert.match(warned[0], /^\[helios-web\] LogSliderControls is deprecated and will be removed in 1\.0\. Use <helios-value-control scale="log">\. See https:\/\/heliosweb\.io\/docs\/ui\/migrating$/);
  });
});

test('compat-api-06: LogSliderControls keeps its native elements; the slider drag of tests/logSliderControls.test.js, at the new path', () => {
  withFakeDocument(() => {
    const controls = withMode('silent', () => new LogSliderControls(sliderOptions()));

    const readSets = interceptValueSetter(controls.slider);
    controls.slider.value = controls.slider.max;
    assert.equal(readSets(), 1);

    controls.slider.dispatchEvent(new Event('input'));

    assert.equal(readSets(), 1);
    assert.equal(controls.slider.value, controls.slider.max);
    assert.match(controls.input.value, /^1(?:\.0+)?$/);

    controls.destroy();
  });
});

test('compat-api-06: LogSliderControls has element and destroy, commits typed values in ordinary units, and destroy removes its listeners', () => {
  withFakeDocument(() => {
    const commits = [];
    const controls = withMode('silent', () => new LogSliderControls({ ...sliderOptions(), onCommit: (value) => commits.push(value) }));
    assert.equal(controls.element.className, 'helios-compat-log-slider helios-ui-slider-controls');
    assert.deepEqual(controls.element.children, [controls.slider, controls.input]);
    assert.equal(controls.slider.type, 'range');
    assert.equal(controls.input.type, 'number');
    assert.equal(controls.slider.min, '-6');
    assert.equal(controls.slider.max, '0');

    controls.input.value = '0.01';
    controls.input.dispatchEvent(new Event('change'));
    assert.deepEqual(commits, [0.01]);
    assert.equal(Number(controls.slider.value), -2);

    controls.setValue(0.1);
    assert.equal(Number(controls.slider.value), -1);
    assert.deepEqual(commits, [0.01], 'setValue does not commit');

    controls.destroy();
    assert.equal(controls.element.removed, true);
    for (const target of [controls.slider, controls.input]) {
      for (const list of target.eventListeners.values()) assert.equal(list.length, 0);
    }
  });
});

test('compat-api-06: compat/controls.js gives the same LogSliderControls class', () => {
  assert.equal(LogSliderFromControls, LogSliderControls);
});

test('the functions that only moved are one function, reached from the old path and from the new home', () => {
  const pairs = [
    [oldThrottle.createFpsThrottle, timing.createFpsThrottle],
    [oldThrottle.default, timing.createFpsThrottle],
    [oldThrottle.DEFAULT_UI_SLIDER_FPS, timing.DEFAULT_UI_SLIDER_FPS],
    [oldPreviews.createFigurePreviewSchedule, previews.createFigurePreviewSchedule],
    [oldAttributes.isPublicAttributeName, values.isPublicAttributeName],
    [oldColors.toHex8, values.toHex8],
    [oldNumbers.clampNumber, values.clampNumber],
    [oldCamera.createTrailingThrottle, timing.createTrailingThrottle],
    [oldLayout.buildSparklinePath, viewHelpers.buildSparklinePath],
    [oldMappers.resolveCategoricalPaletteCatalogGroup, viewHelpers.resolveCategoricalPaletteCatalogGroup],
    [oldMappers.shouldShowCategoricalPaletteEntry, viewHelpers.shouldShowCategoricalPaletteEntry],
    [oldMappers.resolveCategoricalDefaultPalette, viewHelpers.resolveCategoricalDefaultPalette],
    [oldMappers.isSpecialNoneCategoryLabel, assignments.isSpecialNoneCategoryLabel],
    [oldMappers.orderCategoricalEntries, assignments.orderCategoricalEntries],
    [oldAssignments.suggestRangeBoundary, assignments.suggestRangeBoundary],
    [oldIcons.resolvePanelIconKind, compatIcons.resolvePanelIconKind],
  ];
  for (const [old, moved] of pairs) {
    assert.equal(typeof moved === 'function' || typeof moved === 'number', true);
    assert.equal(old, moved);
  }
});

test('the moved functions keep their 0.12 results', () => {
  assert.equal(values.isPublicAttributeName('degree'), true);
  assert.equal(values.isPublicAttributeName('_position'), false);
  assert.equal(values.isPublicAttributeName(3), false);
  assert.equal(values.toHex8('#f80', 0.5), '#ff880080');
  assert.equal(values.toHex8('nope'), '#000000ff');
  assert.equal(values.clampNumber('12', { max: 10 }), 10);
  assert.equal(values.clampNumber(-1, { min: 0 }), 0);
  assert.equal(values.clampNumber('x'), null);
  assert.equal(viewHelpers.buildSparklinePath([1, 3, 2], 120, 24), 'M 0.00 24.00 L 60.00 0.00 L 120.00 12.00');
  assert.equal(viewHelpers.resolveCategoricalDefaultPalette([{ key: 'schemeSet3', isScheme: true }]), 'schemeSet3');
  assert.equal(viewHelpers.resolveCategoricalDefaultPalette([]), 'category18');
});

test('createTrailingThrottle calls once after a burst, with the last arguments; flush and cancel', () => {
  const timers = [];
  const scheduler = {
    scheduleTimeout: (callback, delay) => { timers.push({ callback, delay }); return timers.length; },
    clearScheduledTimeout: (id) => { timers[id - 1] = null; },
  };
  const calls = [];
  const throttled = timing.createTrailingThrottle((value) => calls.push(value), 240, { scheduler });
  throttled(1);
  throttled(2);
  throttled(3);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 240);
  timers[0].callback();
  assert.deepEqual(calls, [3]);
  throttled(4);
  throttled.flush();
  assert.deepEqual(calls, [3, 4]);
  throttled(5);
  throttled.cancel();
  assert.deepEqual(calls, [3, 4]);
});

test('resolvePanelIconKind maps 0.12 ids and titles, and each kind has an icon of the registry', () => {
  assert.equal(resolvePanelIconKind({ id: 'helios-ui-mappers' }), 'mappers');
  assert.equal(resolvePanelIconKind({ title: 'Camera' }), 'camera');
  assert.equal(resolvePanelIconKind({ id: 'my-own' }), 'panel');
  assert.equal(panelIconName('metrics'), 'analyze');
  assert.equal(panelIconName('filter'), 'filters');
  assert.equal(panelIconName('debug'), 'history');
  assert.equal(panelIconName('unknown'), 'panel');
});
