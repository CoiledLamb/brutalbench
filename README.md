# BRUTALBENCH

Shared zero-dependency design tokens, brutalist studio chrome, canonical print formats/palettes, shared fonts, and a same-origin Transfer Bus (`IndexedDB` v2 + `BroadcastChannel` + URL hash fallback) connecting **MIMEOGRAPHIST**, **TESSELATOR**, **BRICOLEUR**, and **GEOMETER**.

## Subpath Exports

- `brutalbench/tokens.css` — Dark/light brutalist color, border, typography, scrollbar, and `:where(*)` `0px`-radius tokens.
- `brutalbench/shell.css` — Brand-Block Suite Launcher, round-trip return bar, HUD toast, dropzone scrim, and Transfer Tray styles.
- `brutalbench/apps` — Declarative studio registry (`BENCH_APPS`), `getAcceptingBenchApps()`, and `resolveSiblingUrl()`.
- `brutalbench/bus` & `brutalbench/handoff` — IndexedDB v2 split `assets` + `asset-blobs` + `fonts` + `palettes` bus, `createStudioBusController()`, cursor pruning, auto-thumbnails, and safe `#bench` consumption. Use `reserveStudioWindow()` at the top of a click handler when you render before `sendToStudio()`, so popup blockers don't eat the new tab.
- `brutalbench/fonts.css` — Self-hosted curated fonts (8 SIL OFL families as woff2, no Google Fonts request). Import once per studio; licenses live in `src/fonts/`. Regenerate with `npm run fonts:build`.
- `brutalbench/fonts` — Curated + custom `FontFace` loader, `embedBenchFontCss()` export embedder (inlines curated + custom fonts so SVG exports and SVG→PNG rasters keep their typefaces), and live `font-updated` cross-tab sync.
- `brutalbench/palettes` — 12 canonical Risograph/ink palettes plus live custom archival palettes (`publishSwatchesAsBenchPalette`, `subscribeBenchPalettes`).
- `brutalbench/formats` — Canonical physical print & poster formats (`BENCH_FORMATS`).
- `brutalbench/mascots` — Shared studio mascot & wordmark lockups (`BENCH_BRANDS`, `getBenchBrandLockup`).
- `brutalbench/switcher` — Brand-Block Suite Launcher dropdown & round-trip return banner.
- `brutalbench/tray` — Leak-free shared Transfer Tray (`mountBenchTransferTray`) & dynamic `"SEND TO ▾"` menu (`createBenchSendToMenu`).
- `brutalbench/viewport` — Stage pan, wheel zoom, and 2-finger pinch-zoom controller.
- `brutalbench/shortcuts` — Typing-safe keyboard shortcut helper.
- `brutalbench/commands` — One command registry per studio (`createBenchCommandRegistry`) that drives hotkeys, the palette and the key legend from the same `kbd` strings (`'mod+k'`, `'shift+\\'`, `'1'`). Also the escape stack (`pushBenchEscape`) and hide-UI mode (`setBenchUiHidden`).
- `brutalbench/palette` — `installBenchCommands({ currentApp })`: mod+K command palette, `?` key legend, shift+\ hide UI, ESC unwinds, theme + studio-switch commands. Studios then `registry.register(...)` their own commands.
- `brutalbench/toast` — Accessible HUD toast (`aria-live="polite"`) and drag-and-drop overlay primitives. The drop scrim applies dropped Hundred Rabbits theme SVGs and passes every other file through.
- `brutalbench/io` — Blob/text download and clipboard helpers.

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

## Themes

Besides dark/light, studios accept [Hundred Rabbits theme files](https://github.com/hundredrabbits/Themes): an SVG with nine ids (`background`, `f_high` … `b_inv`). Drop one on a studio or use LOAD THEME FILE in the palette; it is saved and every open studio follows. Picking dark or light again drops it.

## Local Suite Commands

- `npm run dev:suite` — Spawns all studios behind a live HMR same-origin reverse proxy on `http://localhost:5170/`.
- `npm run preview:suite` — Serves static `dist/` builds under one origin on `http://localhost:4173/`.
- `npm run deps:link` — Links studio `node_modules` directly to local sibling repos via junctions/symlinks with zero `package.json` churn.
- `npm test` — Runs the zero-dependency `node:test` unit suite.
