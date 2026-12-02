# OpenEdit — Known Limitations & Honest Technical Boundaries

OpenEdit processes all documents locally inside your web browser using free, open-source, permissively licensed libraries. Because it operates entirely client-side without proprietary desktop layout engines or cloud conversion servers, the following genuine technical limitations apply.

## PDF Limitations
- **Final-Layout Format**: PDF is designed for fixed visual presentation rather than reflowable editing.
- **Cover-and-Replace Is Not Redaction**: Visual text replacement covers existing text with a filled box and places new text on top. Original text can still be extracted from the PDF content stream. Always use **Secure Redaction** for confidential data.
- **Secure Redaction Trade-offs**: True irreversible redaction rasterizes pages (default 200 DPI) and rebuilds a clean PDF from scratch. This guarantees removal of underlying text, metadata, forms, attachments, and hidden layers, but the redacted export will not contain selectable/searchable text, vector scalability, interactive forms, links, or accessibility tags.
- **Scanned PDFs**: Pages containing only raster images without an embedded text layer cannot be text-searched or text-highlighted (area highlighting and visual cover-and-replace remain available). Built-in OCR is not included.
- **Encrypted & Restricted PDFs**: Password-protected PDFs can be opened if the user provides the password when supported by PDF.js, but encrypted documents with owner modification restrictions or unsupported encryption schemes cannot always be re-exported via `pdf-lib`. OpenEdit never attempts to bypass document encryption.
- **AcroForms vs. XFA**: Standard AcroForm fields (text, multiline, checkbox, radio, dropdown, listbox) are supported. Proprietary XFA forms, embedded PDF JavaScript, and automatic form actions are intentionally unsupported and disabled for security.
- **Digital Signatures & Advanced Structures**: Modifying or reordering pages invalidates existing cryptographic digital signatures. Visual signatures added by OpenEdit are graphic stamps, **not** cryptographic PKI signatures. Page manipulation may not preserve bookmarks, internal links, accessibility tagging, or embedded attachments.

## DOCX (Word) Limitations
- **Reconstruction on Round-Trip**: Editing a `.docx` file converts supported OOXML structures into an editable rich-text document model and regenerates a valid `.docx` package upon export. Layout and pagination may differ from Microsoft Word.
- **Unsupported / Approximated OOXML Features**: Complex multi-column sections, footnotes/endnotes, tracked changes, review comments, dynamic Word fields (e.g., auto Table of Contents), SmartArt, charts, equations (OMML), floating/wrapped shapes and text boxes, embedded OLE objects, macros (`.docm`), legacy binary `.doc`, and custom XML are detected and reported in the **Fidelity Report** rather than silently dropped, but may be approximated or omitted on export.
- **Fonts**: Documents referencing proprietary desktop fonts substitute to locally available/system fonts in the browser preview and PDF export.
- **DOCX-to-PDF Export**: Generated locally via `pdf-lib` with selectable text, paragraphs, headings, lists, tables, and embedded images. Complex CSS/Word layout features may render differently from Microsoft Word's native PDF exporter.
- **Markdown Export**: Markdown cannot represent font families, text colors, precise margins, or complex merged tables; these limitations are noted during export.

## PPTX (PowerPoint) Limitations
- **OOXML Import Fidelity**: Supported slides, backgrounds, text boxes, paragraphs/runs, basic shapes, images, crops, rotations, z-order, and speaker notes are imported into an editable canvas.
- **Unsupported / Flattened Elements**: Animations, slide transitions, SmartArt, native charts, embedded audio/video, OLE objects, equations, complex 3D/shadow effects, pattern fills, action buttons, macros (`.pptm`), and legacy `.ppt` are not natively editable. They are flagged in the **Fidelity Report** and represented with clear placeholders or fallback visuals where available.
- **Font Metrics & Text Wrapping**: Browser text metrics differ slightly from PowerPoint's DirectWrite/CoreText engine, which may cause minor line-wrapping shifts.
- **PPTX-to-PDF Export**: Local one-slide-per-page PDF export preserves layout, backgrounds, shapes, text, rotation, and images. When slides rely on high-DPI canvas rasterization for exact visual fidelity, exported PDF text may not be selectable and file sizes may increase (clearly communicated in the export dialog).

## Browser, Storage & Security Safeguards
- **Finite Browser Memory**: Very large documents (hundreds of high-resolution pages or hundreds of megabytes of embedded media) may approach browser tab memory limits.
- **Storage Volatility**: IndexedDB autosave and recent documents live only inside the current browser profile and can be cleared by the user or evicted by the browser under disk pressure. Exporting/downloading is always required for permanent archival.
- **Security Resource Budgets**: ZIP archive inspection enforces configurable maximum entry counts, maximum decompressed sizes, and strict path-traversal validation to protect against ZIP bombs and malicious packages. These are safety safeguards, not commercial limits.
- **Optional Browser APIs**: File System Access API, Clipboard API, Fullscreen API, and Persistent Storage API vary by browser; OpenEdit uses feature detection and standard cross-browser fallbacks everywhere.
- **Offline Requirement**: Offline editing requires loading the app once while online and completing service-worker precaching ("Ready for offline use").
- **Canvas Accessibility**: While all application controls, toolbars, dialogs, object lists, and navigation target WCAG 2.2 AA with full keyboard support, visual canvas surfaces inherently have screen-reader limitations mitigated via accessible object lists, text layers, and keyboard manipulation shortcuts.
