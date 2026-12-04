import type { BenchAppId, BenchAssetKind } from './apps';
import type { BenchFormatId } from './formats';
import type { BenchPaletteId, BenchPaletteSpec } from './palettes';

export type BenchChannelId = 'key' | 'spot' | 'mask' | 'alpha' | 'normal' | 'height';

export type BenchAssetStorageMode = 'idb' | 'session-fallback' | 'memory-only';

export interface BenchAssetRecipe {
  app: BenchAppId;
  payload: string;
}

export interface BenchAsset {
  v: 1;
  id: string;
  /** Target tab session filter: when set, only the tab with matching `sessionId` auto-ingests */
  sessionId?: string;
  /** Originating tab session ID used to scope `"← SEND BACK"` round-trip replies */
  replyToSessionId?: string;
  /** Window target name of the originating tab for same-origin focus return */
  originWindowName?: string;
  kind: BenchAssetKind;
  fromApp: BenchAppId;
  toApp?: BenchAppId;
  createdAt: number;
  label: string;
  /** Compact deterministic recipe payload (e.g. MIMEOGRAPHIST #s= hash) */
  recipeHash?: string;
  /** Generalized cross-studio non-destructive recipe lineage */
  recipe?: BenchAssetRecipe;
  /** Lightweight data-URL thumbnail for zero-leak Transfer Trays */
  thumbDataUrl?: string;
  /** Binary payload (PNG/SVG blob) — stored in split `asset-blobs` IDB store */
  blob?: Blob;
  /** Optional multi-plate / texture-map separation blobs */
  channels?: Partial<Record<BenchChannelId, Blob>>;
  /** True when a binary payload exists in `asset-blobs` (even in metadata-only queries) */
  hasBlob?: boolean;
  mimeType?: string;
  width?: number;
  height?: number;
  formatId?: BenchFormatId;
  paletteId?: BenchPaletteId | (string & {});
  dpi?: number;
  hasAlpha?: boolean;
  meta?: Record<string, string | number | boolean>;
  /** Indicates how the asset was persisted during `putBenchAsset` */
  persisted?: BenchAssetStorageMode;
}

/** Lightweight metadata record without heavy binary `Blob` payloads. */
export type BenchAssetMeta = Omit<BenchAsset, 'blob' | 'channels'>;

interface StoredAssetPayload {
  id: string;
  blob?: Blob;
  channels?: Partial<Record<BenchChannelId, Blob>>;
}

export interface StoredBenchFont {
  id: string;
  family: string;
  fileName: string;
  mimeType: string;
  data: ArrayBuffer;
  addedAt: number;
}

/**
 * A custom palette as stored in IndexedDB. Records written since palette v2 carry the
 * ramp fields and the legacy fields together; older records only have the legacy ones,
 * so every v2 field is optional here.
 */
export interface StoredBenchPalette extends Omit<BenchPaletteSpec, 'id' | 'ground' | 'ramp' | 'isCustom'> {
  id: string;
  fromApp?: BenchAppId;
  ground?: string | null;
  ramp?: BenchPaletteSpec['ramp'];
  isCustom?: boolean;
  addedAt: number;
}

export type BenchBusEventType =
  | 'asset-pushed'
  | 'asset-deleted'
  | 'assets-cleared'
  | 'font-updated'
  | 'palette-updated'
  /** Studio tab presence: announce on load, answer announcements, and say goodbye on unload */
  | 'studio-hello'
  | 'studio-here'
  | 'studio-bye';

export interface BenchBusEvent {
  type: BenchBusEventType;
  id?: string;
  sessionId?: string;
  fromApp?: BenchAppId;
  toApp?: BenchAppId;
  kind?: BenchAssetKind;
  timestamp: number;
  /** Attached only when IndexedDB is unavailable so open sibling tabs still receive payloads */
  fallbackMeta?: BenchAssetMeta;
  fallbackBytes?: ArrayBuffer;
  fallbackMime?: string;
}

export interface ListBenchAssetsFilter {
  kind?: BenchAssetKind;
  toApp?: BenchAppId;
  fromApp?: BenchAppId;
  /**
   * Defaults to `true` for backward compatibility. Pass `false` (or call `listBenchAssetMeta`)
   * to skip reading heavy binary Blobs when rendering Transfer Trays.
   */
  includeBlobs?: boolean;
}

