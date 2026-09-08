import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const LABELS_DIR = join(ROOT, 'src', 'labels');

function javascriptFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return javascriptFiles(path);
    return entry.isFile() && entry.name.endsWith('.js') ? [path] : [];
  });
}

test('rejected label runtime is unreachable and Helios has no private label controller', () => {
  assert.equal(existsSync(join(LABELS_DIR, 'SvgLabelController.js')), false);
  assert.equal(existsSync(join(LABELS_DIR, 'LabelStabilityEngine.js')), false);

  const heliosSource = readFileSync(join(ROOT, 'src', 'Helios.js'), 'utf8');
  assert.doesNotMatch(heliosSource, /\bSvgLabelController\b|\bLabelStabilityEngine\b/);
  assert.doesNotMatch(heliosSource, /this\._labels\b|requestFullReselect/);
  assert.match(heliosSource, /labels\(options\)/, 'the minimal public behavior facade remains');
  assert.doesNotMatch(heliosSource, /\bsetLabels\s*\(/, 'the legacy convenience alias is removed');
  assert.match(heliosSource, /labelsBehavior\?\.createSnapshot/, 'figure export delegates to the behavior');

  const publicSource = readFileSync(join(ROOT, 'src', 'index.js'), 'utf8');
  assert.doesNotMatch(publicSource, /SvgLabelController|LabelStabilityEngine/);
});

test('only HeliosLabelHost retains a broad Helios reference', () => {
  for (const path of javascriptFiles(LABELS_DIR)) {
    if (path.endsWith('/HeliosLabelHost.js')) continue;
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /this\.helios\b|context\?*\.helios\b/, path);
  }
});

test('label runtime owns no raw wall clock, timer, interval, or animation frame', () => {
  const forbidden = /\b(?:setTimeout|setInterval|requestAnimationFrame|cancelAnimationFrame|Date\.now|performance\.now)\b/;
  for (const path of javascriptFiles(LABELS_DIR)) {
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, forbidden, path);
  }
});
