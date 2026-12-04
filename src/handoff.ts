import { type BenchAppId, type BenchAssetKind, findBenchApp, resolveSiblingUrl } from './apps';
import {
  type BenchAsset,
  type BenchBusEvent,
  consumeBenchHashParams,
  createBenchId,
  getBenchAsset,
  isBenchChannelAvailable,
  postBenchEvent,
  putBenchAsset,
  subscribeBenchEvents,
} from './bus';

export interface BenchReturnContext {
  fromApp: BenchAppId;
  fromAppName: string;
  sessionId?: string;
  windowName?: string;
  incomingKind?: BenchAssetKind;
  incomingLabel?: string;
}

export interface StudioBusSendOptions {
  /** Open or focus the target studio browser tab (defaults to `true`). */
  openTab?: boolean;
  /** Attach originating `sessionId` + `windowName` for round-trip `"← SEND BACK"` flows. */
  expectReturn?: boolean;
  /** Additional hash parameters to include on the fallback URL (e.g. `tex`). */
  extraHashParams?: Record<string, string | undefined>;
  /**
   * A tab already claimed with `reserveStudioWindow()` at the top of the click handler.
   * Pass this whenever you render/export (any `await`) before calling `sendToStudio`,
   * otherwise browsers may block the tab from opening. Call
   * `cancelReservedStudioWindow()` yourself if your render fails before sending.
   */
  reservedWindow?: ReservedStudioWindow;
}

export interface StudioBusSendResult {
  asset: BenchAsset;
  targetUrl: string;
  opened: boolean;
  reusedExistingTab: boolean;
  /**
   * True when presence showed the target studio already open in another tab, so no tab
   * was opened or navigated: that tab picks the asset up from the broadcast. Use
   * `studioSendToast()` for the matching sender message.
   */
  deliveredToOpenTab: boolean;
}

export interface StudioBusReturnResult {
  asset: BenchAsset;
  targetApp: BenchAppId;
  fallbackUrl: string;
  focusedOriginTab: boolean;
}

export type StudioAssetInput = Omit<
  BenchAsset,
  'v' | 'id' | 'createdAt' | 'fromApp' | 'toApp'
> & {
  id?: string;
};

export interface StudioBusControllerOptions {
  appId: BenchAppId;
  /**
   * Invoked at-most-once per incoming asset targeted at (or broadcast to) this studio,
   * deduplicating simultaneous `#bench` hash and `BroadcastChannel` deliveries.
   */
  onReceiveAsset?: (
    asset: BenchAsset,
    info: { via: 'hash' | 'broadcast'; returnContext: BenchReturnContext | null }
  ) => void | Promise<void>;
  /** Fired on `asset-pushed`, `asset-deleted`, and `assets-cleared` events. */
  onAssetsChanged?: (ev: BenchBusEvent) => void;
  /** Fired on `font-updated` events from sibling tabs. */
  onFontsChanged?: (ev: BenchBusEvent) => void;
  /** Fired on `palette-updated` events from sibling tabs. */
  onPalettesChanged?: (ev: BenchBusEvent) => void;
  /** Extra hash keys to consume on startup alongside `bench`, `session`, `from`, `win`, `tex`. */
  extraConsumeKeys?: readonly string[];
}

export interface StudioBusController {
  readonly appId: BenchAppId;
  readonly sessionId: string;
  readonly windowName: string;
  init: () => Promise<{ consumedHash: Record<string, string>; initialAsset: BenchAsset | null }>;
  getReturnContext: () => BenchReturnContext | null;
  clearReturnContext: () => void;
  sendToStudio: (
    targetApp: BenchAppId,
    input: StudioAssetInput,
    opts?: StudioBusSendOptions
  ) => Promise<StudioBusSendResult>;
  /**
   * Presence-aware `reserveStudioWindow()`: when the target studio is already open in
   * another tab it opens nothing (`alreadyOpen: true`). Use this, not the free function,
   * when you need to reserve before your own awaits.
   */
  reserveStudioWindow: (targetApp: BenchAppId) => ReservedStudioWindow;
  /** True when another tab of `appId` has announced itself and not said goodbye. */
  isStudioOpen: (appId: BenchAppId) => boolean;
  returnToOrigin: (
    input: StudioAssetInput,
    extraHashParams?: Record<string, string | undefined>
  ) => Promise<StudioBusReturnResult | null>;
  destroy: () => void;
}

