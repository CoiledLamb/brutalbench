import type { BenchAppId, BenchAssetKind } from './apps';

export interface BenchAsset {
  v: 1;
  id: string;
  /** Scopes round-trip replies to the originating tab when multiple tabs are open */
  sessionId?: string;
  kind: BenchAssetKind;
  fromApp: BenchAppId;
  toApp?: BenchAppId;
  createdAt: number;
  label: string;
  /** Compact deterministic recipe payload (e.g. MIMEOGRAPHIST #s= hash) */
  recipeHash?: string;
  /** Binary payload (PNG/SVG blob) — zero URL length limits */
  blob?: Blob;
  mimeType?: string;
  width?: number;
  height?: number;
  meta?: Record<string, string | number | boolean>;
}

export interface StoredBenchFont {
  id: string;
  family: string;
  fileName: string;
  mimeType: string;
  data: ArrayBuffer;
  addedAt: number;
}

export interface BenchBusEvent {
  type: 'asset-pushed' | 'font-updated';
  id?: string;
  sessionId?: string;
  fromApp?: BenchAppId;
  toApp?: BenchAppId;
  kind?: BenchAssetKind;
  timestamp: number;
}

const DB_NAME = 'brutalbench-v1';
const DB_VERSION = 1;
const ASSETS_STORE = 'assets';
const FONTS_STORE = 'fonts';
const CHANNEL_NAME = 'brutalbench-v1';
const ASSET_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ASSETS = 24;
const SESSION_FALLBACK_PREFIX = 'brutalbench-asset-';

let dbPromise: Promise<IDBDatabase | null> | null = null;
let sharedChannel: BroadcastChannel | null = null;

export function createBenchId(prefix = 'bb'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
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
  return sharedChannel;
}

function broadcastEvent(ev: BenchBusEvent): void {
  try {
    getChannel()?.postMessage(ev);
  } catch {
    // Ignore broadcast failures
  }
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
        }
        if (!db.objectStoreNames.contains(FONTS_STORE)) {
          db.createObjectStore(FONTS_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function pruneOldAssets(db: IDBDatabase): Promise<void> {
  try {
    const tx = db.transaction(ASSETS_STORE, 'readwrite');
    const store = tx.objectStore(ASSETS_STORE);
    const all = (await txPromise(store.getAll())) as BenchAsset[];
    const cutoff = Date.now() - ASSET_TTL_MS;
    all.sort((a, b) => b.createdAt - a.createdAt);
    for (let i = 0; i < all.length; i++) {
      if (i >= MAX_ASSETS || all[i].createdAt < cutoff) {
        store.delete(all[i].id);
      }
    }
  } catch {
    // Non-fatal cleanup error
  }
}

/**
 * Stores a BenchAsset in same-origin IndexedDB (falling back to sessionStorage
 * for recipe-only payloads in restricted private-browsing contexts) and notifies
 * open sibling tabs via BroadcastChannel.
 */
export async function putBenchAsset(
  input: Omit<BenchAsset, 'v' | 'id' | 'createdAt'> & { id?: string }
): Promise<BenchAsset> {
  const asset: BenchAsset = {
    ...input,
    v: 1,
    id: input.id ?? createBenchId('asset'),
    createdAt: Date.now(),
  };

  const db = await openBenchDb();
  if (db) {
    try {
      const tx = db.transaction(ASSETS_STORE, 'readwrite');
      await txPromise(tx.objectStore(ASSETS_STORE).put(asset));
      void pruneOldAssets(db);
    } catch {
      fallbackWriteSessionAsset(asset);
    }
  } else {
    fallbackWriteSessionAsset(asset);
  }

  broadcastEvent({
    type: 'asset-pushed',
    id: asset.id,
    sessionId: asset.sessionId,
    fromApp: asset.fromApp,
    toApp: asset.toApp,
    kind: asset.kind,
    timestamp: asset.createdAt,
  });

  return asset;
}

function fallbackWriteSessionAsset(asset: BenchAsset): void {
  try {
    const { blob: _blob, ...serializable } = asset;
    window.sessionStorage.setItem(
      `${SESSION_FALLBACK_PREFIX}${asset.id}`,
      JSON.stringify(serializable)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function getBenchAsset(id: string): Promise<BenchAsset | null> {
  if (!id) return null;
  const db = await openBenchDb();
  if (db) {
    try {
      const tx = db.transaction(ASSETS_STORE, 'readonly');
      const res = (await txPromise(tx.objectStore(ASSETS_STORE).get(id))) as BenchAsset | undefined;
      if (res) return res;
    } catch {
      // Fall through to sessionStorage
    }
  }
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_FALLBACK_PREFIX}${id}`);
    return raw ? (JSON.parse(raw) as BenchAsset) : null;
  } catch {
    return null;
  }
}

export async function listBenchAssets(filter?: {
  kind?: BenchAssetKind;
  toApp?: BenchAppId;
  fromApp?: BenchAppId;
}): Promise<BenchAsset[]> {
  const db = await openBenchDb();
  if (!db) return [];
  try {
    const tx = db.transaction(ASSETS_STORE, 'readonly');
    const all = (await txPromise(tx.objectStore(ASSETS_STORE).getAll())) as BenchAsset[];
    return all
      .filter((a) => {
        if (filter?.kind && a.kind !== filter.kind) return false;
        if (filter?.toApp && a.toApp && a.toApp !== filter.toApp) return false;
        if (filter?.fromApp && a.fromApp !== filter.fromApp) return false;
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export function subscribeBenchEvents(handler: (ev: BenchBusEvent) => void): () => void {
  const ch = getChannel();
  if (!ch) return () => {};
  const listener = (msg: MessageEvent<BenchBusEvent>) => {
    if (msg.data && typeof msg.data === 'object' && 'type' in msg.data) {
      handler(msg.data);
    }
  };
  ch.addEventListener('message', listener);
  return () => ch.removeEventListener('message', listener);
}

/** Parses `#key=val&key2=val2` hash parameters cleanly (preserving `#s=...` compatibility). */
export function parseBenchHashParams(hash: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!hash || !hash.startsWith('#')) return out;
  const body = hash.slice(1);
  for (const part of body.split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = decodeURIComponent(part.slice(0, eq));
    const val = decodeURIComponent(part.slice(eq + 1));
    out[key] = val;
  }
  return out;
}

/* ==================== SHARED STUDIO FONT STORE ==================== */

export async function putBenchFont(font: StoredBenchFont): Promise<void> {
  const db = await openBenchDb();
  if (!db) return;
  try {
    const tx = db.transaction(FONTS_STORE, 'readwrite');
    await txPromise(tx.objectStore(FONTS_STORE).put(font));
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
    const all = (await txPromise(tx.objectStore(FONTS_STORE).getAll())) as StoredBenchFont[];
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
    await txPromise(tx.objectStore(FONTS_STORE).delete(id));
    broadcastEvent({ type: 'font-updated', id, timestamp: Date.now() });
  } catch {
    // Non-fatal
  }
}
