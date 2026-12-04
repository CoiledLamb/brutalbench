import { BENCH_APPS, type BenchAppId, resolveSiblingUrl } from './apps';
import {
  BENCH_RESERVED_KBD,
  type BenchCommand,
  type BenchCommandRegistry,
  bindBenchCommandKeys,
  createBenchCommandRegistry,
  formatKbd,
  hasBenchEscape,
  isBenchUiHidden,
  popBenchEscape,
  pushBenchEscape,
  setBenchUiHidden,
  toggleBenchUiHidden,
} from './commands';
import { clearBenchCustomTheme, hasBenchCustomTheme, importBenchThemeFile, toggleBenchTheme } from './theme';
import { showBenchToast } from './toast';

/* ---------- fuzzy matching ---------- */

/**
 * Scores `query` against `text`: every query character must appear in order.
 * Contiguous runs and word starts score higher. Returns 0 for no match.
 */
export function fuzzyScore(query: string, text: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = text.toLowerCase();
  if (t.includes(q)) return 1000 - t.indexOf(q) + (t.startsWith(q) ? 500 : 0);
  let score = 0;
  let ti = 0;
  let run = 0;
  for (const ch of q) {
    if (ch === ' ') continue;
    const found = t.indexOf(ch, ti);
    if (found < 0) return 0;
    const wordStart = found === 0 || /[\s._\-/]/.test(t[found - 1]);
    run = found === ti ? run + 1 : 0;
    score += 1 + run * 3 + (wordStart ? 5 : 0);
    ti = found + 1;
  }
  return score;
}

export function rankBenchCommands(cmds: BenchCommand[], query: string): BenchCommand[] {
  if (!query.trim()) return cmds;
  return cmds
    .map((c, i) => {
      const fields = [c.label, c.group ?? '', ...(c.aliases ?? [])];
      const best = Math.max(...fields.map((f, fi) => fuzzyScore(query, f) * (fi === 0 ? 1 : 0.8)));
      return { c, i, best };
    })
    .filter((r) => r.best > 0)
    .sort((a, b) => b.best - a.best || a.i - b.i)
    .map((r) => r.c);
}

/* ---------- shared overlay ---------- */

function makeOverlay(className: string, label: string) {
  const scrim = document.createElement('div');
  scrim.className = `bench-overlay ${className}`;
  scrim.hidden = true;
  const box = document.createElement('div');
  box.className = 'bench-overlay-box';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', label);
  scrim.appendChild(box);
  document.body.appendChild(scrim);
  return { scrim, box };
}

/* ---------- command palette ---------- */

export interface BenchPaletteHandle {
  open: () => void;
  close: () => void;
  toggle: () => void;
  isOpen: () => boolean;
  destroy: () => void;
}

