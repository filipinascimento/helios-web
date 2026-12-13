// The values of the inspector grid: docs/ui/spec/09_data_and_charts.md, section 8, behaviour 2 to 5.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inspectorControlKind, inspectorValueText, inspectorValuesMatch, parseInspectorValue,
} from '../src/ui/components/data/inspectorValues.js';

test('values match by deep equality: vectors and weighted categories', () => {
  assert.equal(inspectorValuesMatch(3, 3), true);
  assert.equal(inspectorValuesMatch(3, 4), false);
  assert.equal(inspectorValuesMatch(Number.NaN, Number.NaN), true);
  assert.equal(inspectorValuesMatch(5n, 5n), true);
  assert.equal(inspectorValuesMatch('a', 'a'), true);
  assert.equal(inspectorValuesMatch([1, 2], [1, 2]), true);
  assert.equal(inspectorValuesMatch([1, 2], [1, 3]), false);
  assert.equal(inspectorValuesMatch([1, 2], [1, 2, 3]), false);
  assert.equal(inspectorValuesMatch([{ id: 1, weight: 0.5 }], [{ id: 1, weight: 0.5 }]), true);
  assert.equal(inspectorValuesMatch([{ id: 1, weight: 0.5 }], [{ id: 1, weight: 2 }]), false);
  assert.equal(inspectorValuesMatch({ id: 1, weight: 1 }, { id: 2, weight: 1 }), false);
  assert.equal(inspectorValuesMatch([1], 1), false);
  assert.equal(inspectorValuesMatch(null, undefined), false);
});

test('the text of a value: a category label, a vector, a weighted category', () => {
  const choices = [{ id: 0, label: 'west' }, { id: 1, label: 'east' }];
  assert.equal(inspectorValueText(1, { type: 'category', choices }), 'east');
  assert.equal(inspectorValueText(7, { type: 'Category', choices }), '7');
  assert.equal(inspectorValueText([4, 9], { type: 'unsignedInteger' }), '4, 9');
  assert.equal(inspectorValueText([{ id: 2, weight: 0.5 }, { id: 3, weight: 2 }], { type: 'multiCategory' }), '2 (0.5), 3 (2)');
  assert.equal(inspectorValueText('Myriel', { type: 'string' }), 'Myriel');
  assert.equal(inspectorValueText(12n, { type: 'bigInteger' }), '12');
  assert.equal(inspectorValueText(null), '');
  assert.equal(inspectorValueText(undefined), '');
});

test('the control of a value: a select for a category and a boolean, a text field otherwise, text when not editable', () => {
  assert.equal(inspectorControlKind({ type: 'category', editable: true }, true), 'select');
  assert.equal(inspectorControlKind({ type: 'boolean', editable: true }, true), 'select');
  assert.equal(inspectorControlKind({ type: 'float', editable: true }, true), 'text');
  assert.equal(inspectorControlKind({ type: 'float', editable: true, dimension: 1 }, true), 'text');
  assert.equal(inspectorControlKind({ type: 'integer', editable: true, dimension: 2 }, true), 'vector');
  assert.equal(inspectorControlKind({ type: 'integer', editable: true, dimension: 2 }, false), 'none');
  assert.equal(inspectorControlKind({ type: 'string', editable: true }, true), 'text');
  assert.equal(inspectorControlKind({ type: 'float', editable: true }, false), 'none');
  assert.equal(inspectorControlKind({ type: 'multiCategory', editable: false }, true), 'none');
});

test('typed text is parsed by the attribute type', () => {
  assert.deepEqual(parseInspectorValue('37', 'unsignedInteger'), { ok: true, value: 37 });
  assert.deepEqual(parseInspectorValue(' 2.5 ', 'float'), { ok: true, value: 2.5 });
  assert.deepEqual(parseInspectorValue(2, 'category'), { ok: true, value: 2 });
  assert.equal(Number.isNaN(parseInspectorValue('', 'double').value), true);
  assert.equal(Number.isNaN(parseInspectorValue('abc', 'integer').value), true);
  assert.deepEqual(parseInspectorValue('true', 'boolean'), { ok: true, value: true });
  assert.deepEqual(parseInspectorValue('false', 'Boolean'), { ok: true, value: false });
  assert.deepEqual(parseInspectorValue('maybe', 'boolean'), { ok: false });
  assert.deepEqual(parseInspectorValue(' padded ', 'string'), { ok: true, value: ' padded ' });
  assert.deepEqual(parseInspectorValue('-9007199254740993', 'bigInteger'), { ok: true, value: -9007199254740993n });
  assert.deepEqual(parseInspectorValue('1.5', 'unsignedBigInteger'), { ok: true, value: '1.5' });
});

test('a vector is parsed by components, and the wrong number of components is refused', () => {
  assert.deepEqual(parseInspectorValue('4, 9', 'unsignedInteger', 2), { ok: true, value: [4, 9] });
  assert.deepEqual(parseInspectorValue('1,2,3', 'float', 3), { ok: true, value: [1, 2, 3] });
  assert.deepEqual(parseInspectorValue('5', 'unsignedInteger', 2), { ok: false });
  assert.deepEqual(parseInspectorValue('1, 2, 3', 'unsignedInteger', 2), { ok: false });
});