const DB_NAME = 'brutalbench-v1';
const DB_VERSION = 2;
const ASSETS_STORE = 'assets';
const ASSET_BLOBS_STORE = 'asset-blobs';
const FONTS_STORE = 'fonts';
const PALETTES_STORE = 'palettes';
const CHANNEL_NAME = 'brutalbench-v1';
const ASSET_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ASSETS = 24;
const MAX_MEMORY_FALLBACK = 8;
const SESSION_FALLBACK_PREFIX = 'brutalbench-asset-';
const DEFAULT_HANDOFF_HASH_KEYS = ['bench', 'session', 'from', 'win', 'tex'] as const;

let dbPromise: Promise<IDBDatabase | null> | null = null;
let sharedChannel: BroadcastChannel | null = null;
let channelFallbackInstalled = false;
const memoryFallbackAssets = new Map<string, BenchAsset>();

export function createBenchId(prefix = 'bb'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function recordMemoryFallback(asset: BenchAsset): void {
  memoryFallbackAssets.delete(asset.id);
  memoryFallbackAssets.set(asset.id, asset);
  while (memoryFallbackAssets.size > MAX_MEMORY_FALLBACK) {
    const oldestKey = memoryFallbackAssets.keys().next().value;
    if (oldestKey === undefined) break;
    memoryFallbackAssets.delete(oldestKey);
  }
}

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      sharedChannel = null;
    }
  }
  if (sharedChannel && !channelFallbackInstalled) {
    channelFallbackInstalled = true;
    sharedChannel.addEventListener('message', (msg: MessageEvent<BenchBusEvent>) => {
      const ev = msg.data;
      if (!ev || typeof ev !== 'object') return;
      if (ev.type === 'asset-pushed' && ev.fallbackMeta) {
        const hydratedBlob = ev.fallbackBytes
          ? new Blob([ev.fallbackBytes], { type: ev.fallbackMime || ev.fallbackMeta.mimeType || 'application/octet-stream' })
          : undefined;
        recordMemoryFallback({
          ...ev.fallbackMeta,
          ...(hydratedBlob ? { blob: hydratedBlob } : {}),
        });
      } else if (ev.type === 'asset-deleted' && ev.id) {
        memoryFallbackAssets.delete(ev.id);
      } else if (ev.type === 'assets-cleared') {
        memoryFallbackAssets.clear();
      }
    });
  }
  return sharedChannel;
}

/** Same-tab subscribers: BroadcastChannel never echoes a message back to its sender. */
const localListeners = new Set<(ev: BenchBusEvent) => void>();

function dispatchLocal(ev: BenchBusEvent): void {
  const { fallbackMeta: _m, fallbackBytes: _b, fallbackMime: _t, ...slim } = ev;
  for (const fn of Array.from(localListeners)) {
    try {
      fn(slim);
    } catch {
      // A throwing subscriber must not break the others
    }
  }
}

/** Posts a lightweight bus event (no payload fallback) to sibling tabs and same-tab subscribers. */
export function postBenchEvent(
  ev: Omit<BenchBusEvent, 'timestamp'> & { timestamp?: number },
  opts?: { onlyIfChannelOpen?: boolean }
): void {
  if (opts?.onlyIfChannelOpen && !sharedChannel) return;
  broadcastEvent({ ...ev, timestamp: ev.timestamp ?? Date.now() });
}

/** True when sibling tabs can be reached live (BroadcastChannel is available). */
export function isBenchChannelAvailable(): boolean {
  return getChannel() !== null;
}

function broadcastEvent(ev: BenchBusEvent): void {
  queueMicrotask(() => dispatchLocal(ev));
  try {
    getChannel()?.postMessage(ev);
  } catch {
    if (ev.fallbackBytes || ev.fallbackMeta) {
      try {
        const { fallbackMeta: _m, fallbackBytes: _b, fallbackMime: _t, ...slim } = ev;
        getChannel()?.postMessage(slim);
      } catch {
        // Ignore broadcast failures
      }
    }
  }
}

