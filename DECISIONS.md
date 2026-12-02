# OpenEdit — Architecture & Technical Decisions Log

## ADR-001: Core Angular & Tooling Stack
- **Decision**: Use Angular `22.3.x` with standalone components, signals, `@if`/`@for`/`@switch`, `ChangeDetectionStrategy.OnPush`, strict TypeScript (`strict: true`), and strict Angular templates.
- **Rationale**: Latest stable Angular release verified compatible with installed Node.js `v26.4.0` (`engines.node: >=26.0.0`). Built-in Vitest support and modern `@angular/build` application builder provide fast builds and clean worker/asset bundling.
- **License**: MIT.

## ADR-002: Dependency Selection & License Verification
All selected runtime dependencies use verified permissive licenses compatible with a free open-source MIT application (zero AGPL/GPL-only/commercial/freemium SDKs):

| Package | Verified Version | License | Purpose |
| --- | --- | --- | --- |
| `@angular/core`, `@angular/material`, `@angular/cdk`, `@angular/service-worker` | `22.3.x` | MIT | Core framework, accessible UI components, drag/drop/a11y CDK, PWA Service Worker |
| `pdfjs-dist` | `6.5.438` | Apache-2.0 | Local PDF rendering, text layer extraction, search, AcroForm metadata |
| `pdf-lib` | `1.17.1` | MIT | PDF creation, page manipulation, merging/splitting, annotations, form value export, secure redacted PDF reconstruction, local DOCX/PPTX-to-PDF export |
| `konva` | `10.12.0` | MIT | Interactive 2D canvas for PPTX slide editing (selection, resize, rotate, snapping, layering) |
| `jszip` | `3.10.2` | MIT (dual MIT / GPL-3.0-or-later) | OOXML ZIP inspection, validation, DOCX/PPTX import, and split-PDF ZIP packaging |
| `mammoth` | `1.13.0` | BSD-2-Clause | Semantic DOCX-to-HTML extraction complementing direct OOXML inspection |
| `docx-preview` | `0.4.1` | Apache-2.0 | Original-layout reference preview of uploaded DOCX files |
| `docx` | `9.16.2` | MIT | Valid OOXML `.docx` document generation from structured TipTap editor model |
| `@tiptap/core`, `@tiptap/starter-kit`, open-source `@tiptap/extension-*` | `3.35.1` | MIT | ProseMirror-based rich-text editing for DOCX without any paid Pro extensions |
| `pptxgenjs` | `4.0.1` | MIT | Editable OOXML `.pptx` presentation generation |
| `dompurify` | `3.5.1` | Apache-2.0 (dual MPL-2.0 / Apache-2.0) | Sanitization of untrusted imported/pasted HTML and SVG content |
| `idb` | `8.0.4` | ISC | Typed IndexedDB wrapper for local autosave, session recovery, and binary assets |
| `zod` | `4.6.7` | MIT | Runtime validation for persisted schemas and worker messages |

*Note*: Exact resolved versions are pinned in `package-lock.json` and audited via `npm run license:check` (`THIRD_PARTY_NOTICES.md` — 123 runtime packages, 0 license violations). A package override (`"image-size": "^2.3.0"`) resolves two upstream transitive advisories inside `pptxgenjs@4.0.1` so `npm audit` reports **0 vulnerabilities**.

## ADR-007: Dedicated Web Worker Offloading & Fallback
- **Decision**: Offload OOXML ZIP validation/inspection (`archive-inspector.worker.ts`) via a typed `WorkerRpcService` with job IDs, cancellation, buffer cloning (so caller bytes never detach), and automatic main-thread fallback when `Worker` is unavailable (e.g., jsdom unit tests). PDF.js uses its own locally bundled `/assets/pdfjs/pdf.worker.min.mjs`.
- **Rationale**: Keeps the main UI thread responsive when validating large DOCX/PPTX archives without breaking test environments or browsers without module worker support.

## ADR-003: Secure PDF Redaction Strategy
- **Decision**: Implement true irreversible PDF redaction via a **rasterize-and-rebuild** pipeline (default 200 DPI, configurable) using `pdfjs-dist` canvas rendering + opaque black redaction fill on pixel buffers + brand-new PDF creation via `pdf-lib`.
- **Rationale**: In-place PDF content-stream redaction in browser JavaScript risks leaking hidden text operators, overlapping XObjects, incremental update history, form fields, annotations, metadata, or embedded files. Reconstructing a clean PDF from sanitized page pixels guarantees that zero original streams, text, forms, metadata, or attachments survive.
- **Trade-off**: Redacted PDFs lose searchable text, vector crispness, forms, links, and accessibility tags. Users are clearly warned before export and can always choose normal export for non-redaction edits.

## ADR-004: PDF Existing Text Editing (Cover-and-Replace)
- **Decision**: Implement existing PDF text editing as a clearly labeled **Cover-and-Replace** visual workflow rather than attempting unreliable native content-stream glyph rewriting.
- **Rationale**: Subsetting, custom CMap encodings, and positioned glyph matrices make universal browser-side native PDF text editing fragile. Cover-and-replace provides immediate visual utility while transparently warning users that original text remains recoverable and directing them to True Redaction for sensitive data.

## ADR-005: Offline-First Lazy Route Strategy
- **Decision**: Keep `/pdf`, `/docx`, and `/pptx` as lazy-loaded Angular routes for fast initial Home load, while configuring `@angular/service-worker` (`ngsw-config.json`) to **prefetch** all production JS chunks, worker scripts, PDF.js CMaps, standard fonts, icons, and samples.
- **Rationale**: Guarantees that once offline preparation completes, users can open any of the three editors completely offline even if they never visited that route while online.

## ADR-006: Local-Only Assets & Zero External Dependencies
- **Decision**: Bundle all SVG icons, fonts (system font stacks + locally bundled open-source webfont/PDF standard fonts), PDF.js worker/CMaps/standard fonts, and sample documents inside the build output. No Google Fonts, no Material Icons CDN, no external telemetry.
- **Rationale**: Strict privacy compliance, offline reliability, and restrictive Content Security Policy compatibility.
