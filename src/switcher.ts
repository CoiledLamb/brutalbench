import { BENCH_APPS, BenchAppId, resolveSiblingUrl } from './apps';
import { BENCH_MASCOTS } from './mascots';

export interface SwitcherOptions {
  currentApp: BenchAppId;
  /** Optional hook to intercept navigation (e.g. stash state before jumping to sibling) */
  onNavigate?: (targetApp: BenchAppId, defaultUrl: string, ev: MouseEvent) => void;
}

function buildSuiteMenu(opts: SwitcherOptions, closeMenu: () => void): HTMLElement {
  const menu = document.createElement('div');
  menu.className = 'bench-brand-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Brutalbench Studios');

  const head = document.createElement('div');
  head.className = 'bench-brand-menu-head';
  head.innerHTML = `<span>BRUTALBENCH SUITE</span><span>${BENCH_APPS.length} TOOLS</span>`;
  menu.appendChild(head);

  for (const app of BENCH_APPS) {
    const isCurrent = app.id === opts.currentApp;
    const url = resolveSiblingUrl(app.id);
    const item = document.createElement('a');
    item.className = `bench-brand-item${isCurrent ? ' active' : ''}`;
    item.href = isCurrent ? '#' : url;
    item.setAttribute('role', 'menuitem');
    item.dataset.benchApp = app.id;

    const mascot = BENCH_MASCOTS[app.id] ?? '<span class="bench-menu-fallback">■</span>';
    item.innerHTML = `
      <span class="bench-menu-icon">${mascot}</span>
      <span class="bench-menu-copy">
        <span class="bench-menu-name">${app.name}</span>
        <span class="bench-menu-tag">${app.tagline}</span>
      </span>
      <span class="bench-menu-state">${isCurrent ? 'ACTIVE' : '→'}</span>
    `;

    item.addEventListener('click', (ev) => {
      if (isCurrent) {
        ev.preventDefault();
        closeMenu();
        return;
      }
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
 * (`[ mascot + wordmark ▾ ]`) with a darkroom dropdown listing all BRUTALBENCH tools.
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
