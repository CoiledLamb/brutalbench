# BRUTALBENCH

Shared zero-dependency design tokens, brutalist studio chrome, canonical print formats/palettes, shared fonts, and a same-origin Transfer Bus (`IndexedDB` v2 + `BroadcastChannel` + URL hash fallback) connecting **MIMEOGRAPHIST**, **TESSELATOR**, **BRICOLEUR**, and **GEOMETER**.

## Subpath Exports

- `brutalbench/tokens.css` — Dark/light brutalist color, border, typography, scrollbar, and `:where(*)` `0px`-radius tokens.
- `brutalbench/shell.css` — Brand-Block Suite Launcher, round-trip return bar, HUD toast, dropzone scrim, and Transfer Tray styles.
- `brutalbench/apps` — Declarative studio registry (`BENCH_APPS`), `getAcceptingBenchApps()`, and `resolveSiblingUrl()`.
- `brutalbench/bus` & `brutalbench/handoff` — IndexedDB v2 split `assets` + `asset-blobs` + `fonts` + `palettes` bus, `createStudioBusController()`, cursor pruning, auto-thumbnails, and safe `#bench` consumption. Use `reserveStudioWindow()` at the top of a click handler when you render before `sendToStudio()`, so popup blockers don't eat the new tab.
- `brutalbench/fonts.css` — Self-hosted curated fonts (8 SIL OFL families as woff2, no Google Fonts request). Import once per studio; licenses live in `src/fonts/`. Regenerate with `npm run fonts:build`.
- `brutalbench/fonts` — Curated + custom `FontFace` loader, `embedBenchFontCss()` export embedder (inlines curated + custom fonts so SVG exports and SVG→PNG rasters keep their typefaces), and live `font-updated` cross-tab sync.
- `brutalbench/palettes` — 12 built-in palettes plus live custom palettes on the bus (`saveCustomBenchPalette`, `publishSwatchesAsBenchPalette`, `subscribeBenchPalettes`). Since palette v2 a palette is a **ground + a ramp of 2–8 stops + up to 2 spots**; `getBenchPalette()` still returns the old `bg` / `tones` / `spotInk` fields, derived from the ramp. The expanded library (42 more ramps in 9 families: mono, signal, pop, print, duo, blueprint, thermal, acid, phosphor) is `BENCH_PALETTE_LIBRARY` / `getBenchPaletteLibrary()`; ids resolve through `getBenchPalette()`, but `getAllBenchPalettes()` still lists only the 12 built-ins + customs until studios get the shared palette browser.
- `brutalbench/ramp` — palette v2 helpers. Read palettes through these instead of indexing `tones`: `inkOf`, `tonesOf(p, n)`, `spotOf`, `previewOf`, `invertPalette`, and gradient maps via `rampLut` / `applyRampToPixels` (canvas), `rampSvgFilter` (SVG `feComponentTransfer`), `rampCss` (swatch bars). `'smooth'` blends, `'stripes'` cuts equal hard bands.
- `brutalbench/palette-editor` — `mountBenchPaletteEditor(container, { currentApp, value, onChange, onPreview })`: the shared palette popover for each studio's COLOR section. BROWSE (search, families, apply), EDIT (ink ramp: click to add, drag to move; BLEND smooth/bands; PAPER or alpha; up to 2 SPOT INKs; save to the bus), IMPORT / EXPORT (hex lists, `.gpl`, JSON). Styles in `shell.css` (`.bench-pal-*`). Built-ins can't be overwritten: saving makes a ★ copy.
- `brutalbench/formats` — Canonical physical print & poster formats (`BENCH_FORMATS`).
- `brutalbench/mascots` — Shared studio mascot & wordmark lockups (`BENCH_BRANDS`, `getBenchBrandLockup`).
- `brutalbench/switcher` — Brand-Block Suite Launcher dropdown & round-trip return banner.
- `brutalbench/tray` — Leak-free shared Transfer Tray (`mountBenchTransferTray`) & dynamic `"SEND TO ▾"` menu (`createBenchSendToMenu`).
- `brutalbench/viewport` — Stage pan, wheel zoom, and 2-finger pinch-zoom controller.
- `brutalbench/shortcuts` — Typing-safe keyboard shortcut helper.
- `brutalbench/commands` — One command registry per studio (`createBenchCommandRegistry`) that drives hotkeys, the palette and the key legend from the same `kbd` strings (`'mod+k'`, `'shift+\\'`, `'1'`). Also the escape stack (`pushBenchEscape`) and hide-UI mode (`setBenchUiHidden`).
- `brutalbench/command-palette` (also exported as `brutalbench/palette`, the original name, so open studio PRs keep building) — `installBenchCommands({ currentApp })`: mod+K command palette, `?` key legend, shift+\ hide UI, ESC unwinds dark/light toggle and studio-switch commands. Studios then `registry.register(...)` their own commands.
- `brutalbench/toast` — Accessible HUD toast (`aria-live="polite"`) and drag-and-drop overlay primitives.
- `brutalbench/io` — Blob/text download and clipboard helpers.
- `brutalbench/prng` — Seeded randomness for every studio: `PRNG` (Mulberry32), `hashString` (FNV-1a), `Noise2D` (simplex fbm / ridged / worley / curl / domain warp), `randomSeedString(prefix)`. Moved verbatim from mimeographist; `tests/prng.test.ts` pins its output so saved seeds never drift.
- `brutalbench/zip` — `buildZipBytes(entries, { date? })`: zero-dependency store-only ZIP writer (UTF-8 names, folders via `a/b.svg`), plus `crc32`. Moved from mimeographist so every studio can export packs.

## Keyboard Conventions

Every studio leaves these keys alone so the suite feels like one tool:

| key | does |
| --- | --- |
| `ctrl+K` / `⌘K` | command palette (works inside text fields) |
| `?` | every bound key, grouped |
| `shift+\` | hide topbar + inspector, stage fills the window |
| `ESC` | close the topmost overlay, then leave hide-UI |
| `1`–`9` | the studio's generators / presets, in inspector order |

Letters are studio-owned. Register them in the studio's command registry so they show in the palette and legend; the registry warns in the console when two commands share a key.

## Local Suite Commands

- `npm run dev:suite` — Spawns all studios behind a live HMR same-origin reverse proxy on `http://localhost:5170/`.
- `npm run preview:suite` — Serves static `dist/` builds under one origin on `http://localhost:4173/`.
- `npm run deps:link` — Links studio `node_modules` directly to local sibling repos via junctions/symlinks with zero `package.json` churn.
- `npm test` — Runs the zero-dependency `node:test` unit suite.
