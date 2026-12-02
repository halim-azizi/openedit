# OpenEdit

**Free, privacy-first, offline-capable document editor for PDF, Microsoft Word (DOCX), and Microsoft PowerPoint (PPTX) — running 100% inside your browser.**

- **Zero accounts, zero logins, zero paywalls, zero subscriptions.**
- **Zero document uploads, zero backend servers, zero tracking, zero analytics, zero telemetry.**
- **Zero involuntary watermarks, zero artificial file-size or daily usage limits.**
- **Works completely offline** once required application assets are cached by the Service Worker.

---

## Feature Summary

### PDF Editor (`/pdf`)
- Local rendering via `pdfjs-dist` (locally bundled worker, CMaps, standard fonts, and WASM — zero CDN).
- Virtualized multi-page viewport (`IntersectionObserver`) tested with 100-page documents.
- Annotations: Select, Text, Text/Area Highlight, Underline, Strikethrough, Freehand Drawing, Rectangles, Ellipses, Lines, Arrows, Sticky Notes, Local Images, Stamps, and Visual Electronic Signatures (draw/type/upload, clearly labeled non-cryptographic).
- Standard **AcroForm** filling (text, multiline, checkbox, radio, dropdown, listbox) with value persistence and optional flattening. Embedded PDF JavaScript and XFA forms are intentionally disabled.
- **Cover-and-Replace** visual text editing with explicit non-redaction security warnings.
- **True Secure PDF Redaction**: Irreversible rasterize-and-rebuild pipeline (default 200 DPI, configurable) that burns solid black over marked regions and constructs a brand-new PDF stripping all original content streams, text layers, metadata, forms, annotations, bookmarks, scripts, and attachments.
- Full-document progressive, cancelable text search (case-sensitive, whole-word, search-and-mark redaction).
- Page Management: drag-and-drop & keyboard reordering, rotate CW/CCW, delete, duplicate, insert blank page, merge local PDFs, extract selected pages, and split by ranges/interval/individual pages (ZIP download).

### Word (DOCX) Editor (`/docx`)
- Secure OOXML ZIP validation + structured import + honest **DOCX Fidelity Report** (tracks preserved, approximated, and unsupported Word features such as tracked changes, comments, footnotes, charts, SmartArt, equations, and floating shapes).
- Original uploaded layout **Reference Preview** via `docx-preview` (clearly labeled reference-only).
- Rich-text editing via open-source MIT **TipTap v3**: headings, fonts, sizes, bold/italic/underline/strike, superscript/subscript, text & highlight colors, alignment, indentation, nested bullet/numbered lists, safe hyperlinks, resizable images, full table editing (add/delete rows & cols, merge/split, header row, cell fill), horizontal rules, and manual page breaks.
- Undoable Find & Replace (case-sensitive, find next, replace, replace all).
- Paged document view (Letter, A4, Legal; Portrait/Landscape; adjustable margins; header/footer; zoom; live word/character count; print preview).
- Blank Word document creation.
- Local exports: Editable `.docx` (`docx`), searchable `.pdf` (`pdf-lib`), sanitized standalone `.html`, and GFM `.md` (+ `.zip` with extracted local images).

### PowerPoint (PPTX) Editor (`/pptx`)
- Structured OOXML PPTX import (`jszip` + `DOMParser`) parsing presentation dimensions (EMU), themes, slide order, backgrounds, text shapes/runs, vector shapes, embedded images, rotations, z-order, and speaker notes + **PPTX Fidelity Report**.
- Interactive **Konva** slide canvas with selection, multi-select, drag/resize/rotate handles, grid overlay, snap-to-grid, center alignment guides, align/distribute, z-order, lock/unlock, duplicate, copy/paste, and accessible object list.
- Synchronized DOM **Inline Text Editor** (double-click or button activation) supporting multiline text, fonts, sizes, bold/italic/underline, color, alignment, and bullet/numbered lists.
- Slide Management: drag-and-drop & keyboard reordering, duplicate, delete, 6 editable layout presets, 16:9 / 4:3 sizing, background color, and per-slide speaker notes.
- Fullscreen (with non-fullscreen fallback) **Presentation Mode** with keyboard & click navigation.
- Blank presentation creation.
- Local exports: Editable `.pptx` (`pptxgenjs`) and one-slide-per-page `.pdf` (`pdf-lib`).

### Shared Productivity & Privacy
- Local **IndexedDB** autosave with debounced saves, monotonic revision guards, session recovery after refresh/close, storage usage inspector, **Session-Only Mode**, and one-click wipe of all local document data.
- Command-based Undo/Redo supporting 150+ operations per document.
- Light, Dark, and System themes + searchable Keyboard Shortcuts reference + WCAG 2.2 AA accessibility targets.

---

## Prerequisites
- **Node.js**: `>= 22.22.3` (verified with Node `v26.4.0`)
- **npm**: `>= 10` (verified with npm `11.17.0`)

## Quick Start

```bash
npm install
npm start
```

Open `http://localhost:4200` in your browser.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm start` | Start Angular development server (`http://localhost:4200`) |
| `npm run build` | Clean production build with Service Worker & local PDF.js assets (`dist/openedit/browser`) |
| `npm run preview` | Serve the production build locally at `http://127.0.0.1:4173` with strict security headers & SPA fallback |
| `npm run lint` | Run ESLint across all TypeScript and Angular HTML templates |
| `npm run format` | Format source and test files with Prettier |
| `npm run format:check` | Verify Prettier formatting without modifying files |
| `npm run test:ci` | Run non-interactive Vitest unit & round-trip integration tests |
| `npm run test:coverage` | Run Vitest unit & integration tests with V8 coverage report |
| `npm run e2e` | Run Playwright end-to-end, security, redaction, persistence, offline, and accessibility tests |
| `npm run license:check` | Audit all runtime dependencies for permissive licenses and regenerate `THIRD_PARTY_NOTICES.md` |
| `npm run samples:generate` | Regenerate original sample PDF/DOCX/PPTX documents and test fixtures |
| `npm run icons:generate` | Regenerate PNG PWA icons from local generator script |

## Offline Preparation & PWA Setup
Service Workers are enabled only in the **production build** (not `ng serve`):

```bash
npm run build
npm run preview
```

1. Open `http://127.0.0.1:4173` while online.
2. Wait for the Service Worker to activate and click **"Prepare for offline use"** on the Home page until the status badge shows **Ready for offline use**.
3. Disconnect from the internet and reload — all three editors (PDF, DOCX, PPTX), autosave, and local exports work completely offline.

## Architecture & Documentation
- [PLAN.md](PLAN.md) — Phased implementation roadmap
- [PROGRESS.md](PROGRESS.md) — Verified feature checklist and command log
- [DECISIONS.md](DECISIONS.md) — Architectural decision records & verified dependency versions
- [LIMITATIONS.md](LIMITATIONS.md) — Honest technical and document-format limitations
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Deep dive into PDF, DOCX, PPTX, persistence, and offline pipelines
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Static hosting SPA fallback & CSP header examples
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) — Complete runtime dependency license attribution
- [FINAL_REPORT.md](FINAL_REPORT.md) — Release verification results, coverage, Lighthouse, and security summary

## Privacy & Security
All documents are treated as untrusted input and processed strictly on your device. See `/privacy` in the application or [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for details on ZIP-bomb budgets, path-traversal protection, DOMPurify HTML/SVG sanitization, XXE XML rejection, strict CSP, and True Secure Redaction.

## License
OpenEdit application source code is licensed under the **MIT License** (see [LICENSE](LICENSE)). Third-party dependencies retain their respective verified permissive licenses (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
