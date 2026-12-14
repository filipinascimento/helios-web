// The build plugin that blanks the comments in front of class members (scripts/bundle/withoutMemberComments.mjs).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';

import { blankComments, classMemberGaps, withoutMemberComments } from '../scripts/bundle/withoutMemberComments.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const SOURCE = `
/** A registry. */
export class Registry {
  // The collections are made in the constructor.
  /** Panels by id. @type {Map<string, object>} */
  panels = new Map();

  /**
   * Makes an entry.
   * @param {string} id
   */
  make(id) {
    // a line inside a method
    return /* @__PURE__ */ entry(id, 'https://example.org/a//b', \`/* not a comment */ \${id}\`);
  }
  /*! kept: a licence */
  static tag = 'registry';
}

/* @__NO_SIDE_EFFECTS__ */
export function entry(id, link, text) {
  return { id, link, text };
}
`;

async function bundle(plugins) {
  const work = join(ROOT, 'node_modules/.cache/helios-build-tests/member-comments');
  mkdirSync(work, { recursive: true });
  const entry = join(work, 'entry.js');
  writeFileSync(entry, SOURCE);
  const result = await build({
    configFile: false,
    root: work,
    logLevel: 'error',
    plugins,
    build: { write: false, reportCompressedSize: false, target: 'esnext', lib: { entry, formats: ['es'], fileName: () => 'out.js' } },
  });
  return (Array.isArray(result) ? result : [result])[0].output[0].code;
}

test('the ES build keeps the comments in front of class members, which is why the plugin exists', async () => {
  const code = await bundle([]);
  assert.match(code, /Panels by id/);
  assert.match(code, /Makes an entry/);
  assert.doesNotMatch(code, /a line inside a method/, 'the minifier removes the other comments itself');
});

test('with the plugin the comments of class members are gone, and the marks a bundler reads stay', async () => {
  const code = await bundle([withoutMemberComments()]);
  for (const text of ['Panels by id', 'Makes an entry', 'The collections are made', 'A registry']) assert.ok(!code.includes(text), text);
  assert.match(code, /\/\* @__PURE__ \*\//, 'a call marked pure stays marked');
  assert.match(code, /@__NO_SIDE_EFFECTS__/, 'a function marked free of side effects stays marked');
  assert.match(code, /kept: a licence/, 'a licence comment stays');
  // What looks like a comment inside a string or a template is text, and stays.
  assert.ok(code.includes('https://example.org/a//b'));
  assert.ok(code.includes('/* not a comment */'));
  // The class still has its members.
  assert.match(code, /panels = /);
  assert.match(code, /static tag = "registry"/);
});

test('a comment is replaced by spaces of the same length, so no position moves', () => {
  const code = 'class A {\n  /** one */\n  a = 1;\n  // two\n  b() {}\n}\n';
  // The tree a parser gives for it, with the positions of the body and of its two members.
  const node = (type, text, more = {}) => ({ type, start: code.indexOf(text), end: code.indexOf(text) + text.length, ...more });
  const body = { type: 'ClassBody', start: code.indexOf('{'), end: code.lastIndexOf('}') + 1, body: [node('PropertyDefinition', 'a = 1;'), node('MethodDefinition', 'b() {}')] };
  const ast = { type: 'Program', start: 0, end: code.length, body: [{ type: 'ClassDeclaration', start: 0, end: body.end, body }] };
  const blanked = blankComments(code, classMemberGaps(ast));
  assert.equal(blanked.length, code.length);
  assert.equal(blanked.split('\n').length, code.split('\n').length);
  assert.equal(blanked, 'class A {\n            \n  a = 1;\n        \n  b() {}\n}\n');
  assert.equal(blankComments(code, []), code);
});
