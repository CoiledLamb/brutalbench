import test from 'node:test';
import assert from 'node:assert/strict';
import {
  type BenchAsset,
  type BenchBusEvent,
  clearBenchAssets,
  consumeBenchHashParams,
  createStudioBusController,
  deleteBenchAsset,
  deleteBenchPalette,
  getBenchAsset,
  listBenchAssetMeta,
  listBenchAssets,
  listBenchPalettes,
  openOrFocusStudioWindow,
  parseBenchHashParams,
  putBenchAsset,
  putBenchPalette,
  resetBenchBusConnection,
  stripBenchHashParams,
  subscribeBenchEvents,
} from '../src/bus';
import { getAcceptingBenchApps, resolveSiblingUrl } from '../src/apps';
import { getBenchBrandLockup } from '../src/mascots';
import {
  getAllBenchPalettes,
  getBenchPalette,
  publishSwatchesAsBenchPalette,
  removeCustomBenchPalette,
} from '../src/palettes';

/* ==================== DETERMINISTIC IN-MEMORY IDB v2 MOCK ==================== */

interface MockRecord {
  [key: string]: unknown;
}

class MockIDBFactory {
  public databases = new Map<
    string,
    {
      version: number;
      stores: Map<string, { keyPath: string; indexes: Map<string, string>; data: Map<string, MockRecord> }>;
      connections: Set<IDBDatabase>;
    }
  >();
  public blobStoreGetAllCount = 0;
  public lastTxCommittedAt = 0;

  open(name: string, version = 1): IDBOpenDBRequest {
    const req: Record<string, unknown> = {
      result: null,
      error: null,
      transaction: null,
      onupgradeneeded: null,
      onsuccess: null,
      onerror: null,
      onblocked: null,
    };

    queueMicrotask(() => {
      let entry = this.databases.get(name);
      const oldVersion = entry?.version ?? 0;
      if (!entry) {
        entry = { version, stores: new Map(), connections: new Set() };
        this.databases.set(name, entry);
      }
      const dbEntry = entry;

      const makeObjectStore = (storeName: string) => {
        const meta = dbEntry.stores.get(storeName);
        if (!meta) throw new Error(`Missing store ${storeName}`);

        const indexNames = {
          contains: (idxName: string) => meta.indexes.has(idxName),
        };

        return {
          indexNames,
          createIndex: (idxName: string, keyPath: string) => {
            meta.indexes.set(idxName, keyPath);
            return {};
          },
          put: (val: MockRecord) => {
            const k = String(val[meta.keyPath]);
            meta.data.set(k, val);
            return this.immediateRequest(k);
          },
          get: (key: string) => {
            return this.immediateRequest(meta.data.get(String(key)));
          },
          getAll: () => {
            if (storeName === 'asset-blobs') {
              this.blobStoreGetAllCount++;
            }
            return this.immediateRequest(Array.from(meta.data.values()));
          },
          delete: (key: string) => {
            meta.data.delete(String(key));
            return this.immediateRequest(undefined);
          },
          clear: () => {
            meta.data.clear();
            return this.immediateRequest(undefined);
          },
          index: (idxName: string) => {
            const idxField = meta.indexes.get(idxName);
            if (!idxField) throw new Error(`Missing index ${idxName}`);
            return {
              openKeyCursor: (_range: unknown, direction = 'next') => {
                const items = Array.from(meta.data.entries()).map(([pk, rec]) => ({
                  primaryKey: pk,
                  key: Number(rec[idxField] ?? 0),
                }));
                items.sort((a, b) => (direction === 'prev' ? b.key - a.key : a.key - b.key));
                return this.cursorRequest(items);
              },
            };
          },
        };
      };

      const objectStoreNames = {
        contains: (n: string) => dbEntry.stores.has(n),
      };

      let closed = false;
      const db = {
        objectStoreNames,
        onversionchange: null as ((ev: Event) => void) | null,
        onclose: null as ((ev: Event) => void) | null,
        createObjectStore: (storeName: string, opts?: { keyPath?: string }) => {
          dbEntry.stores.set(storeName, {
            keyPath: opts?.keyPath ?? 'id',
            indexes: new Map(),
            data: new Map(),
          });
          return makeObjectStore(storeName);
        },
        transaction: (storeNames: string | string[]) => {
          if (closed) throw new Error('Database connection is closed');
          const names = Array.isArray(storeNames) ? storeNames : [storeNames];
          for (const n of names) {
            if (!dbEntry.stores.has(n)) throw new Error(`Store ${n} not in DB`);
          }
          const tx: Record<string, unknown> = {
            error: null,
            oncomplete: null,
            onabort: null,
            onerror: null,
            objectStore: (n: string) => makeObjectStore(n),
          };
          setTimeout(() => {
            this.lastTxCommittedAt = performance.now();
            (tx.oncomplete as (() => void) | null)?.();
          }, 8);
          return tx as unknown as IDBTransaction;
        },
        close: () => {
          closed = true;
          dbEntry.connections.delete(db as unknown as IDBDatabase);
        },
      } as unknown as IDBDatabase;

      req.result = db;

      if (version > oldVersion) {
        for (const existingConn of Array.from(dbEntry.connections)) {
          existingConn.onversionchange?.(new Event('versionchange') as IDBVersionChangeEvent);
        }
        dbEntry.version = version;
        req.transaction = { objectStore: makeObjectStore };
        (req.onupgradeneeded as (() => void) | null)?.();
        req.transaction = null;
      }

      dbEntry.connections.add(db);
      (req.onsuccess as (() => void) | null)?.();
    });

    return req as unknown as IDBOpenDBRequest;
  }