/** Closes any cached DB connection & BroadcastChannel (primarily for deterministic tests). */
export async function resetBenchBusConnection(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    dbPromise = null;
    try {
      db?.close();
    } catch {
      // Ignore close errors
    }
  }
  if (sharedChannel) {
    try {
      sharedChannel.close();
    } catch {
      // Ignore close errors
    }
    sharedChannel = null;
    channelFallbackInstalled = false;
  }
  memoryFallbackAssets.clear();
  localListeners.clear();
}

function openBenchDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ASSETS_STORE)) {
          const store = db.createObjectStore(ASSETS_STORE, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        } else {
          const tx = req.transaction;
          const store = tx?.objectStore(ASSETS_STORE);
          if (store && !store.indexNames.contains('createdAt')) {
            store.createIndex('createdAt', 'createdAt', { unique: false });
          }
        }
        if (!db.objectStoreNames.contains(ASSET_BLOBS_STORE)) {
          db.createObjectStore(ASSET_BLOBS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(FONTS_STORE)) {
          db.createObjectStore(FONTS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(PALETTES_STORE)) {
          db.createObjectStore(PALETTES_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            // Ignore close errors
          }
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction error'));
  });
}

/**
 * Prunes expired or excess assets using `createdAt` index key cursors so binary
 * Blobs and metadata objects never have to be deserialized into RAM.
 */
async function pruneOldAssets(db: IDBDatabase): Promise<void> {
  try {
    const hasBlobsStore = db.objectStoreNames.contains(ASSET_BLOBS_STORE);
    const storeNames = hasBlobsStore ? [ASSETS_STORE, ASSET_BLOBS_STORE] : [ASSETS_STORE];
    const tx = db.transaction(storeNames, 'readwrite');
    const assetsStore = tx.objectStore(ASSETS_STORE);
    const blobsStore = hasBlobsStore ? tx.objectStore(ASSET_BLOBS_STORE) : null;
    const cutoff = Date.now() - ASSET_TTL_MS;
    const prunedIds: string[] = [];

    if (assetsStore.indexNames.contains('createdAt')) {
      const idx = assetsStore.index('createdAt');
      const cursorReq =
        typeof idx.openKeyCursor === 'function'
          ? idx.openKeyCursor(null, 'prev')
          : idx.openCursor(null, 'prev');

      let count = 0;
      await new Promise<void>((resolve, reject) => {
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) {
            resolve();
            return;
          }
          count++;
          const createdAt = typeof cursor.key === 'number' ? cursor.key : 0;
          const id = cursor.primaryKey;
          if (count > MAX_ASSETS || createdAt < cutoff) {
            assetsStore.delete(id);
            blobsStore?.delete(id);
            prunedIds.push(String(id));
          }
          cursor.continue();
        };
        cursorReq.onerror = () => reject(cursorReq.error);
      });
    }

    await txComplete(tx);

    // Tell open Transfer Trays so pruned rows don't linger as dead `USE` buttons
    const now = Date.now();
    for (const id of prunedIds) {
      memoryFallbackAssets.delete(id);
      broadcastEvent({ type: 'asset-deleted', id, timestamp: now });
    }
  } catch {
    // Non-fatal cleanup error
  }
}