const SEEN_IDS_CAP = 64;
/** How long a `#bench=` tab waits for an asset whose IndexedDB write is still committing. */
const HASH_ASSET_WAIT_MS = 2500;
const HASH_ASSET_POLL_MS = 125;
/** Siblings answer a `studio-hello` within milliseconds; after this, silence means closed. */
const PRESENCE_GRACE_MS = 1500;

async function getBenchAssetWithRetry(id: string): Promise<BenchAsset | null> {
  const deadline = Date.now() + HASH_ASSET_WAIT_MS;
  for (;;) {
    const asset = await getBenchAsset(id);
    if (asset || Date.now() >= deadline) return asset;
    await new Promise((r) => setTimeout(r, HASH_ASSET_POLL_MS));
  }
}

export function getStudioWindowName(appId: BenchAppId): string {
  return `brutalbench-${appId}`;
}

function resolveAppDisplayName(appId: BenchAppId): string {
  return findBenchApp(appId)?.name ?? appId.toUpperCase();
}

/**
 * The suite's sender toast for a send: says so when the target was already open and
 * got the asset there (no new tab), otherwise points at the tab that opened.
 */
export function studioSendToast(targetApp: BenchAppId, res: Pick<StudioBusSendResult, 'deliveredToOpenTab'>): string {
  const name = resolveAppDisplayName(targetApp);
  return res.deliveredToOpenTab ? `${name} IS OPEN · IT HAS IT ✓` : `SENT TO ${name} ↗`;
}

