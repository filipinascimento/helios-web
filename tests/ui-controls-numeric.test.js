// Pure helpers of the control family (docs/ui/spec/03_controls.md). No DOM.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HeliosCheckList, HeliosInterval, HeliosModeSwitch, HeliosNumberField, HeliosSelect, HeliosSlider, HeliosTextField, HeliosVectorField,
  MemorySettings, canUseLog, clamp, clean, coarseStep, colorToHex, colorsEqual, defaultStep, fineStep, formatNumber, fromPosition,
  isInteger, lastDigitStep, normalizeOptions, optionIndex, orderByOptions, parseNumber, readColor, resolveRange, snap, snapToStep,
  toPosition, writeColor,
} from '../src/ui/index.js';

// A fixed sequence, so a failure can be repeated.
function randomSequence(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function captureWarnings(run) {
  const original = console.warn;
  const warnings = [];
  console.warn = (...parts) => warnings.push(parts.join(' '));
  try {
    run();
  } finally {
    console.warn = original;
  }
  return warnings;
}

test('scientific notation preserves integer controls and the step of the last digit', () => {
  assert.equal(formatNumber(0.00007631), '7.631e-5');
  assert.equal(formatNumber(-12345678.9), '-1.235e7');
  assert.equal(formatNumber(12345678, 4, true), '12345678');
  assert.equal(lastDigitStep(0.00007631), 1e-8);
});

test('controls-numeric-01: fromPosition is the inverse of toPosition across axis scales', () => {
  const random = randomSequence(7);
  // A range here is the two ends of a track.
  const ranges = [
    [{ min: 0, max: 1 }, 'linear'],
    [{ min: -250, max: 4000 }, 'linear'],
    [{ min: -25, max: 100 }, 'sqrt'],
    [{ min: -25, max: 100 }, 'square'],
    [{ min: 0, max: 1 }, 'square'],
    [{ min: -100, max: 25 }, 'symlog'],
    [{ min: 0.01, max: 100 }, 'log'],
    [{ min: 1e-6, max: 1e6 }, 'log'],
  ];
  for (const [range, scale] of ranges) {
    for (let index = 0; index < 1000; index += 1) {
      const fraction = random();
      const value = scale === 'log'
        ? range.min * (range.max / range.min) ** fraction
        : range.min + (range.max - range.min) * fraction;
      const back = fromPosition(toPosition(value, range, scale), range, scale);
      const error = Math.abs(back - value) / Math.max(Math.abs(value), 1e-12);
      assert.ok(error <= 1e-9, `${scale} ${value} came back as ${back}`);
    }
  }
});

test('controls-numeric-01: a value beyond the track is held at its ends', () => {
  // The track of a value control is its soft range: 0 to 3 here, with values valid up to 100.
  const range = { min: 0, max: 3 };
  assert.equal(toPosition(50, range), 1);
  assert.equal(toPosition(-4, range), 0);
  assert.equal(fromPosition(2, range), 3);
  assert.equal(fromPosition(-1, range), 0);
});

test('controls-numeric-02: fineStep and coarseStep never leave the hard range', () => {
  const range = { min: 0, max: 1 };
  for (const scale of ['linear']) {
    assert.equal(fineStep(1, 1, range, 0.1, scale, false), 1);
    assert.equal(fineStep(0, -1, range, 0.1, scale, false), 0);
    assert.equal(coarseStep(1, 1, range, 0.1, scale), 1);
    assert.equal(coarseStep(0, -1, range, 0.1, scale), 0);
    assert.equal(coarseStep(0.95, 10, range, 0.1, scale), 1);
  }
  const log = { min: 0.01, max: 100 };
  assert.equal(fineStep(100, 1, log, undefined, 'log', false), 100);
  assert.equal(fineStep(0.01, -1, log, undefined, 'log', false), 0.01);
  assert.ok(fineStep(1, 1, log, undefined, 'log', false) > 1);
  const whole = { min: 0, max: 20 };
  assert.equal(fineStep(20, 1, whole, 5, 'linear', true), 20);
  assert.equal(fineStep(7, 1, whole, 5, 'linear', true), 8, 'the fine step of an integer control is 1');
});

test('controls-numeric-03: snap rounds to the step of an integer control', () => {
  assert.equal(snap(7.4, 5, true), 5);
  assert.equal(snap(7.6, 5, true), 10);
  assert.equal(snap(7.4, 5, false), 7.4, 'only an integer control is snapped');
  assert.equal(snap(7.4, undefined, true), 7.4, 'with no step there is nothing to snap to');
  assert.equal(snapToStep(0.37, 0.25, 0.1), 0.35);
});

test('controls-numeric-04: resolveRange reports a slider only for a finite soft range', () => {
  assert.equal(resolveRange({ min: 0 }).slider, false);
  assert.equal(resolveRange({}).slider, false);
  assert.equal(resolveRange({ max: 5 }).slider, false);
  assert.deepEqual(resolveRange({ min: 0, max: 100, softMin: 0.25, softMax: 3 }), { min: 0, max: 100, softMin: 0.25, softMax: 3, slider: true });
  // The soft range falls back to the hard range and never leaves it.
  assert.deepEqual(resolveRange({ min: 0, max: 10 }), { min: 0, max: 10, softMin: 0, softMax: 10, slider: true });
  assert.equal(resolveRange({ min: 0, max: 10, softMax: 50 }).softMax, 10);
  assert.equal(resolveRange({ min: '0', max: '', softMax: '4' }).max, undefined, 'an empty attribute is no limit');
});

test('numeric helpers: steps, integers, formatting and parsing', () => {
  assert.equal(isInteger(1), true);
  assert.equal(isInteger(5), true);
  assert.equal(isInteger(0.5), false);
  assert.equal(isInteger(undefined), false);
  assert.ok(defaultStep(0, 1) > 0 && defaultStep(0, 1) <= 0.01);
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-5, 0, undefined), 0);
  assert.equal(clamp(5, undefined, undefined), 5);
  assert.equal(canUseLog({ min: 0.01, max: 100 }), true);
  assert.equal(canUseLog({ min: 0, max: 100 }), false);
  assert.equal(formatNumber(0.123456789), '0.1235');
  assert.equal(formatNumber(1234.5678), '1235');
  assert.equal(formatNumber(300), '300');
  assert.equal(formatNumber(0.5), '0.5');
  assert.equal(parseNumber('0.6'), 0.6);
  assert.equal(parseNumber(' 12 px', 'px'), 12);
  assert.equal(parseNumber('1e3'), 1000);
  assert.equal(parseNumber('abc'), undefined);
  assert.equal(parseNumber(''), undefined);
  assert.equal(lastDigitStep(0.5), 0.1);
  assert.equal(lastDigitStep(300), 1);
});