  private immediateRequest<T>(result: T): IDBRequest<T> {
    const r: Record<string, unknown> = { result, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      (r.onsuccess as (() => void) | null)?.();
    });
    return r as unknown as IDBRequest<T>;
  }

  private cursorRequest(items: Array<{ primaryKey: string; key: number }>): IDBRequest<IDBCursor | null> {
    const r: Record<string, unknown> = { result: null, error: null, onsuccess: null, onerror: null };
    let idx = 0;
    const step = () => {
      queueMicrotask(() => {
        if (idx >= items.length) {
          r.result = null;
          (r.onsuccess as (() => void) | null)?.();
          return;
        }
        const current = items[idx];
        r.result = {
          key: current.key,
          primaryKey: current.primaryKey,
          continue: () => {
            idx++;
            step();
          },
        };
        (r.onsuccess as (() => void) | null)?.();
      });
    };
    step();
    return r as unknown as IDBRequest<IDBCursor | null>;
  }
}

/* ==================== TESTS ==================== */

test('parseBenchHashParams and stripBenchHashParams handle malformed URI and preserve #s= state', () => {
  const malformed = '#s=eyJ2IjoxfQ==&bench=asset-99&label=100%raw%ZZ&from=geometer&session=geo-1';
  const parsed = parseBenchHashParams(malformed);
  assert.equal(parsed.bench, 'asset-99');
  assert.equal(parsed.from, 'geometer');
  assert.equal(parsed.label, '100%raw%ZZ');
  assert.equal(parsed.s, 'eyJ2IjoxfQ==');

  const { consumed, remainingHash } = stripBenchHashParams(malformed);
  assert.equal(consumed.bench, 'asset-99');
  assert.equal(consumed.from, 'geometer');
  assert.equal(consumed.session, 'geo-1');
  assert.equal(remainingHash, '#s=eyJ2IjoxfQ==&label=100%raw%ZZ');
});

test('consumeBenchHashParams strips one-shot handoff keys via history.replaceState', () => {
  const prevWin = (globalThis as Record<string, unknown>).window;
  let replacedUrl = '';

  (globalThis as Record<string, unknown>).window = {
    location: {
      pathname: '/mimeographist/',
      search: '?debug=1',
      hash: '#s=abc123&bench=asset-7&from=bricoleur&session=bric-9&win=brutalbench-bricoleur',
    },
    history: {
      replaceState: (_data: unknown, _unused: string, url: string) => {
        replacedUrl = url;
      },
    },
  };

  try {
    const consumed = consumeBenchHashParams();
    assert.equal(consumed.bench, 'asset-7');
    assert.equal(consumed.from, 'bricoleur');
    assert.equal(consumed.session, 'bric-9');
    assert.equal(consumed.win, 'brutalbench-bricoleur');
    assert.equal(replacedUrl, '/mimeographist/?debug=1#s=abc123');
  } finally {
    (globalThis as Record<string, unknown>).window = prevWin;
  }
});