function isSameOriginUrl(targetUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URL(targetUrl, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

export interface ReservedStudioWindow {
  win: Window | null;
  /** True when the reservation created a fresh `about:blank` tab we may close or navigate freely. */
  freshBlank: boolean;
  windowName: string;
  /** Set by `controller.reserveStudioWindow()` when presence shows the target already open: nothing was opened. */
  alreadyOpen?: boolean;
}

/**
 * Synchronously claims a tab for a sibling studio while the click's user activation is
 * still valid: returns the already-open named studio tab, or opens a blank placeholder.
 * Call this BEFORE any `await` in a click handler, then finish with
 * `settleReservedStudioWindow()` once the asset is on the bus. Browsers (Safari most
 * strictly) block `window.open` that runs after async work such as IndexedDB writes.
 */
export function reserveStudioWindow(
  targetApp: BenchAppId,
  explicitWindowName?: string
): ReservedStudioWindow {
  const windowName = explicitWindowName || getStudioWindowName(targetApp);
  if (typeof window === 'undefined') return { win: null, freshBlank: false, windowName };
  try {
    if (window.name === windowName) {
      // Sending to another instance of our own studio: never hijack this tab
      return { win: window.open('about:blank', '_blank'), freshBlank: true, windowName };
    }
    const probe = window.open('', windowName);
    if (!probe || probe === window || probe.closed) {
      return { win: null, freshBlank: false, windowName };
    }
    let freshBlank = false;
    try {
      const href = probe.location.href;
      freshBlank = href === 'about:blank' || href === '';
    } catch {
      // Cross-origin tab (e.g. standalone dev ports): treat as an existing studio tab
    }
    return { win: probe, freshBlank, windowName };
  } catch {
    return { win: null, freshBlank: false, windowName };
  }
}

/** Closes a placeholder tab from `reserveStudioWindow()` when the send is aborted. */
export function cancelReservedStudioWindow(reserved: ReservedStudioWindow | null): void {
  if (!reserved?.freshBlank) return;
  try {
    reserved.win?.close();
  } catch {
    // Ignore close restrictions
  }
}

/**
 * Navigates or focuses a reserved studio tab. An existing tab already showing the target
 * studio is only focused (no reload), since live assets arrive via BroadcastChannel.
 */
export function settleReservedStudioWindow(
  reserved: ReservedStudioWindow,
  targetUrl: string
): { opened: boolean; reusedExistingTab: boolean } {
  if (typeof window === 'undefined') return { opened: false, reusedExistingTab: false };
  const { win, freshBlank, windowName } = reserved;

  const focusSafely = (w: Window | null) => {
    try {
      w?.focus();
    } catch {
      // Ignore focus restrictions
    }
  };

  if (!win || win.closed) {
    // Reservation failed (likely a popup blocker): last-chance direct open
    const opened = window.open(targetUrl, windowName);
    focusSafely(opened);
    return { opened: Boolean(opened), reusedExistingTab: false };
  }

  try {
    if (freshBlank) {
      win.location.replace(targetUrl);
      focusSafely(win);
      return { opened: true, reusedExistingTab: false };
    }
    if (isSameOriginUrl(targetUrl)) {
      const targetResolved = new URL(targetUrl, window.location.href);
      const probeResolved = new URL(win.location.href, window.location.href);
      if (probeResolved.pathname === targetResolved.pathname) {
        focusSafely(win);
        return { opened: true, reusedExistingTab: true };
      }
    }
    win.location.href = targetUrl;
    focusSafely(win);
    return { opened: true, reusedExistingTab: false };
  } catch {
    try {
      win.location.href = targetUrl;
      focusSafely(win);
      return { opened: true, reusedExistingTab: false };
    } catch {
      return { opened: false, reusedExistingTab: false };
    }
  }
}

/**
 * Opens a sibling studio tab or focuses an already-open tab with the same `window.name`
 * without reloading its document (since live assets already arrive via BroadcastChannel).
 * Must be called synchronously inside a user gesture; for async flows use
 * `reserveStudioWindow()` + `settleReservedStudioWindow()`.
 */
export function openOrFocusStudioWindow(
  targetApp: BenchAppId,
  targetUrl: string,
  explicitWindowName?: string
): { opened: boolean; reusedExistingTab: boolean } {
  return settleReservedStudioWindow(
    reserveStudioWindow(targetApp, explicitWindowName),
    targetUrl
  );
}

function tryFocusNamedOriginWindow(windowName: string): boolean {
  if (typeof window === 'undefined' || !windowName) return false;
  try {
    const originWin = window.open('', windowName);
    if (originWin && originWin !== window && !originWin.closed) {
      if (originWin.location.href !== 'about:blank' && originWin.location.href !== '') {
        originWin.focus();
        return true;
      }
      originWin.close();
    }
  } catch {
    // Ignore cross-window restrictions
  }
  return false;
}

/**
 * Returns a per-tab session id that survives a reload of the same tab, so a
 * `"← SEND BACK"` addressed to this tab still lands after the user refreshes it.
 * Only reused on `reload` navigations: tabs opened via `window.open` or duplicated
 * can inherit a copy of sessionStorage and must not share the id.
 */
function resolveTabSessionId(appId: BenchAppId): string {
  const fresh = createBenchId(appId.slice(0, 4));
  if (typeof window === 'undefined') return fresh;
  try {
    const store = window.sessionStorage;
    if (!store) return fresh;
    const key = `brutalbench-session-${appId}`;
    const nav =
      typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function'
        ? (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)
        : undefined;
    const prev = store.getItem(key);
    const id = nav?.type === 'reload' && prev ? prev : fresh;
    store.setItem(key, id);
    return id;
  } catch {
    return fresh;
  }
}

export function createStudioBusController(
  opts: StudioBusControllerOptions
): StudioBusController {
  const sessionId = resolveTabSessionId(opts.appId);
  const canonicalWinName = getStudioWindowName(opts.appId);
  let windowName = canonicalWinName;

  if (typeof window !== 'undefined') {
    try {
      const cur = (window.name || '').trim();
      if (!cur || cur.startsWith('brutalbench-')) {
        window.name = canonicalWinName;
        windowName = canonicalWinName;
      } else {
        windowName = cur;
      }
    } catch {
      // Ignore sandboxed window.name restrictions
    }
  }

  const consumeKeys = [
    'bench',
    'session',
    'from',
    'win',
    'tex',
    ...(opts.extraConsumeKeys ?? []),
  ];

  const seenAssetIds = new Set<string>();
  let returnContext: BenchReturnContext | null = null;
  let openedViaHandoff = false;
  let unsubBus: (() => void) | null = null;
  let initialized = false;
  /** Studio tabs currently open, session id → app (learned via presence events). */
  const liveSessions = new Map<string, BenchAppId>();
  /** Session ids that announced they closed (cleared again if they reload and say hello). */
  const goneSessions = new Set<string>();
  let presenceTracked = false;
  let helloSentAt = 0;

  const sayBye = () =>
    postBenchEvent({ type: 'studio-bye', sessionId, fromApp: opts.appId }, { onlyIfChannelOpen: true });
  const sayHello = () => postBenchEvent({ type: 'studio-hello', sessionId, fromApp: opts.appId });
  const onPageHide = () => sayBye();
  const onPageShow = (ev: PageTransitionEvent) => {
    if (ev.persisted) sayHello();
  };

  function markSeen(id: string): boolean {
    if (seenAssetIds.has(id)) return false;
    seenAssetIds.add(id);
    if (seenAssetIds.size > SEEN_IDS_CAP) {
      const oldest = seenAssetIds.values().next().value;
      if (oldest !== undefined) seenAssetIds.delete(oldest);
    }
    return true;
  }

  function updateReturnContextFromAsset(
    asset: BenchAsset | null,
    hashParams?: Record<string, string>
  ): BenchReturnContext | null {
    const rawFrom = hashParams?.from || asset?.fromApp;
    const explicitOriginSession =
      hashParams?.session || asset?.replyToSessionId || asset?.sessionId;
    if (!rawFrom || rawFrom === opts.appId || !explicitOriginSession) {
      return null;
    }

    const sameOriginApp = returnContext?.fromApp === rawFrom ? returnContext : null;
    const nextWin =
      hashParams?.win ||
      asset?.originWindowName ||
      sameOriginApp?.windowName ||
      getStudioWindowName(rawFrom);

    returnContext = {
      fromApp: rawFrom,
      fromAppName: resolveAppDisplayName(rawFrom),
      sessionId: explicitOriginSession,
      ...(nextWin ? { windowName: nextWin } : {}),
      ...(asset?.kind ? { incomingKind: asset.kind } : {}),
      ...(asset?.label ? { incomingLabel: asset.label } : {}),
    };
    return returnContext;
  }

  async function ingestHashIfPresent(): Promise<{
    consumedHash: Record<string, string>;
    initialAsset: BenchAsset | null;
  }> {
    const consumedHash = consumeBenchHashParams(consumeKeys);
    if (consumedHash.from || consumedHash.session || consumedHash.bench) {
      openedViaHandoff = true;
    }
    if (consumedHash.from && consumedHash.from !== opts.appId) {
      updateReturnContextFromAsset(null, consumedHash);
    }

    let initialAsset: BenchAsset | null = null;
    if (consumedHash.bench && markSeen(consumedHash.bench)) {
      // The sender may open this tab before its write commits (see returnToOrigin)
      initialAsset = await getBenchAssetWithRetry(consumedHash.bench);
      if (initialAsset) {
        const ctx = updateReturnContextFromAsset(initialAsset, consumedHash);
        await opts.onReceiveAsset?.(initialAsset, { via: 'hash', returnContext: ctx });
      }
    }

    return { consumedHash, initialAsset };
  }

  const onHashChange = () => {
    void ingestHashIfPresent();
  };

  async function init(): Promise<{
    consumedHash: Record<string, string>;
    initialAsset: BenchAsset | null;
  }> {
    if (initialized) {
      return ingestHashIfPresent();
    }
    initialized = true;

    const initial = await ingestHashIfPresent();

    unsubBus = subscribeBenchEvents((ev) => {
      if (ev.type === 'studio-hello' || ev.type === 'studio-here' || ev.type === 'studio-bye') {
        if (!ev.sessionId || ev.sessionId === sessionId) return;
        if (ev.type === 'studio-bye') {
          liveSessions.delete(ev.sessionId);
          goneSessions.add(ev.sessionId);
        } else {
          if (ev.fromApp) liveSessions.set(ev.sessionId, ev.fromApp);
          goneSessions.delete(ev.sessionId);
          if (ev.type === 'studio-hello') {
            postBenchEvent({ type: 'studio-here', sessionId, fromApp: opts.appId });
          }
        }
        return;
      }
      if (ev.type === 'font-updated') {
        opts.onFontsChanged?.(ev);
        return;
      }
      if (ev.type === 'palette-updated') {
        opts.onPalettesChanged?.(ev);
        return;
      }
      if (ev.type === 'asset-deleted' || ev.type === 'assets-cleared') {
        opts.onAssetsChanged?.(ev);
        return;
      }
      if (ev.type !== 'asset-pushed') return;

      opts.onAssetsChanged?.(ev);

      if (!ev.id) return;
      if (ev.fromApp === opts.appId) return;
      if (ev.toApp && ev.toApp !== opts.appId) return;
      if (ev.sessionId && ev.sessionId !== sessionId) return;
      if (!markSeen(ev.id)) return;

      void getBenchAsset(ev.id).then((asset) => {
        if (!asset) return;
        const ctx = updateReturnContextFromAsset(asset);
        void opts.onReceiveAsset?.(asset, { via: 'broadcast', returnContext: ctx });
      });
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('hashchange', onHashChange);
      window.addEventListener('pagehide', onPageHide);
      window.addEventListener('pageshow', onPageShow);
    }
    presenceTracked = isBenchChannelAvailable();
    sayHello();
    helloSentAt = Date.now();

    return initial;
  }

  function isStudioOpen(appId: BenchAppId): boolean {
    if (!presenceTracked) return false;
    for (const app of liveSessions.values()) if (app === appId) return true;
    return false;
  }

  function reserveWindowFor(targetApp: BenchAppId): ReservedStudioWindow {
    // Another tab of this same studio ignores our broadcasts (fromApp === its appId),
    // so only skip the tab for a different studio.
    if (targetApp !== opts.appId && isStudioOpen(targetApp)) {
      return { win: null, freshBlank: false, windowName: getStudioWindowName(targetApp), alreadyOpen: true };
    }
    return reserveStudioWindow(targetApp);
  }

  async function sendToStudio(
    targetApp: BenchAppId,
    input: StudioAssetInput,
    sendOpts?: StudioBusSendOptions
  ): Promise<StudioBusSendResult> {
    const expectReturn = Boolean(sendOpts?.expectReturn);
    const openTab = sendOpts?.openTab ?? true;

    const originSession = input.replyToSessionId ?? sessionId;
    // Claim the target tab before any await so popup blockers still see the click
    // When the target studio is already open in another tab (presence), open nothing:
    // that tab receives the asset from the broadcast below. Probing for it by window.name
    // only finds tabs this one opened, so a tab the user opened themselves got a duplicate.
    const reserved = openTab
      ? sendOpts?.reservedWindow ?? reserveWindowFor(targetApp)
      : null;

    let asset: BenchAsset;
    try {
      asset = await putBenchAsset({
      ...input,
      fromApp: opts.appId,
      toApp: targetApp,
      ...(expectReturn
        ? {
            replyToSessionId: originSession,
            originWindowName: input.originWindowName ?? windowName,
          }
        : {}),
      });
    } catch (err) {
      cancelReservedStudioWindow(reserved);
      throw err;
    }

    // Prevent echoing our own outbound asset if any hash/channel listener sees it
    markSeen(asset.id);

    const targetUrl = resolveSiblingUrl(targetApp, {
      bench: asset.id,
      from: opts.appId,
      ...(expectReturn
        ? {
            session: originSession,
            win: windowName,
          }
        : {}),
      ...sendOpts?.extraHashParams,
    });

    if (!reserved) {
      return { asset, targetUrl, opened: false, reusedExistingTab: false, deliveredToOpenTab: false };
    }
    if (reserved.alreadyOpen) {
      return { asset, targetUrl, opened: false, reusedExistingTab: true, deliveredToOpenTab: true };
    }

    const { opened, reusedExistingTab } = settleReservedStudioWindow(reserved, targetUrl);
    return { asset, targetUrl, opened, reusedExistingTab, deliveredToOpenTab: false };
  }

  async function returnToOrigin(
    input: StudioAssetInput,
    extraHashParams?: Record<string, string | undefined>
  ): Promise<StudioBusReturnResult | null> {
    if (!returnContext) return null;
    const ctx = returnContext;
    const canonicalOriginName = getStudioWindowName(ctx.fromApp);

    // Focus the origin tab synchronously, before any await, so the click's user
    // activation still counts (Safari blocks focus/open after async work).
    let focusedOriginTab = false;
    let focusedViaOpener = false;
    let openedFallbackTab = false;
    // Pre-assign the id so a fallback URL can be built before awaiting the write
    const assetId = input.id ?? createBenchId('asset');
    const buildFallbackUrl = () =>
      resolveSiblingUrl(ctx.fromApp, {
        bench: assetId,
        from: opts.appId,
        ...(ctx.sessionId ? { session: ctx.sessionId } : {}),
        ...extraHashParams,
      });
    // Presence tells us the origin tab was closed, so skip the named-window probe
    // (which would flash a blank tab) and open the origin studio fresh instead.
    // Gone = it said goodbye, or it never answered our hello within PRESENCE_GRACE_MS.
    const originSession = ctx.sessionId ?? '';
    const originKnownGone =
      presenceTracked &&
      Boolean(originSession) &&
      (goneSessions.has(originSession) ||
        (!liveSessions.has(originSession) && Date.now() - helloSentAt > PRESENCE_GRACE_MS));

    if (typeof window !== 'undefined' && originKnownGone) {
      try {
        const fresh = window.open(buildFallbackUrl(), '_blank');
        if (fresh) {
          openedFallbackTab = true;
          try {
            fresh.focus();
          } catch {
            // Ignore focus restrictions
          }
        }
      } catch {
        // Popup blocked: fall back to navigating this tab after the write
      }
    } else if (typeof window !== 'undefined') {
      const opener = window.opener as Window | null;
      if (opener && !opener.closed) {
        try {
          if (opener.name === ctx.windowName || opener.name === canonicalOriginName) {
            opener.focus();
            focusedOriginTab = true;
            focusedViaOpener = true;
          }
        } catch {
          // Cross-origin opener: fall through to named-window probing
        }
      }
      if (!focusedOriginTab && ctx.windowName) {
        focusedOriginTab = tryFocusNamedOriginWindow(ctx.windowName);
      }
      if (!focusedOriginTab && ctx.windowName !== canonicalOriginName) {
        focusedOriginTab = tryFocusNamedOriginWindow(canonicalOriginName);
      }
    }

    const asset = await putBenchAsset({
      ...input,
      id: assetId,
      fromApp: opts.appId,
      toApp: ctx.fromApp,
      ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
    });

    markSeen(asset.id);

    const fallbackUrl = buildFallbackUrl();

    if (typeof window !== 'undefined') {
      if (focusedViaOpener && openedViaHandoff) {
        try {
          window.close();
        } catch {
          // Ignore close restriction
        }
      }
      if (!focusedOriginTab && !openedFallbackTab) {
        window.location.href = fallbackUrl;
      }
    }

    return {
      asset,
      targetApp: ctx.fromApp,
      fallbackUrl,
      focusedOriginTab: focusedOriginTab || openedFallbackTab,
    };
  }

  function destroy(): void {
    if (initialized) sayBye();
    unsubBus?.();
    unsubBus = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    }
  }

  return {
    appId: opts.appId,
    sessionId,
    get windowName() {
      return windowName;
    },
    init,
    getReturnContext: () => (returnContext ? { ...returnContext } : null),
    clearReturnContext: () => {
      returnContext = null;
    },
    sendToStudio,
    reserveStudioWindow: reserveWindowFor,
    isStudioOpen,
    returnToOrigin,
    destroy,
  };
}
