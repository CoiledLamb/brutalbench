import test from 'node:test';
import assert from 'node:assert/strict';
import {
  type BenchBusEvent,
  createStudioBusController,
  studioSendToast,
  deleteBenchAsset,
  putBenchAsset,
  resetBenchBusConnection,
  subscribeBenchEvents,
} from '../src/bus';

type G = Record<string, unknown>;

function makeWindow(overrides: Partial<Record<string, unknown>> = {}) {
  const store = new Map<string, string>();
  return {
    name: '',
    opener: null,
    location: {
      href: 'http://localhost:5170/bricoleur/',
      protocol: 'http:',
      hostname: 'localhost',
      port: '5170',
      origin: 'http://localhost:5170',
      pathname: '/bricoleur/',
      search: '',
      hash: '',
    },
    history: { replaceState: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    open: () => null,
    ...overrides,
  };
}

test('same-tab subscribers receive this tab\'s own push and delete events', async (t) => {
  const prevIdb = (globalThis as G).indexedDB;
  (globalThis as G).indexedDB = undefined;
  t.after(async () => {
    await resetBenchBusConnection();
    (globalThis as G).indexedDB = prevIdb;
  });
  await resetBenchBusConnection();

  const seen: BenchBusEvent['type'][] = [];
  const unsub = subscribeBenchEvents((ev) => seen.push(ev.type));
  t.after(unsub);

  const asset = await putBenchAsset({ kind: 'plate-image', fromApp: 'geometer', label: 'LOCAL' });
  await deleteBenchAsset(asset.id);
  await new Promise((r) => setTimeout(r, 10));

  assert.deepEqual(seen, ['asset-pushed', 'asset-deleted']);
});

test('sendToStudio claims the target tab before awaiting the bus write (popup blockers)', async (t) => {
  const prevIdb = (globalThis as G).indexedDB;
  const prevWin = (globalThis as G).window;
  (globalThis as G).indexedDB = undefined;
  t.after(async () => {
    await resetBenchBusConnection();
    (globalThis as G).indexedDB = prevIdb;
    (globalThis as G).window = prevWin;
  });
  await resetBenchBusConnection();

  const order: string[] = [];
  let replacedWith = '';
  const blankTab = {
    closed: false,
    location: {
      href: 'about:blank',
      replace: (url: string) => {
        replacedWith = url;
      },
    },
    focus: () => {},
    close: () => {},
  };
  (globalThis as G).window = makeWindow({
    open: (_url: string, target?: string) => {
      order.push(`open:${target}`);
      return blankTab;
    },
  });

  const unsub = subscribeBenchEvents((ev) => {
    if (ev.type === 'asset-pushed') order.push('pushed');
  });
  t.after(unsub);

  const ctrl = createStudioBusController({ appId: 'bricoleur' });
  t.after(() => ctrl.destroy());

  const pending = ctrl.sendToStudio('mimeographist', { kind: 'plate-image', label: 'PLATE' });
  // window.open must already have happened synchronously, inside the click
  assert.deepEqual(order, ['open:brutalbench-mimeographist']);

  const res = await pending;
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(res.opened, true);
  assert.equal(res.reusedExistingTab, false);
  assert.ok(replacedWith.includes(`bench=${res.asset.id}`), 'blank tab navigated to the asset URL');
  assert.equal(order[0], 'open:brutalbench-mimeographist');
  assert.ok(order.includes('pushed'));
});

test('controller session id survives a reload of the same tab but not a fresh navigation', async (t) => {
  const prevWin = (globalThis as G).window;
  const perf = globalThis.performance as unknown as G;
  const prevGetEntries = perf.getEntriesByType;
  t.after(() => {
    (globalThis as G).window = prevWin;
    perf.getEntriesByType = prevGetEntries;
  });

  const win = makeWindow();
  (globalThis as G).window = win;

  let navType = 'navigate';
  perf.getEntriesByType = (kind: string) => (kind === 'navigation' ? [{ type: navType }] : []);

  const first = createStudioBusController({ appId: 'mimeographist' });
  first.destroy();

  navType = 'reload';
  const reloaded = createStudioBusController({ appId: 'mimeographist' });
  reloaded.destroy();
  assert.equal(reloaded.sessionId, first.sessionId, 'reload keeps the session id');

  navType = 'navigate';
  const fresh = createStudioBusController({ appId: 'mimeographist' });
  fresh.destroy();
  assert.notEqual(fresh.sessionId, first.sessionId, 'new navigation gets a new session id');
});

test('returnToOrigin opens a fresh origin tab (no blank-tab probe) once the origin said goodbye', async (t) => {
  const prevIdb = (globalThis as G).indexedDB;
  const prevWin = (globalThis as G).window;
  (globalThis as G).indexedDB = undefined;
  t.after(async () => {
    await resetBenchBusConnection();
    (globalThis as G).indexedDB = prevIdb;
    (globalThis as G).window = prevWin;
  });
  await resetBenchBusConnection();

  const opened: Array<{ url: string; target?: string }> = [];
  const win = makeWindow({
    location: {
      href: 'http://localhost:5170/mimeographist/#bench=x&from=geometer&session=geo-1&win=brutalbench-geometer',
      origin: 'http://localhost:5170',
      pathname: '/mimeographist/',
      search: '',
      hash: '#from=geometer&session=geo-1&win=brutalbench-geometer',
    },
    history: { replaceState: () => {} },
    open: (url: string, target?: string) => {
      opened.push({ url, target });
      return { focus: () => {}, closed: false, location: { href: url } };
    },
  });
  (globalThis as G).window = win;

  const ctrl = createStudioBusController({ appId: 'mimeographist' });
  t.after(() => ctrl.destroy());
  await ctrl.init();
  assert.equal(ctrl.getReturnContext()?.fromApp, 'geometer');

  // The geometer tab that sent us here announces it closed
  const peer = new BroadcastChannel('brutalbench-v1');
  t.after(() => peer.close());
  peer.postMessage({ type: 'studio-bye', sessionId: 'geo-1', fromApp: 'geometer', timestamp: Date.now() });
  await new Promise((r) => setTimeout(r, 20));

  const res = await ctrl.returnToOrigin({ kind: 'plate-image', label: 'BACK' });
  assert.ok(res);
  assert.equal(opened.length, 1, 'exactly one window.open: no named-window probe');
  assert.equal(opened[0].target, '_blank');
  assert.ok(opened[0].url.includes(`bench=${res.asset.id}`), 'fresh tab URL carries the pre-assigned asset id');
  assert.equal(res.focusedOriginTab, true);
});

async function presenceSetup(t: { after: (fn: () => void | Promise<void>) => void }, appId: 'bricoleur' | 'geometer' = 'bricoleur') {
  const prevIdb = (globalThis as G).indexedDB;
  const prevWin = (globalThis as G).window;
  (globalThis as G).indexedDB = undefined;
  t.after(async () => {
    await resetBenchBusConnection();
    (globalThis as G).indexedDB = prevIdb;
    (globalThis as G).window = prevWin;
  });
  await resetBenchBusConnection();
  const opened: Array<string | undefined> = [];
  const blank = { closed: false, location: { href: 'about:blank', replace: () => {} }, focus: () => {}, close: () => {} };
  (globalThis as G).window = makeWindow({
    open: (_url: string, target?: string) => {
      opened.push(target);
      return blank;
    },
  });
  const ctrl = createStudioBusController({ appId });
  t.after(() => ctrl.destroy());
  await ctrl.init();
  const peer = new BroadcastChannel('brutalbench-v1');
  t.after(() => peer.close());
  const pushed: BenchBusEvent[] = [];
  peer.onmessage = (e) => {
    if (e.data?.type === 'asset-pushed') pushed.push(e.data);
  };
  const say = async (type: 'studio-here' | 'studio-bye', sessionId: string, fromApp: string) => {
    peer.postMessage({ type, sessionId, fromApp, timestamp: Date.now() });
    await new Promise((r) => setTimeout(r, 20));
  };
  return { ctrl, opened, pushed, say };
}

test('one tab per studio: an already-open target gets the asset by broadcast, no new tab', async (t) => {
  const { ctrl, opened, pushed, say } = await presenceSetup(t);
  await say('studio-here', 'geo-7', 'geometer');
  assert.equal(ctrl.isStudioOpen('geometer'), true);
  assert.equal(ctrl.isStudioOpen('tesselator'), false);

  const res = await ctrl.sendToStudio('geometer', { kind: 'plate-image', label: 'PLATE' }, { expectReturn: true });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(opened, [], 'no window.open at all, not even a named-window probe');
  assert.equal(res.deliveredToOpenTab, true);
  assert.equal(res.opened, false);
  const ev = pushed.find((e) => e.id === res.asset.id);
  assert.ok(ev, 'asset was broadcast');
  assert.equal(ev.toApp, 'geometer');
  assert.equal(studioSendToast('geometer', res), 'GEOMETER IS OPEN · IT HAS IT ✓');

  // the presence-aware reservation agrees
  assert.equal(ctrl.reserveStudioWindow('geometer').alreadyOpen, true);
  assert.deepEqual(opened, []);
});

test('one tab per studio: once the target says goodbye, sending opens a tab again', async (t) => {
  const { ctrl, opened, say } = await presenceSetup(t);
  await say('studio-here', 'geo-7', 'geometer');
  await say('studio-bye', 'geo-7', 'geometer');
  assert.equal(ctrl.isStudioOpen('geometer'), false);
  const res = await ctrl.sendToStudio('geometer', { kind: 'plate-image', label: 'PLATE' });
  assert.deepEqual(opened, ['brutalbench-geometer']);
  assert.equal(res.deliveredToOpenTab, false);
  assert.equal(studioSendToast('geometer', res), 'SENT TO GEOMETER ↗');
});

test('one tab per studio: another tab of the sender\'s own studio does not count (it ignores own-app sends)', async (t) => {
  const { ctrl, opened, say } = await presenceSetup(t, 'geometer');
  await say('studio-here', 'geo-9', 'geometer');
  const res = await ctrl.sendToStudio('geometer', { kind: 'plate-image', label: 'COPY' });
  assert.equal(res.deliveredToOpenTab, false);
  assert.equal(opened.length, 1);
});

test('openTab: false never opens or claims delivery', async (t) => {
  const { ctrl, opened, say } = await presenceSetup(t);
  await say('studio-here', 'geo-7', 'geometer');
  const res = await ctrl.sendToStudio('geometer', { kind: 'plate-image', label: 'QUIET' }, { openTab: false });
  assert.deepEqual(opened, []);
  assert.equal(res.deliveredToOpenTab, false);
});
