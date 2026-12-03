export interface ViewportState {
  zoom: number;
  panX: number;
  panY: number;
}

export interface ViewportControllerOptions {
  stageEl: HTMLElement;
  surfaceEl: HTMLElement;
  getDocSize: () => { width: number; height: number };
  onChange?: (state: ViewportState) => void;
  minZoom?: number;
  maxZoom?: number;
  padding?: number;
  /** Return false to prevent space/pan drag when another canvas handle owns the pointer */
  canStartPan?: (ev: PointerEvent) => boolean;
}

export interface ViewportController {
  getState: () => ViewportState;
  setZoom: (zoom: number) => void;
  zoomBy: (factor: number) => void;
  fit: () => void;
  apply: () => void;
  destroy: () => void;
}

export function createViewportController(opts: ViewportControllerOptions): ViewportController {
  const minZoom = opts.minZoom ?? 0.15;
  const maxZoom = opts.maxZoom ?? 5;
  const padding = opts.padding ?? 64;

  const state: ViewportState = { zoom: 0.7, panX: 0, panY: 0 };
  let spaceDown = false;
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startPanX = 0;
  let startPanY = 0;

  const clampZoom = (z: number) => Math.max(minZoom, Math.min(maxZoom, z));

  const apply = () => {
    opts.surfaceEl.style.transform = `translate(${state.panX.toFixed(1)}px, ${state.panY.toFixed(
      1
    )}px) scale(${state.zoom.toFixed(4)})`;
    opts.onChange?.({ ...state });
  };

  const fit = () => {
    const rect = opts.stageEl.getBoundingClientRect();
    const { width, height } = opts.getDocSize();
    if (rect.width <= 0 || rect.height <= 0 || width <= 0 || height <= 0) return;
    const availW = Math.max(80, rect.width - padding * 2);
    const availH = Math.max(80, rect.height - padding * 2);
    state.zoom = clampZoom(Math.min(availW / width, availH / height, 1.15));
    state.panX = 0;
    state.panY = 0;
    apply();
  };

  const onWheel = (ev: WheelEvent) => {
    ev.preventDefault();
    const rect = opts.stageEl.getBoundingClientRect();
    const cx = ev.clientX - rect.left - rect.width * 0.5;
    const cy = ev.clientY - rect.top - rect.height * 0.5;
    const prevZoom = state.zoom;
    const factor = Math.exp(-ev.deltaY * 0.0014);
    const nextZoom = clampZoom(prevZoom * factor);
    const ratio = nextZoom / prevZoom;
    state.panX = cx - (cx - state.panX) * ratio;
    state.panY = cy - (cy - state.panY) * ratio;
    state.zoom = nextZoom;
    apply();
  };

  const onPointerDown = (ev: PointerEvent) => {
    const isMiddle = ev.button === 1;
    const isSpaceLeft = ev.button === 0 && spaceDown;
    const isStageBg = ev.button === 0 && ev.target === opts.stageEl;
    if (!isMiddle && !isSpaceLeft && !isStageBg) return;
    if (opts.canStartPan && !opts.canStartPan(ev)) return;

    ev.preventDefault();
    dragging = true;
    dragStartX = ev.clientX;
    dragStartY = ev.clientY;
    startPanX = state.panX;
    startPanY = state.panY;
    opts.stageEl.setPointerCapture(ev.pointerId);
    opts.stageEl.style.cursor = 'grabbing';
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (!dragging) return;
    state.panX = startPanX + (ev.clientX - dragStartX);
    state.panY = startPanY + (ev.clientY - dragStartY);
    apply();
  };

  const endPan = (ev: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (opts.stageEl.hasPointerCapture(ev.pointerId)) {
      opts.stageEl.releasePointerCapture(ev.pointerId);
    }
    opts.stageEl.style.cursor = spaceDown ? 'grab' : '';
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.code === 'Space' && !isInputNode(ev.target)) {
      spaceDown = true;
      if (!dragging) opts.stageEl.style.cursor = 'grab';
    }
  };

  const onKeyUp = (ev: KeyboardEvent) => {
    if (ev.code === 'Space') {
      spaceDown = false;
      if (!dragging) opts.stageEl.style.cursor = '';
    }
  };

  opts.stageEl.addEventListener('wheel', onWheel, { passive: false });
  opts.stageEl.addEventListener('pointerdown', onPointerDown);
  opts.stageEl.addEventListener('pointermove', onPointerMove);
  opts.stageEl.addEventListener('pointerup', endPan);
  opts.stageEl.addEventListener('pointercancel', endPan);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  return {
    getState: () => ({ ...state }),
    setZoom: (z: number) => {
      state.zoom = clampZoom(z);
      apply();
    },
    zoomBy: (factor: number) => {
      state.zoom = clampZoom(state.zoom * factor);
      apply();
    },
    fit,
    apply,
    destroy: () => {
      opts.stageEl.removeEventListener('wheel', onWheel);
      opts.stageEl.removeEventListener('pointerdown', onPointerDown);
      opts.stageEl.removeEventListener('pointermove', onPointerMove);
      opts.stageEl.removeEventListener('pointerup', endPan);
      opts.stageEl.removeEventListener('pointercancel', endPan);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    },
  };
}

function isInputNode(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}
