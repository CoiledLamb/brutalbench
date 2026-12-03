import { BENCH_APPS, BenchAppId, resolveSiblingUrl } from './apps';

export interface SwitcherOptions {
  currentApp: BenchAppId;
  /** Optional hook to intercept navigation (e.g. stash state before jumping to sibling) */
  onNavigate?: (targetApp: BenchAppId, defaultUrl: string, ev: MouseEvent) => void;
}

export function createBenchSwitcher(opts: SwitcherOptions): HTMLElement {
  const nav = document.createElement('nav');
  nav.className = 'bench-switcher';
  nav.setAttribute('aria-label', 'Brutalbench Studios');

  for (const app of BENCH_APPS) {
    const isCurrent = app.id === opts.currentApp;
    const url = resolveSiblingUrl(app.id);
    const el = document.createElement('a');
    el.className = `bench-switcher-item${isCurrent ? ' active' : ''}`;
    el.href = isCurrent ? '#' : url;
    el.title = `${app.name} — ${app.tagline}`;
    el.dataset.benchApp = app.id;
    el.innerHTML = `<span class="bench-switcher-dot"></span><span>${app.shortLabel}</span>`;

    el.addEventListener('click', (ev) => {
      if (isCurrent) {
        ev.preventDefault();
        return;
      }
      if (opts.onNavigate) {
        opts.onNavigate(app.id, url, ev);
      }
    });

    nav.appendChild(el);
  }

  return nav;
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
