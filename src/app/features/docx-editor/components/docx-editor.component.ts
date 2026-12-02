import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Editor } from '@tiptap/core';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { Table, TableRow } from '@tiptap/extension-table';
import TextAlign from '@tiptap/extension-text-align';
import { Color, FontFamily, FontSize, LineHeight, TextStyle } from '@tiptap/extension-text-style';
import StarterKit from '@tiptap/starter-kit';
import { renderAsync as renderDocxPreview } from 'docx-preview';
import {
  PERSISTENCE_SCHEMA_VERSION,
  resolveAppAssetUrl,
} from '../../../core/configuration/app-config';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { I18nService } from '../../../core/i18n/i18n.service';
import {
  BinaryAssetRecord,
  DocumentMetadata,
  DocumentSession,
  FidelityReport,
} from '../../../core/models/document.models';
import { PersistenceService } from '../../../core/persistence/persistence.service';
import { FileValidatorService } from '../../../core/security/file-validator.service';
import { SanitizationService } from '../../../core/security/sanitization.service';
import { AutosaveService } from '../../../core/services/autosave.service';
import { DocumentHandoffService } from '../../../core/services/document-handoff.service';
import { ExportService } from '../../../core/services/export.service';
import { KeyboardShortcutService } from '../../../core/services/keyboard-shortcut.service';
import { NotificationService } from '../../../core/services/notification.service';
import { FidelityDialogComponent } from '../../../shared/components/fidelity-dialog.component';
import { IconComponent } from '../../../shared/components/icon.component';
import {
  DEFAULT_DOCX_PAGE_SETTINGS,
  DocxPageSettings,
  DocxSerializedState,
  PAGE_SIZE_INCHES,
} from '../models/docx.models';
import { DocxExportService } from '../services/docx-export.service';
import { DocxImportService } from '../services/docx-import.service';
import {
  IndentExtension,
  PageBreakNode,
  ResizableImage,
  StyledTableCell,
  StyledTableHeader,
} from '../utilities/tiptap-extensions';