async function generateAutoThumbDataUrl(blob?: Blob, maxDim = 160): Promise<string | undefined> {
  if (!blob || typeof document === 'undefined' || typeof Image === 'undefined') return undefined;
  const mime = (blob.type || '').toLowerCase();
  if (mime && !mime.startsWith('image/')) return undefined;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return undefined;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = setTimeout(() => reject(new Error('Thumbnail decode timeout')), 800);
      el.onload = () => {
        clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Thumbnail decode failed'));
      };
      el.src = objectUrl;
    });

    const nw = img.naturalWidth || img.width || maxDim;
    const nh = img.naturalHeight || img.height || maxDim;
    if (nw <= 0 || nh <= 0) return undefined;

    const scale = Math.min(1, maxDim / Math.max(nw, nh));
    const tw = Math.max(1, Math.round(nw * scale));
    const th = Math.max(1, Math.round(nh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, tw, th);

    const webp = canvas.toDataURL('image/webp', 0.78);
    return webp.startsWith('data:image/') ? webp : canvas.toDataURL('image/png');
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function splitAssetRecord(asset: BenchAsset): {
  metaRecord: BenchAssetMeta;
  payloadRecord: StoredAssetPayload | null;
} {
  const { blob, channels, ...rest } = asset;
  const hasChannelBlobs = Boolean(channels && Object.keys(channels).length > 0);
  const metaRecord: BenchAssetMeta = {
    ...rest,
    hasBlob: Boolean(blob || hasChannelBlobs || rest.hasBlob),
  };
  const payloadRecord: StoredAssetPayload | null =
    blob || hasChannelBlobs ? { id: asset.id, blob, channels } : null;
  return { metaRecord, payloadRecord };
}

/**
 * Stores a BenchAsset in same-origin IndexedDB (splitting metadata into `assets` and
 * binary payloads into `asset-blobs`), waits for transaction commit, and then notifies
 * open sibling tabs via BroadcastChannel.
 */
export async function putBenchAsset(
  input: Omit<BenchAsset, 'v' | 'id' | 'createdAt'> & { id?: string }
): Promise<BenchAsset> {
  // Make sure channel listener is active so sibling fallback events are captured
  getChannel();

  const thumbDataUrl = input.thumbDataUrl ?? (await generateAutoThumbDataUrl(input.blob));
  const recipe =
    input.recipe ??
    (input.recipeHash ? { app: input.fromApp, payload: input.recipeHash } : undefined);

  const asset: BenchAsset = {
    ...input,
    v: 1,
    id: input.id ?? createBenchId('asset'),
    createdAt: Date.now(),
    ...(thumbDataUrl ? { thumbDataUrl } : {}),
    ...(recipe ? { recipe } : {}),
    hasBlob: Boolean(input.blob || (input.channels && Object.keys(input.channels).length > 0)),
  };

  const { metaRecord, payloadRecord } = splitAssetRecord(asset);
  let persisted: BenchAssetStorageMode = 'memory-only';

  const db = await openBenchDb();
  if (db) {
    try {
      const hasBlobsStore = db.objectStoreNames.contains(ASSET_BLOBS_STORE);
      if (hasBlobsStore) {
        const tx = db.transaction([ASSETS_STORE, ASSET_BLOBS_STORE], 'readwrite');
        tx.objectStore(ASSETS_STORE).put(metaRecord);
        if (payloadRecord) {
          tx.objectStore(ASSET_BLOBS_STORE).put(payloadRecord);
        }
        await txComplete(tx);
      } else {
        const tx = db.transaction(ASSETS_STORE, 'readwrite');
        tx.objectStore(ASSETS_STORE).put(asset);
        await txComplete(tx);
      }
      persisted = 'idb';
      void pruneOldAssets(db);
    } catch {
      persisted = fallbackWriteSessionAsset(metaRecord) ? 'session-fallback' : 'memory-only';
      recordMemoryFallback(asset);
    }
  } else {
    persisted = fallbackWriteSessionAsset(metaRecord) ? 'session-fallback' : 'memory-only';
    recordMemoryFallback(asset);
  }

  asset.persisted = persisted;

  let fallbackBytes: ArrayBuffer | undefined;
  if (persisted !== 'idb' && asset.blob) {
    try {
      fallbackBytes = await asset.blob.arrayBuffer();
    } catch {
      fallbackBytes = undefined;
    }
  }

  broadcastEvent({
    type: 'asset-pushed',
    id: asset.id,
    sessionId: asset.sessionId,
    fromApp: asset.fromApp,
    toApp: asset.toApp,
    kind: asset.kind,
    timestamp: asset.createdAt,
    ...(persisted !== 'idb'
      ? {
          fallbackMeta: { ...metaRecord, persisted },
          ...(fallbackBytes ? { fallbackBytes, fallbackMime: asset.blob?.type || asset.mimeType } : {}),
        }
      : {}),
  });

  return asset;
}

function fallbackWriteSessionAsset(metaRecord: BenchAssetMeta): boolean {
  if (typeof window === 'undefined' || !window.sessionStorage) return false;
  try {
    window.sessionStorage.setItem(
      `${SESSION_FALLBACK_PREFIX}${metaRecord.id}`,
      JSON.stringify(metaRecord)
    );
    return true;
  } catch {
    return false;
  }
}

function fallbackDeleteSessionAsset(id: string): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.removeItem(`${SESSION_FALLBACK_PREFIX}${id}`);
  } catch {
    // Ignore storage errors
  }
}

