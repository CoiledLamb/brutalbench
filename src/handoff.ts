import { type BenchAppId, type BenchAssetKind, findBenchApp, resolveSiblingUrl } from './apps';
import {
  type BenchAsset,
  type BenchBusEvent,
  consumeBenchHashParams,
  createBenchId,
  getBenchAsset,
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
}

export interface StudioBusSendResult {
  asset: BenchAsset;
  targetUrl: string;
  opened: boolean;
  reusedExistingTab: boolean;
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
  returnToOrigin: (
    input: StudioAssetInput,
    extraHashParams?: Record<string, string | undefined>
  ) => Promise<StudioBusReturnResult | null>;
  destroy: () => void;
}

const SEEN_IDS_CAP = 64;

export function getStudioWindowName(appId: BenchAppId): string {
  return `brutalbench-${appId}`;
}

function resolveAppDisplayName(appId: BenchAppId): string {
  return findBenchApp(appId)?.name ?? appId.toUpperCase();
}

function isSameOriginUrl(targetUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URL(targetUrl, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Opens a sibling studio tab or focuses an already-open tab with the same `window.name`
 * without reloading its document (since live assets already arrive via BroadcastChannel).
 */
export function openOrFocusStudioWindow(
  targetApp: BenchAppId,
  targetUrl: string,
  explicitWindowName?: string
): { opened: boolean; reusedExistingTab: boolean } {
  if (typeof window === 'undefined') {
    return { opened: false, reusedExistingTab: false };
  }

  const winName = explicitWindowName || getStudioWindowName(targetApp);

  if (isSameOriginUrl(targetUrl)) {
    try {
      const targetResolved = new URL(targetUrl, window.location.href);
      if (window.name === winName) {
        const fallbackWin = window.open(targetUrl, '_blank');
        try {
          fallbackWin?.focus();
        } catch {
          // Ignore focus restrictions
        }
        return { opened: Boolean(fallbackWin), reusedExistingTab: false };
      }

      const probe = window.open('', winName);
      if (!probe) {
        return { opened: false, reusedExistingTab: false };
      }
      if (probe !== window && !probe.closed) {
        const href = probe.location.href;
        if (href === 'about:blank' || href === '') {
          probe.location.replace(targetUrl);
          probe.focus();
          return { opened: true, reusedExistingTab: false };
        }
        const probeResolved = new URL(href, window.location.href);
        if (probeResolved.pathname === targetResolved.pathname) {
          probe.focus();
          return { opened: true, reusedExistingTab: true };
        }
        probe.location.href = targetUrl;
        probe.focus();
        return { opened: true, reusedExistingTab: false };
      }
    } catch {
      // Fall back to direct window.open if cross-window inspection throws
    }
  }

  const opened = window.open(targetUrl, winName);
  if (opened) {
    try {
      opened.focus();
    } catch {
      // Ignore focus restrictions
    }
    return { opened: true, reusedExistingTab: false };
  }
  return { opened: false, reusedExistingTab: false };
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

export function createStudioBusController(
  opts: StudioBusControllerOptions
): StudioBusController {
  const sessionId = createBenchId(opts.appId.slice(0, 4));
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
      initialAsset = await getBenchAsset(consumedHash.bench);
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
    }

    return initial;
  }

  async function sendToStudio(
    targetApp: BenchAppId,
    input: StudioAssetInput,
    sendOpts?: StudioBusSendOptions
  ): Promise<StudioBusSendResult> {
    const expectReturn = Boolean(sendOpts?.expectReturn);
    const openTab = sendOpts?.openTab ?? true;

    const originSession = input.replyToSessionId ?? sessionId;
    const asset = await putBenchAsset({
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

    if (!openTab) {
      return { asset, targetUrl, opened: false, reusedExistingTab: false };
    }

    const { opened, reusedExistingTab } = openOrFocusStudioWindow(targetApp, targetUrl);
    return { asset, targetUrl, opened, reusedExistingTab };
  }

  async function returnToOrigin(
    input: StudioAssetInput,
    extraHashParams?: Record<string, string | undefined>
  ): Promise<StudioBusReturnResult | null> {
    if (!returnContext) return null;
    const ctx = returnContext;

    const asset = await putBenchAsset({
      ...input,
      fromApp: opts.appId,
      toApp: ctx.fromApp,
      ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
    });

    markSeen(asset.id);

    const fallbackUrl = resolveSiblingUrl(ctx.fromApp, {
      bench: asset.id,
      from: opts.appId,
      ...(ctx.sessionId ? { session: ctx.sessionId } : {}),
      ...extraHashParams,
    });

    let focusedOriginTab = false;

    if (typeof window !== 'undefined') {
      if (ctx.windowName) {
        focusedOriginTab = tryFocusNamedOriginWindow(ctx.windowName);
      }
      if (!focusedOriginTab && ctx.windowName !== getStudioWindowName(ctx.fromApp)) {
        focusedOriginTab = tryFocusNamedOriginWindow(getStudioWindowName(ctx.fromApp));
      }

      if (window.opener && !window.opener.closed) {
        try {
          window.opener.focus();
          focusedOriginTab = true;
        } catch {
          // Focus may be restricted
        }
        if (openedViaHandoff) {
          try {
            window.close();
          } catch {
            // Ignore close restriction
          }
        }
      }

      if (!focusedOriginTab) {
        window.location.href = fallbackUrl;
      }
    }

    return {
      asset,
      targetApp: ctx.fromApp,
      fallbackUrl,
      focusedOriginTab,
    };
  }

  function destroy(): void {
    unsubBus?.();
    unsubBus = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('hashchange', onHashChange);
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
    returnToOrigin,
    destroy,
  };
}
