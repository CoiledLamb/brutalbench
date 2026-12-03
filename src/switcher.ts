import { BENCH_APPS, BenchAppId, resolveSiblingUrl } from './apps';
import { BENCH_BRANDS } from './mascots';

export interface SwitcherOptions {
  currentApp: BenchAppId;
  /** Optional hook to intercept navigation (e.g. stash state before jumping to sibling) */
  onNavigate?: (targetApp: BenchAppId, defaultUrl: string, ev: MouseEvent) => void;
}

function buildSuiteMenu(opts: SwitcherOptions, closeMenu: () => void): HTMLElement {
  const menu = document.createElement('div');
  menu.className = 'bench-brand-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Switch Brutalbench Studio');

  const siblings = BENCH_APPS.filter((a) => a.id !== opts.currentApp);
  for (const app of siblings) {
    const url = resolveSiblingUrl(app.id);
    const item = document.createElement('a');
    item.className = 'bench-brand-item';
    item.href = url;
    item.title = `${app.name} — ${app.tagline}`;
    item.setAttribute('aria-label', app.name);
    item.setAttribute('role', 'menuitem');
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
      if (opts.onNavigate) {
        opts.onNavigate(app.id, url, ev);
      }
      closeMenu();
    });

    menu.appendChild(item);
  }

  return menu;
}

/**
 * Upgrades an app's `.brand` element in place into the Brand-Block Suite Launcher
 * (`[ mascot + wordmark ▾ ]`) with a clean darkroom dropdown of sibling tools.
 */
export function mountBrandSwitcher(brandEl: HTMLElement, opts: SwitcherOptions): HTMLElement {
  const wrap = document.createElement('div');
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

  const setOpen = (open: boolean) => {
    wrap.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  const menu = buildSuiteMenu(opts, () => setOpen(false));
  wrap.appendChild(trigger);
  wrap.appendChild(menu);

  trigger.addEventListener('click', (ev) => {
    ev.stopPropagation();
    setOpen(!wrap.classList.contains('open'));
  });

  document.addEventListener('click', (ev) => {
    if (!wrap.classList.contains('open')) return;
    if (!wrap.contains(ev.target as Node)) setOpen(false);
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && wrap.classList.contains('open')) {
      setOpen(false);
      trigger.focus();
    }
  });

  brandEl.replaceWith(wrap);
  return wrap;
}

/** Compact fallback trigger if mounted standalone without wrapping `.brand`. */
export function createBenchSwitcher(opts: SwitcherOptions): HTMLElement {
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
    <button type="button" class="bench-return-dismiss" title="Dismiss">×</button>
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
