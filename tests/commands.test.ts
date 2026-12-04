import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BENCH_RESERVED_KBD,
  createBenchCommandRegistry,
  formatKbd,
  kbdMatches,
  parseKbd,
  popBenchEscape,
  pushBenchEscape,
} from '../src/commands';
import { fuzzyScore, rankBenchCommands } from '../src/command-palette';

const key = (k: string, extra: Partial<KeyboardEvent> = {}) =>
  ({ key: k, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra }) as KeyboardEvent;

test('parseKbd handles modifiers, alternates and the comma/plus keys', () => {
  assert.equal(parseKbd('mod+k,/').length, 2);
  assert.equal(parseKbd('shift+,')[0].key, ',');
  assert.equal(parseKbd(',')[0].key, ',');
  assert.equal(parseKbd('mod++')[0].key, '+');
  assert.equal(parseKbd('esc')[0].key, 'escape');
});

test('mod is ctrl off Apple and cmd on Apple', () => {
  assert.ok(kbdMatches('mod+k', key('k', { ctrlKey: true }), false));
  assert.ok(!kbdMatches('mod+k', key('k', { metaKey: true }), false));
  assert.ok(kbdMatches('mod+k', key('k', { metaKey: true }), true));
  assert.ok(!kbdMatches('mod+k', key('k'), false), 'plain k is not mod+k');
  assert.ok(kbdMatches('mod+k', key('K', { ctrlKey: true }), false), 'caps lock still matches');
});

test('reserved keys match what keyboards actually send', () => {
  // shift+\ sends key "|" on US layouts; match by physical code
  assert.ok(kbdMatches(BENCH_RESERVED_KBD.hideUi, key('|', { code: 'Backslash', shiftKey: true })));
  assert.ok(!kbdMatches(BENCH_RESERVED_KBD.hideUi, key('\\', { code: 'Backslash' })), 'plain \\ is not hide-UI');
  // ? needs shift on most layouts; shift is implied
  assert.ok(kbdMatches(BENCH_RESERVED_KBD.legend, key('?', { code: 'Slash', shiftKey: true })));
  assert.ok(kbdMatches(BENCH_RESERVED_KBD.escape, key('Escape')));
});

test('digits match the number row, numpad and AZERTY, not shifted symbols', () => {
  assert.ok(kbdMatches('1', key('1', { code: 'Digit1' })));
  assert.ok(kbdMatches('1', key('1', { code: 'Numpad1' })));
  assert.ok(kbdMatches('1', key('1', { code: 'Digit1', shiftKey: true })), 'AZERTY: shift+& gives 1');
  assert.ok(!kbdMatches('1', key('!', { code: 'Digit1', shiftKey: true })), 'QWERTY shift+1 is !');
});

test('letters respect shift', () => {
  assert.ok(kbdMatches('e', key('e')));
  assert.ok(!kbdMatches('e', key('E', { shiftKey: true })));
  assert.ok(kbdMatches('shift+e', key('E', { shiftKey: true })));
});

test('formatKbd reads plainly on both platforms', () => {
  assert.equal(formatKbd('mod+k', false), 'CTRL K');
  assert.equal(formatKbd('mod+k', true), '⌘K');
  assert.equal(formatKbd('shift+\\', false), 'SHIFT \\');
  assert.equal(formatKbd('escape', false), 'ESC');
  assert.equal(formatKbd('?', false), '?');
});

test('registry: match, when, conflicts, unregister', () => {
  const reg = createBenchCommandRegistry();
  let ran = '';
  let enabled = true;
  const warn = console.warn;
  const warnings: string[] = [];
  console.warn = (m: string) => warnings.push(m);
  try {
    const off = reg.register([
      { id: 'a', label: 'EXPORT PNG', kbd: 'e', run: () => { ran = 'a'; } },
      { id: 'b', label: 'RESEED', kbd: 'r', when: () => enabled, run: () => { ran = 'b'; } },
    ]);
    reg.register({ id: 'c', label: 'ERASE', kbd: 'e', run: () => {} });
    assert.equal(warnings.length, 1, 'duplicate key warns once');
    assert.deepEqual(reg.conflicts(), [{ kbd: 'e', ids: ['a', 'c'] }]);

    reg.match(key('e'))?.run();
    assert.equal(ran, 'a');
    enabled = false;
    assert.equal(reg.match(key('r')), undefined, 'disabled command does not bind');
    assert.equal(reg.list().length, 2);
    off();
    assert.equal(reg.get('a'), undefined);
  } finally {
    console.warn = warn;
  }
});

test('escape stack closes the topmost overlay first', () => {
  const closed: string[] = [];
  pushBenchEscape(() => closed.push('palette'));
  pushBenchEscape(() => closed.push('legend'));
  assert.ok(popBenchEscape());
  assert.ok(popBenchEscape());
  assert.ok(!popBenchEscape());
  assert.deepEqual(closed, ['legend', 'palette']);
});

test('palette ranking: substrings beat scattered letters, aliases count', () => {
  assert.ok(fuzzyScore('exp', 'EXPORT PNG') > fuzzyScore('exp', 'EXTRA POP'));
  assert.equal(fuzzyScore('zz', 'EXPORT'), 0);
  const cmds = [
    { id: 'x', label: 'HIDE / SHOW INTERFACE', aliases: ['zen'], run: () => {} },
    { id: 'y', label: 'EXPORT SVG', run: () => {} },
  ];
  assert.deepEqual(rankBenchCommands(cmds, 'zen').map((c) => c.id), ['x']);
  assert.deepEqual(rankBenchCommands(cmds, 'svg').map((c) => c.id), ['y']);
  assert.equal(rankBenchCommands(cmds, '').length, 2);
});

test('palette ranking: no mid-word scatter matches (png vs OPEN GEOMETER)', () => {
  assert.equal(fuzzyScore('png', 'OPEN GEOMETER'), 0);
  assert.ok(fuzzyScore('png', 'EXPORT PNG') > 0);
  // word-start initials and contiguous runs still match
  assert.ok(fuzzyScore('ep', 'EXPORT PNG') > 0);
  assert.ok(fuzzyScore('exp png', 'EXPORT PNG') > 0);
  assert.ok(fuzzyScore('og', 'OPEN GEOMETER') > 0);
  assert.ok(fuzzyScore('opgeo', 'OPEN GEOMETER') > 0);
  const cmds = [
    { id: 'geo', label: 'OPEN GEOMETER', run: () => {} },
    { id: 'png', label: 'EXPORT PNG', run: () => {} },
    { id: 'svg', label: 'EXPORT SVG', run: () => {} },
  ];
  assert.deepEqual(rankBenchCommands(cmds, 'png').map((c) => c.id), ['png']);
});
