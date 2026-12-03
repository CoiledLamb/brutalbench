# BRUTALBENCH

Shared zero-dependency design tokens, brutalist studio chrome, canonical print formats/palettes, and a same-origin Transfer Bus (`IndexedDB` + `BroadcastChannel` + URL hash fallback) connecting **MIMEOGRAPHIST**, **BRICOLEUR**, and future CoiledLamb print studios.

## Subpath Exports

- `brutalbench/tokens.css` — Dark/light brutalist color, border, typography, and `0px`-radius tokens.
- `brutalbench/shell.css` — Topbar switcher, round-trip return bar, HUD toast, and dropzone scrim styles.
- `brutalbench/apps` — Declarative studio registry (`BENCH_APPS`) and `resolveSiblingUrl()`.
- `brutalbench/bus` — Same-origin `IndexedDB` (`assets` + `fonts` stores) & `BroadcastChannel` Transfer Bus with `sessionId` scoping and private-mode fallback.
- `brutalbench/theme` — Cross-tab dark/light theme persistence & sync.
- `brutalbench/switcher` — Topbar studio switcher and round-trip return banner.
- `brutalbench/viewport` — Shared stage pan/zoom controller.
- `brutalbench/shortcuts` — Typing-safe keyboard shortcut helper.
- `brutalbench/toast` — HUD toast and drag-and-drop overlay primitives.
- `brutalbench/formats` & `brutalbench/palettes` — Canonical physical print formats and 12 ink/Risograph palettes.
- `brutalbench/io` — Blob/text download and clipboard helpers.