function fallbackClearSessionAssets(): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(SESSION_FALLBACK_PREFIX)) keysToDelete.push(k);
    }
    for (const k of keysToDelete) {
      window.sessionStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function getBenchAsset(id: string): Promise<BenchAsset | null> {
  if (!id) return null;
  const db = await openBenchDb();
  if (db) {
    try {
      const hasBlobsStore = db.objectStoreNames.contains(ASSET_BLOBS_STORE);
      const tx = db.transaction(
        hasBlobsStore ? [ASSETS_STORE, ASSET_BLOBS_STORE] : [ASSETS_STORE],
        'readonly'
      );
      const metaReq = reqPromise(tx.objectStore(ASSETS_STORE).get(id));
      const payloadReq = hasBlobsStore
        ? reqPromise(tx.objectStore(ASSET_BLOBS_STORE).get(id))
        : Promise.resolve(undefined);

      const [rawMeta, rawPayload] = await Promise.all([metaReq, payloadReq]);
      if (rawMeta) {
        const legacy = rawMeta as BenchAsset;
        const payload = rawPayload as StoredAssetPayload | undefined;
        return {
          ...legacy,
          ...(payload?.blob ? { blob: payload.blob } : {}),
          ...(payload?.channels ? { channels: payload.channels } : {}),
        };
      }
    } catch {
      // Fall through to memory / sessionStorage fallbacks
    }
  }

  const mem = memoryFallbackAssets.get(id);
  if (mem) return mem;

  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const raw = window.sessionStorage.getItem(`${SESSION_FALLBACK_PREFIX}${id}`);
      return raw ? (JSON.parse(raw) as BenchAsset) : null;
    } catch {
      return null;
    }
  }
  return null;
}

function matchesAssetFilter(a: BenchAssetMeta, filter?: ListBenchAssetsFilter): boolean {
  if (filter?.kind && a.kind !== filter.kind) return false;
  if (filter?.toApp && a.toApp && a.toApp !== filter.toApp) return false;
  if (filter?.fromApp && a.fromApp !== filter.fromApp) return false;
  return true;
}

/**
 * Lists lightweight asset metadata (including `thumbDataUrl` and `hasBlob`) without
 * reading binary `Blob` payloads from `asset-blobs`. Ideal for Transfer Trays.
 */
export async function listBenchAssetMeta(
  filter?: Omit<ListBenchAssetsFilter, 'includeBlobs'>
): Promise<BenchAssetMeta[]> {
  const results = await listBenchAssets({ ...filter, includeBlobs: false });
  return results.map(({ blob: _blob, channels: _channels, ...meta }) => meta);
}

