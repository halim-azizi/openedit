import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { IconComponent } from '../../shared/components/icon.component';

interface HelpTopic {
  id: string;
  category: 'General' | 'PDF' | 'Word (DOCX)' | 'PowerPoint (PPTX)' | 'Security & Offline';
  title: string;
  body: string[];
}

const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'open',
    category: 'General',
    title: 'Opening Documents & Supported Formats',
    body: [
      'Open .pdf, .docx, and .pptx files using the Home dropzone, Browse button, or editor file menus.',
      'OpenEdit validates file signatures and ZIP package structures locally before opening. Legacy .doc/.ppt binaries and macro-enabled .docm/.pptm files are intentionally rejected for safety.',
    ],
  },
  {
    id: 'pdf-edit',
    category: 'PDF',
    title: 'Annotating, Signing & Filling PDF Forms',
    body: [
      'Use the PDF toolbar to add text annotations, highlight/underline/strikethrough selected text, draw freehand strokes, place rectangles/ellipses/lines/arrows, attach sticky notes, insert local images, add stamps, or draw/type/import visual signatures.',
      'Visual signatures are graphic stamps and are NOT cryptographic PKI digital signatures.',
      'Standard AcroForm fields (text, multiline, checkbox, radio, dropdown) can be filled directly and persisted into the exported PDF, with an optional flatten toggle. XFA forms and embedded PDF JavaScript are disabled for security.',
    ],
  },
  {
    id: 'pdf-replace-vs-redact',
    category: 'PDF',
    title: 'Cover-and-Replace vs. True Secure PDF Redaction',
    body: [
      'Cover-and-Replace is a visual editing tool that draws a background rectangle over existing text and places replacement text on top. The original text may still exist in the underlying PDF content stream.',
      'For confidential data removal, always use Secure Redaction: mark regions (or search-and-mark text), preview the redactions, and export via "Export Secure Redacted PDF". OpenEdit renders pages at your chosen DPI (default 200 DPI), burns opaque redactions into pixels, and constructs a brand-new PDF stripping all original content streams, text layers, metadata, attachments, forms, and annotations.',
      'Remember to delete the original input file and clear the local OpenEdit session if you no longer want the unredacted source stored on your device.',
    ],
  },
  {
    id: 'pdf-pages',
    category: 'PDF',
    title: 'Reordering, Rotating, Merging & Splitting PDFs',
    body: [
      'Use the thumbnail sidebar to select one or multiple pages, reorder pages via drag-and-drop or keyboard Up/Down buttons, rotate CW/CCW, duplicate, delete, or insert blank pages.',
      'Use Merge PDF to append pages from another local PDF, or Split/Extract to download selected pages, custom page ranges, or individual-page ZIP archives.',
    ],
  },
  {
    id: 'docx-edit',
    category: 'Word (DOCX)',
    title: 'Editing Word (DOCX) Documents & Exports',
    body: [
      'Imported DOCX files are validated and parsed into an editable rich-text document model supporting headings, paragraphs, fonts, sizes, colors, highlights, alignment, indentation, lists, links, tables, images, and page breaks.',
      'Review the Fidelity Report after opening complex documents to see preserved, approximated, or unsupported Word structures (such as SmartArt, tracked changes, footnotes, or equations). You can also inspect the Original Reference Preview.',
      'Export locally to editable .docx, structured .pdf, sanitized self-contained .html, or .md (with optional ZIP asset bundle).',
    ],
  },
  {
    id: 'pptx-edit',
    category: 'PowerPoint (PPTX)',
    title: 'Editing Presentations (PPTX) & Presenter Mode',
    body: [
      'OpenEdit parses OOXML slide XML, EMU coordinates, layouts, text boxes, shapes, images, rotations, backgrounds, and speaker notes into an interactive canvas.',
      'Double-click any text box (or press Enter when selected) to edit text inline. Drag, resize, rotate, snap to grid, align/distribute, reorder z-index, and manage slides with editable layout presets.',
      'Launch Presentation Mode from slide 1 or the current slide using arrow keys or spacebar to advance and Escape to exit. Export back to editable .pptx or one-slide-per-page .pdf.',
    ],
  },
  {
    id: 'offline',
    category: 'Security & Offline',
    title: 'Autosave Recovery, Offline Mode & Clearing Data',
    body: [
      'Edits are debounced and saved locally in browser IndexedDB so you can recover work after an accidental refresh. Autosave is not permanent backup storage—always download your edited file.',
      'To use OpenEdit without internet, load the production app while online and click "Prepare for offline use" on the Home screen until the status reads "Ready for offline use".',
      'Visit the Privacy page at any time to inspect storage usage, enable Session-Only mode, or wipe all local document sessions.',
    ],
  },
];

@Component({
  selector: 'oe-help',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .page-wrap {
        max-width: 960px;
        width: 100%;
        margin: 0 auto;
        padding: 32px 20px 60px;
        display: flex;
        flex-direction: column;
        gap: 20px;
      }
      .search-bar {
        display: flex;
        gap: 10px;
        align-items: center;
      }
      .topic-card {
        background: var(--oe-surface);
        border: 1px solid var(--oe-border-subtle);
        border-radius: var(--oe-radius-lg);
        padding: 20px;
        box-shadow: var(--oe-shadow-sm);
      }
      .topic-cat {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--oe-primary);
        margin-bottom: 4px;
      }
      h1 {
        margin: 0 0 6px;
        font-size: 28px;
      }
      h2 {
        margin: 0 0 10px;
        font-size: 17px;
      }
      p {
        margin: 0 0 8px;
        color: var(--oe-text-secondary);
        line-height: 1.6;
        &:last-child {
          margin-bottom: 0;
        }
      }
    `,
  ],
  template: `
    <div class="page-wrap">
      <header>
        <h1>User Guide & Known Limitations</h1>
        <p>
          Practical instructions for editing PDF, Word, and PowerPoint files privately in OpenEdit.
        </p>
      </header>

      <div class="search-bar">
        <oe-icon name="search" [size]="18" />
        <input
          type="search"
          class="oe-input"
          style="flex: 1;"
          placeholder="Search help guides (e.g. redaction, forms, fidelity, offline, tables)..."
          aria-label="Search help guides"
          [value]="query()"
          (input)="query.set($any($event.target).value)"
        />
      </div>

      @for (topic of filteredTopics(); track topic.id) {
        <article class="topic-card">
          <div class="topic-cat">{{ topic.category }}</div>
          <h2>{{ topic.title }}</h2>
          @for (para of topic.body; track para) {
            <p>{{ para }}</p>
          }
        </article>
      } @empty {
        <p>No help articles matched "{{ query() }}".</p>
      }
    </div>
  `,
})
export class HelpComponent {
  readonly query = signal('');

  readonly filteredTopics = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return HELP_TOPICS;
    return HELP_TOPICS.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.body.some((p) => p.toLowerCase().includes(q)),
    );
  });
}
