# OpenEdit — Technical Architecture

## 1. High-Level Overview
OpenEdit is a 100% client-side Angular 22 standalone application. Every document-processing pipeline (parsing, rendering, editing, fidelity inspection, redaction, and export) executes locally inside the browser without backend servers, cloud conversion APIs, or external CDNs.

```
┌──────────────────────────────────────────────────────────────────────┐
│                         Angular 22 App Shell                         │
│   Home (/)   PDF (/pdf)   Word (/docx)   Slides (/pptx)   Privacy    │
├──────────────────────────────────────────────────────────────────────┤
│  Core Infrastructure:                                                │
│  - Security: FileValidator, ZipSecurityService, SanitizationService  │
│  - State & History: Signals, UndoRedoService (150+ commands/doc)     │
│  - Persistence: PersistenceService (IndexedDB via idb, schema v1)    │
│  - Autosave: AutosaveService (debounced + monotonic revision guard)  │
│  - Export: ExportService (File System Access API + Blob fallback)    │
│  - Workers: WorkerRpcService + PDF.js local worker + ZIP/OOXML worker│
│  - Offline: Angular Service Worker (prefetch all routes & assets)    │
└──────────────────────────────────────────────────────────────────────┘
```

## 2. Shared Document State & Persistence
- **Reactive Metadata**: Angular Signals manage UI state, selection, zoom, tool modes, and lightweight document state.
- **Binary Separation**: Large binary assets (original PDFs, source DOCX buffers) are stored in the IndexedDB `blobs` store separately from lightweight JSON `sessions` records so frequent signal updates never copy large `ArrayBuffer`s.
- **Stale-Write Protection**: Each autosave carries a monotonically increasing `revision` number. Async writes older than the latest persisted revision are dropped.
- **Session-Only Privacy Mode**: Users can disable IndexedDB writes completely so documents live strictly in volatile browser RAM.
- **Migrations**: `openOpenEditDatabase()` uses explicit `PERSISTENCE_SCHEMA_VERSION` and versioned `upgrade(db, oldVersion)` blocks.

## 3. PDF Editor Pipeline (`/pdf`)
- **Rendering (`PdfDocumentService`)**: Uses `pdfjs-dist` with locally bundled `/assets/pdfjs/pdf.worker.min.mjs`, `/assets/pdfjs/cmaps/`, `/assets/pdfjs/standard_fonts/`, and `/assets/pdfjs/wasm/`.
- **Virtualization (`PdfPageViewComponent`)**: Uses `IntersectionObserver` with a 450px root margin. Off-screen pages release their canvas buffers (`1x1`) and cancel in-flight `RenderTask`s to keep memory bounded even on 100+ page PDFs.
- **Coordinate System (`pdf-coords.ts`)**: All annotations and AcroForm overlays store normalized visual `[0..1]` coordinates independent of zoom/DPR and convert mathematically to unrotated bottom-left PDF points for 0°/90°/180°/270° page rotations.
- **Annotations & AcroForms (`PdfExportService`)**: Reassembles pages in user order, applies rotations, serializes AcroForm values (with optional flattening), and renders text, markups, freehand paths, shapes, notes, stamps, images, signatures, and cover-and-replace regions.
- **True Secure Redaction**: Renders every page at configurable DPI (default 200 DPI), paints opaque solid black over marked redaction regions on the pixel canvas, embeds only sanitized PNG images into a brand-new `PDFDocument`, and strips all original content streams, text, metadata, forms, annotations, bookmarks, scripts, and attachments.

## 4. Word (DOCX) Editor Pipeline (`/docx`)
- **Import (`DocxImportService`)**: Validates ZIP safety (entry count, path traversal, decompressed size budget, no `vbaProject.bin`, no XML `DOCTYPE`/`ENTITY`), inspects raw OOXML parts (`word/document.xml`, `comments.xml`, `footnotes.xml`, `charts/`, `diagrams/`, `embeddings/`, `settings.xml`), generates a structured `FidelityReport`, extracts page size/margins/headers/footers, preserves manual page breaks, and converts supported content to sanitized HTML via `mammoth` + `DOMPurify`.
- **Editing (`DocxEditorComponent`)**: Powered by open-source MIT TipTap v3 (`StarterKit` with undo depth 200, `TextStyle`, `Color`, `FontFamily`, `FontSize`, `LineHeight`, `Highlight`, `Superscript`, `Subscript`, `TextAlign`, `Table`/`TableRow`/`StyledTableCell`/`StyledTableHeader`, `ResizableImage`, `PageBreakNode`, `IndentExtension`).
- **Original Reference Preview**: Renders the unmodified source `.docx` bytes side-by-side via `docx-preview` clearly labeled as reference-only.
- **Exports (`DocxExportService`)**:
  - `.docx`: Walks TipTap JSON AST into genuine OOXML structures using `docx`.
  - `.pdf`: Local structured pagination via `pdf-lib` (selectable text, tables, images, headers/footers, page breaks).
  - `.html`: Sanitized standalone HTML with zero scripts.
  - `.md` / `.zip`: GFM Markdown with extracted local image assets and fidelity notices.

## 5. PowerPoint (PPTX) Editor Pipeline (`/pptx`)
- **Import (`PptxImportService`)**: Validates ZIP safety, parses `ppt/presentation.xml`, `ppt/theme/theme1.xml`, ordered slides (`ppt/slides/slideN.xml`), relationships, speaker notes (`ppt/notesSlides/`), shapes, text runs, images (`ppt/media/`), EMU coordinates, and OOXML rotation angles. Generates a detailed `FidelityReport` and represents unsupported graphic frames with explicit placeholders.
- **Interactive Canvas (`PptxCanvasComponent`)**: Uses `Konva` (`Stage`, `Layer`, `Transformer`) with normalized inch geometry (`pptx-units.ts`), grid overlay, center alignment guides, snap-to-grid, cached images, and a synchronized DOM inline text editing overlay.
- **Exports (`PptxExportService`)**:
  - `.pptx`: Editable OOXML deck via `PptxGenJS` preserving custom dimensions, backgrounds, text objects, shapes, images, rotations, z-order, and speaker notes.
  - `.pdf`: Local one-slide-per-page vector PDF via `pdf-lib`.

## 6. Security & Offline Architecture
- **Untrusted Input Posture**: All imported files pass signature checks, ZIP safety budgets, path-traversal checks, XML XXE guards, DOMPurify HTML/SVG sanitization, and URL protocol whitelisting.
- **Web Workers**: PDF.js uses a dedicated local module worker; heavy ZIP/OOXML security inspection can run through `WorkerRpcService` with automatic cancellation and main-thread fallback.
- **Offline Readiness (`ngsw-config.json` + `OfflineService`)**: Prefetches all lazy editor chunks (`/*.js`), PDF.js worker/CMaps/standard fonts (`/assets/pdfjs/**`), icons, and samples so all three editors operate offline even before visiting their routes.

## 7. Internationalization (i18n) Architecture
- Centralized English message catalog in `src/app/core/i18n/en.messages.ts` managed by `I18nService`.
- Additional locales can be registered via `i18n.registerCatalog(langPrefix, catalog)` without touching component logic.
- Locale-aware formatting uses native `Intl.NumberFormat`, `Intl.DateTimeFormat`, and `Intl.RelativeTimeFormat`.