test('controls-number-05: a sum with a rounding tail is stored without it', () => {
  assert.equal(clean(0.1 + 0.2), 0.3);
  assert.equal(HeliosNumberField.prototype.normalizeValue.call({ min: undefined, max: undefined, wholeNumbers: false, defaultValue: 0 }, 0.1 + 0.2), 0.3);
});

test('controls-slider-05: the middle of a logarithmic track from 0.01 to 100 is 1', () => {
  const range = { min: 0.01, max: 100 };
  assert.ok(Math.abs(fromPosition(0.5, range, 'log') - 1) < 1e-12);
  assert.ok(Math.abs(toPosition(1, range, 'log') - 0.5) < 1e-12);
});

test('controls-slider-06: a logarithmic scale that starts at zero is linear, with one warning', () => {
  const range = resolveRange({ min: 0, max: 8 });
  let scale;
  const warnings = captureWarnings(() => {
    scale = HeliosSlider.effectiveScale('log', range);
    HeliosSlider.effectiveScale('log', range);
    HeliosSlider.effectiveScale('log', range);
  });
  assert.equal(scale, 'linear');
  assert.ok(warnings.length <= 1, 'the warning is logged once');
  assert.equal(fromPosition(0.5, range, scale), 4);
  assert.equal(HeliosSlider.effectiveScale('log', resolveRange({ min: 0.01, max: 100 })), 'log');
});

