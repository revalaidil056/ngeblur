# AGENTS.md

Read this file before every session that edits UI, copy, or code comments in this repo.

## Mandatory rules for every session

### 1. antislop (v4.1.1), during mode

- Read and enforce `antislop.md` in **during** mode on every UI, copy, and code-comment edit.
- Zero Nested Boxes (`R-12`, `R-14`, `R-31`): one border layer maximum, borders-only depth.
- Zero Placebo Controls (`R-26`, `C-2`): every button, toggle, filter, and link must really work.
- Honest copy only (`R-16`, `R-17`, `R-36`, `R-38`): no em dash, no invented metrics, no buzzwords.
- Always close UI edits with the **PASS/FAIL Delivery Gate** report from `antislop.md`, with concrete evidence.
- Follow accessibility rules: contrast AA (`R-25`), keyboard and focus (`R-32`), semantics and cursor (`R-39`), mobile (`R-03`), verify (`R-35`).

### 2. impeccable (v4.13.16) discipline

- **The brief wins**: explicit user decisions override generic warnings.
- Mode separation: `Beranda` is calm and product-first; `Editor` is `Operate` precision.
- Read `DESIGN.md` and `PRODUCT.md` before any UI edit.
- Verify rendered pages at shipped sizes when browser or screenshot tooling is available.
- If `.agent/skills/impeccable/` exists, run `.agent/skills/impeccable/scripts/impeccable.cmd context` once on Windows without `sh` before editing. If the launcher is absent, note it and read `PRODUCT.md`, `DESIGN.md`, and `reference/craft-floor.md` directly when available.

### 3. interface-design

- Read and follow `.interface-design/system.md` for every UI change.
- Borders-only depth: `1px solid #CFD5DD`, no shadows, max one border layer.
- `4px` spacing scale, fixed button heights, consistent `rounded-lg` radius for actions and controls.
- Single icon family: `lucide-react` with `strokeWidth={2}`.

### 4. Hard user rules (never violate)

- **Latar solid datar `#ECEEF1` saja**: dilarang menambah pola titik, garis grid, gradien radial, atau tekstur latar.
- **Hanya 2 tampilan** (`Beranda` dengan pemilih file pintar terpadu -> `Editor`): jangan menambah halaman unggah Foto/Video terpisah atau tab navigasi berulang.
- **Tanpa klaim perlindungan data atau janji pemrosesan sisi pengguna** di UI maupun `<meta>`. Fokus pada fungsi alat.
- **Dilarang menambah titik indikator hijau atau aksen hijau di UI maupun logo.**
- Lowercase `ngeblur` brand wordmark everywhere.

## Security baselines (preserve)

- HTTP headers stay in `public/_headers`: COOP `same-origin`, COEP `require-corp`, CORP `same-origin`, hardened CSP for WASM (`script-src 'self' 'wasm-unsafe-eval'`), no `upgrade-insecure-requests`, and no meta CSP. Keep `/models/*` and `/ort/*` cache rules.
- Client file checks stay in `src/lib/fileGuard.js`: magic-byte checks (first 32 bytes), limits (20 MB / 8192x8192 / 40 MP image; 200 MB / 600 s video), strict clipboard MIME checks, filename sanitizer `sanitizeDownloadName`, and manual box clamp `clampBoxToMedia`. Wire it into the picker, drag-drop, paste, and export naming.
- Source maps stay off (`build.sourcemap: false` in `vite.config.js`); `dist/` must contain zero `.map` files.
- Never show GitHub links, usernames, or personal profiles anywhere in the UI, `public/`, or `dist/`.
- No raw DOM sinks (`innerHTML`, `eval`, `new Function`, `document.write`), no stack traces in UI, and every `target="_blank"` link needs `rel="noopener noreferrer"`.

## Locked files

Do not edit these unless the user explicitly asks: `src/workers/detectWorker.js`, `src/lib/tracker.js`, `src/lib/blurEngine.js`, `src/lib/videoExporter.js`, `public/_headers`, `public/_redirects`, `public/ort/`, `public/models/`, `vite.config.js`, and the lowercase `ngeblur` logo/favicon.

Do not `git push`.

## Build

Run `npm run build` before delivery. Keep `dist/` assets: `_headers`, `_redirects`, `models/`, `ort/`, bundled fonts, and favicon. Verify zero `.map` files and no `.well-known/` folder.

<!-- antislop:start -->
## antislop pointer

Core-only install: `skills/` folders are not present in this repo. Read `antislop.md` (core) before UI, copy, layout, accessibility, or code-comment work. Apply it in **during** mode and close every UI edit with the PASS/FAIL Delivery Gate report. If a later installer writes its own pointer block in these markers, keep that block instead of duplicating it.
<!-- antislop:end -->
