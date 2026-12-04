import { importBenchThemeFile } from './theme';

export interface BenchToastOptions {
  tone?: 'default' | 'signal' | 'warn';
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
  /** Maximum simultaneous toasts kept on screen (defaults to 3). */
  maxVisible?: number;
}

const DEFAULT_MAX_TOASTS = 3;

function getToastHost(): HTMLElement {
  let host = document.querySelector('.bench-toast-host') as HTMLElement | null;
  if (!host) {
    host = document.createElement('div');
    host.className = 'bench-toast-host';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    host.setAttribute('aria-atomic', 'false');
    document.body.appendChild(host);
  }
  return host;
}

export function showBenchToast(message: string, opts?: BenchToastOptions): HTMLElement {
  const host = getToastHost();
  const maxVisible = Math.max(1, opts?.maxVisible ?? DEFAULT_MAX_TOASTS);
  while (host.children.length >= maxVisible) {
    host.firstElementChild?.remove();
  }

  const toast = document.createElement('div');
  const toneClass = opts?.tone && opts.tone !== 'default' ? ` tone-${opts.tone}` : '';
  toast.className = `bench-toast${toneClass}`;

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  toast.appendChild(msgSpan);

  if (opts?.actionLabel && opts.onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = opts.actionLabel;
    btn.addEventListener('click', () => {
      opts.onAction?.();
      toast.remove();
    });
    toast.appendChild(btn);
  }

  host.appendChild(toast);

  const duration = opts?.durationMs ?? (opts?.actionLabel ? 6500 : 2800);
  if (duration > 0) {
    window.setTimeout(() => toast.remove(), duration);
  }

  return toast;
}

export interface DropzoneOptions {
  title: string;
  subtitle?: string;
  onFiles: (files: FileList) => void;
  /**
   * Hundred Rabbits theme SVGs dropped here are applied as the suite theme instead of
   * being handed to `onFiles` (on by default). Other SVGs pass through untouched.
   */
  acceptThemes?: boolean;
}

/** Splits dropped files into theme SVGs (applied right away) and everything else. */
async function takeThemeFiles(files: FileList): Promise<File[]> {
  const rest: File[] = [];
  for (const file of Array.from(files)) {
    const maybeSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    if (maybeSvg && (await importBenchThemeFile(file))) {
      showBenchToast(`THEME LOADED: ${file.name.replace(/\.svg$/i, '').toUpperCase()}`, { tone: 'signal' });
      continue;
    }
    rest.push(file);
  }
  return rest;
}

function toFileList(files: File[]): FileList | null {
  try {
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    return dt.files;
  } catch {
    return null;
  }
}

export function attachDropzoneScrim(target: HTMLElement, opts: DropzoneOptions): () => void {
  const scrim = document.createElement('div');
  scrim.className = 'bench-dropzone';
  scrim.innerHTML = `<div class="bench-dropzone-box"><div class="bench-dropzone-title"></div><div class="bench-dropzone-sub"></div></div>`;
  (scrim.querySelector('.bench-dropzone-title') as HTMLElement).textContent = opts.title;
  (scrim.querySelector('.bench-dropzone-sub') as HTMLElement).textContent = opts.subtitle ?? '';
  document.body.appendChild(scrim);

  let depth = 0;

  const resetScrim = () => {
    depth = 0;
    scrim.classList.remove('visible');
  };

  const hasFiles = (ev: DragEvent) =>
    Boolean(ev.dataTransfer && Array.from(ev.dataTransfer.types).includes('Files'));

  const onDragEnter = (ev: DragEvent) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    depth++;
    scrim.classList.add('visible');
  };

  const onDragOver = (ev: DragEvent) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
  };

  const onDragLeave = (ev: DragEvent) => {
    if (!hasFiles(ev)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) scrim.classList.remove('visible');
  };

  const onDrop = (ev: DragEvent) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    resetScrim();
    const files = ev.dataTransfer?.files;
    if (!files || files.length === 0) return;
    const anySvg = Array.from(files).some((f) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name));
    if (opts.acceptThemes === false || !anySvg) {
      opts.onFiles(files);
      return;
    }
    void takeThemeFiles(files).then((rest) => {
      if (rest.length === 0) return;
      if (rest.length === files.length) {
        opts.onFiles(files);
        return;
      }
      const list = toFileList(rest);
      if (list) opts.onFiles(list);
    });
  };

  target.addEventListener('dragenter', onDragEnter);
  target.addEventListener('dragover', onDragOver);
  target.addEventListener('dragleave', onDragLeave);
  target.addEventListener('drop', onDrop);
  window.addEventListener('dragend', resetScrim);
  window.addEventListener('drop', resetScrim);
  window.addEventListener('blur', resetScrim);

  return () => {
    target.removeEventListener('dragenter', onDragEnter);
    target.removeEventListener('dragover', onDragOver);
    target.removeEventListener('dragleave', onDragLeave);
    target.removeEventListener('drop', onDrop);
    window.removeEventListener('dragend', resetScrim);
    window.removeEventListener('drop', resetScrim);
    window.removeEventListener('blur', resetScrim);
    scrim.remove();
  };
}
