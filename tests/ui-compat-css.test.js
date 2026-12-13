// The class names of 0.12 that the new components keep (docs/ui/spec/14_compatibility.md, section 10) exist for
// host style sheets and readers only. compat-css-02 (the source half): no style sheet of the library selects by
// them, and no module of the library looks an element up by them, so that removing them in 1.0 changes nothing the
// library draws. The one exception is theme/: its base sheet gives the 0.12 root `.helios-ui` the font and colour of
// a theme scope (docs/ui/spec/02_themes_and_tokens.md, section 2), and the theme sheet gives a host's
// `.helios-ui[data-theme]` the tokens of that theme (14, section 7). The browser half is tests/ui-compat-css.spec.js.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { themeCss } from '../src/ui/theme/Theme.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const UI = join(ROOT, 'src/ui');
// The library's folders, as tests/ui-source-rules.test.js lists them. The 0.12 interface beside them is not checked.
const FOLDERS = ['theme', 'core', 'components', 'views', 'workspace', 'compat'];
const ROOT_FILES = ['index.js', 'elements.js', 'defineHeliosUI.js', 'builtins.js', 'quickControls.js'];

function walk(folder) {
  const found = [];
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) found.push(...walk(path));
    else if (name.endsWith('.js')) found.push(path);
  }
  return found;
}

const files = [...FOLDERS.flatMap((folder) => walk(join(UI, folder))), ...ROOT_FILES.map((name) => join(UI, name))]
  .map((path) => ({ name: relative(UI, path).split('\\').join('/'), source: readFileSync(path, 'utf8') }));

const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

// The kept names of section 10, as selectors: `.helios-ui` and each name that starts with it.
const KEPT = Object.freeze([
  'helios-ui', 'helios-ui-panel', 'helios-ui-panel__header', 'helios-ui-panel__title', 'helios-ui-panel__actions',
  'helios-ui-panel__body', 'helios-ui-row', 'helios-ui-label', 'helios-ui-label__title', 'helios-ui-button',
  'helios-ui-select', 'helios-ui-number', 'helios-ui-text', 'helios-ui-dialog', 'helios-ui-dialog__title',
  'helios-ui-dialog__body', 'helios-ui-dialog__meta', 'helios-ui-dialog__actions',
]);
const SELECTOR = new RegExp(`\\.(${KEPT.join('|')})(?![\\w-])`, 'g');

// Where each kept name is written, and by which component (section 10, "Kept on").
const WRITTEN = Object.freeze({
  'helios-ui': ['workspace/HeliosWorkspace.js', 'core/HeliosScope.js'],
  'helios-ui-panel': ['components/surfaces/HeliosPanel.js'],
  'helios-ui-panel__header': ['components/surfaces/HeliosPanel.js'],
  'helios-ui-panel__title': ['components/surfaces/HeliosPanel.js'],
  'helios-ui-panel__actions': ['components/surfaces/HeliosPanel.js'],
  'helios-ui-panel__body': ['components/surfaces/HeliosPanel.js'],
  'helios-ui-row': ['components/settings/HeliosSettingRow.js'],
  'helios-ui-label': ['components/settings/HeliosSettingRow.js'],
  'helios-ui-label__title': ['components/settings/HeliosSettingRow.js'],
  'helios-ui-button': ['components/controls/HeliosButton.js'],
  'helios-ui-select': ['components/controls/HeliosSelect.js'],
  'helios-ui-number': ['components/controls/HeliosNumberField.js'],
  'helios-ui-text': ['components/controls/HeliosTextField.js'],
  'helios-ui-dialog': ['components/windows/HeliosDialog.js'],
  'helios-ui-dialog__title': ['components/windows/HeliosDialog.js'],
  'helios-ui-dialog__body': ['components/windows/HeliosDialog.js'],
  'helios-ui-dialog__actions': ['components/windows/HeliosDialog.js'],
});

function sheetsOf(file) {
  const sheets = [];
  for (const match of file.source.matchAll(/(?:css|Text\s*=\s*)`([\s\S]*?)`/g)) sheets.push(match[1].replace(/\/\*[\s\S]*?\*\//g, ''));
  return sheets;
}

test('compat-css-02: no style sheet of the library selects by a kept 0.12 class, apart from .helios-ui in theme/', () => {
  const violations = [];
  for (const file of files.filter((candidate) => candidate.name.endsWith('.styles.js'))) {
    const theme = file.name.startsWith('theme/');
    for (const css of sheetsOf(file)) {
      for (const [selector, name] of css.matchAll(SELECTOR)) {
        if (theme && name === 'helios-ui') continue;
        violations.push(`${file.name}: selects by ${selector}`);
      }
    }
  }
  // The theme sheet that Theme.js compiles: the host's 0.12 root, and no other kept name.
  for (const [selector, name] of themeCss().matchAll(SELECTOR)) {
    if (name !== 'helios-ui') violations.push(`theme/Theme.js (compiled): selects by ${selector}`);
  }
  assert.deepEqual(violations, []);
  assert.match(themeCss(), /:where\(\.helios-ui\[data-theme="light"\]:not\(\.helios-workspace, \.helios-scope\)\)/);
});

test('compat-css-02: no module of the library looks an element up by a kept 0.12 class', () => {
  const violations = [];
  for (const file of files.filter((candidate) => !candidate.name.endsWith('.styles.js') && !candidate.name.startsWith('theme/'))) {
    const source = withoutComments(file.source);
    for (const match of source.matchAll(/\b(?:querySelector(?:All)?|closest|matches|getElementsByClassName)\(\s*(['"`])([^'"`]*)\1/g)) {
      for (const [selector] of match[2].matchAll(SELECTOR)) violations.push(`${file.name}: ${match[0]} uses ${selector}`);
      if (match[0].startsWith('getElementsByClassName') && KEPT.includes(match[2].trim())) violations.push(`${file.name}: ${match[0]}`);
    }
  }
  assert.deepEqual(violations, []);
});

test('compat-css-01 (source): each kept class is written by the component its row names', () => {
  const missing = [];
  for (const [name, owners] of Object.entries(WRITTEN)) {
    for (const owner of owners) {
      const file = files.find((candidate) => candidate.name === owner);
      if (!file || !new RegExp(`['" ]${name}['" ]`).test(withoutComments(file.source))) missing.push(`${name} in ${owner}`);
    }
  }
  assert.deepEqual(missing, []);
});
