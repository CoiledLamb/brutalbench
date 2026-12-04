import { type BenchAppId, type BenchAssetKind, findBenchApp, getAcceptingBenchApps } from './apps';
import {
  type BenchAsset,
  type BenchAssetMeta,
  clearBenchAssets,
  deleteBenchAsset,
  getBenchAsset,
  listBenchAssetMeta,
  subscribeBenchEvents,
} from './bus';

export interface BenchTransferTrayOptions {
  currentApp: BenchAppId;
  /** Optional custom header title (defaults to `'BRUTALBENCH TRANSFER TRAY'`) */
  title?: string;
  /** Maximum items displayed in the list (defaults to 12) */
  limit?: number;
  /**
   * `'inbox'` (default) lists only assets sent to `currentApp` (plus untargeted pushes
   * from other studios); `'all'` lists the whole shared shelf. The viewer can switch
   * with the header toggle, and their choice is remembered per studio.
   */
  scope?: BenchTrayScope;
  /** Optional predicate to filter displayed metadata entries */
  filter?: (meta: BenchAssetMeta) => boolean;
  /** Label for the primary row action button (defaults to `'USE'`) */
  useLabel?: string;
  /** Empty-state message when no matching items are on the bus */
  emptyMessage?: string;
  /** Invoked with the hydrated full `BenchAsset` (including `blob`) when the user clicks `USE` */
  onSelectAsset: (asset: BenchAsset) => void | Promise<void>;
  /** Optional hook notified whenever the tray item count updates */
  onCountChange?: (count: number) => void;
}

export type BenchTrayScope = 'inbox' | 'all';

export interface BenchTransferTrayHandle {
  refresh: () => Promise<void>;
  getCount: () => number;
  getScope: () => BenchTrayScope;
  setScope: (scope: BenchTrayScope) => void;
  destroy: () => void;
}

function trayScopeKey(app: BenchAppId): string {
  return `brutalbench-tray-scope-${app}`;
}

function readSavedTrayScope(app: BenchAppId): BenchTrayScope | null {
  try {
    const v = window.localStorage.getItem(trayScopeKey(app));
    return v === 'inbox' || v === 'all' ? v : null;
  } catch {
    return null;
  }
}

/** True when `meta` was addressed to `app`, or pushed to every studio by a sibling. */
export function isBenchAssetForApp(meta: BenchAssetMeta, app: BenchAppId): boolean {
  if (meta.toApp) return meta.toApp === app;
  return meta.fromApp !== app;
}

/**
 * Mounts a leak-free shared BRUTALBENCH Transfer Tray inside `container`.
 * Uses lightweight `listBenchAssetMeta()` + `thumbDataUrl` (zero `Blob` deserialization
 * or `URL.createObjectURL` leaks during renders) and hydrates full `Blob`s only on click.
 */
