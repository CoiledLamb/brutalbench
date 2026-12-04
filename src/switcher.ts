import { BENCH_APPS, type BenchAppId, resolveSiblingUrl } from './apps';
import { BENCH_BRANDS } from './mascots';

export interface SwitcherOptions {
  currentApp: BenchAppId;
  /** Optional hook to intercept navigation (e.g. stash state before jumping to sibling) */
  onNavigate?: (targetApp: BenchAppId, defaultUrl: string, ev: MouseEvent) => void;
}

export type BrandSwitcherElement = HTMLElement & {
  /** Removes document-level click/keydown listeners if the switcher is unmounted. */
  destroy: () => void;
};

function buildSuiteMenu(
  opts: SwitcherOptions,
  closeMenu: () => void
): { menu: HTMLElement; refreshUrls: () => void; getItems: () => HTMLAnchorElement[] } {
  const menu = document.createElement('div');
  menu.className = 'bench-brand-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Switch Brutalbench Studio');

  const items: HTMLAnchorElement[] = [];
  const siblings = BENCH_APPS.filter((a) => a.id !== opts.currentApp);

  for (const app of siblings) {
    const item = document.createElement('a');
    item.className = 'bench-brand-item';
    item.href = resolveSiblingUrl(app.id);
    item.title = `${app.name} — ${app.tagline}`;
    item.setAttribute('aria-label', app.name);
    item.setAttribute('role', 'menuitem');
    item.tabIndex = -1;
    item.dataset.benchApp = app.id;

    const brand = BENCH_BRANDS[app.id];
    item.innerHTML = brand
      ? `
        <span class="bench-menu-lockup">
          ${brand.mascot}
          ${brand.wordmark}
        </span>
        <span class="bench-menu-arrow">→</span>
      `
      : `
        <span class="bench-menu-name">${app.name}</span>
        <span class="bench-menu-arrow">→</span>
      `;

    item.addEventListener('click', (ev) => {
      const latestUrl = resolveSiblingUrl(app.id);
      item.href = latestUrl;
      if (opts.onNavigate) {
        opts.onNavigate(app.id, latestUrl, ev);
      }
      closeMenu();
    });

    items.push(item);
    menu.appendChild(item);
  }

  const refreshUrls = () => {
    for (const item of items) {
      const appId = item.dataset.benchApp;
      if (appId) {
        item.href = resolveSiblingUrl(appId);
      }
    }
  };

  return { menu, refreshUrls, getItems: () => items };
}

/**
 * Upgrades an app's `.brand` element in place into the Brand-Block Suite Launcher
 * (`[ mascot + wordmark ▾ ]`) with keyboard-accessible menu navigation, dynamic URL
 * resolution, and a `.destroy()` listener disposer.
 */
export function mountBrandSwitcher(
  brandEl: HTMLElement,
  opts: SwitcherOptions
): BrandSwitcherElement {
  const wrap = document.createElement('div') as unknown as BrandSwitcherElement;
  wrap.className = 'bench-brand-wrap';

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'bench-brand-trigger';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.title = 'Switch BRUTALBENCH studio';

  while (brandEl.firstChild) {
    trigger.appendChild(brandEl.firstChild);
  }
  const chev = document.createElement('span');
  chev.className = 'bench-brand-chev';
  chev.textContent = '▾';
  trigger.appendChild(chev);

  const setOpen = (open: boolean, focusFirstItem = false) => {
    if (open) {
      refreshUrls();
    }
    wrap.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && focusFirstItem) {
      getItems()[0]?.focus();
    }
  };

  const { menu, refreshUrls, getItems } = buildSuiteMenu(opts, () => setOpen(false));
  wrap.appendChild(trigger);
  wrap.appendChild(menu);

  trigger.addEventListener('click', (ev) => {
    ev.stopPropagation();
    setOpen(!wrap.classList.contains('open'));
  });

  trigger.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setOpen(true, true);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setOpen(true, false);
      const items = getItems();
      items[items.length - 1]?.focus();
    }
  });

  menu.addEventListener('keydown', (ev) => {
    const items = getItems();
    if (items.length === 0) return;
    const activeIdx = items.indexOf(document.activeElement as HTMLAnchorElement);

    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      const next = activeIdx < 0 ? 0 : (activeIdx + 1) % items.length;
      items[next]?.focus();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      const prev = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
      items[prev]?.focus();
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      items[0]?.focus();
    } else if (ev.key === 'End') {
      ev.preventDefault();
      items[items.length - 1]?.focus();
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

  brandEl.replaceWith(wrap);
  return wrap;
}

/** Compact fallback trigger if mounted standalone without wrapping `.brand`. */
export function createBenchSwitcher(opts: SwitcherOptions): BrandSwitcherElement {
  const placeholder = document.createElement('div');
  const cur = BENCH_APPS.find((a) => a.id === opts.currentApp);
  placeholder.innerHTML = `<span class="bench-menu-name">${cur?.name ?? 'SUITE'}</span>`;
  return mountBrandSwitcher(placeholder, opts);
}

export interface ReturnBarOptions {
  tag: string;
  message: string;
  ctaLabel: string;
  onReturn: () => void | Promise<void>;
  onDismiss?: () => void;
}

export function mountBenchReturnBar(opts: ReturnBarOptions): HTMLElement {
  const existing = document.querySelector('.bench-return-bar');
  existing?.remove();

  const bar = document.createElement('div');
  bar.className = 'bench-return-bar';
  bar.innerHTML = `
    <span class="bench-return-tag"></span>
    <span class="bench-return-msg"></span>
    <button type="button" class="bench-return-cta"></button>
    <button type="button" class="bench-return-dismiss" title="Dismiss" aria-label="Dismiss">×</button>
  `;
  (bar.querySelector('.bench-return-tag') as HTMLElement).textContent = opts.tag;
  (bar.querySelector('.bench-return-msg') as HTMLElement).textContent = opts.message;
  const cta = bar.querySelector('.bench-return-cta') as HTMLButtonElement;
  cta.textContent = opts.ctaLabel;
  cta.addEventListener('click', () => {
    void opts.onReturn();
  });

  const dismiss = bar.querySelector('.bench-return-dismiss') as HTMLButtonElement;
  dismiss.addEventListener('click', () => {
    bar.remove();
    opts.onDismiss?.();
  });

  document.body.appendChild(bar);
  return bar;
}
