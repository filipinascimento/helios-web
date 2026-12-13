// Open checks of docs/ui/spec/05_panels.md that run in Node.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { ROOT } from '../scripts/ui-checks.mjs';
import { UIRegistry, registerBuiltinViews } from '../src/ui/index.js';

// The rows of the table "8.5 Built-in panels": id, name, rail label, group, width, tab ids, section ids.
function builtinPanelTable() {
  const text = readFileSync(join(ROOT, 'docs/ui/spec/05_panels.md'), 'utf8');
  const start = text.indexOf('### 8.5 Built-in panels');
  const end = text.indexOf('### Checks', start);
  assert.ok(start > 0 && end > start, 'the section 8.5 of 05_panels.md is found');
  const ids = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
  return text.slice(start, end).split('\n')
    .filter((line) => line.startsWith('| `'))
    .map((line) => {
      const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
      return {
        id: ids(cells[0])[0],
        name: cells[1],
        shortName: cells[2],
        group: cells[3],
        width: Number(cells[4]),
        tabs: ids(cells[5]),
        sections: ids(cells[6]),
      };
    });
}

test('panels-registry-07: each row of the table of built-in panels matches ui.panels.get(id)', () => {
  const rows = builtinPanelTable();
  assert.equal(rows.length, 8, 'the table has the eight built-in panels');
  const registry = registerBuiltinViews(new UIRegistry());
  const problems = [];
  for (const row of rows) {
    const spec = registry.panels.get(row.id);
    if (!spec) {
      problems.push(`${row.id}: not registered`);
      continue;
    }
    const actual = {
      id: row.id,
      name: spec.name,
      shortName: spec.shortName,
      group: spec.group,
      width: spec.width,
      tabs: Object.keys(spec.tabs),
      sections: Object.keys(spec.sections ?? {}),
    };
    try {
      assert.deepEqual(actual, row);
    } catch {
      problems.push(`${row.id}: table ${JSON.stringify(row)}, registry ${JSON.stringify(actual)}`);
    }
  }
  assert.deepEqual(problems, []);
});
