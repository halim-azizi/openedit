# OpenEdit — Implementation Plan

## Vision & Architecture Summary
OpenEdit is a 100% free, privacy-first, offline-capable, client-side Angular document editor supporting PDF, Microsoft Word (`.docx`), and Microsoft PowerPoint (`.pptx`) files entirely inside the browser—zero backend, zero accounts, zero tracking, zero external CDNs or document-conversion APIs.

### Core Technical Stack
- **Framework**: Angular 22.3.x (standalone components, signals, `@if`/`@for`/`@switch`, strict TypeScript & templates, `ChangeDetectionStrategy.OnPush`, lazy-loaded feature routes).
- **UI**: Angular Material 22.3.x + Angular CDK + custom SCSS design tokens (light/dark/system themes, locally bundled SVG icon set & local font fallbacks).
- **Persistence**: `idb` (IndexedDB) with schema versioning, migrations, debounced autosave, session-only privacy mode, and binary asset storage.
- **PDF Engine**: `pdfjs-dist` (local worker, local CMaps & standard fonts) for virtualized rendering, text layers, search, and AcroForm inspection; `pdf-lib` for page manipulation, annotations, form persistence, cover-and-replace, and secure rasterized redaction export; interactive overlay layer with document-space coordinates.
- **DOCX Engine**: `jszip` + browser `DOMParser` + `mammoth` + `docx-preview` (original layout reference preview) + TipTap v3 open-source MIT extensions (`@tiptap/core`, `@tiptap/starter-kit`, `@tiptap/extension-underline`, `@tiptap/extension-text-align`, `@tiptap/extension-text-style`, `@tiptap/extension-color`, `@tiptap/extension-highlight`, `@tiptap/extension-font-family`, `@tiptap/extension-link`, `@tiptap/extension-image`, `@tiptap/extension-table`, `@tiptap/extension-superscript`, `@tiptap/extension-subscript`, `@tiptap/extension-horizontal-rule`) + `docx` for OOXML DOCX generation + local PDF/HTML/Markdown exporters + DOMPurify sanitization + OOXML fidelity analyzer.
- **PPTX Engine**: `jszip` + browser `DOMParser`/`XMLSerializer` for OOXML slide/master/layout/notes import + `konva` for interactive slide canvas (selection, transform, alignment, snapping, grouping, stacking order) + DOM inline text editor overlay + `pptxgenjs` for editable PPTX export + local PDF slide exporter + OOXML fidelity analyzer + fullscreen/fallback presentation mode.
- **Offline/PWA**: `@angular/service-worker` + Web App Manifest + prefetching all lazy bundles, workers, CMaps, fonts, icons, and samples so all 3 editors work offline without prior navigation.
- **Testing & Quality**: Vitest (Angular unit tests), Playwright (E2E, network privacy, offline, visual snapshots), `@axe-core/playwright` (accessibility), ESLint (`angular-eslint`), Prettier, Lighthouse.

## Numbered Implementation Phases

### Phase 1 — Project Foundation
1. Scaffold Angular 22 workspace with strict TS, strict templates, SCSS, Angular Material/CDK, Service Worker, ESLint, Prettier, Vitest, Playwright, and npm scripts (`start`, `build`, `lint`, `format:check`, `test:ci`, `e2e`, `preview`, `license:check`).
2. Establish modular directory layout (`core/`, `shared/`, `layout/`, `features/`, `assets/`, `styles/`, `e2e/`, `scripts/`, `docs/`, `test-fixtures/`).
3. Build design system (light/dark/system themes, CSS custom properties, original OpenEdit logo, local SVG icons, responsive layout).
4. Implement core infrastructure: i18n service (English resource catalog + locale formatting), file validation & ZIP security guards, IndexedDB persistence (`idb` with schema v1 & migration runner), recent documents, autosave coordinator, command-based undo/redo manager (100+ operations), export/download service (File System Access API + Blob fallback), keyboard shortcuts registry, error handling & notifications, browser capability detection, Web Worker RPC helper.
5. Build Application Shell, Home page (drag-and-drop, launcher cards, blank creation, samples, recent/recoverable sessions, offline readiness status), Privacy page, Help page, and Not-Found route.
6. Phase 1 verification: `npm install`, `lint`, `format:check`, `build`, `test:ci`, `e2e`.