export async function listBenchAssets(filter?: ListBenchAssetsFilter): Promise<BenchAsset[]> {
  const includeBlobs = filter?.includeBlobs ?? true;
  const db = await openBenchDb();
  if (!db) {
    return Array.from(memoryFallbackAssets.values())
      .filter((a) => matchesAssetFilter(a, filter))
      .map((a) => {
        if (includeBlobs) return a;
        const { blob: _b, channels: _c, ...meta } = a;
        return meta;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  try {
    const hasBlobsStore = db.objectStoreNames.contains(ASSET_BLOBS_STORE);
    const needBlobs = includeBlobs && hasBlobsStore;
    const tx = db.transaction(
      needBlobs ? [ASSETS_STORE, ASSET_BLOBS_STORE] : [ASSETS_STORE],
      'readonly'
    );
    const allMeta = (await reqPromise(tx.objectStore(ASSETS_STORE).getAll())) as BenchAsset[];
    const filtered = allMeta
      .filter((a) => matchesAssetFilter(a, filter))
      .sort((a, b) => b.createdAt - a.createdAt);

    if (!includeBlobs) {
      return filtered.map(({ blob: _b, channels: _c, ...meta }) => meta);
    }

    if (!needBlobs || filtered.length === 0) {
      return filtered;
    }

    const blobsStore = tx.objectStore(ASSET_BLOBS_STORE);
    const hydrated = await Promise.all(
      filtered.map(async (item) => {
        if (item.blob || !item.hasBlob) return item;
        const payload = (await reqPromise(blobsStore.get(item.id))) as
          | StoredAssetPayload
          | undefined;
        return payload
          ? {
              ...item,
              ...(payload.blob ? { blob: payload.blob } : {}),
              ...(payload.channels ? { channels: payload.channels } : {}),
            }
          : item;
      })
    );
    return hydrated;
  } catch {
    return [];
  }
}

export async function deleteBenchAsset(id: string): Promise<boolean> {
  if (!id) return false;
  memoryFallbackAssets.delete(id);
  fallbackDeleteSessionAsset(id);

  let deleted = false;
  const db = await openBenchDb();
  if (db) {
    try {
      const hasBlobsStore = db.objectStoreNames.contains(ASSET_BLOBS_STORE);
      const tx = db.transaction(
        hasBlobsStore ? [ASSETS_STORE, ASSET_BLOBS_STORE] : [ASSETS_STORE],
        'readwrite'
      );
      tx.objectStore(ASSETS_STORE).delete(id);
      if (hasBlobsStore) {
        tx.objectStore(ASSET_BLOBS_STORE).delete(id);
      }
      await txComplete(tx);
      deleted = true;
    } catch {
      deleted = false;
    }
  }

  broadcastEvent({ type: 'asset-deleted', id, timestamp: Date.now() });
  return deleted;
}

export async function clearBenchAssets(): Promise<void> {
  memoryFallbackAssets.clear();
  fallbackClearSessionAssets();

  const db = await openBenchDb();
  if (db) {
    try {
      const hasBlobsStore = db.objectStoreNames.contains(ASSET_BLOBS_STORE);
      const tx = db.transaction(
        hasBlobsStore ? [ASSETS_STORE, ASSET_BLOBS_STORE] : [ASSETS_STORE],
        'readwrite'
      );
      tx.objectStore(ASSETS_STORE).clear();
      if (hasBlobsStore) {
        tx.objectStore(ASSET_BLOBS_STORE).clear();
      }
      await txComplete(tx);
    } catch {
      // Non-fatal
    }
  }

  broadcastEvent({ type: 'assets-cleared', timestamp: Date.now() });
}

/**
 * Subscribes to bus events from sibling tabs (via BroadcastChannel) and from this tab
 * (so a studio's own Transfer Tray refreshes after its own push, delete, or prune).
 */
export function subscribeBenchEvents(handler: (ev: BenchBusEvent) => void): () => void {
  localListeners.add(handler);
  const ch = getChannel();
  const listener = (msg: MessageEvent<BenchBusEvent>) => {
    if (msg.data && typeof msg.data === 'object' && 'type' in msg.data) {
      handler(msg.data);
    }
  };
  ch?.addEventListener('message', listener);
  return () => {
    localListeners.delete(handler);
    ch?.removeEventListener('message', listener);
  };
}

function safeDecodeUriComponent(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Parses `#key=val&key2=val2` hash parameters safely (never throws `URIError` on
 * malformed `%` sequences, and preserves `#s=...` compatibility).
 */
export function parseBenchHashParams(hash: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!hash) return out;
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!body) return out;
  for (const part of body.split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = safeDecodeUriComponent(part.slice(0, eq));
    const val = safeDecodeUriComponent(part.slice(eq + 1));
    out[key] = val;
  }
  return out;
}

/**
 * Strips one-shot handoff keys (`bench`, `session`, `from`, `win`, `tex` by default)
 * from a hash string while preserving all unrelated studio state parameters (e.g. `#s=...`).
 */
export function stripBenchHashParams(
  hash: string,
  keysToStrip: readonly string[] = DEFAULT_HANDOFF_HASH_KEYS
): { consumed: Record<string, string>; remainingHash: string } {
  const consumed: Record<string, string> = {};
  if (!hash) return { consumed, remainingHash: '' };

  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!body) return { consumed, remainingHash: '' };

  const stripSet = new Set(keysToStrip);
  const keptParts: string[] = [];

  for (const part of body.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq <= 0) {
      keptParts.push(part);
      continue;
    }
    const key = safeDecodeUriComponent(part.slice(0, eq));
    if (stripSet.has(key)) {
      consumed[key] = safeDecodeUriComponent(part.slice(eq + 1));
    } else {
      keptParts.push(part);
    }
  }

  return {
    consumed,
    remainingHash: keptParts.length > 0 ? `#${keptParts.join('&')}` : '',
  };
}

