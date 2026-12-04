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
import { fuzzyScore, rankBenchCommands } from '../src/palette';
import { mapHundredRabbitsThemeToTokens, parseHundredRabbitsTheme } from '../src/theme';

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

const THEME_SVG = `<svg width="96px" height="64px" xmlns="http://www.w3.org/2000/svg" baseProfile="full" version="1.1">
  <rect width='96' height='64'  id='background' fill='#E0B1CB'></rect>
  <circle cx='24' cy='24' r='8' id='f_high' fill='#231F20'></circle>
  <circle cx='40' cy='24' r='8' id='f_med' fill='#FFFFFF'></circle>
  <circle cx='56' cy='24' r='8' id='f_low' fill='#BE95C4'></circle>
  <circle cx='72' cy='24' r='8' id='f_inv' fill='#E0B1CB'></circle>
  <circle cx='24' cy='40' r='8' id='b_high' fill='#FFFFFF'></circle>
  <circle cx='40' cy='40' r='8' id='b_med' fill='#5E548E'></circle>
  <circle cx='56' cy='40' r='8' id='b_low' fill='#BE95C4'></circle>
  <circle cx='72' cy='40' r='8' id='b_inv' fill='#9F86C0'></circle>
</svg>`;

test('parses a Hundred Rabbits theme SVG and maps it onto bench tokens', () => {
  const t = parseHundredRabbitsTheme(THEME_SVG);
  assert.ok(t);
  assert.equal(t!.background, '#e0b1cb');
  assert.equal(t!.b_inv, '#9f86c0');
  const vars = mapHundredRabbitsThemeToTokens(t!);
  assert.equal(vars['--ink-primary'], '#231f20');
  assert.equal(vars['--cta-bg'], '#9f86c0');
  assert.equal(vars['--accent-warn'], undefined, 'warn keeps the built-in amber');
});

test('ordinary SVG artwork is not mistaken for a theme', () => {
  assert.equal(parseHundredRabbitsTheme('<svg><rect id="background" fill="#000"/></svg>'), null);
  assert.equal(parseHundredRabbitsTheme('not svg at all'), null);
  const partial = THEME_SVG.replace(/<circle[^>]*id='b_inv'[^>]*><\/circle>/, '');
  assert.equal(parseHundredRabbitsTheme(partial), null, 'all 9 ids are required');
});