/** Monospace command list: type to filter, ↑↓ to move, ENTER to run, ESC to close. */
export function mountBenchCommandPalette(registry: BenchCommandRegistry): BenchPaletteHandle {
  const { scrim, box } = makeOverlay('bench-palette', 'Command palette');
  box.innerHTML = `
    <input class="bench-palette-input" type="text" spellcheck="false" autocomplete="off"
      placeholder="TYPE A COMMAND" aria-label="Search commands" role="combobox"
      aria-expanded="true" aria-controls="bench-palette-list" />
    <div class="bench-palette-list" id="bench-palette-list" role="listbox"></div>
    <div class="bench-overlay-foot"><span>↑↓ MOVE</span><span>ENTER RUN</span><span>ESC CLOSE</span><span>? ALL KEYS</span></div>`;
  const input = box.querySelector('input') as HTMLInputElement;
  const list = box.querySelector('.bench-palette-list') as HTMLElement;

  let rows: BenchCommand[] = [];
  let active = 0;
  let prevFocus: Element | null = null;
  let releaseEscape: (() => void) | null = null;

  const render = () => {
    rows = rankBenchCommands(registry.list().filter((c) => !c.hideInPalette), input.value);
    active = Math.min(active, Math.max(0, rows.length - 1));
    list.replaceChildren();
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'bench-palette-empty';
      empty.textContent = 'NO MATCHING COMMAND';
      list.appendChild(empty);
      input.removeAttribute('aria-activedescendant');
      return;
    }
    rows.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = 'bench-palette-row';
      row.id = `bench-palette-opt-${i}`;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', i === active ? 'true' : 'false');
      const label = document.createElement('span');
      label.className = 'bench-palette-label';
      label.textContent = c.label;
      const group = document.createElement('span');
      group.className = 'bench-palette-group';
      group.textContent = c.group ?? '';
      const kbd = document.createElement('kbd');
      kbd.className = 'bench-kbd';
      kbd.textContent = formatKbd(c.kbd);
      if (!c.kbd) kbd.hidden = true;
      row.append(label, group, kbd);
      row.addEventListener('mousemove', () => {
        if (active !== i) {
          active = i;
          syncActive();
        }
      });
      row.addEventListener('click', () => runActive(i));
      list.appendChild(row);
    });
    syncActive();
  };

  const syncActive = () => {
    list.querySelectorAll<HTMLElement>('.bench-palette-row').forEach((el, i) => {
      el.setAttribute('aria-selected', i === active ? 'true' : 'false');
      if (i === active) el.scrollIntoView({ block: 'nearest' });
    });
    input.setAttribute('aria-activedescendant', `bench-palette-opt-${active}`);
  };

  const runActive = (i = active) => {
    const c = rows[i];
    if (!c) return;
    close(false);
    void c.run();
  };

  const open = () => {
    if (!scrim.hidden) return;
    prevFocus = scrim.contains(document.activeElement) ? null : document.activeElement;
    input.value = '';
    active = 0;
    scrim.hidden = false;
    render();
    input.focus();
    releaseEscape = pushBenchEscape(() => close());
  };

  const close = (restoreFocus = true) => {
    if (scrim.hidden) return;
    if (scrim.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    scrim.hidden = true;
    releaseEscape?.();
    releaseEscape = null;
    if (restoreFocus && prevFocus instanceof HTMLElement && prevFocus.isConnected) prevFocus.focus();
  };

  input.addEventListener('input', () => {
    active = 0;
    render();
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || (ev.ctrlKey && ev.key === 'n')) {
      ev.preventDefault();
      active = rows.length ? (active + 1) % rows.length : 0;
      syncActive();
    } else if (ev.key === 'ArrowUp' || (ev.ctrlKey && ev.key === 'p')) {
      ev.preventDefault();
      active = rows.length ? (active - 1 + rows.length) % rows.length : 0;
      syncActive();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      runActive();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close();
    }
  });
  scrim.addEventListener('mousedown', (ev) => {
    if (ev.target === scrim) close();
  });
  const unsub = registry.subscribe(() => {
    if (!scrim.hidden) render();
  });

  return {
    open,
    close: () => close(),
    toggle: () => (scrim.hidden ? open() : close()),
    isOpen: () => !scrim.hidden,
    destroy: () => {
      close(false);
      unsub();
      scrim.remove();
    },
  };
}

/* ---------- shortcut legend ---------- */

