export interface BenchToastOptions {
  tone?: 'default' | 'signal' | 'warn';
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

function getToastHost(): HTMLElement {
  let host = document.querySelector('.bench-toast-host') as HTMLElement | null;
  if (!host) {
    host = document.createElement('div');
    host.className = 'bench-toast-host';
    document.body.appendChild(host);
  }
  return host;
}

export function showBenchToast(message: string, opts?: BenchToastOptions): HTMLElement {
  const host = getToastHost();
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
}

export function attachDropzoneScrim(target: HTMLElement, opts: DropzoneOptions): () => void {
  const scrim = document.createElement('div');
  scrim.className = 'bench-dropzone';
  scrim.innerHTML = `<div class="bench-dropzone-box"><div class="bench-dropzone-title"></div><div class="bench-dropzone-sub"></div></div>`;
  (scrim.querySelector('.bench-dropzone-title') as HTMLElement).textContent = opts.title;
  (scrim.querySelector('.bench-dropzone-sub') as HTMLElement).textContent = opts.subtitle ?? '';
  document.body.appendChild(scrim);

  let depth = 0;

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
    depth = 0;
    scrim.classList.remove('visible');
    if (ev.dataTransfer?.files && ev.dataTransfer.files.length > 0) {
      opts.onFiles(ev.dataTransfer.files);
    }
  };

  target.addEventListener('dragenter', onDragEnter);
  target.addEventListener('dragover', onDragOver);
  target.addEventListener('dragleave', onDragLeave);
  target.addEventListener('drop', onDrop);

  return () => {
    target.removeEventListener('dragenter', onDragEnter);
    target.removeEventListener('dragover', onDragOver);
    target.removeEventListener('dragleave', onDragLeave);
    target.removeEventListener('drop', onDrop);
    scrim.remove();
  };
}