### Phase 2 — Complete PDF Editor (`/pdf`)
1. Configure local PDF.js worker, CMaps, and standard fonts in Angular build assets (zero CDN).
2. Implement PDF loading (file, password prompt for encrypted PDFs, blank PDF creation, metadata, page dimensions/rotation).
3. Implement virtualized page viewport with IntersectionObserver, bounded render cache, high-DPI rendering, text layer, lazy thumbnails, continuous/single-page modes, zoom & fit controls.
4. Implement document-space interactive annotation engine: Select, Pan, Add Text, Highlight/Underline/Strikethrough (text-selection & area), Freehand drawing, Shapes (rect, ellipse, line, arrow), Sticky notes, Images, Visual Signatures (draw/type/upload with non-cryptographic notice), Stamps, stacking order, copy/paste/duplicate, undo/redo.
5. Implement AcroForm detection, interactive field overlay (text, multiline, checkbox, radio, dropdown, listbox), reset, persistence on export, optional flattening, and XFA/JS warnings.
6. Implement Cover-and-Replace text editing with background fill/sampling, font/size/color controls, live preview, and explicit non-redaction security warning.
7. Implement Page Management: thumbnail multi-select, drag-and-drop & keyboard reordering, rotate CW/CCW, delete, duplicate, insert blank page, merge/import from another PDF, extract pages, split (ranges/intervals/single pages + ZIP download).
8. Implement Full-Document PDF Search (progressive/cancelable, case-sensitive, whole-word, match navigation & highlights).
9. Implement True Secure PDF Redaction: region/text/search marking, preview, irreversible confirmation, rasterize-and-rebuild pipeline (200 DPI default, strips all original streams, text, metadata, attachments, forms, annotations, JS), plus post-export session deletion option.
10. Implement PDF export (normal vector-preserving + flattened + split/merged + redacted) and automated round-trip + redaction security tests.
11. Phase 2 verification.

### Phase 3 — Complete DOCX Editor (`/docx`)
1. Implement secure ZIP validation + OOXML DOCX parser (document, styles, relationships, images, headers/footers, page settings) + comprehensive DOCX fidelity analyzer.
2. Integrate TipTap v3 open-source rich-text editor with full toolbar (headings, fonts, sizes, bold/italic/underline/strike, super/sub, colors, highlights, alignment, indents, line spacing, bullet/numbered/nested lists, links, images, tables, horizontal rule, page break, clear formatting).
3. Implement table editing controls (insert, add/delete rows & cols, merge/split cells, header row toggle, cell alignment/background, borders).
4. Implement image editing (insert/paste, resize with aspect ratio, align, replace, alt text, WebP conversion for DOCX export).
5. Implement Find & Replace (case-sensitive, whole-word, highlight, next/prev, replace/replace all, undoable).
6. Implement Paged View & Document Settings (A4/Letter/Legal, portrait/landscape, margins, zoom, fit width, word/char count, original reference preview via `docx-preview`, print preview).
7. Implement DOCX Fidelity Report panel/dialog (import summary, warning counts, statuses, pre-export warning, JSON/TXT download).
8. Implement DOCX export (`docx` library mapping TipTap AST to valid OOXML), local DOCX-to-PDF export (structured `pdf-lib` layout/pagination with text, tables, images), sanitized HTML export, and Markdown (+ ZIP with images) export, plus blank document creation.
9. Phase 3 verification including DOCX round-trip reimport tests and PDF/HTML/MD export tests.

