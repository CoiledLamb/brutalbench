import test from 'node:test';
import assert from 'node:assert/strict';
import { createViewportController } from '../src/viewport';

function setup() {
  const handlers: Record<string, (ev: unknown) => void> = {};
  const stageEl = {
    clientHeight: 600,
    style: {} as Record<string, string>,
    addEventListener: (t: string, fn: (ev: unknown) => void) => (handlers[t] = fn),
    removeEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  };
  const surfaceEl = { style: {} as Record<string, string> };
  (globalThis as Record<string, unknown>).window = { addEventListener: () => {}, removeEventListener: () => {} };
  const vp = createViewportController({
    stageEl: stageEl as unknown as HTMLElement,
    surfaceEl: surfaceEl as unknown as HTMLElement,
    getDocSize: () => ({ width: 400, height: 300 }),
  });
  const wheel = (init: Partial<WheelEvent>) =>
    handlers.wheel({ deltaX: 0, deltaY: 0, deltaMode: 0, clientX: 400, clientY: 300, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault: () => {}, ...init });
  return { vp, wheel };
}

test('plain scroll pans, shift+scroll pans horizontally, ctrl/pinch zooms', () => {
  const { vp, wheel } = setup();
  const z0 = vp.getState().zoom;

  wheel({ deltaX: 10, deltaY: 40 });
  assert.deepEqual(vp.getState(), { zoom: z0, panX: -10, panY: -40 });

  wheel({ deltaY: 20, shiftKey: true });
  assert.deepEqual(vp.getState(), { zoom: z0, panX: -30, panY: -40 });

  wheel({ deltaY: 3, deltaMode: 1 });
  assert.equal(vp.getState().panY, -88, 'line-mode deltas are scaled to pixels');

  wheel({ deltaY: -100, ctrlKey: true });
  assert.ok(vp.getState().zoom > z0, 'ctrl/pinch wheel zooms in');
});