/** A plain table of every bound key, grouped, read straight from the registry. */
export function mountBenchShortcutLegend(registry: BenchCommandRegistry): BenchPaletteHandle {
  const { scrim, box } = makeOverlay('bench-legend', 'Keyboard shortcuts');
  let releaseEscape: (() => void) | null = null;
  let prevFocus: Element | null = null;

  const render = () => {
    const groups = new Map<string, BenchCommand[]>();
    for (const c of registry.list()) {
      if (!c.kbd) continue;
      const g = c.group ?? 'STUDIO';
      groups.set(g, [...(groups.get(g) ?? []), c]);
    }
    box.replaceChildren();
    const head = document.createElement('div');
    head.className = 'bench-legend-head';
    head.innerHTML = '<span>KEYS</span>';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'bench-legend-close';
    closeBtn.textContent = 'ESC';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.addEventListener('click', () => close());
    head.appendChild(closeBtn);
    box.appendChild(head);
    const body = document.createElement('div');
    body.className = 'bench-legend-body';
    for (const [g, cmds] of groups) {
      const table = document.createElement('table');
      table.className = 'bench-legend-table';
      const cap = document.createElement('caption');
      cap.textContent = g;
      table.appendChild(cap);
      for (const c of cmds) {
        const tr = document.createElement('tr');
        const k = document.createElement('td');
        const kbd = document.createElement('kbd');
        kbd.className = 'bench-kbd';
        kbd.textContent = formatKbd(c.kbd);
        k.appendChild(kbd);
        const l = document.createElement('td');
        l.textContent = c.label;
        tr.append(k, l);
        table.appendChild(tr);
      }
      body.appendChild(table);
    }
    box.appendChild(body);
  };

  const open = () => {
    if (!scrim.hidden) return;
    prevFocus = scrim.contains(document.activeElement) ? null : document.activeElement;
    render();
    scrim.hidden = false;
    (box.querySelector('.bench-legend-close') as HTMLElement | null)?.focus();
    releaseEscape = pushBenchEscape(() => close());
  };
  const close = () => {
    if (scrim.hidden) return;
    if (scrim.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    scrim.hidden = true;
    releaseEscape?.();
    releaseEscape = null;
    if (prevFocus instanceof HTMLElement && prevFocus.isConnected) prevFocus.focus();
  };
  scrim.addEventListener('mousedown', (ev) => {
    if (ev.target === scrim) close();
  });

  return {
    open,
    close,
    toggle: () => (scrim.hidden ? open() : close()),
    isOpen: () => !scrim.hidden,
    destroy: () => {
      close();
      scrim.remove();
    },
  };
}

/* ---------- one-call suite setup ---------- */

export interface BenchCommandsOptions {
  currentApp: BenchAppId;
  /** Bring your own registry (e.g. to register studio commands first). */
  registry?: BenchCommandRegistry;
  /** Called after the dark/light toggle so the studio can update its own toggle button. */
  onThemeChange?: () => void;
  /** Route sibling navigation through the studio (e.g. to stash state). Defaults to `location.href`. */
  onNavigate?: (app: BenchAppId, url: string) => void;
  /** Leave out the theme commands. */
  themeCommands?: boolean;
}

export interface BenchCommandsHandle {
  registry: BenchCommandRegistry;
  palette: BenchPaletteHandle;
  legend: BenchPaletteHandle;
  destroy: () => void;
}

/**
 * Sets up the suite's reserved keys and commands in one call:
 * mod+K palette, ? legend, shift+\ hide UI, ESC unwinds, theme + studio-switch commands.
 * Studios then `registry.register(...)` their own commands (1–9 for generators).
 */
export function installBenchCommands(opts: BenchCommandsOptions): BenchCommandsHandle {
  const registry = opts.registry ?? createBenchCommandRegistry();
  const palette = mountBenchCommandPalette(registry);
  const legend = mountBenchShortcutLegend(registry);

  const suite: BenchCommand[] = [
    {
      id: 'bench.palette',
      label: 'COMMAND PALETTE',
      group: 'SUITE',
      kbd: BENCH_RESERVED_KBD.palette,
      global: true,
      hideInPalette: true,
      run: () => {
        legend.close();
        palette.toggle();
      },
    },
    {
      id: 'bench.legend',
      label: 'SHOW ALL KEYS',
      group: 'SUITE',
      kbd: BENCH_RESERVED_KBD.legend,
      aliases: ['shortcuts', 'help', 'keyboard'],
      run: () => {
        palette.close();
        legend.toggle();
      },
    },
    {
      id: 'bench.hide-ui',
      label: 'HIDE / SHOW INTERFACE',
      group: 'SUITE',
      kbd: BENCH_RESERVED_KBD.hideUi,
      aliases: ['zen', 'focus', 'fullscreen', 'chrome', 'minimize'],
      run: () => {
        toggleBenchUiHidden();
      },
    },
    {
      id: 'bench.escape',
      label: 'CLOSE',
      group: 'SUITE',
      kbd: BENCH_RESERVED_KBD.escape,
      global: true,
      hideInPalette: true,
      when: () => hasBenchEscape() || isBenchUiHidden(),
      run: () => {
        if (!popBenchEscape()) setBenchUiHidden(false);
      },
    },
  ];

  if (opts.themeCommands !== false) {
    suite.push(
      {
        id: 'bench.theme.toggle',
        label: 'TOGGLE DARK / LIGHT',
        group: 'THEME',
        aliases: ['theme', 'dark mode', 'light mode'],
        run: () => {
          toggleBenchTheme();
          opts.onThemeChange?.();
        },
      },
      {
        id: 'bench.theme.import',
        label: 'LOAD THEME FILE (.SVG)',
        group: 'THEME',
        aliases: ['hundred rabbits', '100r', 'colors', 'import'],
        run: () => {
          const picker = document.createElement('input');
          picker.type = 'file';
          picker.accept = '.svg,image/svg+xml';
          picker.addEventListener('change', async () => {
            const file = picker.files?.[0];
            if (!file) return;
            const ok = await importBenchThemeFile(file);
            showBenchToast(ok ? `THEME LOADED: ${file.name.toUpperCase()}` : 'NOT A THEME FILE', {
              tone: ok ? 'signal' : 'warn',
            });
            opts.onThemeChange?.();
          });
          picker.click();
        },
      },
      {
        id: 'bench.theme.reset',
        label: 'RESET THEME',
        group: 'THEME',
        when: hasBenchCustomTheme,
        run: () => {
          clearBenchCustomTheme();
          opts.onThemeChange?.();
        },
      }
    );
  }

  for (const app of BENCH_APPS) {
    if (app.id === opts.currentApp) continue;
    suite.push({
      id: `bench.go.${app.id}`,
      label: `OPEN ${app.name.toUpperCase()}`,
      group: 'SUITE',
      aliases: ['switch', 'studio', 'go'],
      run: () => {
        const url = resolveSiblingUrl(app.id);
        if (opts.onNavigate) opts.onNavigate(app.id, url);
        else window.location.href = url;
      },
    });
  }

  const unregister = registry.register(suite);
  const unbind = bindBenchCommandKeys(registry);

  return {
    registry,
    palette,
    legend,
    destroy: () => {
      unbind();
      unregister();
      palette.destroy();
      legend.destroy();
    },
  };
}