### Phase 4 — Complete PPTX Editor (`/pptx`)
1. Implement secure ZIP validation + OOXML PPTX importer (slides, EMU coordinates, layouts/masters/themes, backgrounds, shapes, text boxes with runs/paragraphs, images, crops, rotations, speaker notes, stacking order) + PPTX fidelity analyzer.
2. Implement Konva-based Slide Canvas with normalized EMU/slide-point coordinate model, zoom/fit, grid, snap-to-grid, alignment guides, selection/multi-select, resize/rotate handles.
3. Implement full Object Editing: move, resize, rotate, keyboard nudge, duplicate/copy/cut/paste, z-order, align/distribute, group/ungroup, lock/unlock, numeric geometry & style properties panel.
4. Implement Inline Text Editing overlay (double-click & keyboard activation, multiline, font/size/bold/italic/underline/color, alignment, bullet/numbered lists, line spacing, vertical alignment) without text jumping.
5. Implement Insert Objects (text box, rectangle, rounded rect, ellipse, circle, triangle, line, arrow, local/pasted image).
6. Implement Slide Management (add, duplicate, delete, drag-and-drop & keyboard reorder, multi-select, copy/paste slides, background color/image, 16:9 / 4:3 / custom slide size, 6 editable layout presets).
7. Implement Speaker Notes panel (import, edit, autosave, undo/redo, export).
8. Implement Presentation Mode (start from first/current, Fullscreen API + non-fullscreen fallback, keyboard/touch navigation, slide counter).
9. Implement Editable PPTX export (`pptxgenjs`), local PPTX-to-PDF export (one slide per page via `pdf-lib` with text/shapes/images or high-DPI vector/raster fallback with clear notice), and blank presentation creation.
10. Phase 4 verification including PPTX round-trip reimport tests.

### Phase 5 — Polish, Performance, Privacy, Security & Offline Support
1. Implement Web Worker offloading (ZIP validation/extraction, OOXML fidelity scanning, PDF search indexing, heavy export preparation) with typed RPC, cancellation, stale-job guards, and main-thread fallback.
2. Security hardening: ZIP bomb/path-traversal protection, DOMPurify HTML & SVG sanitization, strict CSP, no external network calls, safe link handling.
3. PWA & Offline readiness: Service Worker prefetching of all lazy editor chunks, workers, CMaps, fonts, icons, samples; explicit "Prepare for offline use" verification & accurate status badge; local production preview server script.
4. Performance benchmarking (100+ page PDF, multi-thousand-word DOCX, 30+ slide PPTX), memory/object-URL cleanup, cross-browser compatibility, accessibility (`axe-core` WCAG 2.2 AA), and visual polish across desktop/tablet/mobile and dark mode.
5. Phase 5 verification.

### Phase 6 — Documentation, Sample Documents & Release Preparation
1. Generate original programmatic sample PDF, DOCX, PPTX files + comprehensive test fixtures (corrupted, rotated, forms, redaction sentinels, complex fidelity).
2. Wire samples directly on Home page.
3. Generate `LICENSE`, `THIRD_PARTY_NOTICES.md`, dependency license verification script, `README.md`, `docs/` architecture guides, in-app Help documentation, static hosting configs.
4. Run full independent Final Verification Pass: `npm ci`, `lint`, `format:check`, `build`, `test:ci` (with coverage), Playwright (E2E, offline, network privacy, accessibility, visual screenshots), Lighthouse, manual-style smoke tests, security/defect review, and `FINAL_REPORT.md`.

## Technically Difficult Features & Mitigations
- **True PDF Redaction**: Native content-stream editing in browser JS risks leaking hidden glyphs/XObjects/metadata. **Mitigation**: Rebuild a brand-new PDF from sanitized 200 DPI page renderings via `pdf-lib`, copying zero original streams, metadata, forms, annotations, or attachments; verify via automated extraction & structure inspection tests.
- **DOCX/PPTX Round-Trip Fidelity**: Browser editors cannot replicate Microsoft Office's proprietary layout engine 1:1. **Mitigation**: Explicit OOXML inspection before editing, structured Fidelity Reports showing preserved/approximated/unsupported items, original reference preview for DOCX, and honest pre-export warnings.
- **Offline Lazy Routes**: Angular lazy chunks fail offline if unvisited. **Mitigation**: Configure `ngsw-config.json` with `installMode: "prefetch"` for all app bundles, worker scripts, PDF.js CMaps/fonts, and icons, paired with an explicit offline-readiness verifier.
- **Large PDF Memory**: Rendering 100+ canvases crashes tabs. **Mitigation**: IntersectionObserver virtualization, bounded LRU page canvas cache, cancelable render tasks, and off-screen canvas release.