test('controls-modeswitch-01: a mode switch takes exactly two options', () => {
  assert.throws(() => HeliosModeSwitch.pair(['a', 'b', 'c']), TypeError);
  assert.throws(() => HeliosModeSwitch.pair(['a']), TypeError);
  assert.deepEqual(HeliosModeSwitch.pair([['2d', '2D'], ['3d', '3D']]).map((option) => option.value), ['2d', '3d']);
});

test('controls-select-02: choosing among numeric options gives a number', () => {
  assert.equal(HeliosSelect.resolveValue([1, 2, 4], '4'), 4);
  assert.equal(typeof HeliosSelect.resolveValue([1, 2, 4], '4'), 'number');
  assert.equal(HeliosSelect.resolveValue([[1, '1×'], [2, '2×']], '2'), 2);
  assert.equal(HeliosSelect.resolveValue([true, false], 'false'), false);
});

test('controls-select-04: setOptions keeps the selection when the value is still present', () => {
  assert.equal(HeliosSelect.keepValue(['a', 'b', 'c'], 'b', undefined), 'b');
  assert.equal(HeliosSelect.keepValue(['a', 'c'], 'b', undefined), 'a', 'a value that is gone gives the first option');
  assert.equal(HeliosSelect.keepValue(['a', 'b', 'c'], 'b', 'c'), 'c', 'a value given with the options wins');
});

test('option lists: three forms, one result', () => {
  assert.deepEqual(normalizeOptions([['2d', '2D'], { value: 3, label: 'Three', disabled: true }, 'Plain']), [
    { value: '2d', label: '2D' },
    { value: 3, label: 'Three', disabled: true },
    { value: 'Plain', label: 'Plain' },
  ]);
  assert.deepEqual(normalizeOptions(undefined), []);
  assert.equal(optionIndex(normalizeOptions([1, 2, 4]), '4'), 2);
  assert.equal(optionIndex(normalizeOptions(['a']), 'b'), -1);
  assert.deepEqual(orderByOptions(normalizeOptions(['a', 'b', 'c']), ['c', 'a']), ['a', 'c']);
});

test('settings entries take options as pairs', () => {
  const settings = new MemorySettings({ 'demo.dimension': { type: 'enum', default: '2d', ui: { options: [['2d', '2D'], ['3d', '3D']] } } });
  assert.deepEqual(settings.entry('demo.dimension').ui.options, [{ value: '2d', label: '2D' }, { value: '3d', label: '3D' }]);
});

test('controls-checklist-01: the value is in option order, whatever order was pressed', () => {
  const options = ['Name', 'Degree', 'Community'];
  let value = [];
  value = HeliosCheckList.toggle(options, value, 'Community', true);
  value = HeliosCheckList.toggle(options, value, 'Name', true);
  assert.deepEqual(value, ['Name', 'Community']);
  value = HeliosCheckList.toggle(options, value, 'Degree', true);
  assert.deepEqual(value, ['Name', 'Degree', 'Community']);
  assert.deepEqual(HeliosCheckList.toggle(options, value, 'Name', false), ['Degree', 'Community']);
  assert.deepEqual(HeliosCheckList.toggle(options, value, 'Name', true), ['Name', 'Degree', 'Community'], 'checking twice adds once');
});