/**
 * Reads and removes one-shot handoff parameters from `window.location.hash` via
 * `history.replaceState`, preventing page reloads from re-importing stale `#bench` assets.
 */
export function consumeBenchHashParams(
  keysToStrip: readonly string[] = DEFAULT_HANDOFF_HASH_KEYS
): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const { consumed, remainingHash } = stripBenchHashParams(window.location.hash, keysToStrip);
  if (Object.keys(consumed).length > 0 && window.history?.replaceState) {
    const base = `${window.location.pathname}${window.location.search}${remainingHash}`;
    try {
      window.history.replaceState(null, '', base);
    } catch {
      // Ignore restricted history contexts
    }
  }
  return consumed;
}

/* ==================== SHARED STUDIO FONT STORE ==================== */

export async function putBenchFont(font: StoredBenchFont): Promise<void> {
  const db = await openBenchDb();
  if (!db) return;
  try {
    const tx = db.transaction(FONTS_STORE, 'readwrite');
    tx.objectStore(FONTS_STORE).put(font);
    await txComplete(tx);
    broadcastEvent({ type: 'font-updated', id: font.id, timestamp: Date.now() });
  } catch {
    // Non-fatal in private browsing
  }
}

export async function listBenchFonts(): Promise<StoredBenchFont[]> {
  const db = await openBenchDb();
  if (!db) return [];
  try {
    const tx = db.transaction(FONTS_STORE, 'readonly');
    const all = (await reqPromise(tx.objectStore(FONTS_STORE).getAll())) as StoredBenchFont[];
    return all.sort((a, b) => a.addedAt - b.addedAt);
  } catch {
    return [];
  }
}

export async function deleteBenchFont(id: string): Promise<void> {
  const db = await openBenchDb();
  if (!db) return;
  try {
    const tx = db.transaction(FONTS_STORE, 'readwrite');
    tx.objectStore(FONTS_STORE).delete(id);
    await txComplete(tx);
    broadcastEvent({ type: 'font-updated', id, timestamp: Date.now() });
  } catch {
    // Non-fatal
  }
}

/* ==================== SHARED STUDIO CUSTOM PALETTE STORE ==================== */

export async function putBenchPalette(palette: StoredBenchPalette): Promise<void> {
  const db = await openBenchDb();
  if (!db || !db.objectStoreNames.contains(PALETTES_STORE)) return;
  try {
    const tx = db.transaction(PALETTES_STORE, 'readwrite');
    tx.objectStore(PALETTES_STORE).put(palette);
    await txComplete(tx);
    broadcastEvent({
      type: 'palette-updated',
      id: palette.id,
      fromApp: palette.fromApp,
      timestamp: Date.now(),
    });
  } catch {
    // Non-fatal in private browsing
  }
}

export async function listBenchPalettes(): Promise<StoredBenchPalette[]> {
  const db = await openBenchDb();
  if (!db || !db.objectStoreNames.contains(PALETTES_STORE)) return [];
  try {
    const tx = db.transaction(PALETTES_STORE, 'readonly');
    const all = (await reqPromise(tx.objectStore(PALETTES_STORE).getAll())) as StoredBenchPalette[];
    return all.sort((a, b) => a.addedAt - b.addedAt);
  } catch {
    return [];
  }
}

export async function deleteBenchPalette(id: string): Promise<void> {
  const db = await openBenchDb();
  if (!db || !db.objectStoreNames.contains(PALETTES_STORE)) return;
  try {
    const tx = db.transaction(PALETTES_STORE, 'readwrite');
    tx.objectStore(PALETTES_STORE).delete(id);
    await txComplete(tx);
    broadcastEvent({ type: 'palette-updated', id, timestamp: Date.now() });
  } catch {
    // Non-fatal
  }
}

export * from './handoff';
