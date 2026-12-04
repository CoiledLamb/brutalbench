/**
 * brutalbench/controls: the suite's shared inspector controls. Markup + state only;
 * the look lives in shell.css (.bench-slider, .bench-seg, .bench-section, .bench-micro-btn).
 *
 * - slider: square thumb on a hairline track, filled up to the value
 * - segmented: joined cells, the active one underlined (radiogroup semantics, arrow keys move)
 * - section: "01 NAME  badge  [actions] ▾" accordion header; the badge shows the
 *   section's state so it still reads when the section is closed
 */

/** Percent of the track that's filled for `value` in [min, max]. */
export function sliderPct(value: number, min: number, max: number): number {
  if (!(max > min)) return 0;
  const p = ((value - min) / (max - min)) * 100;
  return Math.min(100, Math.max(0, p));
}

/** Keeps `--pct` on a range input in sync with its value. Returns a sync() for programmatic changes. */
export function bindBenchSlider(input: HTMLInputElement): () => void {
  input.classList.add('bench-slider');
  const sync = () => {
    const pct = sliderPct(Number(input.value), Number(input.min || 0), Number(input.max || 100));
    input.style.setProperty('--pct', `${pct}%`);
  };
  input.addEventListener('input', sync);
  sync();
  return sync;
}

export interface BenchSliderOptions {
  min: number;
  max: number;
  step?: number;
  value: number;
  label?: string;
  onInput?: (value: number) => void;
}

export interface BenchSliderHandle {
  el: HTMLInputElement;
  getValue: () => number;
  setValue: (value: number) => void;
}

export function createBenchSlider(opts: BenchSliderOptions): BenchSliderHandle {
  const el = document.createElement('input');
  el.type = 'range';
  el.min = String(opts.min);
  el.max = String(opts.max);
  el.step = String(opts.step ?? 'any');
  el.value = String(opts.value);
  if (opts.label) el.setAttribute('aria-label', opts.label);
  const sync = bindBenchSlider(el);
  if (opts.onInput) el.addEventListener('input', () => opts.onInput!(Number(el.value)));
  return {
    el,
    getValue: () => Number(el.value),
    setValue: (v) => {
      el.value = String(v);
      sync();
    },
  };
}

export interface BenchSegOption<T extends string> {
  value: T;
  label: string;
  title?: string;
  disabled?: boolean;
}

export interface BenchSegmentedOptions<T extends string> {
  options: BenchSegOption<T>[];
  value: T;
  label: string;
  onChange?: (value: T) => void;
}

export interface BenchSegmentedHandle<T extends string> {
  el: HTMLDivElement;
  getValue: () => T;
  /** Sets the active cell without firing onChange. */
  setValue: (value: T) => void;
}

/** Index of the next enabled option from `from` in direction `dir`, wrapping. -1 if none. */
export function nextEnabledIndex(disabled: boolean[], from: number, dir: 1 | -1): number {
  const n = disabled.length;
  for (let k = 1; k <= n; k++) {
    const i = (((from + dir * k) % n) + n) % n;
    if (!disabled[i]) return i;
  }
  return -1;
}

export function createBenchSegmented<T extends string>(opts: BenchSegmentedOptions<T>): BenchSegmentedHandle<T> {
  const el = document.createElement('div');
  el.className = 'bench-seg';
  el.setAttribute('role', 'radiogroup');
  el.setAttribute('aria-label', opts.label);
  let value = opts.value;
  const btns = opts.options.map((o) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bench-seg-btn';
    b.setAttribute('role', 'radio');
    b.textContent = o.label;
    if (o.title) b.title = o.title;
    b.disabled = !!o.disabled;
    b.addEventListener('click', () => pick(o.value, true));
    el.appendChild(b);
    return b;
  });
  const sync = () =>
    opts.options.forEach((o, i) => {
      const on = o.value === value;
      btns[i].setAttribute('aria-checked', String(on));
      btns[i].tabIndex = on ? 0 : -1;
    });
  const pick = (v: T, fire: boolean) => {
    const changed = v !== value;
    value = v;
    sync();
    if (fire && changed) opts.onChange?.(v);
  };
  el.addEventListener('keydown', (ev) => {
    const dir = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0;
    if (!dir) return;
    ev.preventDefault();
    const cur = opts.options.findIndex((o) => o.value === value);
    const i = nextEnabledIndex(opts.options.map((o) => !!o.disabled), cur, dir);
    if (i < 0) return;
    pick(opts.options[i].value, true);
    btns[i].focus();
  });
  sync();
  return { el, getValue: () => value, setValue: (v) => pick(v, false) };
}

export interface BenchSectionOptions {
  title: string;
  /** Shown before the title, e.g. 1 → "01". Omit for no number. */
  num?: number;
  badge?: string;
  open?: boolean;
  /** Buttons for the header's action slot, e.g. SHUFFLE / RESET (see benchMicroButton). */
  actions?: HTMLElement[];
  onToggle?: (open: boolean) => void;
}

export interface BenchSectionHandle {
  el: HTMLElement;
  body: HTMLDivElement;
  actions: HTMLDivElement;
  setBadge: (text: string) => void;
  setOpen: (open: boolean) => void;
  isOpen: () => boolean;
}

let sectionSeq = 0;

export function createBenchSection(opts: BenchSectionOptions): BenchSectionHandle {
  const id = `bench-section-${++sectionSeq}`;
  const el = document.createElement('section');
  el.className = 'bench-section';

  const head = document.createElement('div');
  head.className = 'bench-section-head';

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'bench-section-toggle';
  toggle.setAttribute('aria-controls', id);
  if (opts.num !== undefined) {
    const num = document.createElement('span');
    num.className = 'bench-section-num';
    num.textContent = String(opts.num).padStart(2, '0');
    toggle.appendChild(num);
  }
  const title = document.createElement('span');
  title.className = 'bench-section-title';
  title.textContent = opts.title;
  const badge = document.createElement('span');
  badge.className = 'bench-section-badge';
  toggle.append(title, badge);

  const actions = document.createElement('div');
  actions.className = 'bench-section-actions';
  for (const a of opts.actions ?? []) actions.appendChild(a);

  const chev = document.createElement('span');
  chev.className = 'bench-section-chev';
  chev.setAttribute('aria-hidden', 'true');
  chev.textContent = '▾';

  head.append(toggle, actions, chev);

  const body = document.createElement('div');
  body.className = 'bench-section-body';
  body.id = id;
  el.append(head, body);

  let open = opts.open ?? true;
  const setOpen = (v: boolean) => {
    open = v;
    el.classList.toggle('is-open', v);
    toggle.setAttribute('aria-expanded', String(v));
    body.hidden = !v;
  };
  const flip = () => {
    setOpen(!open);
    opts.onToggle?.(open);
  };
  toggle.addEventListener('click', flip);
  chev.addEventListener('click', flip);
  const setBadge = (t: string) => {
    badge.textContent = t;
    badge.hidden = !t;
  };
  setBadge(opts.badge ?? '');
  setOpen(open);

  return { el, body, actions, setBadge, setOpen, isOpen: () => open };
}

/** A small header action button (SHUFFLE, RESET). */
export function benchMicroButton(label: string, onClick: () => void, title?: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'bench-micro-btn';
  b.textContent = label;
  if (title) b.title = title;
  b.addEventListener('click', onClick);
  return b;
}