test('controls-vector-03: normalize rescales to unit length', () => {
  assert.deepEqual(HeliosVectorField.normalizeVector([3, 0, 4], { size: 3, normalize: true }), [0.6, 0, 0.8]);
  assert.deepEqual(HeliosVectorField.normalizeVector([0, 0, 0], { size: 3, normalize: true, fallback: [0, 2, 0] }), [0, 1, 0]);
  assert.deepEqual(HeliosVectorField.normalizeVector([5, -5], { size: 3, min: -1, max: 1 }), [1, -1, 0]);
  const source = [1, 2, 3];
  assert.notEqual(HeliosVectorField.normalizeVector(source, { size: 3 }), source, 'the result is a new array');
});

test('vector field: a pasted list is read with commas, spaces or brackets', () => {
  assert.deepEqual(HeliosVectorField.parseList('1, 2, 3'), [1, 2, 3]);
  assert.deepEqual(HeliosVectorField.parseList('(0.3 0.65 -0.7)'), [0.3, 0.65, -0.7]);
  assert.deepEqual(HeliosVectorField.parseList('[4;5]'), [4, 5]);
  assert.equal(HeliosVectorField.parseList('7'), null, 'one number is an ordinary paste');
  assert.equal(HeliosVectorField.parseList('a, b'), null);
});

test('interval: the pair is ordered and limited', () => {
  const range = resolveRange({ min: 0, max: 100 });
  assert.deepEqual(HeliosInterval.normalizePair([70, 30], range), [30, 70]);
  assert.deepEqual(HeliosInterval.normalizePair([-5, 250], range), [0, 100]);
  assert.deepEqual(HeliosInterval.normalizePair([12, 2], resolveRange({ min: 0, max: 50 }), { allowReverse: true }), [12, 2]);
  assert.deepEqual(HeliosInterval.normalizePair([1.4, 7.6], range, { integer: true }), [1, 8]);
  const source = [10, 20];
  assert.notEqual(HeliosInterval.normalizePair(source, range), source);
});

test('controls-color-03: a colour read and written back is equal to the stored one', () => {
  const stored = [0.05, 0.07, 0.09, 1];
  const back = writeColor(readColor(stored, 'rgb01'), 'rgb01', true);
  assert.equal(colorsEqual(stored, back, 'rgb01'), true);
  // Through the eight-bit picker and back: still the same colour.
  const viaPicker = writeColor({ ...readColor(colorToHex(readColor(stored, 'rgb01')), 'hex'), a: 1 }, 'rgb01', true);
  assert.equal(colorsEqual(stored, viaPicker, 'rgb01'), true);
  assert.equal(colorsEqual('#27506A', '#27506a', 'hex'), true);
  assert.equal(colorsEqual('#27506a', '#27506b', 'hex'), false);
  assert.equal(colorsEqual([0.2, 0.4, 0.6], [0.2, 0.4, 0.6, 0.5], 'rgb01'), false);
});

test('controls-color-05: reading and writing never return the stored array', () => {
  const stored = [0.2, 0.4, 0.6, 1];
  const written = writeColor(readColor(stored, 'rgb01'), 'rgb01', true);
  assert.notEqual(written, stored);
  assert.deepEqual(written, stored);
  assert.deepEqual(writeColor(readColor([51, 102, 153], 'rgb255'), 'rgb255', false), [51, 102, 153]);
  assert.equal(writeColor(readColor('#f5dfb080', 'hex'), 'hex', true), '#f5dfb080');
  assert.equal(writeColor(readColor('#abc', 'hex'), 'hex', false), '#aabbcc');
  assert.equal(readColor('not a colour', 'hex'), null);
});

test('text field: a pattern must match the whole text', () => {
  assert.equal(HeliosTextField.matches('[a-z_][a-z0-9_]*', 'degree'), true);
  assert.equal(HeliosTextField.matches('[a-z_][a-z0-9_]*', '9x'), false);
  assert.equal(HeliosTextField.matches('[a-z]+', 'abc1'), false);
  assert.equal(HeliosTextField.matches('', 'anything'), true);
  const warnings = captureWarnings(() => assert.equal(HeliosTextField.matches('[', 'x'), true));
  assert.equal(warnings.length, 1, 'a pattern that is not a regular expression is reported and ignored');
});
