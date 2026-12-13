// Commands: docs/ui/spec/08_bars_and_tools.md, section 8.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CommandCollection, normalizeCommandSpec } from '../src/ui/core/commands.js';
import { Shortcuts } from '../src/ui/core/shortcuts.js';

test('bars-commands: a command is checked when it is registered, and a frozen copy is kept', () => {
  const run = () => {};
  const enabled = () => true;
  const given = { id: 'lab.snapshot', label: 'Save a snapshot', shortcut: ['Mod+Shift+S', 'F9'], enabled, run, group: 'lab', shortcutScope: 'canvas', extra: 1 };
  const kept = normalizeCommandSpec(given);
  assert.deepEqual(kept, { id: 'lab.snapshot', label: 'Save a snapshot', run, shortcut: ['Mod+Shift+S', 'F9'], enabled, group: 'lab', shortcutScope: 'canvas' });
  assert.ok(Object.isFrozen(kept) && Object.isFrozen(kept.shortcut));
  assert.deepEqual(normalizeCommandSpec({ id: 'a', run }), { id: 'a', label: '', run });
  assert.equal(normalizeCommandSpec({ id: 'a', run, shortcut: 'Mod+S' }).shortcut, 'Mod+S');
  for (const [value, words] of [
    [null, /a command is an object/],
    [{ run }, /has an id/],
    [{ id: 'a' }, /"a" has a function run/],
    [{ id: 'a', run, label: 7 }, /label/],
    [{ id: 'a', run, enabled: true }, /enabled/],
    [{ id: 'a', run, group: 3 }, /group/],
    [{ id: 'a', run, shortcutScope: true }, /shortcutScope/],
    [{ id: 'a', run, shortcut: 'Mod+Shift' }, /"a" has a shortcut that cannot be read\. the shortcut "Mod\+Shift" has no key\./],
  ]) {
    assert.throws(() => normalizeCommandSpec(value), (error) => error instanceof TypeError && words.test(error.message) && error.message.startsWith('Helios UI: '), JSON.stringify(value));
  }
});

test('bars-commands-03, -06: run resolves when the command finished, skips a disabled one, and reports an error before it rejects', async () => {
  const commands = new CommandCollection();
  const calls = [];
  let on = false;
  let finish;
  commands.register({ id: 'view.fit', label: 'Fit network', run: (argument) => { calls.push(['fit', argument]); return new Promise((resolve) => { finish = resolve; }); } });
  commands.register({ id: 'selection.delete', label: 'Delete selection', enabled: () => on, run: () => { calls.push(['delete']); } });
  commands.register({ id: 'lab.broken', label: 'Broken', run: () => { throw new Error('No network is open.'); } });
  commands.register({ id: 'lab.rejects', label: 'Rejects', run: () => Promise.reject(new Error('Out of space.')) });

  // An argument reaches the command; the promise waits for the command.
  let settled = false;
  const fitting = commands.run('view.fit', { padding: 4 }).then((value) => { settled = true; return value; });
  await Promise.resolve();
  assert.deepEqual(calls, [['fit', { padding: 4 }]]);
  assert.equal(settled, false);
  finish();
  assert.equal(await fitting, true);

  assert.deepEqual([commands.enabled('view.fit'), commands.enabled('selection.delete'), commands.enabled('lab.missing')], [true, false, false]);
  assert.equal(await commands.run('selection.delete'), false);
  on = true;
  assert.equal(await commands.run('selection.delete'), true);
  assert.deepEqual(calls.slice(1), [['delete']]);

  // With no listener the error is logged, so that it is never lost.
  const logged = [];
  const log = console.error;
  console.error = (error) => logged.push(error.message);
  try {
    await assert.rejects(commands.run('lab.broken'), /No network is open\./);
    assert.deepEqual(logged, ['No network is open.']);
    const reported = [];
    const stop = commands.onError((error, spec) => reported.push([spec.id, error.message]));
    await assert.rejects(commands.run('lab.broken'), /No network is open\./);
    await assert.rejects(commands.run('lab.rejects'), /Out of space\./);
    assert.deepEqual(reported, [['lab.broken', 'No network is open.'], ['lab.rejects', 'Out of space.']]);
    assert.equal(logged.length, 1);
    await assert.rejects(commands.run('lab.missing'), (error) => error instanceof RangeError && /no command is registered as "lab\.missing"/.test(error.message));
    assert.equal(reported.length, 2);
    stop();
    await assert.rejects(commands.run('lab.rejects'));
    assert.deepEqual([reported.length, logged.length], [2, 2]);
  } finally {
    console.error = log;
  }
});

test('bars-commands-04: a registry has its own commands over the ones it inherits, and its subscribers hear refresh', async () => {
  const shared = new CommandCollection();
  const first = new CommandCollection({ parent: shared });
  const second = new CommandCollection({ parent: shared });
  const ran = [];
  shared.register({ id: 'view.fit', label: 'Fit network', run: () => { ran.push('shared'); } });
  first.register({ id: 'workspace.save', label: 'Save workspace', shortcut: 'Mod+S', run: () => { ran.push('first'); } });
  second.register({ id: 'workspace.save', label: 'Save workspace', shortcut: 'Mod+S', run: () => { ran.push('second'); } });
  await first.run('workspace.save');
  await second.run('view.fit');
  assert.deepEqual(ran, ['first', 'shared']);
  assert.equal(shared.has('workspace.save'), false);
  // An error of an inherited command is reported where it was run.
  shared.register({ id: 'lab.broken', run: () => { throw new Error('broken'); } });
  const reported = [];
  first.onError(() => reported.push('first'));
  second.onError(() => reported.push('second'));
  shared.onError(() => reported.push('shared'));
  await assert.rejects(second.run('lab.broken'));
  assert.deepEqual(reported, ['second']);

  const heard = [];
  const stop = first.subscribe((change) => heard.push(`first:${change.type}:${change.id}`));
  second.subscribe((change) => heard.push(`second:${change.type}:${change.id}`));
  first.refresh();
  assert.deepEqual(heard.splice(0), ['first:refresh:']);
  // A refresh of the shared commands reaches every registry that inherits them.
  shared.refresh();
  assert.deepEqual(heard.splice(0).sort(), ['first:refresh:', 'second:refresh:']);
  shared.register({ id: 'view.zoom-in', run() {} });
  assert.deepEqual(heard.splice(0).sort(), ['first:register:view.zoom-in', 'second:register:view.zoom-in']);
  stop();
  first.refresh();
  shared.refresh();
  assert.deepEqual(heard.splice(0), ['second:refresh:']);

  // The shortcuts of a registry run its own command.
  const shortcuts = new Shortcuts({ commands: second, apple: false });
  assert.deepEqual(shortcuts.list().map((binding) => [binding.command, binding.face]), [['workspace.save', 'Ctrl+S']]);
  const event = { key: 's', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, target: null, preventDefault() { this.defaultPrevented = true; } };
  ran.length = 0;
  assert.equal(shortcuts.handle(event), true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(ran, ['second']);
});
