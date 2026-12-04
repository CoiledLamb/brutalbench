/**
 * Shared palette picker + editor (palette v2). One popover per studio, mounted in the
 * inspector's COLOR section: BROWSE (search, families, apply), EDIT (ink ramp, blend,
 * paper, spot inks, save to the bus) and IMPORT / EXPORT (hex lists, .gpl, JSON).
 *
 * Studios own rendering: `onPreview` fires on every draft change so the stage can show
 * the palette live, and `onChange` fires when a palette is applied or saved.
 * Styles live in `shell.css` under `.bench-pal-*`.
 */

import type { BenchAppId } from './apps';
import { pushBenchEscape } from './commands';
import {
  type BenchPaletteSpec,
  getAllBenchPalettes,
  getBenchPalette,
  getBenchPaletteLibrary,
  removeCustomBenchPalette,
  saveCustomBenchPalette,
  subscribeBenchPalettes,
  toBenchPaletteSpec,
} from './palettes';
import {
  type BenchPalette,
  RAMP_MAX_STOPS,
  MAX_SPOTS,
  normalizeHex,
  paletteFromJson,
  paletteFromText,
  paletteToGpl,
  paletteToJson,
  rampCss,
  sampleRamp,
} from './ramp';

export interface BenchPaletteEditorOptions {
  currentApp: BenchAppId;
  /** Palette id selected when mounted. */
  value: string;
  /** A palette was applied (BROWSE click) or saved. */
  onChange: (palette: BenchPaletteSpec) => void;
  /** Live draft while editing; called with the applied palette again on cancel. */
  onPreview?: (palette: BenchPaletteSpec) => void;
}

export interface BenchPaletteEditorHandle {
  /**
   * Shows `id` as the applied palette. Pass `inline` when the doc carries its own copy
   * (a recipe's custom palette may not exist in this browser's bus).
   */
  setValue: (id: string, inline?: Omit<BenchPalette, 'id'> | null) => void;
  open: () => void;
  close: () => void;
  destroy: () => void;
}

type Tab = 'browse' | 'edit' | 'io';
type Slot = 'stop' | 'ground' | 'spot0' | 'spot1';

const FAMILY_ORDER = ['custom', 'mono', 'signal', 'pop', 'print', 'duo', 'blueprint', 'thermal', 'acid', 'phosphor'];

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const isHex = (s: string) => /^#?[0-9a-f]{6}$/i.test(s.trim());

interface Draft {
  id?: string;
  name: string;
  family: string;
  ground: string | null;
  ramp: { color: string; at: number }[];
  spots: string[];
  interp: 'smooth' | 'stripes';
}

function toDraft(p: BenchPalette): Draft {
  const n = p.ramp.length;
  return {
    id: p.isCustom ? p.id : undefined,
    name: p.name,
    family: p.isCustom ? 'custom' : p.family ?? 'print',
    ground: p.ground,
    ramp: p.ramp.map((s, i) => ({ color: normalizeHex(s.color), at: typeof s.at === 'number' ? s.at : n === 1 ? 0 : i / (n - 1) })),
    spots: [...(p.spots ?? [])],
    interp: p.interp === 'stripes' ? 'stripes' : 'smooth',
  };
}

function draftToPalette(d: Draft): BenchPalette {
  const even = d.ramp.every((s, i, a) => Math.abs(s.at - i / (a.length - 1)) < 1e-6);
  return {
    id: d.id ?? 'draft',
    name: d.name || 'UNTITLED',
    family: 'custom',
    ground: d.ground,
    ramp: d.ramp.map((s) => (even ? { color: s.color } : { color: s.color, at: s.at })),
    spots: d.spots.length ? [...d.spots] : undefined,
    interp: d.interp,
    isCustom: !!d.id,
  };
}

