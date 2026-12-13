// Shortcuts: docs/ui/spec/08_bars_and_tools.md, section 8, "Shortcut rules".
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  Shortcuts, formatShortcut, isApplePlatform, isTypingTarget, matchesShortcut, parseShortcut, shortcutId,
} from '../src/ui/core/shortcuts.js';

const key = (name, modifiers = '') => ({
  key: name,
  ctrlKey: modifiers.includes('c'),
  metaKey: modifiers.includes('m'),
  altKey: modifiers.includes('a'),
  shiftKey: modifiers.includes('s'),
});

test('bars-commands: a shortcut is modifiers and one key, read without regard to case', () => {
  assert.deepEqual(parseShortcut('Mod+S'), { mod: true, ctrl: false, alt: false, shift: false, meta: false, key: 's' });
  assert.deepEqual(parseShortcut(' shift + F6 '), { mod: false, ctrl: false, alt: false, shift: true, meta: false, key: 'f6' });
  assert.equal(parseShortcut('Delete').key, 'delete');
  assert.equal(parseShortcut('Space').key, ' ');
  assert.equal(parseShortcut('Esc').key, 'escape');
  assert.equal(parseShortcut('Mod++').key, '+');
  assert.equal(parseShortcut('+').key, '+');
  assert.equal(shortcutId('Shift+mod+S'), 'mod+shift+s');
  assert.equal(shortcutId('Alt+Space'), 'alt+space');
  for (const bad of ['', '  ', 'Mod', 'Mod+Shift', 'A+B', 'Mod+Mod+S', 'Mod+ +S', 7, null]) {
    assert.throws(() => parseShortcut(bad), (error) => error instanceof TypeError && error.message.startsWith('Helios UI: '), String(bad));
  }
});

test('bars-commands: a key event matches the key and exactly the modifiers; Mod is Ctrl, or Cmd on a Mac', () => {
  assert.equal(matchesShortcut('Mod+S', key('s', 'c'), { apple: false }), true);
  assert.equal(matchesShortcut('Mod+S', key('S', 'c'), { apple: false }), true);
  assert.equal(matchesShortcut('Mod+S', key('s', 'm'), { apple: false }), false);
  assert.equal(matchesShortcut('Mod+S', key('s', 'm'), { apple: true }), true);
  assert.equal(matchesShortcut('Mod+S', key('s', 'c'), { apple: true }), false);
  // One more modifier, or one fewer, is another shortcut.
  assert.equal(matchesShortcut('Mod+S', key('s', 'cs'), { apple: false }), false);
  assert.equal(matchesShortcut('Mod+Shift+S', key('S', 'cs'), { apple: false }), true);
  assert.equal(matchesShortcut('S', key('s', 'c'), { apple: false }), false);
  assert.equal(matchesShortcut('F6', key('F6'), { apple: false }), true);
  assert.equal(matchesShortcut('Shift+F6', key('F6', 's'), { apple: true }), true);
  assert.equal(matchesShortcut('Space', key(' '), { apple: false }), true);
  assert.equal(matchesShortcut('Delete', key('Backspace'), { apple: false }), false);
  assert.equal(matchesShortcut('Delete', { key: undefined }, { apple: false }), false);
});

test('bars-commands-05: a shortcut is shown for the platform', () => {
  assert.equal(formatShortcut('Mod+S', { apple: true }), '⌘S');
  assert.equal(formatShortcut('Mod+S', { apple: false }), 'Ctrl+S');
  assert.equal(formatShortcut('Mod+Shift+S', { apple: true }), '⇧⌘S');
  assert.equal(formatShortcut('Mod+Shift+S', { apple: false }), 'Ctrl+Shift+S');
  assert.equal(formatShortcut('Ctrl+Alt+Delete', { apple: true }), '⌃⌥Delete');
  assert.equal(formatShortcut('Shift+F6', { apple: false }), 'Shift+F6');
  assert.equal(formatShortcut('Escape', { apple: false }), 'Esc');
  assert.equal(formatShortcut('Alt+ArrowLeft', { apple: false }), 'Alt+←');
  assert.equal(formatShortcut('Space', { apple: true }), 'Space');
  // Mod and Meta are one key on a Mac; Mod and Ctrl are one elsewhere.
  assert.equal(formatShortcut('Mod+Meta+K', { apple: true }), '⌘K');
  assert.equal(formatShortcut('Mod+Ctrl+K', { apple: false }), 'Ctrl+K');

  assert.equal(isApplePlatform({ userAgentData: { platform: 'macOS' } }), true);
  assert.equal(isApplePlatform({ platform: 'MacIntel' }), true);
  assert.equal(isApplePlatform({ platform: 'iPhone' }), true);
  assert.equal(isApplePlatform({ platform: 'Win32' }), false);
  assert.equal(isApplePlatform({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }), false);
  assert.equal(isApplePlatform(null), false);
});

// An element as the shortcut code reads it.
const element = (localName, more = {}) => ({ nodeType: 1, localName, isContentEditable: false, getAttribute: (name) => more[name] ?? null, ...more });