@Component({
  selector: 'oe-docx-editor',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './docx-editor.component.html',
  styleUrl: './docx-editor.component.scss',
})
export class DocxEditorComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  readonly Math = Math;

  readonly i18n = inject(I18nService);
  readonly autosave = inject(AutosaveService);
  private readonly docxImport = inject(DocxImportService);
  private readonly docxExport = inject(DocxExportService);
  private readonly exportService = inject(ExportService);
  private readonly persistence = inject(PersistenceService);
  private readonly handoff = inject(DocumentHandoffService);
  private readonly validator = inject(FileValidatorService);
  private readonly sanitizer = inject(SanitizationService);
  private readonly shortcuts = inject(KeyboardShortcutService);
  private readonly notifications = inject(NotificationService);
  private readonly dialog = inject(MatDialog);

  private readonly editorHostRef = viewChild<ElementRef<HTMLDivElement>>('editorHost');
  private readonly referenceContainerRef =
    viewChild<ElementRef<HTMLDivElement>>('referenceContainer');

  readonly sessionId = signal<string>(`docx_${Date.now()}`);
  readonly fileName = signal<string>('document.docx');
  readonly originalFileName = signal<string>('document.docx');
  readonly hasDocument = signal<boolean>(false);
  readonly dirty = signal<boolean>(false);

  readonly pageSettings = signal<DocxPageSettings>({ ...DEFAULT_DOCX_PAGE_SETTINGS });
  readonly zoom = signal<number>(1);
  readonly metadata = signal<DocumentMetadata>({ fileSize: 0 });
  readonly fidelityReport = signal<FidelityReport | null>(null);
  readonly originalBytes = signal<ArrayBuffer | null>(null);
  readonly referenceOpen = signal<boolean>(false);

  readonly wordCount = signal<number>(0);
  readonly charCount = signal<number>(0);
  readonly selectionWordCount = signal<number>(0);
  readonly canUndo = signal<boolean>(false);
  readonly canRedo = signal<boolean>(false);
  readonly inTable = signal<boolean>(false);
  readonly selectedImageSelected = signal<boolean>(false);
  readonly selectedImageWidthPct = signal<number>(60);
  readonly selectedImageAlt = signal<string>('');

  readonly activeHeadingLevel = signal<number>(0);
  readonly activeFontFamily = signal<string>('');
  readonly activeFontSize = signal<string>('14px');
  readonly textColor = signal<string>('#0f172a');
  readonly highlightColor = signal<string>('#fef08a');

  readonly findOpen = signal<boolean>(false);
  readonly findQuery = signal<string>('');
  readonly replaceQuery = signal<string>('');
  readonly findCaseSensitive = signal<boolean>(false);
  readonly lastMatchCount = signal<number | null>(null);

  readonly pageWidthPx = computed(() => {
    const s = this.pageSettings();
    const d = PAGE_SIZE_INCHES[s.pageSize];
    return Math.round((s.orientation === 'landscape' ? d.height : d.width) * 96);
  });

  readonly pageMinHeightPx = computed(() => {
    const s = this.pageSettings();
    const d = PAGE_SIZE_INCHES[s.pageSize];
    return Math.round((s.orientation === 'landscape' ? d.width : d.height) * 96);
  });

  private editor: Editor | null = null;
  private unregisterShortcuts: Array<() => void> = [];
  private lastFindOffset = 0;

  ngOnInit(): void {
    this.registerShortcuts();
    const pending = this.handoff.consumePending('docx');
    if (pending) {
      if (pending.kind === 'file' && pending.bytes && pending.fileName) {
        void this.openDocxBytes(pending.bytes, pending.fileName);
      } else if (pending.kind === 'blank') {
        this.createBlankDocument();
      } else if (pending.kind === 'session' && pending.sessionId) {
        void this.restoreSession(pending.sessionId);
      } else if (pending.kind === 'sample' && pending.sampleUrl) {
        void this.loadFromUrl(pending.sampleUrl, pending.fileName ?? 'sample-document.docx');
      }
    }
  }

  ngOnDestroy(): void {
    this.autosave.cancelPending();
    this.handoff.setUnsavedState(null);
    for (const unsub of this.unregisterShortcuts) unsub();
    this.destroyEditor();
  }

  hasUnsavedChanges(): boolean {
    return this.dirty() && this.hasDocument();
  }

  private registerShortcuts(): void {
    this.unregisterShortcuts.push(
      this.shortcuts.register({
        id: 'docx-find',
        keys: 'Mod+F',
        description: 'Find in Word document',
        category: 'Word (DOCX)',
        allowInInput: true,
        handler: () => this.findOpen.set(true),
      }),
      this.shortcuts.register({
        id: 'docx-replace',
        keys: 'Mod+H',
        description: 'Find and replace in Word document',
        category: 'Word (DOCX)',
        allowInInput: true,
        handler: () => this.findOpen.set(true),
      }),
      this.shortcuts.register({
        id: 'docx-save',
        keys: 'Mod+S',
        description: 'Save Word session locally',
        category: 'Word (DOCX)',
        allowInInput: true,
        handler: () => void this.saveToBrowserNow(),
      }),
      this.shortcuts.register({
        id: 'docx-export',
        keys: 'Mod+Shift+S',
        description: 'Export DOCX',
        category: 'Word (DOCX)',
        allowInInput: true,
        handler: () => void this.exportDocx(),
      }),
    );
  }

  async onFileInput(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.openLocalFile(file);
  }

  async onDropFile(event: DragEvent): Promise<void> {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    await this.openLocalFile(file);
  }

  private async openLocalFile(file: File): Promise<void> {
    const validated = await this.validator.validateFile(file);
    if (!validated.valid || validated.type !== 'docx' || !validated.bytes) {
      this.notifications.error(
        validated.errorTitle ?? 'Invalid Word document',
        validated.errorMessage ?? 'Please choose a valid .docx file.',
      );
      return;
    }
    await this.openDocxBytes(validated.bytes, validated.fileName);
  }

  async loadSampleDocx(): Promise<void> {
    await this.loadFromUrl(
      resolveAppAssetUrl('assets/samples/sample-document.docx'),
      'sample-document.docx',
    );
  }

  private async loadFromUrl(url: string, name: string): Promise<void> {
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const buf = await resp.arrayBuffer();
      await this.openDocxBytes(buf, name);
    } catch (err) {
      this.notifications.error(
        'Could not load sample DOCX',
        err instanceof Error ? err.message : 'Unable to fetch sample document.',
      );
    }
  }

  createBlankDocument(): void {
    this.sessionId.set(`docx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    this.fileName.set('untitled.docx');
    this.originalFileName.set('untitled.docx');
    this.pageSettings.set({ ...DEFAULT_DOCX_PAGE_SETTINGS });
    this.metadata.set({ title: 'Untitled Document', fileSize: 0 });
    this.fidelityReport.set(null);
    this.originalBytes.set(null);
    this.referenceOpen.set(false);
    this.hasDocument.set(true);
    this.dirty.set(false);
    this.autosave.reset();

    setTimeout(() => {
      this.mountEditor('<h1>Untitled Document</h1><p>Start typing here...</p>');
      void this.saveToBrowserNow();
    }, 0);
  }

  private async openDocxBytes(bytes: ArrayBuffer, name: string): Promise<void> {
    try {
      const imported = await this.docxImport.importDocx(bytes.slice(0), name);
      this.sessionId.set(`docx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      this.fileName.set(name);
      this.originalFileName.set(name);
      this.pageSettings.set(imported.pageSettings);
      this.metadata.set(imported.metadata);
      this.fidelityReport.set(imported.fidelityReport);
      this.originalBytes.set(bytes.slice(0));
      this.referenceOpen.set(false);
      this.hasDocument.set(true);
      this.dirty.set(false);
      this.autosave.reset();

      if (imported.fidelityReport.hasCriticalLoss) {
        this.notifications.warning(
          'Complex DOCX features detected',
          imported.fidelityReport.overallMessage,
        );
      }

      setTimeout(() => {
        this.mountEditor(imported.html);
        void this.saveToBrowserNow(true);
      }, 0);
    } catch (err) {
      this.notifications.error(
        'Unable to open DOCX',
        err instanceof Error ? err.message : 'Could not parse this Word package.',
      );
    }
  }

  private async restoreSession(sessionId: string): Promise<void> {
    const recovered = await this.persistence.loadSession(sessionId);
    if (!recovered) {
      this.notifications.error('Session not found', 'Saved Word session could not be loaded.');
      return;
    }
    const { session, blobs } = recovered;
    const state = JSON.parse(session.editorStateJson) as DocxSerializedState;
    const origBlob = blobs.get(`${session.id}:original`);

    this.sessionId.set(session.id);
    this.fileName.set(session.fileName);
    this.originalFileName.set(session.originalFileName);
    this.pageSettings.set(state.pageSettings ?? { ...DEFAULT_DOCX_PAGE_SETTINGS });
    this.zoom.set(state.zoom || 1);
    this.metadata.set(session.metadata);
    this.fidelityReport.set(session.fidelityReport ?? null);
    this.originalBytes.set(origBlob ? origBlob.data.slice(0) : null);
    this.hasDocument.set(true);
    this.dirty.set(false);

    setTimeout(() => {
      this.mountEditor(this.sanitizer.sanitizeHtml(state.html));
      this.notifications.success('Word session restored', `Recovered "${session.fileName}".`);
    }, 0);
  }

  private destroyEditor(): void {
    if (this.editor) {
      this.editor.destroy();
      this.editor = null;
    }
  }

  private mountEditor(initialHtml: string): void {
    this.destroyEditor();
    const host = this.editorHostRef()?.nativeElement;
    if (!host) return;

    this.editor = new Editor({
      element: host,
      content: initialHtml,
      editorProps: {
        attributes: {
          class: 'oe-docx-prose',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': 'Word document rich text editor',
        },
        transformPastedHTML: (html) => this.sanitizer.sanitizeHtml(html),
        handlePaste: (_view, event) => {
          const items = event.clipboardData?.items;
          if (!items) return false;
          for (const item of Array.from(items)) {
            if (item.type.startsWith('image/')) {
              const file = item.getAsFile();
              if (file) {
                event.preventDefault();
                this.insertImageFile(file);
                return true;
              }
            }
          }
          return false;
        },
      },
      extensions: [
        StarterKit.configure({
          undoRedo: { depth: 200 },
          link: {
            openOnClick: false,
            autolink: true,
            validate: (href) => this.sanitizer.sanitizeLinkUrl(href) !== null,
          },
        }),
        TextStyle,
        Color,
        FontFamily,
        FontSize,
        LineHeight,
        Highlight.configure({ multicolor: true }),
        Superscript,
        Subscript,
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
        Table.configure({ resizable: true }),
        TableRow,
        StyledTableHeader,
        StyledTableCell,
        ResizableImage.configure({ allowBase64: true }),
        PageBreakNode,
        IndentExtension,
        Placeholder.configure({ placeholder: 'Type or paste content here...' }),
      ],
      onUpdate: () => {
        this.syncToolbarState();
        this.dirty.set(true);
        this.handoff.setUnsavedState({ type: 'docx', fileName: this.fileName() });
        this.scheduleAutosave();
      },
      onSelectionUpdate: () => {
        this.syncToolbarState();
      },
    });

    this.syncToolbarState();
  }

  private syncToolbarState(): void {
    const ed = this.editor;
    if (!ed) return;

    const text = ed.getText();
    const trimmed = text.trim();
    this.wordCount.set(trimmed ? trimmed.split(/\s+/).length : 0);
    this.charCount.set(text.length);

    const { from, to } = ed.state.selection;
    if (to > from) {
      const selText = ed.state.doc.textBetween(from, to, ' ').trim();
      this.selectionWordCount.set(selText ? selText.split(/\s+/).length : 0);
    } else {
      this.selectionWordCount.set(0);
    }

    this.canUndo.set(ed.can().undo());
    this.canRedo.set(ed.can().redo());
    this.inTable.set(ed.isActive('table'));

    let level = 0;
    for (let h = 1; h <= 4; h++) {
      if (ed.isActive('heading', { level: h })) {
        level = h;
        break;
      }
    }
    this.activeHeadingLevel.set(level);

    const tsAttrs = ed.getAttributes('textStyle');
    this.activeFontFamily.set(String(tsAttrs['fontFamily'] || ''));
    this.activeFontSize.set(String(tsAttrs['fontSize'] || '14px'));

    const isImg = ed.isActive('image');
    this.selectedImageSelected.set(isImg);
    if (isImg) {
      const imgAttrs = ed.getAttributes('image');
      this.selectedImageAlt.set(String(imgAttrs['alt'] || ''));
      const rawW = String(imgAttrs['width'] || '60%');
      const parsed = Number.parseInt(rawW, 10);
      this.selectedImageWidthPct.set(
        Number.isFinite(parsed) ? Math.min(100, Math.max(15, parsed)) : 60,
      );
    }
  }

  // Toolbar Commands
  undo(): void {
    this.editor?.chain().focus().undo().run();
  }
  redo(): void {
    this.editor?.chain().focus().redo().run();
  }
  isActive(name: string): boolean {
    return this.editor?.isActive(name) ?? false;
  }
  isTextAlign(align: string): boolean {
    return this.editor?.isActive({ textAlign: align }) ?? false;
  }
  setHeadingLevel(level: number): void {
    if (!this.editor) return;
    if (level === 0) {
      this.editor.chain().focus().setParagraph().run();
    } else {
      this.editor
        .chain()
        .focus()
        .toggleHeading({ level: level as 1 | 2 | 3 | 4 })
        .run();
    }
  }
  setFontFamily(family: string): void {
    if (!this.editor) return;
    if (!family) this.editor.chain().focus().unsetFontFamily().run();
    else this.editor.chain().focus().setFontFamily(family).run();
  }
  setFontSize(size: string): void {
    this.editor?.chain().focus().setFontSize(size).run();
  }
  toggleBold(): void {
    this.editor?.chain().focus().toggleBold().run();
  }
  toggleItalic(): void {
    this.editor?.chain().focus().toggleItalic().run();
  }
  toggleUnderline(): void {
    this.editor?.chain().focus().toggleUnderline().run();
  }
  toggleStrike(): void {
    this.editor?.chain().focus().toggleStrike().run();
  }
  toggleSuperscript(): void {
    this.editor?.chain().focus().toggleSuperscript().run();
  }
  toggleSubscript(): void {
    this.editor?.chain().focus().toggleSubscript().run();
  }
  setTextColor(color: string): void {
    this.textColor.set(color);
    this.editor?.chain().focus().setColor(color).run();
  }
  setHighlightColor(color: string): void {
    this.highlightColor.set(color);
    this.editor?.chain().focus().setHighlight({ color }).run();
  }
  clearFormatting(): void {
    this.editor?.chain().focus().unsetAllMarks().clearNodes().run();
  }
  setAlign(align: 'left' | 'center' | 'right' | 'justify'): void {
    this.editor?.chain().focus().setTextAlign(align).run();
  }
  toggleBulletList(): void {
    this.editor?.chain().focus().toggleBulletList().run();
  }
  toggleOrderedList(): void {
    this.editor?.chain().focus().toggleOrderedList().run();
  }
  increaseIndent(): void {
    this.editor?.chain().focus().increaseIndent().run();
  }
  decreaseIndent(): void {
    this.editor?.chain().focus().decreaseIndent().run();
  }
  insertHorizontalRule(): void {
    this.editor?.chain().focus().setHorizontalRule().run();
  }
  insertPageBreak(): void {
    this.editor?.chain().focus().insertPageBreak().run();
  }
  insertTable(): void {
    this.editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  }

  runTableCmd(
    cmd:
      | 'addRowBefore'
      | 'addRowAfter'
      | 'deleteRow'
      | 'addColumnBefore'
      | 'addColumnAfter'
      | 'deleteColumn'
      | 'mergeCells'
      | 'splitCell'
      | 'toggleHeaderRow'
      | 'deleteTable',
  ): void {
    this.editor?.chain().focus()[cmd]().run();
  }

  setCellBackground(color: string): void {
    this.editor?.chain().focus().setCellAttribute('backgroundColor', color).run();
  }

  promptHyperlink(): void {
    if (!this.editor) return;
    const existing = String(this.editor.getAttributes('link')['href'] || '');
    const url = window.prompt(
      'Enter URL (https://, http://, mailto:, or leave blank to remove link):',
      existing,
    );
    if (url === null) return;
    if (!url.trim()) {
      this.editor.chain().focus().unsetLink().run();
      return;
    }
    const safe = this.sanitizer.sanitizeLinkUrl(url);
    if (!safe) {
      this.notifications.error(
        'Unsafe URL blocked',
        'Only https://, http://, mailto:, and #anchor links are allowed.',
      );
      return;
    }
    this.editor.chain().focus().setLink({ href: safe }).run();
  }

  onInsertImage(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.insertImageFile(file);
  }

  private insertImageFile(file: File): void {
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      this.notifications.error(
        'Unsupported image format',
        'Insert PNG, JPEG, WebP, or GIF images.',
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result || '');
      this.editor?.chain().focus().setImage({ src, alt: file.name }).run();
    };
    reader.readAsDataURL(file);
  }

  updateSelectedImage(attrs: Record<string, string>): void {
    this.editor?.chain().focus().updateAttributes('image', attrs).run();
    this.syncToolbarState();
  }

  deleteSelectedImage(): void {
    this.editor?.chain().focus().deleteSelection().run();
  }

  // Find & Replace (preserves formatting inside matching text nodes and integrates with TipTap undo)
  private findAllRanges(): Array<{ from: number; to: number }> {
    const ed = this.editor;
    const query = this.findQuery();
    if (!ed || !query) return [];

    const flags = this.findCaseSensitive() ? 'g' : 'gi';
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, flags);
    const ranges: Array<{ from: number; to: number }> = [];

    ed.state.doc.descendants((node, pos) => {
      if (node.isText && node.text) {
        regex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = regex.exec(node.text)) !== null) {
          ranges.push({ from: pos + m.index, to: pos + m.index + m[0].length });
          if (m[0].length === 0) break;
        }
      }
    });
    return ranges;
  }

  findNext(): void {
    const ranges = this.findAllRanges();
    this.lastMatchCount.set(ranges.length);
    if (ranges.length === 0 || !this.editor) return;

    const next = ranges.find((r) => r.from >= this.lastFindOffset) ?? ranges[0];
    this.lastFindOffset = next.to;
    this.editor.chain().focus().setTextSelection({ from: next.from, to: next.to }).run();
  }

  replaceCurrent(): void {
    const ed = this.editor;
    if (!ed || !this.findQuery()) return;
    const { from, to } = ed.state.selection;
    const selected = ed.state.doc.textBetween(from, to);
    const matchesSel = this.findCaseSensitive()
      ? selected === this.findQuery()
      : selected.toLowerCase() === this.findQuery().toLowerCase();

    if (matchesSel) {
      ed.chain().focus().insertContentAt({ from, to }, this.replaceQuery()).run();
      this.lastFindOffset = from + this.replaceQuery().length;
    }
    this.findNext();
  }

  replaceAll(): void {
    const ed = this.editor;
    const ranges = this.findAllRanges();
    this.lastMatchCount.set(ranges.length);
    if (!ed || ranges.length === 0) return;

    const replacement = this.replaceQuery();
    const tr = ed.state.tr;
    // Apply from end to start so earlier positions remain valid in one atomic undoable transaction
    for (let i = ranges.length - 1; i >= 0; i--) {
      const r = ranges[i];
      tr.insertText(replacement, r.from, r.to);
    }
    ed.view.dispatch(tr);
    this.notifications.success(
      'Replaced matches',
      `Replaced ${ranges.length} occurrence(s) of "${this.findQuery()}".`,
    );
  }

  // Page Setup & Reference Preview
  patchPageSettings(patch: Partial<DocxPageSettings>): void {
    this.pageSettings.update((s) => ({ ...s, ...patch }));
    this.dirty.set(true);
    this.scheduleAutosave();
  }

  setUniformMargin(inches: number): void {
    const clamped = Math.max(0.25, Math.min(2.5, inches));
    this.patchPageSettings({
      marginTopIn: clamped,
      marginBottomIn: clamped,
      marginLeftIn: clamped,
      marginRightIn: clamped,
    });
  }

  adjustZoom(delta: number): void {
    this.zoom.set(Math.max(0.5, Math.min(2, Math.round((this.zoom() + delta) * 100) / 100)));
  }

  openFidelityReport(): void {
    const report = this.fidelityReport();
    if (!report) return;
    this.dialog.open(FidelityDialogComponent, { data: report });
  }

  toggleReferencePreview(): void {
    const next = !this.referenceOpen();
    this.referenceOpen.set(next);
    if (next) {
      setTimeout(() => void this.renderReference(), 0);
    }
  }

  private async renderReference(): Promise<void> {
    const container = this.referenceContainerRef()?.nativeElement;
    const bytes = this.originalBytes();
    if (!container || !bytes) return;
    container.innerHTML = '';
    try {
      await renderDocxPreview(bytes.slice(0), container, undefined, {
        inWrapper: true,
        breakPages: true,
      });
    } catch {
      container.textContent = 'Reference preview could not render this DOCX layout.';
    }
  }

  printPreview(): void {
    window.print();
  }

  // Exports
  async exportDocx(): Promise<void> {
    if (!this.editor) return;
    try {
      const bytes = await this.docxExport.exportToDocx(
        this.editor.getJSON(),
        this.pageSettings(),
        this.fileName(),
      );
      const res = await this.exportService.exportBytes(bytes, {
        fileName: this.fileName().endsWith('.docx') ? this.fileName() : `${this.fileName()}.docx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      if (res.success) {
        this.dirty.set(false);
        this.handoff.setUnsavedState(null);
        this.autosave.markDownloaded();
        this.notifications.success(
          'DOCX exported',
          `Downloaded "${res.fileName}" (${this.i18n.formatFileSize(res.byteLength)}).`,
        );
      }
    } catch (err) {
      this.notifications.error(
        'DOCX export failed',
        err instanceof Error ? err.message : 'Unable to generate DOCX file.',
      );
    }
  }

  async exportPdf(): Promise<void> {
    if (!this.editor) return;
    try {
      const bytes = await this.docxExport.exportToPdf(
        this.editor.getJSON(),
        this.pageSettings(),
        this.fileName(),
      );
      const base = this.fileName().replace(/\.docx$/i, '');
      const res = await this.exportService.exportBytes(bytes, {
        fileName: `${base}.pdf`,
        mimeType: 'application/pdf',
      });
      if (res.success) {
        this.notifications.success('PDF exported', `Downloaded "${res.fileName}".`);
      }
    } catch (err) {
      this.notifications.error(
        'PDF export failed',
        err instanceof Error ? err.message : 'Unable to generate PDF.',
      );
    }
  }

  async exportHtml(): Promise<void> {
    if (!this.editor) return;
    const bytes = this.docxExport.exportToHtml(
      this.editor.getHTML(),
      this.pageSettings(),
      this.fileName(),
    );
    const base = this.fileName().replace(/\.docx$/i, '');
    const res = await this.exportService.exportBytes(bytes, {
      fileName: `${base}.html`,
      mimeType: 'text/html; charset=utf-8',
    });
    if (res.success) {
      this.notifications.success('HTML exported', `Downloaded "${res.fileName}".`);
    }
  }

  async exportMarkdown(): Promise<void> {
    if (!this.editor) return;
    const base = this.fileName().replace(/\.docx$/i, '');
    const md = this.docxExport.exportToMarkdown(this.editor.getJSON());

    if (md.images.length > 0) {
      const zipBytes = await this.docxExport.exportMarkdownZip(this.editor.getJSON(), base);
      const res = await this.exportService.exportBytes(zipBytes, {
        fileName: `${base}-markdown.zip`,
        mimeType: 'application/zip',
      });
      if (res.success) {
        this.notifications.info(
          'Markdown + images ZIP exported',
          `${md.warnings[0]} Packaged ${md.images.length} image(s) alongside ${base}.md.`,
        );
      }
      return;
    }

    const res = await this.exportService.exportBytes(new TextEncoder().encode(md.markdown), {
      fileName: `${base}.md`,
      mimeType: 'text/markdown; charset=utf-8',
    });
    if (res.success) {
      this.notifications.info('Markdown exported', md.warnings[0]);
    }
  }

  // Autosave
  scheduleAutosave(): void {
    this.autosave.schedule(() => this.buildAutosavePayload(false));
  }

  async saveToBrowserNow(includeOriginal = false): Promise<void> {
    await this.autosave.flushNow(() => this.buildAutosavePayload(includeOriginal));
  }

  private buildAutosavePayload(includeOriginal: boolean) {
    if (!this.hasDocument() || !this.editor) return null;
    const state: DocxSerializedState = {
      html: this.editor.getHTML(),
      pageSettings: this.pageSettings(),
      zoom: this.zoom(),
    };
    const assets: BinaryAssetRecord[] = [];
    const keys: string[] = [];
    const orig = this.originalBytes();
    if (orig) {
      const key = `${this.sessionId()}:original`;
      keys.push(key);
      if (includeOriginal) {
        assets.push({
          key,
          sessionId: this.sessionId(),
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          data: orig.slice(0),
          updatedAt: Date.now(),
        });
      }
    }

    const session: DocumentSession = {
      id: this.sessionId(),
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      type: 'docx',
      fileName: this.fileName(),
      originalFileName: this.originalFileName(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      fileSize: this.metadata().fileSize || state.html.length,
      isSessionOnly: this.persistence.settings().sessionOnlyMode,
      hasUnsavedChanges: this.dirty(),
      metadata: { ...this.metadata(), wordCount: this.wordCount() },
      editorStateJson: JSON.stringify(state),
      fidelityReport: this.fidelityReport() ?? undefined,
      binaryAssetKeys: keys,
      revision: this.autosave.nextRevision(),
    };

    return { session, assets: includeOriginal ? assets : undefined };
  }
}
