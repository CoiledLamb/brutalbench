export type BenchTheme = 'dark' | 'light';

const BENCH_THEME_KEY = 'brutalbench-theme';
const LEGACY_MIMEO_THEME_KEY = 'mimeographist-theme';

export function getBenchTheme(): BenchTheme {
  try {
    const saved =
      window.localStorage.getItem(BENCH_THEME_KEY) ??
      window.localStorage.getItem(LEGACY_MIMEO_THEME_KEY);
    return saved === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyBenchThemeToDom(theme: BenchTheme): void {
  if (theme === 'light') {
    document.documentElement.setAttribute('data-theme', 'light');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'light' ? '#d8d2c5' : '#0a0a09');
  }
}

export function setBenchTheme(theme: BenchTheme, persist = true): BenchTheme {
  applyBenchThemeToDom(theme);
  if (persist) {
    try {
      window.localStorage.setItem(BENCH_THEME_KEY, theme);
      window.localStorage.setItem(LEGACY_MIMEO_THEME_KEY, theme);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }
  return theme;
}

export function toggleBenchTheme(): BenchTheme {
  const next: BenchTheme = getBenchTheme() === 'light' ? 'dark' : 'light';
  return setBenchTheme(next, true);
}

/**
 * Applies the saved studio theme immediately and subscribes to cross-tab
 * storage events so toggling dark/light in one brutalbench studio updates all open siblings.
 */
export function initBenchTheme(onChange?: (theme: BenchTheme) => void): () => void {
  const initial = getBenchTheme();
  applyBenchThemeToDom(initial);
  onChange?.(initial);

  const onStorage = (e: StorageEvent) => {
    if (e.key !== BENCH_THEME_KEY && e.key !== LEGACY_MIMEO_THEME_KEY) return;
    const next: BenchTheme = e.newValue === 'light' ? 'light' : 'dark';
    applyBenchThemeToDom(next);
    onChange?.(next);
  };

  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