test('bars-commands-02: where the user types, a shortcut without Mod is left to the field', () => {
  assert.equal(isTypingTarget(element('input', { type: 'text' })), true);
  assert.equal(isTypingTarget(element('input', { type: 'number' })), true);
  assert.equal(isTypingTarget(element('input', { type: 'range' })), true);
  assert.equal(isTypingTarget(element('input', { type: 'checkbox' })), false);
  assert.equal(isTypingTarget(element('textarea')), true);
  assert.equal(isTypingTarget(element('select')), true);
  assert.equal(isTypingTarget(element('div', { isContentEditable: true })), true);
  assert.equal(isTypingTarget(element('span', { role: 'slider' })), true);
  assert.equal(isTypingTarget(element('span', { role: 'spinbutton' })), true);
  assert.equal(isTypingTarget(element('span', { role: 'button' })), false);
  assert.equal(isTypingTarget(element('canvas')), false);
  assert.equal(isTypingTarget(null), false);
});

// Commands as a registry gives them.
function commandsOf(specs) {
  const listeners = new Set();
  const ran = [];
  return {
    specs,
    ran,
    entries: () => specs.map((spec) => [spec.id, spec]),
    subscribe(callback) { listeners.add(callback); return () => listeners.delete(callback); },
    enabled: (id) => specs.find((spec) => spec.id === id)?.enabled?.() !== false,
    run(id, argument) { ran.push([id, argument?.key ?? null]); return specs.find((spec) => spec.id === id)?.fails ? Promise.reject(new Error('failed')) : Promise.resolve(); },
    change(next) { specs.splice(0, specs.length, ...next); for (const listener of listeners) listener(); },
    listeners,
  };
}

const press = (name, modifiers, target = element('canvas')) => {
  const event = { ...key(name, modifiers), target, defaultPrevented: false, isComposing: false, composedPath: () => [target] };
  event.preventDefault = () => { event.defaultPrevented = true; };
  return event;
};

test('bars-commands-01, -02, -03: a shortcut runs its command; typing wins; a disabled command leaves the key to the browser', async () => {
  let canDelete = false;
  const commands = commandsOf([
    { id: 'workspace.save', label: 'Save workspace', shortcut: 'Mod+S' },
    { id: 'selection.delete', label: 'Delete selection', shortcut: ['Delete', 'Backspace'], enabled: () => canDelete },
    { id: 'panel.next', label: 'Next panel', shortcut: 'F6' },
    { id: 'lab.broken', label: 'Broken', shortcut: 'Mod+B', fails: true },
    { id: 'view.fit', label: 'Fit' },
  ]);
  const shortcuts = new Shortcuts({ commands, apple: false });
  assert.deepEqual(shortcuts.list(), [
    { shortcut: 'Mod+S', command: 'workspace.save', label: 'Save workspace', face: 'Ctrl+S', scope: '' },
    { shortcut: 'Delete', command: 'selection.delete', label: 'Delete selection', face: 'Delete', scope: '' },
    { shortcut: 'Backspace', command: 'selection.delete', label: 'Delete selection', face: '⌫', scope: '' },
    { shortcut: 'F6', command: 'panel.next', label: 'Next panel', face: 'F6', scope: '' },
    { shortcut: 'Mod+B', command: 'lab.broken', label: 'Broken', face: 'Ctrl+B', scope: '' },
  ]);
  assert.equal(shortcuts.faceOf('workspace.save'), 'Ctrl+S');
  assert.equal(shortcuts.faceOf('view.fit'), '');
  assert.equal(shortcuts.commandFor(key('s', 'c')), 'workspace.save');
  assert.equal(shortcuts.commandFor(key('s')), null);

  // On the canvas, in a text field and in a panel: Mod+S saves.
  for (const target of [element('canvas'), element('input', { type: 'text' }), element('div')]) {
    const event = press('s', 'c', target);
    assert.equal(shortcuts.handle(event), true);
    assert.equal(event.defaultPrevented, true);
  }
  await Promise.resolve();
  assert.deepEqual(commands.ran, [['workspace.save', 's'], ['workspace.save', 's'], ['workspace.save', 's']]);
  commands.ran.length = 0;

  // A disabled command does not run, and the key keeps its default.
  let event = press('Delete');
  assert.equal(shortcuts.handle(event), false);
  assert.equal(event.defaultPrevented, false);
  canDelete = true;
  // In a text field the key edits the text.
  event = press('Delete', '', element('input', { type: 'search' }));
  assert.equal(shortcuts.handle(event), false);
  assert.equal(event.defaultPrevented, false);
  event = press('Backspace', '', element('span', { role: 'slider' }));
  assert.equal(shortcuts.handle(event), false);
  // A function key types nothing: it runs its command in a text field too.
  event = press('F6', '', element('input', { type: 'text' }));
  assert.equal(shortcuts.handle(event), true);
  assert.equal(event.defaultPrevented, true);
  await Promise.resolve();
  assert.deepEqual(commands.ran.splice(0), [['panel.next', 'F6']]);
  // On the canvas it deletes.
  event = press('Backspace');
  assert.equal(shortcuts.handle(event), true);
  await Promise.resolve();
  assert.deepEqual(commands.ran, [['selection.delete', 'Backspace']]);
  commands.ran.length = 0;

  // An event another listener took, and a key of a text being composed, are left alone.
  event = press('s', 'c');
  event.defaultPrevented = true;
  assert.equal(shortcuts.handle(event), false);
  event = press('s', 'c');
  event.isComposing = true;
  assert.equal(shortcuts.handle(event), false);
  // A command that fails reports its own error: nothing is left unhandled.
  assert.equal(shortcuts.handle(press('b', 'c')), true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(commands.ran, [['lab.broken', 'b']]);
});

test('bars-commands: one command per shortcut, the later one wins with a warning; the table follows the commands', () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (message) => warnings.push(message);
  try {
    const commands = commandsOf([
      { id: 'workspace.save', label: 'Save workspace', shortcut: 'Mod+S' },
      { id: 'lab.snapshot', label: 'Save a snapshot', shortcut: 'Ctrl+S' },
      { id: 'lab.odd', label: 'Odd', shortcut: 'Mod+Shift' },
    ]);
    const shortcuts = new Shortcuts({ commands, apple: false });
    // Where Mod is Ctrl, "Mod+S" and "Ctrl+S" are one shortcut.
    assert.deepEqual(shortcuts.list().map((binding) => [binding.shortcut, binding.command]), [['Ctrl+S', 'lab.snapshot']]);
    assert.equal(shortcuts.faceOf('workspace.save'), '');
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /Ctrl\+S of the command "lab\.snapshot" is also the shortcut of "workspace\.save"\. It runs "lab\.snapshot"\./);
    assert.match(warnings[1], /"lab\.odd" has a shortcut that cannot be read/);
    // Asked again without a change: nothing is read again.
    shortcuts.list();
    assert.equal(warnings.length, 2);
    // On a Mac they are two.
    assert.deepEqual(new Shortcuts({ commands, apple: true }).list().map((binding) => binding.face), ['⌘S', '⌃S']);

    commands.change([{ id: 'workspace.save', label: 'Save workspace', shortcut: 'Mod+S' }]);
    assert.deepEqual(shortcuts.list().map((binding) => binding.command), ['workspace.save']);
    shortcuts.destroy();
    assert.equal(commands.listeners.size, 1);   // the Mac one above still follows
  } finally {
    console.warn = warn;
  }
  assert.throws(() => new Shortcuts({ commands: {} }), TypeError);
});