export function mountBenchPaletteEditor(container: HTMLElement, opts: BenchPaletteEditorOptions): BenchPaletteEditorHandle {
  let value = getBenchPalette(opts.value);
  let all: BenchPaletteSpec[] = [];
  let tab: Tab = 'browse';
  let family = 'all';
  let query = '';
  let draft: Draft = toDraft(value);
  let sel = 0;
  let slot: Slot = 'stop';
  let status = '';
  let isOpen = false;
  let destroyed = false;
  let releaseEscape: (() => void) | null = null;

  const root = document.createElement('div');
  root.className = 'bench-pal';
  root.innerHTML = `
    <button type="button" class="bench-pal-current" aria-expanded="false" aria-haspopup="dialog">
      <b class="bench-pal-name"></b><span class="bench-pal-bar"></span><span aria-hidden="true">▾</span>
    </button>
    <div class="bench-pal-pop" role="dialog" aria-label="Palettes" hidden>
      <div class="bench-pal-tabs" role="tablist">
        <button type="button" role="tab" data-tab="browse">BROWSE</button>
        <button type="button" role="tab" data-tab="edit">EDIT</button>
        <button type="button" role="tab" data-tab="io">IMPORT / EXPORT</button>
      </div>
      <div class="bench-pal-pane"></div>
    </div>`;
  container.replaceChildren(root);
  const trigger = root.querySelector('.bench-pal-current') as HTMLButtonElement;
  const pop = root.querySelector('.bench-pal-pop') as HTMLElement;
  const pane = root.querySelector('.bench-pal-pane') as HTMLElement;

  const live = (): BenchPaletteSpec => (tab === 'browse' ? value : toBenchPaletteSpec(draftToPalette(draft)));
  const preview = () => opts.onPreview?.(live());

  function header() {
    const p = live();
    (root.querySelector('.bench-pal-name') as HTMLElement).textContent = p.name + (tab === 'browse' ? '' : ' *');
    (root.querySelector('.bench-pal-bar') as HTMLElement).style.background = rampCss(p);
  }

  function browseHtml(): string {
    const q = query.trim().toLowerCase();
    const fams = FAMILY_ORDER.filter((f) => all.some((p) => (p.isCustom ? 'custom' : p.family) === f));
    const shown = all.filter((p) => {
      const f = p.isCustom ? 'custom' : p.family;
      return (family === 'all' || f === family) && (!q || p.name.toLowerCase().includes(q));
    });
    const groups = fams
      .map((f) => [f, shown.filter((p) => (p.isCustom ? 'custom' : p.family) === f)] as const)
      .filter(([, l]) => l.length);
    return `
      <input class="bench-pal-search" type="search" placeholder="search ${all.length}" value="${esc(query)}" aria-label="Search palettes">
      <div class="bench-pal-chips">${['all', ...fams]
        .map((f) => `<button type="button" data-fam="${f}" class="${family === f ? 'on' : ''}">${f}</button>`)
        .join('')}</div>
      <div class="bench-pal-list">${
        groups
          .map(
            ([f, list]) =>
              `<div class="bench-pal-fam">${esc(f.toUpperCase())} · ${list.length}</div>` +
              list
                .map(
                  (p) =>
                    `<button type="button" class="bench-pal-item${p.id === value.id ? ' sel' : ''}" data-id="${esc(p.id)}"><i style="background:${rampCss(p)}"></i><span>${esc(p.name)}</span><small>${p.ramp.length}${p.interp === 'stripes' ? ' ▥' : ''}</small></button>`
                )
                .join('')
          )
          .join('') || '<div class="bench-pal-fam">NO MATCH</div>'
      }</div>
      <div class="bench-pal-row"><button type="button" class="bench-pal-btn" data-act="edit">EDIT</button><button type="button" class="bench-pal-btn" data-act="new">+ NEW</button></div>`;
  }

  function editHtml(): string {
    const d = draft;
    const n = d.ramp.length;
    const target = slot === 'stop' ? d.ramp[sel]?.color : slot === 'ground' ? d.ground ?? '#000000' : d.spots[+slot.slice(4)];
    const label = slot === 'stop' ? `INK ${sel + 1}/${n}` : slot === 'ground' ? 'PAPER' : `SPOT ${+slot.slice(4) + 1}`;
    const canOverwrite = !!d.id && all.some((p) => p.id === d.id && p.isCustom);
    const removable = slot === 'stop' ? n > 2 : slot !== 'ground';
    return `
      <div class="bench-pal-ramp"><div class="bench-pal-rampbar" style="background:${rampCss(draftToPalette(d))}"></div>${d.ramp
        .map(
          (s, i) =>
            `<button type="button" class="bench-pal-stop${slot === 'stop' && i === sel ? ' sel' : ''}" data-stop="${i}" style="left:${d.interp === 'stripes' ? ((i + 0.5) / n) * 100 : s.at * 100}%;background:${s.color}" aria-label="ink ${i + 1} ${s.color}"></button>`
        )
        .join('')}</div>
      <label class="bench-pal-field"><span>NAME</span><input class="bench-pal-text" data-in="name" value="${esc(d.name)}" maxlength="24"></label>
      <div class="bench-pal-field"><span>${label}</span><div class="bench-pal-row">
        <input class="bench-pal-text" data-in="hex" value="${esc(target)}" maxlength="7" aria-label="hex">
        <input type="color" data-in="pick" value="${esc(target)}" aria-label="color picker">
        ${removable ? `<button type="button" class="bench-pal-btn" data-act="remove" aria-label="remove">✕</button>` : ''}
      </div></div>
      <div class="bench-pal-field"><span>BLEND</span><div class="bench-pal-row">
        <button type="button" class="bench-pal-btn${d.interp === 'smooth' ? ' on' : ''}" data-interp="smooth">SMOOTH</button>
        <button type="button" class="bench-pal-btn${d.interp === 'stripes' ? ' on' : ''}" data-interp="stripes">BANDS</button>
        <button type="button" class="bench-pal-btn" data-act="reverse">⇄ REVERSE</button>
        <button type="button" class="bench-pal-btn" data-act="even">EVEN</button>
      </div></div>
      <div class="bench-pal-field"><span>PAPER</span><div class="bench-pal-row">
        <button type="button" class="bench-pal-swatch${d.ground ? '' : ' alpha'}${slot === 'ground' ? ' sel' : ''}" data-slot="ground" style="${d.ground ? `background:${d.ground}` : ''}" aria-label="paper"></button>
        <button type="button" class="bench-pal-btn${d.ground ? '' : ' on'}" data-act="alpha">ALPHA</button>
      </div></div>
      <div class="bench-pal-field"><span>SPOT INK</span><div class="bench-pal-row">${d.spots
        .map((c, i) => `<button type="button" class="bench-pal-swatch${slot === `spot${i}` ? ' sel' : ''}" data-slot="spot${i}" style="background:${c}" aria-label="spot ink ${i + 1}"></button>`)
        .join('')}${d.spots.length < MAX_SPOTS ? '<button type="button" class="bench-pal-swatch add" data-act="addspot" aria-label="add spot ink">+</button>' : ''}</div></div>
      <div class="bench-pal-status${status.startsWith('!') ? ' warn' : ''}">${esc(status.replace(/^!/, ''))}</div>
      <div class="bench-pal-row">
        <button type="button" class="bench-pal-btn cta" data-act="save">SAVE AS NEW</button>
        <button type="button" class="bench-pal-btn" data-act="overwrite"${canOverwrite ? '' : ' disabled'}>OVERWRITE</button>
        ${canOverwrite ? '<button type="button" class="bench-pal-btn" data-act="delete">DELETE</button>' : ''}
        <button type="button" class="bench-pal-btn" data-act="cancel">CANCEL</button>
      </div>`;
  }

  function ioHtml(): string {
    const p = draftToPalette(draft);
    return `
      <textarea class="bench-pal-area" data-in="paste" placeholder="hex codes, .gpl or JSON" aria-label="paste palette"></textarea>
      <div class="bench-pal-row"><button type="button" class="bench-pal-btn cta" data-act="import">IMPORT</button></div>
      <div class="bench-pal-status${status.startsWith('!') ? ' warn' : ''}">${esc(status.replace(/^!/, ''))}</div>
      <label class="bench-pal-field"><span>JSON</span><textarea class="bench-pal-area" readonly data-out="json">${esc(paletteToJson(p))}</textarea></label>
      <label class="bench-pal-field"><span>.GPL</span><textarea class="bench-pal-area" readonly data-out="gpl">${esc(paletteToGpl(p))}</textarea></label>
      <div class="bench-pal-row"><button type="button" class="bench-pal-btn" data-copy="json">COPY JSON</button><button type="button" class="bench-pal-btn" data-copy="gpl">COPY .GPL</button></div>`;
  }

  function render() {
    if (destroyed) return;
    for (const b of root.querySelectorAll<HTMLElement>('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    const keep = pane.querySelector('.bench-pal-list')?.scrollTop ?? 0;
    pane.innerHTML = tab === 'browse' ? browseHtml() : tab === 'edit' ? editHtml() : ioHtml();
    const list = pane.querySelector('.bench-pal-list');
    if (list) list.scrollTop = keep;
    header();
  }

  function startEdit(d: Draft) {
    draft = d;
    tab = 'edit';
    sel = 0;
    slot = 'stop';
    status = '';
    render();
    preview();
  }

  function backToBrowse() {
    tab = 'browse';
    status = '';
    draft = toDraft(value);
    render();
    opts.onPreview?.(value);
  }

  function apply(spec: BenchPaletteSpec) {
    value = spec;
    draft = toDraft(spec);
    opts.onChange(spec);
  }

  function setSlotColor(hex: string) {
    const c = normalizeHex(hex);
    if (slot === 'stop') draft.ramp[sel].color = c;
    else if (slot === 'ground') draft.ground = c;
    else draft.spots[+slot.slice(4)] = c;
  }

  // ESC goes through the suite's escape stack (installBenchCommands): edit -> browse -> closed.
  const escStep = () => {
    releaseEscape = null;
    if (!isOpen) return;
    if (tab !== 'browse') {
      backToBrowse();
      releaseEscape = pushBenchEscape(escStep);
    } else close();
  };
  const open = () => {
    if (isOpen) return;
    isOpen = true;
    pop.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    render();
    releaseEscape?.();
    releaseEscape = pushBenchEscape(escStep);
  };
  const close = () => {
    if (!isOpen) return;
    if (tab !== 'browse') backToBrowse();
    isOpen = false;
    pop.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    releaseEscape?.();
    releaseEscape = null;
  };

  trigger.addEventListener('click', () => (isOpen ? close() : open()));

  root.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!b || !pop.contains(b)) return;
    const d = b.dataset;
    if (d.tab) {
      if (d.tab === 'browse') return backToBrowse();
      if (tab === 'browse') draft = toDraft(value);
      tab = d.tab as Tab;
      status = '';
      render();
      preview();
      return;
    }
    if (d.fam) {
      family = d.fam;
      return render();
    }
    if (d.id) {
      const spec = all.find((p) => p.id === d.id);
      if (!spec) return;
      apply(spec);
      for (const it of pane.querySelectorAll('.bench-pal-item')) it.classList.toggle('sel', it === b);
      return header();
    }
    if (d.slot) {
      slot = d.slot as Slot;
      return render();
    }
    if (d.interp) {
      draft.interp = d.interp as Draft['interp'];
      render();
      return preview();
    }
    if (d.copy) {
      const text = (pane.querySelector(`[data-out="${d.copy}"]`) as HTMLTextAreaElement).value;
      try {
        await navigator.clipboard.writeText(text);
        status = 'COPIED ✓';
      } catch {
        status = '!SELECT + COPY';
      }
      return render();
    }
    switch (d.act) {
      case 'edit':
        return startEdit(toDraft(value));
      case 'new':
        return startEdit({ name: 'UNTITLED', family: 'custom', ground: '#EBE7DF', ramp: [{ color: '#0D0D0C', at: 0 }, { color: '#EBE7DF', at: 1 }], spots: [], interp: 'smooth' });
      case 'remove':
        if (slot === 'stop' && draft.ramp.length > 2) {
          draft.ramp.splice(sel, 1);
          draft.ramp[0].at = 0;
          draft.ramp[draft.ramp.length - 1].at = 1;
          sel = Math.max(0, sel - 1);
        } else if (slot.startsWith('spot')) {
          draft.spots.splice(+slot.slice(4), 1);
          slot = 'stop';
        }
        break;
      case 'reverse':
        draft.ramp = draft.ramp.map((s) => ({ color: s.color, at: 1 - s.at })).reverse();
        sel = draft.ramp.length - 1 - sel;
        break;
      case 'even':
        draft.ramp.forEach((s, i, a) => (s.at = i / (a.length - 1)));
        break;
      case 'alpha':
        draft.ground = draft.ground ? null : '#EBE7DF';
        if (slot === 'ground' && !draft.ground) slot = 'stop';
        break;
      case 'addspot':
        draft.spots.push(draft.ramp[Math.floor(draft.ramp.length / 2)].color);
        slot = `spot${draft.spots.length - 1}` as Slot;
        break;
      case 'save':
      case 'overwrite': {
        const p = draftToPalette(draft);
        const { id: _id, ...rest } = p;
        const name = d.act === 'save' && !rest.name.endsWith('★') ? `${rest.name} ★`.slice(0, 26) : rest.name;
        const spec = await saveCustomBenchPalette({ ...rest, name, fromApp: opts.currentApp, id: d.act === 'overwrite' ? draft.id : undefined });
        all = getBenchPaletteLibraryWithCustoms();
        apply(spec);
        draft = toDraft(spec);
        status = 'SAVED ✓';
        break;
      }
      case 'delete':
        if (draft.id) {
          await removeCustomBenchPalette(draft.id);
          all = getBenchPaletteLibraryWithCustoms();
          apply(getBenchPalette('paper-ink'));
          return backToBrowse();
        }
        return;
      case 'cancel':
        return backToBrowse();
      case 'import': {
        const text = (pane.querySelector('[data-in="paste"]') as HTMLTextAreaElement).value;
        const p = text.trim().startsWith('{') ? paletteFromJson(text) : paletteFromText(text);
        if (!p) {
          status = '!NEED 2+ HEX';
          return render();
        }
        return startEdit(toDraft({ ...p, id: 'import' }));
      }
      default:
        return;
    }
    render();
    preview();
  });

  root.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.in === 'name') {
      draft.name = el.value.toUpperCase().slice(0, 24);
      header();
    } else if (el.dataset.in === 'pick') {
      setSlotColor(el.value);
      (pane.querySelector('[data-in="hex"]') as HTMLInputElement).value = normalizeHex(el.value);
      (pane.querySelector('.bench-pal-rampbar') as HTMLElement).style.background = rampCss(draftToPalette(draft));
      for (const s of pane.querySelectorAll<HTMLElement>('.bench-pal-stop')) s.style.background = draft.ramp[+s.dataset.stop!].color;
      header();
      preview();
    }
    if (el.classList.contains('bench-pal-search')) {
      query = el.value;
      const pos = el.selectionStart ?? query.length;
      render();
      const s = pane.querySelector('.bench-pal-search') as HTMLInputElement;
      s.focus();
      s.setSelectionRange(pos, pos);
    }
  });

  root.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.in === 'hex') {
      if (isHex(el.value)) {
        setSlotColor(el.value);
        status = '';
      } else status = '!NOT HEX';
      render();
      preview();
    } else if (el.dataset.in === 'pick') {
      render();
    }
  });

  // Click on the bar adds an ink (smooth: at that point; bands: splits the band).
  root.addEventListener('click', (e) => {
    const bar = (e.target as HTMLElement).closest('.bench-pal-rampbar') as HTMLElement | null;
    if (!bar) return;
    if (draft.ramp.length >= RAMP_MAX_STOPS) {
      status = '!8 MAX';
      return render();
    }
    const r = bar.getBoundingClientRect();
    const at = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    if (draft.interp === 'stripes') {
      const k = Math.min(draft.ramp.length - 1, Math.floor(at * draft.ramp.length));
      draft.ramp.splice(k + 1, 0, { color: draft.ramp[k].color, at: 0 });
      draft.ramp.forEach((s, i, a) => (s.at = i / (a.length - 1)));
      sel = k + 1;
    } else {
      const added = { color: sampleRamp(draft.ramp, at), at };
      draft.ramp.push(added);
      draft.ramp.sort((a, b) => a.at - b.at);
      sel = draft.ramp.indexOf(added);
    }
    slot = 'stop';
    status = '';
    render();
    preview();
  });

  // Drag inks along the bar (smooth only; bands are equal).
  root.addEventListener('pointerdown', (e) => {
    const stop = (e.target as HTMLElement).closest('.bench-pal-stop') as HTMLElement | null;
    if (!stop) return;
    const i = +stop.dataset.stop!;
    sel = i;
    slot = 'stop';
    if (draft.interp === 'stripes') return render();
    const bar = pane.querySelector('.bench-pal-rampbar') as HTMLElement;
    const box = bar.getBoundingClientRect();
    const s = draft.ramp[i];
    stop.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      s.at = Math.max(0, Math.min(1, (ev.clientX - box.left) / box.width));
      stop.style.left = `${s.at * 100}%`;
      bar.style.background = rampCss(draftToPalette({ ...draft, ramp: [...draft.ramp].sort((a, b) => a.at - b.at) }));
      header();
      preview();
    };
    const up = () => {
      stop.removeEventListener('pointermove', move);
      stop.removeEventListener('pointerup', up);
      draft.ramp.sort((a, b) => a.at - b.at);
      sel = draft.ramp.indexOf(s);
      render();
      preview();
    };
    stop.addEventListener('pointermove', move);
    stop.addEventListener('pointerup', up);
  });

  const onDocDown = (e: PointerEvent) => {
    if (isOpen && !root.contains(e.target as Node)) close();
  };
  document.addEventListener('pointerdown', onDocDown, true);

  /** Library + this tab's hydrated customs (same-tab saves don't broadcast back to us). */
  function getBenchPaletteLibraryWithCustoms(): BenchPaletteSpec[] {
    const lib = getBenchPaletteLibrary();
    const libIds = new Set(lib.map((p) => p.id));
    return [...lib, ...getAllBenchPalettes().filter((p) => p.isCustom && !libIds.has(p.id))];
  }
  const unsub = subscribeBenchPalettes(() => {
    all = getBenchPaletteLibraryWithCustoms();
    if (value.isCustom) value = getBenchPalette(value.id);
    if (isOpen && tab === 'browse') render();
    else header();
  });
  all = getBenchPaletteLibraryWithCustoms();
  header();

  return {
    setValue(id: string, inline?: Omit<BenchPalette, 'id'> | null) {
      value = inline ? toBenchPaletteSpec({ ...inline, id }) : getBenchPalette(id);
      if (tab === 'browse') draft = toDraft(value);
      if (isOpen) render();
      else header();
    },
    open,
    close,
    destroy() {
      destroyed = true;
      unsub();
      releaseEscape?.();
      document.removeEventListener('pointerdown', onDocDown, true);
      root.remove();
    },
  };
}