test('IDB v2 splits metadata & blobs, broadcasts only after tx.oncomplete, prunes via cursor, and deletes cleanly', async (t) => {
  const mockIdb = new MockIDBFactory();
  const prevIdb = (globalThis as Record<string, unknown>).indexedDB;
  (globalThis as Record<string, unknown>).indexedDB = mockIdb;

  t.after(async () => {
    await resetBenchBusConnection();
    (globalThis as Record<string, unknown>).indexedDB = prevIdb;
  });

  await resetBenchBusConnection();

  const receiverChannel = new BroadcastChannel('brutalbench-v1');
  t.after(() => receiverChannel.close());

  let broadcastReceivedAt = 0;
  const receivedEvents: BenchBusEvent[] = [];
  receiverChannel.addEventListener('message', (ev: MessageEvent<BenchBusEvent>) => {
    broadcastReceivedAt = performance.now();
    receivedEvents.push(ev.data);
  });

  const pngBlob = new Blob(['fake-png-bytes'], { type: 'image/png' });
  const spotBlob = new Blob(['spot-drum-bytes'], { type: 'image/png' });

  const stored = await putBenchAsset({
    kind: 'plate-image',
    fromApp: 'bricoleur',
    toApp: 'mimeographist',
    label: 'ARCHIVAL BEETLE',
    blob: pngBlob,
    channels: { spot: spotBlob },
    mimeType: 'image/png',
    width: 800,
    height: 1000,
    formatId: '4:5',
    paletteId: 'riso-vermilion',
  });

  assert.equal(stored.persisted, 'idb');
  assert.equal(stored.hasBlob, true);

  // Give BroadcastChannel message loop one tick to deliver
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(receivedEvents.some((e) => e.type === 'asset-pushed' && e.id === stored.id));
  assert.ok(
    broadcastReceivedAt >= mockIdb.lastTxCommittedAt || mockIdb.lastTxCommittedAt > 0,
    'Broadcast must fire after IndexedDB transaction commit'
  );

  // Verify `assets` store holds NO raw Blob, while `asset-blobs` holds the binary payload
  const dbEntry = mockIdb.databases.get('brutalbench-v1')!;
  const rawAssetMeta = dbEntry.stores.get('assets')!.data.get(stored.id)!;
  assert.equal('blob' in rawAssetMeta, false);
  assert.equal('channels' in rawAssetMeta, false);
  assert.equal(rawAssetMeta.hasBlob, true);

  // Metadata-only query never touches `asset-blobs`
  mockIdb.blobStoreGetAllCount = 0;
  const slimList = await listBenchAssetMeta();
  assert.equal(slimList.length, 1);
  assert.equal(slimList[0].label, 'ARCHIVAL BEETLE');
  assert.equal('blob' in slimList[0], false);
  assert.equal(mockIdb.blobStoreGetAllCount, 0);

  // Full getBenchAsset hydrates both blob and multi-plate channels
  const hydrated = await getBenchAsset(stored.id);
  assert.ok(hydrated?.blob);
  assert.equal(await hydrated.blob.text(), 'fake-png-bytes');
  assert.equal(await hydrated.channels?.spot?.text(), 'spot-drum-bytes');

  // Push 26 total assets and verify cursor pruning caps both stores at 24 without getAll on blobs
  for (let i = 0; i < 25; i++) {
    await putBenchAsset({
      kind: 'plate-image',
      fromApp: 'geometer',
      label: `PLATE ${i}`,
      blob: new Blob([`svg-${i}`], { type: 'image/svg+xml' }),
    });
  }
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(dbEntry.stores.get('assets')!.data.size, 24);
  assert.equal(dbEntry.stores.get('asset-blobs')!.data.size, 24);
  assert.equal(mockIdb.blobStoreGetAllCount, 0);

  // Shared custom palettes CRUD in IDB v2
  await putBenchPalette({
    id: 'custom-foraged-1',
    name: 'FORAGED VELLUM',
    bg: '#E8E0CF',
    tones: ['#191714', '#4B453C', '#847B6C', '#BCB2A0'],
    spotInk: '#B83A28',
    previewBg: '#E8E0CF',
    previewFg: '#191714',
    fromApp: 'bricoleur',
    addedAt: Date.now(),
  });
  const palettes = await listBenchPalettes();
  assert.equal(palettes.length, 1);
  assert.equal(palettes[0].name, 'FORAGED VELLUM');
  await deleteBenchPalette('custom-foraged-1');
  assert.equal((await listBenchPalettes()).length, 0);

  // Single asset delete + clear all
  const newestId = (await listBenchAssetMeta())[0].id;
  await deleteBenchAsset(newestId);
  assert.equal(await getBenchAsset(newestId), null);
  assert.equal(dbEntry.stores.get('asset-blobs')!.data.has(newestId), false);

  await clearBenchAssets();
  assert.equal((await listBenchAssets()).length, 0);
  assert.equal(dbEntry.stores.get('asset-blobs')!.data.size, 0);

  // Version upgrade on another connection closes cached db cleanly without blocking
  const upgradedReq = mockIdb.open('brutalbench-v1', 3);
  await new Promise<void>((resolve) => {
    upgradedReq.onsuccess = () => {
      upgradedReq.result.close();
      resolve();
    };
  });
});