export function mountBenchTransferTray(
  container: HTMLElement,
  opts: BenchTransferTrayOptions
): BenchTransferTrayHandle {
  const limit = opts.limit ?? 12;
  const title = opts.title ?? 'BRUTALBENCH TRANSFER TRAY';
  const useLabel = opts.useLabel ?? 'USE';
  const appName = findBenchApp(opts.currentApp)?.name ?? opts.currentApp.toUpperCase();
  const emptyAllMessage =
    opts.emptyMessage ??
    'No shared assets on the BRUTALBENCH bus yet. Push a plate or recipe from any sibling studio.';
  const emptyInboxMessage = `Nothing sent to ${appName} yet. Use SEND TO in a sibling studio, or switch to ALL to browse the shared shelf.`;

  let scope: BenchTrayScope = readSavedTrayScope(opts.currentApp) ?? opts.scope ?? 'inbox';
  let allItems: BenchAssetMeta[] = [];
  let items: BenchAssetMeta[] = [];
  let destroyed = false;
  let clearArmed = false;
  let clearArmTimer: number | undefined;

  const root = document.createElement('div');
  root.className = 'bench-tray';
  container.replaceChildren(root);

  const render = () => {
    if (destroyed) return;
    root.replaceChildren();

    const head = document.createElement('div');
    head.className = 'bench-tray-head';

    const titleSpan = document.createElement('span');
    titleSpan.textContent = `${title} (${items.length})`;
    head.appendChild(titleSpan);

    const controls = document.createElement('div');
    controls.className = 'bench-tray-controls';
    head.appendChild(controls);

    const scopeGroup = document.createElement('div');
    scopeGroup.className = 'bench-tray-scope';
    scopeGroup.setAttribute('role', 'group');
    scopeGroup.setAttribute('aria-label', 'Tray contents');
    for (const [value, label, hint] of [
      ['inbox', 'FOR ME', `Assets sent to ${appName}`],
      ['all', 'ALL', 'Everything on the shared Transfer Bus'],
    ] as const) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = value === 'all' ? `${label} ${allItems.length}` : label;
      btn.title = hint;
      btn.setAttribute('aria-pressed', scope === value ? 'true' : 'false');
      btn.addEventListener('click', () => setScope(value));
      scopeGroup.appendChild(btn);
    }
    controls.appendChild(scopeGroup);

    if (allItems.length > 0) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'bench-tray-clear';
      clearBtn.textContent = clearArmed ? 'CONFIRM CLEAR' : 'CLEAR';
      clearBtn.classList.toggle('armed', clearArmed);
      clearBtn.title = 'Clear all assets from the shared Transfer Bus (every studio)';
      clearBtn.addEventListener('click', () => {
        // Two-step: the bus is shared by every open studio, so one stray click must not wipe it
        if (!clearArmed) {
          clearArmed = true;
          window.clearTimeout(clearArmTimer);
          clearArmTimer = window.setTimeout(() => {
            clearArmed = false;
            render();
          }, 3000);
          render();
          root.querySelector<HTMLButtonElement>('.bench-tray-clear')?.focus();
          return;
        }
        clearArmed = false;
        window.clearTimeout(clearArmTimer);
        void clearBenchAssets().then(() => refresh());
      });
      controls.appendChild(clearBtn);
    }

    root.appendChild(head);

    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'bench-tray-empty';
      empty.textContent = scope === 'inbox' ? emptyInboxMessage : emptyAllMessage;
      root.appendChild(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'bench-tray-list';

    for (const meta of items.slice(0, limit)) {
      const row = document.createElement('div');
      row.className = 'bench-tray-row';

      const thumb = document.createElement('div');
      thumb.className = 'bench-tray-thumb';
      if (meta.thumbDataUrl) {
        const img = document.createElement('img');
        img.src = meta.thumbDataUrl;
        img.alt = meta.label;
        thumb.appendChild(img);
      } else {
        thumb.textContent = meta.kind === 'texture-recipe' ? 'RCP' : 'PLT';
      }
      row.appendChild(thumb);

      const info = document.createElement('div');
      info.className = 'bench-tray-info';
      const ttl = document.createElement('div');
      ttl.className = 'bench-tray-title';
      ttl.textContent = meta.label;
      ttl.title = meta.label;
      const sub = document.createElement('div');
      sub.className = 'bench-tray-meta';
      sub.textContent =
        scope === 'all'
          ? `${meta.fromApp.toUpperCase()} → ${meta.toApp ? meta.toApp.toUpperCase() : 'ANY'} · ${meta.kind}`
          : `${meta.fromApp.toUpperCase()} · ${meta.kind}`;
      info.appendChild(ttl);
      info.appendChild(sub);
      row.appendChild(info);

      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = 'bench-tray-use';
      useBtn.textContent = useLabel;
      useBtn.setAttribute('aria-label', `${useLabel} ${meta.label}`);
      useBtn.addEventListener('click', () => {
        void getBenchAsset(meta.id).then((full) => {
          if (full) {
            void opts.onSelectAsset(full);
          } else {
            // Expired or cleared elsewhere: drop the dead row
            scheduleRefresh();
          }
        });
      });
      row.appendChild(useBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'bench-tray-del';
      delBtn.textContent = '×';
      delBtn.title = 'Remove from Transfer Bus';
      delBtn.setAttribute('aria-label', `Remove ${meta.label} from Transfer Bus`);
      delBtn.addEventListener('click', () => {
        void deleteBenchAsset(meta.id).then(() => refresh());
      });
      row.appendChild(delBtn);

      list.appendChild(row);
    }

    root.appendChild(list);
  };

  const refresh = async (): Promise<void> => {
    if (destroyed) return;
    const all = await listBenchAssetMeta();
    if (destroyed) return;
    allItems = opts.filter ? all.filter(opts.filter) : all;
    applyScope();
  };

  const applyScope = () => {
    items = scope === 'inbox' ? allItems.filter((m) => isBenchAssetForApp(m, opts.currentApp)) : allItems;
    opts.onCountChange?.(items.length);
    render();
  };

  const setScope = (next: BenchTrayScope) => {
    if (next === scope) return;
    scope = next;
    try {
      window.localStorage.setItem(trayScopeKey(opts.currentApp), next);
    } catch {
      // Ignore storage errors
    }
    applyScope();
    root.querySelector<HTMLButtonElement>('.bench-tray-scope [aria-pressed="true"]')?.focus();
  };

  // Coalesce bursts (e.g. a prune deleting several assets) into one IndexedDB read
  let refreshQueued = false;
  const scheduleRefresh = () => {
    if (refreshQueued) return;
    refreshQueued = true;
    window.setTimeout(() => {
      refreshQueued = false;
      void refresh();
    }, 30);
  };

  const unsub = subscribeBenchEvents((ev) => {
    if (
      ev.type === 'asset-pushed' ||
      ev.type === 'asset-deleted' ||
      ev.type === 'assets-cleared'
    ) {
      scheduleRefresh();
    }
  });

  void refresh();

  return {
    refresh,
    getCount: () => items.length,
    getScope: () => scope,
    setScope,
    destroy: () => {
      destroyed = true;
      window.clearTimeout(clearArmTimer);
      unsub();
      root.remove();
    },
  };
}

