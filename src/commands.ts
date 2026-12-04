import { isEditableTarget, isKeyOwnedByFocusedControl } from './shortcuts';

/**
 * One registry per studio drives three things that used to drift apart: the hotkeys,
 * the command palette, and the shortcut legend. Register a command once and it shows
 * up in all three with the same key.
 *
 * Key strings follow tldraw's `kbd` style: `'k'`, `'shift+\\'`, `'mod+k'`, `'1'`,
 * `'escape'`, with commas for alternates (`'mod+k,/'`). `mod` is ⌘ on Apple
 * platforms and ctrl elsewhere.
 */
export interface BenchCommand {
  /** Stable id, e.g. `'bench.palette'` or `'mimeo.export.png'`. */
  id: string;
  /** What the palette and legend show, e.g. `'EXPORT PNG'`. */
  label: string;
  /** Section in the legend and a dim tag in the palette, e.g. `'SUITE'`, `'GENERATOR'`. */
  group?: string;
  /** Hotkey(s). Leave out for palette-only commands. */
  kbd?: string;
  /** Extra words the palette matches on (`['archive']` lets "archive" find "MARK DONE"). */
  aliases?: string[];
  /** Hidden from the palette and legend while this returns false; its hotkey is ignored too. */
  when?: () => boolean;
  /** Fire even while a text field has focus (palette, escape). Off by default. */
  global?: boolean;
  /** Leave out of the palette list (still in the legend, still bound). */
  hideInPalette?: boolean;
  run: (ev?: KeyboardEvent) => void | Promise<void>;
}

/**
 * Keys every studio leaves alone so the suite feels like one tool.
 * `1`–`9` are reserved for each studio's generators / presets, in inspector order.
 */
export const BENCH_RESERVED_KBD = {
  palette: 'mod+k',
  legend: '?',
  hideUi: 'shift+\\',
  escape: 'escape',
} as const;

export const BENCH_GENERATOR_KBD = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

interface KbdChord {
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  return: 'enter',
  space: ' ',
  spacebar: ' ',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  del: 'delete',
  plus: '+',
};

/** Splits `'mod+shift+k'` into a chord. A trailing `+` (e.g. `'mod++'`) is the plus key. */
export function parseKbdChord(chord: string): KbdChord {
  const raw = chord.trim().toLowerCase();
  const parts = raw.endsWith('++') ? [...raw.slice(0, -2).split('+'), '+'] : raw.split('+');
  const out: KbdChord = { mod: false, ctrl: false, meta: false, alt: false, shift: false, key: '' };
  for (const p of parts) {
    if (p === 'mod' || p === 'cmdorctrl') out.mod = true;
    else if (p === 'ctrl' || p === 'control') out.ctrl = true;
    else if (p === 'cmd' || p === 'meta' || p === 'command') out.meta = true;
    else if (p === 'alt' || p === 'option' || p === 'opt') out.alt = true;
    else if (p === 'shift') out.shift = true;
    else out.key = KEY_ALIASES[p] ?? p;
  }
  return out;
}