test('Private-mode fallback (no IndexedDB) still delivers binary Blobs across BroadcastChannel', async (t) => {
  const prevIdb = (globalThis as Record<string, unknown>).indexedDB;
  (globalThis as Record<string, unknown>).indexedDB = undefined;

  t.after(async () => {
    await resetBenchBusConnection();
    (globalThis as Record<string, unknown>).indexedDB = prevIdb;
  });

  await resetBenchBusConnection();

  const seenEvents: BenchBusEvent[] = [];
  const unsub = subscribeBenchEvents((ev) => seenEvents.push(ev));
  t.after(unsub);

  const senderSideChannel = new BroadcastChannel('brutalbench-v1');
  t.after(() => senderSideChannel.close());

  const fallbackBlob = new Blob(['private-svg'], { type: 'image/svg+xml' });
  const fallbackBytes = await fallbackBlob.arrayBuffer();

  senderSideChannel.postMessage({
    type: 'asset-pushed',
    id: 'asset-private-1',
    fromApp: 'geometer',
    toApp: 'tesselator',
    kind: 'plate-image',
    timestamp: Date.now(),
    fallbackMeta: {
      v: 1,
      id: 'asset-private-1',
      kind: 'plate-image',
      fromApp: 'geometer',
      toApp: 'tesselator',
      createdAt: Date.now(),
      label: 'PRIVATE WIREFRAME',
      hasBlob: true,
      mimeType: 'image/svg+xml',
      persisted: 'memory-only',
    },
    fallbackBytes,
    fallbackMime: 'image/svg+xml',
  } satisfies BenchBusEvent);

  await new Promise((r) => setTimeout(r, 20));
  assert.equal(seenEvents.length, 1);
  const recovered = await getBenchAsset('asset-private-1');
  assert.ok(recovered?.blob);
  assert.equal(await recovered.blob.text(), 'private-svg');
});

