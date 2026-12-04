import { isEditableTarget, isKeyOwnedByFocusedControl } from './shortcuts';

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
  /**
   * Where a plain left-drag starts a pan. 'background' (default): only on the
   * stage backdrop, for studios whose surface uses left-click for its own
   * tools. 'anywhere': on anything inside the stage, artboard included, for
   * studios with no left-click tool on the surface. Middle-drag and
   * space+drag pan everywhere either way; canStartPan still filters.
   */
  panOnLeftDrag?: 'background' | 'anywhere';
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
  let activePointerId: number | null = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let startPanX = 0;
  let startPanY = 0;

  const touchPoints = new Map<number, { x: number; y: number }>();
  let pinchPrevDist = 0;
  let pinchPrevMidX = 0;
  let pinchPrevMidY = 0;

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

  const zoomAroundStagePoint = (clientX: number, clientY: number, nextZoomRaw: number) => {
    const rect = opts.stageEl.getBoundingClientRect();
    const cx = clientX - rect.left - rect.width * 0.5;
    const cy = clientY - rect.top - rect.height * 0.5;
    const prevZoom = state.zoom;
    const nextZoom = clampZoom(nextZoomRaw);
    const ratio = nextZoom / prevZoom;
    state.panX = cx - (cx - state.panX) * ratio;
    state.panY = cy - (cy - state.panY) * ratio;
    state.zoom = nextZoom;
  };

  /**
   * Design-tool convention: plain scroll / two-finger trackpad swipe pans (shift swaps
   * to horizontal for vertical-only mouse wheels); ctrl/cmd + wheel and trackpad pinch
   * (which browsers deliver as ctrl + wheel) zoom around the cursor.
   */
  const onWheel = (ev: WheelEvent) => {
    ev.preventDefault();
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? opts.stageEl.clientHeight : 1;
    const dx = ev.deltaX * unit;
    const dy = ev.deltaY * unit;
    if (ev.ctrlKey || ev.metaKey) {
      const factor = Math.exp(-dy * 0.0045);
      zoomAroundStagePoint(ev.clientX, ev.clientY, state.zoom * factor);
    } else if (ev.shiftKey && dx === 0) {
      state.panX -= dy;
    } else {
      state.panX -= dx;
      state.panY -= dy;
    }
    apply();
  };

  const syncPinchBaseline = () => {
    const pts = Array.from(touchPoints.values());
    if (pts.length < 2) return;
    pinchPrevDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    pinchPrevMidX = (pts[0].x + pts[1].x) * 0.5;
    pinchPrevMidY = (pts[0].y + pts[1].y) * 0.5;
  };

  const releaseActivePointer = () => {
    if (activePointerId !== null) {
      try {
        if (opts.stageEl.hasPointerCapture(activePointerId)) {
          opts.stageEl.releasePointerCapture(activePointerId);
        }
      } catch {
        // Ignore release errors
      }
      activePointerId = null;
    }
    opts.stageEl.style.cursor = spaceDown ? 'grab' : '';
  };

  const onPointerDown = (ev: PointerEvent) => {
    if (ev.pointerType === 'touch') {
      touchPoints.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (touchPoints.size === 2) {
        releaseActivePointer();
        syncPinchBaseline();
        return;
      }
      if (touchPoints.size > 2) return;
    }

    if (activePointerId !== null) return;

    const isMiddle = ev.button === 1;
    const isSpaceLeft = ev.button === 0 && spaceDown;
    const isLeftPan = ev.button === 0 && (opts.panOnLeftDrag === 'anywhere' || ev.target === opts.stageEl);
    if (!isMiddle && !isSpaceLeft && !isLeftPan) return;
    if (opts.canStartPan && !opts.canStartPan(ev)) return;

    ev.preventDefault();
    activePointerId = ev.pointerId;
    dragStartX = ev.clientX;
    dragStartY = ev.clientY;
    startPanX = state.panX;
    startPanY = state.panY;
    try {
      opts.stageEl.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic pointer events
    }
    opts.stageEl.style.cursor = 'grabbing';
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (ev.pointerType === 'touch' && touchPoints.has(ev.pointerId)) {
      touchPoints.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (touchPoints.size >= 2) {
        const pts = Array.from(touchPoints.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        if (pinchPrevDist > 4 && dist > 4) {
          zoomAroundStagePoint(midX, midY, state.zoom * (dist / pinchPrevDist));
          state.panX += midX - pinchPrevMidX;
          state.panY += midY - pinchPrevMidY;
          apply();
        }
        pinchPrevDist = dist;
        pinchPrevMidX = midX;
        pinchPrevMidY = midY;
        return;
      }
    }

    if (activePointerId === null || ev.pointerId !== activePointerId) return;
    state.panX = startPanX + (ev.clientX - dragStartX);
    state.panY = startPanY + (ev.clientY - dragStartY);
    apply();
  };

  const endPan = (ev: PointerEvent) => {
    if (ev.pointerType === 'touch') {
      touchPoints.delete(ev.pointerId);
      if (touchPoints.size >= 2) {
        syncPinchBaseline();
      } else {
        pinchPrevDist = 0;
      }
    }
    if (activePointerId !== null && ev.pointerId === activePointerId) {
      releaseActivePointer();
    }
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.code === 'Space' && !isEditableTarget(ev.target)) {
      // Let a focused button/checkbox keep its own Space behaviour (still arms panning)
      if (!isKeyOwnedByFocusedControl(ev)) {
        ev.preventDefault();
      }
      spaceDown = true;
      if (activePointerId === null) opts.stageEl.style.cursor = 'grab';
    }
  };

  const onKeyUp = (ev: KeyboardEvent) => {
    if (ev.code === 'Space') {
      spaceDown = false;
      if (activePointerId === null) opts.stageEl.style.cursor = '';
    }
  };

  const onWindowBlur = () => {
    spaceDown = false;
    touchPoints.clear();
    pinchPrevDist = 0;
    releaseActivePointer();
  };

  opts.stageEl.addEventListener('wheel', onWheel, { passive: false });
  opts.stageEl.addEventListener('pointerdown', onPointerDown);
  opts.stageEl.addEventListener('pointermove', onPointerMove);
  opts.stageEl.addEventListener('pointerup', endPan);
  opts.stageEl.addEventListener('pointercancel', endPan);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);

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
      window.removeEventListener('blur', onWindowBlur);
    },
  };
}