export function parseKbd(kbd: string | undefined): KbdChord[] {
  if (!kbd) return [];
  // Split on commas, but a lone ',' or a trailing '+,' means the comma key itself.
  const chords: string[] = [];
  let buf = '';
  for (let i = 0; i < kbd.length; i++) {
    const ch = kbd[i];
    if (ch === ',' && buf.length > 0 && !buf.endsWith('+')) {
      chords.push(buf);
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf) chords.push(buf);
  return chords.map(parseKbdChord).filter((c) => c.key);
}

/** Physical-key fallbacks for keys whose `ev.key` changes with shift or layout. */
const CODE_FOR_KEY: Record<string, string> = {
  '\\': 'Backslash',
  '/': 'Slash',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '-': 'Minus',
  '=': 'Equal',
  '`': 'Backquote',
};

/** Keys typed with shift on most layouts: ignore the shift flag when matching them. */
const SHIFTED_SYMBOLS = new Set(['?', '!', '@', '#', '$', '%', '^', '&', '*', '(', ')', '_', '+', '{', '}', '|', ':', '"', '<', '>', '~']);

type KeyEventLike = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

export function chordMatches(chord: KbdChord, ev: KeyEventLike, apple = isApplePlatform()): boolean {
  const wantCtrl = chord.ctrl || (chord.mod && !apple);
  const wantMeta = chord.meta || (chord.mod && apple);
  if (Boolean(ev.ctrlKey) !== wantCtrl) return false;
  if (Boolean(ev.metaKey) !== wantMeta) return false;
  if (Boolean(ev.altKey) !== chord.alt) return false;

  const key = (ev.key || '').toLowerCase();
  const k = chord.key;

  if (/^[0-9]$/.test(k)) {
    // Digits: match the digit row or numpad by code so AZERTY (shift for digits) still works.
    if (!chord.shift && ev.shiftKey && key !== k) return false;
    return key === k || ev.code === `Digit${k}` || ev.code === `Numpad${k}`;
  }
  if (SHIFTED_SYMBOLS.has(k)) return key === k;
  if (Boolean(ev.shiftKey) !== chord.shift) return false;
  if (key === k) return true;
  const code = CODE_FOR_KEY[k];
  return Boolean(code && ev.code === code);
}

export function kbdMatches(kbd: string | undefined, ev: KeyEventLike, apple = isApplePlatform()): boolean {
  return parseKbd(kbd).some((c) => chordMatches(c, ev, apple));
}

const KEY_LABELS: Record<string, string> = {
  escape: 'ESC',
  enter: 'ENTER',
  ' ': 'SPACE',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  backspace: 'BKSP',
  delete: 'DEL',
  tab: 'TAB',
};

/** `'mod+k'` → `'CTRL K'` (or `'⌘K'` on Apple). First chord only. */
export function formatKbd(kbd: string | undefined, apple = isApplePlatform()): string {
  const chord = parseKbd(kbd)[0];
  if (!chord) return '';
  const key = KEY_LABELS[chord.key] ?? chord.key.toUpperCase();
  if (apple) {
    const mods = `${chord.ctrl ? '⌃' : ''}${chord.alt ? '⌥' : ''}${chord.shift ? '⇧' : ''}${chord.mod || chord.meta ? '⌘' : ''}`;
    return mods + key;
  }
  const mods: string[] = [];
  if (chord.mod || chord.ctrl) mods.push('CTRL');
  if (chord.meta) mods.push('WIN');
  if (chord.alt) mods.push('ALT');
  if (chord.shift) mods.push('SHIFT');
  return [...mods, key].join(' ');
}

function normalizeChordId(c: KbdChord): string {
  return `${c.mod ? 'mod+' : ''}${c.ctrl ? 'ctrl+' : ''}${c.meta ? 'meta+' : ''}${c.alt ? 'alt+' : ''}${c.shift && !SHIFTED_SYMBOLS.has(c.key) ? 'shift+' : ''}${c.key}`;
}

export interface BenchCommandRegistry {
  /** Adds commands; returns a disposer. A repeated id replaces the earlier command. */
  register: (cmds: BenchCommand | BenchCommand[]) => () => void;
  get: (id: string) => BenchCommand | undefined;
  /** Commands whose `when` passes, in registration order. */
  list: () => BenchCommand[];
  /** Runs a command by id if it exists and is enabled. Returns true if it ran. */
  run: (id: string, ev?: KeyboardEvent) => boolean;
  /** The enabled command bound to this key event, if any. */
  match: (ev: KeyEventLike) => BenchCommand | undefined;
  /** Pairs of command ids that share a key. Empty when the keymap is clean. */
  conflicts: () => Array<{ kbd: string; ids: string[] }>;
  /** Notified after register/unregister so open palettes can refresh. */
  subscribe: (fn: () => void) => () => void;
}

export function createBenchCommandRegistry(): BenchCommandRegistry {
  const cmds = new Map<string, BenchCommand>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((fn) => fn());

  const enabled = (c: BenchCommand) => {
    try {
      return c.when ? c.when() : true;
    } catch {
      return false;
    }
  };

  const registry: BenchCommandRegistry = {
    register(input) {
      const list = Array.isArray(input) ? input : [input];
      for (const c of list) cmds.set(c.id, c);
      const dupes = registry.conflicts().filter((d) => d.ids.some((id) => list.some((c) => c.id === id)));
      for (const d of dupes) {
        console.warn(`[brutalbench] key ${d.kbd} is bound to more than one command: ${d.ids.join(', ')}`);
      }
      notify();
      return () => {
        for (const c of list) if (cmds.get(c.id) === c) cmds.delete(c.id);
        notify();
      };
    },
    get: (id) => cmds.get(id),
    list: () => [...cmds.values()].filter(enabled),
    run(id, ev) {
      const c = cmds.get(id);
      if (!c || !enabled(c)) return false;
      void c.run(ev);
      return true;
    },
    match(ev) {
      for (const c of cmds.values()) {
        if (c.kbd && kbdMatches(c.kbd, ev) && enabled(c)) return c;
      }
      return undefined;
    },
    conflicts() {
      const byKey = new Map<string, string[]>();
      for (const c of cmds.values()) {
        for (const chord of parseKbd(c.kbd)) {
          const k = normalizeChordId(chord);
          byKey.set(k, [...(byKey.get(k) ?? []), c.id]);
        }
      }
      return [...byKey.entries()].filter(([, ids]) => ids.length > 1).map(([kbd, ids]) => ({ kbd, ids }));
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return registry;
}

/**
 * Installs one keydown listener that dispatches to the registry. Text fields and
 * focused controls keep their keys unless a command is `global`.
 */
export function bindBenchCommandKeys(registry: BenchCommandRegistry, target: Window | HTMLElement = window): () => void {
  const listener = (raw: Event) => {
    const ev = raw as KeyboardEvent;
    if (ev.defaultPrevented || ev.isComposing) return;
    const cmd = registry.match(ev);
    if (!cmd) return;
    if (!cmd.global && (isEditableTarget(ev.target) || isKeyOwnedByFocusedControl(ev))) return;
    ev.preventDefault();
    void cmd.run(ev);
  };
  target.addEventListener('keydown', listener);
  return () => target.removeEventListener('keydown', listener);
}

/* ---------- escape stack: esc always closes the topmost thing ---------- */

const escapeStack: Array<() => void> = [];

/** Push a closer for an overlay you just opened; call the returned function when it closes. */
export function pushBenchEscape(close: () => void): () => void {
  escapeStack.push(close);
  return () => {
    const i = escapeStack.lastIndexOf(close);
    if (i >= 0) escapeStack.splice(i, 1);
  };
}

/** Runs the topmost closer. Returns false when nothing was open. */
export function popBenchEscape(): boolean {
  const close = escapeStack.pop();
  if (!close) return false;
  close();
  return true;
}

export function hasBenchEscape(): boolean {
  return escapeStack.length > 0;
}

/* ---------- hide-UI mode ---------- */

const HIDE_UI_EVENT = 'brutalbench:ui-hidden';

export function isBenchUiHidden(): boolean {
  return typeof document !== 'undefined' && document.documentElement.getAttribute('data-bench-ui') === 'hidden';
}

/**
 * Collapses the studio chrome (topbar, inspector, stage toolbar) so only the stage
 * shows. Mark extra chrome with `data-bench-chrome`; see shell.css for the selectors.
 */
export function setBenchUiHidden(hidden: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (hidden) root.setAttribute('data-bench-ui', 'hidden');
  else root.removeAttribute('data-bench-ui');
  window.dispatchEvent(new CustomEvent(HIDE_UI_EVENT, { detail: { hidden } }));
  // Stage controllers size themselves from the stage element; let them re-measure.
  window.dispatchEvent(new Event('resize'));
}

export function toggleBenchUiHidden(): boolean {
  const next = !isBenchUiHidden();
  setBenchUiHidden(next);
  return next;
}

export function onBenchUiHiddenChange(fn: (hidden: boolean) => void): () => void {
  const l = (e: Event) => fn(Boolean((e as CustomEvent).detail?.hidden));
  window.addEventListener(HIDE_UI_EVENT, l);
  return () => window.removeEventListener(HIDE_UI_EVENT, l);
}