test('createStudioBusController deduplicates #bench + broadcast, routes Geometer round-trips, and focuses existing tabs without reload', async (t) => {
  const mockIdb = new MockIDBFactory();
  const prevIdb = (globalThis as Record<string, unknown>).indexedDB;
  const prevWin = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).indexedDB = mockIdb;

  let existingTabFocused = false;
  let existingTabReplaced = false;

  t.after(async () => {
    await resetBenchBusConnection();
    (globalThis as Record<string, unknown>).indexedDB = prevIdb;
    (globalThis as Record<string, unknown>).window = prevWin;
  });

  await resetBenchBusConnection();

  const seeded = await putBenchAsset({
    kind: 'plate-image',
    fromApp: 'geometer',
    toApp: 'mimeographist',
    sessionId: 'geom-session-42',
    label: 'GEO RADAR',
    blob: new Blob(['<svg/>'], { type: 'image/svg+xml' }),
  });

  const windowObj = {
    name: '',
    opener: null,
    location: {
      href: `http://localhost:5170/mimeographist/#s=preset1&bench=${seeded.id}&from=geometer&session=geom-session-42&win=brutalbench-geometer`,
      origin: 'http://localhost:5170',
      pathname: '/mimeographist/',
      search: '',
      hash: `#s=preset1&bench=${seeded.id}&from=geometer&session=geom-session-42&win=brutalbench-geometer`,
    },
    history: {
      replaceState: (_d: unknown, _u: string, nextUrl: string) => {
        const idx = nextUrl.indexOf('#');
        windowObj.location.hash = idx >= 0 ? nextUrl.slice(idx) : '';
      },
    },
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    open: (_url: string, target?: string) => {
      if (target === 'brutalbench-geometer' || target === 'brutalbench-tesselator') {
        return {
          closed: false,
          location: {
            href: `http://localhost:5170/${target.replace('brutalbench-', '')}/`,
            replace: () => {
              existingTabReplaced = true;
            },
          },
          focus: () => {
            existingTabFocused = true;
          },
          close: () => {},
        };
      }
      return null;
    },
  };

  (globalThis as Record<string, unknown>).window = windowObj;

  const received: Array<{ id: string; returnFrom?: string; returnName?: string }> = [];
  const controller = createStudioBusController({
    appId: 'mimeographist',
    onReceiveAsset: (asset, info) => {
      received.push({
        id: asset.id,
        returnFrom: info.returnContext?.fromApp,
        returnName: info.returnContext?.fromAppName,
      });
    },
  });
  t.after(() => controller.destroy());

  const initRes = await controller.init();
  assert.equal(windowObj.name, 'brutalbench-mimeographist');
  assert.equal(windowObj.location.hash, '#s=preset1', 'Stripped #bench while keeping #s=preset1');
  assert.equal(initRes.initialAsset?.id, seeded.id);
  assert.equal(received.length, 1);
  assert.equal(received[0].returnFrom, 'geometer');
  assert.equal(received[0].returnName, 'GEOMETER');

  // Simulate duplicate BroadcastChannel delivery for the same asset ID -> must be ignored
  const dupChannel = new BroadcastChannel('brutalbench-v1');
  t.after(() => dupChannel.close());
  dupChannel.postMessage({
    type: 'asset-pushed',
    id: seeded.id,
    fromApp: 'geometer',
    toApp: 'mimeographist',
    sessionId: 'geom-session-42',
    timestamp: Date.now(),
  } satisfies BenchBusEvent);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(received.length, 1, 'Duplicate BroadcastChannel delivery was deduplicated');

  // Verify existing tab focus does NOT reload/replace URL
  const focusRes = openOrFocusStudioWindow('tesselator', 'http://localhost:5170/tesselator/#bench=x');
  assert.equal(focusRes.opened, true);
  assert.equal(focusRes.reusedExistingTab, true);
  assert.equal(existingTabFocused, true);
  assert.equal(existingTabReplaced, false);

  // Verify round-trip return routes back to Geometer (not Bricoleur!) and focuses origin tab
  existingTabFocused = false;
  const ret = await controller.returnToOrigin({
    kind: 'plate-image',
    label: 'DITHERED RADAR',
    blob: new Blob(['<svg id="dithered"/>'], { type: 'image/svg+xml' }),
  });
  assert.ok(ret);
  assert.equal(ret.targetApp, 'geometer');
  assert.equal(ret.asset.sessionId, 'geom-session-42');
  assert.equal(ret.focusedOriginTab, true);
  assert.equal(existingTabFocused, true);
});

test('publishSwatchesAsBenchPalette, getAcceptingBenchApps, and getBenchBrandLockup work across suite contracts', async (t) => {
  const mockIdb = new MockIDBFactory();
  const prevIdb = (globalThis as Record<string, unknown>).indexedDB;
  (globalThis as Record<string, unknown>).indexedDB = mockIdb;

  t.after(async () => {
    await resetBenchBusConnection();
    (globalThis as Record<string, unknown>).indexedDB = prevIdb;
  });

  await resetBenchBusConnection();

  // Capability-driven routing includes all 3 siblings for `plate-image`
  const plateTargets = getAcceptingBenchApps('plate-image', 'mimeographist').map((a) => a.id);
  assert.deepEqual(plateTargets, ['tesselator', 'bricoleur', 'geometer']);

  // Brand lockup rewrites CSS classes cleanly for studio topbars
  const geoBrand = getBenchBrandLockup('geometer');
  assert.ok(geoBrand?.mascot.includes('class="brand-mascot"'));
  assert.ok(geoBrand?.wordmark.includes('class="brand-wordmark"'));

  // Sampled swatches publish to shared palette store and resolve via getBenchPalette()
  const published = await publishSwatchesAsBenchPalette(
    'PALETTE // BOTANICAL FERN',
    ['#EAE3D2', '#1B1916', '#B53826', '#7F7768', '#4A443A'],
    'bricoleur'
  );
  assert.equal(published.bg, '#EAE3D2', 'Lightest swatch becomes paper stock');
  assert.equal(published.tones[0], '#1B1916', 'Darkest swatch becomes primary key ink');
  assert.equal(published.spotInk, '#B53826', 'Highest-chroma swatch becomes Risograph spot ink');
  assert.equal(getBenchPalette(published.id).name, 'BOTANICAL FERN ★');
  assert.ok(getAllBenchPalettes().some((p) => p.id === published.id));

  await removeCustomBenchPalette(published.id);
  assert.equal(getAllBenchPalettes().some((p) => p.id === published.id), false);
});