test('bars-commands: a shortcut with a scope is heard only where the focus is in that place', async () => {
  const commands = commandsOf([
    { id: 'selection.clear', label: 'Clear selection', shortcut: 'Escape', shortcutScope: 'canvas' },
    { id: 'lab.elsewhere', label: 'Elsewhere', shortcut: 'F2', shortcutScope: 'lab' },
  ]);
  const canvas = element('canvas');
  const shortcuts = new Shortcuts({ commands, apple: false, scopes: { canvas: (target) => target === canvas } });
  assert.deepEqual(shortcuts.list().map((binding) => [binding.command, binding.scope]), [['selection.clear', 'canvas'], ['lab.elsewhere', 'lab']]);
  // In a panel Escape is the panel's: the key is left alone.
  let event = press('Escape', '', element('button'));
  assert.equal(shortcuts.handle(event), false);
  assert.equal(event.defaultPrevented, false);
  event = press('Escape', '', canvas);
  assert.equal(shortcuts.handle(event), true);
  // A scope nobody described is never heard.
  assert.equal(shortcuts.handle(press('F2', '', canvas)), false);
  await Promise.resolve();
  assert.deepEqual(commands.ran, [['selection.clear', 'Escape']]);
});

test('bars-commands-04: keys are heard only inside what is listened to', () => {
  const commands = commandsOf([{ id: 'workspace.save', label: 'Save workspace', shortcut: 'Mod+S' }]);
  const shortcuts = new Shortcuts({ commands, apple: false });
  const targets = [0, 1].map(() => {
    const handlers = new Set();
    return {
      handlers,
      addEventListener: (type, handler) => { if (type === 'keydown') handlers.add(handler); },
      removeEventListener: (type, handler) => { handlers.delete(handler); },
    };
  });
  const stop = shortcuts.listen(targets[0]);
  assert.equal(shortcuts.listen(targets[0]), stop);
  assert.deepEqual(targets.map((target) => target.handlers.size), [1, 0]);
  const event = press('s', 'c');
  for (const handler of targets[0].handlers) handler(event);
  assert.equal(event.defaultPrevented, true);
  stop();
  assert.equal(targets[0].handlers.size, 0);
  shortcuts.listen(targets[1]);
  shortcuts.destroy();
  assert.equal(targets[1].handlers.size, 0);
});