export interface BenchSendToMenuOptions {
  currentApp: BenchAppId;
  kind: BenchAssetKind;
  label?: string;
  buttonClassName?: string;
  onSelectTarget: (targetApp: BenchAppId) => void | Promise<void>;
}

export type BenchSendToMenuElement = HTMLElement & {
  destroy: () => void;
};

/**
 * Creates a capability-driven `"SEND TO ▾"` dropdown listing all sibling studios in
 * `BENCH_APPS` whose `acceptsKinds` includes `opts.kind`.
 */
export function createBenchSendToMenu(opts: BenchSendToMenuOptions): BenchSendToMenuElement {
  const wrap = document.createElement('div') as unknown as BenchSendToMenuElement;
  wrap.className = 'bench-sendto-wrap';

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = opts.buttonClassName || 'tb-btn handoff';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.textContent = opts.label ?? 'SEND TO ▾';

  const menu = document.createElement('div');
  menu.className = 'bench-sendto-menu';
  menu.setAttribute('role', 'menu');

  const setOpen = (open: boolean) => {
    wrap.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  const targets = getAcceptingBenchApps(opts.kind, opts.currentApp);
  for (const app of targets) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'bench-sendto-item';
    item.setAttribute('role', 'menuitem');
    item.tabIndex = -1;
    item.title = app.tagline;

    const nameSpan = document.createElement('span');
    nameSpan.textContent = app.name;
    const arrowSpan = document.createElement('span');
    arrowSpan.textContent = '↗';
    item.appendChild(nameSpan);
    item.appendChild(arrowSpan);

    item.addEventListener('click', () => {
      setOpen(false);
      void opts.onSelectTarget(app.id);
    });
    menu.appendChild(item);
  }

  trigger.addEventListener('click', (ev) => {
    ev.stopPropagation();
    setOpen(!wrap.classList.contains('open'));
  });

  // Same keyboard model as the Brand-Block Suite Launcher
  const getItems = () => Array.from(menu.querySelectorAll<HTMLButtonElement>('.bench-sendto-item'));
  trigger.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      setOpen(true);
      const items = getItems();
      (ev.key === 'ArrowDown' ? items[0] : items[items.length - 1])?.focus();
    }
  });
  menu.addEventListener('keydown', (ev) => {
    const items = getItems();
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (ev.key === 'ArrowDown') next = idx < 0 ? 0 : (idx + 1) % items.length;
    else if (ev.key === 'ArrowUp') next = idx <= 0 ? items.length - 1 : idx - 1;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = items.length - 1;
    else if (ev.key === 'Tab') setOpen(false);
    if (next >= 0) {
      ev.preventDefault();
      items[next]?.focus();
    }
  });

  const onDocClick = (ev: MouseEvent) => {
    if (!wrap.isConnected) {
      wrap.destroy();
      return;
    }
    if (!wrap.classList.contains('open')) return;
    if (!wrap.contains(ev.target as Node)) setOpen(false);
  };

  const onDocKeyDown = (ev: KeyboardEvent) => {
    if (!wrap.isConnected) {
      wrap.destroy();
      return;
    }
    if (ev.key === 'Escape' && wrap.classList.contains('open')) {
      setOpen(false);
      trigger.focus();
    }
  };

  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onDocKeyDown);

  wrap.destroy = () => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onDocKeyDown);
  };

  wrap.appendChild(trigger);
  wrap.appendChild(menu);
  return wrap;
}