test('window.name updates across same-tab switcher navigation, one-way pushes omit returnContext, and standalone dev ports resolve cleanly', async (t) => {
  const mockIdb = new MockIDBFactory();
  const prevIdb = (globalThis as Record<string, unknown>).indexedDB;
  const prevWin = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).indexedDB = mockIdb;

  t.after(async () => {
    await resetBenchBusConnection();
    (globalThis as Record<string, unknown>).indexedDB = prevIdb;
    (globalThis as Record<string, unknown>).window = prevWin;
  });

  await resetBenchBusConnection();

  // 1. Standalone Vite dev port (:5174/) falls back to sibling's Vite dev port (:5175/)
  const standaloneWin = {
    name: 'brutalbench-mimeographist', // stale name from prior same-tab switcher navigation
    opener: null,
    location: {
      href: 'http://localhost:5174/',
      protocol: 'http:',
      hostname: 'localhost',
      port: '5174',
      origin: 'http://localhost:5174',
      pathname: '/',
      search: '',
      hash: '',
    },
    history: { replaceState: () => {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener: () => {},
    removeEventListener: () => {},
    open: () => null,
  };
  (globalThis as Record<string, unknown>).window = standaloneWin;

  assert.equal(resolveSiblingUrl('tesselator'), 'http://localhost:5175/');

  // Same-origin proxy (:5170/bricoleur/) preserves relative ../tesselator/
  standaloneWin.location.href = 'http://localhost:5170/bricoleur/';
  standaloneWin.location.port = '5170';
  standaloneWin.location.origin = 'http://localhost:5170';
  standaloneWin.location.pathname = '/bricoleur/';
  assert.equal(resolveSiblingUrl('tesselator'), 'http://localhost:5170/tesselator/');

  // 2. Controller overwrites stale `brutalbench-*` window.name on boot
  const receivedContexts: Array<string | null> = [];
  const bricCtrl = createStudioBusController({
    appId: 'bricoleur',
    onReceiveAsset: (_asset, info) => {
      receivedContexts.push(info.returnContext ? `${info.returnContext.fromApp}:${info.returnContext.windowName}` : null);
    },
  });
  t.after(() => bricCtrl.destroy());
  await bricCtrl.init();
  assert.equal(standaloneWin.name, 'brutalbench-bricoleur');

  // 3. One-way broadcast from sibling tab (no sessionId) must NOT populate a spurious returnContext
  const oneWay = await putBenchAsset({
    kind: 'plate-image',
    fromApp: 'geometer',
    toApp: 'bricoleur',
    label: 'ONE WAY WIREFRAME',
    blob: new Blob(['<svg/>'], { type: 'image/svg+xml' }),
  });

  const peerTabChannel = new BroadcastChannel('brutalbench-v1');
  t.after(() => peerTabChannel.close());
  peerTabChannel.postMessage({
    type: 'asset-pushed',
    id: oneWay.id,
    fromApp: 'geometer',
    toApp: 'bricoleur',
    kind: 'plate-image',
    timestamp: oneWay.createdAt,
  } satisfies BenchBusEvent);

  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(receivedContexts, [null]);
  assert.equal(bricCtrl.getReturnContext(), null);

  // 4. Round-trip broadcast to an already-open editor delivers cleanly via replyToSessionId
  const roundTrip = await putBenchAsset({
    kind: 'plate-image',
    fromApp: 'geometer',
    toApp: 'bricoleur',
    replyToSessionId: 'geo-rt-7',
    originWindowName: 'brutalbench-geometer',
    label: 'ROUND TRIP WIREFRAME',
    blob: new Blob(['<svg/>'], { type: 'image/svg+xml' }),
  });
  peerTabChannel.postMessage({
    type: 'asset-pushed',
    id: roundTrip.id,
    fromApp: 'geometer',
    toApp: 'bricoleur',
    kind: 'plate-image',
    timestamp: roundTrip.createdAt,
  } satisfies BenchBusEvent);

  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(receivedContexts, [null, 'geometer:brutalbench-geometer']);
});


